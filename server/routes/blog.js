const express = require('express');
const router = express.Router();
const { queryOne } = require('../database/db');
const { listPublished, publicPost } = require('../utils/blog');
const { sendSafeError } = require('../middleware/security');

// Public: published posts, newest first. ?limit= (max 50) &offset= &lang=en|hi
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 50);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    res.set('Cache-Control', 'no-cache');
    res.json(await listPublished({ limit, offset, language: req.query.lang }));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the blog.');
  }
});

// Public: one published post. Drafts are not found.
router.get('/:slug', async (req, res) => {
  try {
    const slug = String(req.params.slug || '').toLowerCase().slice(0, 100);
    const row = await queryOne(`SELECT * FROM blog_posts WHERE slug = ? AND status = 'published'`, [slug]);
    if (!row) return res.status(404).json({ error: 'Post not found.' });
    res.set('Cache-Control', 'no-cache');
    res.json(publicPost(row, true));
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the post.');
  }
});

module.exports = router;
