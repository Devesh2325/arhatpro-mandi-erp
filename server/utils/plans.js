// Subscription plans and prices (rupees, before GST).
// Mirrors client/src/constants/plans.js — keep both in step.
// The server is the authority: the amount charged is always computed here,
// never taken from the browser.

const PLAN_PRICES = {
  Free: { monthly: 0, annual: 0 },
  Starter: { monthly: 999, annual: 9999 },
  Pro: { monthly: 2499, annual: 24999 },
  Enterprise: { monthly: 4999, annual: 49999 }
};

const GST_PCT = 18;

const CYCLE_DAYS = { monthly: 30, annual: 365 };

// Accepts 'annual' (client) and the legacy 'yearly'
function normalizeCycle(cycle) {
  const c = String(cycle || '').toLowerCase();
  return c === 'annual' || c === 'yearly' ? 'annual' : 'monthly';
}

// Accepts any casing ('pro', 'PRO', 'Pro')
function normalizePlan(plan) {
  const p = String(plan || '').trim().toLowerCase();
  return Object.keys(PLAN_PRICES).find((name) => name.toLowerCase() === p) || null;
}

// Price breakdown for a plan + cycle, or null for an unknown plan
function quotePlan(plan, cycle) {
  const name = normalizePlan(plan);
  if (!name) return null;
  const billingCycle = normalizeCycle(cycle);
  const base = PLAN_PRICES[name][billingCycle];
  const tax = Math.round((base * GST_PCT) / 100);
  return {
    plan: name,
    billingCycle,
    base,
    tax,
    total: base + tax,
    durationDays: CYCLE_DAYS[billingCycle]
  };
}

module.exports = { PLAN_PRICES, GST_PCT, CYCLE_DAYS, normalizeCycle, normalizePlan, quotePlan };
