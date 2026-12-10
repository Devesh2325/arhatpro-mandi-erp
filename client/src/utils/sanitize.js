/**
 * Client-side input & URL sanitization helpers (XSS & form hygiene)
 */

export function sanitizeText(value, maxLength = 500) {
  if (value === null || value === undefined) return '';
  let str = String(value)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<\s*\/?\s*[a-zA-Z!/?][^>]*>/g, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '')
    .trim();
  if (maxLength && str.length > maxLength) {
    str = str.slice(0, maxLength);
  }
  return str;
}

export function sanitizeSafeUrl(value, { allowDataImage = false } = {}) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.replace(/[\x00-\x1F\x7F\s]+/g, '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function isValidPhone(value) {
  if (!value) return false;
  const digits = String(value).replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}
