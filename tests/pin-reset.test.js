/**
 * PIN / password reset — "Forgot PIN" from the login screen, agency owner resetting a staff PIN,
 * super admin listing users and resetting any PIN, and "change at next login".
 *
 * Run with:  node tests/pin-reset.test.js
 * Prereq:    Server running on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD
 *            set (TEST_SUPER_EMAIL / TEST_SUPER_PASSWORD override the defaults below).
 */

const BASE = 'http://localhost:5000/api';
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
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
const login = (identifier, pinOrPassword) => api('POST', '/auth/login', { identifier, pinOrPassword });
// The super admin signs in only from the admin sign-in page, on ADMIN_HOSTS when the server sets it
const adminLogin = (identifier, pinOrPassword) => api('POST', '/auth/login', { identifier, pinOrPassword, adminLogin: true }, null,
  { 'x-forwarded-host': process.env.TEST_ADMIN_HOST || 'admin.test.local' });

const ownerPhone = `7${String(Date.now()).slice(-9)}`;
const munshiPhone = `6${String(Date.now()).slice(-9)}`;
let ownerToken, tenantId, munshiId, munshiPin = '5555', superToken;

console.log('\n══ Setup ══');
await test('Sign up an agency with a munshi; super admin can log in', async () => {
  const s = await api('POST', '/auth/signup', { firmName: 'PIN Reset Test Traders', proprietor: 'Owner', phone: ownerPhone, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status}: ${s.body.error || ''}`);
  ownerToken = s.body.token;
  tenantId = s.body.tenantId;
  const add = await api('POST', `/tenants/${tenantId}/team`, { name: 'Reset Munshi', role: 'Munshi (Data Entry)', phone: munshiPhone, pin: munshiPin }, ownerToken);
  assert(add.status === 201, `add munshi ${add.status}`);
  munshiId = add.body.member.id;
  const sup = await adminLogin(SUPER_EMAIL, SUPER_PASSWORD);
  assert(sup.status === 200 && sup.body.user.role === 'super_admin', `super login ${sup.status}: ${sup.body.error || ''}`);
  superToken = sup.body.token;
});

console.log('\n══ Forgot PIN ══');
await test('Forgot PIN answers the same for known and unknown accounts', async () => {
  const known = await api('POST', '/auth/forgot-password', { identifier: munshiPhone, note: 'lost my PIN' });
  const unknown = await api('POST', '/auth/forgot-password', { identifier: '5000000001' });
  assert(known.status === 200 && unknown.status === 200, `status ${known.status}/${unknown.status}`);
  assert(known.body.message === unknown.body.message, 'same message');
  const empty = await api('POST', '/auth/forgot-password', { identifier: '' });
  assert(empty.status === 400, `empty ${empty.status}`);
});

await test('The request shows on the owner\'s team list and to the super admin, once', async () => {
  await api('POST', '/auth/forgot-password', { identifier: `+91 ${munshiPhone}` }); // same person again
  const team = (await api('GET', `/tenants/${tenantId}/team`, null, ownerToken)).body;
  const m = team.find(x => x.id === munshiId);
  assert(m && m.pending_requests === 1, `team pending ${m && m.pending_requests}`);
  const reqs = (await api('GET', '/admin/reset-requests', null, superToken)).body;
  const mine = reqs.filter(r => r.user_id === munshiId);
  assert(mine.length === 1 && mine[0].note === 'lost my PIN', `super sees ${mine.length}`);
});

console.log('\n══ Agency owner resets a staff PIN ══');
await test('Owner gets a 6-digit temporary PIN; old PIN stops working; new one must be changed', async () => {
  const r = await api('POST', `/tenants/${tenantId}/team/${munshiId}/reset-pin`, {}, ownerToken);
  assert(r.status === 200 && /^\d{6}$/.test(r.body.pin) && r.body.generated && r.body.mustChange, `reset ${r.status} ${JSON.stringify(r.body)}`);
  const old = await login(munshiPhone, munshiPin);
  assert(old.status === 401, `old pin ${old.status}`);
  const fresh = await login(munshiPhone, r.body.pin);
  assert(fresh.status === 200 && fresh.body.user.mustChangePin === true, `temp login ${fresh.status}`);
  const me = (await api('GET', '/auth/me', null, fresh.body.token)).body;
  assert(me.user.mustChangePin === true, 'me says change');
  const team = (await api('GET', `/tenants/${tenantId}/team`, null, ownerToken)).body;
  assert(team.find(x => x.id === munshiId).pending_requests === 0, 'request closed');

  const same = await api('POST', '/auth/change-pin', { currentPin: r.body.pin, newPin: r.body.pin }, fresh.body.token);
  assert(same.status === 400 && same.body.code === 'SAME_PIN', `same ${same.status}`);
  munshiPin = '7788';
  const ch = await api('POST', '/auth/change-pin', { currentPin: r.body.pin, newPin: munshiPin }, fresh.body.token);
  assert(ch.status === 200, `change ${ch.status}`);
  const after = await login(munshiPhone, munshiPin);
  assert(after.status === 200 && after.body.user.mustChangePin === false, `after change ${after.status}`);
});

await test('Owner can set a chosen PIN; too short is refused', async () => {
  const bad = await api('POST', `/tenants/${tenantId}/team/${munshiId}/reset-pin`, { newPin: '12' }, ownerToken);
  assert(bad.status === 400 && bad.body.code === 'INVALID_PIN', `short ${bad.status}`);
  const ok = await api('POST', `/tenants/${tenantId}/team/${munshiId}/reset-pin`, { newPin: '2468', mustChange: false }, ownerToken);
  assert(ok.status === 200 && ok.body.generated === false && ok.body.mustChange === false, `chosen ${ok.status}`);
  munshiPin = '2468';
  const l = await login(munshiPhone, munshiPin);
  assert(l.status === 200 && l.body.user.mustChangePin === false, `chosen login ${l.status}`);
});

await test('Staff cannot reset PINs; owner cannot reset own PIN here or other agencies\' users', async () => {
  const munshiToken = (await login(munshiPhone, munshiPin)).body.token;
  const byMunshi = await api('POST', `/tenants/${tenantId}/team/${munshiId}/reset-pin`, {}, munshiToken);
  assert(byMunshi.status === 403, `munshi ${byMunshi.status}`);
  const ownerId = (await api('GET', '/auth/me', null, ownerToken)).body.user.id;
  const self = await api('POST', `/tenants/${tenantId}/team/${ownerId}/reset-pin`, {}, ownerToken);
  assert(self.status === 400 && self.body.code === 'OWN_ACCOUNT', `self ${self.status}`);
  const other = await api('POST', `/tenants/${tenantId}/team/usr-superadmin/reset-pin`, {}, ownerToken);
  assert(other.status === 404, `other ${other.status}`);
});

console.log('\n══ Super admin ══');
await test('Super admin lists users without any PIN or password', async () => {
  const list = await api('GET', `/admin/users?q=${ownerPhone}`, null, superToken);
  assert(list.status === 200 && list.body.length === 1 && list.body[0].firm_name === 'PIN Reset Test Traders', `list ${list.status} ${list.body.length}`);
  const raw = JSON.stringify((await api('GET', '/admin/users', null, superToken)).body);
  assert(!/"pin"|"password"|\$2[aby]\$/.test(raw), 'no secrets in the list');
  const asOwner = await api('GET', '/admin/users', null, ownerToken);
  assert(asOwner.status === 404, `owner hidden ${asOwner.status}`);
});

await test('Super admin resets an agency owner\'s PIN', async () => {
  const owner = (await api('GET', `/admin/users?q=${ownerPhone}`, null, superToken)).body[0];
  const r = await api('POST', `/admin/users/${owner.id}/reset-password`, {}, superToken);
  assert(r.status === 200 && /^\d{6}$/.test(r.body.pin), `reset ${r.status}`);
  assert((await login(ownerPhone, '4321')).status === 401, 'old owner pin refused');
  const l = await login(ownerPhone, r.body.pin);
  assert(l.status === 200 && l.body.user.mustChangePin === true, `owner temp login ${l.status}`);
  ownerToken = l.body.token;
  const listed = (await api('GET', `/admin/users?q=${ownerPhone}`, null, superToken)).body[0];
  assert(listed.must_change_pin === 1, 'flag shown to super admin');
  const missing = await api('POST', '/admin/users/no-such-user/reset-password', {}, superToken);
  assert(missing.status === 404, `missing ${missing.status}`);
});

await test('Super admin can dismiss a forgot request', async () => {
  await api('POST', '/auth/forgot-password', { identifier: munshiPhone });
  const req = (await api('GET', '/admin/reset-requests', null, superToken)).body.find(r => r.user_id === munshiId);
  assert(req, 'request listed');
  const d = await api('POST', `/admin/reset-requests/${req.id}/dismiss`, {}, superToken);
  assert(d.status === 200, `dismiss ${d.status}`);
  const again = await api('POST', `/admin/reset-requests/${req.id}/dismiss`, {}, superToken);
  assert(again.status === 404, `twice ${again.status}`);
  assert((await login(munshiPhone, munshiPin)).status === 200, 'PIN unchanged by a dismiss');
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}\n`);
process.exit(failed ? 1 : 0);
