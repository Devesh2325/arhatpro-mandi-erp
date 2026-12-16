// Plan expiry follow-ups for the super admin: agencies whose trial or paid plan ends soon, is in its
// grace days, or ended recently. Worked out live from the plans (nothing scheduled), so the list is
// always current. Calls / WhatsApp reminders are noted in tenant_followups.

const { query } = require('../database/db');
const { computePlanState } = require('./plans');

const AHEAD_DAYS = 7;      // ends within the next 7 days
const BACK_DAYS = 30;      // ended within the last 30 days
const RECENT_DAYS = 3;     // a follow-up in the last 3 days counts as "done for now"

// Most urgent first
const REASON_ORDER = ['grace', 'plan_ending', 'trial_ending', 'expired', 'trial_ended'];

function followupReason(st) {
  if (st.daysLeft === null || st.daysLeft === undefined) return null;
  if (st.state === 'grace') return 'grace';
  if (st.state === 'active' && st.daysLeft <= AHEAD_DAYS) return 'plan_ending';
  if (st.state === 'trial' && st.daysLeft <= AHEAD_DAYS) return 'trial_ending';
  if (st.state === 'expired' && st.daysLeft >= -BACK_DAYS) return 'expired';
  if (st.state === 'trial_ended' && st.daysLeft >= -BACK_DAYS) return 'trial_ended';
  return null;
}

const toIso = (v) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

/**
 * Agencies to follow up today, most urgent first:
 * { tenantId, firmName, ownerName, phone, email, plan, state, reason, validUntil, daysLeft,
 *   graceDaysLeft, lastFollowupAt, lastFollowupNote, followupCount, recentlyContacted }
 */
async function listFollowups(today) {
  const rows = await query(`
    SELECT t.id, t.firm_name, t.proprietor, t.phone AS firm_phone, t.status,
           s.plan, s.valid_until, s.billing_cycle,
           u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email
    FROM tenants t
    LEFT JOIN subscriptions s ON s.tenant_id = t.id
    LEFT JOIN users u ON u.id = t.owner_user_id
  `);

  const due = [];
  for (const r of rows) {
    if (String(r.status || '').toLowerCase() === 'suspended') continue;
    const st = computePlanState(r, today);
    const reason = followupReason(st);
    if (!reason) continue;
    due.push({ row: r, st, reason });
  }
  if (!due.length) return [];

  // Latest note per agency (one query)
  const ids = due.map(d => d.row.id);
  const notes = await query(
    `SELECT tenant_id, note, created_at FROM tenant_followups WHERE tenant_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC`,
    ids
  );
  const latest = {};
  const counts = {};
  for (const n of notes) {
    counts[n.tenant_id] = (counts[n.tenant_id] || 0) + 1;
    if (!latest[n.tenant_id]) latest[n.tenant_id] = n;
  }

  const recentCutoff = Date.now() - RECENT_DAYS * 86400000;
  const list = due.map(({ row, st, reason }) => {
    const last = latest[row.id];
    const lastAt = last ? toIso(last.created_at) : null;
    const ownerEmail = String(row.owner_email || '');
    return {
      tenantId: row.id,
      firmName: row.firm_name,
      ownerName: row.proprietor || row.owner_name || '',
      phone: row.owner_phone || row.firm_phone || '',
      // Logins made from a mobile number get a placeholder @mandi.in address: not a real inbox
      email: ownerEmail && !ownerEmail.endsWith('@mandi.in') ? ownerEmail : '',
      plan: st.plan,
      state: st.state,
      reason,
      validUntil: st.validUntil,
      daysLeft: st.daysLeft,
      graceDaysLeft: st.graceDaysLeft,
      lastFollowupAt: lastAt,
      lastFollowupNote: last ? last.note : null,
      followupCount: counts[row.id] || 0,
      recentlyContacted: !!lastAt && new Date(lastAt).getTime() >= recentCutoff
    };
  });

  list.sort((a, b) =>
    (REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason)) ||
    (Math.abs(a.daysLeft) - Math.abs(b.daysLeft)) ||
    String(a.firmName).localeCompare(String(b.firmName))
  );
  return list;
}

module.exports = { listFollowups, followupReason, AHEAD_DAYS, BACK_DAYS, RECENT_DAYS };
