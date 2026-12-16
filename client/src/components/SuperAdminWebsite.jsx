import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Type, Phone, LayoutTemplate, IndianRupee, Search as SearchIcon, Save, RotateCcw, ExternalLink,
  CheckCircle, AlertTriangle, Eye, EyeOff
} from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useSite, SITE_SECTIONS } from '../context/SiteContext';
import { DEFAULT_SITE_CONTACT } from '../config/site';
import { GST_PCT, formatRupees } from '../constants/plans';
import enText from '../i18n/en.json';
import hiText from '../i18n/hi.json';

const TABS = [
  { id: 'content', icon: Type, label: 'siteEditor.tabText' },
  { id: 'contact', icon: Phone, label: 'siteEditor.tabContact' },
  { id: 'sections', icon: LayoutTemplate, label: 'siteEditor.tabSections' },
  { id: 'pricing', icon: IndianRupee, label: 'siteEditor.tabPricing' },
  { id: 'seo', icon: SearchIcon, label: 'siteEditor.tabSeo' }
];
const PAID_PLANS = ['Starter', 'Pro', 'Enterprise'];
const SEO_FIELDS = [
  { lang: 'en', title: 'title_en', description: 'description_en' },
  { lang: 'hi', title: 'title_hi', description: 'description_hi' }
];

// Every text on the website, in page order: [key, English default, Hindi default]
const TEXT_ROWS = Object.entries(enText.landing || {}).map(([k, en]) => [`landing.${k}`, en, hiText.landing?.[k] || '']);
const varsOf = (text) => [...new Set(String(text).match(/\{\w+\}/g) || [])];

// The public website: on admin.<domain> it is www.<domain>; otherwise this same address
export function publicSiteUrl() {
  const { protocol, hostname, port } = window.location;
  const host = hostname.startsWith('admin.') ? `www.${hostname.slice(6)}` : hostname;
  return `${protocol}//${host}${port ? `:${port}` : ''}/`;
}

// Super admin: everything on the public website that is not code: text (English + Hindi), contact
// details, which sections show, plan prices and the search-engine title / description.
export default function SuperAdminWebsite() {
  const { t } = useLanguage();
  const { reload: reloadSite } = useSite();
  const [tab, setTab] = useState('content');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await api.getAdminSite());
    } catch (err) {
      setError(err.message || t('siteEditor.loadFailed'));
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  // After a save: fresh data here, and the change applied in this browser too
  const afterSave = async () => {
    await load();
    reloadSite();
  };

  const updatedNote = (key) => {
    const u = data?.updated?.[key];
    if (!u?.at) return t('siteEditor.usingDefault');
    return t('siteEditor.lastSaved', { date: new Date(u.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), name: u.by || '—' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 max-w-2xl">{t('siteEditor.intro')}</p>
        <a
          href={publicSiteUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold text-slate-700 shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" /> {t('siteEditor.openWebsite')}
        </a>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TABS.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
              tab === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {t(label)}
          </button>
        ))}
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}
      {!data && !error && <div className="p-10 text-center text-slate-400 text-sm">{t('siteEditor.loading')}</div>}

      {data && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
          {tab === 'content' && <ContentTab saved={data.settings?.content} note={updatedNote('content')} onSaved={afterSave} />}
          {tab === 'contact' && <ContactTab saved={data.settings?.contact} note={updatedNote('contact')} onSaved={afterSave} />}
          {tab === 'sections' && <SectionsTab saved={data.settings?.sections} note={updatedNote('sections')} onSaved={afterSave} />}
          {tab === 'pricing' && <PricingTab saved={data.settings?.pricing} defaults={data.defaults?.pricing} note={updatedNote('pricing')} onSaved={afterSave} />}
          {tab === 'seo' && <SeoTab saved={data.settings?.seo} note={updatedNote('seo')} onSaved={afterSave} />}
        </div>
      )}
    </div>
  );
}

// Save / reset bar shared by every tab
function useSaver(key, onSaved) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const save = async (value) => {
    setBusy(true);
    setMessage(null);
    try {
      await api.saveSiteSetting(key, value);
      setMessage({ type: 'success', text: t('siteEditor.saved') });
      await onSaved();
      return true;
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!window.confirm(t('siteEditor.resetConfirm'))) return false;
    setBusy(true);
    setMessage(null);
    try {
      await api.resetSiteSetting(key);
      setMessage({ type: 'success', text: t('siteEditor.resetDone') });
      await onSaved();
      return true;
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { busy, message, save, reset };
}

function TabFooter({ note, message, busy, dirty, onSave, onReset, canReset = true }) {
  const { t } = useLanguage();
  return (
    <div className="sticky bottom-0 bg-white/95 backdrop-blur border-t border-slate-200 p-4 rounded-b-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="text-[11px] text-slate-500 space-y-1">
        <div>{note}</div>
        {message && (
          <div className={`inline-flex items-center gap-1.5 font-semibold ${message.type === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>
            {message.type === 'success' ? <CheckCircle className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            {message.text}
          </div>
        )}
      </div>
      <div className="flex gap-2 shrink-0">
        {canReset && (
          <button
            type="button"
            onClick={onReset}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {t('siteEditor.resetDefault')}
          </button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={busy || !dirty}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> {busy ? t('siteEditor.saving') : t('siteEditor.save')}
        </button>
      </div>
    </div>
  );
}

const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500 bg-white';

function ContentTab({ saved, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => ({ en: { ...(saved?.en || {}) }, hi: { ...(saved?.hi || {}) } }), [saved]);
  const [draft, setDraft] = useState(initial);
  const [search, setSearch] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const { busy, message, save, reset } = useSaver('content', onSaved);

  useEffect(() => { setDraft(initial); }, [initial]);

  const clean = (d) => ({
    en: Object.fromEntries(Object.entries(d.en).filter(([, v]) => v.trim())),
    hi: Object.fromEntries(Object.entries(d.hi).filter(([, v]) => v.trim()))
  });
  const dirty = JSON.stringify(clean(draft)) !== JSON.stringify(clean(initial));
  const changedCount = new Set([...Object.keys(clean(draft).en), ...Object.keys(clean(draft).hi)]).size;

  const setText = (lang, key, value) => setDraft(prev => ({ ...prev, [lang]: { ...prev[lang], [key]: value } }));
  const resetRow = (key) => setDraft(prev => {
    const en = { ...prev.en }; const hi = { ...prev.hi };
    delete en[key]; delete hi[key];
    return { en, hi };
  });

  const term = search.trim().toLowerCase();
  const rows = TEXT_ROWS.filter(([key, en, hi]) => {
    const changed = (draft.en[key] || '').trim() || (draft.hi[key] || '').trim();
    if (onlyChanged && !changed) return false;
    if (!term) return true;
    return [key, en, hi, draft.en[key] || '', draft.hi[key] || ''].some(s => s.toLowerCase().includes(term));
  });

  return (
    <div>
      <div className="p-4 border-b border-slate-200 space-y-3">
        <p className="text-xs text-slate-500">{t('siteEditor.textHelp')}</p>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <div className="relative flex-1">
            <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('siteEditor.textSearch')}
              className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
            {t('siteEditor.onlyChanged', { count: changedCount })}
          </label>
        </div>
      </div>

      <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
        {rows.length === 0 && <div className="p-8 text-center text-slate-400 text-sm">{t('siteEditor.noTextFound')}</div>}
        {rows.map(([key, enDefault, hiDefault]) => {
          const changed = (draft.en[key] || '').trim() || (draft.hi[key] || '').trim();
          const vars = varsOf(enDefault);
          const long = enDefault.length > 70;
          return (
            <div key={key} className={`p-4 ${changed ? 'bg-indigo-50/40' : ''}`}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 break-words">{enDefault}</div>
                  <div className="text-[10px] text-slate-400 font-mono">{key}</div>
                  {vars.length > 0 && (
                    <div className="text-[10px] text-amber-700 font-semibold mt-0.5">{t('siteEditor.keepVars', { vars: vars.join(' ') })}</div>
                  )}
                </div>
                {changed && (
                  <button type="button" onClick={() => resetRow(key)} className="text-[10px] font-bold text-indigo-600 hover:underline shrink-0">
                    {t('siteEditor.useDefault')}
                  </button>
                )}
              </div>
              <div className="grid md:grid-cols-2 gap-2">
                {[['en', enDefault], ['hi', hiDefault]].map(([lang, def]) => (
                  <label key={lang} className="block">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t(`siteEditor.lang_${lang}`)}</span>
                    <textarea
                      value={draft[lang][key] || ''}
                      onChange={(e) => setText(lang, key, e.target.value)}
                      placeholder={def}
                      rows={long ? 3 : 1}
                      maxLength={2000}
                      className={`${inputCls} resize-y mt-0.5`}
                    />
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <TabFooter
        note={note}
        message={message}
        busy={busy}
        dirty={dirty}
        onSave={() => save(clean(draft))}
        onReset={async () => { if (await reset()) setDraft({ en: {}, hi: {} }); }}
      />
    </div>
  );
}

function ContactTab({ saved, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => ({ ...DEFAULT_SITE_CONTACT, ...(saved || {}) }), [saved]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('contact', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || !saved;

  const field = (name, label, help, props = {}) => (
    <label className="block">
      <span className="text-xs font-bold text-slate-700">{t(label)}</span>
      <input
        value={form[name] || ''}
        onChange={(e) => setForm(prev => ({ ...prev, [name]: e.target.value }))}
        className={`${inputCls} mt-1`}
        {...props}
      />
      {help && <span className="text-[10px] text-slate-500">{t(help)}</span>}
    </label>
  );

  return (
    <div>
      <div className="p-5 space-y-4 max-w-2xl">
        <p className="text-xs text-slate-500">{t('siteEditor.contactHelp')}</p>
        {field('phone', 'siteEditor.phone', null, { type: 'tel', maxLength: 30 })}
        {field('whatsapp', 'siteEditor.whatsapp', 'siteEditor.whatsappHelp', { inputMode: 'numeric', maxLength: 20 })}
        {field('email', 'siteEditor.email', null, { type: 'email', maxLength: 254 })}
        <label className="block">
          <span className="text-xs font-bold text-slate-700">{t('siteEditor.address')}</span>
          <textarea
            value={form.address || ''}
            onChange={(e) => setForm(prev => ({ ...prev, address: e.target.value }))}
            rows={2}
            maxLength={300}
            className={`${inputCls} mt-1 resize-y`}
          />
        </label>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={() => save(form)} onReset={reset} canReset={!!saved} />
    </div>
  );
}

function SectionsTab({ saved, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => Object.fromEntries(SITE_SECTIONS.map(id => [id, saved ? saved[id] !== false : true])), [saved]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('sections', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  return (
    <div>
      <div className="p-5 space-y-2 max-w-2xl">
        <p className="text-xs text-slate-500 mb-3">{t('siteEditor.sectionsHelp')}</p>
        {SITE_SECTIONS.map(id => (
          <button
            key={id}
            type="button"
            onClick={() => setForm(prev => ({ ...prev, [id]: !prev[id] }))}
            className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors ${
              form[id] ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div>
              <div className="text-sm font-bold text-slate-900">{t(`siteEditor.section_${id}`)}</div>
              <div className="text-[11px] text-slate-500">{t(`siteEditor.sectionHelp_${id}`)}</div>
            </div>
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black shrink-0 ${
              form[id] ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'
            }`}>
              {form[id] ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {form[id] ? t('siteEditor.shown') : t('siteEditor.hidden')}
            </span>
          </button>
        ))}
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={() => save(form)} onReset={reset} canReset={!!saved} />
    </div>
  );
}

function PricingTab({ saved, defaults, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => Object.fromEntries(PAID_PLANS.map(p => [p, {
    monthly: String((saved?.[p] || defaults?.[p])?.monthly ?? ''),
    annual: String((saved?.[p] || defaults?.[p])?.annual ?? '')
  }])), [saved, defaults]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('pricing', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const setPrice = (plan, cycle, value) => setForm(prev => ({ ...prev, [plan]: { ...prev[plan], [cycle]: value.replace(/\D/g, '').slice(0, 8) } }));
  const withGst = (v) => formatRupees(Math.round(Number(v || 0) * (100 + GST_PCT) / 100));

  const submit = () => {
    if (!window.confirm(t('siteEditor.pricingConfirm'))) return;
    save(Object.fromEntries(PAID_PLANS.map(p => [p, { monthly: Number(form[p].monthly), annual: Number(form[p].annual) }])));
  };

  return (
    <div>
      <div className="p-5 space-y-4">
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex gap-2 max-w-3xl">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('siteEditor.pricingHelp', { gst: GST_PCT })}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full max-w-3xl text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="text-left py-2 pr-3">{t('siteEditor.plan')}</th>
                <th className="text-left py-2 pr-3">{t('siteEditor.monthlyPrice')}</th>
                <th className="text-left py-2 pr-3">{t('siteEditor.annualPrice')}</th>
                <th className="text-left py-2">{t('siteEditor.default')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PAID_PLANS.map(p => (
                <tr key={p}>
                  <td className="py-3 pr-3 font-bold text-slate-900">{t(`plans.${p.toLowerCase()}`)}</td>
                  {['monthly', 'annual'].map(cycle => (
                    <td key={cycle} className="py-3 pr-3">
                      <div className="flex items-center gap-1">
                        <span className="text-slate-500">₹</span>
                        <input
                          value={form[p][cycle]}
                          onChange={(e) => setPrice(p, cycle, e.target.value)}
                          inputMode="numeric"
                          aria-label={`${t(`plans.${p.toLowerCase()}`)} ${t(cycle === 'monthly' ? 'siteEditor.monthlyPrice' : 'siteEditor.annualPrice')}`}
                          className="w-28 px-2 py-1.5 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{t('siteEditor.withGst', { amount: withGst(form[p][cycle]) })}</div>
                    </td>
                  ))}
                  <td className="py-3 text-slate-500">
                    {formatRupees(defaults?.[p]?.monthly || 0)} / {formatRupees(defaults?.[p]?.annual || 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={submit} onReset={reset} canReset={!!saved} />
    </div>
  );
}

function SeoTab({ saved, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => ({
    title_en: saved?.title_en || '', title_hi: saved?.title_hi || '',
    description_en: saved?.description_en || '', description_hi: saved?.description_hi || ''
  }), [saved]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('seo', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const set = (name) => (e) => setForm(prev => ({ ...prev, [name]: e.target.value }));

  return (
    <div>
      <div className="p-5 space-y-4 max-w-3xl">
        <p className="text-xs text-slate-500">{t('siteEditor.seoHelp')}</p>
        <div className="grid md:grid-cols-2 gap-4">
          {SEO_FIELDS.map(({ lang, title, description }) => (
            <div key={lang} className="space-y-3">
              <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t(`siteEditor.lang_${lang}`)}</div>
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('siteEditor.seoTitle')}</span>
                <input value={form[title]} onChange={set(title)} maxLength={120} className={`${inputCls} mt-1`} />
                <span className="text-[10px] text-slate-400">{form[title].length}/120</span>
              </label>
              <label className="block">
                <span className="text-xs font-bold text-slate-700">{t('siteEditor.seoDescription')}</span>
                <textarea value={form[description]} onChange={set(description)} maxLength={300} rows={3} className={`${inputCls} mt-1 resize-y`} />
                <span className="text-[10px] text-slate-400">{form[description].length}/300</span>
              </label>
            </div>
          ))}
        </div>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={() => save(form)} onReset={reset} canReset={!!saved} />
    </div>
  );
}
