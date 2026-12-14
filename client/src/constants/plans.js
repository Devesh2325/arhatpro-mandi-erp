// Subscription prices in rupees: one source for the landing page and Settings › Subscription.
export const PLAN_PRICES = {
  Free: { monthly: 0, annual: 0 },
  Starter: { monthly: 999, annual: 9999 },
  Pro: { monthly: 2499, annual: 24999 },
  Enterprise: { monthly: 4999, annual: 49999 }
};

// Smallest saving of annual over 12 monthly payments across paid plans, rounded down,
// so the "Save x%" badge is never more than the real discount.
export const ANNUAL_SAVING_PCT = Math.floor(Math.min(
  ...Object.values(PLAN_PRICES)
    .filter(p => p.monthly > 0)
    .map(p => (1 - p.annual / (p.monthly * 12)) * 100)
));

export { formatRupees } from '../utils/format';
