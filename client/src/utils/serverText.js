import { getDictionary } from '../i18n/dictionaries';

/**
 * Translates a message the server sent (an error, or a success "message") into
 * the language the user picked.
 *
 * The server always answers in English. Every message a user can see is listed
 * in the i18n files under "serverMsg", with {name} where the server puts in a
 * value ("Payment of ₹{amount} to {name} recorded."). A message is matched
 * against the English list; the values are taken from it and put into the
 * translation. A message that isn't listed is shown as it came.
 */

const STORAGE_KEY = 'mandi_lang';

let matchers = null;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildMatchers() {
  matchers = Object.entries(getDictionary('en').serverMsg || {})
    .map(([key, text]) => {
      const names = [];
      const pattern = text
        .split(/(\{\w+\})/)
        .map((part) => {
          const m = /^\{(\w+)\}$/.exec(part);
          if (m) {
            names.push(m[1]);
            return '([\\s\\S]+?)';
          }
          return escapeRegExp(part);
        })
        .join('');
      return { key, names, re: new RegExp(`^${pattern}$`), literal: text.replace(/\{\w+\}/g, '').length };
    })
    // The most specific pattern (most fixed text) wins
    .sort((a, b) => b.literal - a.literal);
}

function currentLanguage() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function translateServerText(text, language = currentLanguage()) {
  if (typeof text !== 'string' || !text) return text;
  // (a language still loading shows the English message)
  const dict = getDictionary(language);
  if (!language || language === 'en' || !dict?.serverMsg) return text;
  if (!matchers) buildMatchers();
  const trimmed = text.trim();
  for (const m of matchers) {
    const hit = m.re.exec(trimmed);
    if (!hit) continue;
    const target = dict.serverMsg[m.key];
    if (typeof target !== 'string' || !target) return text;
    const vars = {};
    m.names.forEach((name, i) => { vars[name] = hit[i + 1]; });
    return target.replace(/\{(\w+)\}/g, (s, name) => (vars[name] !== undefined ? vars[name] : s));
  }
  return text;
}
