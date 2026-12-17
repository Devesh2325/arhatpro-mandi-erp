/**
 * CA books over a whole mandi day.
 *
 * One agency goes through the usual work (stock entry, credit and cash sales with dami,
 * buyer payments in cash and bank, wastage, Kisan Patti, farmer payment, driver freight,
 * expenses, a manual journal voucher, a cancelled sale). After every step:
 *   - the trial balance and the balance sheet both balance,
 *   - cash and bank in the books equal the closing of the cash book and bank book,
 *   - Sundry Debtors equal the buyers' outstanding,
 *   - the balance sheet's assets equal the trial balance's debit-side assets.
 *
 * Run with:  node tests/books.test.js
 * Prereq:    Server on http://localhost:5000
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
const near = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.5;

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
const ok = (r, what) => assert(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${r.body.error || ''}`);

const uniquePhone = (prefix) => `${prefix}${String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)}`;
const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
let token;

const lotsList = async () => {
  const r = await api('GET', '/trade/lots', null, token);
  return Array.isArray(r.body) ? r.body : (r.body.items || []);
};

// The checks run after every step
async function booksTie(step) {
  const [tb, bs, cash, bank, accounts] = await Promise.all([
    api('GET', '/ledger/trial-balance', null, token),
    api('GET', '/ledger/balance-sheet', null, token),
    api('GET', '/ledger/cashbook?mode=cash', null, token),
    api('GET', '/ledger/cashbook?mode=bank', null, token),
    api('GET', '/ledger/accounts', null, token)
  ]);
  assert(tb.status === 200 && bs.status === 200, `${step}: books ${tb.status}/${bs.status} ${tb.body.error || bs.body.error || ''}`);
  assert(tb.body.isBalanced, `${step}: trial balance off by ${tb.body.difference} (Dr ${tb.body.totalDebit} / Cr ${tb.body.totalCredit})`);
  assert(bs.body.isBalanced, `${step}: balance sheet off by ${bs.body.difference} (assets ${bs.body.totalAssets} / liab+cap ${bs.body.totalLiabilitiesAndEquity})`);

  const row = (key) => tb.body.rows.find(r => r.key === key) || { debit: 0, credit: 0 };
  const net = (key) => (row(key).debit || 0) - (row(key).credit || 0);
  assert(near(net('cash'), cash.body.closingBalance), `${step}: cash in books ${net('cash')} vs cash book ${cash.body.closingBalance}`);
  assert(near(net('bank'), bank.body.closingBalance), `${step}: bank in books ${net('bank')} vs bank book ${bank.body.closingBalance}`);
  const owed = (Array.isArray(accounts.body) ? accounts.body : []).reduce((s, a) => s + (Number(a.outstanding_udhaar) || 0), 0);
  assert(near(net('debtors'), owed), `${step}: debtors ${net('debtors')} vs buyers owe ${owed}`);

  const bsAsset = (key) => (bs.body.assets.currentAssets.find(a => a.key === key) || { amount: 0 }).amount;
  for (const key of ['cash', 'debtors', 'closingStock']) {
    assert(near(bsAsset(key), net(key)), `${step}: balance sheet ${key} ${bsAsset(key)} vs trial balance ${net(key)}`);
  }
  return { tb: tb.body, bs: bs.body };
}

console.log('\n══ CA books over a mandi day ══');

let stockLot, fixedLot, saleToCancel, buyerA;

await test('New agency with opening cash and bank', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Books Firm ${Date.now() % 1e6}`, proprietor: 'Owner', phone: uniquePhone('7'), pin: '4321' });
  ok(s, 'signup');
  token = s.body.token;
  ok(await api('POST', `/tenants/${s.body.tenantId}/setup`, { crops: ['banana', 'potato'] }, token), 'setup');
  ok(await api('POST', '/ledger/opening-cash', { amount: 20000 }, token), 'opening cash');
  ok(await api('POST', '/ledger/opening-cash', { amount: 50000, mode: 'bank' }, token), 'opening bank');
  await booksTie('opening');
});

await test('Stock entry (sell later) with freight advance paid in cash', async () => {
  const r = await api('POST', '/trade/quick-trade', {
    entryDate: today, commodity: 'Banana', farmerName: 'Gurmel Singh', truckNo: 'PB-10-AB-1111',
    totalFreight: 3000, freightAdvance: 1000, lots: [{ quantity: 100 }], sellLater: true
  }, token);
  ok(r, 'entry');
  stockLot = r.body.lotId;
  await booksTie('stock entry');
});

await test('Credit sale from stock with dami', async () => {
  ok(await api('POST', `/trade/lots/${encodeURIComponent(stockLot)}/split`, {
    buyerName: 'Buyer A', quantity: 60, rate: 300, paymentMode: 'Credit (7 Days)', damiPct: 1, entryDate: today
  }, token), 'sale');
  await booksTie('credit sale');
});

await test('Fixed-rate entry sold now, part cash, part credit', async () => {
  const r = await api('POST', '/trade/quick-trade', {
    entryDate: today, commodity: 'Potato', farmerName: 'Ram Kisan', truckNo: 'UP-16-CD-2222', arrivalRate: 250,
    lots: [{ quantity: 50 }],
    splitSales: [
      { buyerName: 'Buyer B', quantity: 30, rate: 320, paymentMode: 'Cash' },
      { buyerName: 'Buyer A', quantity: 20, rate: 310, paymentMode: 'Credit (7 Days)' }
    ]
  }, token);
  ok(r, 'quick trade');
  fixedLot = r.body.lotId;
  await booksTie('fixed-rate sale');
});

await test('Buyer pays part in cash and part in bank', async () => {
  const accounts = (await api('GET', '/ledger/accounts', null, token)).body;
  buyerA = accounts.find(a => a.party_name === 'Buyer A');
  assert(buyerA, 'Buyer A account');
  ok(await api('POST', '/ledger/payment', { accountId: buyerA.id, amount: 5000, mode: 'Cash' }, token), 'cash receipt');
  ok(await api('POST', '/ledger/payment', { accountId: buyerA.id, amount: 3000, mode: 'Bank / UPI', reference: 'UTR1' }, token), 'bank receipt');
  await booksTie('buyer payments');
});

await test('Wastage written off the stock lot', async () => {
  ok(await api('POST', `/trade/lots/${encodeURIComponent(stockLot)}/wastage`, { quantity: 5, type: 'wastage', reason: 'Rotten' }, token), 'wastage');
  await booksTie('wastage');
});

await test('Rest of the stock sold, then Kisan Patti made and the farmer paid', async () => {
  ok(await api('POST', `/trade/lots/${encodeURIComponent(stockLot)}/split`, {
    buyerName: 'Buyer C', quantity: 35, rate: 280, paymentMode: 'Credit (7 Days)', entryDate: today
  }, token), 'sale');
  await booksTie('stock sold out');
  const p = await api('POST', '/settlements', { lotId: stockLot }, token);
  ok(p, 'patti');
  await booksTie('patti');
  ok(await api('POST', '/settlements/payments', { settlementId: p.body.settlement.id, amount: 4000, mode: 'Cash' }, token), 'farmer payment');
  await booksTie('farmer payment');
});

await test('Driver freight balance paid, expense and a manual journal voucher', async () => {
  ok(await api('POST', '/ledger/drivers/payment', { truckNo: 'PB-10-AB-1111', driverName: 'Driver', amount: 2000, paymentMode: 'Cash' }, token), 'driver');
  await booksTie('driver freight');
  ok(await api('POST', '/ledger/cashbook', { type: 'KHARCH', title: 'Tea for labour', amount: 500, head: 'Tea & Refreshment' }, token), 'expense');
  await booksTie('expense');
  ok(await api('POST', '/ledger/journal', { debitAccount: 'Shop Rent', creditAccount: 'Cash in Hand', debitAmount: 1500, creditAmount: 1500, narration: 'Rent' }, token), 'journal');
  await booksTie('journal voucher');
});

await test('A driver freight payment is cancelled: freight is due again and the books still tie', async () => {
  // A truck with 1,200 freight still due
  ok(await api('POST', '/trade/quick-trade', {
    entryDate: today, commodity: 'Banana', farmerName: 'Gurmel Singh', truckNo: 'HR-55-XY-9999', driverName: 'Balwant',
    totalFreight: 1200, freightAdvance: 0, lots: [{ quantity: 10 }], sellLater: true
  }, token), 'entry with freight due');
  const driverRow = async () => (await api('GET', '/ledger/drivers', null, token)).body.drivers.find(d => d.truckNo === 'HR-55-XY-9999');
  const before = await driverRow();
  assert(near(before.freightBalance, 1200), `freight due: ${before.freightBalance}`);
  const pay = await api('POST', '/ledger/drivers/payment', { truckNo: 'HR-55-XY-9999', driverName: 'Balwant', amount: 800, paymentMode: 'Cash' }, token);
  ok(pay, 'payment');
  assert(near((await driverRow()).freightBalance, 400), 'freight due after paying 800');
  const paid = await driverRow();
  const p = paid.payments.find(x => x.voucher_no === pay.body.voucherNo);
  assert(p && p.status === 'Active', 'payment listed under the driver');
  const cash = (await api('GET', '/ledger/cashbook?mode=cash', null, token)).body;
  const row = (cash.transactions || cash.entries || []).find(x => x.ref_id === p.voucher_no);
  assert(row && row.cancelKind === 'driverPayment', `Rokad row cancellable: ${row && row.cancelKind}`);

  const noReason = await api('POST', `/ledger/drivers/payments/${encodeURIComponent(p.id)}/cancel`, {}, token);
  assert(noReason.status === 400, `without a reason: ${noReason.status}`);
  ok(await api('POST', `/ledger/drivers/payments/${encodeURIComponent(p.id)}/cancel`, { reason: 'Paid twice by mistake' }, token), 'cancel');
  const after = await driverRow();
  assert(near(after.freightBalance, before.freightBalance), `freight due back: ${after.freightBalance} vs ${before.freightBalance}`);
  assert(near(after.freightPaid, before.freightPaid), `paid back to ${after.freightPaid} vs ${before.freightPaid}`);
  assert(after.payments.find(x => x.id === p.id).status === 'Cancelled', 'marked cancelled');
  const again = await api('POST', `/ledger/drivers/payments/${encodeURIComponent(p.voucher_no)}/cancel`, { reason: 'again' }, token);
  assert(again.status === 400 && again.body.code === 'ALREADY_CANCELLED', `second cancel: ${again.status}`);
  await booksTie('driver payment cancelled');
});

await test('A sale is cancelled with a reason', async () => {
  const lot = (await lotsList()).find(l => l.id === fixedLot);
  saleToCancel = lot.splitSales.find(s => s.buyer_name === 'Buyer A');
  assert(saleToCancel, 'sale to cancel');
  ok(await api('POST', `/trade/sales/${encodeURIComponent(saleToCancel.id)}/cancel`, { reason: 'Wrong buyer' }, token), 'cancel');
  const { tb } = await booksTie('cancelled sale');
  console.log(`   (trial balance: Dr ${tb.totalDebit} = Cr ${tb.totalCredit})`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
