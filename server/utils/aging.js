// Buyer udhaar ageing and statutory interest, worked out from the dates of the
// bills that are still unpaid, instead of a stored day counter.
//
// Payments clear the oldest bills first (FIFO). So the part of the outstanding
// balance that is still unpaid belongs to the NEWEST bills: walk the bills from
// newest to oldest and assign the outstanding amount to them until it runs out.
// Any outstanding left over (opening balances, imported balances, old manual
// adjustments without a bill) keeps the account's stored overdue_days.
const { daysBetween, toDateStr } = require('./dates');
const { overdueInterest } = require('./rates');

/**
 * @param outstanding          current outstanding_udhaar of the account
 * @param bills                [{ date: 'YYYY-MM-DD', amount }] credit bills of the account
 * @param today                'YYYY-MM-DD' (IST)
 * @param rates                tenantRates(tenant)
 * @param fallbackOverdueDays  stored overdue_days, used for outstanding not covered by bills
 * @returns { overdueDays, interest, oldestUnpaidDate, unpaid: [{ date, days, amount }] }
 */
function computeAging({ outstanding, bills = [], today, rates, fallbackOverdueDays = 0 }) {
  let remaining = Math.max(0, Number(outstanding) || 0);
  const unpaid = [];

  const sorted = bills
    .map(b => ({ date: toDateStr(b && b.date), amount: Number(b && b.amount) || 0 }))
    .filter(b => b.date && b.amount > 0)
    .sort((a, b) => b.date.localeCompare(a.date)); // newest first

  for (const bill of sorted) {
    if (remaining <= 0.005) break;
    const take = Math.min(remaining, bill.amount);
    const days = Math.max(0, daysBetween(bill.date, today));
    unpaid.push({ date: bill.date, days, amount: take });
    remaining -= take;
  }
  if (remaining > 0.5) {
    unpaid.push({ date: null, days: Math.max(0, parseInt(fallbackOverdueDays, 10) || 0), amount: remaining });
  }

  const overdueDays = unpaid.reduce((max, u) => Math.max(max, u.days), 0);
  const interest = unpaid.reduce((sum, u) => sum + overdueInterest(u.amount, u.days, rates), 0);
  const dated = unpaid.filter(u => u.date);
  const oldestUnpaidDate = dated.length ? dated[dated.length - 1].date : null;

  return { overdueDays, interest, oldestUnpaidDate, unpaid };
}

module.exports = { computeAging };
