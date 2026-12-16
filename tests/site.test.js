/**
 * Super admin console: website settings (text, contact details, sections, SEO, plan prices).
 *  - GET /api/site is public and returns the saved settings plus the prices in use.
 *  - Only the super admin can change them; bad values are refused.
 *  - Changed prices are what the server uses (payments config, admin plan change), and
 *    "reset" goes back to the built-in defaults.
 *
 * Run with:  node tests/site.test.js
 * Prereq:    Server on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD and
 *            ADMIN_HOSTS=admin.test.local. Leaves every website setting at its default when done.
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

let adminToken, ownerToken, tenantId;
const put = (key, value) => api('PUT', `/admin/site/${key}`, { value }, { token: adminToken });
const site = async () => (await api('GET', '/site')).body;

console.log('\n══ Setup ══');
await test('Super admin and an agency owner sign in; settings start from the defaults', async () => {
  const r = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, { host: ADMIN_HOST });
  assert(r.status === 200 && r.body.token, `admin sign-in ${r.status}`);
  adminToken = r.body.token;
  const s = await api('POST', '/auth/signup', { firmName: 'Site Test Traders', proprietor: 'Owner', phone: `6${String(Date.now()).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status}`);
  ownerToken = s.body.token;
  tenantId = s.body.tenantId;
  for (const key of ['content', 'contact', 'sections', 'seo', 'pricing']) {
    const d = await api('DELETE', `/admin/site/${key}`, null, { token: adminToken });
    assert(d.status === 200, `reset ${key} ${d.status}`);
  }
});

console.log('\n══ Public settings ══');
await test('GET /site works without signing in and has the default prices', async () => {
  const r = await api('GET', '/site');
  assert(r.status === 200, `status ${r.status}`);
  assert(r.body.pricing?.Pro?.monthly === 2499 && r.body.pricing?.Starter?.annual === 9999, `pricing ${JSON.stringify(r.body.pricing)}`);
  assert(r.body.contact === null && r.body.sections === null && r.body.seo === null, 'nothing saved yet');
  assert(r.body.content && typeof r.body.content.en === 'object', 'content shape');
});

await test('Agency users and visitors cannot read or change the admin settings (404)', async () => {
  for (const [m, p, token] of [['GET', '/admin/site', ownerToken], ['PUT', '/admin/site/seo', ownerToken], ['DELETE', '/admin/site/seo', ownerToken], ['PUT', '/admin/site/seo', null]]) {
    const r = await api(m, p, m === 'PUT' ? { value: {} } : null, { token });
    assert(r.status === 404 || r.status === 401, `${m} ${p} gave ${r.status}`);
  }
});

console.log('\n══ Text ══');
await test('Only website text (landing.*) can be changed', async () => {
  const bad = await put('content', { en: { 'common.save': 'Hacked' } });
  assert(bad.status === 400, `non-website key ${bad.status}`);
  const badShape = await put('content', { en: 'text' });
  assert(badShape.status === 400, `bad shape ${badShape.status}`);
  const unknown = await put('nonsense', {});
  assert(unknown.status === 400, `unknown setting ${unknown.status}`);
});

await test('Changed text is saved and public; empty boxes are dropped', async () => {
  const r = await put('content', { en: { 'landing.tagline': 'Fresh tagline', 'landing.pricing': '  ' }, hi: { 'landing.tagline': 'नई टैगलाइन' } });
  assert(r.status === 200, `save ${r.status}: ${r.body.error || ''}`);
  const s = await site();
  assert(s.content.en['landing.tagline'] === 'Fresh tagline' && s.content.hi['landing.tagline'] === 'नई टैगलाइन', 'saved text');
  assert(!('landing.pricing' in s.content.en), 'empty text dropped');
});

console.log('\n══ Contact, sections, SEO ══');
await test('Contact details are checked and saved', async () => {
  const bad = await put('contact', { whatsapp: '12345' });
  assert(bad.status === 400, `short whatsapp ${bad.status}`);
  const badEmail = await put('contact', { email: 'nope' });
  assert(badEmail.status === 400, `bad email ${badEmail.status}`);
  const ok = await put('contact', { phone: '+91 98765 43210', whatsapp: '+91 98765-43210', email: 'Help@Example.com', address: 'Shop 4, Azadpur Mandi' });
  assert(ok.status === 200, `save ${ok.status}: ${ok.body.error || ''}`);
  const s = await site();
  assert(s.contact.whatsapp === '919876543210' && s.contact.email === 'help@example.com' && s.contact.phone === '+91 98765 43210', `contact ${JSON.stringify(s.contact)}`);
});

await test('Sections can be hidden; unknown ones are ignored', async () => {
  const r = await put('sections', { pricing: false, whatsappButton: false, bogus: false });
  assert(r.status === 200, `save ${r.status}`);
  const s = await site();
  assert(s.sections.pricing === false && s.sections.whatsappButton === false && s.sections.hero === true && !('bogus' in s.sections), `sections ${JSON.stringify(s.sections)}`);
});

await test('SEO title and description are saved', async () => {
  const r = await put('seo', { title_en: 'ArhatPro | Mandi software', description_en: 'Mandi ERP for commission agents' });
  assert(r.status === 200, `save ${r.status}`);
  const s = await site();
  assert(s.seo.title_en === 'ArhatPro | Mandi software' && s.seo.title_hi === '', `seo ${JSON.stringify(s.seo)}`);
});

console.log('\n══ Prices ══');
await test('Bad prices are refused', async () => {
  const zero = await put('pricing', { Starter: { monthly: 0, annual: 9999 }, Pro: { monthly: 2499, annual: 24999 }, Enterprise: { monthly: 4999, annual: 49999 } });
  assert(zero.status === 400, `zero price ${zero.status}`);
  const missing = await put('pricing', { Starter: { monthly: 1000, annual: 10000 } });
  assert(missing.status === 400, `missing plans ${missing.status}`);
  const fraction = await put('pricing', { Starter: { monthly: 99.5, annual: 9999 }, Pro: { monthly: 2499, annual: 24999 }, Enterprise: { monthly: 4999, annual: 49999 } });
  assert(fraction.status === 400, `fraction ${fraction.status}`);
});

await test('New prices are used by the website, the payments page and plan changes', async () => {
  const r = await put('pricing', { Starter: { monthly: 1234, annual: 12340 }, Pro: { monthly: 2999, annual: 29990 }, Enterprise: { monthly: 5999, annual: 59990 } });
  assert(r.status === 200, `save ${r.status}: ${r.body.error || ''}`);
  const s = await site();
  assert(s.pricing.Starter.monthly === 1234 && s.pricing.Pro.annual === 29990, `public ${JSON.stringify(s.pricing)}`);
  const cfg = await api('GET', '/payments/config', null, { token: ownerToken });
  assert(cfg.status === 200 && cfg.body.prices.Starter.monthly === 1234, `payments config ${JSON.stringify(cfg.body.prices)}`);
  const change = await api('PUT', `/admin/subscriptions/${tenantId}`, { plan: 'Starter', billingCycle: 'monthly' }, { token: adminToken });
  assert(change.status === 200 && change.body.message.includes('1,234'), `plan change ${change.status}: ${change.body.message}`);
  const sub = await api('GET', `/tenants/${tenantId}`, null, { token: ownerToken });
  assert(sub.status === 200, `tenant ${sub.status}`);
});

console.log('\n══ Reset ══');
await test('Reset brings back the defaults everywhere', async () => {
  for (const key of ['content', 'contact', 'sections', 'seo', 'pricing']) {
    const d = await api('DELETE', `/admin/site/${key}`, null, { token: adminToken });
    assert(d.status === 200, `reset ${key} ${d.status}`);
  }
  const s = await site();
  assert(s.pricing.Starter.monthly === 999 && s.contact === null && s.sections === null && s.seo === null, `after reset ${JSON.stringify(s).slice(0, 200)}`);
  assert(Object.keys(s.content.en).length === 0, 'text reset');
  const cfg = await api('GET', '/payments/config', null, { token: ownerToken });
  assert(cfg.body.prices.Starter.monthly === 999, 'payments back to default');
  const admin = await api('GET', '/admin/site', null, { token: adminToken });
  assert(admin.status === 200 && admin.body.defaults.pricing.Pro.monthly === 2499 && Object.keys(admin.body.updated).length === 0, 'admin view after reset');
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
