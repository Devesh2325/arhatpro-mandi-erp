// Business dates and times in India Standard Time (UTC+05:30).
// Mandi work starts before dawn; the server may run in UTC (Vercel), so
// `new Date().toISOString()` would file a 4 AM entry under the previous day.
// Keep in step with client/src/utils/format.js (todayIST).

const IST_OFFSET_MS = 330 * 60 * 1000;

// A Date whose UTC fields read as the current IST wall-clock time
const istShifted = (date = new Date()) => new Date(date.getTime() + IST_OFFSET_MS);

// 'YYYY-MM-DD' for today in IST
function todayIST(date = new Date()) {
  return istShifted(date).toISOString().slice(0, 10);
}

// 'HH:MM:SS' for now in IST
function nowTimeIST(date = new Date()) {
  return istShifted(date).toISOString().slice(11, 19);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// A valid 'YYYY-MM-DD' business date from user input, or today (IST) when missing or malformed
function cleanDate(value) {
  const s = String(value || '').trim().slice(0, 10);
  if (DATE_RE.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    // Round-trip check rejects dates JS would roll over, e.g. 2026-02-30 -> 2026-03-02
    if (!isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s) return s;
  }
  return todayIST();
}

// 'YYYY-MM-DD' from a DATE column value. SQLite returns text; the pg driver returns a
// JS Date at local midnight, so read its local fields rather than toISOString().
function toDateStr(value) {
  if (!value) return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value).slice(0, 10);
}

// Whole days from date `from` to date `to` ('YYYY-MM-DD' strings or DATE column values)
function daysBetween(from, to) {
  const a = new Date(`${toDateStr(from)}T00:00:00Z`).getTime();
  const b = new Date(`${toDateStr(to)}T00:00:00Z`).getTime();
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

module.exports = { todayIST, nowTimeIST, cleanDate, toDateStr, daysBetween };
