// Small public endpoints that keep the site healthy:
//   /robots.txt and /sitemap.xml      for search engines (on Vercel through a rewrite to /api?seo=…)
//   POST /api/client-error            a browser reports a crash (goes to the super admin's error list)
//   GET  /api/cron/daily              the daily job (Vercel Cron, with CRON_SECRET): backup email + summary

const express = require('express');
const crypto = require('crypto');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();
const { query, queryOne, run } = require('../database/db');
const { sendSafeError } = require('../middleware/security');
const { logError, countErrorsSince } = require('../utils/errorLog');
const { listPublished } = require('../utils/blog');
const { buildBackupFile } = require('../utils/backup');
const { getSecret } = require('../utils/secrets');
const { sendEmail, emailStatus, isValidEmail } = require('../utils/mailer');

// ---------- robots.txt / sitemap.xml ----------

const requestHost = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '')
  .split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');

function isAdminHost(req) {
  const host = requestHost(req);
  const hosts = String(process.env.ADMIN_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  return hosts.includes(host) || host.startsWith('admin.');
}

function siteOrigin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return `${req.protocol === 'http' && !process.env.VERCEL ? 'http' : 'https'}://${host}`;
}

// Which file is asked for: /robots.txt directly (local server) or /api?seo=robots (Vercel rewrite)
function seoFileAsked(req) {
  const p = (req.path || '').toLowerCase();
  const original = String(req.headers['x-matched-path'] || req.headers['x-forwarded-uri'] || '').toLowerCase().split('?')[0];
  if (p === '/robots.txt' || original === '/robots.txt') return 'robots';
  if (p === '/sitemap.xml' || original === '/sitemap.xml') return 'sitemap';
  if ((p === '/api' || p === '/api/') && ['robots', 'sitemap'].includes(req.query.seo)) return req.query.seo;
  return null;
}

const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function seoFiles(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const file = seoFileAsked(req);
  if (!file) return next();
  try {
    const origin = siteOrigin(req);
    if (file === 'robots') {
      res.type('text/plain').set('Cache-Control', 'public, max-age=3600');
      if (isAdminHost(req)) return res.send('User-agent: *\nDisallow: /\n');
      return res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
    }
    if (isAdminHost(req)) return res.status(404).type('text/plain').send('Not found');
    const urls = [
      { loc: `${origin}/`, priority: '1.0' },
      { loc: `${origin}/blog`, priority: '0.7' },
      { loc: `${origin}/terms`, priority: '0.3' },
      { loc: `${origin}/privacy`, priority: '0.3' },
      { loc: `${origin}/refund-policy`, priority: '0.3' }
    ];
    try {
      const { posts } = await listPublished({ limit: 1000, offset: 0 });
      for (const post of posts) {
        urls.push({ loc: `${origin}/blog/${encodeURIComponent(post.slug)}`, lastmod: (post.updatedAt || post.publishedAt || '').slice(0, 10), priority: '0.6' });
      }
    } catch (e) { /* no blog yet */ }
    const body = urls.map((u) => `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=3600');
    return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
  } catch (err) {
    return next(err);
  }
}

// ---------- browser crash reports ----------

const clientErrorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many reports.' }
});

router.post('/client-error', clientErrorLimiter, (req, res) => {
  const b = req.body || {};
  const message = String(b.message || '').trim().slice(0, 300);
  if (!message) return res.status(400).json({ error: 'Nothing to report.' });
  logError({
    source: 'browser',
    status: null,
    message,
    detail: [String(b.stack || '').slice(0, 1500), String(b.userAgent || req.headers['user-agent'] || '').slice(0, 200)].filter(Boolean).join('\n'),
    path: String(b.url || '').replace(/[?#].*$/, '').slice(0, 300)
  });
  res.json({ ok: true });
});

// ---------- daily job ----------

const STATUS_KEY = 'status_daily';
const MAX_ATTACHMENT_BYTES = 30 * 1024 * 1024;

async function saveDailyStatus(status) {
  await run(
    `INSERT INTO site_settings (setting_key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [STATUS_KEY, JSON.stringify(status), status.at, 'daily job']
  );
}

async function dailyStatus() {
  const row = await queryOne(`SELECT value FROM site_settings WHERE setting_key = ?`, [STATUS_KEY]);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

async function runDailyJob() {
  const startedAt = new Date();
  // "YYYY-MM-DD HH:MM:SS" (UTC): compares right with SQLite's CURRENT_TIMESTAMP and Postgres timestamps
  const since = new Date(startedAt.getTime() - 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const status = { at: startedAt.toISOString(), ok: false, emailed: false, backupBytes: 0, note: '' };
  try {
    // Errors older than 90 days are not needed any more
    await run(`DELETE FROM error_logs WHERE created_at < ?`, [new Date(startedAt.getTime() - 90 * 86400000).toISOString()]);

    const newAgencies = await query(`SELECT firm_name FROM tenants WHERE created_at >= ?`, [since]).catch(() => []);
    const paid = await query(`SELECT amount FROM payments WHERE status = 'paid' AND paid_at >= ?`, [since]).catch(() => []);
    const errors = await countErrorsSince(new Date(startedAt.getTime() - 86400000).toISOString()).catch(() => 0);
    const revenue = paid.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const backup = await buildBackupFile();
    status.backupBytes = backup.buffer.length;
    status.summary = { newAgencies: newAgencies.length, payments: paid.length, revenue, errors };

    const to = getSecret('alert_email');
    if (!isValidEmail(to)) {
      status.note = 'No alert email is saved, so the backup was not sent.';
    } else if (!emailStatus().configured) {
      status.note = 'Email is not set up, so the backup was not sent.';
    } else {
      const attach = backup.buffer.length <= MAX_ATTACHMENT_BYTES;
      await sendEmail({
        to,
        subject: `ArhatPro daily report ${status.at.slice(0, 10)}`,
        text: [
          'ArhatPro, last 24 hours:',
          '',
          `New agencies: ${newAgencies.length}${newAgencies.length ? ` (${newAgencies.map((t) => t.firm_name).slice(0, 10).join(', ')})` : ''}`,
          `Plan payments: ${paid.length}, Rs ${revenue.toFixed(2)}`,
          `Errors recorded: ${errors}`,
          '',
          attach
            ? `The full database backup is attached (${backup.filename}). It holds every agency's data: keep it private.`
            : 'The backup is too large to email. Download it from Super Admin → Business & payments → System.'
        ].join('\n'),
        attachments: attach ? [{ filename: backup.filename, content: backup.buffer }] : undefined
      });
      status.emailed = true;
      if (!attach) status.note = 'The backup was too large to email.';
    }
    status.ok = true;
  } catch (err) {
    status.note = String(err?.message || err).slice(0, 300);
    logError({ source: 'daily job', status: 500, message: 'The daily job failed.', detail: status.note, path: 'GET /api/cron/daily' });
  }
  await saveDailyStatus(status).catch(() => {});
  return status;
}

// Vercel Cron calls this with "Authorization: Bearer <CRON_SECRET>"
router.get('/cron/daily', async (req, res) => {
  try {
    const secret = String(process.env.CRON_SECRET || '').trim();
    if (!secret) return res.status(503).json({ error: 'The daily job is not set up (CRON_SECRET).' });
    if (!safeEqual(req.headers.authorization, `Bearer ${secret}`)) return res.status(401).json({ error: 'Not allowed.' });
    const status = await runDailyJob();
    res.json(status);
  } catch (err) {
    return sendSafeError(res, err, 'The daily job failed.');
  }
});

module.exports = router;
module.exports.seoFiles = seoFiles;
module.exports.runDailyJob = runDailyJob;
module.exports.dailyStatus = dailyStatus;
