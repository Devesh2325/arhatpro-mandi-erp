const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, queryOne, run } = require('../database/db');
const { requireHiddenRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { PLAN_PRICES, normalizePlan } = require('../utils/plans');

// Hide all admin endpoints behind 404 unless verified as Platform Super Admin
router.use(requireHiddenRole('super_admin'));

// 1. Super Admin Overview Metrics
router.get('/metrics', async (req, res) => {
  try {
    const tenants = await query(`SELECT t.*, s.plan, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id`);
    const pendingReqs = await query(`SELECT COUNT(*) as count FROM pending_requests WHERE status = 'Pending'`);

    const totalAgencies = tenants.length;
    const activeAgencies = tenants.filter(t => t.status !== 'Suspended').length;
    const monthlyCount = tenants.filter(t => (t.plan || 'Monthly') === 'Monthly').length;
    const yearlyCount = tenants.filter(t => t.plan === 'Yearly').length;
    const enterpriseCount = tenants.filter(t => t.plan === 'Enterprise').length;

    const mrr = (monthlyCount * 1999) + (yearlyCount * (19999 / 12)) + (enterpriseCount * (49999 / 12));

    res.json({
      totalAgencies,
      activeAgencies,
      monthlyCount,
      yearlyCount,
      enterpriseCount,
      estimatedMrr: Math.round(mrr),
      pendingCount: pendingReqs[0] ? pendingReqs[0].count : 0
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch admin metrics.');
  }
});

// 2. All Tenants Directory
router.get('/tenants', async (req, res) => {
  try {
    const list = await query(`
      SELECT t.*, s.plan, s.valid_until, s.price, s.status as sub_status 
      FROM tenants t 
      LEFT JOIN subscriptions s ON t.id = s.tenant_id 
      ORDER BY t.created_at DESC
    `);
    res.json(list);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch tenants.');
  }
});

// 3. Update Subscription Plan
router.put('/subscriptions/:tenantId', async (req, res) => {
  try {
    const tenantId = req.params.tenantId;

    // Current plans use the shared price list (monthly price); the legacy
    // Monthly / Yearly plan names are still accepted for older agencies.
    const LEGACY_PRICES = { Monthly: 1999, Yearly: 19999 };
    const plan = normalizePlan(req.body.plan) || (Object.prototype.hasOwnProperty.call(LEGACY_PRICES, req.body.plan) ? req.body.plan : null);
    if (!plan) {
      return res.status(400).json({ error: 'Invalid subscription plan.' });
    }
    const price = PLAN_PRICES[plan] ? PLAN_PRICES[plan].monthly : LEGACY_PRICES[plan];

    await run(`
      UPDATE subscriptions SET plan = ?, price = ?, status = 'Active' WHERE tenant_id = ?
    `, [plan, price, tenantId]);

    res.json({ message: `Subscription for agency updated to ${plan} (₹${price.toLocaleString('en-IN')})!` });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update subscription.');
  }
});

// 4. Extend Subscription Validity
router.post('/subscriptions/:tenantId/extend', async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.body.days, 10) || 30, 1), 3650);
    const tenantId = req.params.tenantId;

    const sub = await queryOne(`SELECT * FROM subscriptions WHERE tenant_id = ?`, [tenantId]);
    let currentExpiry = sub && sub.valid_until ? new Date(sub.valid_until) : new Date();
    if (isNaN(currentExpiry.getTime()) || currentExpiry < new Date()) {
      currentExpiry = new Date();
    }

    currentExpiry.setDate(currentExpiry.getDate() + days);
    const newValidUntil = currentExpiry.toISOString().split('T')[0];

    await run(`
      UPDATE subscriptions SET valid_until = ?, status = 'Active' WHERE tenant_id = ?
    `, [newValidUntil, tenantId]);

    res.json({ message: `Extended subscription by +${days} days! Valid till: ${newValidUntil}`, newValidUntil });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to extend subscription.');
  }
});

// 5. Toggle Agency Status (Active / Suspended)
router.put('/tenants/:tenantId/status', async (req, res) => {
  try {
    const tenantId = req.params.tenantId;
    const t = await queryOne(`SELECT status FROM tenants WHERE id = ?`, [tenantId]);
    if (!t) return res.status(404).json({ error: 'Agency not found.' });

    const newStatus = t.status === 'Suspended' ? 'Active' : 'Suspended';
    await run(`UPDATE tenants SET status = ? WHERE id = ?`, [newStatus, tenantId]);
    await run(`UPDATE subscriptions SET status = ? WHERE tenant_id = ?`, [newStatus, tenantId]);

    res.json({ message: `Agency status changed to ${newStatus}.`, newStatus });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to toggle agency status.');
  }
});

// 6. Pending Access Applications
router.get('/requests', async (req, res) => {
  try {
    const list = await query(`SELECT * FROM pending_requests WHERE status = 'Pending' ORDER BY requested_at DESC`);
    res.json(list);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch requests.');
  }
});

// 6b. Demo requests submitted from the landing page
router.get('/leads', async (req, res) => {
  try {
    const list = await query(`SELECT id, name, phone, mandi_name, business_type, message, language, status, created_at FROM demo_leads ORDER BY created_at DESC LIMIT 200`);
    res.json(list);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch demo requests.');
  }
});

router.put('/leads/:id', async (req, res) => {
  try {
    const status = ['New', 'Contacted', 'Closed'].includes(req.body?.status) ? req.body.status : null;
    if (!status) return res.status(400).json({ error: 'Invalid status.' });
    await run(`UPDATE demo_leads SET status = ? WHERE id = ?`, [status, req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update demo request.');
  }
});

// 7. Approve Access Request
router.post('/requests/:id/approve', async (req, res) => {
  try {
    const reqItem = await queryOne(`SELECT * FROM pending_requests WHERE id = ?`, [req.params.id]);
    if (!reqItem) return res.status(404).json({ error: 'Request not found.' });

    const tenantId = 'tenant-' + Date.now();
    const userId = 'usr-' + Date.now();

    const now = new Date();
    now.setDate(now.getDate() + 30);
    const validUntil = now.toISOString().split('T')[0];

    // Generate random 6-digit temporary PIN and hash with bcrypt
    const tempPin = String(crypto.randomInt(100000, 999999));
    const hashedPin = await bcrypt.hash(tempPin, 10);

    // Create Tenant
    await run(`
      INSERT INTO tenants (id, firm_name, proprietor, shop_no, mandi_name, apmc_license_no, phone, theme_color, status, owner_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'emerald', 'Active', ?)
    `, [tenantId, reqItem.firm_name, reqItem.proprietor, reqItem.shop_no, reqItem.mandi_name, reqItem.apmc_license_no, reqItem.phone, userId]);

    // Create Subscription
    await run(`
      INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price)
      VALUES (?, ?, 'Monthly', 'Active', ?, 1999)
    `, ['sub-' + Date.now(), tenantId, validUntil]);

    // Create Shop Admin User with hashed PIN
    await run(`
      INSERT INTO users (id, tenant_id, name, email, phone, pin, password, role, role_label, permissions)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'shop_admin', 'Agency Owner / Partner', 'Full Control')
    `, [userId, tenantId, `${reqItem.proprietor} (${reqItem.firm_name})`, `${reqItem.phone}@mandi.in`, reqItem.phone, hashedPin, hashedPin]);

    // Update request status
    await run(`UPDATE pending_requests SET status = 'Approved' WHERE id = ?`, [req.params.id]);

    res.json({
      message: `Approved! Workspace for "${reqItem.firm_name}" is live. Temporary PIN: ${tempPin}`,
      tenantId
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to approve application.');
  }
});

module.exports = router;
