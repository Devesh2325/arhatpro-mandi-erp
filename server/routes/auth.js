const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { queryOne, query, run } = require('../database/db');
const { JWT_SECRET, authenticate } = require('../middleware/auth');

function normalizePhoneDigits(val = '') {
  const digits = String(val).replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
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

// 1. User Login (Email or Phone + PIN/Password)
router.post('/login', async (req, res) => {
  try {
    const { identifier, pinOrPassword } = req.body;
    if (!identifier || !pinOrPassword) {
      return res.status(400).json({ error: 'Identifier (Email/Phone) and PIN/Password are required.' });
    }

    const cleanId = identifier.trim().toLowerCase();
    const digitsOnly = normalizePhoneDigits(identifier);
    const cleanSecret = pinOrPassword.trim();

    // Look up user by Email, Phone, normalized 10-digit Phone, or ID
    let user = await queryOne(
      `SELECT u.*, t.firm_name, t.shop_no, t.theme_color 
       FROM users u 
       LEFT JOIN tenants t ON u.tenant_id = t.id 
       WHERE LOWER(u.email) = ? OR u.phone = ? OR (LENGTH(?) >= 10 AND (u.phone = ? OR u.phone LIKE '%' || ?)) OR u.id = ?`,
      [cleanId, identifier.trim(), digitsOnly, digitsOnly, digitsOnly, identifier.trim()]
    );

    if (!user) {
      return res.status(401).json({ error: 'Account not found. Please check your Email / Mobile Number.' });
    }

    const isPinMatch = user.pin && (user.pin.trim() === cleanSecret);
    const isPassMatch = user.password && (user.password.trim() === cleanSecret);

    if (!isPinMatch && !isPassMatch) {
      return res.status(401).json({ error: 'Incorrect PIN or Password. Please check and try again.' });
    }

    // Strict Super Admin Check: Only dmchaturvedi@gmail.com can be super_admin
    if (user.role === 'super_admin' && user.email !== 'dmchaturvedi@gmail.com' && user.id !== 'usr-superadmin') {
      return res.status(403).json({ error: 'Security Exception: Unauthorized Super Admin role.' });
    }

    // Sign JWT
    const token = jwt.sign(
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
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      message: `Welcome back, ${user.name}!`,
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
        themeColor: user.theme_color || 'emerald'
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error during authentication.' });
  }
});

// 2. Self-Serve Tenant Admin Sign-Up (नया आढ़त खाता)
router.post('/signup', async (req, res) => {
  try {
    const { firmName, proprietor, phone, pin, shopNo, mandiName, apmcLicenseNo, theme, businessType, logoIcon } = req.body;

    if (!firmName || !proprietor || !phone) {
      return res.status(400).json({ error: 'Firm Name, Proprietor Name, and Mobile are required.' });
    }

    const cleanPhone = normalizePhoneDigits(phone);
    if (!cleanPhone || cleanPhone.length < 6) {
      return res.status(400).json({ error: 'Please enter a valid mobile number (minimum 6 digits).' });
    }

    const cleanPin = (pin || '1234').trim();
    const rawType = businessType || 'fruit_vegetable';
    const bType = rawType === 'general' ? 'general_wholesale' : rawType;
    const presetConfig = DEFAULT_WORKSPACE_PRESETS[bType] || DEFAULT_WORKSPACE_PRESETS.fruit_vegetable;
    const icon = logoIcon || presetConfig.icon;
    const workspaceConfigStr = JSON.stringify(presetConfig);

    // Check if phone already registered
    const existing = await queryOne(`SELECT id FROM users WHERE phone = ?`, [cleanPhone]);
    if (existing) {
      return res.status(409).json({ error: `Mobile number ${cleanPhone} is already registered. Please login.` });
    }

    const uniq = `${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
    const tenantId = 'tenant-' + uniq;
    const userId = 'usr-' + uniq;

    // 30 days monthly plan default
    const now = new Date();
    now.setDate(now.getDate() + 30);
    const validUntil = now.toISOString().split('T')[0];

    // Create Tenant with persisted business_type & workspace_config
    await run(`
      INSERT INTO tenants (id, firm_name, proprietor, shop_no, mandi_name, apmc_license_no, phone, theme_color, status, owner_user_id, business_type, logo_icon, workspace_config, onboarding_completed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, 1)
    `, [
      tenantId,
      firmName.trim(),
      proprietor.trim(),
      shopNo ? shopNo.trim() : 'Shop No. 1, Mandi',
      mandiName ? mandiName.trim() : 'Azadpur Mandi, Delhi',
      apmcLicenseNo ? apmcLicenseNo.trim() : `APMC-${Math.floor(1000 + Math.random() * 9000)}`,
      cleanPhone,
      theme || (bType === 'banana_store' ? 'amber' : bType === 'cold_storage' ? 'slate' : 'emerald'),
      userId,
      bType,
      icon,
      workspaceConfigStr
    ]);

    // Create Subscription
    await run(`
      INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price)
      VALUES (?, ?, 'Monthly', 'Active', ?, 1999)
    `, ['sub-' + uniq, tenantId, validUntil]);

    // Create Tenant Admin User (shop_admin)
    await run(`
      INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'shop_admin', 'Agency Owner / Partner', 'Full Control')
    `, [
      userId,
      tenantId,
      `${proprietor.trim()} (${firmName.trim()})`,
      `${cleanPhone}@mandi.in`,
      cleanPhone,
      cleanPin,
      cleanPin
    ]);

    // Seed tailored commodities based on business type
    if (bType === 'banana_store') {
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

    // Sign JWT
    const token = jwt.sign(
      {
        id: userId,
        name: `${proprietor.trim()} (${firmName.trim()})`,
        email: `${cleanPhone}@mandi.in`,
        phone: cleanPhone,
        role: 'shop_admin',
        roleLabel: 'Agency Owner / Partner',
        tenantId: tenantId,
        isImpersonating: false
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: `🎉 Agency "${firmName}" created! Welcome, ${proprietor}!`,
      token,
      tenantId,
      user: {
        id: userId,
        name: `${proprietor.trim()} (${firmName.trim()})`,
        phone: cleanPhone,
        role: 'shop_admin',
        roleLabel: 'Agency Owner / Partner',
        tenantId,
        firmName
      }
    });
  } catch (err) {
    console.error('Sign-up error:', err);
    res.status(500).json({ error: 'Failed to provision agency workspace: ' + err.message });
  }
});

// 3. Start Super Admin View-Only Impersonation
router.post('/impersonate/start', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Access denied: Only Platform Super Admin can impersonate agencies.' });
    }

    const { targetTenantId } = req.body;
    const targetTenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [targetTenantId]);
    if (!targetTenant) {
      return res.status(404).json({ error: 'Target agency not found.' });
    }

    // Sign impersonation token with isImpersonating flag set to true
    const token = jwt.sign(
      {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        role: 'super_admin',
        tenantId: targetTenantId,
        isImpersonating: true,
        auditedFirmName: targetTenant.firm_name
      },
      JWT_SECRET,
      { expiresIn: '4h' }
    );

    res.json({
      message: `Entered View-Only Audit Mode for "${targetTenant.firm_name}". Mutations locked.`,
      token,
      targetTenant
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not initiate impersonation.' });
  }
});

// 4. Stop Impersonation
router.post('/impersonate/stop', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'super_admin') {
      return res.status(403).json({ error: 'Unauthorized.' });
    }

    // Restore standard Super Admin token
    const token = jwt.sign(
      {
        id: req.user.id,
        name: req.user.name,
        email: req.user.email,
        phone: req.user.phone,
        role: 'super_admin',
        tenantId: null,
        isImpersonating: false
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Exited View-Only Audit Mode. Restored Platform Super Admin context.',
      token
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not exit impersonation.' });
  }
});

// 5. Get Active Profile
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await queryOne(`SELECT * FROM users WHERE id = ?`, [req.user.id]);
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
          sub_status: subscription.status || tenant.sub_status
        };
      }
    }

    const formattedUser = user ? {
      ...user,
      tenantId: effectiveTenantId,
      roleLabel: user.role_label
    } : null;

    res.json({
      user: formattedUser,
      tenant,
      subscription,
      isImpersonating: req.user.isImpersonating || false
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch profile.' });
  }
});

module.exports = router;
