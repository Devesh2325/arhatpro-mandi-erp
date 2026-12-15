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
    creditDays: Math.round(num(t.credit_days, DEFAULT_RATES.creditDays)),
    // Who pays the APMC market fee: the farmer (deducted on the patti) or the buyer (added to the bill)
    marketFeePayer: t.market_fee_payer === 'buyer' ? 'buyer' : 'farmer'
  };
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Sale value of one sale. rateBasis 'unit' = rate per bag/crate; 'kg' / 'quintal' = rate per
// kg / quintal of net weight (gross weight - katauti/tare). Throws a 400 error for bad weights.
// Keep client/src/utils/bill.js in step.
const RATE_BASES = ['unit', 'kg', 'quintal'];
function saleAmount({ quantity, rate, rateBasis = 'unit', grossWeight, tareWeight }) {
  const qty = Number(quantity) || 0;
  const r = Number(rate) || 0;
  const basis = RATE_BASES.includes(rateBasis) ? rateBasis : 'unit';
  if (basis === 'unit') return { rateBasis: 'unit', gross: round2(qty * r), grossWeight: null, tareWeight: null, netWeight: null };
  const gw = parseFloat(grossWeight);
  const tw = parseFloat(tareWeight || 0);
  if (!Number.isFinite(gw) || gw <= 0 || gw > 1e7) {
    throw Object.assign(new Error('Gross weight (kg) is required for a sale by weight.'), { status: 400, code: 'WEIGHT_REQUIRED' });
  }
  if (!Number.isFinite(tw) || tw < 0 || tw >= gw) {
    throw Object.assign(new Error('Katauti / tare must be less than the gross weight.'), { status: 400, code: 'INVALID_TARE' });
  }
  const netWeight = round2(gw - tw);
  const perKg = basis === 'kg' ? r : r / 100;
  return { rateBasis: basis, gross: round2(netWeight * perKg), grossWeight: round2(gw), tareWeight: round2(tw), netWeight };
}

// Sale value of a saved split_sales row (gross_amount when stored, else qty x rate for old rows)
function saleGross(s) {
  const stored = parseFloat(s && s.gross_amount);
  if (Number.isFinite(stored)) return stored;
  return (parseInt(s && s.quantity, 10) || 0) * (parseFloat(s && s.rate) || 0);
}

// Simple interest on an overdue balance after the credit period.
function overdueInterest(outstanding, overdueDays, rates) {
  const days = Number(overdueDays) || 0;
  if (days <= rates.creditDays) return 0;
  return Math.round((Number(outstanding) || 0) * (rates.interestAnnualPct / 100) * (days / 365));
}

const pctOf = (amount, pct) => Math.round((Number(amount) || 0) * pct / 100);

// What the buyer is billed for one sale: gross + dami + loading palledari (+ market fee when
// the firm's setting puts it on the buyer). Same formula as the buyer Purcha
// (client/src/utils/bill.js), so the Bahi-Khata balance always equals the printed bill.
// `gross` may be given (weight sales); otherwise it is quantity x rate.
function buyerBill(quantity, rate, damiPct, rates, gross) {
  const qty = Number(quantity) || 0;
  const saleValue = gross !== undefined && gross !== null ? Number(gross) || 0 : qty * (Number(rate) || 0);
  const dami = pctOf(saleValue, Number(damiPct) || 0);
  const loading = Math.round(qty * (rates.loadingPalledariPerUnit || 0));
  const marketFee = rates.marketFeePayer === 'buyer' ? pctOf(saleValue, rates.marketFeePct) : 0;
  return { gross: saleValue, dami, loading, marketFee, total: round2(saleValue + dami + loading + marketFee) };
}

module.exports = { DEFAULT_RATES, RATE_BASES, tenantRates, overdueInterest, pctOf, buyerBill, saleAmount, saleGross, round2 };
