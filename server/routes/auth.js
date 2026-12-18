const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { queryOne, query, run, withTransaction } = require('../database/db');
const { authenticate, signAuthToken, getJwtSecret } = require('../middleware/auth');
const { authLimiter, signupLimiter, forgotLimiter, sendSafeError } = require('../middleware/security');
const { TRIAL_PLAN, trialDays, computePlanState } = require('../utils/plans');
const { todayIST } = require('../utils/dates');

// The deployment is missing its JWT_SECRET: say so plainly instead of a generic failure.
function serverNotConfigured(res, err) {
  console.error('[Config Error]', err.message, '-> set JWT_SECRET (32+ random characters) in the server environment and redeploy.');
  return res.status(503).json({
    error: 'Server setup is incomplete (JWT_SECRET is not configured). Please contact support.',
    code: 'SERVER_NOT_CONFIGURED'
  });
}

function isBcryptHash(val) {
  return typeof val === 'string' && /^\$2[aby]\$\d{2}\$/.test(val);
}

async function verifySecretAndUpgrade(user, plainSecret) {
  const candidates = [user.pin, user.password].filter(Boolean);
  for (const stored of candidates) {
    if (isBcryptHash(stored)) {
      if (await bcrypt.compare(plainSecret, stored)) {
        return true;
      }
    } else if (stored.trim() === plainSecret) {
      // Auto-upgrade legacy plaintext record to bcrypt
      const hashed = await bcrypt.hash(plainSecret, 10);
      await run(`UPDATE users SET pin = ?, password = ? WHERE id = ?`, [hashed, hashed, user.id]).catch(() => {});
      return true;
    }
  }
  return false;
}

const INVALID_CREDENTIALS = 'Invalid credentials. Please check your Email / Mobile Number and PIN / Password.';

// Host the request came to (Vercel passes the custom domain in x-forwarded-host)
function requestHost(req) {
  const raw = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  return raw.split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}

// ADMIN_HOSTS (comma-separated, e.g. "admin.arhatpro.in"): the only domains where the super admin
// can sign in. Not set: any domain, still only through the admin sign-in page.
function adminHostAllowed(req) {
  const hosts = String(process.env.ADMIN_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  return hosts.length === 0 || hosts.includes(requestHost(req));
}

function normalizePhoneDigits(val = '') {
  const digits = String(val).replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

// Finding the account for what was typed on the login / forgot screen: email, mobile
// (with or without +91 / 0), or user id. Used by login and "Forgot PIN" alike.
const LOGIN_MATCH = `WHERE LOWER(u.email) = ? OR u.phone = ? OR (LENGTH(?) >= 10 AND (u.phone = ? OR u.phone LIKE '%' || ?)) OR u.id = ?`;
function loginMatchParams(identifier) {
  const raw = String(identifier).trim();
  const digitsOnly = normalizePhoneDigits(identifier);
  return [raw.toLowerCase(), raw, digitsOnly, digitsOnly, digitsOnly, raw];
}

const DEFAULT_WORKSPACE_PRESETS = {
  banana_store: {
    businessCategory: 'banana_store',
    businessTitle: 'Banana Store & Ripening Chamber',
    businessTitleHi: 'केला स्टोर व राइपनिंग चैंबर',
    icon: '🍌',
    showCrates: true,
    showChambers: true,
    showDriverFreight: true,
    showAgent: true,
    primaryFlow: 'quick-trade',
    defaultUnit: 'Crate (20kg)'
  },
  cold_storage: {
    businessCategory: 'cold_storage',
    businessTitle: 'Potato & Produce Cold Storage',
    businessTitleHi: 'आलू व कोल्ड स्टोरेज',
    icon: '🥔',
    showCrates: true,
    showChambers: true,
    showDriverFreight: true,
    showAgent: false,
    primaryFlow: 'arrivals',
    defaultUnit: 'Sack (50kg)'
  },
  grain_mandi: {
    businessCategory: 'grain_mandi',
    businessTitle: 'Grain & Pulses Mandi',
    businessTitleHi: 'अनाज, दलहन व तिलहन मंडी',
    icon: '🌾',
    showCrates: false,
    showChambers: false,
    showDriverFreight: true,
    showAgent: true,
    primaryFlow: 'quick-trade',
    defaultUnit: 'Quintal (क्विंटल)'
  },
  fruit_vegetable: {
    businessCategory: 'fruit_vegetable',
    businessTitle: 'Fruit & Vegetable APMC Agency',
    businessTitleHi: 'फल व सब्जी मंडी आढ़ती',
    icon: '🍎',
    showCrates: true,
    showChambers: false,
    showDriverFreight: true,
    showAgent: true,
    primaryFlow: 'quick-trade',
    defaultUnit: 'Box (20kg)'
  },
  general_wholesale: {
    businessCategory: 'general_wholesale',
    businessTitle: 'General Wholesale & Trading',
    businessTitleHi: 'सामान्य थोक व व्यापार',
    icon: '📦',
    showCrates: false,
    showChambers: false,
    showDriverFreight: false,
    showAgent: false,
    primaryFlow: 'quick-trade',
    defaultUnit: 'Pieces/Kg'
  }
};

// A new agency signed up with the short form (no business type). It opens straight on the
// Today screen with every extra off; the owner can switch them on in Settings > My work
// (POST /tenants/:id/setup) when the plan includes them (utils/extras.js). Produce is added
// the first time it is typed in New Entry.
const NEW_AGENCY_CONFIG = {
  icon: '🏪',
  showCrates: false,
  showChambers: false,
  showDriverFreight: false,
  showAgent: false,
  primaryFlow: 'quick-trade',
  defaultUnit: 'Box (20kg)'
};

// 1. User Login (Email or Phone + PIN/Password)
router.post('/login', authLimiter, async (req, res) => {
  try {
    const { identifier, pinOrPassword } = req.body;
    if (!identifier || !pinOrPassword) {
      return res.status(400).json({ error: 'Identifier (Email/Phone) and PIN/Password are required.' });
    }

    const cleanSecret = String(pinOrPassword).trim();

    // Look up user by Email, Phone, normalized 10-digit Phone, or ID
    let user = await queryOne(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.phone, u.pin, u.password, u.role, u.role_label, COALESCE(u.must_change_pin, 0) AS must_change_pin,
              t.firm_name, t.shop_no, t.theme_color, t.status as tenant_status
       FROM users u
       LEFT JOIN tenants t ON u.tenant_id = t.id
       ${LOGIN_MATCH}`,
      loginMatchParams(identifier)
    );

    const invalid = () => res.status(401).json({ error: INVALID_CREDENTIALS });
    if (!user) return invalid();

    const isValidSecret = await verifySecretAndUpgrade(user, cleanSecret);
    if (!isValidSecret) return invalid();

    // Strict Super Admin Check
    const configuredSuperEmail = (process.env.SUPER_ADMIN_EMAIL || 'dmchaturvedi@gmail.com').toLowerCase();
    if (user.role === 'super_admin' && (user.email || '').toLowerCase() !== configuredSuperEmail && user.id !== 'usr-superadmin') {
      return invalid();
    }

    // Separate sign-ins: the super admin signs in only from the admin sign-in page (on ADMIN_HOSTS when set),
    // and agency users never there. Any mismatch gets the same answer as a wrong password, so neither
    // page reveals that a super admin account exists.
    const adminLogin = req.body.adminLogin === true;
    if (user.role === 'super_admin' ? !(adminLogin && adminHostAllowed(req)) : adminLogin) {
      return invalid();
    }

    if (user.role !== 'super_admin' && user.tenant_status === 'Suspended') {
      return res.status(403).json({ error: 'This agency workspace has been suspended. Please contact support.' });
    }

    // Sign JWT (HS256)
    const token = signAuthToken(
      {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        roleLabel: user.role_label,
        tenantId: user.tenant_id,
        isImpersonating: false
      },
      '7d'
    );

    res.json({
      message: `Welcome back, ${user.name}.`,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        roleLabel: user.role_label,
        tenantId: user.tenant_id,
        firmName: user.firm_name,
        themeColor: user.theme_color || 'emerald',
        mustChangePin: Number(user.must_change_pin) === 1
      }
    });
  } catch (err) {
    if (err && err.code === 'JWT_SECRET_MISSING') {
      return serverNotConfigured(res, err);
    }
    return sendSafeError(res, err, 'Internal server error during authentication.');
  }
});

// 2. Self-Serve Tenant Admin Sign-Up
router.post('/signup', signupLimiter, async (req, res) => {
  try {
    const { firmName, proprietor, phone, pin, shopNo, mandiName, apmcLicenseNo, theme, businessType, logoIcon } = req.body;

    if (!firmName || !proprietor || !phone || !pin) {
      return res.status(400).json({ error: 'Firm Name, Proprietor Name, Mobile, and PIN/Password are required.' });
    }

    const cleanPhone = normalizePhoneDigits(phone);
    if (!cleanPhone || cleanPhone.length < 6 || cleanPhone.length > 15) {
      return res.status(400).json({ error: 'Please enter a valid mobile number (6 to 15 digits).' });
    }

    const cleanPin = String(pin).trim();
    if (cleanPin.length < 4 || cleanPin.length > 128) {
      return res.status(400).json({ error: 'PIN / Password must be at least 4 characters.' });
    }
    const hashedSecret = await bcrypt.hash(cleanPin, 10);
    // The owner's own name (the firm is shown separately everywhere)
    const ownerName = String(proprietor).trim();

    // The sign-up form asks only for the firm, owner, mobile and PIN: then bType is null and the
    // agency starts with NEW_AGENCY_CONFIG and no sample produce, with no questions to answer.
    // An older client may still send businessType: that agency is made as before. Either way no
    // super-admin overrides are set, so the plan decides which extras it may use.
    const bType = businessType ? (businessType === 'general' ? 'general_wholesale' : businessType) : null;
    const presetConfig = bType
      ? (DEFAULT_WORKSPACE_PRESETS[bType] || DEFAULT_WORKSPACE_PRESETS.fruit_vegetable)
      : NEW_AGENCY_CONFIG;
    const icon = logoIcon || presetConfig.icon;
    const workspaceConfigStr = JSON.stringify(presetConfig);

    const uniq = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
    const tenantId = 'tenant-' + uniq;
    const userId = 'usr-' + uniq;

    // Every new agency starts on a free Pro trial; when it ends the agency is on the Free plan
    const trialEnd = new Date(`${todayIST()}T00:00:00Z`);
    trialEnd.setUTCDate(trialEnd.getUTCDate() + trialDays());
    const validUntil = trialEnd.toISOString().split('T')[0];

    // Fail before writing anything if the server cannot issue session tokens
    getJwtSecret();

    // All-or-nothing: firm, subscription, owner login and starter commodities
    // are created together, so a failure never leaves a half-made account.
    let token;
    await withTransaction(async () => {
      // Check if phone already registered (inside the transaction, so a double tap can't create two accounts)
      const existing = await queryOne(`SELECT id FROM users WHERE phone = ?`, [cleanPhone]);
      if (existing) {
        const dup = new Error('PHONE_TAKEN');
        dup.code = 'PHONE_TAKEN';
        throw dup;
      }

      // Create Tenant with persisted business_type & workspace_config
      await run(`
        INSERT INTO tenants (id, firm_name, proprietor, shop_no, mandi_name, apmc_license_no, phone, theme_color, status, owner_user_id, business_type, logo_icon, workspace_config, onboarding_completed, feature_overrides)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, 1, '{}')
      `, [
        tenantId,
        firmName.trim(),
        proprietor.trim(),
        // Short form: left empty for the owner to fill (they are printed on bills), never made up
        shopNo ? shopNo.trim() : (bType ? 'Shop No. 1, Mandi' : ''),
        mandiName ? mandiName.trim() : (bType ? 'Azadpur Mandi, Delhi' : ''),
        apmcLicenseNo ? apmcLicenseNo.trim() : (bType ? `APMC-${Math.floor(1000 + Math.random() * 9000)}` : ''),
        cleanPhone,
        theme || (bType === 'banana_store' ? 'amber' : bType === 'cold_storage' ? 'slate' : 'emerald'),
        userId,
        bType,
        icon,
        workspaceConfigStr
      ]);

      // Create Subscription: Pro trial (billing_cycle 'trial', nothing paid)
      await run(`
        INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
        VALUES (?, ?, ?, 'Active', ?, 0, 'trial', 0, 'Trial')
      `, ['sub-' + uniq, tenantId, TRIAL_PLAN, validUntil]);

      // Create Tenant Admin User (shop_admin strictly, bcrypt hashed)
      await run(`
        INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'shop_admin', 'Agency Owner / Partner', 'Full Control')
      `, [
        userId,
        tenantId,
        ownerName,
        `${cleanPhone}@mandi.in`,
        cleanPhone,
        hashedSecret,
        hashedSecret
      ]);

      // Seed tailored commodities based on business type (short form: the owner picks
      // their produce in the first-time setup instead)
      if (!bType) {
        // nothing to seed
      } else if (bType === 'banana_store') {
        await run(`
          INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
          VALUES 
            (?, ?, 'Banana - Grand Naine (G9)', 'केला - जी9 सुपर', 'Fruit', 'Crate (20kg)', 20, 1.5, 3.0, 8, 1),
            (?, ?, 'Banana - Robusta Premium', 'केला - रोबस्टा', 'Fruit', 'Crate (15kg)', 15, 1.0, 3.0, 7, 1),
            (?, ?, 'Banana - Elaichi / Yellaki', 'केला - इलायची', 'Fruit', 'Crate (12kg)', 12, 1.0, 3.5, 6, 1),
            (?, ?, 'Banana Raw Green Bunches', 'कच्चा केला - लंगर/घहर', 'Fruit', 'Bunch (घहर)', 25, 0.0, 3.0, 10, 1)
        `, [
          'COMM-' + uniq + '-1', tenantId,
          'COMM-' + uniq + '-2', tenantId,
          'COMM-' + uniq + '-3', tenantId,
          'COMM-' + uniq + '-4', tenantId
        ]);
      } else if (bType === 'cold_storage') {
        await run(`
          INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
          VALUES 
            (?, ?, 'Potato - Kufri Pukhraj', 'आलू - पुखराज', 'Vegetable', 'Sack (50kg)', 50, 1.0, 2.0, 10, 1),
            (?, ?, 'Potato - Kufri Jyoti 3797', 'आलू - 3797 ज्योति', 'Vegetable', 'Sack (50kg)', 50, 1.0, 2.0, 10, 1),
            (?, ?, 'Potato - Chipsona Premium', 'आलू - चिप्सोना', 'Vegetable', 'Sack (50kg)', 50, 1.0, 2.5, 10, 1)
        `, [
          'COMM-' + uniq + '-1', tenantId,
          'COMM-' + uniq + '-2', tenantId,
          'COMM-' + uniq + '-3', tenantId
        ]);
      } else if (bType === 'grain_mandi') {
        await run(`
          INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
          VALUES 
            (?, ?, 'Wheat - Sharbati Premium', 'गेहूं - शरबती उत्तम', 'Grain', 'Quintal (क्विंटल)', 100, 0.5, 2.5, 15, 1),
            (?, ?, 'Paddy - Basmati 1121', 'धान - बासमती 1121', 'Grain', 'Quintal (क्विंटल)', 100, 0.5, 2.5, 15, 1)
        `, [
          'COMM-' + uniq + '-1', tenantId,
          'COMM-' + uniq + '-2', tenantId
        ]);
      } else {
        await run(`
          INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
          VALUES 
            (?, ?, 'Apple - Royal Delicious', 'सेब - रॉयल', 'Fruit', 'Box (20kg)', 20, 1.5, 2.5, 12, 1),
            (?, ?, 'Pomegranate - Solapur Bhagwa', 'अनार - भगवा', 'Fruit', 'Crate (10kg)', 10, 0.8, 3.0, 8, 1),
            (?, ?, 'Onion - Red Garwa', 'प्याज - लाल गरवा', 'Vegetable', 'Sack (50kg)', 50, 1.0, 2.0, 8, 1)
        `, [
          'COMM-' + uniq + '-1', tenantId,
          'COMM-' + uniq + '-2', tenantId,
          'COMM-' + uniq + '-3', tenantId
        ]);
      }

      // Sign the session token inside the transaction: if it cannot be issued,
      // nothing above is kept and the user can simply try again.
      token = signAuthToken(
        {
          id: userId,
          name: ownerName,
          email: `${cleanPhone}@mandi.in`,
          phone: cleanPhone,
          role: 'shop_admin',
          roleLabel: 'Agency Owner / Partner',
          tenantId: tenantId,
          isImpersonating: false
        },
        '7d'
      );
    });

    res.status(201).json({
      message: `Agency "${firmName}" created. Welcome, ${proprietor}.`,
      token,
      tenantId,
      user: {
        id: userId,
        name: ownerName,
        phone: cleanPhone,
        role: 'shop_admin',
        roleLabel: 'Agency Owner / Partner',
        tenantId,
        firmName
      }
    });
  } catch (err) {
    if (err && err.code === 'PHONE_TAKEN') {
      return res.status(409).json({ error: `Mobile number ${normalizePhoneDigits(req.body.phone)} is already registered. Please login.` });
    }
    if (err && err.code === 'JWT_SECRET_MISSING') {
      return serverNotConfigured(res, err);
    }
    return sendSafeError(res, err, 'Failed to provision agency workspace.');
  }
});

// 3. Start Super Admin View-Only Impersonation
router.post('/impersonate/start', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(404).json({ error: 'Not found.' });
    }

    const { targetTenantId } = req.body;
    const targetTenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [targetTenantId]);
    if (!targetTenant) {
      return res.status(404).json({ error: 'Target agency not found.' });
    }

    const token = signAuthToken(
      {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: 'super_admin',
        tenantId: targetTenantId,
        isImpersonating: true,
        auditedFirmName: targetTenant.firm_name
      },
      '4h'
    );

    res.json({
      message: `Entered View-Only Audit Mode for "${targetTenant.firm_name}". Mutations locked.`,
      token,
      targetTenant
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not initiate impersonation.');
  }
});

// 4. Stop Impersonation
router.post('/impersonate/stop', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(404).json({ error: 'Not found.' });
    }

    const token = signAuthToken(
      {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        role: 'super_admin',
        tenantId: null,
        isImpersonating: false
      },
      '7d'
    );

    res.json({
      message: 'Exited View-Only Audit Mode. Restored Platform Super Admin context.',
      token
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not exit impersonation.');
  }
});

// 5. Get Active Profile (NEVER expose pin or password hashes)
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await queryOne(
      `SELECT id, tenant_id, name, email, phone, role, role_label, permissions, created_at, COALESCE(must_change_pin, 0) AS must_change_pin FROM users WHERE id = ?`,
      [req.user.id]
    );
    let tenant = null;
    let subscription = null;

    const effectiveTenantId = req.user.tenantId || user?.tenant_id;
    if (effectiveTenantId) {
      tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [effectiveTenantId]);
      subscription = await queryOne(`SELECT * FROM subscriptions WHERE tenant_id = ?`, [effectiveTenantId]);
      if (tenant && subscription) {
        tenant = {
          ...tenant,
          plan: subscription.plan || tenant.plan,
          valid_until: subscription.valid_until || tenant.valid_until,
          sub_status: subscription.status || tenant.sub_status,
          billing_cycle: subscription.billing_cycle
        };
      }
      if (tenant) tenant.plan_state = computePlanState(subscription, todayIST());
    }

    const formattedUser = user ? {
      ...user,
      tenantId: effectiveTenantId,
      roleLabel: user.role_label,
      // A temporary PIN set by an admin: the app asks for a new one (not while auditing another agency)
      mustChangePin: !req.user.isImpersonating && Number(user.must_change_pin) === 1
    } : null;

    res.json({
      user: formattedUser,
      tenant,
      subscription,
      isImpersonating: req.user.isImpersonating || false
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch profile.');
  }
});

// 6. Secure PIN / Password Change
router.post('/change-pin', authenticate, async (req, res) => {
  try {
    const { currentPin, newPin } = req.body;
    if (!currentPin || !newPin || String(newPin).trim().length < 4) {
      return res.status(400).json({ error: 'Current secret and new PIN/Password (min 4 chars) are required.' });
    }
    const user = await queryOne(`SELECT id, pin, password FROM users WHERE id = ?`, [req.user.id]);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const validCurrent = await verifySecretAndUpgrade(user, String(currentPin).trim());
    if (!validCurrent) {
      return res.status(401).json({ error: 'Current PIN / Password is incorrect.' });
    }

    if (String(newPin).trim() === String(currentPin).trim()) {
      return res.status(400).json({ error: 'The new PIN / Password must be different from the current one.', code: 'SAME_PIN' });
    }

    const hashedNew = await bcrypt.hash(String(newPin).trim(), 10);
    // A self-chosen PIN ends any "change at next login" from an admin reset
    await run(`UPDATE users SET pin = ?, password = ?, must_change_pin = 0 WHERE id = ?`, [hashedNew, hashedNew, req.user.id]);

    res.json({ message: 'Security PIN / Password updated securely.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update security credentials.');
  }
});

// 7. Forgot PIN / Password: no email or SMS is sent. The request goes to the agency owner
//    (Settings → Team) and the platform super admin, who set a temporary PIN and pass it on.
//    The answer is the same whether or not the account exists, so it cannot be used to find accounts.
router.post('/forgot-password', forgotLimiter, async (req, res) => {
  const reply = () => res.json({
    message: 'If this account exists, your request has been sent to your agency owner and ArhatPro support. They will give you a new PIN.'
  });
  try {
    const identifier = String(req.body?.identifier || '').trim().slice(0, 120);
    if (!identifier) {
      return res.status(400).json({ error: 'Enter your registered mobile number or email.' });
    }
    const note = String(req.body?.note || '').trim().slice(0, 250) || null;
    const user = await queryOne(`SELECT u.id, u.tenant_id, u.role FROM users u ${LOGIN_MATCH}`, loginMatchParams(identifier));
    // The super admin never appears here (same reply as an unknown account); it is reset from the server environment
    if (!user || user.role === 'super_admin') return reply();

    // One open request per user is enough
    const open = await queryOne(`SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'Pending'`, [user.id]);
    if (open) {
      if (note) await run(`UPDATE password_reset_requests SET note = ? WHERE id = ?`, [note, open.id]);
      return reply();
    }
    await run(
      `INSERT INTO password_reset_requests (id, user_id, tenant_id, note, status) VALUES (?, ?, ?, ?, 'Pending')`,
      ['PRR-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900), user.id, user.tenant_id || null, note]
    );
    return reply();
  } catch (err) {
    return sendSafeError(res, err, 'Could not send the request. Please try again.');
  }
});

module.exports = router;
