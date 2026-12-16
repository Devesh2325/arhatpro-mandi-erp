/**
 * Super admin console: website enquiries.
 *  - The website form saves an optional email; a wrong email is refused.
 *  - The super admin lists / searches / filters enquiries, changes status, adds the email later,
 *    replies by email (kept in the history) and keeps internal notes.
 *  - Agency users never see the enquiry APIs (404).
 *
 * Run with:  node tests/enquiries.test.js
 * Prereq:    Server on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD,
 *            ADMIN_HOSTS=admin.test.local and EMAIL_PROVIDER=log (emails recorded, not sent).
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

const tag = String(Date.now()).slice(-7);
const leadName = `Enquiry Test ${tag}`;
const leadPhone = `98${String(Date.now()).slice(-8)}`;
let adminToken, ownerToken, leadId, noEmailLeadId;

console.log('\n══ Setup ══');
await test('Super admin signs in on the admin domain', async () => {
  const r = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, { host: ADMIN_HOST });
  assert(r.status === 200 && r.body.token, `admin sign-in ${r.status}: ${r.body.error || ''}`);
  adminToken = r.body.token;
});

await test('An agency owner signs up', async () => {
  const s = await api('POST', '/auth/signup', { firmName: `Enquiry Owner ${tag}`, proprietor: 'Owner', phone: `7${String(Date.now()).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status}: ${s.body.error || ''}`);
  ownerToken = s.body.token;
});

console.log('\n══ Website form ══');
await test('A wrong email on the website form is refused', async () => {
  const r = await api('POST', '/leads', { name: leadName, phone: leadPhone, email: 'not-an-email' });
  assert(r.status === 400 && r.body.code === 'INVALID_EMAIL', `bad email ${r.status} ${r.body.code}`);
});

await test('The form saves an enquiry with an email', async () => {
  const r = await api('POST', '/leads', { name: leadName, phone: leadPhone, email: 'Buyer@Example.com', mandiName: 'Azadpur', businessType: 'banana_store', message: `Need demo ${tag}`, language: 'hi' });
  assert(r.status === 201, `lead ${r.status}: ${r.body.error || ''}`);
});

await test('The form still works without an email', async () => {
  const r = await api('POST', '/leads', { name: `${leadName} B`, phone: `97${String(Date.now()).slice(-8)}`, message: `No email ${tag}` });
  assert(r.status === 201, `lead without email ${r.status}`);
});

console.log('\n══ Super admin: enquiries ══');
await test('The list shows the enquiry with its email (lower case) and status New', async () => {
  const r = await api('GET', `/admin/leads?q=${encodeURIComponent(tag)}`, null, { token: adminToken });
  assert(r.status === 200 && Array.isArray(r.body), `list ${r.status}`);
  const lead = r.body.find(l => l.name === leadName);
  const other = r.body.find(l => l.name === `${leadName} B`);
  assert(lead && other, 'both enquiries found by search');
  assert(lead.email === 'buyer@example.com' && lead.status === 'New' && lead.reply_count === 0, `lead row ${JSON.stringify(lead)}`);
  leadId = lead.id;
  noEmailLeadId = other.id;
});

await test('Metrics count new enquiries', async () => {
  const r = await api('GET', '/admin/metrics', null, { token: adminToken });
  assert(r.status === 200 && r.body.newLeadsCount >= 2 && typeof r.body.pinRequestCount === 'number', `metrics ${JSON.stringify(r.body).slice(0, 200)}`);
});

await test('Email status reports the test provider as set up', async () => {
  const r = await api('GET', '/admin/email-status', null, { token: adminToken });
  assert(r.status === 200 && r.body.configured === true, `email status ${JSON.stringify(r.body)}`);
});

await test('A reply needs a subject and a message', async () => {
  const r = await api('POST', `/admin/leads/${leadId}/reply`, { subject: '', body: '' }, { token: adminToken });
  assert(r.status === 400 && r.body.code === 'REPLY_REQUIRED', `empty reply ${r.status}`);
});

await test('Replying to an enquiry without an email is refused', async () => {
  const r = await api('POST', `/admin/leads/${noEmailLeadId}/reply`, { subject: 'Hi', body: 'Hello' }, { token: adminToken });
  assert(r.status === 400 && r.body.code === 'NO_EMAIL', `no email ${r.status} ${r.body.code}`);
});

await test('An email reply is sent, kept in the history, and moves New → Contacted', async () => {
  const r = await api('POST', `/admin/leads/${leadId}/reply`, { subject: 'Your demo', body: 'Namaste,\nWe will call you.' }, { token: adminToken });
  assert(r.status === 200 && r.body.ok && r.body.status === 'Contacted', `reply ${r.status}: ${r.body.error || ''}`);
  const d = await api('GET', `/admin/leads/${leadId}`, null, { token: adminToken });
  assert(d.status === 200 && d.body.lead.status === 'Contacted', `detail ${d.status}`);
  const h = d.body.history;
  assert(h.length === 1 && h[0].channel === 'email' && h[0].status === 'sent' && h[0].to_address === 'buyer@example.com' && h[0].subject === 'Your demo', `history ${JSON.stringify(h)}`);
});

await test('A note is saved in the history; an empty note is refused', async () => {
  const empty = await api('POST', `/admin/leads/${leadId}/notes`, { body: '  ' }, { token: adminToken });
  assert(empty.status === 400, `empty note ${empty.status}`);
  const r = await api('POST', `/admin/leads/${leadId}/notes`, { body: 'Called, demo on Monday' }, { token: adminToken });
  assert(r.status === 201, `note ${r.status}`);
  const d = await api('GET', `/admin/leads/${leadId}`, null, { token: adminToken });
  assert(d.body.history.length === 2 && d.body.history[1].channel === 'note' && d.body.history[1].body === 'Called, demo on Monday', 'note in history');
});

await test('Status and email can be changed; bad values are refused', async () => {
  const bad = await api('PUT', `/admin/leads/${leadId}`, { status: 'Maybe' }, { token: adminToken });
  assert(bad.status === 400, `bad status ${bad.status}`);
  const badEmail = await api('PUT', `/admin/leads/${noEmailLeadId}`, { email: 'x@y' }, { token: adminToken });
  assert(badEmail.status === 400, `bad email ${badEmail.status}`);
  const ok = await api('PUT', `/admin/leads/${leadId}`, { status: 'Converted' }, { token: adminToken });
  assert(ok.status === 200, `status ${ok.status}`);
  const addEmail = await api('PUT', `/admin/leads/${noEmailLeadId}`, { email: 'later@example.com' }, { token: adminToken });
  assert(addEmail.status === 200, `add email ${addEmail.status}`);
  const list = await api('GET', `/admin/leads?status=Converted&q=${encodeURIComponent(tag)}`, null, { token: adminToken });
  assert(list.body.length === 1 && list.body[0].id === leadId && list.body[0].reply_count === 1, `filter ${JSON.stringify(list.body).slice(0, 200)}`);
  const other = await api('GET', `/admin/leads/${noEmailLeadId}`, null, { token: adminToken });
  assert(other.body.lead.email === 'later@example.com', 'email added later');
});

await test('Rejecting a sign-up request that does not exist gives 404', async () => {
  const r = await api('POST', '/admin/requests/no-such-request/reject', {}, { token: adminToken });
  assert(r.status === 404, `reject unknown ${r.status}`);
});

console.log('\n══ Access ══');
await test('Agency users get 404 on every enquiry API', async () => {
  for (const [m, p] of [['GET', '/admin/leads'], ['GET', `/admin/leads/${leadId}`], ['POST', `/admin/leads/${leadId}/reply`], ['GET', '/admin/email-status'], ['DELETE', `/admin/leads/${leadId}`]]) {
    const r = await api(m, p, m === 'GET' ? null : {}, { token: ownerToken });
    assert(r.status === 404, `${m} ${p} gave ${r.status}`);
  }
});

console.log('\n══ Clean up ══');
await test('Deleting an enquiry removes it and its history', async () => {
  for (const id of [leadId, noEmailLeadId]) {
    const r = await api('DELETE', `/admin/leads/${id}`, null, { token: adminToken });
    assert(r.status === 200, `delete ${r.status}`);
    const gone = await api('GET', `/admin/leads/${id}`, null, { token: adminToken });
    assert(gone.status === 404, `still there ${gone.status}`);
  }
  const again = await api('DELETE', `/admin/leads/${leadId}`, null, { token: adminToken });
  assert(again.status === 404, `second delete ${again.status}`);
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
