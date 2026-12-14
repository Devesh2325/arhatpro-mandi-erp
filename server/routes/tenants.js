const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { query, queryOne, run } = require('../database/db');
const { authenticate } = require('../middleware/auth');
const { sanitizeSafeUrl, sendSafeError } = require('../middleware/security');

async function verifyTenantAccess(req, targetTenantId, { requireAdmin = false } = {}) {
  const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [targetTenantId]);
  if (!tenant) {
    return { allowed: false, status: 404, error: 'Agency not found.' };
  }
  if (req.user.role === 'super_admin') {
    return { allowed: true, tenant };
  }
  const isMemberOrOwner = req.user.tenantId === targetTenantId || tenant.owner_user_id === req.user.id;
  if (!isMemberOrOwner) {
    return { allowed: false, status: 403, error: 'Access denied: You do not own this agency workspace.' };
  }
  if (requireAdmin && req.user.role !== 'shop_admin') {
    return { allowed: false, status: 403, error: 'Unauthorized: Only Agency Admins can perform this action.' };
  }
  return { allowed: true, tenant };
}

// 1. List Accessible Tenants for Current User (Strict Multi-Tenant Isolation)
router.get('/', authenticate, async (req, res) => {
  try {
    const { role, id, tenantId, isImpersonating } = req.user;

    if (isImpersonating && tenantId) {
      const tenant = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
        [tenantId]
      );
      return res.json(tenant);
    }

    if (role === 'super_admin') {
      const all = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id ORDER BY t.created_at DESC`
      );
      return res.json(all);
    }

    if (role === 'shop_admin') {
      const owned = await query(
        `SELECT t.*, s.plan, s.valid_until, s.status as sub_status 
         FROM tenants t 
         LEFT JOIN subscriptions s ON t.id = s.tenant_id 
         WHERE t.owner_user_id = ? OR t.id = ?
         ORDER BY t.created_at DESC`,
        [id, tenantId]
      );
      return res.json(owned);
    }

    const staffShop = await query(
      `SELECT t.*, s.plan, s.valid_until, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
      [tenantId]
    );
    res.json(staffShop);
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
      `SELECT t.*, s.plan, s.valid_until, s.status as sub_status 
       FROM tenants t 
       LEFT JOIN subscriptions s ON t.id = s.tenant_id 
       WHERE t.id = ?`,
      [req.params.id]
    );
    res.json(tenant);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch agency details.');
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

    // Validate safe logo URL if supplied
    const safeLogoUrl = logo_url !== undefined ? sanitizeSafeUrl(logo_url) : undefined;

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
      rates.loading_palledari_per_unit, rates.interest_rate_annual, rates.credit_days,
      bill_format, bill_disclaimer, logo_icon, safeLogoUrl, theme_color,
      targetWorkspaceConfig, targetBusinessType, onboarding_completed,
      tId
    ]);

    const updated = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tId]);
    res.json({ message: 'White-Label branding and settings updated!', tenant: updated });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update settings.');
  }
});

// 4. Team & Staff List (Strictly isolated to tenant members/admins)
router.get('/:id/team', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id);
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const members = await query(
      `SELECT id, tenant_id, name, email, phone, role, role_label, permissions, created_at 
       FROM users 
       WHERE tenant_id = ?`,
      [req.params.id]
    );
    res.json(members);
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
      message: `Staff member "${name}" added with role "${role}"!`,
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

// 6. Delete Team Member (Strictly Agency Admin or Super Admin; cannot self-delete)
router.delete('/:id/team/:userId', authenticate, async (req, res) => {
  try {
    const access = await verifyTenantAccess(req, req.params.id, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    if (req.params.userId === req.user.id) {
      return res.status(400).json({ error: 'Cannot remove your own active admin account.' });
    }

    await run(`DELETE FROM users WHERE id = ? AND tenant_id = ? AND role != 'super_admin'`, [req.params.userId, req.params.id]);
    res.json({ message: 'Staff member removed successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Could not remove staff member.');
  }
});

// 7. Subscribe / Upgrade Plan (Strictly Agency Admin or Super Admin of that tenant)
router.post('/:id/subscribe', authenticate, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const access = await verifyTenantAccess(req, tenantId, { requireAdmin: true });
    if (!access.allowed) return res.status(access.status).json({ error: access.error });

    const { plan, billingCycle, paymentMethod } = req.body;

    const validPlans = {
      'Free': { monthly: 0, yearly: 0, label: 'Free / Trial Tier' },
      'Starter': { monthly: 999, yearly: 9999, label: 'Arhat Starter Tier' },
      'Pro': { monthly: 2499, yearly: 24999, label: 'Arhat Pro Professional Tier' },
      'Enterprise': { monthly: 5999, yearly: 59999, label: 'Mandi Enterprise Multi-Shop Tier' }
    };

    const targetPlan = validPlans[plan] ? plan : 'Pro';
    const cycle = billingCycle === 'yearly' ? 'yearly' : 'monthly';
    const price = validPlans[targetPlan][cycle];
    const taxAmount = Math.round(price * 0.18);
    const totalAmount = price + taxAmount;

    const durationDays = cycle === 'yearly' ? 365 : 30;
    const expiryDate = new Date();
    expiryDate.setDate(expiryDate.getDate() + durationDays);
    const validUntilStr = expiryDate.toISOString().split('T')[0];
    const invoiceNo = `INV-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    const existing = await queryOne(`SELECT id FROM subscriptions WHERE tenant_id = ?`, [tenantId]);
    if (existing) {
      await run(`
        UPDATE subscriptions SET
          plan = ?,
          status = 'Active',
          valid_until = ?,
          price = ?,
          billing_cycle = ?,
          amount_paid = ?,
          payment_method = ?
        WHERE tenant_id = ?
      `, [targetPlan, validUntilStr, totalAmount, cycle, totalAmount, paymentMethod || 'UPI', tenantId]);
    } else {
      await run(`
        INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
        VALUES (?, ?, ?, 'Active', ?, ?, ?, ?, ?)
      `, ['SUB-' + Date.now(), tenantId, targetPlan, validUntilStr, totalAmount, cycle, totalAmount, paymentMethod || 'UPI']);
    }

    res.json({
      message: `Congratulations! Plan successfully upgraded to ${targetPlan} (${cycle})!`,
      plan: targetPlan,
      billingCycle: cycle,
      status: 'Active',
      validUntil: validUntilStr,
      amountPaid: totalAmount,
      invoiceNo,
      paymentMethod: paymentMethod || 'UPI'
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to process plan subscription.');
  }
});

module.exports = router;
