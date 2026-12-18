// Public website settings, edited by the super admin (Super Admin → Website):
//   content   changed website text: { en: { 'landing.key': 'text' }, hi: { ... } } (unset keys keep the built-in text)
//   contact   { phone, whatsapp, email, address }
//   sections  which parts of the home page are shown: { hero: true, solutions: false, ... }
//   seo       browser title and search description: { title_en, title_hi, description_en, description_hi }
//   pricing   plan prices in rupees before GST: { Starter: { monthly, annual }, Pro: {...}, Enterprise: {...} }
//   business  who sells the plans, for invoices, GST and the legal pages (Super Admin → Business & payments):
//             { legalName, address, gstRegistered, gstin, stateCode, pan, sac, gstPct, invoicePrefix,
//               grievanceName, grievanceEmail }. Not GST-registered = no GST is added to plan prices.
//   plans     trial length and what each plan allows: { trialDays, limits: { Free: { users, consignmentsPerMonth }, ... } }
//             (consignmentsPerMonth null = unlimited)
//   legal     the Terms, Privacy and Refund pages in Markdown: { termsEn, termsHi, privacyEn, privacyHi, refundEn, refundHi }
//             (empty = the built-in text, see utils/legalPages.js)
//
// Each is one row of site_settings (setting_key, value as JSON). Settings are cached for a short time per
// server instance; refreshSiteSettings() runs before API requests so prices charged always follow them.

const { query, run } = require('../database/db');
const {
  DEFAULT_PLAN_PRICES, PAID_PLANS, applyPriceOverrides, applyPlanOverrides, applyGstPct, DEFAULT_GST_PCT, PLAN_LIMITS
} = require('./plans');
const { isValidEmail } = require('./mailer');
const { refreshSecrets } = require('./secrets');
const { GST_STATES, GSTIN_RE } = require('./invoice');

const SETTING_KEYS = ['content', 'contact', 'sections', 'seo', 'pricing', 'business', 'plans', 'legal'];
const LEGAL_FIELDS = ['termsEn', 'termsHi', 'privacyEn', 'privacyHi', 'refundEn', 'refundHi'];
const MAX_LEGAL_TEXT = 30000;
const DEFAULT_BUSINESS = Object.freeze({ gstRegistered: true, gstPct: DEFAULT_GST_PCT, invoicePrefix: 'AP' });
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

  if (key === 'business') return cleanBusiness(value);
  if (key === 'plans') return cleanPlans(value);
  if (key === 'legal') {
    const out = {};
    for (const field of LEGAL_FIELDS) {
      if (value[field] !== undefined && value[field] !== null && typeof value[field] !== 'string') {
        throw new SettingError('Each page must be text.');
      }
      const text = String(value[field] || '').replace(/\r\n/g, '\n').trim();
      if (text.length > MAX_LEGAL_TEXT) throw new SettingError(`A page is too long (max ${MAX_LEGAL_TEXT} characters).`);
      out[field] = text;
    }
    return out;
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

function cleanBusiness(value) {
  const gstRegistered = value.gstRegistered === true;
  const gstin = str(value.gstin, 15).toUpperCase().replace(/\s/g, '');
  if (gstin && !GSTIN_RE.test(gstin)) throw new SettingError('The GSTIN is not valid. It has 15 characters, e.g. 09ABCDE1234F1Z5.');
  if (gstRegistered && !gstin) throw new SettingError('Enter your GSTIN, or set "GST registered" to No.');
  let stateCode = str(value.stateCode, 2);
  if (gstin) stateCode = gstin.slice(0, 2);
  if (stateCode && !GST_STATES[stateCode]) throw new SettingError('Choose the state from the list.');
  const pan = str(value.pan, 10).toUpperCase();
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) throw new SettingError('The PAN is not valid. It has 10 characters, e.g. ABCDE1234F.');
  const sac = str(value.sac, 8).replace(/\s/g, '');
  if (sac && !/^\d{4,8}$/.test(sac)) throw new SettingError('The SAC code is 4 to 8 digits.');
  let gstPct = value.gstPct === undefined || value.gstPct === '' ? DEFAULT_GST_PCT : Number(value.gstPct);
  if (!Number.isFinite(gstPct) || gstPct < 0 || gstPct > 28) throw new SettingError('GST % must be from 0 to 28.');
  gstPct = Math.round(gstPct * 100) / 100;
  const invoicePrefix = (str(value.invoicePrefix, 6).toUpperCase() || DEFAULT_BUSINESS.invoicePrefix);
  if (!/^[A-Z0-9]{1,6}$/.test(invoicePrefix)) throw new SettingError('The invoice prefix can only have letters and numbers (up to 6).');
  const grievanceEmail = str(value.grievanceEmail, 254).toLowerCase();
  if (grievanceEmail && !isValidEmail(grievanceEmail)) throw new SettingError('The grievance officer email is not valid.');
  return {
    legalName: str(value.legalName, 150),
    address: str(value.address, 400),
    gstRegistered,
    gstin,
    stateCode,
    pan,
    sac,
    gstPct,
    invoicePrefix,
    grievanceName: str(value.grievanceName, 100),
    grievanceEmail
  };
}

const MAX_USERS = 1000;
const MAX_CONSIGNMENTS = 1000000;
function cleanPlans(value) {
  const trialDays = Number(value.trialDays);
  if (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 90) throw new SettingError('The free trial must be 1 to 90 days.');
  if (!isPlainObject(value.limits)) throw new SettingError('Plan limits are missing.');
  const limits = {};
  for (const plan of Object.keys(PLAN_LIMITS)) {
    const l = value.limits[plan];
    if (!isPlainObject(l)) throw new SettingError(`Limits for ${plan} are missing.`);
    const users = Number(l.users);
    if (!Number.isInteger(users) || users < 1 || users > MAX_USERS) throw new SettingError(`${plan}: users must be a whole number from 1 to ${MAX_USERS}.`);
    let consignmentsPerMonth = null;
    if (l.consignmentsPerMonth !== null && l.consignmentsPerMonth !== undefined && l.consignmentsPerMonth !== '') {
      consignmentsPerMonth = Number(l.consignmentsPerMonth);
      if (!Number.isInteger(consignmentsPerMonth) || consignmentsPerMonth < 1 || consignmentsPerMonth > MAX_CONSIGNMENTS) {
        throw new SettingError(`${plan}: gaadi entries a month must be a whole number from 1 to ${MAX_CONSIGNMENTS}, or empty for unlimited.`);
      }
    }
    limits[plan] = { users, consignmentsPerMonth };
  }
  return { trialDays, limits };
}

// The business details in use (saved, or the built-in defaults)
const businessInUse = (settings) => ({ ...DEFAULT_BUSINESS, ...((settings && settings.business) || {}) });

// GST added to plan prices: none when the business is not GST-registered
const gstInUse = (settings) => {
  const b = businessInUse(settings);
  return b.gstRegistered ? b.gstPct : 0;
};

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
      applyPlanOverrides(settings.plans || null);
      applyGstPct(gstInUse(settings));
      await refreshSecrets(force);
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
  SETTING_KEYS, SECTION_IDS, DEFAULT_PLAN_PRICES, DEFAULT_BUSINESS, LEGAL_FIELDS,
  businessInUse, gstInUse, cleanSetting, refreshSiteSettings, saveSiteSetting, resetSiteSetting, SettingError
};
