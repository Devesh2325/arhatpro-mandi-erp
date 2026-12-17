// UI text per language. English is always loaded: it is the fallback for any missing key and
// the server's messages are matched against it. Other languages load only when picked, so a
// reader downloads just the text they use (main.jsx loads the saved language before the first
// render, so there is no flash of English).
import en from './en.json';

const loaded = { en };
const loaders = {
  hi: () => import('./hi.json').then(m => m.default || m)
};

export const LANGUAGE_CODES = ['en', ...Object.keys(loaders)];

/** The dictionary if it is loaded, else null */
export function getDictionary(lang) {
  return loaded[lang] || null;
}

/** Loads a language's dictionary once; resolves to it (null for an unknown language) */
export async function loadDictionary(lang) {
  if (loaded[lang]) return loaded[lang];
  if (!loaders[lang]) return null;
  loaded[lang] = await loaders[lang]();
  return loaded[lang];
}
