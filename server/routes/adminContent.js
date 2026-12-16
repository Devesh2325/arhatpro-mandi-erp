// Super admin: blog posts and plan-expiry follow-ups. Mounted inside routes/admin.js, after its
// super-admin-only guard, so everything here is hidden (404) from everyone else.
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { query, queryOne, run } = require('../database/db');
const { sendSafeError } = require('../middleware/security');
const { cleanPost, PostError } = require('../utils/blog');
const { listFollowups } = require('../utils/followups');
const { todayIST } = require('../utils/dates');

const actorName = (req) => req.user?.name || req.user?.id || null;
const toIso = (v) => (v instanceof Date ? v.toISOString() : v || null);
const sendPostError = (res, err) => res.status(err.status || 400).json({ error: err.message, code: err.code });

// ---------------- Blog ----------------
const POST_LIST_FIELDS = `id, slug, title, excerpt, cover_image, language, status, author_name, published_at, created_at, updated_at`;
const rowOut = (r) => ({ ...r, published_at: toIso(r.published_at), created_at: toIso(r.created_at), updated_at: toIso(r.updated_at) });

// Every post, drafts included, newest first (no body)
router.get('/blog', async (req, res) => {
  try {
    const rows = await query(`SELECT ${POST_LIST_FIELDS} FROM blog_posts ORDER BY COALESCE(published_at, created_at) DESC, created_at DESC LIMIT 500`);
    res.json(rows.map(rowOut));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the posts.');
  }
});

router.get('/blog/:id', async (req, res) => {
  try {
    const row = await queryOne(`SELECT * FROM blog_posts WHERE id = ?`, [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Post not found.' });
    res.json(rowOut(row));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the post.');
  }
});

// Body: { title, slug?, excerpt, postBody, coverImage, language, status, seoTitle, seoDescription, publishAt? }
// status 'published' with a future publishAt = scheduled: hidden until then, then live by itself
router.post('/blog', async (req, res) => {
  try {
    const p = await cleanPost(req.body || {});
    const id = 'post-' + crypto.randomUUID();
    await run(
      `INSERT INTO blog_posts (id, slug, title, excerpt, body, cover_image, language, status, seo_title, seo_description, author_name, published_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, p.slug, p.title, p.excerpt, p.body, p.cover_image, p.language, p.status, p.seo_title, p.seo_description,
        actorName(req), p.published_at, p.updated_at, p.updated_at]
    );
    res.status(201).json({ ok: true, id, slug: p.slug, status: p.status, published_at: p.published_at });
  } catch (err) {
    if (err instanceof PostError) return sendPostError(res, err);
    return sendSafeError(res, err, 'Could not save the post.');
  }
});

router.put('/blog/:id', async (req, res) => {
  try {
    const existing = await queryOne(`SELECT id, slug, published_at FROM blog_posts WHERE id = ?`, [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    const p = await cleanPost(req.body || {}, { ...existing, published_at: toIso(existing.published_at) });
    await run(
      `UPDATE blog_posts SET slug = ?, title = ?, excerpt = ?, body = ?, cover_image = ?, language = ?, status = ?,
              seo_title = ?, seo_description = ?, published_at = ?, updated_at = ?
       WHERE id = ?`,
      [p.slug, p.title, p.excerpt, p.body, p.cover_image, p.language, p.status, p.seo_title, p.seo_description,
        p.published_at, p.updated_at, existing.id]
    );
    res.json({ ok: true, id: existing.id, slug: p.slug, status: p.status, published_at: p.published_at });
  } catch (err) {
    if (err instanceof PostError) return sendPostError(res, err);
    return sendSafeError(res, err, 'Could not save the post.');
  }
});

router.delete('/blog/:id', async (req, res) => {
  try {
    const r = await run(`DELETE FROM blog_posts WHERE id = ?`, [req.params.id]);
    if (!r.changes) return res.status(404).json({ error: 'Post not found.' });
    res.json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not delete the post.');
  }
});

// ---------------- Plan expiry follow-ups ----------------
router.get('/followups', async (req, res) => {
  try {
    res.json(await listFollowups(todayIST()));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the follow-up list.');
  }
});

router.get('/followups/:tenantId/notes', async (req, res) => {
  try {
    const rows = await query(
      `SELECT id, note, created_by, created_at FROM tenant_followups WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100`,
      [req.params.tenantId]
    );
    res.json(rows.map(r => ({ ...r, created_at: toIso(r.created_at) })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the notes.');
  }
});

// Note a follow-up (called, WhatsApp sent, promised to pay...). Body: { note }
router.post('/followups/:tenantId', async (req, res) => {
  try {
    const tenant = await queryOne(`SELECT id FROM tenants WHERE id = ?`, [req.params.tenantId]);
    if (!tenant) return res.status(404).json({ error: 'Agency not found.' });
    const note = String(req.body?.note || '').trim().slice(0, 1000);
    if (!note) return res.status(400).json({ error: 'The note is empty.', code: 'NOTE_REQUIRED' });
    await run(
      `INSERT INTO tenant_followups (id, tenant_id, note, created_by, created_at) VALUES (?, ?, ?, ?, ?)`,
      ['fup-' + crypto.randomUUID(), tenant.id, note, actorName(req), new Date().toISOString()]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not save the note.');
  }
});

module.exports = router;
