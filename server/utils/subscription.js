const { queryOne, run } = require('../database/db');

const toDateStr = (d) => d.toISOString().split('T')[0];

// Puts an agency on `quote.plan` for `quote.durationDays`.
// Renewing the same plan before it runs out adds the days on top of the
// remaining validity, so paying early never loses days.
// Call inside withTransaction when it is part of a larger write.
async function applySubscription(tenantId, quote, { paymentMethod = 'UPI', amountPaid = quote.total } = {}) {
  const existing = await queryOne(`SELECT id, plan, valid_until, status FROM subscriptions WHERE tenant_id = ?`, [tenantId]);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  let start = today;
  if (existing && existing.plan === quote.plan && existing.valid_until) {
    const current = new Date(existing.valid_until);
    if (!isNaN(current.getTime()) && current > today) start = current;
  }
  const validUntil = new Date(start);
  validUntil.setUTCDate(validUntil.getUTCDate() + quote.durationDays);
  const validUntilStr = toDateStr(validUntil);

  if (existing) {
    await run(
      `UPDATE subscriptions SET plan = ?, status = 'Active', valid_until = ?, price = ?, billing_cycle = ?, amount_paid = ?, payment_method = ?
       WHERE tenant_id = ?`,
      [quote.plan, validUntilStr, quote.base, quote.billingCycle, amountPaid, paymentMethod, tenantId]
    );
  } else {
    await run(
      `INSERT INTO subscriptions (id, tenant_id, plan, status, valid_until, price, billing_cycle, amount_paid, payment_method)
       VALUES (?, ?, ?, 'Active', ?, ?, ?, ?, ?)`,
      ['SUB-' + Date.now() + Math.floor(Math.random() * 1000), tenantId, quote.plan, validUntilStr, quote.base, quote.billingCycle, amountPaid, paymentMethod]
    );
  }
  return validUntilStr;
}

module.exports = { applySubscription };
