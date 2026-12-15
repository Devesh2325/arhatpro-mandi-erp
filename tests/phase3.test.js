/**
 * Phase 3 — mandi features: sales by weight (kg / quintal with katauti), lot wastage /
 * shortage, the market-fee payer setting, party statements (buyer and farmer), and paged,
 * filtered lists. The books must still balance at the end.
 *
 * Run with:  node tests/phase3.test.js
 * Prereq:    Server running on http://localhost:5000
 *
 * Signs up a fresh agency each run, so every figure below is exact.
 * Firm defaults used: commission 2.5%, dami 2%, market fee 1%, loading palledari ₹2/unit.
 */

const BASE = 'http://localhost:5000/api';
let passed = 0, failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`\x1b[32m✓ ${name}\x1b[0m`);
    passed++;
  } catch (err) {
    console.log(`\x1b[31m✗ ${name}\x1b[0m\n   └─ ${err.message}`);
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }
function eq(actual, expected, label) {
  assert(Math.abs(Number(actual) - Number(expected)) < 0.01, `${label}: expected ${expected}, got ${actual}`);
}

async function api(method, path, body, token) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
  return { status: r.status, body: json };
}

const istDate = (offsetDays = 0) => new Date(Date.now() + 330 * 60000 + offsetDays * 86400000).toISOString().slice(0, 10);
const today = istDate();
const tomorrow = istDate(1);

const phone = `8${String(Date.now()).slice(-9)}`;
let token, tenantId, munshiToken;
const account = async (name) => (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === name);
const lotById = async (id) => (await api('GET', '/trade/lots', null, token)).body.find(l => l.id === id);
const newLot = async (farmerName, quantity, extra = {}) => {
  const r = await api('POST', '/trade/arrivals', { truckNo: `PB10W${Math.floor(1000 + Math.random() * 8999)}`, farmerName, commodity: 'Wheat', quantity, ...extra }, token);
  assert(r.status === 201, `arrival ${r.status}: ${r.body.error || ''}`);
  return r.body;
};
const sell = async (lotId, buyerName, quantity, rate, paymentMode, extra = {}) => {
  const r = await api('POST', `/trade/lots/${lotId}/split`, { buyerName, quantity, rate, paymentMode, ...extra }, token);
  assert(r.status === 200, `sale ${r.status}: ${r.body.error || ''}`);
  return r.body;
};

console.log('\n══ Setup ══');
await test('Sign up a fresh agency and a munshi', async () => {
  const { status, body } = await api('POST', '/auth/signup', {
    firmName: 'Phase Three Test Traders', proprietor: 'Tester', phone, pin: '4321', businessType: 'fruit_vegetable'
  });
  assert(status === 201, `signup ${status}: ${body.error || ''}`);
  token = body.token;
  tenantId = body.tenantId;
  const munshiPhone = `9${String(Date.now()).slice(-9)}`;
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'P3 Munshi', role: 'Munshi (Data Entry)', phone: munshiPhone, pin: '5555' }, token);
  assert(add.status === 201 || add.status === 200, `add munshi ${add.status}`);
  munshiToken = (await api('POST', '/auth/login', { identifier: munshiPhone, pinOrPassword: '5555' })).body.token;
  assert(munshiToken, 'munshi token');
});

// ───────────────────────── Weight trade ─────────────────────────
console.log('\n══ Sales by weight ══');
let wheatLot;
await test('Sale per quintal on net weight (gross − katauti) bills the right amount', async () => {
  wheatLot = (await newLot('Gurpreet Kisan', 10)).lotId;
  const r = await sell(wheatLot, 'Weight Buyer', 10, 2500, 'Credit', { rateBasis: 'quintal', grossWeight: 1000, tareWeight: 20 });
  // net 980 kg = 9.8 qtl x 2500 = 24500; dami 2% = 490; loading 10 x 2 = 20
  eq(r.bill.gross, 24500, 'gross');
  eq(r.bill.dami, 490, 'dami');
  eq(r.bill.total, 25010, 'bill');
  eq((await account('Weight Buyer')).outstanding_udhaar, 25010, 'udhaar');
  const sale = (await lotById(wheatLot)).splitSales[0];
  assert(sale.rate_basis === 'quintal', `basis ${sale.rate_basis}`);
  eq(sale.net_weight, 980, 'net weight');
  eq(sale.gross_amount, 24500, 'gross_amount');
});

await test('Sale per kg on net weight', async () => {
  const lot = (await newLot('Gurpreet Kisan', 5)).lotId;
  const r = await sell(lot, 'Kg Buyer', 5, 30, 'Cash', { rateBasis: 'kg', grossWeight: 250, tareWeight: 5 });
  // 245 kg x 30 = 7350; dami 147; loading 10
  eq(r.bill.total, 7507, 'bill');
});

await test('A weight sale needs a gross weight, and katauti must be less than it', async () => {
  const lot = (await newLot('Gurpreet Kisan', 5)).lotId;
  let r = await api('POST', `/trade/lots/${lot}/split`, { buyerName: 'Kg Buyer', quantity: 5, rate: 30, rateBasis: 'kg' }, token);
  assert(r.status === 400 && r.body.code === 'WEIGHT_REQUIRED', `no weight: ${r.status} ${r.body.code}`);
  r = await api('POST', `/trade/lots/${lot}/split`, { buyerName: 'Kg Buyer', quantity: 5, rate: 30, rateBasis: 'kg', grossWeight: 100, tareWeight: 100 }, token);
  assert(r.status === 400 && r.body.code === 'INVALID_TARE', `bad tare: ${r.status} ${r.body.code}`);
  eq((await lotById(lot)).remaining_quantity, 5, 'stock untouched');
});

await test('Patti uses the weight sale value', async () => {
  const { status, body } = await api('GET', `/settlements/preview/${wheatLot}`, null, token);
  assert(status === 200, `preview ${status}`);
  eq(body.gross, 24500, 'gross');
  eq(body.marketFee, 245, 'market fee 1%');
  eq(body.sales[0].amount, 24500, 'sale line amount');
  eq(body.sales[0].netWeight, 980, 'sale line net weight');
  assert(body.sales[0].rateBasis === 'quintal', 'sale line basis');
});

await test('Quick trade accepts a weight-priced buyer row', async () => {
  const r = await api('POST', '/trade/quick-trade', {
    truckNo: 'PB10QT1111', farmerName: 'Quick Kisan', commodity: 'Wheat', lots: [{ id: 'LOT-1', qty: 4 }],
    rateBasis: 'quintal',
    splitSales: [{ buyerName: 'QT Weight Buyer', qty: 4, rate: 2000, grossWeight: 410, tareWeight: 10, paymentMode: 'Credit' }]
  }, token);
  assert(r.status === 201, `quick trade ${r.status}: ${r.body.error || ''}`);
  const sale = (await lotById(r.body.lotId)).splitSales[0];
  eq(sale.gross_amount, 8000, '400 kg = 4 qtl x 2000');
  // 8000 + dami 160 + loading 8
  eq((await account('QT Weight Buyer')).outstanding_udhaar, 8168, 'udhaar');
});

// ───────────────────────── Wastage ─────────────────────────
console.log('\n══ Wastage / shortage ══');
let wasteLot, wasteEntryId;
await test('Wastage is written off the lot; cannot exceed unsold stock', async () => {
  wasteLot = (await newLot('Waste Kisan', 20)).lotId;
  await sell(wasteLot, 'Waste Buyer', 12, 100, 'Credit');
  let r = await api('POST', `/trade/lots/${wasteLot}/wastage`, { quantity: 3, type: 'wastage', reason: 'rotten' }, munshiToken);
  assert(r.status === 201, `wastage ${r.status}: ${r.body.error || ''}`);
  wasteEntryId = r.body.id;
  eq(r.body.remaining, 5, 'remaining after wastage');
  r = await api('POST', `/trade/lots/${wasteLot}/wastage`, { quantity: 6 }, token);
  assert(r.status === 400 && r.body.code === 'QTY_MORE_THAN_STOCK', `over stock: ${r.status} ${r.body.code}`);
  const lot = await lotById(wasteLot);
  eq(lot.wastage_qty, 3, 'wastage_qty');
});

await test('Writing off the rest closes the lot (no longer live)', async () => {
  const r = await api('POST', `/trade/lots/${wasteLot}/wastage`, { quantity: 5, type: 'shortage' }, token);
  assert(r.status === 201, `close ${r.status}`);
  const live = (await api('GET', '/trade/lots?status=live', null, token)).body;
  assert(!live.some(l => l.id === wasteLot), 'closed lot not listed as live');
  const adj = (await api('GET', `/trade/lots/${wasteLot}/adjustments`, null, token)).body;
  assert(adj.length === 2, `adjustments ${adj.length}`);
});

await test('Only an admin can undo a wastage entry, and the units come back', async () => {
  let r = await api('POST', `/trade/lot-adjustments/${wasteEntryId}/cancel`, { reason: 'counted wrong' }, munshiToken);
  assert(r.status === 403, `munshi ${r.status}`);
  r = await api('POST', `/trade/lot-adjustments/${wasteEntryId}/cancel`, {}, token);
  assert(r.status === 400, `no reason ${r.status}`);
  r = await api('POST', `/trade/lot-adjustments/${wasteEntryId}/cancel`, { reason: 'counted wrong' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  const lot = await lotById(wasteLot);
  eq(lot.remaining_quantity, 3, 'remaining');
  eq(lot.wastage_qty, 5, 'wastage_qty');
});

let wastePatti;
await test('Patti shows the wastage; no more wastage after the patti', async () => {
  await api('POST', `/trade/lots/${wasteLot}/wastage`, { quantity: 3, reason: 'rotten' }, token);
  const prev = (await api('GET', `/settlements/preview/${wasteLot}`, null, token)).body;
  eq(prev.wastageQty, 8, 'preview wastage');
  eq(prev.soldQty, 12, 'sold');
  const r = await api('POST', '/settlements', { lotId: wasteLot }, token);
  assert(r.status === 201, `patti ${r.status}: ${r.body.error || ''}`);
  wastePatti = r.body.settlement;
  eq(wastePatti.wastage_qty, 8, 'saved wastage');
  const active = (await api('GET', `/trade/lots/${wasteLot}/adjustments`, null, token)).body.find(a => a.status === 'Active');
  const cancel = await api('POST', `/trade/lot-adjustments/${active.id}/cancel`, { reason: 'x' }, token);
  assert(cancel.status === 409 && cancel.body.code === 'PATTI_EXISTS', `undo after patti ${cancel.status}`);
});

// ───────────────────────── Market fee payer ─────────────────────────
console.log('\n══ Market fee paid by the buyer ══');
let feeLot;
await test('Setting accepts farmer / buyer only', async () => {
  let r = await api('PUT', `/tenants/${tenantId}`, { market_fee_payer: 'everyone' }, token);
  assert(r.status === 400, `bad value ${r.status}`);
  r = await api('PUT', `/tenants/${tenantId}`, { market_fee_payer: 'buyer' }, token);
  assert(r.status === 200 && r.body.tenant.market_fee_payer === 'buyer', `set ${r.status}`);
});

await test('Buyer bill carries the market fee; the farmer is not charged it again', async () => {
  feeLot = (await newLot('Fee Kisan', 10)).lotId;
  const r = await sell(feeLot, 'Fee Buyer', 10, 1000, 'Credit');
  // 10000 + dami 200 + loading 20 + market fee 1% 100
  eq(r.bill.marketFee, 100, 'market fee on bill');
  eq(r.bill.total, 10320, 'bill');
  eq((await account('Fee Buyer')).outstanding_udhaar, 10320, 'udhaar');
  const prev = (await api('GET', `/settlements/preview/${feeLot}`, null, token)).body;
  eq(prev.marketFee, 0, 'farmer market fee');
  eq(prev.buyerPaidMarketFee, 100, 'paid by buyer');
});

await test('Market fee from buyers shows as a payable in the trial balance', async () => {
  const tb = (await api('GET', '/ledger/trial-balance', null, token)).body;
  const row = tb.rows.find(x => x.name === 'Market Fee Payable (from Buyers)');
  assert(row, 'payable row');
  eq(row.credit, 100, 'payable');
  assert(tb.isBalanced, `difference ${tb.difference}`);
});

await test('Back to farmer-paid market fee', async () => {
  const r = await api('PUT', `/tenants/${tenantId}`, { market_fee_payer: 'farmer' }, token);
  assert(r.status === 200 && r.body.tenant.market_fee_payer === 'farmer', `reset ${r.status}`);
  const lot = (await newLot('Fee Kisan', 2)).lotId;
  const s = await sell(lot, 'Fee Buyer', 2, 1000, 'Credit');
  eq(s.bill.marketFee, 0, 'no buyer fee');
});

// ───────────────────────── Statements ─────────────────────────
console.log('\n══ Party statements ══');
await test('Buyer statement: running balance ends at the account udhaar', async () => {
  const acc = await account('Weight Buyer');
  const pay = await api('POST', '/ledger/payment', { accountId: acc.id, amount: 5000, mode: 'UPI', reference: 'UTR123' }, token);
  assert(pay.status === 200, `payment ${pay.status}`);
  const { status, body } = await api('GET', `/ledger/statement?accountId=${acc.id}`, null, token);
  assert(status === 200, `statement ${status}`);
  assert(body.rows.length === 2, `rows ${body.rows.length}`);
  assert(body.rows[0].type === 'sale' && body.rows[1].type === 'receipt', 'order');
  eq(body.rows[0].debit, 25010, 'sale debit');
  eq(body.rows[0].netWeight, 980, 'net weight on line');
  eq(body.rows[1].credit, 5000, 'receipt credit');
  eq(body.closingBalance, 20010, 'closing');
  eq(body.outstanding, 20010, 'outstanding');
  eq(body.earlierBalance, 0, 'no earlier balance');
});

await test('Spot cash sale shows the bill and the payment; balance nil', async () => {
  const acc = await account('Kg Buyer');
  const body = (await api('GET', `/ledger/statement?accountId=${acc.id}`, null, token)).body;
  assert(body.rows.length === 2 && body.rows[1].type === 'paidAtSale', `rows ${JSON.stringify(body.rows.map(r => r.type))}`);
  eq(body.closingBalance, 0, 'closing');
});

await test('Statement from a later date starts with the opening balance', async () => {
  const acc = await account('Weight Buyer');
  const body = (await api('GET', `/ledger/statement?accountId=${acc.id}&fromDate=${tomorrow}`, null, token)).body;
  assert(body.rows.length === 0, 'no rows');
  eq(body.openingBalance, 20010, 'opening');
  eq(body.closingBalance, 20010, 'closing');
});

await test('Statement is kept per agency', async () => {
  const acc = await account('Weight Buyer');
  const other = await api('POST', '/auth/login', { identifier: 'balwinder@mandi.in', pinOrPassword: '1234' });
  if (other.status !== 200) return;
  const r = await api('GET', `/ledger/statement?accountId=${acc.id}`, null, other.body.token);
  assert(r.status === 404, `expected 404, got ${r.status}`);
});

await test('Farmer statement: patti credit, payment debit, balance owed', async () => {
  const pay = await api('POST', '/settlements/payments', { settlementId: wastePatti.id, amount: 300, mode: 'Cash' }, token);
  assert(pay.status === 200 || pay.status === 201, `pay ${pay.status}: ${pay.body.error || ''}`);
  const { status, body } = await api('GET', `/settlements/farmers/statement?farmer=${encodeURIComponent('Waste Kisan')}`, null, token);
  assert(status === 200, `statement ${status}`);
  assert(body.rows.length === 2, `rows ${body.rows.length}`);
  eq(body.rows[0].credit, wastePatti.net_payable, 'patti credit');
  eq(body.rows[1].debit, 300, 'payment');
  eq(body.closingBalance, Number(wastePatti.net_payable) - 300, 'closing');
  const missing = await api('GET', '/settlements/farmers/statement?farmer=Nobody%20Here', null, token);
  assert(missing.status === 404, `unknown farmer ${missing.status}`);
});

// ───────────────────────── Paged lists ─────────────────────────
console.log('\n══ Paged and filtered lists ══');
await test('Arrivals: plain list as before, or one page with a total', async () => {
  const all = (await api('GET', '/trade/arrivals', null, token)).body;
  assert(Array.isArray(all) && all.length === 7, `array ${all.length}`);
  const page = (await api('GET', '/trade/arrivals?paged=1&limit=3', null, token)).body;
  assert(page.items.length === 3 && page.total === all.length && page.hasMore === true, `page ${page.items.length}/${page.total}`);
  const last = (await api('GET', `/trade/arrivals?paged=1&limit=3&offset=${all.length - 1}`, null, token)).body;
  assert(last.items.length === 1 && last.hasMore === false, 'last page');
  assert(all.every(a => a.lot_remaining !== undefined), 'lot remaining on each arrival');
  // Totals of the whole filtered register come with every page
  const bags = all.reduce((s, a) => s + (Number(a.quantity) || 0), 0);
  const remaining = all.reduce((s, a) => s + (a.lot_remaining !== null ? Number(a.lot_remaining) : Number(a.quantity) || 0), 0);
  assert(page.summary && page.summary.bags === bags && page.summary.remaining === remaining,
    `summary ${JSON.stringify(page.summary)} vs bags ${bags} remaining ${remaining}`);
  // Pages never repeat or skip a row
  const ids = [];
  for (let off = 0; off < all.length; off += 3) {
    ids.push(...(await api('GET', `/trade/arrivals?paged=1&limit=3&offset=${off}`, null, token)).body.items.map(a => a.id));
  }
  assert(ids.length === all.length && new Set(ids).size === all.length, `paged ids ${ids.length}/${new Set(ids).size}`);
});

await test('Arrivals: search and date filters', async () => {
  const hit = (await api('GET', '/trade/arrivals?paged=1&q=PB10QT1111', null, token)).body;
  assert(hit.total === 1, `search ${hit.total}`);
  const none = (await api('GET', `/trade/arrivals?paged=1&fromDate=${tomorrow}`, null, token)).body;
  assert(none.total === 0, `future ${none.total}`);
  const todays = (await api('GET', `/trade/arrivals?paged=1&fromDate=${today}&toDate=${today}`, null, token)).body;
  assert(todays.total === 7, `today ${todays.total}`);
});

await test('Lots: live filter and paging', async () => {
  const live = (await api('GET', '/trade/lots?paged=1&status=live&limit=50', null, token)).body;
  assert(live.items.every(l => l.remaining_quantity > 0), 'only live');
  const sold = (await api('GET', '/trade/lots?paged=1&status=sold&limit=50', null, token)).body;
  assert(sold.items.every(l => l.remaining_quantity <= 0), 'only sold');
  assert(sold.items.some(l => l.id === wheatLot), 'sold lot listed');
  assert(sold.items.find(l => l.id === wheatLot).splitSales.length === 1, 'sales attached');
});

await test('Pattis and journal: paged', async () => {
  const pattis = (await api('GET', '/settlements?paged=1&limit=1', null, token)).body;
  assert(pattis.total >= 1 && pattis.items.length === 1, `pattis ${pattis.total}`);
  const jv = (await api('GET', '/ledger/journal?paged=1&limit=5', null, token)).body;
  assert(jv.items.length === 5 && jv.total > 5 && jv.totalAmount > 0, `journal ${jv.items.length}/${jv.total}`);
  const receipts = (await api('GET', '/ledger/receipts?paged=1&limit=10', null, token)).body;
  assert(receipts.total === 1, `receipts ${receipts.total}`);
});

// ───────────────────────── Books ─────────────────────────
console.log('\n══ Books ══');
await test('Trial balance and balance sheet still balance', async () => {
  const tb = (await api('GET', '/ledger/trial-balance', null, token)).body;
  assert(tb.isBalanced, `TB difference ${tb.difference} (Dr ${tb.totalDebit} / Cr ${tb.totalCredit})`);
  const bs = (await api('GET', '/ledger/balance-sheet', null, token)).body;
  assert(bs.isBalanced, `BS difference ${bs.difference}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
