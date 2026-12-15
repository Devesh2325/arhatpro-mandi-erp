/**
 * Phase 2 — trustworthy books: dated Rokad and bank book, contra, cancellation with
 * reversal (cash entries, receipts, sales, arrivals, farmer payments, journal vouchers),
 * party_id links, crate balances from all movements, and books that still balance.
 *
 * Run with:  node tests/phase2.test.js
 * Prereq:    Server running on http://localhost:5000
 *
 * Signs up a fresh agency each run, so every figure below is exact.
 * Firm defaults used: dami 2%, loading palledari ₹2/unit.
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
const yesterday = istDate(-1);

const phone = `7${String(Date.now()).slice(-9)}`;
let token, tenantId, munshiToken;
const account = async (name) => (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_name === name);
const book = async (mode, extra = '') => (await api('GET', `/ledger/cashbook?mode=${mode}${extra}`, null, token)).body;
const lotById = async (id) => (await api('GET', '/trade/lots', null, token)).body.find(l => l.id === id);
const newLot = async (farmerName, quantity, extra = {}) => {
  const r = await api('POST', '/trade/arrivals', { truckNo: `HR26X${Math.floor(1000 + Math.random() * 8999)}`, farmerName, commodity: 'Apple', quantity, ...extra }, token);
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
    firmName: 'Phase Two Test Traders', proprietor: 'Tester', phone, pin: '4321', businessType: 'fruit_vegetable'
  });
  assert(status === 201, `signup ${status}: ${body.error || ''}`);
  token = body.token;
  tenantId = body.tenantId;
  const munshiPhone = `6${String(Date.now()).slice(-9)}`;
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'P2 Munshi', role: 'Munshi (Data Entry)', phone: munshiPhone, pin: '5555' }, token);
  assert(add.status === 201 || add.status === 200, `add munshi ${add.status}`);
  munshiToken = (await api('POST', '/auth/login', { identifier: munshiPhone, pinOrPassword: '5555' })).body.token;
  assert(munshiToken, 'munshi token');
});

console.log('\n══ Dated Rokad & bank book ══');
let teaEntryId;
await test('Rokad entry keeps its business date and its account head', async () => {
  await api('POST', '/ledger/opening-cash', { amount: 10000 }, token);
  const r = await api('POST', '/ledger/cashbook', { type: 'KHARCH', title: 'Tea for labour', amount: 300, date: yesterday, head: 'Tea & Refreshment' }, token);
  assert(r.status === 201, `entry ${r.status}: ${r.body.error || ''}`);
  teaEntryId = r.body.id;
  const day = await book('cash', `&date=${yesterday}`);
  eq(day.period.opening, 10000, 'opening of yesterday');
  eq(day.period.kharch, 300, 'kharch of yesterday');
  eq(day.period.closing, 9700, 'closing of yesterday');
  assert(day.transactions.length === 1 && day.transactions[0].date === yesterday, 'one entry dated yesterday');
  const todayBook = await book('cash', `&date=${today}`);
  eq(todayBook.period.opening, 9700, "today's opening = yesterday's closing");
});

await test('Day-wise list chains opening to the previous closing', async () => {
  const cb = await book('cash');
  assert(Array.isArray(cb.days) && cb.days.length >= 1, 'days list');
  for (let i = 0; i < cb.days.length - 1; i++) {
    eq(cb.days[i].opening, cb.days[i + 1].closing, `day ${cb.days[i].date} opening`);
  }
});

await test('A Rokad entry cannot use a buyer or party account as its head', async () => {
  const r1 = await api('POST', '/ledger/cashbook', { type: 'JAMA', title: 'x', amount: 10, head: 'Sundry Debtors - Someone' }, token);
  assert(r1.status === 400 && r1.body.code === 'INVALID_HEAD', `prefix head: ${r1.status} ${r1.body.code}`);
});

await test('Opening bank balance and a cash deposit (contra) move both books', async () => {
  const ob = await api('POST', '/ledger/opening-cash', { amount: 50000, mode: 'bank' }, token);
  assert(ob.status === 200, `opening bank ${ob.status}`);
  const c = await api('POST', '/ledger/contra', { direction: 'deposit', amount: 2000 }, token);
  assert(c.status === 201, `contra ${c.status}: ${c.body.error || ''}`);
  eq((await book('bank')).closingBalance, 52000, 'bank closing');
  eq((await book('cash')).closingBalance, 7700, 'cash closing'); // 10000 - 300 - 2000
});

console.log('\n══ Bank sales & buyer receipts ══');
let lotU, lotR, saleR, saleU, receiptCash;
await test('A UPI sale goes to the bank book, not the Rokad', async () => {
  lotU = (await newLot('Kisan U', 10)).lotId;
  const res = await sell(lotU, 'Buyer U', 10, 1000, 'UPI');
  saleU = res.saleId;
  const bank = await book('bank');
  const row = bank.transactions.find(t => t.ref_type === 'sale' && t.ref_id === saleU);
  assert(row, 'bank row for the sale');
  eq(row.amount, 10220, 'bank receipt'); // 10000 + 200 dami + 20 loading
  assert(!(await book('cash')).transactions.some(t => t.ref_id === saleU), 'not in Rokad');
});

await test('A back-dated bank receipt lands in the bank book on its own date', async () => {
  lotR = (await newLot('Kisan R', 20)).lotId;
  saleR = (await sell(lotR, 'Buyer R', 20, 500, 'Credit')).saleId; // 10000 + 200 + 40 = 10240
  const acc = await account('Buyer R');
  eq(acc.outstanding_udhaar, 10240, 'udhaar');
  const d = istDate(-2);
  const pay = await api('POST', '/ledger/payment', { accountId: acc.id, amount: 4000, mode: 'Bank / UPI', date: d, reference: 'UTR123' }, token);
  assert(pay.status === 200 && pay.body.receiptId, `payment ${pay.status}`);
  const bankDay = await book('bank', `&date=${d}`);
  assert(bankDay.transactions.some(t => t.ref_type === 'receipt' && Number(t.amount) === 4000), 'receipt on its date');
  eq((await account('Buyer R')).outstanding_udhaar, 6240, 'udhaar after receipt');
});

await test('Paying more than the udhaar leaves a credit balance (not lost)', async () => {
  const acc = await account('Buyer R');
  const pay = await api('POST', '/ledger/payment', { accountId: acc.id, amount: 7000, mode: 'Cash' }, token);
  assert(pay.status === 200, `payment ${pay.status}`);
  receiptCash = pay.body.receiptId;
  eq((await account('Buyer R')).outstanding_udhaar, -760, 'credit balance');
});

console.log('\n══ Cancel with reversal ══');
await test('Cancelling needs a reason, and a munshi cannot cancel', async () => {
  const noReason = await api('POST', `/ledger/receipts/${receiptCash}/cancel`, {}, token);
  assert(noReason.status === 400, `no reason ${noReason.status}`);
  const munshi = await api('POST', `/ledger/receipts/${receiptCash}/cancel`, { reason: 'wrong' }, munshiToken);
  assert(munshi.status === 403, `munshi ${munshi.status}`);
});

await test('Cancel a receipt: udhaar comes back and Rokad gets a reversing entry', async () => {
  const before = (await book('cash')).closingBalance;
  const r = await api('POST', `/ledger/receipts/${receiptCash}/cancel`, { reason: 'Entered twice' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  eq((await account('Buyer R')).outstanding_udhaar, 6240, 'udhaar back');
  const cb = await book('cash');
  eq(cb.closingBalance, before - 7000, 'cash after reversal');
  const original = cb.transactions.find(t => t.ref_type === 'receipt' && t.ref_id === receiptCash && !t.reversal_of);
  assert(original && original.reversed_by && original.cancelKind === null, 'original marked reversed');
  const again = await api('POST', `/ledger/receipts/${receiptCash}/cancel`, { reason: 'again' }, token);
  assert(again.status === 400, `second cancel ${again.status}`);
});

await test('Cancel a Rokad entry: the head nets to zero in the trial balance', async () => {
  const r = await api('POST', `/ledger/cashbook/${teaEntryId}/cancel`, { reason: 'Not our expense' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  const tb = (await api('GET', '/ledger/trial-balance', null, token)).body;
  assert(!tb.rows.some(row => row.name === 'Tea & Refreshment'), 'tea head gone from TB');
});

await test('An entry made by a sale cannot be cancelled from the Rokad', async () => {
  const cashSaleLot = (await newLot('Kisan C', 5)).lotId;
  const res = await sell(cashSaleLot, 'Buyer Cash', 5, 100, 'Cash');
  const row = (await book('cash')).transactions.find(t => t.ref_type === 'sale' && t.ref_id === res.saleId);
  const r = await api('POST', `/ledger/cashbook/${row.id}/cancel`, { reason: 'x' }, token);
  assert(r.status === 409 && r.body.code === 'LINKED_ENTRY', `expected 409 LINKED_ENTRY, got ${r.status} ${r.body.code}`);
});

await test('Cancel a credit sale: stock back to the lot, bill off the buyer, voucher reversed', async () => {
  const r = await api('POST', `/trade/sales/${saleR}/cancel`, { reason: 'Wrong buyer' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  const lot = await lotById(lotR);
  eq(lot.remaining_quantity, 20, 'remaining back');
  assert(lot.status === 'live' && lot.splitSales.length === 0, 'lot live, no active sales');
  // 6240 owed - 10240 bill = 4000 credit (the buyer already paid 4000 by bank)
  eq((await account('Buyer R')).outstanding_udhaar, -4000, 'buyer credit');
  const jv = (await api('GET', '/ledger/journal', null, token)).body;
  assert(jv.some(j => j.voucher_no.startsWith('REV-JV-SL')), 'reversal voucher posted');
  const again = await api('POST', `/trade/sales/${saleR}/cancel`, { reason: 'again' }, token);
  assert(again.status === 400, `second cancel ${again.status}`);
});

await test('Cancel a UPI sale: the bank book gets the reversing entry', async () => {
  const before = (await book('bank')).closingBalance;
  const r = await api('POST', `/trade/sales/${saleU}/cancel`, { reason: 'Payment bounced' }, token);
  assert(r.status === 200, `cancel ${r.status}`);
  eq((await book('bank')).closingBalance, before - 10220, 'bank after reversal');
});

let lotP, pattiP;
await test('A sale on a lot with a Kisan Patti cannot be cancelled', async () => {
  lotP = (await newLot('Kisan P', 10)).lotId;
  const s = await sell(lotP, 'Buyer P', 10, 1000, 'Credit');
  const p = await api('POST', '/settlements', { lotId: lotP }, token);
  assert(p.status === 201, `patti ${p.status}: ${p.body.error || ''}`);
  pattiP = p.body.settlement;
  const r = await api('POST', `/trade/sales/${s.saleId}/cancel`, { reason: 'x' }, token);
  assert(r.status === 409 && r.body.code === 'PATTI_EXISTS', `expected PATTI_EXISTS, got ${r.status} ${r.body.code}`);
});

await test('Cancel a farmer payment: the patti owes it again and cash comes back', async () => {
  const cashBefore = (await book('cash')).closingBalance;
  const pay = await api('POST', '/settlements/payments', { settlementId: pattiP.id, amount: 1000, mode: 'Cash' }, token);
  assert(pay.status === 201, `pay ${pay.status}`);
  const r = await api('POST', `/settlements/payments/${pay.body.paymentNo}/cancel`, { reason: 'Paid to wrong farmer' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  const p = (await api('GET', `/settlements/${pattiP.id}`, null, token)).body;
  eq(p.amount_paid, 0, 'patti paid');
  assert(p.status === 'Pending', `status ${p.status}`);
  eq((await book('cash')).closingBalance, cashBefore, 'cash back where it was');
  const cancelPatti = await api('POST', `/settlements/${pattiP.id}/cancel`, { reason: 'Redo' }, token);
  assert(cancelPatti.status === 200, `patti cancel after payment reversal ${cancelPatti.status}: ${cancelPatti.body.error || ''}`);
});

await test('An advance already adjusted on a patti cannot be cancelled', async () => {
  const lot = (await newLot('Kisan Adv', 5)).lotId;
  await sell(lot, 'Buyer Adv', 5, 1000, 'Credit');
  const adv = await api('POST', '/settlements/payments', { farmerName: 'Kisan Adv', amount: 500, mode: 'Cash', asAdvance: true }, token);
  assert(adv.status === 201, `advance ${adv.status}`);
  const p = await api('POST', '/settlements', { lotId: lot, adjustAdvance: true }, token);
  assert(p.status === 201, `patti ${p.status}`);
  const r = await api('POST', `/settlements/payments/${adv.body.paymentNo}/cancel`, { reason: 'x' }, token);
  assert(r.status === 409 && r.body.code === 'ADVANCE_USED', `expected ADVANCE_USED, got ${r.status} ${r.body.code}`);
});

await test('An arrival with sales cannot be cancelled', async () => {
  const lot = (await api('GET', '/trade/lots', null, token)).body.find(l => l.farmer_name === 'Kisan C');
  const r = await api('POST', `/trade/arrivals/${lot.arrival_id}/cancel`, { reason: 'x' }, token);
  assert(r.status === 409 && r.body.code === 'HAS_SALES', `expected HAS_SALES, got ${r.status} ${r.body.code}`);
});

await test('Cancel an arrival: freight advance back in Rokad, crates reversed, lot gone', async () => {
  const cashBefore = (await book('cash')).closingBalance;
  const a = await newLot('Kisan Cancel', 50, { totalFreight: 3000, freightAdvance: 1000, freightPaymentMode: 'cash', farmerCratesIn: 50 });
  eq((await book('cash')).closingBalance, cashBefore - 1000, 'advance paid');
  const r = await api('POST', `/trade/arrivals/${a.id}/cancel`, { reason: 'Truck turned back' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  eq((await book('cash')).closingBalance, cashBefore, 'advance back');
  const arrivals = (await api('GET', '/trade/arrivals', null, token)).body;
  assert(!arrivals.some(x => x.id === a.id), 'hidden from arrivals');
  const all = (await api('GET', '/trade/arrivals?includeCancelled=1', null, token)).body;
  assert(all.find(x => x.id === a.id).status === 'Cancelled', 'kept on record as Cancelled');
  assert(!(await lotById(a.lotId)), 'lot gone from lots');
  const crates = (await api('GET', '/ledger/crates', null, token)).body;
  const kc = crates.partyCrates.find(p => p.name === 'Kisan Cancel');
  eq(kc ? kc.netBalance : 0, 0, 'farmer crates');
});

await test('An arrival with freight paid to the driver cannot be cancelled', async () => {
  const a = await newLot('Kisan Driver', 10, { totalFreight: 2000, freightAdvance: 0, freightPaymentMode: 'driver_ledger', driverName: 'Raju' });
  const pay = await api('POST', '/ledger/drivers/payment', { driverName: 'Raju', truckNo: 'X', amount: 500, paymentMode: 'UPI', arrivalId: a.id }, token);
  assert(pay.status === 200, `driver pay ${pay.status}`);
  const bank = await book('bank');
  assert(bank.transactions.some(t => t.ref_type === 'driver_payment' && Number(t.amount) === 500), 'UPI freight in bank book');
  const r = await api('POST', `/trade/arrivals/${a.id}/cancel`, { reason: 'x' }, token);
  assert(r.status === 409 && r.body.code === 'HAS_DRIVER_PAYMENT', `expected HAS_DRIVER_PAYMENT, got ${r.status} ${r.body.code}`);
});

await test('Cancel a manual journal voucher; auto vouchers are refused', async () => {
  const cashBefore = (await book('cash')).closingBalance;
  const jv = await api('POST', '/ledger/journal', {
    debitAccount: 'Cash in Hand (रोकड़ बही)', creditAccount: 'Capital Introduced', debitAmount: 1000, creditAmount: 1000, narration: 'Owner put in cash'
  }, token);
  assert(jv.status === 201, `jv ${jv.status}: ${jv.body.error || ''}`);
  eq((await book('cash')).closingBalance, cashBefore + 1000, 'cash in');
  const r = await api('POST', `/ledger/journal/${jv.body.voucherNo}/cancel`, { reason: 'Wrong amount' }, token);
  assert(r.status === 200, `cancel ${r.status}: ${r.body.error || ''}`);
  eq((await book('cash')).closingBalance, cashBefore, 'cash back');
  const lines = (await api('GET', '/ledger/journal', null, token)).body.filter(j => j.voucher_no === jv.body.voucherNo);
  assert(lines.length && lines.every(l => l.status === 'Reversed' && !l.cancellable), 'voucher marked reversed');
  const auto = (await api('GET', '/ledger/journal', null, token)).body.find(j => j.voucher_no.startsWith('JV-SL'));
  const ra = await api('POST', `/ledger/journal/${auto.voucher_no}/cancel`, { reason: 'x' }, token);
  assert(ra.status === 409 && ra.body.code === 'AUTO_VOUCHER', `expected AUTO_VOUCHER, got ${ra.status}`);
});

console.log('\n══ Parties & crates ══');
await test('Two buyers with the same name keep separate accounts (party_id)', async () => {
  const p1 = await api('POST', '/trade/parties', { name: 'Ram Singh', type: 'Buyer', shortCode: 'RS1', mobile: '9000000001' }, token);
  const p2 = await api('POST', '/trade/parties', { name: 'Ram Singh', type: 'Buyer', shortCode: 'RS2', mobile: '9000000002' }, token);
  assert(p1.status === 201 && p2.status === 201, `parties ${p1.status}/${p2.status}`);
  const lot = (await newLot('Kisan RS', 10)).lotId;
  await sell(lot, 'Ram Singh', 10, 100, 'Credit', { buyerPartyId: p2.body.id }); // 1000 + 20 + 20
  const accs = (await api('GET', '/ledger/accounts', null, token)).body.filter(a => a.party_name === 'Ram Singh');
  assert(accs.length === 2, `two accounts, got ${accs.length}`);
  eq(accs.find(a => a.party_id === p2.body.id).outstanding_udhaar, 1040, 'second Ram Singh');
  eq(accs.find(a => a.party_id === p1.body.id).outstanding_udhaar, 0, 'first Ram Singh');
});

await test('Renaming a party renames its Bahi-Khata account', async () => {
  const parties = (await api('GET', '/trade/parties', null, token)).body;
  const p2 = parties.find(p => p.short_code === 'RS2');
  const r = await api('PUT', `/trade/parties/${p2.id}`, { name: 'Ram Singh (Karnal)' }, token);
  assert(r.status === 200, `rename ${r.status}`);
  const acc = (await api('GET', '/ledger/accounts', null, token)).body.find(a => a.party_id === p2.id);
  assert(acc.party_name === 'Ram Singh (Karnal)', `account name ${acc.party_name}`);
  eq(acc.outstanding_udhaar, 1040, 'balance kept');
});

await test('Crate balances count every movement, not just the latest 100', async () => {
  for (let i = 0; i < 105; i++) {
    const r = await api('POST', '/ledger/crates/movement', { entityType: 'party', entityName: 'Crate Buyer', partyType: 'Buyer', movementType: 'GIVEN', cratesCount: 1 }, token);
    assert(r.status === 201, `movement ${i}: ${r.status}`);
  }
  const crates = (await api('GET', '/ledger/crates', null, token)).body;
  eq(crates.partyCrates.find(p => p.name === 'Crate Buyer').netBalance, 105, 'crates with buyer');
  assert(crates.recentTransactions.length === 100, 'display list still capped at 100');
});

console.log('\n══ Books ══');
await test('Trial balance balances, with a bank row', async () => {
  const { status, body } = await api('GET', '/ledger/trial-balance', null, token);
  assert(status === 200, `tb ${status}`);
  assert(body.isBalanced, `difference ${body.difference} (Dr ${body.totalDebit} / Cr ${body.totalCredit})`);
  assert(body.rows.some(r => r.key === 'bank'), 'bank row');
});

await test('Balance sheet balances', async () => {
  const { status, body } = await api('GET', '/ledger/balance-sheet', null, token);
  assert(status === 200, `bs ${status}`);
  assert(body.isBalanced, `difference ${body.difference}`);
});

await test('Cash book and bank book are kept apart per agency', async () => {
  const other = await api('POST', '/auth/login', { identifier: 'balwinder@mandi.in', pinOrPassword: '1234' });
  if (other.status !== 200) return; // seed user not present in this database
  const r = await api('POST', `/ledger/cashbook/${teaEntryId}/cancel`, { reason: 'x' }, other.body.token);
  assert(r.status === 404, `expected 404 from another agency, got ${r.status}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
