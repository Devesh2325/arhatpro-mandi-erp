const { rateLimit } = require('express-rate-limit');

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// Fields allowed to be longer than the usual 4000 characters
const LONG_TEXT_MAX = 60000;
const LONG_TEXT_KEYS = new Map([
  ['postBody', LONG_TEXT_MAX],   // a blog post
  ['coverImage', 200000],         // a blog cover uploaded as a data:image URL (sanitizeSafeUrl allows up to 200000)
  ['logo_url', 200000],           // an agency logo uploaded as a data:image URL (was cut at 4000 and saved broken)
  // Legal pages (Super Admin → Business & payments → Legal pages), Markdown. A little over the
  // 30000 the setting allows, so a longer page gets a clear error instead of being cut
  ['termsEn', 31000], ['termsHi', 31000],
  ['privacyEn', 31000], ['privacyHi', 31000],
  ['refundEn', 31000], ['refundHi', 31000]
]);
// Kept exactly as typed (only NUL bytes removed): the email sender is written "Name <address>",
// which the tag cleaning would cut. It is only ever sent to the email service and shown as text.
const RAW_TEXT_KEYS = new Map([['email_from', 300]]);

/**
 * Sanitize an untrusted string to mitigate Stored/Reflected XSS and control-char attacks
 * while preserving normal business text (e.g., '&', Hindi Devanagari, numbers).
 */
function sanitizeString(val, maxLen = 4000) {
  if (typeof val !== 'string') return val;
  let clean = val
    .replace(/\0/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<\/?[a-zA-Z!/?][^>]*>/g, '')
    .replace(/\b(javascript|vbscript|data\s*:\s*text\/html|data\s*:\s*image\/svg\+xml)\s*:/gi, '')
    .replace(/\bon\w+\s*=\s*(['"]).*?\1/gi, '');
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen);
  }
  return clean;
}

/**
 * Recursively sanitize objects/arrays and strip prototype-pollution keys.
 */
function sanitizeValue(input, depth = 0) {
  if (depth > 8 || input === null || input === undefined) return input;
  if (typeof input === 'string') return sanitizeString(input);
  if (Array.isArray(input)) {
    return input.slice(0, 1000).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof input === 'object') {
    const out = {};
    for (const [key, value] of Object.entries(input)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      // Preserve password/PIN fields without tag stripping so passwords aren't silently mutated,
      // only strip NUL bytes and enforce max length
      if (key === 'password' || key === 'pin' || key === 'pinOrPassword' || key === 'newPin' || key === 'currentPin') {
        out[key] = typeof value === 'string' ? value.replace(/\0/g, '').slice(0, 128) : value;
      } else if (RAW_TEXT_KEYS.has(key) && typeof value === 'string') {
        out[key] = value.replace(/\0/g, '').slice(0, RAW_TEXT_KEYS.get(key));
      } else if (LONG_TEXT_KEYS.has(key) && typeof value === 'string') {
        // Long text (a blog post): same cleaning, larger limit
        out[key] = sanitizeString(value, LONG_TEXT_KEYS.get(key));
      } else {
        out[key] = sanitizeValue(value, depth + 1);
      }
    }
    return out;
  }
  return input;
}

function sanitizeInputMiddleware(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  next();
}

/**
 * Validate image/logo URLs to block javascript: or SVG/HTML injection URIs.
 */
function sanitizeSafeUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed.slice(0, 500);
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1000);
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.slice(0, 200000);
  }
  return null;
}

/**
 * Production-safe error responder: never leaks DB schema, stack traces, or internal details when debug mode is off.
 */
function sendSafeError(res, err, publicMessage = 'An internal error occurred.', status = 500) {
  const isDebug = process.env.NODE_ENV === 'development' && process.env.DEBUG === 'true';
  console.error(`[API Error ${status}] ${publicMessage}:`, err?.message || err);
  // Server faults go to the super admin's error list (never blocks or fails the reply)
  if (status >= 500) {
    try {
      require('../utils/errorLog').logError({
        source: 'server',
        status,
        message: publicMessage,
        detail: err?.message || String(err || ''),
        path: res.req ? `${res.req.method} ${(res.req.originalUrl || res.req.url || '').split('?')[0]}` : ''
      });
    } catch (e) { /* logging must never break the reply */ }
  }
  return res.status(status).json({
    error: isDebug && err?.message ? `${publicMessage} (${err.message})` : publicMessage
  });
}

/**
 * CORS allowlist checker.
 */
function buildCorsOptions() {
  const envOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const allowedOrigins = new Set([
    'http://localhost:5000',
    'http://127.0.0.1:5000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://arhatpro-book.vercel.app',
    ...envOrigins
  ]);

  // Vercel system env vars: this deployment, its branch alias and the production domain
  for (const key of ['VERCEL_URL', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL']) {
    if (process.env[key]) allowedOrigins.add(`https://${process.env[key]}`);
  }

  const baseOptions = {
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-tenant-id'],
    maxAge: 600
  };

  // The site and the API are served from the same host (Vercel rewrites /api,
  // Express serves client/dist). Browsers still send an Origin header on POST,
  // so a request whose Origin host equals the host it was sent to is same-origin
  // and always allowed — whatever domain or IP the app is opened on.
  const isSameOrigin = (req, origin) => {
    let originHost;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return false;
    }
    const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').toLowerCase();
    return originHost === host || (forwarded && originHost === forwarded);
  };

  // cors() options delegate: decides per request
  return (req, callback) => {
    const origin = req.headers.origin;
    // No Origin header: same-origin GET, server-to-server calls, CLI/health probes
    if (!origin || allowedOrigins.has(origin) || isSameOrigin(req, origin)) {
      return callback(null, { ...baseOptions, origin: true });
    }
    return callback(new Error('CORS policy: Origin not allowed'));
  };
}

/**
 * Rate limiters
 */
// Requests per IP per 15 minutes; API_RATE_LIMIT_MAX can raise it (e.g. for automated test runs)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Math.max(1, parseInt(process.env.API_RATE_LIMIT_MAX, 10) || 500),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP. Please try again later.' }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed authentication attempts. Please wait 15 minutes and try again.' }
});

// New agencies per IP per hour; SIGNUP_RATE_LIMIT_MAX can raise it (e.g. for automated test runs)
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Math.max(1, parseInt(process.env.SIGNUP_RATE_LIMIT_MAX, 10) || 15),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many account creation attempts from this IP. Please try again later.' }
});

const leadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP. Please try again later.' }
});

// "Forgot PIN" requests: every request counts, success or not
const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP. Please try again later.' }
});

module.exports = {
  LONG_TEXT_MAX,
  forgotLimiter,
  sanitizeString,
  sanitizeValue,
  sanitizeInputMiddleware,
  sanitizeSafeUrl,
  sendSafeError,
  buildCorsOptions,
  apiLimiter,
  authLimiter,
  signupLimiter,
  leadLimiter
};
