import React, { useEffect, useState } from 'react';
import { ArrowRight, ScrollText } from 'lucide-react';
import { api } from '../api';
import { useLanguage, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import Markdown from '../utils/markdown';

// Public legal pages. The text is set in Super Admin → Business & payments → Legal pages.
export const LEGAL_PAGES = [
  { id: 'terms', path: '/terms', title: 'legal.termsTitle' },
  { id: 'privacy', path: '/privacy', title: 'legal.privacyTitle' },
  { id: 'refund', path: '/refund-policy', title: 'legal.refundTitle' }
];

const pageFromPath = (path = window.location.pathname) => {
  const p = String(path).toLowerCase().replace(/\/+$/, '');
  return LEGAL_PAGES.find((page) => page.path === p) || null;
};

export const isLegalPath = (path = window.location.pathname) => Boolean(pageFromPath(path));

const formatDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

// Links to the three pages, for footers
export function LegalLinks({ className = '' }) {
  const { t } = useLanguage();
  return (
    <nav aria-label={t('legal.navLabel')} className={`flex flex-wrap gap-x-4 gap-y-1 ${className}`}>
      {LEGAL_PAGES.map((page) => (
        <a key={page.id} href={page.path} className="hover:text-emerald-800 hover:underline">{t(page.title)}</a>
      ))}
    </nav>
  );
}

export default function LegalPage() {
  const { t, language, setLanguage } = useLanguage();
  const page = pageFromPath();
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    if (!page) return undefined;
    let alive = true;
    setState('loading');
    api.getLegalPage(page.id, language)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setState('ready');
      })
      .catch(() => { if (alive) setState('error'); });
    document.title = `${t(page.title)} | ${t('landing.arhatpro')}`;
    return () => { alive = false; };
  }, [page?.id, language, t]);

  return (
    <div className="min-h-screen bg-[#fbf9f4] text-stone-800 flex flex-col">
      <header className="border-b border-stone-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-md bg-emerald-800 text-white flex items-center justify-center shrink-0" aria-hidden="true"><ScrollText className="w-5 h-5" /></span>
            <span className="font-semibold text-lg text-stone-900 truncate">{t('landing.arhatpro')}</span>
          </a>
          <div className="flex items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-white border border-stone-300 rounded-md px-2 py-1.5 text-sm text-stone-700 focus:outline-none focus:ring-2 focus:ring-emerald-700"
              aria-label={t('landing.selectLanguage')}
            >
              {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.nativeName}</option>)}
            </select>
            <a href="/" className="hidden sm:inline-flex items-center gap-1 px-3.5 py-2 rounded-md bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold">
              {t('blog.tryFree')} <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {page && (
          <article className="space-y-5">
            <header className="space-y-2">
              <h1 className="font-serif text-3xl sm:text-4xl text-stone-900 leading-tight">{t(page.title)}</h1>
              {data?.updatedAt && <p className="text-xs text-stone-500">{t('legal.lastUpdated', { date: formatDate(data.updatedAt) })}</p>}
            </header>
            {state === 'loading' && <div className="text-center text-stone-400 text-sm py-16">{t('blog.loading')}</div>}
            {state === 'error' && <div className="text-center text-stone-500 text-sm py-16">{t('legal.loadError')}</div>}
            {state === 'ready' && data && (
              <>
                {data.fallback && <p className="text-sm text-stone-500 italic">{t('legal.englishOnly')}</p>}
                <div className="bg-white rounded-md border border-stone-200 p-5 sm:p-8">
                  <Markdown source={data.body} />
                </div>
              </>
            )}
          </article>
        )}
      </main>

      <footer className="border-t border-stone-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 text-xs text-stone-500 flex flex-col sm:flex-row justify-between gap-3">
          <span>{t('landing.copyright', { year: new Date().getFullYear() })}</span>
          <LegalLinks />
          <a href="/" className="font-semibold text-emerald-800 hover:underline">{t('blog.backToSite')}</a>
        </div>
      </footer>
    </div>
  );
}
