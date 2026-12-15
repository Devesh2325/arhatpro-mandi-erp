// A firm's statutory rates and charges, read from its tenant record (Settings › Statutory).
// Defaults match the database column defaults; keep server/utils/rates.js in step.
export const DEFAULT_RATES = {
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

export function getTenantRates(tenant) {
  const t = tenant || {};
  return {
    commissionPct: num(t.standard_commission, DEFAULT_RATES.commissionPct),
    damiPct: num(t.buyer_dami_pct, DEFAULT_RATES.damiPct),
    marketFeePct: num(t.market_fee_pct, DEFAULT_RATES.marketFeePct),
    rdfPct: num(t.rdf_pct, DEFAULT_RATES.rdfPct),
    unloadingPalledariPerUnit: num(t.palledari_rate_per_box, DEFAULT_RATES.unloadingPalledariPerUnit),
    loadingPalledariPerUnit: num(t.loading_palledari_per_unit, DEFAULT_RATES.loadingPalledariPerUnit),
    interestAnnualPct: num(t.interest_rate_annual, DEFAULT_RATES.interestAnnualPct),
    creditDays: Math.round(num(t.credit_days, DEFAULT_RATES.creditDays)),
    // Who pays the APMC market fee: the farmer (deducted on the patti) or the buyer (added to the bill)
    marketFeePayer: t.market_fee_payer === 'buyer' ? 'buyer' : 'farmer'
  };
}

export const pctOf = (amount, pct) => Math.round((Number(amount) || 0) * (Number(pct) || 0) / 100);

// Dami % saved with a sale, or the firm's current rate for older sales saved without one
export const saleDamiPct = (sale, rates) => num(sale?.dami_pct, rates.damiPct);

// Simple interest on an overdue balance after the credit period (same formula as the server)
export function overdueInterest(outstanding, overdueDays, rates) {
  const days = Number(overdueDays) || 0;
  if (days <= rates.creditDays) return 0;
  return Math.round((Number(outstanding) || 0) * (rates.interestAnnualPct / 100) * (days / 365));
}

export const formatPct = (pct) => `${Number(pct).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
