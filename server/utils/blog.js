// Blog posts (written in Super Admin → Blog, public at /blog/<slug>).
const crypto = require('crypto');
const { query, queryOne } = require('../database/db');
const { sanitizeSafeUrl, LONG_TEXT_MAX } = require('../middleware/security');

const LANGS = ['en', 'hi'];
const STATUSES = ['draft', 'published'];
const SLUG_MAX = 80;

class PostError extends Error {
  constructor(message, code = 'INVALID_POST', status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const str = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);

// "Mandi ERP: 5 Tips!" → "mandi-erp-5-tips". Hindi-only titles give '' (a random slug is used then).
function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

async function slugTaken(slug, exceptId) {
  const row = await queryOne(`SELECT id FROM blog_posts WHERE slug = ?`, [slug]);
  return !!row && row.id !== exceptId;
}

/**
 * Checks a post from the editor and returns the columns to save.
 * input: { title, slug?, excerpt, postBody, coverImage, language, status, seoTitle, seoDescription }
 * existing: the saved row when editing (keeps its first publish date)
 */
async function cleanPost(input, existing = null) {
  const title = str(input.title, 200);
  if (!title) throw new PostError('The title is required.', 'TITLE_REQUIRED');
  const body = String(input.postBody || '').trim();
  if (!body) throw new PostError('The post is empty.', 'BODY_REQUIRED');
  if (body.length > LONG_TEXT_MAX) throw new PostError(`The post is too long (max ${LONG_TEXT_MAX} characters).`, 'BODY_TOO_LONG');

  let coverImage = null;
  if (input.coverImage) {
    coverImage = sanitizeSafeUrl(String(input.coverImage));
    if (!coverImage) throw new PostError('The cover image must be an https:// link or an uploaded picture.', 'BAD_IMAGE');
  }

  const language = LANGS.includes(input.language) ? input.language : 'en';
  const status = STATUSES.includes(input.status) ? input.status : 'draft';

  // Slug: the one typed, or made from the title; must be unique
  const id = existing?.id || null;
  let slug;
  if (str(input.slug, 200)) {
    slug = slugify(input.slug);
    if (!slug) throw new PostError('The web address may use only a–z, 0–9 and dashes.', 'BAD_SLUG');
    if (await slugTaken(slug, id)) throw new PostError('Another post already uses this web address.', 'SLUG_TAKEN', 409);
  } else if (existing?.slug) {
    slug = existing.slug;
  } else {
    const base = slugify(title) || `post-${crypto.randomBytes(3).toString('hex')}`;
    slug = base;
    for (let n = 2; await slugTaken(slug, id); n++) slug = `${base.slice(0, SLUG_MAX - 4)}-${n}`;
  }

  // When it goes live. publishAt (from the editor's schedule box) sets it, also in the future: the
  // post then stays hidden until that moment (a scheduled post). Empty: now, or the first publish
  // date if it was already live.
  const now = new Date().toISOString();
  let publishedAt;
  if (status === 'published') {
    const scheduled = parsePublishAt(input.publishAt);
    const earlier = existing?.published_at && existing.published_at <= now ? existing.published_at : null;
    publishedAt = scheduled || earlier || now;
  } else {
    publishedAt = existing?.published_at || null;
  }

  return {
    slug,
    title,
    excerpt: str(input.excerpt, 400) || null,
    body,
    cover_image: coverImage,
    language,
    status,
    seo_title: str(input.seoTitle, 120) || null,
    seo_description: str(input.seoDescription, 300) || null,
    // Kept if it is taken down and published again
    published_at: publishedAt,
    updated_at: now
  };
}

// Schedule box value → ISO time, or null when empty. Up to a year ahead; past dates are allowed
// (back-dating an older article).
const MAX_SCHEDULE_DAYS = 366;
function parsePublishAt(value) {
  const raw = String(value === undefined || value === null ? '' : value).trim();
  if (!raw) return null;
  const d = new Date(raw);
  const max = Date.now() + MAX_SCHEDULE_DAYS * 86400000;
  if (isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getTime() > max) {
    throw new PostError('The publish date is not valid (up to one year ahead).', 'BAD_DATE');
  }
  return d.toISOString();
}

// A published post is visible once its publish time has come
const LIVE_WHERE = `status = 'published' AND published_at IS NOT NULL AND published_at <= ?`;

const toIso = (v) => (v instanceof Date ? v.toISOString() : v || null);

// Public shape (no internal fields). withBody for the post page.
function publicPost(row, withBody = false) {
  const out = {
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    coverImage: row.cover_image,
    language: row.language,
    authorName: row.author_name,
    publishedAt: toIso(row.published_at),
    updatedAt: toIso(row.updated_at)
  };
  if (withBody) {
    out.body = row.body;
    out.seoTitle = row.seo_title;
    out.seoDescription = row.seo_description;
  }
  return out;
}

async function countPublished() {
  const row = await queryOne(`SELECT COUNT(*) AS n FROM blog_posts WHERE ${LIVE_WHERE}`, [new Date().toISOString()]);
  return Number(row?.n) || 0;
}

// One live post by its web address (drafts and posts scheduled for later are not found)
async function findLivePost(slug) {
  return queryOne(`SELECT * FROM blog_posts WHERE slug = ? AND ${LIVE_WHERE}`, [slug, new Date().toISOString()]);
}

async function listPublished({ limit = 12, offset = 0, language = null } = {}) {
  const params = [new Date().toISOString()];
  let where = LIVE_WHERE;
  if (LANGS.includes(language)) {
    where += ' AND language = ?';
    params.push(language);
  }
  const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM blog_posts WHERE ${where}`, params);
  const rows = await query(
    `SELECT slug, title, excerpt, cover_image, language, author_name, published_at, updated_at
     FROM blog_posts WHERE ${where} ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  return { posts: rows.map(r => publicPost(r)), total: Number(totalRow?.n) || 0 };
}

module.exports = { cleanPost, slugify, publicPost, listPublished, countPublished, findLivePost, PostError, LANGS, STATUSES };
