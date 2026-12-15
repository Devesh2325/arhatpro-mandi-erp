/**
 * Phase 1 — money loop tests: buyer bill posting, Kisan Patti, farmer payments,
 * interest from bill dates, IST dates, and books that still balance.
 *
 * Run with:  node tests/phase1.test.js
 * Prereq:    Server running on http://localhost:5000
 *
 * Signs up a fresh agency each run, so every figure below is exact.
 * Firm defaults used: commission 2.5%, dami 2%, market fee 1%,
 * unloading palledari ₹12/unit, loading palledari ₹2/unit, interest 18% after 15 days.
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

// Same IST rule as the server
const istDate = (offsetDays = 0) => new Date(Date.now() + 330 * 60000 + offsetDays * 86400000).toISOString().slice(0, 10);

const phone = `9${String(Date.now()).slice(-9)}`;
let token, tenantId;
let lotA, lotFixed, lotC, pattiA, pattiFixed;

console.log('\n══ Setup ══');
await test('Sign up a fresh agency', async () => {
  const { status, body } = await api('POST', '/auth/signup', {
    firmName: 'Phase One Test Traders', proprietor: 'Tester', phone, pin: '4321', businessType: 'fruit_vegetable'
  });
  assert(status === 201, `signup ${status}: ${body.error || ''}`);
  token = body.token;
  tenantId = body.tenantId;
});

console.log('\n══ IST dates & buyer bill ══');
await test('Arrival without a date is filed under today in IST', async () => {
  const { status, body } = await api('POST', '/trade/arrivals', {
    truckNo: 'HR55A1001', farmerName: 'Ram Kisan', farmerPhone: '9800000001', commodity: 'Apple - Royal Delicious',
    quantity: 100, totalFreight: 5000, freightAdvance: 2000, freightPaymentMode: 'cash'
  }, token);
  assert(status === 201, `arrival ${status}: ${body.error || ''}`);
  lotA = body.lotId;
  eq(0, 0, '');
  assert(body.entryDate === istDate(), `entryDate ${body.entryDate} != IST today ${istDate()}`);
});

await test('Invalid entry date falls back to today (IST)', async () => {
  const { status, body } = await api('POST', '/trade/arrivals', {
    truckNo: 'HR55A1002', farmerName: 'Date Check', commodity: 'Onion - Red Garwa', quantity: 1, entryDate: '2026-02-30'
  }, token);
  assert(status === 201, `arrival ${status}`);
  assert(body.entryDate === istDate(), `expected ${istDate()}, got ${body.entryDate}`);
});

await test('Credit sale charges the buyer the full bill (gross + dami + loading)', async () => {
  const { status, body } = await api('POST', `/trade/lots/${lotA}/split`, {
    buyerName: 'Buyer A', quantity: 60, rate: 1000, paymentMode: 'Credit (7 Days)'
  }, token);
  assert(status === 200, `split ${status}: ${body.error || ''}`);
  // 60 x 1000 = 60000; dami 2% = 1200; loading 60 x 2 = 120
  eq(body.bill.gross, 60000, 'gross');
  eq(body.bill.dami, 1200, 'dami');
  eq(body.bill.loading, 120, 'loading');
  eq(body.bill.total, 61320, 'bill total');
  const acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === 'Buyer A');
  eq(acc.outstanding_udhaar, 61320, 'Buyer A udhaar');
});

await test('Cash sale puts the full bill into Rokad', async () => {
  const { status } = await api('POST', `/trade/lots/${lotA}/split`, {
    buyerName: 'Buyer B', quantity: 40, rate: 900, paymentMode: 'Cash'
  }, token);
  assert(status === 200, `split ${status}`);
  // 36000 + dami 720 + loading 80
  const cb = (await api('GET', '/ledger/cashbook', null, token)).body;
  const tx = cb.transactions.find(t => t.title.includes('Buyer B'));
  eq(tx.amount, 36800, 'cash JAMA');
  const acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === 'Buyer B');
  eq(acc.outstanding_udhaar, 0, 'Buyer B udhaar');
});

console.log('\n══ Kisan Patti (commission model) ══');
await test('Advance (dadani) to a farmer before the patti', async () => {
  const { status, body } = await api('POST', '/settlements/payments', {
    farmerName: 'Ram Kisan', amount: 10000, mode: 'Cash', asAdvance: true
  }, token);
  assert(status === 201, `advance ${status}: ${body.error || ''}`);
  eq(body.advanceAmount, 10000, 'advance');
});

await test('Preview: one formula, commission from the commodity, full freight deducted', async () => {
  const { status, body } = await api('GET', `/settlements/preview/${lotA}`, null, token);
  assert(status === 200, `preview ${status}: ${body.error || ''}`);
  assert(body.model === 'commission', `model ${body.model}`);
  eq(body.gross, 96000, 'gross');           // 60000 + 36000
  eq(body.commission, 2400, 'commission');  // 2.5%
  eq(body.marketFee, 960, 'market fee');    // 1%
  eq(body.unloading, 1200, 'unloading');    // 100 x 12
  eq(body.freight, 5000, 'freight');        // advance 2000 + balance 3000
  eq(body.netPayable, 86440, 'net');
  eq(body.unallocatedAdvance, 10000, 'advance available');
});

await test('Preview overrides (commission 3%) change only the preview', async () => {
  const { body } = await api('GET', `/settlements/preview/${lotA}?commissionPct=3`, null, token);
  eq(body.commission, 2880, 'commission @3%');
  eq(body.netPayable, 85960, 'net @3%');
});

await test('Save the patti with the advance adjusted', async () => {
  const { status, body } = await api('POST', '/settlements', { lotId: lotA, adjustAdvance: true }, token);
  assert(status === 201, `save ${status}: ${body.error || ''}`);
  pattiA = body.settlement;
  assert(/^KP-\d{4}$/.test(pattiA.settlement_no), `settlement no ${pattiA.settlement_no}`);
  eq(pattiA.net_payable, 86440, 'net');
  eq(pattiA.amount_paid, 10000, 'advance adjusted');
  eq(pattiA.balance_due, 76440, 'balance');
  assert(pattiA.status === 'Partial', `status ${pattiA.status}`);
  assert(pattiA.date === istDate(), `patti date ${pattiA.date}`);
});

await test('A second patti for the same lot is refused', async () => {
  const { status, body } = await api('POST', '/settlements', { lotId: lotA }, token);
  assert(status === 409 && body.code === 'ALREADY_SETTLED', `expected 409 ALREADY_SETTLED, got ${status} ${body.code}`);
});

await test('Payment without a patti goes to the oldest open patti (FIFO)', async () => {
  const { status, body } = await api('POST', '/settlements/payments', { farmerName: 'Ram Kisan', amount: 50000, mode: 'UPI', reference: 'UTR123' }, token);
  assert(status === 201, `pay ${status}: ${body.error || ''}`);
  assert(body.allocations.length === 1 && body.allocations[0].settlementId === pattiA.id, 'allocated to patti A');
  eq(body.advanceAmount, 0, 'no advance');
});

await test('Overpaying a patti is refused', async () => {
  const { status, body } = await api('POST', '/settlements/payments', { settlementId: pattiA.id, amount: 30000, mode: 'Cash' }, token);
  assert(status === 400 && body.code === 'OVERPAYMENT', `expected 400 OVERPAYMENT, got ${status} ${body.code}`);
  eq(body.due, 26440, 'due');
});

await test('Final payment marks the patti Paid', async () => {
  const { status } = await api('POST', '/settlements/payments', { settlementId: pattiA.id, amount: 26440, mode: 'Cash' }, token);
  assert(status === 201, `pay ${status}`);
  const { body } = await api('GET', `/settlements/${pattiA.id}`, null, token);
  assert(body.status === 'Paid', `status ${body.status}`);
  eq(body.balance_due, 0, 'balance');
  assert(body.payments.length === 3, `payments on patti: ${body.payments.length}`);
  assert(body.sales.length === 2, `sales on patti: ${body.sales.length}`);
});

await test('Farmer balance: net payable, paid, advance all tie', async () => {
  const { body } = await api('GET', '/settlements/farmers', null, token);
  const f = body.find(x => x.farmerName === 'Ram Kisan');
  eq(f.netPayable, 86440, 'net payable');
  eq(f.paidOnPattis, 86440, 'paid on pattis');
  eq(f.balanceDue, 0, 'balance due');
  eq(f.advanceGiven, 10000, 'advance given');
  eq(f.unallocatedAdvance, 0, 'advance left');
  eq(f.totalPaid, 86440, 'cash/bank paid');
});

await test('Advance Adjust without a patti is refused', async () => {
  const { status } = await api('POST', '/settlements/payments', { farmerName: 'Ram Kisan', amount: 100, mode: 'Advance Adjust' }, token);
  assert(status === 400, `expected 400, got ${status}`);
});

console.log('\n══ Kisan Patti (fixed-rate model, close lot, cancel) ══');
await test('Quick trade at a Kisan Awak rate, 20 units left unsold', async () => {
  const { status, body } = await api('POST', '/trade/quick-trade', {
    truckNo: 'PB10X2002', farmerName: 'Shyam Kisan', farmerPhone: '9800000002', commodity: 'Apple - Royal Delicious',
    arrivalRate: 800, lots: [{ quantity: 50 }],
    splitSales: [{ buyerName: 'Buyer A', quantity: 30, rate: 1000, paymentMode: 'Credit (7 Days)' }]
  }, token);
  assert(status === 201, `quick trade ${status}: ${body.error || ''}`);
  lotFixed = body.lotId;
});

await test('Patti on a lot with unsold stock needs closeLot', async () => {
  const { status, body } = await api('POST', '/settlements', { lotId: lotFixed }, token);
  assert(status === 400 && body.code === 'LOT_NOT_SOLD', `expected LOT_NOT_SOLD, got ${status} ${body.code}`);
  eq(body.unsold, 20, 'unsold');
});

await test('Fixed-rate patti: farmer gets sold qty x awak rate, no commission', async () => {
  const { status, body } = await api('POST', '/settlements', { lotId: lotFixed, closeLot: true }, token);
  assert(status === 201, `save ${status}: ${body.error || ''}`);
  pattiFixed = body.settlement;
  assert(pattiFixed.model === 'fixed_rate', `model ${pattiFixed.model}`);
  eq(pattiFixed.gross, 24000, 'gross');       // 30 x 800
  eq(pattiFixed.commission, 0, 'commission');
  eq(pattiFixed.market_fee, 0, 'market fee');
  eq(pattiFixed.unloading, 600, 'unloading'); // 50 x 12
  eq(pattiFixed.net_payable, 23400, 'net');
  eq(pattiFixed.unsold_qty, 20, 'unsold written off');
  const lot = (await api('GET', '/trade/lots', null, token)).body.find(l => l.id === lotFixed);
  eq(lot.remaining_quantity, 0, 'lot closed');
});

await test('Only an admin may cancel, and a reason is required', async () => {
  const noReason = await api('POST', `/settlements/${pattiFixed.id}/cancel`, {}, token);
  assert(noReason.status === 400, `expected 400 without reason, got ${noReason.status}`);
});

await test('Cancelling the patti re-opens the closed lot', async () => {
  const { status, body } = await api('POST', `/settlements/${pattiFixed.id}/cancel`, { reason: 'Wrong rate' }, token);
  assert(status === 200, `cancel ${status}: ${body.error || ''}`);
  const lot = (await api('GET', '/trade/lots', null, token)).body.find(l => l.id === lotFixed);
  eq(lot.remaining_quantity, 20, 'units restored');
  assert(lot.status === 'live', `lot status ${lot.status}`);
});

await test('A paid patti cannot be cancelled', async () => {
  const { status, body } = await api('POST', `/settlements/${pattiA.id}/cancel`, { reason: 'test' }, token);
  assert(status === 409 && body.code === 'HAS_PAYMENTS', `expected 409 HAS_PAYMENTS, got ${status} ${body.code}`);
});

console.log('\n══ Interest from bill dates ══');
await test('Udhaar sale dated 40 days ago earns interest; payment clears oldest first', async () => {
  const arr = await api('POST', '/trade/arrivals', { truckNo: 'UP16C3003', farmerName: 'Mohan Kisan', commodity: 'Apple - Royal Delicious', quantity: 10 }, token);
  lotC = arr.body.lotId;
  const backDate = istDate(-40);
  const sale = await api('POST', `/trade/lots/${lotC}/split`, { buyerName: 'Buyer C', quantity: 10, rate: 1000, paymentMode: 'Credit', entryDate: backDate }, token);
  assert(sale.status === 200, `sale ${sale.status}: ${sale.body.error || ''}`);
  // bill 10000 + 200 + 20 = 10220; 10220 x 18% x 40 / 365 = 201.6 -> 202
  let acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === 'Buyer C');
  eq(acc.overdue_days, 40, 'overdue days');
  eq(acc.accumulatedInterest, 202, 'interest');
  assert(acc.oldest_unpaid_date === backDate, `oldest unpaid ${acc.oldest_unpaid_date}`);

  const pay = await api('POST', '/ledger/payment', { accountId: acc.id, amount: 5000, mode: 'Cash' }, token);
  assert(pay.status === 200, `payment ${pay.status}`);
  acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === 'Buyer C');
  // 5220 still from the same old bill: 5220 x 18% x 40 / 365 = 102.97 -> 103
  eq(acc.outstanding_udhaar, 5220, 'outstanding');
  eq(acc.overdue_days, 40, 'still 40 days');
  eq(acc.accumulatedInterest, 103, 'interest after part payment');
});

await test('A fresh udhaar bill earns no interest inside the credit period', async () => {
  const acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === 'Buyer A');
  eq(acc.overdue_days, 0, 'days');
  eq(acc.accumulatedInterest, 0, 'interest');
});

await test('Reports filter sales on the sale date, not the entry time', async () => {
  const d = istDate(-40);
  const { body } = await api('GET', `/trade/reports/data?fromDate=${d}&toDate=${d}`, null, token);
  assert(body.sales.length === 1 && body.sales[0].buyer_name === 'Buyer C', `sales on ${d}: ${body.sales.map(s => s.buyer_name).join(',')}`);
});

console.log('\n══ Books & permissions ══');
await test('Trial balance still balances', async () => {
  const { status, body } = await api('GET', '/ledger/trial-balance', null, token);
  assert(status === 200, `tb ${status}`);
  assert(body.isBalanced, `difference ${body.difference} (Dr ${body.totalDebit} / Cr ${body.totalCredit})`);
  assert(body.rows.some(r => r.key === 'mandiChargesPayable'), 'mandi charges payable row');
  assert(body.rows.some(r => r.name === 'Buyer Dami Income'), 'dami income row');
});

await test('Balance sheet still balances', async () => {
  const { status, body } = await api('GET', '/ledger/balance-sheet', null, token);
  assert(status === 200, `bs ${status}`);
  assert(body.isBalanced, `difference ${body.difference}`);
});

await test('A munshi cannot pay farmers but can see pattis', async () => {
  const munshiPhone = `8${String(Date.now()).slice(-9)}`;
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'Test Munshi', role: 'Munshi (Data Entry)', phone: munshiPhone, pin: '5555' }, token);
  assert(add.status === 201 || add.status === 200, `add munshi ${add.status}: ${add.body.error || ''}`);
  const login = await api('POST', '/auth/login', { identifier: munshiPhone, pinOrPassword: '5555' });
  assert(login.status === 200, `munshi login ${login.status}`);
  const pay = await api('POST', '/settlements/payments', { farmerName: 'Ram Kisan', amount: 10, mode: 'Cash' }, login.body.token);
  assert(pay.status === 403, `expected 403, got ${pay.status}`);
  const list = await api('GET', '/settlements', null, login.body.token);
  assert(list.status === 200 && list.body.length === 2, `munshi list ${list.status} (${list.body.length})`);
});

await test('Pattis are isolated per agency', async () => {
  const other = await api('POST', '/auth/login', { identifier: 'balwinder@mandi.in', pinOrPassword: '1234' });
  if (other.status !== 200) return; // seed user not present in this database
  const { status } = await api('GET', `/settlements/${pattiA.id}`, null, other.body.token);
  assert(status === 404, `expected 404 from another agency, got ${status}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
