/**
 * Short sign-up, the extras (crates, chambers, driver freight, agent) and produce.
 *
 * The sign-up form asks only for firm, owner, mobile and PIN: the agency opens straight on the
 * app (no questions), with no business category, no sample produce, no made-up shop / mandi /
 * APMC details and every extra off. Settings > My work (POST /tenants/:id/setup) switches the
 * extras; only those the plan includes (Pro, Enterprise, the Pro trial) or the super admin set
 * 'on' (PUT /admin/tenants/:id/extras) can be switched on. Produce is added the first time it is
 * typed in New Entry (POST /trade/quick-trade).
 *
 * Run with:  node tests/setup.test.js
 * Prereq:    Server on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD set
 *            (TEST_SUPER_EMAIL / TEST_SUPER_PASSWORD override the defaults below).
 */
const BASE = 'http://localhost:5000/api';
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
const EXTRAS = ['showCrates', 'showChambers', 'showDriverFreight', 'showAgent'];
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

async function api(method, path, body, token, extraHeaders = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
  return { status: r.status, body: json };
}

const uniquePhone = (prefix) => `${prefix}${String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)}`;
const config = (tenant) => (typeof tenant.workspace_config === 'string' ? JSON.parse(tenant.workspace_config) : tenant.workspace_config || {});
const commodities = async (token) => {
  const r = await api('GET', '/trade/commodities', null, token);
  assert(r.status === 200, `commodities ${r.status}`);
  return Array.isArray(r.body) ? r.body : (r.body.commodities || []);
};
const signup = async (prefix, extra = {}) => {
  const s = await api('POST', '/auth/signup', { firmName: `${prefix} ${Date.now() % 1e6}`, proprietor: 'Owner', phone: uniquePhone('7'), pin: '4321', ...extra });
  assert(s.status === 201 && s.body.token, `signup ${s.status} ${s.body.error || ''}`);
  return { token: s.body.token, tenantId: s.body.tenantId };
};
const getTenant = async (id, tok) => (await api('GET', `/tenants/${id}`, null, tok)).body;
const allowedList = (t) => EXTRAS.filter(k => t.extras_allowed?.[k]).join(',');

let token, tenantId, otherToken, staffToken, superToken;

console.log('\n══ Short sign-up, extras & produce ══');

await test('Short sign-up opens straight on the app with every extra off', async () => {
  ({ token, tenantId } = await signup('Setup Firm'));
  const t = await getTenant(tenantId, token);
  assert(Number(t.onboarding_completed) === 1, `onboarding_completed ${t.onboarding_completed} (no setup popup)`);
  assert(!t.business_type, `business_type ${t.business_type}`);
  assert(t.shop_no === '' && t.mandi_name === '' && t.apmc_license_no === '', `made-up details: ${t.shop_no} | ${t.mandi_name} | ${t.apmc_license_no}`);
  const c = config(t);
  assert(EXTRAS.every(k => c[k] === false), `config ${JSON.stringify(c)}`);
  // On the Pro trial, so every extra may be switched on
  assert(t.plan_state?.state === 'trial' && allowedList(t) === EXTRAS.join(','), `trial allows ${allowedList(t)}`);
  assert((await commodities(token)).length === 0, 'sample produce was added');
});

await test('An older client that still sends businessType gets the agency as before', async () => {
  const s = await signup('Legacy Firm', { businessType: 'banana_store' });
  otherToken = s.token;
  const t = await getTenant(s.tenantId, otherToken);
  assert(Number(t.onboarding_completed) === 1 && t.business_type === 'banana_store', `${t.onboarding_completed} ${t.business_type}`);
  assert((await commodities(otherToken)).length === 4, 'banana produce not seeded');
});

await test('Wrong answers are refused and nothing is saved', async () => {
  for (const bad of [{ showCrates: 'yes' }, { crops: ['unicorn'] }, { otherCrops: [''] }, { otherCrops: ['x'.repeat(61)] }]) {
    const r = await api('POST', `/tenants/${tenantId}/setup`, bad, token);
    assert(r.status === 400 && r.body.code === 'BAD_SETUP', `${JSON.stringify(bad).slice(0, 40)} gave ${r.status} ${r.body.code}`);
  }
  const saved = config(await getTenant(tenantId, token));
  assert(EXTRAS.every(k => saved[k] === false), 'switches changed');
});

await test('Staff and other agencies cannot change the switches', async () => {
  const phone = uniquePhone('6');
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'Munshi', role: 'Munshi (Data Entry)', phone, pin: '5678' }, token);
  assert(add.status === 201 || add.status === 200, `add staff ${add.status} ${add.body.error || ''}`);
  const login = await api('POST', '/auth/login', { identifier: phone, pinOrPassword: '5678' });
  assert(login.status === 200 && login.body.token, `staff login ${login.status}`);
  staffToken = login.body.token;
  const byStaff = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: true }, staffToken);
  assert(byStaff.status === 403, `staff got ${byStaff.status}`);
  const byOther = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: true }, otherToken);
  assert(byOther.status === 403, `other agency got ${byOther.status}`);
});

await test('On the trial the owner switches extras on; bill details and produce are kept', async () => {
  const r = await api('POST', `/tenants/${tenantId}/setup`, {
    showCrates: false, showChambers: true, showDriverFreight: false, showAgent: true,
    crops: ['banana', 'potato'], otherCrops: ['Litchi', 'BANANA'],
    mandiName: 'Jalgaon Mandi', shopNo: 'Shop 7'
  }, token);
  assert(r.status === 200, `setup ${r.status} ${r.body.error || ''}`);
  assert(r.body.added === 3, `added ${r.body.added} (BANANA should not be added twice)`);
  const t = r.body.tenant;
  const c = config(t);
  assert(c.showCrates === false && c.showChambers === true && c.showDriverFreight === false && c.showAgent === true, `config ${JSON.stringify(c)}`);
  assert(c.primaryFlow === 'quick-trade' && c.defaultUnit === 'Box (20kg)', 'other config values lost');
  assert(t.mandi_name === 'Jalgaon Mandi' && t.shop_no === 'Shop 7', `${t.mandi_name} | ${t.shop_no}`);
  const list = await commodities(token);
  assert(JSON.stringify(list.map(x => x.name_en).sort()) === JSON.stringify(['Banana', 'Litchi', 'Potato']), `produce ${list.map(x => x.name_en)}`);
  const banana = list.find(x => x.name_en === 'Banana');
  assert(banana.name_hi === 'केला' && banana.default_unit === 'Banana Crate (15kg)', `banana ${banana.name_hi} ${banana.default_unit}`);
  const staffView = await getTenant(tenantId, staffToken);
  assert(config(staffView).showChambers === true, 'staff do not see the switches');
});

await test('Super admin signs in', async () => {
  const sup = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, null,
    { 'x-forwarded-host': process.env.TEST_ADMIN_HOST || 'admin.test.local' });
  assert(sup.status === 200 && sup.body.token, `super admin login ${sup.status}: ${sup.body.error || ''}`);
  superToken = sup.body.token;
});

await test('On the Free plan the extras are locked: switching one on is refused, off is allowed', async () => {
  const p = await api('PUT', `/admin/subscriptions/${tenantId}`, { plan: 'Free' }, superToken);
  assert(p.status === 200, `set Free ${p.status} ${p.body.error || ''}`);
  const t = await getTenant(tenantId, token);
  assert(allowedList(t) === '', `Free allows ${allowedList(t)}`);
  const on = await api('POST', `/tenants/${tenantId}/setup`, { showCrates: true }, token);
  assert(on.status === 402 && on.body.code === 'PLAN_FEATURE' && on.body.locked?.join() === 'showCrates', `${on.status} ${on.body.code} ${on.body.locked}`);
  const off = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: false }, token);
  assert(off.status === 200 && config(off.body.tenant).showAgent === false, `off ${off.status}`);
  // The owner's other switch is kept for when the plan comes back
  assert(config(off.body.tenant).showChambers === true, 'saved switch lost');
});

await test('Super admin can allow one extra on any plan, block one on Pro, and go back to the plan', async () => {
  const bad = await api('PUT', `/admin/tenants/${tenantId}/extras`, { showCrates: 'yes' }, superToken);
  assert(bad.status === 400 && bad.body.code === 'BAD_EXTRAS', `bad ${bad.status}`);
  const byOwner = await api('PUT', `/admin/tenants/${tenantId}/extras`, { showCrates: 'on' }, token);
  assert(byOwner.status === 404, `owner got ${byOwner.status}`);

  const on = await api('PUT', `/admin/tenants/${tenantId}/extras`, { showCrates: 'on' }, superToken);
  assert(on.status === 200 && allowedList(on.body.tenant) === 'showCrates', `allowed ${allowedList(on.body.tenant)}`);
  const owner = await api('POST', `/tenants/${tenantId}/setup`, { showCrates: true }, token);
  assert(owner.status === 200 && config(owner.body.tenant).showCrates === true, `owner on ${owner.status}`);
  const still = await api('POST', `/tenants/${tenantId}/setup`, { showChambers: true }, token);
  assert(still.status === 402, `chambers on Free ${still.status}`);

  const pro = await api('PUT', `/admin/subscriptions/${tenantId}`, { plan: 'Pro' }, superToken);
  assert(pro.status === 200, `set Pro ${pro.status}`);
  const off = await api('PUT', `/admin/tenants/${tenantId}/extras`, { showAgent: 'off' }, superToken);
  assert(off.status === 200 && allowedList(off.body.tenant) === 'showCrates,showChambers,showDriverFreight', `Pro with agent off allows ${allowedList(off.body.tenant)}`);
  const agent = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: true }, token);
  assert(agent.status === 402, `agent blocked on Pro ${agent.status}`);

  const back = await api('PUT', `/admin/tenants/${tenantId}/extras`, { showCrates: 'plan', showAgent: null }, superToken);
  assert(back.status === 200 && allowedList(back.body.tenant) === EXTRAS.join(','), `back to plan ${allowedList(back.body.tenant)}`);
  assert(JSON.parse(back.body.tenant.feature_overrides || '{}') && Object.keys(JSON.parse(back.body.tenant.feature_overrides)).length === 0, 'overrides left');
});

await test('Produce typed in New Entry is added once (Hindi name of a known crop works)', async () => {
  const s = await signup('Produce Firm');
  const entry = (commodity, n) => api('POST', '/trade/quick-trade', {
    truckNo: `MH19A${1000 + n}`, farmerName: `Produce Kisan ${n}`, commodity, sellLater: true, lots: [{ id: 'LOT-1', qty: 10 }]
  }, s.token);
  const a = await entry('केला', 1);
  assert(a.status === 200 || a.status === 201, `entry ${a.status} ${a.body.error || ''}`);
  let list = await commodities(s.token);
  assert(list.length === 1 && list[0].name_en === 'Banana' && list[0].name_hi === 'केला' && list[0].default_unit === 'Banana Crate (15kg)',
    `after केला: ${JSON.stringify(list.map(x => [x.name_en, x.name_hi, x.default_unit]))}`);
  const lot = (await api('GET', `/trade/lots`, null, s.token)).body;
  const lots = Array.isArray(lot) ? lot : (lot.lots || lot.items || []);
  assert(lots.some(l => l.commodity_name === 'Banana' && l.unit === 'Banana Crate (15kg)'), `lot ${JSON.stringify(lots.map(l => [l.commodity_name, l.unit]))}`);

  assert([200, 201].includes((await entry('Litchi', 2)).status), 'Litchi entry');
  assert([200, 201].includes((await entry('litchi', 3)).status), 'litchi entry');
  assert([200, 201].includes((await entry('Banana', 4)).status), 'Banana entry');
  list = await commodities(s.token);
  assert(JSON.stringify(list.map(x => x.name_en).sort()) === JSON.stringify(['Banana', 'Litchi']), `produce ${list.map(x => x.name_en)}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
