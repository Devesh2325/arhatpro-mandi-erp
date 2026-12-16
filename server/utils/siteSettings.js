// Public website settings, edited by the super admin (Super Admin → Website):
//   content   changed website text: { en: { 'landing.key': 'text' }, hi: { ... } } (unset keys keep the built-in text)
//   contact   { phone, whatsapp, email, address }
//   sections  which parts of the home page are shown: { hero: true, solutions: false, ... }
//   seo       browser title and search description: { title_en, title_hi, description_en, description_hi }
//   pricing   plan prices in rupees before GST: { Starter: { monthly, annual }, Pro: {...}, Enterprise: {...} }
//
// Each is one row of site_settings (setting_key, value as JSON). Settings are cached for a short time per
// server instance; refreshSiteSettings() runs before API requests so prices charged always follow them.

const { query, run } = require('../database/db');
const { DEFAULT_PLAN_PRICES, PAID_PLANS, applyPriceOverrides } = require('./plans');
const { isValidEmail } = require('./mailer');

const SETTING_KEYS = ['content', 'contact', 'sections', 'seo', 'pricing'];
const SECTION_IDS = ['hero', 'solutions', 'features', 'pricing', 'contact', 'whatsappButton', 'blog'];
const CONTENT_LANGS = ['en', 'hi'];
const CONTENT_KEY_RE = /^landing\.[A-Za-z0-9_]{1,80}$/;
const MAX_CONTENT_KEYS = 600;
const MAX_TEXT = 2000;
const MAX_PRICE = 10000000;
const CACHE_MS = 30 * 1000;

let cache = null;
let loadedAt = 0;
let loading = null;

class SettingError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.code = 'INVALID_SETTING';
  }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);

// Checks and tidies a value for one setting; throws SettingError on bad input
function cleanSetting(key, value) {
  if (!SETTING_KEYS.includes(key)) throw new SettingError('Unknown setting.');
  if (!isPlainObject(value)) throw new SettingError('The value must be an object.');

  if (key === 'content') {
    const out = {};
    for (const lang of CONTENT_LANGS) {
      const texts = value[lang] === undefined ? {} : value[lang];
      if (!isPlainObject(texts)) throw new SettingError(`Text for "${lang}" must be an object.`);
      const entries = Object.entries(texts);
      if (entries.length > MAX_CONTENT_KEYS) throw new SettingError('Too many changed texts.');
      out[lang] = {};
      for (const [k, v] of entries) {
        if (!CONTENT_KEY_RE.test(k)) throw new SettingError(`Unknown text "${String(k).slice(0, 60)}".`);
        if (typeof v !== 'string') throw new SettingError(`Text "${k}" must be text.`);
        const text = v.trim();
        if (text.length > MAX_TEXT) throw new SettingError(`Text "${k}" is too long (max ${MAX_TEXT}).`);
        if (text) out[lang][k] = text; // empty = use the built-in text
      }
    }
    return out;
  }

  if (key === 'contact') {
    const phone = str(value.phone, 30);
    if (phone && !/^[+\d][\d\s()+-]{5,29}$/.test(phone)) throw new SettingError('The phone number is not valid.');
    const whatsapp = str(value.whatsapp, 20).replace(/\D/g, '');
    if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 15)) {
      throw new SettingError('The WhatsApp number needs 10 to 15 digits, with country code (e.g. 919876543210).');
    }
    const email = str(value.email, 254).toLowerCase();
    if (email && !isValidEmail(email)) throw new SettingError('The email address is not valid.');
    return { phone, whatsapp, email, address: str(value.address, 300) };
  }

  if (key === 'sections') {
    const out = {};
    for (const id of SECTION_IDS) out[id] = value[id] !== false;
    return out;
  }

  if (key === 'seo') {
    return {
      title_en: str(value.title_en, 120),
      title_hi: str(value.title_hi, 120),
      description_en: str(value.description_en, 300),
      description_hi: str(value.description_hi, 300)
    };
  }

  // pricing
  const out = {};
  for (const plan of PAID_PLANS) {
    const p = value[plan];
    if (!isPlainObject(p)) throw new SettingError(`Prices for ${plan} are missing.`);
    const monthly = Number(p.monthly);
    const annual = Number(p.annual);
    for (const [label, n] of [['monthly', monthly], ['yearly', annual]]) {
      if (!Number.isInteger(n) || n < 1 || n > MAX_PRICE) {
        throw new SettingError(`${plan} ${label} price must be a whole number of rupees from 1 to ${MAX_PRICE}.`);
      }
    }
    out[plan] = { monthly, annual };
  }
  return out;
}

async function loadFromDb() {
  const rows = await query(`SELECT setting_key, value FROM site_settings`);
  const out = {};
  for (const row of rows) {
    if (!SETTING_KEYS.includes(row.setting_key)) continue;
    try {
      out[row.setting_key] = cleanSetting(row.setting_key, JSON.parse(row.value));
    } catch (e) {
      console.error(`Ignoring bad site setting "${row.setting_key}":`, e.message);
    }
  }
  return out;
}

/**
 * The saved settings (only the ones that were saved), cached for CACHE_MS. Also puts the saved
 * prices into use. On a database error the last known settings are kept.
 */
async function refreshSiteSettings(force = false) {
  if (!force && cache && Date.now() - loadedAt < CACHE_MS) return cache;
  if (loading) return loading;
  loading = (async () => {
    try {
      const settings = await loadFromDb();
      cache = settings;
      loadedAt = Date.now();
      applyPriceOverrides(settings.pricing || null);
      return cache;
    } catch (e) {
      console.error('Could not load site settings:', e.message);
      return cache || {};
    } finally {
      loading = null;
    }
  })();
  return loading;
}

async function saveSiteSetting(key, value, actor) {
  const clean = cleanSetting(key, value);
  const now = new Date().toISOString();
  await run(
    `INSERT INTO site_settings (setting_key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [key, JSON.stringify(clean), now, actor || null]
  );
  await refreshSiteSettings(true);
  return clean;
}

// Back to the built-in default for one setting
async function resetSiteSetting(key) {
  if (!SETTING_KEYS.includes(key)) throw new SettingError('Unknown setting.');
  await run(`DELETE FROM site_settings WHERE setting_key = ?`, [key]);
  await refreshSiteSettings(true);
}

module.exports = {
  SETTING_KEYS, SECTION_IDS, DEFAULT_PLAN_PRICES,
  cleanSetting, refreshSiteSettings, saveSiteSetting, resetSiteSetting, SettingError
};
