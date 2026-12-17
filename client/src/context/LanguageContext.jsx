import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { getDictionary, loadDictionary, LANGUAGE_CODES } from '../i18n/dictionaries';

/**
 * Application i18n.
 *
 * All user-facing UI text lives in src/i18n/<lang>.json, grouped by screen
 * ("common", "dashboard", "arrivals", ...). Components never contain literal
 * English or Hindi copy: they call t('namespace.key') and get the text for the
 * active language only. `npm run check:i18n` enforces this.
 *
 *   t('common.save')                               -> "Save" / "सुरक्षित करें"
 *   t('dashboard.trucksLogged', { count: 4 })      -> "4 Trucks Logged" / "4 गाड़ियाँ दर्ज"
 *
 * Values that come from the database in two languages (commodity name_en /
 * name_hi, business titles, expense heads...) are user data, not UI copy; pick
 * between them with localize(englishValue, hindiValue).
 */

const DEFAULT_LANGUAGE = 'en';
const STORAGE_KEY = 'mandi_lang';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', nativeName: 'English', flag: '🇬🇧' },
  { code: 'hi', nativeName: 'हिन्दी', flag: '🇮🇳' }
];

const LanguageContext = createContext(null);

function lookup(dict, key) {
  return key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dict);
}

function interpolate(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match));
}

function initialLanguage() {
  const saved = localStorage.getItem(STORAGE_KEY);
  return LANGUAGE_CODES.includes(saved) ? saved : DEFAULT_LANGUAGE;
}

/** Loads the saved language's text before the first render (main.jsx), so it opens in that language */
export function preloadSavedLanguage() {
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* storage blocked */ }
  return LANGUAGE_CODES.includes(saved) ? loadDictionary(saved).catch(() => null) : Promise.resolve(null);
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(initialLanguage);
  // Counts dictionaries that finished loading, so text re-renders once a language arrives
  const [loadedCount, setLoadedCount] = useState(0);
  // Website text changed by the super admin: { en: { 'landing.key': 'text' }, hi: {...} }.
  // Used before the built-in text; only keys the server allows (landing.*) are ever set.
  const [overrides, setOverrides] = useState({});
  const setContentOverrides = useCallback((content) => {
    const clean = {};
    for (const lang of LANGUAGE_CODES) {
      const texts = content && typeof content[lang] === 'object' ? content[lang] : {};
      clean[lang] = Object.fromEntries(Object.entries(texts).filter(([k, v]) => k.startsWith('landing.') && typeof v === 'string' && v));
    }
    setOverrides(clean);
  }, []);

  // Switches once the language's text has loaded (a moment, the first time)
  const setLanguage = useCallback((lang) => {
    if (!LANGUAGE_CODES.includes(lang)) return;
    localStorage.setItem(STORAGE_KEY, lang);
    loadDictionary(lang)
      .then(() => { setLanguageState(lang); setLoadedCount(n => n + 1); })
      .catch(() => { /* offline: stay in the current language */ });
  }, []);

  // The saved language if main.jsx could not load it before the first render
  useEffect(() => {
    if (getDictionary(language)) return;
    loadDictionary(language).then(() => setLoadedCount(n => n + 1)).catch(() => {});
  }, [language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback((key, vars) => {
    const value = overrides[language]?.[key]
      ?? lookup(getDictionary(language), key)
      ?? overrides[DEFAULT_LANGUAGE]?.[key]
      ?? lookup(getDictionary(DEFAULT_LANGUAGE), key);
    if (typeof value !== 'string') {
      if (import.meta.env.DEV) console.warn(`[i18n] Missing translation key: "${key}"`);
      return key;
    }
    return interpolate(value, vars);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, overrides, loadedCount]);

  const localize = useCallback((englishValue, hindiValue) => {
    if (language === 'hi' && hindiValue) return hindiValue;
    return englishValue || hindiValue || '';
  }, [language]);

  const value = useMemo(() => ({
    language,
    setLanguage,
    t,
    localize,
    setContentOverrides,
    supportedLanguages: SUPPORTED_LANGUAGES
  }), [language, setLanguage, t, localize, setContentOverrides]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
