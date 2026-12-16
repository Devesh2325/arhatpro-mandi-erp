/**
 * Short sign-up and first-time setup.
 *
 * The sign-up form asks only for firm, owner, mobile and PIN: the agency starts with no
 * business category, no sample produce, no made-up shop / mandi / APMC details, and
 * onboarding_completed = 0. Its owner then answers POST /tenants/:id/setup once (which
 * produce comes in + four yes/no questions); Settings > My work uses the same call.
 *
 * Run with:  node tests/setup.test.js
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
const config = (tenant) => (typeof tenant.workspace_config === 'string' ? JSON.parse(tenant.workspace_config) : tenant.workspace_config || {});
const commodities = async (token) => {
  const r = await api('GET', '/trade/commodities', null, token);
  assert(r.status === 200, `commodities ${r.status}`);
  return Array.isArray(r.body) ? r.body : (r.body.commodities || []);
};

let token, tenantId, otherToken, staffToken;

console.log('\n══ Short sign-up & first-time setup ══');

await test('Short sign-up (no business type) makes an agency waiting for setup', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Setup Firm ${Date.now() % 1e6}`, proprietor: 'Owner', phone: uniquePhone('7'), pin: '4321' });
  assert(s.status === 201 && s.body.token, `signup ${s.status} ${s.body.error || ''}`);
  token = s.body.token;
  tenantId = s.body.tenantId;
  const t = (await api('GET', `/tenants/${tenantId}`, null, token)).body;
  assert(Number(t.onboarding_completed) === 0, `onboarding_completed ${t.onboarding_completed}`);
  assert(!t.business_type, `business_type ${t.business_type}`);
  assert(t.shop_no === '' && t.mandi_name === '' && t.apmc_license_no === '', `made-up details: ${t.shop_no} | ${t.mandi_name} | ${t.apmc_license_no}`);
  const c = config(t);
  assert(c.showCrates === true && c.showChambers === false && c.showDriverFreight === true && c.showAgent === true, `config ${JSON.stringify(c)}`);
  assert((await commodities(token)).length === 0, 'sample produce was added');
});

await test('An older client that still sends businessType gets the agency as before', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Legacy Firm ${Date.now() % 1e6}`, proprietor: 'Owner', phone: uniquePhone('8'), pin: '4321', businessType: 'banana_store' });
  assert(s.status === 201, `signup ${s.status}`);
  otherToken = s.body.token;
  const t = (await api('GET', `/tenants/${s.body.tenantId}`, null, otherToken)).body;
  assert(Number(t.onboarding_completed) === 1 && t.business_type === 'banana_store', `${t.onboarding_completed} ${t.business_type}`);
  assert((await commodities(otherToken)).length === 4, 'banana produce not seeded');
});

await test('Wrong answers are refused and nothing is saved', async () => {
  for (const bad of [{ showCrates: 'yes' }, { crops: ['unicorn'] }, { otherCrops: [''] }, { otherCrops: ['x'.repeat(61)] }]) {
    const r = await api('POST', `/tenants/${tenantId}/setup`, bad, token);
    assert(r.status === 400 && r.body.code === 'BAD_SETUP', `${JSON.stringify(bad).slice(0, 40)} gave ${r.status} ${r.body.code}`);
  }
  const t = (await api('GET', `/tenants/${tenantId}`, null, token)).body;
  assert(Number(t.onboarding_completed) === 0, 'setup marked done');
});

await test('Staff and other agencies cannot change the setup', async () => {
  const phone = uniquePhone('6');
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'Munshi', role: 'Munshi (Data Entry)', phone, pin: '5678' }, token);
  assert(add.status === 201 || add.status === 200, `add staff ${add.status} ${add.body.error || ''}`);
  const login = await api('POST', '/auth/login', { identifier: phone, pinOrPassword: '5678' });
  assert(login.status === 200 && login.body.token, `staff login ${login.status}`);
  staffToken = login.body.token;
  const byStaff = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: false }, staffToken);
  assert(byStaff.status === 403, `staff got ${byStaff.status}`);
  const byOther = await api('POST', `/tenants/${tenantId}/setup`, { showAgent: false }, otherToken);
  assert(byOther.status === 403, `other agency got ${byOther.status}`);
});

await test('Setup saves the answers, bill details and picked produce (with Hindi names)', async () => {
  const r = await api('POST', `/tenants/${tenantId}/setup`, {
    showCrates: false, showChambers: true, showDriverFreight: false, showAgent: false,
    crops: ['banana', 'potato'], otherCrops: ['Litchi', 'BANANA'],
    mandiName: 'Jalgaon Mandi', shopNo: 'Shop 7'
  }, token);
  assert(r.status === 200, `setup ${r.status} ${r.body.error || ''}`);
  assert(r.body.added === 3, `added ${r.body.added} (BANANA should not be added twice)`);
  const t = r.body.tenant;
  assert(Number(t.onboarding_completed) === 1, 'not marked done');
  const c = config(t);
  assert(c.showCrates === false && c.showChambers === true && c.showDriverFreight === false && c.showAgent === false, `config ${JSON.stringify(c)}`);
  assert(c.primaryFlow === 'quick-trade' && c.defaultUnit === 'Box (20kg)', 'other config values lost');
  assert(t.mandi_name === 'Jalgaon Mandi' && t.shop_no === 'Shop 7', `${t.mandi_name} | ${t.shop_no}`);
  const list = await commodities(token);
  const names = list.map(x => x.name_en).sort();
  assert(JSON.stringify(names) === JSON.stringify(['Banana', 'Litchi', 'Potato']), `produce ${names}`);
  const banana = list.find(x => x.name_en === 'Banana');
  assert(banana.name_hi === 'केला' && banana.default_unit === 'Banana Crate (15kg)', `banana ${banana.name_hi} ${banana.default_unit}`);
});

await test('Changing answers later (Settings > My work) keeps produce and bill details', async () => {
  const r = await api('POST', `/tenants/${tenantId}/setup`, { showCrates: true, crops: ['banana'] }, token);
  assert(r.status === 200 && r.body.added === 0, `${r.status} added ${r.body.added}`);
  const c = config(r.body.tenant);
  assert(c.showCrates === true && c.showChambers === true && c.showAgent === false, `config ${JSON.stringify(c)}`);
  assert(r.body.tenant.mandi_name === 'Jalgaon Mandi' && r.body.tenant.shop_no === 'Shop 7', 'bill details changed');
  assert((await commodities(token)).length === 3, 'produce count changed');
});

await test('Staff of a set-up agency see its answers', async () => {
  const r = await api('GET', `/tenants/${tenantId}`, null, staffToken);
  assert(r.status === 200 && config(r.body).showChambers === true, `${r.status}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
