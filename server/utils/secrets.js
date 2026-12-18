// Keys the super admin saves in the app (Super Admin → Business & payments), so no code or
// hosting change is needed when they arrive: Razorpay keys, the email (Resend) key and sender.
//
// Saved in app_secrets, encrypted with AES-256-GCM. The encryption key comes from CONFIG_SECRET,
// or JWT_SECRET when that is not set. If that server secret changes, saved values can no longer be
// read: they are then ignored (the environment value, if any, is used) and must be saved again.
//
// A value saved here wins over the environment variable of the same meaning. Secret values are never
// sent back to the browser: the admin screen only sees whether one is set and its last 4 characters.

const crypto = require('crypto');
const { query, run } = require('../database/db');

// name → environment variable, and whether the value is secret (shown masked)
const SECRET_DEFS = {
  razorpay_key_id: { env: 'RAZORPAY_KEY_ID', secret: false, max: 100 },
  razorpay_key_secret: { env: 'RAZORPAY_KEY_SECRET', secret: true, max: 200 },
  razorpay_webhook_secret: { env: 'RAZORPAY_WEBHOOK_SECRET', secret: true, max: 200 },
  resend_api_key: { env: 'RESEND_API_KEY', secret: true, max: 300 },
  email_from: { env: 'EMAIL_FROM', secret: false, max: 200 },
  email_reply_to: { env: 'EMAIL_REPLY_TO', secret: false, max: 254 },
  alert_email: { env: 'ALERT_EMAIL', secret: false, max: 254 }
};
const SECRET_NAMES = Object.keys(SECRET_DEFS);
const CACHE_MS = 30 * 1000;

let cache = {}; // name → decrypted value (only the ones saved and readable)
let unreadable = new Set(); // saved but could not be decrypted
let loadedAt = 0;
let loading = null;

function encryptionKey() {
  const base = String(process.env.CONFIG_SECRET || process.env.JWT_SECRET || '').trim();
  if (!base) return null;
  return crypto.createHash('sha256').update(`arhatpro-app-secrets:${base}`).digest();
}

function encrypt(plain) {
  const key = encryptionKey();
  if (!key) {
    const err = new Error('The server has no JWT_SECRET or CONFIG_SECRET, so keys cannot be saved safely.');
    err.status = 503;
    throw err;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

function decrypt(stored) {
  const key = encryptionKey();
  const parts = String(stored || '').split(':');
  if (!key || parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64'));
    decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

async function refreshSecrets(force = false) {
  if (!force && Date.now() - loadedAt < CACHE_MS) return;
  if (loading) return loading;
  loading = (async () => {
    try {
      const rows = await query(`SELECT secret_key, value FROM app_secrets`);
      const next = {};
      const bad = new Set();
      for (const row of rows) {
        if (!SECRET_DEFS[row.secret_key]) continue;
        const value = decrypt(row.value);
        if (value === null) bad.add(row.secret_key);
        else next[row.secret_key] = value;
      }
      cache = next;
      unreadable = bad;
      loadedAt = Date.now();
    } catch (e) {
      // Table not there yet, or the database is down: keep the last known values
      if (!loadedAt) console.error('Could not load saved keys:', e.message);
    } finally {
      loading = null;
    }
  })();
  return loading;
}

const envValue = (name) => String(process.env[SECRET_DEFS[name].env] || '').trim();

// The value in use: saved in the app, else the environment variable, else ''
function getSecret(name) {
  if (!SECRET_DEFS[name]) return '';
  const saved = cache[name];
  return saved ? saved : envValue(name);
}

function mask(value) {
  const v = String(value || '');
  if (!v) return '';
  return v.length <= 6 ? '••••' : `••••${v.slice(-4)}`;
}

// For the admin screen: never the secret values themselves
function secretsStatus() {
  const out = {};
  for (const name of SECRET_NAMES) {
    const def = SECRET_DEFS[name];
    const saved = cache[name] || '';
    const env = envValue(name);
    const value = saved || env;
    out[name] = {
      set: Boolean(value),
      source: saved ? 'app' : env ? 'env' : 'none',
      secret: def.secret,
      value: def.secret ? mask(value) : value,
      unreadable: unreadable.has(name)
    };
  }
  return out;
}

class SecretError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.code = 'INVALID_KEY';
  }
}

// Checks one value; '' means "remove the saved value"
function cleanSecret(name, value) {
  const def = SECRET_DEFS[name];
  if (!def) throw new SecretError('Unknown key.');
  if (value !== null && value !== undefined && typeof value !== 'string') throw new SecretError('Each key must be text.');
  const v = String(value || '').trim();
  if (!v) return '';
  if (v.length > def.max) throw new SecretError('This key is too long.');
  if (/\s/.test(v) && !['email_from'].includes(name)) throw new SecretError('Keys cannot have spaces in them. Please copy it again.');
  if (name === 'razorpay_key_id' && !/^rzp_(test|live)_[A-Za-z0-9]+$/.test(v)) {
    throw new SecretError('The Razorpay Key ID starts with rzp_test_ or rzp_live_.');
  }
  if (name === 'resend_api_key' && !/^re_[A-Za-z0-9_]+$/.test(v)) {
    throw new SecretError('The Resend API key starts with re_.');
  }
  return v;
}

/**
 * Save several keys at once: { name: 'value' } sets it, { name: '' } removes the saved one.
 * Names not given are left as they are.
 */
async function saveSecrets(values, actor) {
  const changes = [];
  for (const [name, value] of Object.entries(values || {})) {
    changes.push([name, cleanSecret(name, value)]);
  }
  const now = new Date().toISOString();
  for (const [name, value] of changes) {
    if (!value) {
      await run(`DELETE FROM app_secrets WHERE secret_key = ?`, [name]);
    } else {
      await run(
        `INSERT INTO app_secrets (secret_key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
         ON CONFLICT(secret_key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        [name, encrypt(value), now, actor || null]
      );
    }
  }
  await refreshSecrets(true);
  return changes.map(([name]) => name);
}

module.exports = { SECRET_NAMES, SECRET_DEFS, getSecret, refreshSecrets, secretsStatus, saveSecrets, SecretError, cleanSecret };
