/**
 * Agency logo: an uploaded picture (a data:image URL, longer than the usual 4000-character text
 * limit) is saved whole, "Remove logo" really removes it, and unsafe values are refused.
 *
 * Run with:  node tests/logo.test.js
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

let token, tenantId;
const logo = (r) => r.body.logo_url ?? r.body.tenant?.logo_url;

console.log('\n══ Agency logo ══');
await test('Set up: an agency owner signs up', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Logo Firm ${Date.now() % 1e6}`, proprietor: 'Owner', phone: `7${String(Date.now()).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201 && s.body.token, `signup ${s.status}`);
  token = s.body.token;
  tenantId = s.body.tenantId;
});

const bigLogo = `data:image/webp;base64,${'QUJD'.repeat(15000)}`; // 60,023 characters

await test('An uploaded logo longer than 4000 characters is saved whole', async () => {
  const r = await api('PUT', `/tenants/${tenantId}`, { logo_url: bigLogo }, token);
  assert(r.status === 200, `save ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  const t = await api('GET', `/tenants/${tenantId}`, null, token);
  assert(logo(t) === bigLogo, `logo saved with ${String(logo(t) || '').length} of ${bigLogo.length} characters`);
});

await test('Saving other details keeps the logo', async () => {
  const r = await api('PUT', `/tenants/${tenantId}`, { shop_no: 'Shop-9' }, token);
  assert(r.status === 200, `save ${r.status}`);
  const t = await api('GET', `/tenants/${tenantId}`, null, token);
  assert(logo(t) === bigLogo, 'logo lost');
});

await test('Unsafe logo values are refused and the saved logo stays', async () => {
  for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'not a link']) {
    const r = await api('PUT', `/tenants/${tenantId}`, { logo_url: bad }, token);
    assert(r.status === 400 && r.body.code === 'BAD_LOGO', `${bad} gave ${r.status} ${r.body.code}`);
  }
  const t = await api('GET', `/tenants/${tenantId}`, null, token);
  assert(logo(t) === bigLogo, 'logo changed');
});

await test('A https link works, and "Remove logo" (empty) removes it', async () => {
  const link = 'https://example.com/logo.png';
  assert((await api('PUT', `/tenants/${tenantId}`, { logo_url: link }, token)).status === 200, 'link save');
  assert(logo(await api('GET', `/tenants/${tenantId}`, null, token)) === link, 'link not saved');
  assert((await api('PUT', `/tenants/${tenantId}`, { logo_url: '' }, token)).status === 200, 'remove');
  const t = await api('GET', `/tenants/${tenantId}`, null, token);
  assert(!logo(t), `logo still there: ${logo(t)}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
