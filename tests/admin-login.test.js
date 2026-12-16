/**
 * Separate, hidden super admin sign-in.
 *  - The super admin signs in only from the admin sign-in page (adminLogin: true) and, when the
 *    server sets ADMIN_HOSTS, only on those domains.
 *  - Agency users cannot sign in on the admin page.
 *  - Every refusal looks exactly like a wrong password, and "Forgot PIN" says nothing about the
 *    super admin either, so neither page reveals that the account exists.
 *
 * Run with:  node tests/admin-login.test.js
 * Prereq:    Server on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD and
 *            ADMIN_HOSTS=admin.test.local (TEST_ADMIN_HOST / TEST_SUPER_EMAIL / TEST_SUPER_PASSWORD
 *            override the defaults below).
 */
const BASE = 'http://localhost:5000/api';
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
const ADMIN_HOST = process.env.TEST_ADMIN_HOST || 'admin.test.local';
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

async function api(method, path, body, { token, host } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(host ? { 'x-forwarded-host': host } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
  return { status: r.status, body: json };
}
const login = (identifier, pinOrPassword, extra = {}, host) =>
  api('POST', '/auth/login', { identifier, pinOrPassword, ...extra }, { host });

const phone = `5${String(Date.now()).slice(-9)}`;
let ownerToken, wrongPasswordReply;

console.log('\n══ Setup ══');
await test('Sign up an agency; note the reply to a wrong password', async () => {
  const s = await api('POST', '/auth/signup', { firmName: 'Admin Login Test Traders', proprietor: 'Owner', phone, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status}: ${s.body.error || ''}`);
  ownerToken = s.body.token;
  const wrong = await login(phone, 'not-the-pin');
  assert(wrong.status === 401, `wrong pin ${wrong.status}`);
  wrongPasswordReply = wrong.body.error;
});

console.log('\n══ Super admin sign-in ══');
await test('Right password on the normal sign-in is refused like a wrong password', async () => {
  const r = await login(SUPER_EMAIL, SUPER_PASSWORD);
  assert(r.status === 401 && !r.body.token, `normal sign-in ${r.status}`);
  assert(r.body.error === wrongPasswordReply, `reply differs: "${r.body.error}"`);
});

await test('Admin sign-in on a domain outside ADMIN_HOSTS is refused the same way', async () => {
  const r = await login(SUPER_EMAIL, SUPER_PASSWORD, { adminLogin: true }, 'www.example.com');
  assert(r.status === 401 && r.body.error === wrongPasswordReply, `other domain ${r.status}: ${r.body.error}`);
  const noHost = await login(SUPER_EMAIL, SUPER_PASSWORD, { adminLogin: true });
  assert(noHost.status === 401, `no admin domain ${noHost.status}`);
});

await test('Admin sign-in on the admin domain works', async () => {
  const r = await login(SUPER_EMAIL, SUPER_PASSWORD, { adminLogin: true }, ADMIN_HOST);
  assert(r.status === 200 && r.body.token && r.body.user?.role === 'super_admin', `admin sign-in ${r.status}: ${r.body.error || ''}`);
  const metrics = await api('GET', '/admin/metrics', null, { token: r.body.token });
  assert(metrics.status === 200, `admin api ${metrics.status}`);
});

await test('A wrong password on the admin page gets the same reply', async () => {
  const r = await login(SUPER_EMAIL, 'wrong-password', { adminLogin: true }, ADMIN_HOST);
  assert(r.status === 401 && r.body.error === wrongPasswordReply, `wrong admin password ${r.status}`);
});

console.log('\n══ Agency users ══');
await test('An agency owner cannot sign in on the admin page', async () => {
  const r = await login(phone, '4321', { adminLogin: true }, ADMIN_HOST);
  assert(r.status === 401 && r.body.error === wrongPasswordReply, `owner on admin page ${r.status}`);
});

await test('The agency owner still signs in normally, and admin APIs stay hidden (404)', async () => {
  const r = await login(phone, '4321');
  assert(r.status === 200 && r.body.user?.role === 'shop_admin', `owner sign-in ${r.status}`);
  const hidden = await api('GET', '/admin/metrics', null, { token: ownerToken });
  assert(hidden.status === 404, `admin api for owner ${hidden.status}`);
});

console.log('\n══ Forgot PIN ══');
await test('Forgot PIN for the super admin email answers like an unknown account and files nothing', async () => {
  const unknown = await api('POST', '/auth/forgot-password', { identifier: 'nobody-here@example.com' });
  const sup = await api('POST', '/auth/forgot-password', { identifier: SUPER_EMAIL, note: 'probe' });
  assert(sup.status === 200 && sup.body.message === unknown.body.message, `forgot reply differs: ${sup.status}`);
  const adminToken = (await login(SUPER_EMAIL, SUPER_PASSWORD, { adminLogin: true }, ADMIN_HOST)).body.token;
  const requests = (await api('GET', '/admin/reset-requests', null, { token: adminToken })).body;
  assert(Array.isArray(requests) && !requests.some(r => r.role === 'super_admin'), 'a request was filed for the super admin');
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
