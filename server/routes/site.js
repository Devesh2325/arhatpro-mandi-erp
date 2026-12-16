const express = require('express');
const router = express.Router();
const { refreshSiteSettings } = require('../utils/siteSettings');
const { PLAN_PRICES, TRIAL_DAYS, GST_PCT } = require('../utils/plans');
const { sendSafeError } = require('../middleware/security');
const { countPublished } = require('../utils/blog');

// Public: what the website needs to show the super admin's changes (text, contact, sections, SEO)
// and the plan prices in use. Nothing private is in here.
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
      trialDays: TRIAL_DAYS,
      gstPct: GST_PCT,
      blogCount
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not load the website settings.');
  }
});

module.exports = router;
