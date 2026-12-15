// Setting a user's PIN / password from an admin screen (super admin, or an agency owner for
// their own staff). The PIN is stored only as a bcrypt hash; a generated one is returned once
// so the admin can pass it to the user, who must then choose a new one at the next login.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { queryOne, run, auditLog } = require('../database/db');

const MIN_SECRET = 4;
const MAX_SECRET = 64;

function badRequest(message, code) {
  const err = new Error(message);
  err.status = 400;
  err.code = code;
  return err;
}

// 6-digit temporary PIN
function generateTempPin() {
  return String(crypto.randomInt(100000, 1000000));
}

// Validate an admin-chosen PIN / password, or make a temporary one when none is given
function pickNewSecret(newPin) {
  const given = newPin === undefined || newPin === null ? '' : String(newPin).trim();
  if (!given) return { secret: generateTempPin(), generated: true };
  if (given.length < MIN_SECRET || given.length > MAX_SECRET) {
    throw badRequest(`PIN / Password must be ${MIN_SECRET}-${MAX_SECRET} characters.`, 'INVALID_PIN');
  }
  return { secret: given, generated: false };
}

// Set the PIN / password of one user and close their open "forgot PIN" requests.
//   actor       req.user of the admin doing it
//   mustChange  the user has to pick a new PIN at the next login (default true)
async function resetUserSecret({ userId, newPin, mustChange = true, actor, ipAddress }) {
  const target = await queryOne(`SELECT id, tenant_id, name, role FROM users WHERE id = ?`, [userId]);
  if (!target) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }
  const { secret, generated } = pickNewSecret(newPin);
  const hashed = await bcrypt.hash(secret, 10);
  await run(`UPDATE users SET pin = ?, password = ?, must_change_pin = ? WHERE id = ?`, [hashed, hashed, mustChange ? 1 : 0, target.id]);
  await run(
    `UPDATE password_reset_requests SET status = 'Done', resolved_at = CURRENT_TIMESTAMP, resolved_by = ? WHERE user_id = ? AND status = 'Pending'`,
    [actor?.name || actor?.id || null, target.id]
  );
  await auditLog({
    tenantId: target.tenant_id || null,
    userId: actor?.id,
    userName: actor?.name,
    userRole: actor?.role,
    action: 'PIN_RESET',
    entityType: 'user',
    entityId: target.id,
    details: `PIN / password reset for ${target.name} (${target.role})${mustChange ? '; must change at next login' : ''}`,
    ipAddress
  });
  return { user: target, secret, generated, mustChange: !!mustChange };
}

module.exports = { generateTempPin, pickNewSecret, resetUserSecret, MIN_SECRET };
