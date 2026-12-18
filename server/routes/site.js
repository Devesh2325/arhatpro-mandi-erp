const express = require('express');
const router = express.Router();
const { refreshSiteSettings, businessInUse } = require('../utils/siteSettings');
const { PLAN_PRICES, PLAN_LIMITS, trialDays, gstPct } = require('../utils/plans');
const { sendSafeError } = require('../middleware/security');
const { countPublished } = require('../utils/blog');
const { legalPage, LEGAL_PAGE_IDS } = require('../utils/legalPages');
const { query } = require('../database/db');

// Public: what the website needs to show the super admin's changes (text, contact, sections, SEO)
// and the plan prices, limits, trial and GST in use. Nothing private is in here.
router.get('/', async (req, res) => {
  try {
    const s = await refreshSiteSettings();
    // The Blog link shows only when there is something to read
    let blogCount = 0;
    try { blogCount = await countPublished(); } catch (e) { /* blog table not ready: no link */ }
    res.set('Cache-Control', 'no-cache');
    res.json({
      content: s.content || { en: {}, hi: {} },
      contact: s.contact || null, // null = not set here: the site uses its built-in contact details
      sections: s.sections || null,
      seo: s.seo || null,
      pricing: PLAN_PRICES,
      limits: PLAN_LIMITS,
      trialDays: trialDays(),
      gstPct: gstPct(),
      blogCount
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the website settings.');
  }
});

// Public: one legal page (terms, privacy, refund), ?lang=hi for the Hindi text when one is saved
router.get('/legal/:page', async (req, res) => {
  try {
    const page = String(req.params.page || '').toLowerCase();
    if (!LEGAL_PAGE_IDS.includes(page)) return res.status(404).json({ error: 'Page not found.' });
    const s = await refreshSiteSettings();
    const out = legalPage(page, req.query.lang === 'hi' ? 'hi' : 'en', {
      legal: s.legal,
      business: businessInUse(s),
      contact: s.contact,
      trialDays: trialDays()
    });
    // "Last updated": when the page text or the business details were last saved
    let updatedAt = null;
    try {
      const rows = await query(`SELECT updated_at FROM site_settings WHERE setting_key IN ('legal', 'business', 'contact')`);
      updatedAt = rows.map((r) => String(r.updated_at || '')).filter(Boolean).sort().pop() || null;
    } catch (e) { /* no date */ }
    res.set('Cache-Control', 'no-cache');
    res.json({ ...out, updatedAt });
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the page.');
  }
});

module.exports = router;
