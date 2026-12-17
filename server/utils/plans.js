// Subscription plans and prices (rupees, before GST).
// Mirrors client/src/constants/plans.js — keep both in step.
// The server is the authority: the amount charged is always computed here,
// never taken from the browser.

const DEFAULT_PLAN_PRICES = Object.freeze({
  Free: Object.freeze({ monthly: 0, annual: 0 }),
  Starter: Object.freeze({ monthly: 999, annual: 9999 }),
  Pro: Object.freeze({ monthly: 2499, annual: 24999 }),
  Enterprise: Object.freeze({ monthly: 4999, annual: 49999 })
});

// The prices in use: the defaults above, or the ones the super admin set (Website → Pricing).
// Changed in place by applyPriceOverrides, so every module that imported PLAN_PRICES sees them.
const PLAN_PRICES = {
  Free: { ...DEFAULT_PLAN_PRICES.Free },
  Starter: { ...DEFAULT_PLAN_PRICES.Starter },
  Pro: { ...DEFAULT_PLAN_PRICES.Pro },
  Enterprise: { ...DEFAULT_PLAN_PRICES.Enterprise }
};
const PAID_PLANS = ['Starter', 'Pro', 'Enterprise'];

// overrides: { Starter: { monthly, annual }, ... } (already checked). Missing plans get the defaults.
function applyPriceOverrides(overrides) {
  for (const plan of PAID_PLANS) {
    const o = overrides && overrides[plan];
    PLAN_PRICES[plan].monthly = o ? o.monthly : DEFAULT_PLAN_PRICES[plan].monthly;
    PLAN_PRICES[plan].annual = o ? o.annual : DEFAULT_PLAN_PRICES[plan].annual;
  }
}

const GST_PCT = 18;

const CYCLE_DAYS = { monthly: 30, annual: 365 };

// What each plan allows. null = unlimited. Users counts every login of the agency, owner included.
// consignmentsPerMonth counts gaadi (arrival) entries made in the calendar month (IST), cancelled ones excluded.
const PLAN_LIMITS = {
  Free: { users: 1, consignmentsPerMonth: 50 },
  Starter: { users: 2, consignmentsPerMonth: 250 },
  Pro: { users: 5, consignmentsPerMonth: null },
  Enterprise: { users: 15, consignmentsPerMonth: null }
};

// Paid features, and the plans that include them
const PLAN_FEATURES = {
  books: ['Pro', 'Enterprise'], // Trial Balance and Balance Sheet
  extras: ['Pro', 'Enterprise'] // crates, chambers, driver freight, agent (see utils/extras.js)
};

const TRIAL_PLAN = 'Pro';
const TRIAL_DAYS = 14;
// A paid plan keeps working this many days after it runs out, with a warning, before falling back to Free
const GRACE_DAYS = 7;
// Old plan names from before the current price list
const LEGACY_PLANS = { monthly: 'Pro', yearly: 'Pro', trial: 'Pro' };

const DAY_MS = 86400000;
const dateOnly = (value) => {
  if (!value) return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
};
const dayDiff = (from, to) => Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / DAY_MS);

// Where an agency stands, from its subscriptions row ({ plan, valid_until, billing_cycle, status }).
//   state  free | trial | active | grace | trial_ended | expired
//   effectivePlan is what the limits are taken from: Free once a trial ends or a paid plan's grace runs out.
// Pure: `today` is an IST 'YYYY-MM-DD'.
function computePlanState(sub, today) {
  const raw = String(sub?.plan || '').trim();
  const plan = normalizePlan(raw) || LEGACY_PLANS[raw.toLowerCase()] || 'Free';
  const validUntil = dateOnly(sub?.valid_until);
  const isTrial = String(sub?.billing_cycle || '').toLowerCase() === 'trial';
  const base = { plan, validUntil: validUntil || null, isTrial, daysLeft: null, graceDaysLeft: null };

  if (plan === 'Free') return { ...base, state: 'free', effectivePlan: 'Free', limits: PLAN_LIMITS.Free };
  if (!validUntil) return { ...base, state: 'active', effectivePlan: plan, limits: PLAN_LIMITS[plan] };

  const daysLeft = dayDiff(today, validUntil); // 0 = last day
  if (daysLeft >= 0) {
    return { ...base, daysLeft, state: isTrial ? 'trial' : 'active', effectivePlan: plan, limits: PLAN_LIMITS[plan] };
  }
  if (isTrial) return { ...base, daysLeft, state: 'trial_ended', effectivePlan: 'Free', limits: PLAN_LIMITS.Free };
  if (-daysLeft <= GRACE_DAYS) {
    return { ...base, daysLeft, graceDaysLeft: GRACE_DAYS + daysLeft, state: 'grace', effectivePlan: plan, limits: PLAN_LIMITS[plan] };
  }
  return { ...base, daysLeft, state: 'expired', effectivePlan: 'Free', limits: PLAN_LIMITS.Free };
}

const hasFeature = (effectivePlan, feature) => (PLAN_FEATURES[feature] || []).includes(effectivePlan);

// Monthly revenue an agency brings in (rupees, before GST): paid plans in use only, not trials
function monthlyValue(sub, today) {
  const st = computePlanState(sub, today);
  if (!['active', 'grace'].includes(st.state) || st.isTrial || st.plan === 'Free') return 0;
  const cycle = normalizeCycle(sub?.billing_cycle);
  return cycle === 'annual' ? PLAN_PRICES[st.plan].annual / 12 : PLAN_PRICES[st.plan].monthly;
}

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

module.exports = {
  PLAN_PRICES, DEFAULT_PLAN_PRICES, PAID_PLANS, applyPriceOverrides, GST_PCT, CYCLE_DAYS, PLAN_LIMITS, PLAN_FEATURES, TRIAL_PLAN, TRIAL_DAYS, GRACE_DAYS, LEGACY_PLANS,
  normalizeCycle, normalizePlan, quotePlan, computePlanState, hasFeature, monthlyValue
};
