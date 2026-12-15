// Subscription prices in rupees, before GST: one source for the landing page and Settings › Subscription.
// Mirrors server/utils/plans.js — the server computes the amount actually charged.
export const PLAN_PRICES = {
  Free: { monthly: 0, annual: 0 },
  Starter: { monthly: 999, annual: 9999 },
  Pro: { monthly: 2499, annual: 24999 },
  Enterprise: { monthly: 4999, annual: 49999 }
};

export const GST_PCT = 18;

// Mirrors PLAN_LIMITS / TRIAL_DAYS / GRACE_DAYS in server/utils/plans.js (the server enforces them).
// null = unlimited. users counts every login of the agency, owner included.
export const PLAN_LIMITS = {
  Free: { users: 1, consignmentsPerMonth: 50 },
  Starter: { users: 2, consignmentsPerMonth: 250 },
  Pro: { users: 5, consignmentsPerMonth: null },
  Enterprise: { users: 15, consignmentsPerMonth: null }
};
export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 7;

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
// so the "Save x%" badge is never more than the real discount.
export const ANNUAL_SAVING_PCT = Math.floor(Math.min(
  ...Object.values(PLAN_PRICES)
    .filter(p => p.monthly > 0)
    .map(p => (1 - p.annual / (p.monthly * 12)) * 100)
));

export { formatRupees } from '../utils/format';
