/**
 * Super admin "Business & payments": business / GST details, plan limits and trial, keys saved in the
 * app (Razorpay, email), plan payments with GST invoices, legal pages, robots.txt / sitemap.xml,
 * error log, backup and the daily job.
 *
 * Razorpay is replaced by a small fake server on FAKE_RZP_PORT: the API server must run with
 * RAZORPAY_API_BASE=http://127.0.0.1:<that port> (run-tests.ps1 sets it).
 *
 * Run with:  node tests/business.test.js
 * Prereq:    Server on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD,
 *            ADMIN_HOSTS=admin.test.local, EMAIL_PROVIDER=log and RAZORPAY_API_BASE as above.
 *            Puts every setting and key it changes back to the default when done.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildInvoice, rupeesInWords, financialYear } = require('../server/utils/invoice.js');

const ORIGIN = 'http://localhost:5000';
const BASE = `${ORIGIN}/api`;
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
const ADMIN_HOST = process.env.TEST_ADMIN_HOST || 'admin.test.local';
const FAKE_RZP_PORT = Number(process.env.FAKE_RZP_PORT || 5099);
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

async function api(method, path, body, { token, host, raw } = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(host ? { 'x-forwarded-host': host } : {})
    },
    ...(body ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  });
  if (raw) return r;
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 300) }; }
  return { status: r.status, body: json, text };
}

// ---------- fake Razorpay ----------
const RZP_KEY_ID = 'rzp_test_FakeKey123';
const RZP_SECRET = 'fakeSecretValue9876543210';
const WEBHOOK_SECRET = 'whsecFake12345';
const orders = new Map();
let orderSeq = 0;
const fake = http.createServer((req, res) => {
  let data = '';
  req.on('data', (c) => { data += c; });
  req.on('end', () => {
    const expected = 'Basic ' + Buffer.from(`${RZP_KEY_ID}:${RZP_SECRET}`).toString('base64');
    const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== expected) return send(401, { error: { description: 'Authentication failed' } });
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/orders') {
      const body = JSON.parse(data || '{}');
      const id = `order_FAKE${++orderSeq}`;
      orders.set(id, { id, amount: body.amount, currency: body.currency || 'INR' });
      return send(200, { id, amount: body.amount, currency: body.currency || 'INR', status: 'created' });
    }
    if (req.method === 'GET' && url.pathname === '/orders') return send(200, { count: 0, items: [] });
    const m = /^\/payments\/(pay_[A-Za-z0-9]+)$/.exec(url.pathname);
    if (req.method === 'GET' && m) {
      const orderId = m[1].replace('pay_', 'order_');
      const o = orders.get(orderId);
      if (!o) return send(404, { error: { description: 'not found' } });
      return send(200, { id: m[1], order_id: o.id, amount: o.amount, currency: 'INR', status: 'captured', method: 'upi' });
    }
    return send(404, { error: { description: 'unknown' } });
  });
});
await new Promise((resolve) => fake.listen(FAKE_RZP_PORT, '127.0.0.1', resolve));

let adminToken, ownerToken, tenantId, otherToken;
const put = (key, value) => api('PUT', `/admin/site/${key}`, { value }, { token: adminToken });
const site = async () => (await api('GET', '/site')).body;
const signup = async (name) => {
  const s = await api('POST', '/auth/signup', { firmName: name, proprietor: 'Owner', phone: `7${String(Date.now()).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status} ${s.text}`);
  return s.body;
};
const fy = financialYear(new Date());

async function resetAll() {
  for (const key of ['business', 'plans', 'legal']) {
    const d = await api('DELETE', `/admin/site/${key}`, null, { token: adminToken });
    assert(d.status === 200, `reset ${key} ${d.status}`);
  }
  const names = ['razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret', 'resend_api_key', 'email_from', 'email_reply_to', 'alert_email'];
  const r = await api('PUT', '/admin/secrets', { values: Object.fromEntries(names.map((n) => [n, ''])) }, { token: adminToken });
  assert(r.status === 200, `clear keys ${r.status} ${r.text}`);
}

// Pays for a plan through the fake Razorpay, as the browser would
async function buyPlan(plan) {
  const o = await api('POST', '/payments/order', { tenantId, plan, billingCycle: 'monthly' }, { token: ownerToken });
  assert(o.status === 200, `order ${o.status} ${o.text}`);
  const payId = o.body.orderId.replace('order_', 'pay_');
  const signature = crypto.createHmac('sha256', RZP_SECRET).update(`${o.body.orderId}|${payId}`).digest('hex');
  const v = await api('POST', '/payments/verify', { razorpay_order_id: o.body.orderId, razorpay_payment_id: payId, razorpay_signature: signature }, { token: ownerToken });
  assert(v.status === 200, `verify ${v.status} ${v.text}`);
  return { order: o.body, payment: v.body.payment };
}

try {
  console.log('\n══ Setup ══');
  await test('Super admin and two agencies sign in; settings and keys start from the defaults', async () => {
    const r = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, { host: ADMIN_HOST });
    assert(r.status === 200 && r.body.token, `admin sign-in ${r.status}`);
    adminToken = r.body.token;
    await resetAll();
    const a = await signup('Biz Test Traders');
    ownerToken = a.token; tenantId = a.tenantId;
    otherToken = (await signup('Other Biz Traders')).token;
  });

  console.log('\n══ Plans, GST and trial from settings ══');
  await test('Defaults: 18% GST, 14-day trial, built-in limits on /site', async () => {
    const s = await site();
    assert(s.gstPct === 18 && s.trialDays === 14, `gst ${s.gstPct} trial ${s.trialDays}`);
    assert(s.limits?.Free?.users === 1 && s.limits?.Free?.consignmentsPerMonth === 50 && s.limits?.Pro?.consignmentsPerMonth === null, JSON.stringify(s.limits));
  });

  await test('Bad business / plans values are refused (400)', async () => {
    for (const [key, value, why] of [
      ['business', { gstRegistered: true, gstin: '' }, 'registered without GSTIN'],
      ['business', { gstRegistered: true, gstin: '09ABC' }, 'bad GSTIN'],
      ['business', { gstRegistered: false, pan: 'XX' }, 'bad PAN'],
      ['business', { gstRegistered: false, invoicePrefix: 'A/B' }, 'bad prefix'],
      ['business', { gstRegistered: true, gstin: '09ABCDE1234F1Z5', gstPct: 40 }, 'GST over 28'],
      ['plans', { trialDays: 0, limits: {} }, 'trial 0'],
      ['plans', { trialDays: 14 }, 'no limits'],
      ['plans', { trialDays: 14, limits: { Free: { users: 0 }, Starter: { users: 2 }, Pro: { users: 5 }, Enterprise: { users: 15 } } }, 'users 0']
    ]) {
      const r = await put(key, value);
      assert(r.status === 400, `${why}: ${r.status}`);
    }
  });

  await test('Agency users and visitors cannot reach the business admin (404/401)', async () => {
    for (const [m, p, token] of [['GET', '/admin/business', ownerToken], ['GET', '/admin/backup', ownerToken], ['GET', '/admin/errors', ownerToken], ['PUT', '/admin/secrets', ownerToken], ['GET', '/admin/payments', null], ['POST', '/admin/daily-run', ownerToken]]) {
      const r = await api(m, p, m === 'GET' ? null : { values: {} }, { token });
      assert(r.status === 404 || r.status === 401, `${m} ${p} gave ${r.status}`);
    }
  });

  await test('Not GST-registered: no GST on prices (/site and payment config say 0%)', async () => {
    const r = await put('business', { legalName: 'Test Softworks Pvt Ltd', address: 'Shop 1, Mandi Road, Lucknow, Uttar Pradesh 226001', gstRegistered: false, stateCode: '09' });
    assert(r.status === 200, `save ${r.status} ${r.text}`);
    assert((await site()).gstPct === 0, 'site gst not 0');
    const c = await api('GET', '/payments/config', null, { token: ownerToken });
    assert(c.status === 200 && c.body.gstPct === 0, `config gst ${c.body.gstPct}`);
  });

  await test('GST registered with a GSTIN: 18% again, state taken from the GSTIN', async () => {
    const r = await put('business', {
      legalName: 'Test Softworks Pvt Ltd', address: 'Shop 1, Mandi Road, Lucknow, Uttar Pradesh 226001', gstRegistered: true,
      gstin: '09abcde1234f1z5', stateCode: '27', pan: 'abcde1234f', sac: '998314', gstPct: 18, invoicePrefix: 'tsw',
      grievanceName: 'R Kumar', grievanceEmail: 'grievance@example.com'
    });
    assert(r.status === 200, `save ${r.status} ${r.text}`);
    assert(r.body.value.gstin === '09ABCDE1234F1Z5' && r.body.value.stateCode === '09' && r.body.value.invoicePrefix === 'TSW', JSON.stringify(r.body.value));
    assert((await site()).gstPct === 18, 'site gst not 18');
  });

  await test('Plan limits and trial length follow the saved plans setting', async () => {
    const r = await put('plans', {
      trialDays: 30,
      limits: { Free: { users: 2, consignmentsPerMonth: 75 }, Starter: { users: 3, consignmentsPerMonth: 300 }, Pro: { users: 6, consignmentsPerMonth: '' }, Enterprise: { users: 20, consignmentsPerMonth: null } }
    });
    assert(r.status === 200, `save ${r.status} ${r.text}`);
    const s = await site();
    assert(s.trialDays === 30 && s.limits.Free.users === 2 && s.limits.Free.consignmentsPerMonth === 75 && s.limits.Pro.consignmentsPerMonth === null, JSON.stringify(s));
    const fresh = await signup('Trial Length Traders');
    const me = await api('GET', '/auth/me', null, { token: fresh.token });
    const left = me.body.tenant?.plan_state?.daysLeft;
    assert(left >= 29 && left <= 30, `trial days left ${left}`);
    const d = await api('DELETE', '/admin/site/plans', null, { token: adminToken });
    assert(d.status === 200 && (await site()).limits.Free.users === 1, 'reset plans');
  });

  console.log('\n══ Keys saved in the app ══');
  await test('A bad Razorpay key is refused; test-connection needs keys first', async () => {
    const bad = await api('PUT', '/admin/secrets', { values: { razorpay_key_id: 'abc' } }, { token: adminToken });
    assert(bad.status === 400, `bad key ${bad.status}`);
    const unknown = await api('PUT', '/admin/secrets', { values: { db_password: 'x' } }, { token: adminToken });
    assert(unknown.status === 400, `unknown key ${unknown.status}`);
    const t = await api('POST', '/admin/secrets/test-razorpay', {}, { token: adminToken });
    assert(t.status === 400 && t.body.code === 'PAYMENTS_NOT_CONFIGURED', `test ${t.status}`);
  });

  await test('Saved keys turn payments on; secrets are only ever shown masked', async () => {
    const r = await api('PUT', '/admin/secrets', { values: { razorpay_key_id: RZP_KEY_ID, razorpay_key_secret: RZP_SECRET, razorpay_webhook_secret: WEBHOOK_SECRET, alert_email: 'alerts@example.com', email_from: 'ArhatPro <support@example.com>' } }, { token: adminToken });
    assert(r.status === 200, `save ${r.status} ${r.text}`);
    const b = await api('GET', '/admin/business', null, { token: adminToken });
    assert(b.status === 200, `business ${b.status}`);
    assert(!b.text.includes(RZP_SECRET) && !b.text.includes(WEBHOOK_SECRET), 'a secret was sent back');
    const s = b.body.secrets;
    assert(s.razorpay_key_secret.set && s.razorpay_key_secret.source === 'app' && s.razorpay_key_secret.value.endsWith(RZP_SECRET.slice(-4)), JSON.stringify(s.razorpay_key_secret));
    assert(s.razorpay_key_id.value === RZP_KEY_ID, 'key id is not secret and shows in full');
    assert(s.email_from.value === 'ArhatPro <support@example.com>', `sender kept as typed: ${s.email_from.value}`);
    assert(b.body.razorpay.enabled && b.body.razorpay.testMode && b.body.razorpay.webhook, JSON.stringify(b.body.razorpay));
    const c = await api('GET', '/payments/config', null, { token: ownerToken });
    assert(c.body.enabled === true && c.body.keyId === RZP_KEY_ID && c.body.testMode === true, JSON.stringify(c.body));
    assert(!JSON.stringify(c.body).includes(RZP_SECRET), 'secret in agency config');
  });

  await test('Test connection reaches Razorpay with the saved keys', async () => {
    const t = await api('POST', '/admin/secrets/test-razorpay', {}, { token: adminToken });
    assert(t.status === 200 && t.body.ok && t.body.testMode, `${t.status} ${t.text}`);
  });

  await test('Test email goes out with the email settings in use', async () => {
    const t = await api('POST', '/admin/secrets/test-email', { to: 'owner@example.com' }, { token: adminToken });
    assert(t.status === 200 && t.body.ok, `${t.status} ${t.text}`);
    const bad = await api('POST', '/admin/secrets/test-email', { to: 'nope' }, { token: adminToken });
    assert(bad.status === 400, `bad address ${bad.status}`);
  });

  console.log('\n══ Payments and invoices ══');
  let paidId;
  await test('A plan bought with GST gets a numbered tax invoice with CGST + SGST', async () => {
    const { order, payment } = await buyPlan('Starter');
    assert(order.quote.base === 999 && order.quote.tax === 180 && order.quote.total === 1179, JSON.stringify(order.quote));
    assert(payment.status === 'paid', `status ${payment.status}`);
    assert(new RegExp(`^TTSW/${fy}/\\d{5}$`).test(payment.invoiceNo), `invoice no ${payment.invoiceNo}`);
    assert(payment.invoiceNo.length <= 16, 'invoice number over 16 characters');
    paidId = payment.id;
    const inv = await api('GET', `/payments/${paidId}/invoice`, null, { token: ownerToken });
    assert(inv.status === 200, `invoice ${inv.status} ${inv.text}`);
    const i = inv.body;
    assert(i.type === 'tax_invoice' && i.testMode === true, `type ${i.type}`);
    assert(i.seller.name === 'Test Softworks Pvt Ltd' && i.seller.gstin === '09ABCDE1234F1Z5', JSON.stringify(i.seller));
    assert(i.buyer.name === 'Biz Test Traders', JSON.stringify(i.buyer));
    assert(i.taxes.length === 2 && i.taxes[0].label === 'CGST' && i.taxes[0].amount === 90 && i.taxes[1].amount === 90, JSON.stringify(i.taxes));
    assert(i.taxes[0].pct === 9 && i.taxes[1].pct === 9, `rate shown ${i.taxes[0].pct}% (tax was rounded, the slab is 9% + 9%)`);
    assert(i.total === 1179 && /One Thousand One Hundred Seventy Nine/.test(i.amountInWords), i.amountInWords);
    assert(i.items[0].sac === '998314', 'SAC on the invoice');
  });

  await test('The invoice keeps its details after the business settings change; others cannot read it', async () => {
    const r = await put('business', { legalName: 'Renamed Pvt Ltd', address: 'Somewhere', gstRegistered: false });
    assert(r.status === 200, `save ${r.status}`);
    const inv = await api('GET', `/payments/${paidId}/invoice`, null, { token: ownerToken });
    assert(inv.body.seller.name === 'Test Softworks Pvt Ltd', `seller changed to ${inv.body.seller.name}`);
    const other = await api('GET', `/payments/${paidId}/invoice`, null, { token: otherToken });
    assert(other.status === 403 || other.status === 404, `other agency got ${other.status}`);
    const admin = await api('GET', `/admin/payments/${paidId}/invoice`, null, { token: adminToken });
    assert(admin.status === 200 && admin.body.invoiceNo, `admin invoice ${admin.status}`);
  });

  await test('Without GST registration a plan costs the base price and gets a bill of supply, next serial', async () => {
    const { order, payment } = await buyPlan('Starter');
    assert(order.quote.tax === 0 && order.quote.total === 999, JSON.stringify(order.quote));
    assert(/\/\d{5}$/.test(payment.invoiceNo) && payment.invoiceNo.startsWith('TAP/'), `invoice no ${payment.invoiceNo}`);
    const inv = await api('GET', `/payments/${payment.id}/invoice`, null, { token: ownerToken });
    assert(inv.body.type === 'bill_of_supply' && inv.body.taxes.length === 0 && inv.body.total === 999, JSON.stringify(inv.body));
  });

  await test('Razorpay webhook with the saved secret activates a payment; a wrong signature is refused', async () => {
    const o = await api('POST', '/payments/order', { tenantId, plan: 'Pro', billingCycle: 'monthly' }, { token: ownerToken });
    assert(o.status === 200, `order ${o.status}`);
    const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_WH1', order_id: o.body.orderId, amount: o.body.amount, method: 'card' } } } });
    const badSig = await fetch(`${BASE}/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'deadbeef' }, body: event });
    assert(badSig.status === 400, `bad signature ${badSig.status}`);
    const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(event).digest('hex');
    const ok = await fetch(`${BASE}/payments/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': sig }, body: event });
    assert(ok.status === 200, `webhook ${ok.status}`);
    const h = await api('GET', `/payments/history?tenantId=${tenantId}`, null, { token: ownerToken });
    const row = h.body.find((p) => p.razorpayPaymentId === 'pay_WH1');
    assert(row && row.status === 'paid' && row.invoiceNo, `webhook payment ${JSON.stringify(row)}`);
  });

  await test('Super admin sees all payments and can download them as CSV', async () => {
    const list = await api('GET', '/admin/payments?status=paid', null, { token: adminToken });
    assert(list.status === 200 && list.body.filter((p) => p.tenantId === tenantId).length >= 3, `list ${list.status}`);
    assert(list.body[0].firmName !== undefined, 'agency name in the list');
    const csv = await api('GET', '/admin/payments?format=csv', null, { token: adminToken });
    assert(csv.status === 200 && csv.text.includes('Invoice no,Paid on,Agency') && csv.text.includes('Biz Test Traders'), csv.text.slice(0, 120));
  });

  console.log('\n══ Legal pages, robots.txt and sitemap ══');
  await test('Legal pages are public, filled with the business details, and [bracket] what is missing', async () => {
    await put('business', { legalName: 'Test Softworks Pvt Ltd', address: 'Shop 1, Mandi Road, Lucknow', gstRegistered: false });
    const r = await api('GET', '/site/legal/terms');
    assert(r.status === 200 && r.body.body.includes('Test Softworks Pvt Ltd') && r.body.body.includes('Lucknow'), r.text.slice(0, 200));
    const p = await api('GET', '/site/legal/privacy');
    assert(p.status === 200 && p.body.body.includes('[grievance officer name]'), 'missing grievance officer shows in brackets');
    const rf = await api('GET', '/site/legal/refund?lang=hi');
    assert(rf.status === 200 && rf.body.fallback === true && rf.body.language === 'en', 'Hindi falls back to English');
    const nf = await api('GET', '/site/legal/cookies');
    assert(nf.status === 404, `unknown page ${nf.status}`);
  });

  await test('Saved page text replaces the built-in one, per language', async () => {
    const r = await put('legal', { termsEn: '## Our terms\nRun by {{legalName}}.', termsHi: '## हमारी शर्तें' });
    assert(r.status === 200, `save ${r.status} ${r.text}`);
    const en = await api('GET', '/site/legal/terms');
    assert(en.body.body === '## Our terms\nRun by Test Softworks Pvt Ltd.' && en.body.custom, en.body.body);
    const hi = await api('GET', '/site/legal/terms?lang=hi');
    assert(hi.body.body === '## हमारी शर्तें' && hi.body.language === 'hi', hi.body.body);
    const long = await put('legal', { termsEn: 'x'.repeat(30001) });
    assert(long.status === 400, `too long ${long.status}`);
  });

  await test('robots.txt and sitemap.xml are served; the admin domain is not indexed', async () => {
    const robots = await fetch(`${ORIGIN}/robots.txt`);
    const text = await robots.text();
    assert(robots.status === 200 && text.includes('Disallow: /api/') && text.includes('Sitemap: http://localhost:5000/sitemap.xml'), text);
    const adminRobots = await (await fetch(`${ORIGIN}/robots.txt`, { headers: { 'x-forwarded-host': ADMIN_HOST } })).text();
    assert(adminRobots.includes('Disallow: /') && !adminRobots.includes('Sitemap'), adminRobots);
    const viaRewrite = await fetch(`${BASE}?seo=robots`);
    assert(viaRewrite.status === 200 && (await viaRewrite.text()).includes('User-agent'), 'the Vercel rewrite form works');
    const sm = await fetch(`${ORIGIN}/sitemap.xml`);
    const xml = await sm.text();
    assert(sm.status === 200 && xml.includes('<urlset') && xml.includes('/terms</loc>') && xml.includes('/blog</loc>'), xml.slice(0, 200));
  });

  console.log('\n══ Errors, backup, daily job ══');
  await test('Browser crash reports reach the error list; the super admin can clear it', async () => {
    const empty = await api('POST', '/client-error', { message: '' });
    assert(empty.status === 400, `empty ${empty.status}`);
    const r = await api('POST', '/client-error', { message: 'TypeError: test crash xyz', stack: 'at Foo', url: '/sales?x=1' });
    assert(r.status === 200, `report ${r.status}`);
    await new Promise((res) => setTimeout(res, 300));
    const list = await api('GET', '/admin/errors', null, { token: adminToken });
    const e = list.body.find((x) => x.message === 'TypeError: test crash xyz');
    assert(e && e.source === 'browser' && e.path === '/sales', JSON.stringify(e));
    const c = await api('DELETE', '/admin/errors', null, { token: adminToken });
    assert(c.status === 200 && (await api('GET', '/admin/errors', null, { token: adminToken })).body.length === 0, 'cleared');
  });

  await test('Backup: the whole database as gzipped JSON, without the saved keys', async () => {
    const r = await api('GET', '/admin/backup', null, { token: adminToken, raw: true });
    assert(r.status === 200 && /gzip/.test(r.headers.get('content-type')), `backup ${r.status}`);
    assert(/attachment; filename="arhatpro-backup-/.test(r.headers.get('content-disposition') || ''), 'download name');
    const data = JSON.parse(zlib.gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8'));
    assert(data.app === 'ArhatPro' && Array.isArray(data.tables.tenants) && data.tables.tenants.some((t) => t.id === tenantId), 'tenants in backup');
    assert(Array.isArray(data.tables.payments) && !('app_secrets' in data.tables), 'keys left out');
    assert(!JSON.stringify(data).includes(RZP_SECRET), 'secret in backup');
  });

  await test('Daily job: needs CRON_SECRET from outside; the super admin can run it now', async () => {
    const c = await api('GET', '/cron/daily');
    assert(c.status === 503 || c.status === 401, `cron without secret ${c.status}`);
    const r = await api('POST', '/admin/daily-run', {}, { token: adminToken });
    assert(r.status === 200 && r.body.ok && r.body.emailed && r.body.backupBytes > 0, JSON.stringify(r.body));
    const b = await api('GET', '/admin/business', null, { token: adminToken });
    assert(b.body.daily.last?.ok === true, 'last run recorded');
  });

  console.log('\n══ Invoice builder (no server) ══');
  await test('Another state is IGST; no tax is a bill of supply; amounts in words', async () => {
    const payment = { id: 'P1', plan: 'Pro', billing_cycle: 'annual', base_amount: 24999, tax_amount: 4500, amount: 29499, valid_until: '2027-12-01', test_mode: 0 };
    const inv = buildInvoice({ payment, tenant: { firm_name: 'X', gstin: '27ABCDE1234F1Z5' }, business: { legalName: 'S', gstin: '09ABCDE1234F1Z5' }, contact: {}, invoiceNo: 'AP/26-27/00001' });
    assert(inv.taxes.length === 1 && inv.taxes[0].label === 'IGST' && inv.taxes[0].amount === 4500 && inv.placeOfSupply.startsWith('Maharashtra'), JSON.stringify(inv.taxes));
    const same = buildInvoice({ payment, tenant: { gstin: '09ZZZZZ1234F1Z5' }, business: { gstin: '09ABCDE1234F1Z5' } });
    assert(same.taxes.map((t) => t.label).join() === 'CGST,SGST' && same.taxes[0].amount + same.taxes[1].amount === 4500, 'same state split');
    const none = buildInvoice({ payment: { ...payment, tax_amount: 0, amount: 24999 }, tenant: {}, business: {} });
    assert(none.type === 'bill_of_supply' && none.taxes.length === 0, 'no tax');
    assert(rupeesInWords(29499) === 'Rupees Twenty Nine Thousand Four Hundred Ninety Nine Only', rupeesInWords(29499));
    assert(rupeesInWords(1234567.5) === 'Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paise Only', rupeesInWords(1234567.5));
  });
} finally {
  console.log('\n══ Cleanup ══');
  await test('Every setting and key changed here is back to the default', async () => {
    await resetAll();
    const s = await site();
    assert(s.gstPct === 18 && s.trialDays === 14, 'defaults back');
    const c = await api('GET', '/payments/config', null, { token: ownerToken });
    assert(c.body.enabled === false, 'payments off again');
  });
  fake.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
