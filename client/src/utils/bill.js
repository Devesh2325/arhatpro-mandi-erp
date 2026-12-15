// Sale value and buyer bill, the same formulas as the server (server/utils/rates.js:
// saleAmount, saleGross, buyerBill). Keep the two in step.
import { pctOf, saleDamiPct } from './rates';

export const RATE_BASES = ['unit', 'kg', 'quintal'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Sale value from what is typed on a sale form.
// basis 'unit': qty x rate; 'kg' / 'quintal': net weight (gross - katauti) x rate per kg / quintal.
export function calcSaleAmount({ quantity, rate, rateBasis = 'unit', grossWeight, tareWeight }) {
  const qty = Number(quantity) || 0;
  const r = Number(rate) || 0;
  if (rateBasis !== 'kg' && rateBasis !== 'quintal') {
    return { rateBasis: 'unit', gross: round2(qty * r), netWeight: null, valid: true };
  }
  const gw = parseFloat(grossWeight);
  const tw = parseFloat(tareWeight || 0) || 0;
  const valid = Number.isFinite(gw) && gw > 0 && tw >= 0 && tw < gw;
  const netWeight = valid ? round2(gw - tw) : 0;
  const perKg = rateBasis === 'kg' ? r : r / 100;
  return { rateBasis, gross: round2(netWeight * perKg), netWeight, valid };
}

// Sale value of a saved sale: gross_amount when stored (weight sales), else qty x rate
export function saleGross(s) {
  const stored = parseFloat(s?.gross_amount);
  if (Number.isFinite(stored)) return stored;
  return (parseInt(s?.quantity ?? s?.bags_sold, 10) || 0) * (parseFloat(s?.rate ?? s?.sale_rate) || 0);
}

// Buyer bill for a new sale: gross + dami + loading palledari (+ market fee when the buyer pays it)
export function previewBill({ quantity, gross, damiPct, rates }) {
  const qty = Number(quantity) || 0;
  const dami = pctOf(gross, Number(damiPct) || 0);
  const loading = Math.round(qty * (rates.loadingPalledariPerUnit || 0));
  const marketFee = rates.marketFeePayer === 'buyer' ? pctOf(gross, rates.marketFeePct) : 0;
  return { gross, dami, loading, marketFee, total: round2(gross + dami + loading + marketFee) };
}

// Buyer bill of a saved sale. Uses the amounts saved with the sale, so a later change of
// rates never rewrites an old bill; older sales saved without them are worked out.
export function savedSaleBill(s, rates) {
  const qty = parseInt(s?.quantity ?? s?.bags_sold, 10) || 0;
  const rate = parseFloat(s?.rate ?? s?.sale_rate) || 0;
  const gross = saleGross(s);
  const damiRate = saleDamiPct(s, rates);
  const has = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(parseFloat(v));
  const dami = has(s?.dami_amount) ? parseFloat(s.dami_amount) : pctOf(gross, damiRate);
  const loading = has(s?.loading_amount) ? parseFloat(s.loading_amount) : qty * rates.loadingPalledariPerUnit;
  const marketFee = has(s?.market_fee_amount) ? parseFloat(s.market_fee_amount) : 0;
  const netBill = has(s?.bill_amount) ? parseFloat(s.bill_amount) : round2(gross + dami + loading + marketFee);
  return {
    qty, rate, gross, damiRate, dami, loading, marketFee, netBill,
    rateBasis: s?.rate_basis || 'unit',
    netWeight: has(s?.net_weight) ? parseFloat(s.net_weight) : null,
    grossWeight: has(s?.gross_weight) ? parseFloat(s.gross_weight) : null,
    tareWeight: has(s?.tare_weight) ? parseFloat(s.tare_weight) : null
  };
}

// i18n key for "per bag", "per kg", "per quintal"
export const rateBasisKey = (basis) => (basis === 'kg' ? 'bill.perKg' : basis === 'quintal' ? 'bill.perQuintal' : 'bill.perUnit');
