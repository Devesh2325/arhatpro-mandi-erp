// Plan enforcement: what an agency's subscription allows, checked on the server.
// Rules (see utils/plans.js): limits come from the *effective* plan, so a trial that ended or a paid
// plan past its grace days falls back to Free limits. Data is never locked or deleted: only new
// gaadi entries over the monthly limit, new logins over the user limit and Pro-only reports are refused.
// The super admin is never limited.
const { queryOne } = require('../database/db');
const { todayIST } = require('./dates');
const { computePlanState, hasFeature, PLAN_LIMITS } = require('./plans');
const { extrasAllowed } = require('./extras');

const planError = (status, code, message, extra = {}) => Object.assign(new Error(message), { status, code, ...extra });

async function getPlanState(tenantId) {
  const sub = tenantId
    ? await queryOne(`SELECT plan, valid_until, billing_cycle, status FROM subscriptions WHERE tenant_id = ?`, [tenantId])
    : null;
  return computePlanState(sub, todayIST());
}

// Start of the current IST calendar month, as a UTC 'YYYY-MM-DD HH:MM:SS' to compare with created_at
function monthStartUtc(today = todayIST()) {
  const start = new Date(`${today.slice(0, 7)}-01T00:00:00+05:30`);
  return start.toISOString().replace('T', ' ').slice(0, 19);
}

async function countMonthlyConsignments(tenantId) {
  const row = await queryOne(
    `SELECT COUNT(*) AS c FROM arrivals WHERE tenant_id = ? AND created_at >= ? AND COALESCE(status, '') <> 'Cancelled'`,
    [tenantId, monthStartUtc()]
  );
  return Number(row?.c) || 0;
}

async function countUsers(tenantId) {
  const row = await queryOne(`SELECT COUNT(*) AS c FROM users WHERE tenant_id = ? AND role <> 'super_admin'`, [tenantId]);
  return Number(row?.c) || 0;
}

// Plan state plus this month's usage, for the Settings usage meter
async function getUsage(tenantId) {
  const [planState, consignments, users] = await Promise.all([
    getPlanState(tenantId), countMonthlyConsignments(tenantId), countUsers(tenantId)
  ]);
  return { ...planState, usage: { consignmentsThisMonth: consignments, users } };
}

const isUnlimitedUser = (req) => req?.user?.role === 'super_admin';

// Before saving a new gaadi entry. The entry that reaches the limit is saved; the next one is refused.
async function assertConsignmentQuota(req, tenantId) {
  if (isUnlimitedUser(req) || !tenantId) return;
  const st = await getPlanState(tenantId);
  const limit = st.limits.consignmentsPerMonth;
  if (limit == null) return;
  const used = await countMonthlyConsignments(tenantId);
  if (used >= limit) {
    throw planError(402, 'PLAN_LIMIT_CONSIGNMENTS',
      `Your ${st.effectivePlan} plan allows ${limit} gaadi entries a month, and ${used} are used. Upgrade your plan in Settings > Subscription to add more. Your existing records are safe.`,
      { limit, used, plan: st.effectivePlan });
  }
}

// Before adding a login to the agency
async function assertUserQuota(req, tenantId) {
  if (isUnlimitedUser(req) || !tenantId) return;
  const st = await getPlanState(tenantId);
  const limit = st.limits.users;
  if (limit == null) return;
  const used = await countUsers(tenantId);
  if (used >= limit) {
    throw planError(402, 'PLAN_LIMIT_USERS',
      `Your ${st.effectivePlan} plan allows ${limit} user login${limit === 1 ? '' : 's'}. Upgrade your plan in Settings > Subscription to add staff.`,
      { limit, used, plan: st.effectivePlan });
  }
}

// Express middleware for routes that are part of a paid feature
function requireFeature(feature, label) {
  return async (req, res, next) => {
    try {
      if (isUnlimitedUser(req)) return next();
      const st = await getPlanState(req.user?.tenantId);
      if (hasFeature(st.effectivePlan, feature)) return next();
      return res.status(402).json({
        error: `${label || 'This feature'} is in the Pro plan. Upgrade in Settings > Subscription.`,
        code: 'PLAN_FEATURE',
        feature,
        plan: st.effectivePlan
      });
    } catch (err) {
      return next(err);
    }
  };
}

// Sends a plan error from assert* as JSON; returns false for any other error
function sendPlanError(res, err) {
  if (!err || !['PLAN_LIMIT_CONSIGNMENTS', 'PLAN_LIMIT_USERS'].includes(err.code)) return false;
  res.status(err.status).json({ error: err.message, code: err.code, limit: err.limit, used: err.used, plan: err.plan });
  return true;
}

// Adds plan_state to tenant rows that carry plan / valid_until / billing_cycle (from a subscriptions join),
// and extras_allowed: which optional parts (crates, chambers...) the agency may use
function withPlanState(row, today = todayIST()) {
  if (!row) return row;
  const planState = computePlanState(row, today);
  return { ...row, plan_state: planState, extras_allowed: extrasAllowed(row, planState.effectivePlan) };
}

module.exports = {
  getPlanState, getUsage, countMonthlyConsignments, countUsers, monthStartUtc,
  assertConsignmentQuota, assertUserQuota, requireFeature, sendPlanError, withPlanState, PLAN_LIMITS
};
