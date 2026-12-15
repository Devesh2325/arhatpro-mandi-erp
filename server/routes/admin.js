const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, queryOne, run } = require('../database/db');
const { requireHiddenRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { PLAN_PRICES, CYCLE_DAYS, LEGACY_PLANS, TRIAL_PLAN, TRIAL_DAYS, normalizePlan, normalizeCycle, computePlanState, monthlyValue } = require('../utils/plans');
const { withPlanState } = require('../utils/planAccess');
const { todayIST, toDateStr } = require('../utils/dates');
const { resetUserSecret } = require('../utils/passwords');

// Hide all admin endpoints behind 404 unless verified as Platform Super Admin
router.use(requireHiddenRole('super_admin'));

// 1. Super Admin Overview Metrics
router.get('/metrics', async (req, res) => {
  try {
    const tenants = await query(`SELECT t.id, t.status, s.plan, s.valid_until, s.billing_cycle, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id`);
    const pendingReqs = await query(`SELECT COUNT(*) as count FROM pending_requests WHERE status = 'Pending'`);
    const today = todayIST();

    const totalAgencies = tenants.length;
    const activeAgencies = tenants.filter(t => t.status !== 'Suspended').length;

    // Agencies by the plan they are on now, plus trials, ended plans and revenue from paid plans in use
    const planCounts = { Free: 0, Starter: 0, Pro: 0, Enterprise: 0 };
    const stateCounts = { free: 0, trial: 0, active: 0, grace: 0, trial_ended: 0, expired: 0 };
    let mrr = 0;
    for (const t of tenants) {
      if (t.status === 'Suspended') continue;
      const st = computePlanState(t, today);
      planCounts[st.effectivePlan] = (planCounts[st.effectivePlan] || 0) + 1;
      stateCounts[st.state] = (stateCounts[st.state] || 0) + 1;
      mrr += monthlyValue(t, today);
    }

    res.json({
      totalAgencies,
      activeAgencies,
      planCounts,
      stateCounts,
      trialCount: stateCounts.trial,
      expiringCount: stateCounts.grace,
      enterpriseCount: planCounts.Enterprise,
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
      SELECT t.*, s.plan, s.valid_until, s.price, s.status as sub_status, s.billing_cycle
      FROM tenants t
      LEFT JOIN subscriptions s ON t.id = s.tenant_id
      ORDER BY t.created_at DESC
    `);
    const today = todayIST();
    res.json(list.map(row => withPlanState(row, today)));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch tenants.');
  }
});

// 3. Update Subscription Plan
router.put('/subscriptions/:tenantId', async (req, res) => {
  try {
    const tenantId = req.params.tenantId;
    const tenant = await queryOne(`SELECT id FROM tenants WHERE id = ?`, [tenantId]);
    if (!tenant) return res.status(404).json({ error: 'Agency not found.' });

    // Plans from the current price list; old Monthly / Yearly names mean Pro
    const rawPlan = String(req.body.plan || '').trim();
    const plan = normalizePlan(rawPlan) || LEGACY_PLANS[rawPlan.toLowerCase()] || null;
    if (!plan) {
      return res.status(400).json({ error: 'Invalid subscription plan.' });
    }

    const sub = await queryOne(`SELECT id, plan, valid_until, billing_cycle FROM subscriptions WHERE tenant_id = ?`, [tenantId]);
    const oldCycle = String(sub?.billing_cycle || '').toLowerCase();
    const cycle = normalizeCycle(req.body.billingCycle || (oldCycle === 'trial' ? 'monthly' : oldCycle));
    const price = PLAN_PRICES[plan][cycle];

    // Keep a running paid period; otherwise start one full cycle from today
    // (a trial or the Free plan is not a paid period)
    const today = todayIST();
    const current = sub?.valid_until ? toDateStr(sub.valid_until) : '';
    const wasPaid = sub && normalizePlan(sub.plan) !== 'Free' && oldCycle !== 'trial';
    let validUntil = current;
    if (plan !== 'Free' && (!current || current < today || !wasPaid)) {
      const end = new Date(`${today}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + CYCLE_DAYS[cycle]);
      validUntil = end.toISOString().slice(0, 10);
    }

    if (sub) {
      await run(
        `UPDATE subscriptions SET plan = ?, price = ?, billing_cycle = ?, valid_until = ?, status = 'Active' WHERE tenant_id = ?`,
        [plan, price, cycle, validUntil || null, tenantId]
      );
    } else {
      await run(
        `INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
         VALUES (?, ?, ?, 'Active', ?, ?, ?, 0, 'ADMIN')`,
        ['SUB-' + Date.now() + Math.floor(Math.random() * 1000), tenantId, plan, validUntil || null, price, cycle]
      );
    }

    res.json({
      message: `Subscription for agency updated to ${plan} (${cycle}, ₹${price.toLocaleString('en-IN')})${validUntil ? `, valid till ${validUntil}` : ''}.`,
      plan,
      billingCycle: cycle,
      validUntil: validUntil || null
    });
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

    // Same start as a signup: a free Pro trial
    const trialEnd = new Date(`${todayIST()}T00:00:00Z`);
    trialEnd.setUTCDate(trialEnd.getUTCDate() + TRIAL_DAYS);
    const validUntil = trialEnd.toISOString().slice(0, 10);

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
      INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
      VALUES (?, ?, ?, 'Active', ?, 0, 'trial', 0, 'Trial')
    `, ['sub-' + Date.now(), tenantId, TRIAL_PLAN, validUntil]);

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

// 8. Users & passwords: list every login (never the PIN / password itself)
//    ?q= searches name, email, phone and firm
router.get('/users', async (req, res) => {
  try {
    const term = String(req.query.q || '').trim().toLowerCase().slice(0, 60).replace(/[%_\\]/g, '');
    const params = [];
    let where = '';
    if (term) {
      where = `WHERE LOWER(COALESCE(u.name, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ? OR COALESCE(u.phone, '') LIKE ? OR LOWER(COALESCE(t.firm_name, '')) LIKE ?`;
      params.push(`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`);
    }
    const list = await query(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.phone, u.role, u.role_label, u.created_at,
              COALESCE(u.must_change_pin, 0) AS must_change_pin, t.firm_name, t.status AS tenant_status,
              (SELECT COUNT(*) FROM password_reset_requests r WHERE r.user_id = u.id AND r.status = 'Pending') AS pending_requests
       FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id
       ${where}
       ORDER BY CASE WHEN u.role = 'super_admin' THEN 0 ELSE 1 END, t.firm_name, u.name
       LIMIT 300`,
      params
    );
    res.json(list.map(u => ({ ...u, must_change_pin: Number(u.must_change_pin) || 0, pending_requests: Number(u.pending_requests) || 0 })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch users.');
  }
});

// 9. Set / reset a user's PIN. Body: { newPin? , mustChange? (default true) }.
//    Without newPin a 6-digit temporary PIN is made and returned once, to pass on to the user.
router.post('/users/:id/reset-password', async (req, res) => {
  try {
    const result = await resetUserSecret({
      userId: req.params.id,
      newPin: req.body?.newPin,
      mustChange: req.body?.mustChange !== false,
      actor: req.user,
      ipAddress: req.ip
    });
    res.json({
      message: `PIN / password reset for ${result.user.name}.`,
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

// 10. "Forgot PIN" requests sent from the login screen
router.get('/reset-requests', async (req, res) => {
  try {
    const list = await query(
      `SELECT r.id, r.user_id, r.note, r.status, r.created_at, u.name, u.email, u.phone, u.role, t.firm_name
       FROM password_reset_requests r
       JOIN users u ON u.id = r.user_id
       LEFT JOIN tenants t ON t.id = u.tenant_id
       WHERE r.status = 'Pending'
       ORDER BY r.created_at DESC
       LIMIT 200`
    );
    res.json(list);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch reset requests.');
  }
});

router.post('/reset-requests/:id/dismiss', async (req, res) => {
  try {
    const r = await run(
      `UPDATE password_reset_requests SET status = 'Dismissed', resolved_at = CURRENT_TIMESTAMP, resolved_by = ? WHERE id = ? AND status = 'Pending'`,
      [req.user?.name || req.user?.id || null, req.params.id]
    );
    if (!r.changes) return res.status(404).json({ error: 'Request not found or already handled.' });
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update the request.');
  }
});

module.exports = router;
