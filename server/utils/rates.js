// A firm's statutory rates and charges, read from its tenants row.
// Defaults match the column defaults in database/db.js; keep client/src/utils/rates.js in step.
const DEFAULT_RATES = {
  commissionPct: 2.5,
  damiPct: 2,
  marketFeePct: 1,
  rdfPct: 1,
  unloadingPalledariPerUnit: 12,
  loadingPalledariPerUnit: 2,
  interestAnnualPct: 18,
  creditDays: 15
};

const num = (value, fallback) => {
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

function tenantRates(tenant) {
  const t = tenant || {};
  return {
    commissionPct: num(t.standard_commission, DEFAULT_RATES.commissionPct),
    damiPct: num(t.buyer_dami_pct, DEFAULT_RATES.damiPct),
    marketFeePct: num(t.market_fee_pct, DEFAULT_RATES.marketFeePct),
    rdfPct: num(t.rdf_pct, DEFAULT_RATES.rdfPct),
    unloadingPalledariPerUnit: num(t.palledari_rate_per_box, DEFAULT_RATES.unloadingPalledariPerUnit),
    loadingPalledariPerUnit: num(t.loading_palledari_per_unit, DEFAULT_RATES.loadingPalledariPerUnit),
    interestAnnualPct: num(t.interest_rate_annual, DEFAULT_RATES.interestAnnualPct),
    creditDays: Math.round(num(t.credit_days, DEFAULT_RATES.creditDays))
  };
}

// Simple interest on an overdue balance after the credit period.
function overdueInterest(outstanding, overdueDays, rates) {
  const days = Number(overdueDays) || 0;
  if (days <= rates.creditDays) return 0;
  return Math.round((Number(outstanding) || 0) * (rates.interestAnnualPct / 100) * (days / 365));
}

const pctOf = (amount, pct) => Math.round((Number(amount) || 0) * pct / 100);

module.exports = { DEFAULT_RATES, tenantRates, overdueInterest, pctOf };
