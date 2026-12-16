const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { run } = require('../database/db');
const { leadLimiter, sanitizeString, sendSafeError } = require('../middleware/security');
const { isValidEmail } = require('../utils/mailer');

const BUSINESS_TYPES = ['banana_store', 'cold_storage', 'grain_mandi', 'fruit_vegetable', 'general_wholesale'];
const LANGUAGES = ['en', 'hi'];

const clean = (value, max) => sanitizeString(String(value || '')).trim().slice(0, max);

// Public: demo / onboarding request from the landing page contact form
router.post('/', leadLimiter, async (req, res) => {
  try {
    const name = clean(req.body?.name, 100);
    const phone = String(req.body?.phone || '').replace(/\D/g, '');
    if (!name) {
      return res.status(400).json({ error: 'Name is required.', code: 'NAME_REQUIRED' });
    }
    if (phone.length < 10 || phone.length > 13) {
      return res.status(400).json({ error: 'Please enter a valid mobile number.', code: 'INVALID_PHONE' });
    }

    // Optional: lets the super admin reply by email
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.', code: 'INVALID_EMAIL' });
    }

    const businessType = BUSINESS_TYPES.includes(req.body?.businessType) ? req.body.businessType : null;
    const language = LANGUAGES.includes(req.body?.language) ? req.body.language : null;

    await run(
      `INSERT INTO demo_leads (id, name, phone, email, mandi_name, business_type, message, language, status, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New', ?)`,
      [
        'lead-' + crypto.randomUUID(),
        name,
        phone,
        email || null,
        clean(req.body?.mandiName, 120) || null,
        businessType,
        clean(req.body?.message, 500) || null,
        language,
        req.ip || null
      ]
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    return sendSafeError(res, err, 'Could not save your request. Please try again.');
  }
});

module.exports = router;
