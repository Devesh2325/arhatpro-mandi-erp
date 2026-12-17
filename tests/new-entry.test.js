/**
 * Nayi Entry: one form for every gaadi / maal that comes in.
 *
 * POST /trade/quick-trade with sellLater: true keeps the whole consignment in stock as a
 * live lot (no buyers, no sale), to be sold later from Sales / Stock. Without sellLater the
 * route works as before: at least one buyer is needed.
 *
 * Run with:  node tests/new-entry.test.js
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

const uniquePhone = (prefix) => `${prefix}${String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)}`;
const today = new Date().toISOString().split('T')[0];
const lots = async () => {
  const r = await api('GET', '/trade/lots', null, token);
  assert(r.status === 200, `lots ${r.status}`);
  return Array.isArray(r.body) ? r.body : (r.body.items || r.body.lots || r.body.data || []);
};
const entry = (extra = {}) => ({
  entryDate: today,
  commodity: 'Banana',
  farmerName: 'Ramesh Kisan',
  farmerPhone: '9876500001',
  truckNo: 'MH-19-NE-' + String(Date.now()).slice(-4),
  arrivalRate: 0,
  lots: [{ quantity: 40 }],
  ...extra
});

let token, stockLotId;

console.log('\n══ Nayi Entry (sell now / keep in stock) ══');

await test('A new agency is ready for entries', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Entry Firm ${Date.now() % 1e6}`, proprietor: 'Owner', phone: uniquePhone('7'), pin: '4321' });
  assert(s.status === 201 && s.body.token, `signup ${s.status} ${s.body.error || ''}`);
  token = s.body.token;
  const r = await api('POST', `/tenants/${s.body.tenantId}/setup`, { crops: ['banana'] }, token);
  assert(r.status === 200, `setup ${r.status} ${r.body.error || ''}`);
});

await test('Keep in stock: the whole quantity becomes a live lot with no sale', async () => {
  const r = await api('POST', '/trade/quick-trade', entry({ sellLater: true, driverCratesIn: 38 }), token);
  assert(r.status === 201, `${r.status} ${r.body.error || ''}`);
  assert(r.body.sellLater === true && r.body.lotId, `body ${JSON.stringify(r.body).slice(0, 160)}`);
  assert(r.body.message === `Entry saved. Lot ${r.body.lotId} is in stock for sale.`, `message ${r.body.message}`);
  stockLotId = r.body.lotId;
  const lot = (await lots()).find(l => l.id === stockLotId);
  assert(lot, 'lot not listed');
  assert(Number(lot.total_quantity) === 40 && Number(lot.remaining_quantity) === 40, `qty ${lot.total_quantity}/${lot.remaining_quantity}`);
  assert(lot.status === 'live', `status ${lot.status}`);
  assert(Number(lot.crates_balance) === 38, `crates ${lot.crates_balance}`);
  assert(lot.splitSales.length === 0, `${lot.splitSales.length} sales`);
});

await test('Keep in stock with buyers is refused and saves nothing', async () => {
  const before = (await lots()).length;
  const r = await api('POST', '/trade/quick-trade', entry({ sellLater: true, splitSales: [{ buyerName: 'Gupta Traders', quantity: 10, rate: 300 }] }), token);
  assert(r.status === 400 && r.body.code === 'SELL_LATER_WITH_BUYERS', `${r.status} ${r.body.code}`);
  assert((await lots()).length === before, 'a lot was made');
});

await test('Without sellLater a buyer is still needed (and "true" as text is not sellLater)', async () => {
  const before = (await lots()).length;
  for (const extra of [{}, { sellLater: 'true' }]) {
    const r = await api('POST', '/trade/quick-trade', entry(extra), token);
    assert(r.status === 400, `${JSON.stringify(extra)} gave ${r.status}`);
  }
  assert((await lots()).length === before, 'a lot was made');
});

await test('The stocked lot can be sold later from Sales / Stock', async () => {
  const r = await api('POST', `/trade/lots/${encodeURIComponent(stockLotId)}/split`, { buyerName: 'Gupta Traders', quantity: 15, rate: 320, paymentMode: 'Credit' }, token);
  assert(r.status === 200 || r.status === 201, `${r.status} ${r.body.error || ''}`);
  const lot = (await lots()).find(l => l.id === stockLotId);
  assert(Number(lot.remaining_quantity) === 25 && lot.splitSales.length === 1, `left ${lot.remaining_quantity}, ${lot.splitSales.length} sales`);
});

await test('Sold now works as before: buyers saved, lot sold out', async () => {
  const r = await api('POST', '/trade/quick-trade', entry({ splitSales: [{ buyerName: 'Sharma Fruits', quantity: 40, rate: 310 }] }), token);
  assert(r.status === 201 && !r.body.sellLater, `${r.status} ${r.body.error || ''}`);
  const lot = (await lots()).find(l => l.id === r.body.lotId);
  assert(lot && Number(lot.remaining_quantity) === 0 && lot.splitSales.length === 1, `lot ${lot && lot.remaining_quantity}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
