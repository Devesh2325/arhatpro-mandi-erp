const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, queryOne, run, withTransaction } = require('../database/db');
const { CROPS, OTHER_CROP } = require('../utils/crops');
const { authenticate } = require('../middleware/auth');
const { sanitizeSafeUrl, sendSafeError } = require('../middleware/security');
const { verifyTenantAccess } = require('../utils/tenantAccess');
const { quotePlan } = require('../utils/plans');
const { resetUserSecret } = require('../utils/passwords');
const { applySubscription } = require('../utils/subscription');
const { withPlanState, getUsage, getPlanState, assertUserQuota, sendPlanError } = require('../utils/planAccess');
const { EXTRAS, extrasAllowed } = require('../utils/extras');

// 1. List Accessible Tenants for Current User (Strict Multi-Tenant Isolation)
router.get('/', authenticate, async (req, res) => {
  try {
    const { role, id, tenantId, isImpersonating } = req.user;

    if (isImpersonating && tenantId) {
      const tenant = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
        [tenantId]
      );
      return res.json(tenant.map(r => withPlanState(r)));
    }

    if (role === 'super_admin') {
      const all = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id ORDER BY t.created_at DESC`
      );
      return res.json(all.map(r => withPlanState(r)));
    }

    if (role === 'shop_admin') {
      const owned = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle 
         FROM tenants t 
         LEFT JOIN subscriptions s ON t.id = s.tenant_id 
         WHERE t.owner_user_id = ? OR t.id = ?
         ORDER BY t.created_at DESC`,
        [id, tenantId]
      );
      return res.json(owned.map(r => withPlanState(r)));
    }

    const staffShop = await query(
      `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
      [tenantId]
    );
    res.json(staffShop.map(r => withPlanState(r)));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch agencies.');
  }
});

// 2. Get Single Tenant Info
router.get('/:id', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const tenant = await queryOne(
      `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle 
       FROM tenants t 
       LEFT JOIN subscriptions s ON t.id = s.tenant_id 
       WHERE t.id = ?`,
      [req.params.id]
    );
    res.json(withPlanState(tenant));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch agency details.');
  }
});

// 2b. Plan and this month's usage (gaadi entries, user logins) for the Settings usage meter
router.get('/:id/usage', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    res.json(await getUsage(req.params.id));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch plan usage.');
  }
});

// 3. Update White-Label Branding & Settings (Shop Admin or Super Admin only)
router.put('/:id', authenticate, async (req, res) => {
  try {
    const tId = req.params.id;
    const access = await verifyTenantAccess(req, tId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    const tenant = access.tenant;

    const {
      firm_name, hindi_name, tagline, proprietor, shop_no, mandi_name, apmc_license_no,
      gstin, phone, bank_name, account_no, ifsc, upi_id,
      bill_format, bill_disclaimer, logo_icon, logo_url, theme_color,
      workspace_config, business_type, onboarding_completed
    } = req.body;

    // Rates: keep the stored value when a field is missing; reject out-of-range values
    const rateFields = {
      standard_commission: 100, palledari_rate_per_box: 100000, buyer_dami_pct: 100, market_fee_pct: 100,
      rdf_pct: 100, loading_palledari_per_unit: 100000, interest_rate_annual: 100, credit_days: 365
    };
    const rates = {};
    for (const [field, max] of Object.entries(rateFields)) {
      const raw = req.body[field];
      if (raw === undefined || raw === null || raw === '') { rates[field] = undefined; continue; }
      const value = parseFloat(raw);
      if (!Number.isFinite(value) || value < 0 || value > max) {
        return res.status(400).json({ error: `Invalid value for ${field}.`, code: 'INVALID_RATE', field });
      }
      rates[field] = field === 'credit_days' ? Math.round(value) : value;
    }

    // Who pays the APMC market fee: 'farmer' (deducted on the Kisan Patti) or 'buyer' (added to the buyer bill)
    let marketFeePayer;
    if (req.body.market_fee_payer !== undefined && req.body.market_fee_payer !== null && req.body.market_fee_payer !== '') {
      if (!['farmer', 'buyer'].includes(req.body.market_fee_payer)) {
        return res.status(400).json({ error: 'Invalid value for market_fee_payer.', code: 'INVALID_RATE', field: 'market_fee_payer' });
      }
      marketFeePayer = req.body.market_fee_payer;
    }

    // Logo: '' removes it (before, an empty value was ignored and the old logo stayed);
    // anything else must be an https link, a site path or an uploaded picture
    let safeLogoUrl;
    if (logo_url !== undefined && logo_url !== null) {
      if (String(logo_url).trim() === '') {
        safeLogoUrl = '';
      } else {
        safeLogoUrl = sanitizeSafeUrl(logo_url);
        if (!safeLogoUrl) {
          return res.status(400).json({ error: 'The logo must be an https:// link or an uploaded PNG, JPG, WebP or GIF picture.', code: 'BAD_LOGO' });
        }
      }
    }

    // Mandi Business Type & Workspace Config updates restricted strictly
    let targetBusinessType = business_type;
    let targetWorkspaceConfig = workspace_config;
    if (business_type && business_type !== tenant.business_type && req.user.role !== 'super_admin' && req.user.id !== tenant.owner_user_id) {
      targetBusinessType = tenant.business_type;
      targetWorkspaceConfig = tenant.workspace_config;
    }

    await run(`
      UPDATE tenants SET
        firm_name = COALESCE(?, firm_name),
        hindi_name = COALESCE(?, hindi_name),
        tagline = COALESCE(?, tagline),
        proprietor = COALESCE(?, proprietor),
        shop_no = COALESCE(?, shop_no),
        mandi_name = COALESCE(?, mandi_name),
        apmc_license_no = COALESCE(?, apmc_license_no),
        gstin = COALESCE(?, gstin),
        phone = COALESCE(?, phone),
        bank_name = COALESCE(?, bank_name),
        account_no = COALESCE(?, account_no),
        ifsc = COALESCE(?, ifsc),
        upi_id = COALESCE(?, upi_id),
        standard_commission = COALESCE(?, standard_commission),
        palledari_rate_per_box = COALESCE(?, palledari_rate_per_box),
        buyer_dami_pct = COALESCE(?, buyer_dami_pct),
        market_fee_pct = COALESCE(?, market_fee_pct),
        rdf_pct = COALESCE(?, rdf_pct),
        loading_palledari_per_unit = COALESCE(?, loading_palledari_per_unit),
        interest_rate_annual = COALESCE(?, interest_rate_annual),
        credit_days = COALESCE(?, credit_days),
        market_fee_payer = COALESCE(?, market_fee_payer),
        bill_format = COALESCE(?, bill_format),
        bill_disclaimer = COALESCE(?, bill_disclaimer),
        logo_icon = COALESCE(?, logo_icon),
        logo_url = COALESCE(?, logo_url),
        theme_color = COALESCE(?, theme_color),
        workspace_config = COALESCE(?, workspace_config),
        business_type = COALESCE(?, business_type),
        onboarding_completed = COALESCE(?, onboarding_completed)
      WHERE id = ?
    `, [
      firm_name, hindi_name, tagline, proprietor, shop_no, mandi_name, apmc_license_no,
      gstin, phone, bank_name, account_no, ifsc, upi_id, rates.standard_commission,
      rates.palledari_rate_per_box, rates.buyer_dami_pct, rates.market_fee_pct, rates.rdf_pct,
      rates.loading_palledari_per_unit, rates.interest_rate_annual, rates.credit_days, marketFeePayer,
      bill_format, bill_disclaimer, logo_icon, safeLogoUrl, theme_color,
      targetWorkspaceConfig, targetBusinessType, onboarding_completed,
      tId
    ]);

    const updated = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tId]);
    res.json({ message: 'White-Label branding and settings updated.', tenant: updated });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update settings.');
  }
});

// 3b. First-time setup, asked once after an agency signs up with the short form, and the
// "My work" switches in Settings. Body (every part optional):
//   { showCrates, showChambers, showDriverFreight, showAgent }  yes/no switches for the screens
//   crops: ['banana', 'potato', ...]   keys of CROPS, added as commodities
//   otherCrops: ['Litchi', ...]        names the owner typed, added as commodities
//   mandiName, shopNo                  printed on bills; empty keeps what is saved
// Produce already in the agency's list (same English name) is not added again.
// An extra the agency's plan does not include (and the super admin did not switch on) cannot be
// switched on here: 402 PLAN_FEATURE. Switching one off is always allowed.
const SWITCHES = EXTRAS;
router.post('/:id/setup', authenticate, async (req, res) => {
  try {
    const tId = req.params.id;
    const access = await verifyTenantAccess(req, tId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    const body = req.body || {};

    for (const key of SWITCHES) {
      if (body[key] !== undefined && typeof body[key] !== 'boolean') {
        return res.status(400).json({ error: 'Please answer each question with yes or no.', code: 'BAD_SETUP' });
      }
    }
    if (req.user.role !== 'super_admin' && SWITCHES.some(key => body[key] === true)) {
      const planState = await getPlanState(tId);
      const allowed = extrasAllowed(access.tenant, planState.effectivePlan);
      const locked = SWITCHES.filter(key => body[key] === true && !allowed[key]);
      if (locked.length) {
        return res.status(402).json({
          error: 'This feature is in the Pro plan. Upgrade in Settings > Subscription.',
          code: 'PLAN_FEATURE', feature: 'extras', locked, plan: planState.effectivePlan
        });
      }
    }
    const crops = Array.isArray(body.crops) ? body.crops : [];
    const otherCrops = Array.isArray(body.otherCrops) ? body.otherCrops : [];
    if (crops.length > Object.keys(CROPS).length || otherCrops.length > 20
      || crops.some(c => !Object.prototype.hasOwnProperty.call(CROPS, c))
      || otherCrops.some(n => typeof n !== 'string' || !n.trim() || n.trim().length > 60)) {
      return res.status(400).json({ error: 'Please pick produce from the list, or type a name of up to 60 letters.', code: 'BAD_SETUP' });
    }
    const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const mandiName = text(body.mandiName, 150);
    const shopNo = text(body.shopNo, 100);

    let config = {};
    try {
      const saved = access.tenant.workspace_config;
      config = saved ? (typeof saved === 'string' ? JSON.parse(saved) : saved) : {};
      if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
    } catch { config = {}; }
    for (const key of SWITCHES) if (typeof body[key] === 'boolean') config[key] = body[key];

    let added = 0;
    await withTransaction(async () => {
      await run(
        `UPDATE tenants SET workspace_config = ?, onboarding_completed = 1,
           mandi_name = CASE WHEN ? <> '' THEN ? ELSE mandi_name END,
           shop_no = CASE WHEN ? <> '' THEN ? ELSE shop_no END
         WHERE id = ?`,
        [JSON.stringify(config), mandiName, mandiName, shopNo, shopNo, tId]
      );

      const existing = await query(`SELECT name_en FROM commodities WHERE tenant_id = ?`, [tId]);
      const have = new Set(existing.map(r => String(r.name_en || '').trim().toLowerCase()));
      const wanted = [
        ...crops.map(key => ({ ...CROPS[key] })),
        ...otherCrops.map(name => ({ ...OTHER_CROP, nameEn: name.trim(), nameHi: '' }))
      ];
      for (const c of wanted) {
        const lower = c.nameEn.toLowerCase();
        if (have.has(lower)) continue;
        have.add(lower);
        added += 1;
        await run(
          `INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [`COMM-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, tId, c.nameEn, c.nameHi, c.category, c.unit, c.weight, c.tare, c.commission, c.palledari]
        );
      }
    });

    const updated = await queryOne(
      `SELECT t.*, s.plan, s.valid_until, s.status as sub_status, s.billing_cycle
       FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
      [tId]
    );
    res.json({ message: 'Your settings are saved.', added, tenant: withPlanState(updated) });
  } catch (err) {
    return sendSafeError(res, err, 'Could not save your settings.');
  }
});

// 4. Team & Staff List (Strictly isolated to tenant members/admins)
router.get('/:id/team', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const members = await query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.phone, u.role, u.role_label, u.permissions, u.created_at,
              COALESCE(u.must_change_pin, 0) AS must_change_pin,
              (SELECT COUNT(*) FROM password_reset_requests r WHERE r.user_id = u.id AND r.status = 'Pending') AS pending_requests
       FROM users u
       WHERE u.tenant_id = ?`,
      [req.params.id]
    );
    res.json(members.map(m => ({ ...m, must_change_pin: Number(m.must_change_pin) || 0, pending_requests: Number(m.pending_requests) || 0 })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch team members.');
  }
});

// 5. Add Team Member (Strictly Agency Admin or Super Admin only; passwords hashed with bcrypt)
router.post('/:id/team', authenticate, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const access = await verifyTenantAccess(req, tenantId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const { name, role, phone, pin, password } = req.body;
    const rawSecret = (pin || password || '').trim();

    if (!name || !role || !phone || !rawSecret) {
      return res.status(400).json({ error: 'Name, Role, Mobile, and 4+ character PIN/Password are required.' });
    }
    if (rawSecret.length < 4) {
      return res.status(400).json({ error: 'PIN / Password must be at least 4 characters.' });
    }

    const cleanPhone = String(phone).trim().replace(/[^0-9]/g, '');
    if (cleanPhone.length < 6 || cleanPhone.length > 15) {
      return res.status(400).json({ error: 'Valid mobile number (6-15 digits) is required.' });
    }

    const existing = await queryOne(`SELECT id FROM users WHERE phone = ?`, [cleanPhone]);
    if (existing) {
      return res.status(409).json({ error: 'User with this mobile already exists.' });
    }

    // User-login limit of the agency's plan
    try { await assertUserQuota(req, tenantId); } catch (e) { if (sendPlanError(res, e)) return; throw e; }

    const roleMap = {
      'Shop Admin': { code: 'shop_admin', label: 'Owner / Partner', perm: 'Full Control' },
      'Munshi (Data Entry)': { code: 'munshi', label: 'Munshi / Operations', perm: 'Arrivals, Sales & Slips' },
      'Accountant (Cashier)': { code: 'accountant', label: 'Accountant / Cashier', perm: 'Bahi-Khata & Rokad' }
    };

    const rInfo = roleMap[role] || { code: 'munshi', label: 'Staff Member', perm: 'Standard Access' };
    const newStaffId = 'STAFF-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
    const hashedSecret = await bcrypt.hash(rawSecret, 10);

    await run(`
      INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      newStaffId,
      tenantId,
      name.trim(),
      `${cleanPhone}@mandi.in`,
      cleanPhone,
      hashedSecret,
      hashedSecret,
      rInfo.code,
      role,
      rInfo.perm
    ]);

    res.status(201).json({
      message: `Staff member "${name}" added with role "${role}".`,
      member: {
        id: newStaffId,
        name: name.trim(),
        role: rInfo.code,
        role_label: role,
        phone: cleanPhone
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to add staff member.');
  }
});

// 5b. Reset a staff member's PIN (agency owner / super admin). Body: { newPin?, mustChange? }.
//     Without newPin a 6-digit temporary PIN is made and returned once. Your own PIN is changed
//     with "Change PIN" (it needs the current one), not here.
router.post('/:id/team/:userId/reset-pin', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });
    if (req.user.isImpersonating) {
      return res.status(403).json({ error: 'Audit view is read-only.' });
    }
    if (req.params.userId === req.user.id) {
      return res.status(400).json({ error: 'Use "Change PIN" to change your own PIN.', code: 'OWN_ACCOUNT' });
    }
    const member = await queryOne(`SELECT id, role FROM users WHERE id = ? AND tenant_id = ?`, [req.params.userId, req.params.id]);
    if (!member || member.role === 'super_admin') {
      return res.status(404).json({ error: 'Staff member not found in this agency.' });
    }
    const result = await resetUserSecret({
      userId: member.id,
      newPin: req.body?.newPin,
      mustChange: req.body?.mustChange !== false,
      actor: req.user,
      ipAddress: req.ip
    });
    res.json({
      message: `PIN reset for ${result.user.name}.`,
      userId: result.user.id,
      pin: result.secret,
      generated: result.generated,
      mustChange: result.mustChange
    });
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Could not reset the PIN.');
  }
});

// 6. Delete Team Member (Strictly Agency Admin or Super Admin; cannot self-delete)
router.delete('/:id/team/:userId', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    if (req.params.userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot remove your own active admin account.' });
    }

    await run(`DELETE FROM users WHERE id = ? AND tenant_id = ? AND role != 'super_admin'`, [req.params.userId, req.params.id]);
    res.json({ message: 'Staff member removed.' });
  } catch (err) {
    return sendSafeError(res, err, 'Could not remove staff member.');
  }
});

// 7. Switch plan without online payment.
// Agency admins may only move to the Free plan here; paid plans are activated
// by /api/payments after Razorpay confirms the payment. Super admins may set any plan.
router.post('/:id/subscribe', authenticate, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const access = await verifyTenantAccess(req, tenantId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const quote = quotePlan(req.body.plan, req.body.billingCycle);
    if (!quote) {
      return res.status(400).json({ error: 'Invalid subscription plan.' });
    }
    if (quote.total > 0 && req.user.role !== 'super_admin') {
      return res.status(402).json({ error: 'Payment is required for this plan. Please pay online to activate it.', code: 'PAYMENT_REQUIRED' });
    }

    const paymentMethod = quote.total > 0 ? 'ADMIN' : 'FREE';
    const validUntil = await applySubscription(tenantId, quote, { paymentMethod, amountPaid: 0 });

    res.json({
      message: `Plan changed to ${quote.plan} (${quote.billingCycle}).`,
      plan: quote.plan,
      billingCycle: quote.billingCycle,
      status: 'Active',
      validUntil,
      amountPaid: 0,
      paymentMethod
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to process plan subscription.');
  }
});

module.exports = router;
