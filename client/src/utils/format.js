// Indian rupee amount with Indian digit grouping, e.g. ₹2,09,900. Rounds to whole rupees
// unless decimals are asked for.
export const formatRupees = (amount, decimals = 0) =>
  `₹${(Number(amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

// A number with Indian digit grouping (2,09,900); nothing for a missing value
export const formatIndian = (value) => (value == null ? '' : Number(value).toLocaleString('en-IN'));

// 'YYYY-MM-DD' in India Standard Time, `offsetDays` from today. Use this for business
// dates: toISOString() is UTC, so before 5:30 AM IST it gives yesterday's date.
// Keep in step with server/utils/dates.js (todayIST).
export const todayIST = (offsetDays = 0) =>
  new Date(Date.now() + 330 * 60000 + offsetDays * 86400000).toISOString().slice(0, 10);

// 'YYYY-MM-DD' (IST) for a given Date
export const dateIST = (date) =>
  new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10);
