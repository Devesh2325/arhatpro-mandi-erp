// Errors the super admin can see (Super Admin → Business & payments → System):
// server faults (every 5xx reply through sendSafeError) and crashes reported by browsers.
// Writing is fire-and-forget: a failure here never affects the request that had the error.
// When an alert email is set (and email works), the first error after a quiet spell sends one email;
// further errors within ALERT_GAP_MS do not.

const crypto = require('crypto');
const { query, run } = require('../database/db');

const KEEP_ROWS = 1000;
const ALERT_GAP_MS = 30 * 60 * 1000;
let lastAlertAt = 0;
let writes = 0;

const clip = (v, max) => String(v === undefined || v === null ? '' : v).replace(/\0/g, '').slice(0, max);

function logError({ source = 'server', status = 500, message = '', detail = '', path = '' } = {}) {
  const row = {
    id: 'ERR-' + Date.now() + crypto.randomBytes(3).toString('hex'),
    source: clip(source, 20),
    status: Number.isInteger(Number(status)) ? Number(status) : null,
    message: clip(message, 300),
    detail: clip(detail, 2000),
    path: clip(path, 300),
    created_at: new Date().toISOString()
  };
  (async () => {
    try {
      await run(
        `INSERT INTO error_logs (id, source, status, message, detail, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [row.id, row.source, row.status, row.message, row.detail, row.path, row.created_at]
      );
      writes += 1;
      if (writes % 25 === 0) {
        await run(`DELETE FROM error_logs WHERE id NOT IN (SELECT id FROM error_logs ORDER BY created_at DESC LIMIT ${KEEP_ROWS})`);
      }
    } catch (e) { /* the database itself may be the problem */ }
    maybeAlert(row);
  })();
}

function maybeAlert(row) {
  if (Date.now() - lastAlertAt < ALERT_GAP_MS) return;
  try {
    const { getSecret } = require('./secrets');
    const { sendEmail, emailStatus, isValidEmail } = require('./mailer');
    const to = getSecret('alert_email');
    if (!isValidEmail(to) || !emailStatus().configured) return;
    lastAlertAt = Date.now();
    sendEmail({
      to,
      subject: `ArhatPro: an error happened (${row.source})`,
      text: [
        'An error was recorded on ArhatPro.',
        '',
        `When: ${row.created_at}`,
        `Where: ${row.path || '-'}`,
        `What: ${row.message || '-'}`,
        `Detail: ${row.detail || '-'}`,
        '',
        `More errors in the next ${ALERT_GAP_MS / 60000} minutes will not be emailed. See them all in Super Admin → Business & payments → System.`
      ].join('\n')
    }).catch(() => {});
  } catch (e) { /* no alert */ }
}

async function listErrors(limit = 200) {
  const n = Math.min(Math.max(parseInt(limit, 10) || 200, 1), 500);
  return query(`SELECT id, source, status, message, detail, path, created_at FROM error_logs ORDER BY created_at DESC LIMIT ${n}`);
}

async function countErrorsSince(isoTime) {
  const rows = await query(`SELECT COUNT(*) AS n FROM error_logs WHERE created_at >= ?`, [isoTime]);
  return Number(rows[0]?.n || 0);
}

async function clearErrors() {
  await run(`DELETE FROM error_logs`);
}

module.exports = { logError, listErrors, countErrorsSince, clearErrors };
