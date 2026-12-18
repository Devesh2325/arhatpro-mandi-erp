// Outgoing email (replies to website enquiries).
//
// Provider: Resend (https://resend.com), called over its HTTPS API, so no extra package is needed.
// Set in the server environment (Vercel → Settings → Environment Variables):
//   RESEND_API_KEY   the API key from Resend
//   EMAIL_FROM       the sender, e.g. "ArhatPro <support@arhatpro.in>" (its domain must be verified in Resend)
//   EMAIL_REPLY_TO   optional: where the customer's answers go, e.g. your Gmail
//
// The super admin can save the same three in the app instead (Super Admin → Business & payments → Email);
// a value saved there wins over the environment variable (see utils/secrets.js).
//
// EMAIL_PROVIDER=log (only outside production) records emails as sent without sending them: for tests.

const { getSecret } = require('./secrets');

const RESEND_URL = 'https://api.resend.com/emails';
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;

function isValidEmail(value) {
  const v = String(value || '').trim();
  return v.length <= 254 && EMAIL_RE.test(v);
}

function provider() {
  const name = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  if (name === 'log' && process.env.NODE_ENV !== 'production') return 'log';
  return 'resend';
}

function emailStatus() {
  const from = getSecret('email_from');
  if (provider() === 'log') return { configured: true, provider: 'log', from: from || 'test@localhost' };
  const configured = !!getSecret('resend_api_key') && !!from;
  return { configured, provider: 'resend', from: configured ? from : null };
}

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Plain text in, a simple readable HTML version out (no markup from the text is kept)
function textToHtml(text) {
  const paragraphs = String(text).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#0f172a">${paragraphs.join('')}</div>`;
}

class EmailError extends Error {
  constructor(message, code, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/**
 * Send one email. Resolves to { id, provider }; throws EmailError when it was not sent.
 * attachments (optional): [{ filename, content: Buffer }]
 */
async function sendEmail({ to, subject, text, attachments }) {
  if (!isValidEmail(to)) throw new EmailError('The email address is not valid.', 'INVALID_EMAIL', 400);
  const status = emailStatus();
  if (!status.configured) {
    throw new EmailError('Email is not set up yet. Add the Resend key and sender in Super Admin → Business & payments → Email.', 'EMAIL_NOT_CONFIGURED', 503);
  }
  if (status.provider === 'log') {
    return { id: `log-${Date.now()}`, provider: 'log' };
  }

  const body = {
    from: status.from,
    to: [String(to).trim()],
    subject: String(subject).slice(0, 200),
    text: String(text),
    html: textToHtml(text)
  };
  if (Array.isArray(attachments) && attachments.length) {
    body.attachments = attachments.map((a) => ({ filename: String(a.filename), content: Buffer.from(a.content).toString('base64') }));
  }
  const replyTo = getSecret('email_reply_to');
  if (isValidEmail(replyTo)) body.reply_to = replyTo;

  let res;
  try {
    res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getSecret('resend_api_key')}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
  } catch (e) {
    throw new EmailError('Could not reach the email service. Please try again.', 'EMAIL_UNREACHABLE');
  }

  let data = {};
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) {
    // The provider's message helps fix setup problems (e.g. "domain is not verified")
    const detail = String(data?.message || data?.error || `HTTP ${res.status}`).slice(0, 300);
    throw new EmailError(`The email service refused the email: ${detail}`, 'EMAIL_REJECTED');
  }
  return { id: data?.id || null, provider: 'resend' };
}

module.exports = { sendEmail, emailStatus, isValidEmail, EmailError, textToHtml };
