import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search, RefreshCw, Mail, Phone, MessageCircle, StickyNote, Send, Trash2, ArrowLeft,
  CheckCircle, AlertTriangle, Inbox, Save, Clock
} from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';

export const LEAD_STATUSES = ['New', 'Contacted', 'Converted', 'Closed'];

const STATUS_STYLES = {
  New: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Contacted: 'bg-sky-100 text-sky-800 border-sky-200',
  Converted: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  Closed: 'bg-slate-100 text-slate-600 border-slate-200'
};

// SQLite gives "YYYY-MM-DD HH:MM:SS" in UTC; Postgres gives ISO. Show both in Indian time.
export function formatDateTime(value) {
  if (!value) return '—';
  let raw = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw)) raw = `${raw.replace(' ', 'T')}Z`;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const waLink = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
};

function StatusChip({ status }) {
  const { t } = useLanguage();
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_STYLES[status] || STATUS_STYLES.New}`}>
      {t(`enquiries.status_${status || 'New'}`)}
    </span>
  );
}

// Super admin: website enquiries (the contact form on the website). Reply by email, keep notes,
// track status. Each email reply and note is kept in the enquiry's history.
export default function SuperAdminEnquiries({ onChanged }) {
  const { t } = useLanguage();
  const [leads, setLeads] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [emailStatus, setEmailStatus] = useState(null);

  const load = useCallback(async (q = '') => {
    setLoading(true);
    setError('');
    try {
      setLeads(await api.getAdminLeads({ q }));
    } catch (err) {
      setError(err.message || t('enquiries.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = setTimeout(() => load(search.trim()), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [search, load]);

  useEffect(() => {
    api.getEmailStatus().then(setEmailStatus).catch(() => setEmailStatus({ configured: false }));
  }, []);

  const counts = useMemo(() => {
    const c = { '': leads.length };
    for (const s of LEAD_STATUSES) c[s] = leads.filter(l => (l.status || 'New') === s).length;
    return c;
  }, [leads]);

  const visible = statusFilter ? leads.filter(l => (l.status || 'New') === statusFilter) : leads;

  // Changes from the detail panel: refresh the list row, and the menu badges
  const handleLeadChanged = (id, patch) => {
    setLeads(prev => (patch === null ? prev.filter(l => l.id !== id) : prev.map(l => (l.id === id ? { ...l, ...patch } : l))));
    if (patch === null) setSelectedId(null);
    onChanged?.();
  };

  return (
    <div className="space-y-4">
      {emailStatus && !emailStatus.configured && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">{t('enquiries.emailOffTitle')}</div>
            <div className="mt-0.5">{t('enquiries.emailOffHelp')}</div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {['', ...LEAD_STATUSES].map(s => (
              <button
                key={s || 'all'}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  statusFilter === s ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {s ? t(`enquiries.status_${s}`) : t('enquiries.filterAll')}
                <span className="ml-1.5 opacity-70">{counts[s] || 0}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('enquiries.searchPlaceholder')}
                className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => load(search.trim())}
              className="p-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-600"
              title={t('enquiries.refresh')}
              aria-label={t('enquiries.refresh')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {error && <div className="m-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}

        <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] min-h-[520px]">
          {/* List */}
          <div className={`border-r border-slate-200 max-h-[720px] overflow-y-auto ${selectedId ? 'hidden lg:block' : ''}`}>
            {visible.length === 0 && !loading && (
              <div className="p-10 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
                <Inbox className="w-8 h-8" />
                {t('enquiries.empty')}
              </div>
            )}
            {visible.map(lead => (
              <button
                key={lead.id}
                type="button"
                onClick={() => setSelectedId(lead.id)}
                className={`w-full text-left p-4 border-b border-slate-100 hover:bg-slate-50 transition-colors ${
                  selectedId === lead.id ? 'bg-indigo-50/70 border-l-4 border-l-indigo-500' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 text-sm truncate">{lead.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {[lead.phone, lead.mandi_name].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <StatusChip status={lead.status} />
                </div>
                {lead.message && <div className="text-xs text-slate-600 mt-1.5 line-clamp-2 break-words">{lead.message}</div>}
                <div className="flex items-center gap-3 mt-2 text-[10px] text-slate-400">
                  <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" />{formatDateTime(lead.created_at)}</span>
                  {lead.email && <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" />{lead.email}</span>}
                  {lead.reply_count > 0 && (
                    <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                      <Send className="w-3 h-3" />{t('enquiries.repliedCount', { count: lead.reply_count })}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>

          {/* Detail */}
          <div className={`${selectedId ? '' : 'hidden lg:flex'} lg:flex flex-col`}>
            {selectedId ? (
              <EnquiryDetail
                key={selectedId}
                leadId={selectedId}
                emailReady={!!emailStatus?.configured}
                onBack={() => setSelectedId(null)}
                onChanged={handleLeadChanged}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center text-slate-400 text-sm p-10 text-center">
                {t('enquiries.selectOne')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function EnquiryDetail({ leadId, emailReady, onBack, onChanged }) {
  const { t } = useLanguage();
  const [lead, setLead] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('email');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [emailDraft, setEmailDraft] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.getAdminLead(leadId);
      setLead(data.lead);
      setHistory(Array.isArray(data.history) ? data.history : []);
      setEmailDraft(data.lead?.email || '');
      return data.lead;
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('enquiries.loadFailed') });
      return null;
    } finally {
      setLoading(false);
    }
  }, [leadId, t]);

  useEffect(() => {
    load().then(l => {
      if (!l) return;
      setSubject(t('enquiries.defaultSubject'));
      setBody(t('enquiries.defaultBody', { name: l.name }));
    });
  }, [load, t]);

  const run = async (fn, successText) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fn();
      if (successText) setMessage({ type: 'success', text: successText });
      return res || true;
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status) => {
    const ok = await run(() => api.updateLead(leadId, { status }), t('enquiries.statusSaved'));
    if (ok) {
      setLead(prev => ({ ...prev, status }));
      onChanged(leadId, { status });
    }
  };

  const saveEmail = async () => {
    const email = emailDraft.trim();
    const ok = await run(() => api.updateLead(leadId, { email }), t('enquiries.emailSaved'));
    if (ok) {
      setLead(prev => ({ ...prev, email: email.toLowerCase() || null }));
      onChanged(leadId, { email: email.toLowerCase() || null });
    }
  };

  const sendReply = async (e) => {
    e.preventDefault();
    const res = await run(() => api.replyToLead(leadId, subject.trim(), body.trim()), t('enquiries.replySent', { email: lead.email }));
    // Sent or failed, the attempt is in the history now
    await load();
    if (res) {
      setLead(prev => ({ ...prev, status: res.status || prev.status }));
      onChanged(leadId, { status: res.status, reply_count: (history.filter(h => h.channel === 'email' && h.status === 'sent').length + 1) });
    }
  };

  const saveNote = async (e) => {
    e.preventDefault();
    const ok = await run(() => api.addLeadNote(leadId, note.trim()), t('enquiries.noteSaved'));
    if (ok) {
      setNote('');
      await load();
      onChanged(leadId, {});
    }
  };

  const remove = async () => {
    if (!window.confirm(t('enquiries.deleteConfirm', { name: lead.name }))) return;
    const ok = await run(() => api.deleteLead(leadId));
    if (ok) onChanged(leadId, null);
  };

  if (loading) return <div className="p-10 text-center text-slate-400 text-sm">{t('enquiries.loading')}</div>;
  if (!lead) return <div className="p-10 text-center text-rose-600 text-sm">{message?.text || t('enquiries.loadFailed')}</div>;

  const whatsapp = waLink(lead.phone);
  const emailChanged = emailDraft.trim().toLowerCase() !== String(lead.email || '');

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="p-4 border-b border-slate-200 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <button type="button" onClick={onBack} className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" aria-label={t('enquiries.back')}>
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h3 className="font-black text-slate-900 text-base truncate">{lead.name}</h3>
            <div className="text-[11px] text-slate-500">
              {t('enquiries.receivedOn', { date: formatDateTime(lead.created_at) })}
              {lead.language ? ` · ${t(`enquiries.lang_${lead.language}`)}` : ''}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <select
            value={lead.status || 'New'}
            onChange={(e) => changeStatus(e.target.value)}
            disabled={busy}
            className="px-2 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-indigo-500"
            aria-label={t('enquiries.statusLabel')}
          >
            {LEAD_STATUSES.map(s => <option key={s} value={s}>{t(`enquiries.status_${s}`)}</option>)}
          </select>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
            title={t('enquiries.delete')}
            aria-label={t('enquiries.delete')}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {message && (
          <div className={`p-3 rounded-lg flex items-center gap-2 text-xs font-semibold ${
            message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}>
            {message.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span className="break-words">{message.text}</span>
          </div>
        )}

        {/* Contact */}
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('enquiries.phone')}</div>
            <div className="font-mono font-bold text-slate-900">{lead.phone}</div>
            <div className="flex gap-2">
              <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 font-bold text-slate-700">
                <Phone className="w-3.5 h-3.5" /> {t('enquiries.call')}
              </a>
              {whatsapp && (
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                  <MessageCircle className="w-3.5 h-3.5" /> {t('enquiries.whatsapp')}
                </a>
              )}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('enquiries.email')}</div>
            <div className="flex gap-2">
              <input
                type="email"
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                placeholder={t('enquiries.emailPlaceholder')}
                className="flex-1 min-w-0 px-2 py-1.5 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
              {emailChanged && (
                <button
                  type="button"
                  onClick={saveEmail}
                  disabled={busy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                >
                  <Save className="w-3.5 h-3.5" /> {t('enquiries.save')}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('enquiries.mandi')}</div>
            <div className="text-slate-800 font-semibold">{lead.mandi_name || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('enquiries.business')}</div>
            <div className="text-slate-800 font-semibold">{lead.business_type ? t(`business.${lead.business_type}.name`) : '—'}</div>
          </div>
        </div>

        {/* Conversation */}
        <div className="space-y-2.5">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">{t('enquiries.conversation')}</div>
          <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs">
            <div className="font-bold text-slate-700 mb-1">{t('enquiries.theirMessage')}</div>
            <div className="text-slate-800 whitespace-pre-wrap break-words">{lead.message || t('enquiries.noMessage')}</div>
          </div>
          {history.map(h => (
            <div
              key={h.id}
              className={`p-3 rounded-xl border text-xs ${
                h.channel === 'note'
                  ? 'bg-amber-50 border-amber-200'
                  : h.status === 'failed' ? 'bg-rose-50 border-rose-200 ml-6' : 'bg-indigo-50 border-indigo-200 ml-6'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  {h.channel === 'note' ? <StickyNote className="w-3.5 h-3.5" /> : <Mail className="w-3.5 h-3.5" />}
                  {h.channel === 'note'
                    ? t('enquiries.noteBy', { name: h.created_by || '—' })
                    : h.status === 'failed' ? t('enquiries.emailFailedTo', { email: h.to_address }) : t('enquiries.emailSentTo', { email: h.to_address })}
                </div>
                <div className="text-[10px] text-slate-500 shrink-0">{formatDateTime(h.created_at)}</div>
              </div>
              {h.subject && <div className="font-semibold text-slate-700">{h.subject}</div>}
              <div className="text-slate-700 whitespace-pre-wrap break-words mt-0.5">{h.body}</div>
              {h.error && <div className="mt-1 text-rose-700 font-semibold break-words">{h.error}</div>}
            </div>
          ))}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200 p-4 bg-slate-50 space-y-3">
        <div className="flex gap-1.5">
          {[['email', Mail, 'enquiries.tabEmail'], ['note', StickyNote, 'enquiries.tabNote']].map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border ${
                mode === id ? 'bg-white border-slate-300 text-slate-900 shadow-xs' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t(label)}
            </button>
          ))}
        </div>

        {mode === 'email' ? (
          !lead.email ? (
            <div className="text-xs text-slate-500">{t('enquiries.needEmail')}</div>
          ) : !emailReady ? (
            <div className="text-xs text-amber-800">{t('enquiries.emailOffShort')}</div>
          ) : (
            <form onSubmit={sendReply} className="space-y-2">
              <div className="text-[11px] text-slate-500">{t('enquiries.toLine', { email: lead.email })}</div>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={200}
                required
                placeholder={t('enquiries.subject')}
                aria-label={t('enquiries.subject')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={4000}
                rows={7}
                required
                aria-label={t('enquiries.messageLabel')}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500 bg-white resize-y"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy || !subject.trim() || !body.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold"
                >
                  <Send className="w-3.5 h-3.5" /> {busy ? t('enquiries.sending') : t('enquiries.sendEmail')}
                </button>
              </div>
            </form>
          )
        ) : (
          <form onSubmit={saveNote} className="space-y-2">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder={t('enquiries.notePlaceholder')}
              aria-label={t('enquiries.tabNote')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-amber-500 bg-white resize-y"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !note.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-bold"
              >
                <StickyNote className="w-3.5 h-3.5" /> {t('enquiries.saveNote')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
