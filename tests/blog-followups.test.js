/**
 * Super admin console: blog and plan-expiry follow-ups.
 *  Blog: drafts stay private, published posts are public at /api/blog, web addresses are unique,
 *        long posts and uploaded covers are kept whole, unsafe input is cleaned or refused.
 *  Follow-ups: agencies with a plan ending soon / in grace days are listed, ones far off are not,
 *        notes move them out of "to do", and only the super admin sees any of it.
 *
 * Run with:  node tests/blog-followups.test.js
 * Prereq:    Server on http://localhost:5000 (super admin env as in the other tests). The follow-up
 *            tests set plan end dates directly in the SQLite file named by SQLITE_PATH (a test copy);
 *            without SQLITE_PATH they are skipped.
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const BASE = 'http://localhost:5000/api';
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
const ADMIN_HOST = process.env.TEST_ADMIN_HOST || 'admin.test.local';
let passed = 0, failed = 0, skipped = 0;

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

const tag = String(Date.now()).slice(-6);
let adminToken, ownerToken;
const created = [];
const adm = (method, path, body) => api(method, path, body, { token: adminToken });

console.log('\n══ Setup ══');
await test('Super admin and an agency owner sign in', async () => {
  const r = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, { host: ADMIN_HOST });
  assert(r.status === 200 && r.body.token, `admin sign-in ${r.status}`);
  adminToken = r.body.token;
  const s = await api('POST', '/auth/signup', { firmName: `Blog Owner ${tag}`, proprietor: 'Owner', phone: `8${String(Date.now()).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
  assert(s.status === 201, `signup ${s.status}`);
  ownerToken = s.body.token;
});

// ───────────────────────── Blog ─────────────────────────
console.log('\n══ Blog ══');
const title = `Kisan Patti Tips ${tag}`;
const slugBase = `kisan-patti-tips-${tag}`;
let draftId;

await test('A post needs a title and a body', async () => {
  const noTitle = await adm('POST', '/admin/blog', { postBody: 'Hello' });
  assert(noTitle.status === 400 && noTitle.body.code === 'TITLE_REQUIRED', `no title ${noTitle.status}`);
  const noBody = await adm('POST', '/admin/blog', { title });
  assert(noBody.status === 400 && noBody.body.code === 'BODY_REQUIRED', `no body ${noBody.status}`);
  const badCover = await adm('POST', '/admin/blog', { title, postBody: 'x', coverImage: 'javascript:alert(1)' });
  assert(badCover.status === 400 && badCover.body.code === 'BAD_IMAGE', `bad cover ${badCover.status} ${badCover.body.code}`);
});

await test('A draft gets a web address from its title and stays private', async () => {
  const r = await adm('POST', '/admin/blog', { title, postBody: '## Hello\n\nFirst post.', excerpt: 'Short summary', language: 'en' });
  assert(r.status === 201 && r.body.slug === slugBase && r.body.status === 'draft', `create ${r.status} ${JSON.stringify(r.body)}`);
  draftId = r.body.id;
  created.push(draftId);
  const pub = await api('GET', `/blog/${slugBase}`);
  assert(pub.status === 404, `draft visible publicly ${pub.status}`);
  const list = await api('GET', '/blog?limit=50');
  assert(!list.body.posts.some(p => p.slug === slugBase), 'draft in the public list');
});

await test('Publishing makes it public; the site reports a blog post', async () => {
  const before = await api('GET', '/site');
  const r = await adm('PUT', `/admin/blog/${draftId}`, { title, postBody: '## Hello\n\nFirst post.', excerpt: 'Short summary', status: 'published' });
  assert(r.status === 200 && r.body.status === 'published' && r.body.slug === slugBase, `publish ${r.status}`);
  const pub = await api('GET', `/blog/${slugBase}`);
  assert(pub.status === 200 && pub.body.title === title && pub.body.body.includes('First post') && pub.body.publishedAt, `public post ${pub.status}`);
  assert(!('id' in pub.body) && !('status' in pub.body), 'internal fields leaked');
  const list = await api('GET', '/blog?limit=50');
  assert(list.body.posts.some(p => p.slug === slugBase) && !('body' in list.body.posts[0]), 'list');
  const after = await api('GET', '/site');
  assert(after.body.blogCount === before.body.blogCount + 1, `blogCount ${before.body.blogCount} -> ${after.body.blogCount}`);
});

await test('Web addresses are unique: a same-title post gets "-2"; a taken one is refused', async () => {
  const r = await adm('POST', '/admin/blog', { title, postBody: 'Second' });
  assert(r.status === 201 && r.body.slug === `${slugBase}-2`, `second slug ${r.body.slug}`);
  created.push(r.body.id);
  const taken = await adm('POST', '/admin/blog', { title: 'Other', slug: slugBase, postBody: 'x' });
  assert(taken.status === 409 && taken.body.code === 'SLUG_TAKEN', `taken ${taken.status}`);
  const hindi = await adm('POST', '/admin/blog', { title: 'मंडी समाचार', postBody: 'नमस्ते', language: 'hi' });
  assert(hindi.status === 201 && /^post-[0-9a-f]{6}$/.test(hindi.body.slug), `hindi slug ${hindi.body.slug}`);
  created.push(hindi.body.id);
});

await test('Long posts and uploaded covers are kept whole; scripts are removed', async () => {
  const long = `Intro <script>alert(1)</script> text.\n\n${'Mandi line. '.repeat(1000)}`;
  const cover = `data:image/png;base64,${'A'.repeat(60000)}`;
  const r = await adm('POST', '/admin/blog', { title: `Long ${tag}`, postBody: long, coverImage: cover, status: 'published' });
  assert(r.status === 201, `create ${r.status}: ${r.body.error || ''}`);
  created.push(r.body.id);
  const pub = await api('GET', `/blog/${r.body.slug}`);
  assert(pub.body.body.length > 11000, `body cut to ${pub.body.body.length}`);
  assert(!pub.body.body.includes('<script'), 'script kept');
  assert(pub.body.coverImage === cover, `cover changed (${String(pub.body.coverImage).length} chars)`);
});

await test('Unpublishing hides it again but keeps the first publish date', async () => {
  const before = await adm('GET', `/admin/blog/${draftId}`);
  const r = await adm('PUT', `/admin/blog/${draftId}`, { title, postBody: 'Updated', status: 'draft' });
  assert(r.status === 200 && r.body.status === 'draft', `unpublish ${r.status}`);
  assert((await api('GET', `/blog/${slugBase}`)).status === 404, 'still public');
  const after = await adm('GET', `/admin/blog/${draftId}`);
  assert(after.body.published_at === before.body.published_at && after.body.body === 'Updated', 'publish date / body');
});

const daysFromNow = (d) => new Date(Date.now() + d * 86400000).toISOString();

await test('A scheduled post stays hidden until its time; "publish now" makes it live', async () => {
  const site0 = (await api('GET', '/site')).body.blogCount;
  const at = daysFromNow(2);
  const r = await adm('POST', '/admin/blog', { title: `Scheduled ${tag}`, postBody: 'Tomorrow morning', status: 'published', publishAt: at });
  assert(r.status === 201 && r.body.status === 'published' && r.body.published_at === at, `schedule ${r.status} ${JSON.stringify(r.body)}`);
  created.push(r.body.id);
  assert((await api('GET', `/blog/${r.body.slug}`)).status === 404, 'scheduled post is public');
  const list = await api('GET', '/blog?limit=50');
  assert(!list.body.posts.some(p => p.slug === r.body.slug), 'scheduled post in the public list');
  assert((await api('GET', '/site')).body.blogCount === site0, 'scheduled post counted');
  const saved = await adm('GET', `/admin/blog/${r.body.id}`);
  assert(saved.body.published_at === at, 'admin sees the schedule');

  // Editing it with the same time keeps it scheduled
  const keep = await adm('PUT', `/admin/blog/${r.body.id}`, { title: `Scheduled ${tag}`, postBody: 'Edited', status: 'published', publishAt: at });
  assert(keep.status === 200 && keep.body.published_at === at, 'schedule kept on edit');
  assert((await api('GET', `/blog/${r.body.slug}`)).status === 404, 'became public on edit');

  // Publish now (no time): live at once
  const now = await adm('PUT', `/admin/blog/${r.body.id}`, { title: `Scheduled ${tag}`, postBody: 'Edited', status: 'published', publishAt: '' });
  assert(now.status === 200 && now.body.published_at <= new Date().toISOString(), `publish now ${now.body.published_at}`);
  assert((await api('GET', `/blog/${r.body.slug}`)).status === 200, 'not live after publish now');
  assert((await api('GET', '/site')).body.blogCount === site0 + 1, 'live post not counted');
});

await test('Schedule dates: a back-dated post is live at once; bad or far-off dates are refused', async () => {
  const past = '2025-01-15T04:30:00.000Z';
  const r = await adm('POST', '/admin/blog', { title: `Backdated ${tag}`, postBody: 'Old news', status: 'published', publishAt: past });
  assert(r.status === 201 && r.body.published_at === past, `backdate ${r.status}`);
  created.push(r.body.id);
  const pub = await api('GET', `/blog/${r.body.slug}`);
  assert(pub.status === 200 && pub.body.publishedAt === past, `backdated not live ${pub.status}`);
  const bad = await adm('POST', '/admin/blog', { title: 'x', postBody: 'y', status: 'published', publishAt: 'next tuesday' });
  assert(bad.status === 400 && bad.body.code === 'BAD_DATE', `bad date ${bad.status} ${bad.body.code}`);
  const far = await adm('POST', '/admin/blog', { title: 'x', postBody: 'y', status: 'published', publishAt: daysFromNow(400) });
  assert(far.status === 400 && far.body.code === 'BAD_DATE', `far date ${far.status}`);
  // A draft ignores the schedule box
  const draft = await adm('POST', '/admin/blog', { title: `Draft sched ${tag}`, postBody: 'z', status: 'draft', publishAt: daysFromNow(1) });
  assert(draft.status === 201 && draft.body.status === 'draft' && !draft.body.published_at, `draft ${JSON.stringify(draft.body)}`);
  created.push(draft.body.id);
});

await test('Agency users and visitors cannot reach the blog admin (404)', async () => {
  for (const [m, p] of [['GET', '/admin/blog'], ['POST', '/admin/blog'], ['PUT', `/admin/blog/${draftId}`], ['DELETE', `/admin/blog/${draftId}`]]) {
    const r = await api(m, p, m === 'GET' ? null : { title: 'x', postBody: 'y' }, { token: ownerToken });
    assert(r.status === 404, `${m} ${p} gave ${r.status}`);
  }
  const anon = await api('GET', '/admin/blog');
  assert(anon.status === 404 || anon.status === 401, `anon ${anon.status}`);
});

await test('Deleting removes the post', async () => {
  for (const id of created.splice(0)) {
    const r = await adm('DELETE', `/admin/blog/${id}`);
    assert(r.status === 200, `delete ${r.status}`);
  }
  assert((await adm('GET', `/admin/blog/${draftId}`)).status === 404, 'still there');
  assert((await adm('DELETE', `/admin/blog/${draftId}`)).status === 404, 'second delete');
});

// ───────────────────────── Follow-ups ─────────────────────────
console.log('\n══ Plan follow-ups ══');
const dbPath = process.env.SQLITE_PATH;
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (days) => {
  const d = new Date(`${todayIST()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

if (!dbPath) {
  console.log('SKIP follow-up tests: SQLITE_PATH is not set');
  skipped++;
} else {
  const sqlite3 = require('sqlite3');
  const db = new sqlite3.Database(dbPath);
  const sql = (q, p = []) => new Promise((res, rej) => db.run(q, p, function (e) { e ? rej(e) : res(this.changes); }));

  const agencies = {};
  const signup = async (key) => {
    const s = await api('POST', '/auth/signup', { firmName: `Followup ${key} ${tag}`, proprietor: `Owner ${key}`, phone: `9${String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)}`, pin: '4321', businessType: 'fruit_vegetable' });
    assert(s.status === 201, `signup ${key} ${s.status}`);
    agencies[key] = { id: s.body.tenantId, token: s.body.token };
  };

  await test('Set up: trial ending in 3 days, paid plan 3 days past its end, trial ended long ago', async () => {
    await signup('trial');
    await signup('grace');
    await signup('old');
    await sql(`UPDATE subscriptions SET valid_until = ? WHERE tenant_id = ?`, [shift(3), agencies.trial.id]);
    const pro = await adm('PUT', `/admin/subscriptions/${agencies.grace.id}`, { plan: 'Pro', billingCycle: 'monthly' });
    assert(pro.status === 200, `set pro ${pro.status}`);
    await sql(`UPDATE subscriptions SET valid_until = ? WHERE tenant_id = ?`, [shift(-3), agencies.grace.id]);
    await sql(`UPDATE subscriptions SET valid_until = ? WHERE tenant_id = ?`, [shift(-60), agencies.old.id]);
  });

  let list;
  await test('The list has the ending trial and the plan in grace days, not the old one', async () => {
    const r = await adm('GET', '/admin/followups');
    assert(r.status === 200 && Array.isArray(r.body), `list ${r.status}`);
    list = r.body;
    const trial = list.find(f => f.tenantId === agencies.trial.id);
    const grace = list.find(f => f.tenantId === agencies.grace.id);
    assert(trial && trial.reason === 'trial_ending' && trial.daysLeft === 3 && !trial.recentlyContacted, `trial ${JSON.stringify(trial)}`);
    assert(grace && grace.reason === 'grace' && grace.graceDaysLeft === 4 && grace.plan === 'Pro', `grace ${JSON.stringify(grace)}`);
    assert(!list.some(f => f.tenantId === agencies.old.id), 'old trial listed');
    assert(list.indexOf(grace) < list.indexOf(trial), 'grace should come first');
    assert(trial.phone && trial.ownerName === 'Owner trial' && trial.email === '', `contact ${JSON.stringify(trial)}`);
  });

  await test('A note moves the agency out of "to do" (metrics badge goes down)', async () => {
    const before = (await adm('GET', '/admin/metrics')).body;
    const empty = await adm('POST', `/admin/followups/${agencies.trial.id}`, { note: ' ' });
    assert(empty.status === 400, `empty note ${empty.status}`);
    const missing = await adm('POST', '/admin/followups/no-such-agency', { note: 'x' });
    assert(missing.status === 404, `unknown agency ${missing.status}`);
    const r = await adm('POST', `/admin/followups/${agencies.trial.id}`, { note: 'Called, will pay Monday' });
    assert(r.status === 201, `note ${r.status}`);
    const after = (await adm('GET', '/admin/metrics')).body;
    assert(after.followupCount === before.followupCount - 1 && after.followupTotal === before.followupTotal, `badge ${before.followupCount} -> ${after.followupCount}`);
    const item = (await adm('GET', '/admin/followups')).body.find(f => f.tenantId === agencies.trial.id);
    assert(item.recentlyContacted && item.lastFollowupNote === 'Called, will pay Monday' && item.followupCount === 1, `item ${JSON.stringify(item)}`);
    const notes = await adm('GET', `/admin/followups/${agencies.trial.id}/notes`);
    assert(notes.status === 200 && notes.body.length === 1 && notes.body[0].note === 'Called, will pay Monday', 'notes');
  });

  await test('Suspended agencies are left out', async () => {
    const s = await adm('PUT', `/admin/tenants/${agencies.grace.id}/status`);
    assert(s.status === 200, `suspend ${s.status}`);
    const list2 = (await adm('GET', '/admin/followups')).body;
    assert(!list2.some(f => f.tenantId === agencies.grace.id), 'suspended agency listed');
    await adm('PUT', `/admin/tenants/${agencies.grace.id}/status`); // back to active
  });

  await test('Agency users cannot see follow-ups (404)', async () => {
    for (const [m, p] of [['GET', '/admin/followups'], ['POST', `/admin/followups/${agencies.trial.id}`], ['GET', `/admin/followups/${agencies.trial.id}/notes`]]) {
      const r = await api(m, p, m === 'POST' ? { note: 'x' } : null, { token: agencies.trial.token });
      assert(r.status === 404, `${m} ${p} gave ${r.status}`);
    }
  });

  db.close();
}

console.log(`\n Passed: ${passed}   Failed: ${failed}   Skipped: ${skipped}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
