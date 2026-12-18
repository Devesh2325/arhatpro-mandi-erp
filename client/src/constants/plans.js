// Subscription prices in rupees, before GST: one source for the landing page and Settings › Subscription.
// These are the built-in defaults; the super admin can change the paid plans' prices (Website → Pricing),
// and the prices in use come from the server (/api/site) through applyPlanPrices().
// The server computes the amount actually charged.
export const DEFAULT_PLAN_PRICES = Object.freeze({
  Free: Object.freeze({ monthly: 0, annual: 0 }),
  Starter: Object.freeze({ monthly: 999, annual: 9999 }),
  Pro: Object.freeze({ monthly: 2499, annual: 24999 }),
  Enterprise: Object.freeze({ monthly: 4999, annual: 49999 })
});

// Changed in place, so every screen that imported it shows the current prices
export const PLAN_PRICES = {
  Free: { ...DEFAULT_PLAN_PRICES.Free },
  Starter: { ...DEFAULT_PLAN_PRICES.Starter },
  Pro: { ...DEFAULT_PLAN_PRICES.Pro },
  Enterprise: { ...DEFAULT_PLAN_PRICES.Enterprise }
};

export function applyPlanPrices(prices) {
  for (const plan of ['Starter', 'Pro', 'Enterprise']) {
    const p = prices && prices[plan];
    const monthly = Number(p?.monthly);
    const annual = Number(p?.annual);
    if (Number.isFinite(monthly) && monthly > 0 && Number.isFinite(annual) && annual > 0) {
      PLAN_PRICES[plan].monthly = monthly;
      PLAN_PRICES[plan].annual = annual;
    }
  }
}

// GST added to prices (0 when the business is not GST-registered), the free trial length and what each
// plan allows. Built-in defaults here; the ones in use come from the server (/api/site) through
// applyPlanSettings(), which the super admin sets (Business & payments). Imported as live bindings:
// read them when drawing, never copy them into a module-level constant.
export let GST_PCT = 18;
export let TRIAL_DAYS = 14;
export const GRACE_DAYS = 7;

// Mirrors PLAN_LIMITS in server/utils/plans.js (the server enforces them).
// null = unlimited. users counts every login of the agency, owner included.
export const PLAN_LIMITS = {
  Free: { users: 1, consignmentsPerMonth: 50 },
  Starter: { users: 2, consignmentsPerMonth: 250 },
  Pro: { users: 5, consignmentsPerMonth: null },
  Enterprise: { users: 15, consignmentsPerMonth: null }
};

export function applyPlanSettings({ gstPct, trialDays, limits } = {}) {
  const g = Number(gstPct);
  if (gstPct !== undefined && gstPct !== null && Number.isFinite(g) && g >= 0 && g <= 28) GST_PCT = g;
  const d = Number(trialDays);
  if (Number.isInteger(d) && d > 0) TRIAL_DAYS = d;
  for (const plan of Object.keys(PLAN_LIMITS)) {
    const l = limits && limits[plan];
    if (!l) continue;
    if (Number.isInteger(Number(l.users)) && Number(l.users) > 0) PLAN_LIMITS[plan].users = Number(l.users);
    PLAN_LIMITS[plan].consignmentsPerMonth = l.consignmentsPerMonth === null ? null : (Number(l.consignmentsPerMonth) || PLAN_LIMITS[plan].consignmentsPerMonth);
  }
}

const fmtCount = (n) => Number(n).toLocaleString('en-IN');

// "5 logins" for limits ({ users, consignmentsPerMonth }), from the plan's limits in use
export const usersText = (t, limits) => (Number(limits?.users) === 1 ? t('plans.usersOne') : t('plans.usersN', { n: fmtCount(limits?.users) }));

// "Up to 250 gaadi entries a month" / "Unlimited gaadi entries"
export const entriesText = (t, limits) => (limits?.consignmentsPerMonth == null
  ? t('plans.entriesUnlimited')
  : t('plans.entriesN', { n: fmtCount(limits.consignmentsPerMonth) }));

// The limit lines of a plan card, always the numbers in use
export function planLimitLines(t, plan, { entries = true } = {}) {
  const limits = PLAN_LIMITS[plan];
  if (!limits) return [];
  return entries ? [usersText(t, limits), entriesText(t, limits)] : [usersText(t, limits)];
}

// Price breakdown for a plan id ('Pro') and cycle ('monthly' | 'annual')
export function quotePlan(planId, cycle) {
  const prices = PLAN_PRICES[planId];
  if (!prices) return null;
  const billingCycle = cycle === 'annual' ? 'annual' : 'monthly';
  const base = prices[billingCycle];
  const tax = Math.round((base * GST_PCT) / 100);
  return { plan: planId, billingCycle, base, tax, total: base + tax };
}

// Smallest saving of annual over 12 monthly payments across paid plans, rounded down,
// so the "Save x%" badge is never more than the real discount (0 when yearly saves nothing).
export function annualSavingPct() {
  return Math.max(0, Math.floor(Math.min(
    ...Object.values(PLAN_PRICES)
      .filter(p => p.monthly > 0)
      .map(p => (1 - p.annual / (p.monthly * 12)) * 100)
  )));
}

export { formatRupees } from '../utils/format';
