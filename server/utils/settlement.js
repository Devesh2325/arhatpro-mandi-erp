// Kisan Patti (farmer settlement) for one lot: the single formula used by the
// preview, the saved patti, Reports and the books.
//
// Two trade models, as the Sales screen already shows them:
//  - Kachchi arhat (lot has no arrival rate): the farmer gets the auction value of
//    what was sold, less commission and mandi charges.
//  - Fixed rate (lot has a Kisan Awak rate): the agency bought at that rate, so the
//    farmer gets sold qty x arrival rate; commission and market fee default to 0.
// Freight, unloading palledari and the farmer expense heads saved on the lot are
// deducted in both. Every figure can be overridden on the patti before saving.
const { pctOf, saleGross } = require('./rates');

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// A non-negative override, or undefined when not given / invalid
function overrideValue(v, max = 1e12) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = parseFloat(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
}

// Farmer-side expense heads stored on a lot: an array (Arrivals) or { farmer, buyer } (Quick Trade)
function farmerExpenseHeads(customExpenses) {
  let parsed = customExpenses;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { return []; }
  }
  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.farmer) ? parsed.farmer : []);
  return list.filter(e => e && e.enabled !== false && String(e.name || '').trim());
}

// Amount of one expense head: per unit x qty, % of gross, or a fixed sum
function expenseAmount(head, { quantity, gross }) {
  const amt = num(head.amount ?? head.default_amount);
  if (head.type === 'percentage') return pctOf(gross, amt);
  if (head.type === 'fixed') return Math.round(amt);
  return Math.round(amt * quantity);
}

/**
 * @param lot       sales_lots row
 * @param sales     split_sales rows of the lot
 * @param arrival   arrivals row of the lot (may be null)
 * @param commodity commodities row matching the lot (may be null)
 * @param rates     tenantRates(tenant)
 * @param overrides optional { commissionPct, marketFeePct, unloadingRate, freight, otherDeductions: [{ name, amount }] }
 */
function computeLotSettlement({ lot, sales = [], arrival = null, commodity = null, rates, overrides = {} }) {
  const arrivalRate = num(lot.arrival_rate);
  const model = arrivalRate > 0 ? 'fixed_rate' : 'commission';

  const soldQty = sales.reduce((s, x) => s + (parseInt(x.quantity, 10) || 0), 0);
  const totalQty = parseInt(lot.total_quantity, 10) || soldQty;
  const unsoldQty = Math.max(0, parseInt(lot.remaining_quantity, 10) || 0);
  const wastageQty = Math.max(0, parseInt(lot.wastage_qty, 10) || 0);
  // Sale value: stored per sale (weight sales are priced on net weight, not qty x rate)
  const saleValue = sales.reduce((s, x) => s + saleGross(x), 0);
  const gross = model === 'fixed_rate' ? Math.round(soldQty * arrivalRate) : Math.round(saleValue);
  // Market fee already charged to buyers on their bills is not deducted from the farmer again
  const buyerPaidMarketFee = sales.reduce((s, x) => s + num(x.market_fee_amount), 0);
  const farmerFeeBase = model === 'fixed_rate'
    ? gross
    : Math.round(sales.filter(x => !(num(x.market_fee_amount) > 0)).reduce((s, x) => s + saleGross(x), 0));

  const commodityCommission = commodity && commodity.standard_commission_pct !== null && commodity.standard_commission_pct !== undefined
    ? num(commodity.standard_commission_pct) : rates.commissionPct;
  const commodityUnloading = commodity && commodity.palledari_rate_per_unit !== null && commodity.palledari_rate_per_unit !== undefined
    ? num(commodity.palledari_rate_per_unit) : rates.unloadingPalledariPerUnit;

  const commissionPct = overrideValue(overrides.commissionPct, 100) ?? (model === 'fixed_rate' ? 0 : commodityCommission);
  const marketFeePct = overrideValue(overrides.marketFeePct, 100) ?? (model === 'fixed_rate' ? 0 : rates.marketFeePct);
  const unloadingRate = overrideValue(overrides.unloadingRate, 1e6) ?? commodityUnloading;
  const defaultFreight = arrival ? num(arrival.total_freight) : num(lot.freight_advance_paid);
  const freight = Math.round(overrideValue(overrides.freight) ?? defaultFreight);

  const commission = pctOf(gross, commissionPct);
  const marketFee = pctOf(farmerFeeBase, marketFeePct);
  const unloading = Math.round(unloadingRate * totalQty);

  let otherDeductions;
  if (Array.isArray(overrides.otherDeductions)) {
    otherDeductions = overrides.otherDeductions
      .map(d => ({ name: String(d && d.name || '').trim().slice(0, 80), amount: Math.round(overrideValue(d && d.amount) ?? 0) }))
      .filter(d => d.name && d.amount > 0)
      .slice(0, 20);
  } else {
    otherDeductions = farmerExpenseHeads(lot.custom_expenses)
      .map(h => ({ name: String(h.name).trim().slice(0, 80), amount: expenseAmount(h, { quantity: totalQty, gross }) }))
      .filter(d => d.amount > 0);
  }
  const otherTotal = otherDeductions.reduce((s, d) => s + d.amount, 0);

  const totalDeductions = commission + marketFee + unloading + freight + otherTotal;
  return {
    lotId: lot.id,
    model,
    farmerName: lot.farmer_name || '',
    farmerPhone: lot.farmer_phone || (arrival && arrival.farmer_phone) || '',
    commodity: lot.commodity_name || '',
    variety: lot.variety || '',
    truckNo: lot.truck_no || '',
    unit: lot.unit || '',
    arrivalRate,
    totalQty,
    soldQty,
    unsoldQty,
    wastageQty,
    buyerPaidMarketFee: Math.round(buyerPaidMarketFee),
    saleValue: Math.round(saleValue),
    avgSaleRate: soldQty > 0 ? Math.round(saleValue / soldQty) : 0,
    gross,
    commissionPct,
    commission,
    marketFeePct,
    marketFee,
    unloadingRate,
    unloading,
    freight,
    otherDeductions,
    otherTotal,
    totalDeductions,
    netPayable: gross - totalDeductions
  };
}

module.exports = { computeLotSettlement, farmerExpenseHeads };
