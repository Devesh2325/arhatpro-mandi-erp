/**
 * Farmer accounts kept by party, plus small fixes.
 *  - two farmers with the same name (two saved parties) get separate accounts: balances, pattis
 *    paid oldest-first, advances and statements never mix
 *  - one farmer paid by name only (no party picked) stays in one account
 *  - a stock entry keeps the produce's own unit (banana: crate), the owner's name has no firm in brackets
 *
 * Run with:  node tests/farmers.test.js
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
const farmers = async () => (await api('GET', '/settlements/farmers', null, token)).body;

// A stock entry for a farmer, sold to a buyer in cash; returns the lot id
async function entrySold({ farmerName, farmerPartyId, qty, rate }) {
  const e = await api('POST', '/trade/quick-trade', {
    entryDate: today, commodity: 'Banana', farmerName, farmerPartyId, truckNo: `HR-${Math.floor(10 + Math.random() * 89)}-T-${Date.now() % 10000}`,
    lots: [{ quantity: qty }], sellLater: true
  }, token);
  ok(e, 'entry');
  ok(await api('POST', `/trade/lots/${encodeURIComponent(e.body.lotId)}/split`, {
    buyerName: 'Cash Buyer', quantity: qty, rate, paymentMode: 'Cash', entryDate: today
  }, token), 'sale');
  return e.body.lotId;
}

console.log('\n══ Farmer accounts by party ══');

let p1, p2, lot1, lot2, patti1;
await test('New agency; the owner\'s name is saved without the firm', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Party Firm ${Date.now() % 1e6}`, proprietor: 'Harjit Singh', phone: uniquePhone('7'), pin: '4321' });
  ok(s, 'signup');
  token = s.body.token;
  assert(s.body.user.name === 'Harjit Singh', `owner name: ${s.body.user.name}`);
  ok(await api('POST', `/tenants/${s.body.tenantId}/setup`, { crops: ['banana'] }, token), 'setup');
});

await test('A stock entry keeps the produce\'s unit (banana: crate)', async () => {
  const e = await api('POST', '/trade/quick-trade', { entryDate: today, commodity: 'Banana', farmerName: 'Unit Check', truckNo: 'UP-1-U-1', lots: [{ quantity: 5 }], sellLater: true }, token);
  ok(e, 'entry');
  const lots = (await api('GET', '/trade/lots?status=live', null, token)).body;
  const lot = (Array.isArray(lots) ? lots : lots.items || []).find(l => l.id === e.body.lotId);
  assert(lot && /crate/i.test(lot.unit || ''), `unit: ${lot && lot.unit}`);
});

await test('Two farmers with the same name have separate accounts', async () => {
  const a = await api('POST', '/trade/parties', { name: 'Ramesh Kumar', type: 'Farmer', mobile: '9810000001', address: 'Sonipat' }, token);
  const b = await api('POST', '/trade/parties', { name: 'Ramesh Kumar', type: 'Farmer', mobile: '9810000002', address: 'Panipat' }, token);
  ok(a, 'party 1'); ok(b, 'party 2');
  p1 = a.body.id; p2 = b.body.id;
  lot1 = await entrySold({ farmerName: 'Ramesh Kumar', farmerPartyId: p1, qty: 10, rate: 300 });
  lot2 = await entrySold({ farmerName: 'Ramesh Kumar', farmerPartyId: p2, qty: 20, rate: 500 });
  const rows = (await farmers()).filter(f => f.farmerName === 'Ramesh Kumar');
  assert(rows.length === 2, `entries: ${rows.length}`);
  const r1 = rows.find(f => f.farmerPartyId === p1);
  const r2 = rows.find(f => f.farmerPartyId === p2);
  assert(r1 && r2, 'one entry per party');
  assert(near(r1.unsettledSaleValue, 3000) && near(r2.unsettledSaleValue, 10000), `sold: ${r1.unsettledSaleValue} / ${r2.unsettledSaleValue}`);
  assert(r1.sameName && r2.sameName && r1.place === 'Sonipat' && r2.place === 'Panipat', `told apart: ${r1.place} / ${r2.place}`);
});

await test('A patti and a payment by party go to that farmer only', async () => {
  const p = await api('POST', '/settlements', { lotId: lot1 }, token);
  ok(p, 'patti');
  patti1 = p.body.settlement;
  assert(patti1.farmer_party_id === p1, `patti party: ${patti1.farmer_party_id}`);
  ok(await api('POST', '/settlements', { lotId: lot2 }, token), 'patti 2');
  // Pay farmer 1 by party, oldest patti first
  const pay = await api('POST', '/settlements/payments', { farmerName: 'Ramesh Kumar', farmerPartyId: p1, amount: 1000, mode: 'Cash' }, token);
  ok(pay, 'payment');
  assert(pay.body.allocations.length === 1 && pay.body.allocations[0].settlementId === patti1.id, 'paid on farmer 1\'s patti');
  const rows = await farmers();
  const r1 = rows.find(f => f.farmerPartyId === p1);
  const r2 = rows.find(f => f.farmerPartyId === p2);
  assert(near(r1.paidOnPattis, 1000) && near(r2.paidOnPattis, 0), `paid: ${r1.paidOnPattis} / ${r2.paidOnPattis}`);
  const open1 = (await api('GET', `/settlements?farmer=Ramesh%20Kumar&farmerPartyId=${p1}&status=open`, null, token)).body;
  assert(Array.isArray(open1) && open1.length === 1 && open1[0].id === patti1.id, `open pattis of farmer 1: ${open1.length}`);
});

await test('An advance to one farmer is not counted for the other, and statements stay apart', async () => {
  ok(await api('POST', '/settlements/payments', { farmerName: 'Ramesh Kumar', farmerPartyId: p2, amount: 700, mode: 'Cash', asAdvance: true }, token), 'advance');
  const rows = await farmers();
  assert(near(rows.find(f => f.farmerPartyId === p2).unallocatedAdvance, 700), 'advance on farmer 2');
  assert(near(rows.find(f => f.farmerPartyId === p1).unallocatedAdvance, 0), 'no advance on farmer 1');
  const st1 = (await api('GET', `/settlements/farmers/statement?farmer=Ramesh%20Kumar&farmerPartyId=${p1}`, null, token)).body;
  const st2 = (await api('GET', `/settlements/farmers/statement?farmer=Ramesh%20Kumar&farmerPartyId=${p2}`, null, token)).body;
  assert(st1.rows.every(r => r.type !== 'advance') && st1.rows.some(r => r.type === 'payment'), 'farmer 1 statement');
  assert(st2.rows.some(r => r.type === 'advance') && st2.rows.every(r => r.type !== 'payment'), 'farmer 2 statement');
  assert(st1.party.phone === '9810000001' && st2.party.phone === '9810000002', 'statement phones');
});

await test('A farmer paid by name only (no party picked) stays one account', async () => {
  const lot = await entrySold({ farmerName: 'Gurmel Singh', qty: 10, rate: 200 });
  ok(await api('POST', '/settlements/payments', { farmerName: 'gurmel singh ', amount: 500, mode: 'Cash', asAdvance: true }, token), 'advance by name');
  ok(await api('POST', '/settlements', { lotId: lot, adjustAdvance: true }, token), 'patti with the advance adjusted');
  const rows = (await farmers()).filter(f => f.farmerName.toLowerCase() === 'gurmel singh');
  assert(rows.length === 1, `entries: ${rows.length}`);
  assert(near(rows[0].advanceAdjusted, 500) && near(rows[0].unallocatedAdvance, 0) && rows[0].pattis === 1, `advance used on the patti: ${JSON.stringify(rows[0])}`);
});

await test('Cancelling a payment brings the patti due back for that farmer', async () => {
  const pays = (await api('GET', `/settlements/payments?farmer=Ramesh%20Kumar&farmerPartyId=${p1}`, null, token)).body;
  assert(pays.length === 1, `payments of farmer 1: ${pays.length}`);
  ok(await api('POST', `/settlements/payments/${encodeURIComponent(pays[0].payment_no)}/cancel`, { reason: 'Wrong farmer' }, token), 'cancel');
  const r1 = (await farmers()).find(f => f.farmerPartyId === p1);
  assert(near(r1.paidOnPattis, 0), `paid after cancel: ${r1.paidOnPattis}`);
  const after = (await api('GET', `/settlements/payments?farmerPartyId=${p1}`, null, token)).body;
  assert(after.length === 2 && after.every(p => p.farmer_party_id === p1), 'cancel row kept with farmer 1');
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
