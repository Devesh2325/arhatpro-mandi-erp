import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ListChecks, Building, Gauge, CreditCard, Mail, ScrollText, Receipt, Server, CheckCircle, AlertTriangle,
  ExternalLink, Download, Trash2, Play, RefreshCw, KeyRound, Send, Copy, FileText
} from 'lucide-react';
import { api, downloadFile } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useSite } from '../context/SiteContext';
import { formatRupees } from '../constants/plans';
import { useSaver, TabFooter, inputCls, publicSiteUrl } from './SuperAdminWebsite';
import InvoiceModal from './InvoiceModal';

const TABS = [
  { id: 'checklist', icon: ListChecks, label: 'bizAdmin.tabChecklist' },
  { id: 'business', icon: Building, label: 'bizAdmin.tabBusiness' },
  { id: 'plans', icon: Gauge, label: 'bizAdmin.tabPlans' },
  { id: 'razorpay', icon: CreditCard, label: 'bizAdmin.tabRazorpay' },
  { id: 'email', icon: Mail, label: 'bizAdmin.tabEmail' },
  { id: 'legal', icon: ScrollText, label: 'bizAdmin.tabLegal' },
  { id: 'payments', icon: Receipt, label: 'bizAdmin.tabPayments' },
  { id: 'system', icon: Server, label: 'bizAdmin.tabSystem' }
];
const ALL_PLANS = ['Free', 'Starter', 'Pro', 'Enterprise'];
const LEGAL_PAGES = [
  { id: 'terms', path: 'terms', title: 'legal.termsTitle' },
  { id: 'privacy', path: 'privacy', title: 'legal.privacyTitle' },
  { id: 'refund', path: 'refund-policy', title: 'legal.refundTitle' }
];
// Format examples (codes, the same in every language)
const GSTIN_EXAMPLE = '09ABCDE1234F1Z5'; // i18n-ignore
const PAN_EXAMPLE = 'ABCDE1234F'; // i18n-ignore
const PLACEHOLDERS = ['legalName', 'address', 'city', 'email', 'phone', 'grievanceName', 'grievanceEmail', 'trialDays', 'brand'];

const when = (iso) => {
  if (!iso) return '';
  const d = new Date(String(iso).includes('T') || /[zZ]$/.test(String(iso)) ? iso : String(iso).replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

function Notice({ type = 'info', children }) {
  const cls = type === 'warn'
    ? 'bg-amber-50 border-amber-200 text-amber-900'
    : type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800'
      : type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
        : 'bg-slate-50 border-slate-200 text-slate-700';
  const Icon = type === 'ok' ? CheckCircle : AlertTriangle;
  return (
    <div className={`p-3 rounded-xl border text-xs flex gap-2 max-w-3xl ${cls}`}>
      {type !== 'info' && <Icon className="w-4 h-4 shrink-0 mt-0.5" />}
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function Field({ label, help, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-bold text-slate-700">{label}</span>
      {children}
      {help && <span className="block text-[10px] text-slate-500">{help}</span>}
    </label>
  );
}

// Super admin: everything needed to take money and run the business without code changes:
// business & GST details, plan limits, Razorpay and email keys, legal pages, payments, errors and backups.
export default function SuperAdminBusiness() {
  const { t } = useLanguage();
  const { reload: reloadSite } = useSite();
  const [tab, setTab] = useState('checklist');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await api.getAdminBusiness());
    } catch (err) {
      setError(err.message || t('bizAdmin.loadFailed'));
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const afterSave = async () => {
    await load();
    reloadSite();
  };

  const updatedNote = (key) => {
    const u = data?.updated?.[key];
    if (!u?.at) return t('siteEditor.usingDefault');
    return t('siteEditor.lastSaved', { date: when(u.at), name: u.by || '—' });
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500 max-w-2xl">{t('bizAdmin.intro')}</p>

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
          {tab === 'checklist' && <ChecklistTab data={data} goTo={setTab} />}
          {tab === 'business' && <BusinessTab saved={data.settings.business} defaults={data.defaults.business} states={data.states} note={updatedNote('business')} onSaved={afterSave} />}
          {tab === 'plans' && <PlansTab saved={data.settings.plans} defaults={data.defaults.plans} note={updatedNote('plans')} onSaved={afterSave} />}
          {tab === 'razorpay' && <RazorpayTab data={data} onChanged={load} />}
          {tab === 'email' && <EmailTab data={data} onChanged={load} />}
          {tab === 'legal' && <LegalTab saved={data.settings.legal} defaults={data.defaults.legal} note={updatedNote('legal')} onSaved={afterSave} />}
          {tab === 'payments' && <PaymentsTab />}
          {tab === 'system' && <SystemTab data={data} onChanged={load} />}
        </div>
      )}
    </div>
  );
}

// ---------- Go-live checklist ----------

function ChecklistTab({ data, goTo }) {
  const { t } = useLanguage();
  const b = data.settings.business;
  const s = data.secrets;
  const items = [
    {
      ok: Boolean(b?.legalName && b?.address),
      title: 'bizAdmin.chkBusiness', okText: 'bizAdmin.chkBusinessOk', todo: 'bizAdmin.chkBusinessTodo', tab: 'business'
    },
    {
      ok: Boolean(b),
      title: 'bizAdmin.chkGst',
      okText: data.inUse.gstPct > 0 ? 'bizAdmin.chkGstOn' : 'bizAdmin.chkGstOff',
      todo: 'bizAdmin.chkGstTodo',
      vars: { pct: data.inUse.gstPct },
      tab: 'business'
    },
    {
      ok: data.razorpay.enabled && !data.razorpay.testMode,
      warn: data.razorpay.enabled && data.razorpay.testMode,
      title: 'bizAdmin.chkRazorpay',
      okText: 'bizAdmin.chkRazorpayLive',
      todo: data.razorpay.enabled ? 'bizAdmin.chkRazorpayTest' : 'bizAdmin.chkRazorpayTodo',
      tab: 'razorpay'
    },
    { ok: data.razorpay.webhook, title: 'bizAdmin.chkWebhook', okText: 'bizAdmin.chkWebhookOk', todo: 'bizAdmin.chkWebhookTodo', tab: 'razorpay' },
    {
      ok: data.email.configured && data.email.provider !== 'log',
      title: 'bizAdmin.chkEmail', okText: 'bizAdmin.chkEmailOk', todo: 'bizAdmin.chkEmailTodo', tab: 'email'
    },
    { ok: s.alert_email.set, title: 'bizAdmin.chkAlert', okText: 'bizAdmin.chkAlertOk', todo: 'bizAdmin.chkAlertTodo', tab: 'email' },
    {
      ok: Boolean(b?.legalName && b?.address && (b?.grievanceEmail || data.settings.contact?.email)),
      title: 'bizAdmin.chkLegal', okText: 'bizAdmin.chkLegalOk', todo: 'bizAdmin.chkLegalTodo', tab: 'legal'
    },
    { ok: data.daily.configured, title: 'bizAdmin.chkDaily', okText: 'bizAdmin.chkDailyOk', todo: 'bizAdmin.chkDailyTodo', tab: 'system' },
    {
      ok: data.errors24h === 0,
      title: 'bizAdmin.chkErrors', okText: 'bizAdmin.chkErrorsOk', todo: 'bizAdmin.chkErrorsTodo', vars: { n: data.errors24h }, tab: 'system'
    }
  ];
  const done = items.filter((i) => i.ok).length;

  return (
    <div className="p-5 space-y-4">
      <div className="text-sm font-bold text-slate-900">{t('bizAdmin.chkProgress', { done, total: items.length })}</div>
      <ul className="divide-y divide-slate-100 max-w-3xl">
        {items.map((item) => (
          <li key={item.title} className="py-3 flex items-start gap-3">
            {item.ok
              ? <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
              : <AlertTriangle className={`w-5 h-5 shrink-0 ${item.warn ? 'text-amber-500' : 'text-rose-500'}`} />}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-slate-900">{t(item.title)}</div>
              <div className="text-[11px] text-slate-600">{t(item.ok ? item.okText : item.todo, item.vars || {})}</div>
            </div>
            <button type="button" onClick={() => goTo(item.tab)} className="text-[11px] font-bold text-emerald-700 hover:underline shrink-0">
              {t('bizAdmin.open')}
            </button>
          </li>
        ))}
      </ul>
      <Notice type="info">
        <div className="font-bold">{t('bizAdmin.outsideTitle')}</div>
        <ul className="list-disc pl-4 space-y-0.5">
          <li>{t('bizAdmin.outsideVercel')}</li>
          <li>{t('bizAdmin.outsideSupabase')}</li>
          <li>{t('bizAdmin.outsideKyc')}</li>
          <li>{t('bizAdmin.outsideCron')}</li>
          <li>{t('bizAdmin.outsideLawyer')}</li>
        </ul>
      </Notice>
    </div>
  );
}

// ---------- Business & GST ----------

function BusinessTab({ saved, defaults, states, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => {
    const v = { ...defaults, ...(saved || {}) };
    return {
      legalName: v.legalName || '', address: v.address || '', gstRegistered: v.gstRegistered !== false,
      gstin: v.gstin || '', stateCode: v.stateCode || '', pan: v.pan || '', sac: v.sac || '',
      gstPct: String(v.gstPct ?? 18), invoicePrefix: v.invoicePrefix || 'AP',
      grievanceName: v.grievanceName || '', grievanceEmail: v.grievanceEmail || ''
    };
  }, [saved, defaults]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('business', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }));
  const stateFromGstin = /^\d{2}/.test(form.gstin) ? form.gstin.slice(0, 2) : '';

  const submit = () => save({ ...form, gstPct: Number(form.gstPct) });

  return (
    <div>
      <div className="p-5 space-y-4 max-w-3xl">
        {!saved && <Notice type="warn">{t('bizAdmin.bizNotSaved')}</Notice>}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label={t('bizAdmin.legalName')} help={t('bizAdmin.legalNameHelp')}>
            <input value={form.legalName} onChange={set('legalName')} className={inputCls} maxLength={150} />
          </Field>
          <Field label={t('bizAdmin.invoicePrefix')} help={t('bizAdmin.invoicePrefixHelp')}>
            <input value={form.invoicePrefix} onChange={(e) => setForm((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) }))} className={`${inputCls} font-mono`} />
          </Field>
        </div>
        <Field label={t('bizAdmin.address')} help={t('bizAdmin.addressHelp')}>
          <textarea value={form.address} onChange={set('address')} rows={3} className={inputCls} maxLength={400} />
        </Field>

        <div className="p-4 rounded-xl border border-slate-200 space-y-3">
          <div className="text-xs font-bold text-slate-900">{t('bizAdmin.gstHead')}</div>
          <div className="flex flex-wrap gap-2">
            {[true, false].map((v) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => setForm((p) => ({ ...p, gstRegistered: v }))}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${form.gstRegistered === v ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-700 border-slate-300'}`}
              >
                {t(v ? 'bizAdmin.gstYes' : 'bizAdmin.gstNo')}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-600">{t(form.gstRegistered ? 'bizAdmin.gstYesHelp' : 'bizAdmin.gstNoHelp')}</p>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label={t('bizAdmin.gstin')}>
              <input value={form.gstin} onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 15) }))} className={`${inputCls} font-mono`} placeholder={GSTIN_EXAMPLE} />
            </Field>
            {form.gstRegistered && (
              <Field label={t('bizAdmin.gstPct')}>
                <input value={form.gstPct} onChange={(e) => setForm((p) => ({ ...p, gstPct: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) }))} inputMode="decimal" className={inputCls} />
              </Field>
            )}
            <Field label={t('bizAdmin.state')} help={stateFromGstin ? t('bizAdmin.stateFromGstin') : null}>
              <select value={stateFromGstin || form.stateCode} onChange={set('stateCode')} disabled={Boolean(stateFromGstin)} className={inputCls}>
                <option value="">{t('bizAdmin.chooseState')}</option>
                {Object.entries(states || {}).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
              </select>
            </Field>
            <Field label={t('bizAdmin.pan')}>
              <input value={form.pan} onChange={(e) => setForm((p) => ({ ...p, pan: e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 10) }))} className={`${inputCls} font-mono`} placeholder={PAN_EXAMPLE} />
            </Field>
            <Field label={t('bizAdmin.sac')} help={t('bizAdmin.sacHelp')}>
              <input value={form.sac} onChange={(e) => setForm((p) => ({ ...p, sac: e.target.value.replace(/\D/g, '').slice(0, 8) }))} inputMode="numeric" className={`${inputCls} font-mono`} />
            </Field>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 space-y-3">
          <div className="text-xs font-bold text-slate-900">{t('bizAdmin.grievanceHead')}</div>
          <p className="text-[11px] text-slate-600">{t('bizAdmin.grievanceHelp')}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label={t('bizAdmin.grievanceName')}>
              <input value={form.grievanceName} onChange={set('grievanceName')} className={inputCls} maxLength={100} />
            </Field>
            <Field label={t('bizAdmin.grievanceEmail')}>
              <input type="email" value={form.grievanceEmail} onChange={set('grievanceEmail')} className={inputCls} maxLength={254} />
            </Field>
          </div>
        </div>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty || !saved} onSave={submit} onReset={reset} canReset={!!saved} />
    </div>
  );
}

// ---------- Plans & limits ----------

function PlansTab({ saved, defaults, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => {
    const v = saved || defaults;
    return {
      trialDays: String(v.trialDays),
      limits: Object.fromEntries(ALL_PLANS.map((p) => [p, {
        users: String(v.limits[p]?.users ?? ''),
        consignmentsPerMonth: v.limits[p]?.consignmentsPerMonth == null ? '' : String(v.limits[p].consignmentsPerMonth)
      }]))
    };
  }, [saved, defaults]);
  const [form, setForm] = useState(initial);
  const { busy, message, save, reset } = useSaver('plans', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const digits = (v, n) => v.replace(/\D/g, '').slice(0, n);
  const setLimit = (plan, key, value) => setForm((prev) => ({ ...prev, limits: { ...prev.limits, [plan]: { ...prev.limits[plan], [key]: value } } }));

  const submit = () => {
    if (!window.confirm(t('bizAdmin.plansConfirm'))) return;
    save({
      trialDays: Number(form.trialDays),
      limits: Object.fromEntries(ALL_PLANS.map((p) => [p, {
        users: Number(form.limits[p].users),
        consignmentsPerMonth: form.limits[p].consignmentsPerMonth === '' ? null : Number(form.limits[p].consignmentsPerMonth)
      }]))
    });
  };

  return (
    <div>
      <div className="p-5 space-y-4">
        <Notice type="info">{t('bizAdmin.plansHelp')}</Notice>
        <div className="max-w-xs">
          <Field label={t('bizAdmin.trialDays')} help={t('bizAdmin.trialDaysHelp', { n: defaults.trialDays })}>
            <input value={form.trialDays} onChange={(e) => setForm((p) => ({ ...p, trialDays: digits(e.target.value, 2) }))} inputMode="numeric" className={inputCls} />
          </Field>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full max-w-3xl text-xs">
            <thead className="text-[10px] text-slate-500">
              <tr>
                <th className="text-left py-2 pr-3">{t('siteEditor.plan')}</th>
                <th className="text-left py-2 pr-3">{t('bizAdmin.limitUsers')}</th>
                <th className="text-left py-2 pr-3">{t('bizAdmin.limitEntries')}</th>
                <th className="text-left py-2">{t('bizAdmin.builtInCol')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ALL_PLANS.map((p) => (
                <tr key={p}>
                  <td className="py-3 pr-3 font-bold text-slate-900">{t(`plans.${p.toLowerCase()}`)}</td>
                  <td className="py-3 pr-3">
                    <input value={form.limits[p].users} onChange={(e) => setLimit(p, 'users', digits(e.target.value, 4))} inputMode="numeric" aria-label={`${p} ${t('bizAdmin.limitUsers')}`} className="w-24 px-2 py-1.5 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500" />
                  </td>
                  <td className="py-3 pr-3">
                    <input value={form.limits[p].consignmentsPerMonth} onChange={(e) => setLimit(p, 'consignmentsPerMonth', digits(e.target.value, 7))} inputMode="numeric" placeholder={t('bizAdmin.unlimited')} aria-label={`${p} ${t('bizAdmin.limitEntries')}`} className="w-28 px-2 py-1.5 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500" />
                  </td>
                  <td className="py-3 text-slate-500">
                    {defaults.limits[p].users} · {defaults.limits[p].consignmentsPerMonth == null ? t('bizAdmin.unlimited') : defaults.limits[p].consignmentsPerMonth}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500 max-w-3xl">{t('bizAdmin.plansNoteExisting')}</p>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={submit} onReset={reset} canReset={!!saved} />
    </div>
  );
}

// ---------- Keys (Razorpay, email) ----------

function KeysForm({ names, data, onChanged, extra }) {
  const { t } = useLanguage();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const typed = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()));
  const dirty = Object.keys(typed).length > 0;

  const send = async (payload, okText) => {
    setBusy(true);
    setMessage(null);
    try {
      await api.saveSecrets(payload);
      setValues({});
      setMessage({ type: 'success', text: okText });
      await onChanged();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const remove = (name) => {
    if (!window.confirm(t('bizAdmin.removeKeyConfirm'))) return;
    send({ [name]: '' }, t('bizAdmin.keyRemoved'));
  };

  return (
    <div className="space-y-3">
      {!data.encryptionReady && <Notice type="error">{t('bizAdmin.noServerSecret')}</Notice>}
      {names.map((name) => {
        const st = data.secrets[name];
        return (
          <div key={name} className="p-3 rounded-xl border border-slate-200 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                {st.secret && <KeyRound className="w-3.5 h-3.5 text-slate-400" />} {t(`bizAdmin.key_${name}`)}
              </span>
              <span className="text-[10px] font-semibold text-slate-500">
                {st.set
                  ? <>{t(st.source === 'app' ? 'bizAdmin.sourceApp' : 'bizAdmin.sourceEnv')}: <span className="font-mono text-slate-800">{st.value}</span></>
                  : t('bizAdmin.sourceNone')}
                {st.source === 'app' && (
                  <button type="button" onClick={() => remove(name)} disabled={busy} className="ml-2 text-rose-600 hover:underline font-bold">{t('bizAdmin.remove')}</button>
                )}
              </span>
            </div>
            {st.unreadable && <div className="text-[10px] text-rose-700 font-semibold">{t('bizAdmin.keyUnreadable')}</div>}
            <input
              type={st.secret ? 'password' : 'text'}
              autoComplete="off"
              value={values[name] || ''}
              onChange={(e) => setValues((p) => ({ ...p, [name]: e.target.value }))}
              placeholder={t(st.set ? 'bizAdmin.typeToReplace' : 'bizAdmin.typeToSet')}
              className={`${inputCls} font-mono`}
            />
            <div className="text-[10px] text-slate-500">{t(`bizAdmin.keyHelp_${name}`)}</div>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => send(typed, t('bizAdmin.keysSaved'))}
          disabled={busy || !dirty}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
        >
          <KeyRound className="w-3.5 h-3.5" /> {busy ? t('siteEditor.saving') : t('bizAdmin.saveKeys')}
        </button>
        {extra}
        {message && (
          <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${message.type === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>
            {message.type === 'success' ? <CheckCircle className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />} {message.text}
          </span>
        )}
      </div>
    </div>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await fn();
      setResult({ type: 'success', text: r?.message || '' });
    } catch (err) {
      setResult({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, run };
}

function ResultLine({ result }) {
  if (!result || !result.text) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${result.type === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>
      {result.type === 'success' ? <CheckCircle className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />} {result.text}
    </span>
  );
}

function RazorpayTab({ data, onChanged }) {
  const { t } = useLanguage();
  const test = useAction();
  const webhookUrl = `${publicSiteUrl()}api/payments/webhook`;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(webhookUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* no clipboard */ }
  };

  return (
    <div className="p-5 space-y-4 max-w-3xl">
      {data.razorpay.enabled
        ? <Notice type={data.razorpay.testMode ? 'warn' : 'ok'}>{t(data.razorpay.testMode ? 'bizAdmin.rzpTestOn' : 'bizAdmin.rzpLiveOn')}</Notice>
        : <Notice type="warn">{t('bizAdmin.rzpOff')}</Notice>}
      <Notice type="info">
        <div className="font-bold">{t('bizAdmin.rzpStepsTitle')}</div>
        <ol className="list-decimal pl-4 space-y-0.5">
          <li>{t('bizAdmin.rzpStep1')}</li>
          <li>{t('bizAdmin.rzpStep2')}</li>
          <li>{t('bizAdmin.rzpStep3')}</li>
          <li>{t('bizAdmin.rzpStep4')}</li>
        </ol>
      </Notice>
      <div className="p-3 rounded-xl border border-slate-200 space-y-1">
        <div className="text-xs font-bold text-slate-900">{t('bizAdmin.webhookUrl')}</div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="px-2 py-1 rounded bg-slate-100 text-[11px] break-all">{webhookUrl}</code>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline">
            <Copy className="w-3.5 h-3.5" /> {copied ? t('bizAdmin.copied') : t('bizAdmin.copy')}
          </button>
        </div>
        <div className="text-[10px] text-slate-500">{t('bizAdmin.webhookEvents')}</div>
      </div>
      <KeysForm
        names={['razorpay_key_id', 'razorpay_key_secret', 'razorpay_webhook_secret']}
        data={data}
        onChanged={onChanged}
        extra={(
          <>
            <button
              type="button"
              onClick={() => test.run(() => api.testRazorpay())}
              disabled={test.busy || !data.razorpay.enabled}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${test.busy ? 'animate-spin' : ''}`} /> {t('bizAdmin.testConnection')}
            </button>
            <ResultLine result={test.result} />
          </>
        )}
      />
    </div>
  );
}

function EmailTab({ data, onChanged }) {
  const { t } = useLanguage();
  const [to, setTo] = useState('');
  const test = useAction();
  return (
    <div className="p-5 space-y-4 max-w-3xl">
      {data.email.configured
        ? <Notice type="ok">{t('bizAdmin.emailOn', { from: data.email.from || '' })}</Notice>
        : <Notice type="warn">{t('bizAdmin.emailOff')}</Notice>}
      <Notice type="info">
        <div className="font-bold">{t('bizAdmin.emailStepsTitle')}</div>
        <ol className="list-decimal pl-4 space-y-0.5">
          <li>{t('bizAdmin.emailStep1')}</li>
          <li>{t('bizAdmin.emailStep2')}</li>
          <li>{t('bizAdmin.emailStep3')}</li>
        </ol>
      </Notice>
      <KeysForm names={['resend_api_key', 'email_from', 'email_reply_to', 'alert_email']} data={data} onChanged={onChanged} />
      <div className="p-3 rounded-xl border border-slate-200 space-y-2">
        <div className="text-xs font-bold text-slate-900">{t('bizAdmin.testEmail')}</div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={t('bizAdmin.testEmailTo')} className={`${inputCls} max-w-xs`} />
          <button
            type="button"
            onClick={() => test.run(() => api.testEmail(to))}
            disabled={test.busy || !to.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" /> {t('bizAdmin.sendTest')}
          </button>
          <ResultLine result={test.result} />
        </div>
      </div>
    </div>
  );
}

// ---------- Legal pages ----------

function LegalTab({ saved, defaults, note, onSaved }) {
  const { t } = useLanguage();
  const initial = useMemo(() => ({
    termsEn: saved?.termsEn || '', termsHi: saved?.termsHi || '',
    privacyEn: saved?.privacyEn || '', privacyHi: saved?.privacyHi || '',
    refundEn: saved?.refundEn || '', refundHi: saved?.refundHi || ''
  }), [saved]);
  const [form, setForm] = useState(initial);
  const [page, setPage] = useState('terms');
  const [lang, setLang] = useState('En');
  const { busy, message, save, reset } = useSaver('legal', onSaved);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const field = `${page}${lang}`;
  const current = LEGAL_PAGES.find((p) => p.id === page);

  return (
    <div>
      <div className="p-5 space-y-4">
        <Notice type="warn">{t('bizAdmin.legalHelp')}</Notice>
        <div className="flex flex-wrap items-center gap-1.5">
          {LEGAL_PAGES.map((p) => (
            <button key={p.id} type="button" onClick={() => setPage(p.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${page === p.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>
              {t(p.title)}
            </button>
          ))}
          <span className="mx-2 text-slate-300">|</span>
          {[['En', 'bizAdmin.langEn'], ['Hi', 'bizAdmin.langHi']].map(([code, label]) => (
            <button key={code} type="button" onClick={() => setLang(code)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${lang === code ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-600 border-slate-200'}`}>
              {t(label)}
            </button>
          ))}
          <a href={`${publicSiteUrl()}${current.path}`} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline">
            <ExternalLink className="w-3.5 h-3.5" /> {t('bizAdmin.viewPage')}
          </a>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>{form[field] ? t('bizAdmin.legalCustom') : t(lang === 'Hi' ? 'bizAdmin.legalHiEmpty' : 'bizAdmin.legalBuiltIn')}</span>
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, [field]: defaults[page] }))}
              className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline"
            >
              <FileText className="w-3.5 h-3.5" /> {t('bizAdmin.loadBuiltIn')}
            </button>
          </div>
          <textarea
            value={form[field]}
            onChange={(e) => setForm((p) => ({ ...p, [field]: e.target.value }))}
            rows={18}
            maxLength={30000}
            placeholder={t('bizAdmin.legalPlaceholder')}
            className={`${inputCls} font-mono leading-relaxed`}
          />
          <div className="text-[10px] text-slate-500">
            {t('bizAdmin.placeholdersHelp')}{' '}
            {PLACEHOLDERS.map((p) => <code key={p} className="mx-0.5 px-1 rounded bg-slate-100">{`{{${p}}}`}</code>)}
          </div>
        </div>
      </div>
      <TabFooter note={note} message={message} busy={busy} dirty={dirty} onSave={() => save(form)} onReset={reset} canReset={!!saved} />
    </div>
  );
}

// ---------- Payments received ----------

function PaymentsTab() {
  const { t } = useLanguage();
  const [status, setStatus] = useState('paid');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [invoiceId, setInvoiceId] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(await api.getAdminPayments(status));
    } catch (err) {
      setError(err.message);
    }
  }, [status]);
  useEffect(() => { load(); }, [load]);

  const csv = async () => {
    try { await downloadFile('/admin/payments?format=csv', 'arhatpro-payments.csv'); } catch (err) { setError(err.message); }
  };
  const paid = (rows || []).filter((r) => r.status === 'paid' && !r.testMode);
  const total = paid.reduce((sum, r) => sum + r.amount, 0);
  const tax = paid.reduce((sum, r) => sum + r.taxAmount, 0);

  return (
    <div className="p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {['paid', 'failed', 'created', ''].map((s) => (
          <button key={s || 'all'} type="button" onClick={() => setStatus(s)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${status === s ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>
            {t(s ? `settings.payStatus_${s}` : 'bizAdmin.allPayments')}
          </button>
        ))}
        <button type="button" onClick={csv} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700">
          <Download className="w-3.5 h-3.5" /> {t('bizAdmin.downloadCsv')}
        </button>
      </div>
      {status === 'paid' && rows && (
        <div className="text-xs text-slate-600">{t('bizAdmin.paidTotal', { n: paid.length, total: formatRupees(total), tax: formatRupees(tax) })}</div>
      )}
      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}
      {!rows && !error && <div className="p-6 text-center text-slate-400 text-sm">{t('siteEditor.loading')}</div>}
      {rows && rows.length === 0 && <div className="p-6 text-center text-slate-400 text-sm">{t('bizAdmin.noPayments')}</div>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[10px] text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left py-2 pr-3">{t('settings.phDate')}</th>
                <th className="text-left py-2 pr-3">{t('bizAdmin.agency')}</th>
                <th className="text-left py-2 pr-3">{t('settings.phPlan')}</th>
                <th className="text-right py-2 pr-3">{t('settings.phAmount')}</th>
                <th className="text-left py-2 pr-3">{t('settings.phStatus')}</th>
                <th className="text-left py-2">{t('settings.phInvoice')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-600">{when(r.paidAt || r.createdAt)}</td>
                  <td className="py-2 pr-3 font-bold text-slate-800">{r.firmName || r.tenantId}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {r.plan} · {t(r.billingCycle === 'annual' ? 'settings.annual' : 'settings.monthly')}
                    {r.testMode && <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{t('settings.testBadge')}</span>}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono font-bold">{formatRupees(r.amount, 2)}</td>
                  <td className="py-2 pr-3">
                    {t(`settings.payStatus_${['paid', 'failed'].includes(r.status) ? r.status : 'created'}`)}
                    {r.errorReason && <div className="text-[10px] text-rose-600">{r.errorReason}</div>}
                  </td>
                  <td className="py-2 font-mono">
                    {r.status === 'paid' && r.invoiceNo
                      ? <button type="button" onClick={() => setInvoiceId(r.id)} className="text-emerald-700 hover:underline font-bold">{r.invoiceNo}</button>
                      : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {invoiceId && <InvoiceModal paymentId={invoiceId} admin onClose={() => setInvoiceId(null)} />}
    </div>
  );
}

// ---------- System: errors, backup, daily job ----------

function SystemTab({ data, onChanged }) {
  const { t } = useLanguage();
  const [errors, setErrors] = useState(null);
  const [open, setOpen] = useState(null);
  const backup = useAction();
  const daily = useAction();
  const clear = useAction();

  const loadErrors = useCallback(async () => {
    try { setErrors(await api.getAdminErrors()); } catch { setErrors([]); }
  }, []);
  useEffect(() => { loadErrors(); }, [loadErrors]);

  const last = data.daily.last;

  return (
    <div className="p-5 space-y-5 max-w-4xl">
      <section className="p-4 rounded-xl border border-slate-200 space-y-2">
        <div className="text-xs font-bold text-slate-900">{t('bizAdmin.backupHead')}</div>
        <p className="text-[11px] text-slate-600">{t('bizAdmin.backupHelp')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={backup.busy}
            onClick={() => backup.run(async () => { await downloadFile('/admin/backup', 'arhatpro-backup.json.gz'); return { message: t('bizAdmin.backupDone') }; })}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> {backup.busy ? t('bizAdmin.backupMaking') : t('bizAdmin.backupDownload')}
          </button>
          <ResultLine result={backup.result} />
        </div>
      </section>

      <section className="p-4 rounded-xl border border-slate-200 space-y-2">
        <div className="text-xs font-bold text-slate-900">{t('bizAdmin.dailyHead')}</div>
        <p className="text-[11px] text-slate-600">{t(data.daily.configured ? 'bizAdmin.dailyOn' : 'bizAdmin.dailyOff')}</p>
        {last && (
          <div className="text-[11px] text-slate-700">
            {t('bizAdmin.dailyLast', { date: when(last.at) })}{' '}
            <b className={last.ok ? 'text-emerald-700' : 'text-rose-700'}>{t(last.ok ? (last.emailed ? 'bizAdmin.dailyEmailed' : 'bizAdmin.dailyRanNoEmail') : 'bizAdmin.dailyFailed')}</b>
            {last.note && <span className="block text-slate-500">{last.note}</span>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={daily.busy}
            onClick={() => daily.run(async () => {
              const r = await api.runDailyJob();
              await onChanged();
              return { message: r.ok ? t(r.emailed ? 'bizAdmin.dailyEmailed' : 'bizAdmin.dailyRanNoEmail') : r.note };
            })}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> {daily.busy ? t('bizAdmin.dailyRunning') : t('bizAdmin.dailyRunNow')}
          </button>
          <ResultLine result={daily.result} />
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900">{t('bizAdmin.errorsHead')}</div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={loadErrors} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={t('common.refresh')}>
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={clear.busy || !errors?.length}
              onClick={() => {
                if (!window.confirm(t('bizAdmin.errorsClearConfirm'))) return;
                clear.run(async () => { await api.clearAdminErrors(); await loadErrors(); await onChanged(); return { message: '' }; });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> {t('bizAdmin.errorsClear')}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">{t('bizAdmin.errorsHelp')}</p>
        {!errors && <div className="p-4 text-center text-slate-400 text-sm">{t('siteEditor.loading')}</div>}
        {errors && errors.length === 0 && <Notice type="ok">{t('bizAdmin.errorsNone')}</Notice>}
        {errors && errors.length > 0 && (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {errors.map((e) => (
              <li key={e.id} className="p-3 text-xs">
                <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} className="w-full text-left flex flex-wrap items-center gap-2">
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${e.source === 'browser' ? 'bg-sky-100 text-sky-800' : 'bg-rose-100 text-rose-800'}`}>
                    {t(e.source === 'browser' ? 'bizAdmin.srcBrowser' : 'bizAdmin.srcServer')}
                  </span>
                  <span className="font-bold text-slate-800 flex-1 min-w-0 truncate">{e.message}</span>
                  <span className="text-[10px] text-slate-500 whitespace-nowrap">{when(e.created_at)}</span>
                </button>
                {open === e.id && (
                  <div className="mt-2 space-y-1 text-[11px]">
                    {e.path && <div className="font-mono text-slate-600">{e.path}</div>}
                    {e.detail && <pre className="whitespace-pre-wrap break-all bg-slate-50 rounded p-2 text-[10px] text-slate-700">{e.detail}</pre>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
