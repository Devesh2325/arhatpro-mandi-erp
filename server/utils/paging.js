// Paged lists and date filters shared by the list endpoints.
//
// A list endpoint keeps returning a plain array when called as before. Asked with
// ?paged=1 (or ?limit=N) it returns { items, total, limit, offset, hasMore }, so screens
// can load a season's records a page at a time.
const { cleanDate } = require('./dates');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// { limit, offset } when the caller asked for a page, otherwise null (whole list)
function readPaging(q = {}, { def = 50, max = 500 } = {}) {
  const asked = q.paged === '1' || q.paged === 'true' || (q.limit !== undefined && q.limit !== '');
  if (!asked) return null;
  const limit = Math.min(max, Math.max(1, parseInt(q.limit, 10) || def));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  return { limit, offset };
}

// A 'YYYY-MM-DD' filter date, or null when missing or malformed (never "today" by accident)
function filterDate(value) {
  const s = String(value || '').trim().slice(0, 10);
  return DATE_RE.test(s) && cleanDate(s) === s ? s : null;
}

// Free-text search term, trimmed and capped, lower-cased for LIKE matching
function searchTerm(value) {
  const s = String(value || '').trim().toLowerCase().slice(0, 60);
  return s ? `%${s.replace(/[%_\\]/g, '')}%` : null;
}

// Send a list: the whole array, or one page of it with the total count
// (and any extra totals of the whole filtered list, e.g. { summary })
function sendList(res, paging, items, total, extra = {}) {
  if (!paging) return res.json(items);
  return res.json({
    ...extra,
    items,
    total,
    limit: paging.limit,
    offset: paging.offset,
    hasMore: paging.offset + items.length < total
  });
}

module.exports = { readPaging, filterDate, searchTerm, sendList };
