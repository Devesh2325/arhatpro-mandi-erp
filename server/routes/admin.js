const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { query, queryOne, run } = require('../database/db');
const { requireHiddenRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { PLAN_PRICES, CYCLE_DAYS, LEGACY_PLANS, TRIAL_PLAN, trialDays, normalizePlan, normalizeCycle, computePlanState, monthlyValue } = require('../utils/plans');
const { withPlanState } = require('../utils/planAccess');
const { EXTRAS, OVERRIDE_VALUES, parseOverrides } = require('../utils/extras');
const { todayIST, toDateStr } = require('../utils/dates');
const { resetUserSecret } = require('../utils/passwords');
const { sendEmail, emailStatus, isValidEmail } = require('../utils/mailer');
const { listFollowups } = require('../utils/followups');
const { refreshSiteSettings, saveSiteSetting, resetSiteSetting, SettingError, SECTION_IDS, DEFAULT_PLAN_PRICES, DEFAULT_BUSINESS, businessInUse, gstInUse } = require('../utils/siteSettings');
const { DEFAULT_PLAN_LIMITS, DEFAULT_TRIAL_DAYS } = require('../utils/plans');
const { secretsStatus, saveSecrets, SecretError } = require('../utils/secrets');
const { listErrors, clearErrors, countErrorsSince } = require('../utils/errorLog');
const { buildBackupFile } = require('../utils/backup');
const { DEFAULT_LEGAL_TEXT } = require('../utils/legalPages');
const { GST_STATES } = require('../utils/invoice');
const paymentRoutes = require('./payments');
const systemRoutes = require('./system');

// Hide all admin endpoints behind 404 unless verified as Platform Super Admin
router.use(requireHiddenRole('super_admin'));

// Blog posts and plan-expiry follow-ups (same guard)
router.use(require('./adminContent'));

// 1. Super Admin Overview Metrics
router.get('/metrics', async (req, res) => {
  try {
    const tenants = await query(`SELECT t.id, t.status, s.plan, s.valid_until, s.billing_cycle, s.status as sub_status FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id`);
    const pendingReqs = await query(`SELECT COUNT(*) as count FROM pending_requests WHERE status = 'Pending'`);
    const newLeads = await queryOne(`SELECT COUNT(*) as count FROM demo_leads WHERE status = 'New'`);
    const pinRequests = await queryOne(`SELECT COUNT(*) as count FROM password_reset_requests WHERE status = 'Pending'`);
    const today = todayIST();
    // Follow-ups not yet done in the last few days (the menu badge)
    const followups = await listFollowups(today);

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
      pendingCount: pendingReqs[0] ? Number(pendingReqs[0].count) || 0 : 0,
      newLeadsCount: Number(newLeads?.count) || 0,
      pinRequestCount: Number(pinRequests?.count) || 0,
      followupCount: followups.filter(f => !f.recentlyContacted).length,
      followupTotal: followups.length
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

    res.json({ message: `Extended subscription by +${days} days. Valid till: ${newValidUntil}`, newValidUntil });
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

// 5b. Extras for one agency (crates, chambers, driver freight, agent), over what its plan gives.
// Body: { showCrates: 'on' | 'off' | 'plan', ... }; 'plan' (or null) goes back to the plan. Keys left out stay.
router.put('/tenants/:tenantId/extras', async (req, res) => {
  try {
    const tenantId = req.params.tenantId;
    const t = await queryOne(`SELECT id, feature_overrides FROM tenants WHERE id = ?`, [tenantId]);
    if (!t) return res.status(404).json({ error: 'Agency not found.' });

    const body = req.body || {};
    const overrides = parseOverrides(t.feature_overrides);
    for (const key of Object.keys(body)) {
      const value = body[key];
      if (!EXTRAS.includes(key) || !(value === null || value === 'plan' || OVERRIDE_VALUES.includes(value))) {
        return res.status(400).json({ error: 'Please choose on, off or as per plan for each part.', code: 'BAD_EXTRAS' });
      }
      if (value === null || value === 'plan') delete overrides[key];
      else overrides[key] = value;
    }
    await run(`UPDATE tenants SET feature_overrides = ? WHERE id = ?`, [JSON.stringify(overrides), tenantId]);

    const row = await queryOne(
      `SELECT t.*, s.plan, s.valid_until, s.price, s.status as sub_status, s.billing_cycle
       FROM tenants t LEFT JOIN subscriptions s ON t.id = s.tenant_id WHERE t.id = ?`,
      [tenantId]
    );
    res.json({ message: 'Extras for this agency are saved.', tenant: withPlanState(row) });
  } catch (err) {
    return sendSafeError(res, err, 'Could not save the extras.');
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

// 6b. Website enquiries (demo requests from the landing page): list, history, email replies, notes
const LEAD_STATUSES = ['New', 'Contacted', 'Converted', 'Closed'];
const LEAD_FIELDS = `l.id, l.name, l.phone, l.email, l.mandi_name, l.business_type, l.message, l.language, l.status, l.created_at, l.updated_at`;
const actorName = (req) => req.user?.name || req.user?.id || null;
const nowIso = () => new Date().toISOString();

// ?status=New|Contacted|Converted|Closed  ?q= searches name, phone, email, mandi and message
router.get('/leads', async (req, res) => {
  try {
    const where = [];
    const params = [];
    if (LEAD_STATUSES.includes(req.query.status)) {
      where.push('l.status = ?');
      params.push(req.query.status);
    }
    const term = String(req.query.q || '').trim().toLowerCase().slice(0, 60).replace(/[%_\\]/g, '');
    if (term) {
      where.push(`(LOWER(COALESCE(l.name, '')) LIKE ? OR COALESCE(l.phone, '') LIKE ? OR LOWER(COALESCE(l.email, '')) LIKE ?
                   OR LOWER(COALESCE(l.mandi_name, '')) LIKE ? OR LOWER(COALESCE(l.message, '')) LIKE ?)`);
      params.push(...Array(5).fill(`%${term}%`));
    }
    const list = await query(
      `SELECT ${LEAD_FIELDS},
              (SELECT COUNT(*) FROM lead_replies r WHERE r.lead_id = l.id AND r.channel = 'email' AND r.status = 'sent') AS reply_count,
              (SELECT COUNT(*) FROM lead_replies r WHERE r.lead_id = l.id) AS history_count,
              (SELECT MAX(r.created_at) FROM lead_replies r WHERE r.lead_id = l.id) AS last_activity_at
       FROM demo_leads l
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY l.created_at DESC
       LIMIT 500`,
      params
    );
    res.json(list.map(l => ({ ...l, reply_count: Number(l.reply_count) || 0, history_count: Number(l.history_count) || 0 })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch enquiries.');
  }
});

// Whether email replies can be sent (the provider key is set)
router.get('/email-status', (req, res) => {
  res.json(emailStatus());
});

// One enquiry with its full history
router.get('/leads/:id', async (req, res) => {
  try {
    const lead = await queryOne(`SELECT ${LEAD_FIELDS} FROM demo_leads l WHERE l.id = ?`, [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Enquiry not found.' });
    const history = await query(
      `SELECT id, channel, to_address, subject, body, status, error, created_by, created_at
       FROM lead_replies WHERE lead_id = ? ORDER BY created_at ASC, id ASC`,
      [req.params.id]
    );
    res.json({ lead, history });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch the enquiry.');
  }
});

// Change status and/or the email address on file. Body: { status?, email? }
router.put('/leads/:id', async (req, res) => {
  try {
    const lead = await queryOne(`SELECT id FROM demo_leads WHERE id = ?`, [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Enquiry not found.' });

    const sets = [];
    const params = [];
    if (req.body?.status !== undefined) {
      if (!LEAD_STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status.' });
      sets.push('status = ?');
      params.push(req.body.status);
    }
    if (req.body?.email !== undefined) {
      const email = String(req.body.email || '').trim().toLowerCase();
      if (email && !isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.', code: 'INVALID_EMAIL' });
      sets.push('email = ?');
      params.push(email || null);
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update.' });

    sets.push('updated_at = ?');
    params.push(nowIso(), req.params.id);
    await run(`UPDATE demo_leads SET ${sets.join(', ')} WHERE id = ?`, params);
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update the enquiry.');
  }
});

// Reply by email. Body: { subject, body }. The attempt is kept in the history, sent or failed.
router.post('/leads/:id/reply', async (req, res) => {
  try {
    const lead = await queryOne(`SELECT id, email, status FROM demo_leads WHERE id = ?`, [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Enquiry not found.' });
    if (!lead.email) {
      return res.status(400).json({ error: 'This enquiry has no email address. Add one first.', code: 'NO_EMAIL' });
    }
    const subject = String(req.body?.subject || '').trim().slice(0, 200);
    const body = String(req.body?.body || '').trim().slice(0, 4000);
    if (!subject || !body) {
      return res.status(400).json({ error: 'Subject and message are required.', code: 'REPLY_REQUIRED' });
    }

    let sent = null;
    let failure = null;
    try {
      sent = await sendEmail({ to: lead.email, subject, text: body });
    } catch (e) {
      failure = e;
    }

    // "Not set up" is a settings problem, not a failed email: nothing goes in the history
    if (failure && failure.code === 'EMAIL_NOT_CONFIGURED') {
      return res.status(503).json({ error: failure.message, code: failure.code });
    }

    await run(
      `INSERT INTO lead_replies (id, lead_id, channel, to_address, subject, body, status, error, provider_id, created_by, created_at)
       VALUES (?, ?, 'email', ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['lrep-' + crypto.randomUUID(), lead.id, lead.email, subject, body, failure ? 'failed' : 'sent',
        failure ? String(failure.message).slice(0, 500) : null, sent?.id || null, actorName(req), nowIso()]
    );

    if (failure) {
      return res.status(failure.status || 502).json({ error: failure.message, code: failure.code || 'EMAIL_FAILED' });
    }

    // A new enquiry that got an answer is now "Contacted"
    const newStatus = lead.status === 'New' ? 'Contacted' : lead.status;
    await run(`UPDATE demo_leads SET status = ?, updated_at = ? WHERE id = ?`, [newStatus, nowIso(), lead.id]);
    res.json({ ok: true, status: newStatus, message: `Email sent to ${lead.email}.` });
  } catch (err) {
    return sendSafeError(res, err, 'Could not send the reply.');
  }
});

// Internal note (call made, WhatsApp sent, follow-up date...). Body: { body }
router.post('/leads/:id/notes', async (req, res) => {
  try {
    const lead = await queryOne(`SELECT id FROM demo_leads WHERE id = ?`, [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Enquiry not found.' });
    const body = String(req.body?.body || '').trim().slice(0, 2000);
    if (!body) return res.status(400).json({ error: 'The note is empty.', code: 'NOTE_REQUIRED' });
    await run(
      `INSERT INTO lead_replies (id, lead_id, channel, body, status, created_by, created_at)
       VALUES (?, ?, 'note', ?, 'saved', ?, ?)`,
      ['lrep-' + crypto.randomUUID(), lead.id, body, actorName(req), nowIso()]
    );
    await run(`UPDATE demo_leads SET updated_at = ? WHERE id = ?`, [nowIso(), lead.id]);
    res.status(201).json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not save the note.');
  }
});

// Delete an enquiry (spam, duplicates) with its history
router.delete('/leads/:id', async (req, res) => {
  try {
    const r = await run(`DELETE FROM demo_leads WHERE id = ?`, [req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Enquiry not found.' });
    await run(`DELETE FROM lead_replies WHERE lead_id = ?`, [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not delete the enquiry.');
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
    trialEnd.setUTCDate(trialEnd.getUTCDate() + trialDays());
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
      message: `Approved. Workspace for "${reqItem.firm_name}" is live. Temporary PIN: ${tempPin}`,
      tenantId
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to approve application.');
  }
});

// 7b. Reject an access request (it leaves the pending list)
router.post('/requests/:id/reject', async (req, res) => {
  try {
    const r = await run(`UPDATE pending_requests SET status = 'Rejected' WHERE id = ? AND status = 'Pending'`, [req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Request not found or already handled.' });
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to reject application.');
  }
});

// 7c. Website settings: text, contact details, sections, SEO and plan prices (see utils/siteSettings.js)
router.get('/site', async (req, res) => {
  try {
    const settings = await refreshSiteSettings(true);
    const rows = await query(`SELECT setting_key, updated_at, updated_by FROM site_settings`);
    const updated = {};
    for (const r of rows) updated[r.setting_key] = { at: r.updated_at, by: r.updated_by };
    res.json({
      settings,
      updated,
      defaults: { pricing: { Starter: DEFAULT_PLAN_PRICES.Starter, Pro: DEFAULT_PLAN_PRICES.Pro, Enterprise: DEFAULT_PLAN_PRICES.Enterprise } },
      sectionIds: SECTION_IDS
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the website settings.');
  }
});

// Body: { value } — the whole setting (e.g. every changed text), replacing what was saved
router.put('/site/:key', async (req, res) => {
  try {
    const value = await saveSiteSetting(req.params.key, req.body?.value, actorName(req));
    res.json({ ok: true, value });
  } catch (err) {
    if (err instanceof SettingError) return res.status(400).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Could not save the website settings.');
  }
});

// Back to the built-in default
router.delete('/site/:key', async (req, res) => {
  try {
    await resetSiteSetting(req.params.key);
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SettingError) return res.status(400).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Could not reset the website settings.');
  }
});

// 7d. Business & payments: business / GST details, plan limits, legal pages (saved through /site/:key),
//     keys for Razorpay and email (saved encrypted), errors, backup, payments received
router.get('/business', async (req, res) => {
  try {
    const settings = await refreshSiteSettings(true);
    const rows = await query(`SELECT setting_key, updated_at, updated_by FROM site_settings WHERE setting_key IN ('business', 'plans', 'legal', 'contact')`);
    const updated = {};
    for (const r of rows) updated[r.setting_key] = { at: r.updated_at, by: r.updated_by };
    const cfg = paymentRoutes.gatewayConfig();
    let errors24h = 0;
    try { errors24h = await countErrorsSince(new Date(Date.now() - 86400000).toISOString()); } catch (e) { /* table not ready */ }
    let lastDaily = null;
    try { lastDaily = await systemRoutes.dailyStatus(); } catch (e) { /* none yet */ }
    res.json({
      settings: {
        business: settings.business || null,
        plans: settings.plans || null,
        legal: settings.legal || null,
        contact: settings.contact || null
      },
      inUse: { business: businessInUse(settings), gstPct: gstInUse(settings) },
      defaults: {
        business: DEFAULT_BUSINESS,
        plans: { trialDays: DEFAULT_TRIAL_DAYS, limits: DEFAULT_PLAN_LIMITS },
        legal: DEFAULT_LEGAL_TEXT
      },
      updated,
      states: GST_STATES,
      secrets: secretsStatus(),
      encryptionReady: Boolean(String(process.env.CONFIG_SECRET || process.env.JWT_SECRET || '').trim()),
      email: emailStatus(),
      razorpay: { enabled: cfg.enabled, testMode: cfg.enabled && cfg.testMode, webhook: Boolean(cfg.webhookSecret) },
      daily: { configured: Boolean(String(process.env.CRON_SECRET || '').trim()), last: lastDaily },
      errors24h
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the business settings.');
  }
});

// Body: { values: { razorpay_key_secret: '…', email_from: '' } }: a value sets the key, '' removes the saved one
router.put('/secrets', async (req, res) => {
  try {
    const values = req.body?.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return res.status(400).json({ error: 'Nothing to save.' });
    const saved = await saveSecrets(values, actorName(req));
    res.json({ ok: true, saved, secrets: secretsStatus() });
  } catch (err) {
    if (err instanceof SecretError) return res.status(400).json({ error: err.message, code: err.code });
    if (err.status === 503) return res.status(503).json({ error: err.message, code: 'NO_SERVER_SECRET' });
    return sendSafeError(res, err, 'Could not save the keys.');
  }
});

// Are the Razorpay keys in use accepted by Razorpay? (reads one order; changes nothing)
router.post('/secrets/test-razorpay', async (req, res) => {
  const cfg = paymentRoutes.gatewayConfig();
  if (!cfg.enabled) return res.status(400).json({ error: 'Save the Razorpay Key ID and Key Secret first.', code: 'PAYMENTS_NOT_CONFIGURED' });
  try {
    await paymentRoutes.razorpay('GET', '/orders?count=1');
    res.json({ ok: true, testMode: cfg.testMode, message: cfg.testMode ? 'Razorpay accepted the test keys.' : 'Razorpay accepted the live keys.' });
  } catch (err) {
    if (err.gateway && (err.status === 401 || err.status === 403)) {
      return res.status(400).json({ error: 'Razorpay did not accept these keys. Copy the Key ID and Key Secret again from the Razorpay Dashboard.', code: 'RAZORPAY_KEYS_REFUSED' });
    }
    return res.status(502).json({ error: 'Could not reach Razorpay. Please try again in a minute.', code: 'RAZORPAY_UNREACHABLE' });
  }
});

// Body: { to }: sends one test email with the email settings in use
router.post('/secrets/test-email', async (req, res) => {
  try {
    const to = String(req.body?.to || '').trim();
    const result = await sendEmail({
      to,
      subject: 'ArhatPro test email',
      text: 'This is a test email from ArhatPro Super Admin. Email is working.'
    });
    res.json({ ok: true, provider: result.provider, message: 'Test email sent.' });
  } catch (err) {
    if (err.code && err.status && err.status < 600) return res.status(err.status).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Could not send the test email.');
  }
});

router.get('/errors', async (req, res) => {
  try {
    res.json(await listErrors(req.query.limit));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the errors.');
  }
});

router.delete('/errors', async (req, res) => {
  try {
    await clearErrors();
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not clear the errors.');
  }
});

// The whole database as gzipped JSON. It holds every agency's data: the download is private.
router.get('/backup', async (req, res) => {
  try {
    const file = await buildBackupFile();
    res.set({
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${file.filename}"`,
      'Cache-Control': 'no-store'
    });
    res.send(file.buffer);
  } catch (err) {
    return sendSafeError(res, err, 'Could not make the backup.');
  }
});

// Run the daily job now (backup email + summary), e.g. to check it works
router.post('/daily-run', async (req, res) => {
  try {
    res.json(await systemRoutes.runDailyJob());
  } catch (err) {
    return sendSafeError(res, err, 'The daily job failed.');
  }
});

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s;
};

// Plan payments of all agencies, newest first. ?status=paid|failed|created, ?format=csv for the CA
router.get('/payments', async (req, res) => {
  try {
    const params = [];
    let where = '';
    const status = String(req.query.status || '').toLowerCase();
    if (['paid', 'failed', 'created'].includes(status)) {
      where = 'WHERE p.status = ?';
      params.push(status);
    }
    const rows = await query(
      `SELECT p.*, t.firm_name, t.gstin AS tenant_gstin FROM payments p LEFT JOIN tenants t ON t.id = p.tenant_id
       ${where} ORDER BY p.created_at DESC LIMIT 2000`,
      params
    );
    if (req.query.format === 'csv') {
      const head = ['Invoice no', 'Paid on', 'Agency', 'Agency GSTIN', 'Plan', 'Billing', 'Amount before GST', 'GST', 'Total', 'Status', 'Test', 'Razorpay payment id'];
      const lines = rows.map((r) => [
        r.invoice_no, r.paid_at ? String(r.paid_at).slice(0, 10) : '', r.firm_name, r.tenant_gstin, r.plan, r.billing_cycle,
        Number(r.base_amount).toFixed(2), Number(r.tax_amount).toFixed(2), Number(r.amount).toFixed(2), r.status,
        Number(r.test_mode) ? 'yes' : 'no', r.razorpay_payment_id
      ].map(csvCell).join(','));
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="arhatpro-payments.csv"' });
      return res.send('\uFEFF' + [head.join(','), ...lines].join('\r\n'));
    }
    res.json(rows.map((r) => ({ ...paymentRoutes.publicPayment(r), tenantId: r.tenant_id, firmName: r.firm_name, errorReason: r.error_reason })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the payments.');
  }
});

router.get('/payments/:id/invoice', async (req, res) => {
  try {
    const row = await queryOne(`SELECT * FROM payments WHERE id = ?`, [req.params.id]);
    if (!row || row.status !== 'paid') return res.status(404).json({ error: 'Invoice not found.' });
    res.json(await paymentRoutes.invoiceFor(row));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the invoice.');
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
