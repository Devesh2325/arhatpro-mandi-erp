/**
 * Starter blog posts (mandi topics, English + Hindi).
 *  - On the running server: they are live, each in its language, and the language filter works.
 *  - On a new, empty SQLite file: they are published once; a post deleted later does not come
 *    back when the setup runs again, and a blog that already has posts gets none.
 *
 * Run with:  node tests/blog-starter.test.js
 * Prereq:    Server on http://localhost:5000 started on a database copy whose blog was empty.
 *            The second part makes its own temporary SQLite files (never the real database).
 */
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);

const BASE = 'http://localhost:5000/api';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { STARTER_POSTS } = require('../server/database/blogStarterPosts.js');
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
const get = async (p) => {
  const r = await fetch(`${BASE}${p}`);
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

console.log('\n══ Starter posts (content) ══');
await test('Every topic has an English and a Hindi post with unique web addresses', async () => {
  assert(STARTER_POSTS.length >= 8, `only ${STARTER_POSTS.length} posts`);
  const slugs = new Set(STARTER_POSTS.map(p => p.slug));
  assert(slugs.size === STARTER_POSTS.length, 'duplicate slug');
  const en = STARTER_POSTS.filter(p => p.language === 'en').length;
  const hi = STARTER_POSTS.filter(p => p.language === 'hi').length;
  assert(en === hi && en + hi === STARTER_POSTS.length, `en ${en}, hi ${hi}`);
  for (const p of STARTER_POSTS) {
    assert(/^[a-z0-9-]{3,80}$/.test(p.slug), `bad slug ${p.slug}`);
    assert(p.title && p.excerpt && p.seo_description && p.body.includes('## '), `incomplete ${p.slug}`);
    // The blog's Markdown has no nested lists: an indented item would restart the numbering
    assert(!/^[ \t]+([-*]|\d+[.)])\s/m.test(p.body), `nested list in ${p.slug}`);
    assert(p.title.length <= 200 && p.excerpt.length <= 400 && p.seo_description.length <= 300, `too long ${p.slug}`);
    if (p.language === 'hi') assert(/[ऀ-ॿ]/.test(p.title + p.body), `not Hindi ${p.slug}`);
  }
});

console.log('\n══ Starter posts (running server) ══');
await test('They are live on the public blog', async () => {
  for (const p of [STARTER_POSTS[0], STARTER_POSTS[1]]) {
    const r = await get(`/blog/${p.slug}`);
    assert(r.status === 200, `${p.slug} ${r.status}`);
    assert(r.body.language === p.language && r.body.title === p.title && r.body.body === p.body, `${p.slug} content`);
    assert(r.body.authorName && r.body.publishedAt, `${p.slug} author/date`);
  }
});

await test('The language filter returns only posts in that language', async () => {
  for (const lang of ['en', 'hi']) {
    const r = await get(`/blog?limit=50&lang=${lang}`);
    assert(r.status === 200, `${lang} ${r.status}`);
    const want = STARTER_POSTS.filter(p => p.language === lang).map(p => p.slug);
    assert(r.body.posts.every(p => p.language === lang), `${lang}: other languages in the list`);
    const got = new Set(r.body.posts.map(p => p.slug));
    assert(want.every(s => got.has(s)), `${lang}: starter posts missing`);
  }
  const all = await get('/blog?limit=50');
  assert(all.body.total >= STARTER_POSTS.length, `all ${all.body.total}`);
});

console.log('\n══ Starter posts (new database) ══');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-starter-'));
// Runs the server's database setup on a temporary file and returns what the script prints
const onFreshDb = (file, script) => execFileSync(process.execPath, ['-e', `
  const db = require(${JSON.stringify(path.join(ROOT, 'server/database/db.js'))});
  (async () => { await db.initSchema(); ${script} })().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
`], {
  cwd: ROOT,
  env: { ...process.env, SQLITE_PATH: file, DATABASE_URL: '', SUPABASE_DB_URL: '', SCHEMA_FULL_INIT: '1', SUPER_ADMIN_EMAIL: 'seed-test@example.com', SUPER_ADMIN_PASSWORD: 'SeedTest#12345' },
  encoding: 'utf8',
  timeout: 60000
}).trim().split('\n').pop();

const COUNT = `const r = await db.queryOne('SELECT COUNT(*) AS n FROM blog_posts'); console.log(r.n);`;

await test('An empty blog gets every starter post, published', async () => {
  const file = path.join(tmp, 'fresh.sqlite');
  const n = onFreshDb(file, `const r = await db.queryOne("SELECT COUNT(*) AS n FROM blog_posts WHERE status = 'published' AND published_at IS NOT NULL"); console.log(r.n);`);
  assert(Number(n) === STARTER_POSTS.length, `published ${n}`);
});

await test('A deleted starter post does not come back when the setup runs again', async () => {
  const file = path.join(tmp, 'fresh.sqlite');
  onFreshDb(file, `await db.run('DELETE FROM blog_posts WHERE slug = ?', [${JSON.stringify(STARTER_POSTS[0].slug)}]); console.log('ok');`);
  const n = onFreshDb(file, COUNT);
  assert(Number(n) === STARTER_POSTS.length - 1, `after re-run ${n}`);
});

await test('A blog with its own posts gets no starter posts', async () => {
  const file = path.join(tmp, 'own.sqlite');
  // First setup seeds; wipe the seed and its record, add an own post, then run the setup again
  onFreshDb(file, `await db.run('DELETE FROM blog_posts'); await db.run("DELETE FROM app_migrations WHERE id = 'blog_starter_v1'");
    await db.run("INSERT INTO blog_posts (id, slug, title, body, status) VALUES ('own', 'own-post', 'Own', 'Text', 'draft')"); console.log('ok');`);
  const n = onFreshDb(file, COUNT);
  assert(Number(n) === 1, `posts ${n}`);
});

fs.rmSync(tmp, { recursive: true, force: true });

console.log(`\n${'─'.repeat(40)}\nPassed: ${passed}  Failed: ${failed}  Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
