import React, { useState, useEffect, useCallback } from 'react';
import { Phone, MessageCircle, Mail, StickyNote, RefreshCw, CalendarPlus, CheckCircle, AlertTriangle, BellRing, Clock } from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { publicSiteUrl } from './SuperAdminWebsite';

const REASON_STYLES = {
  grace: 'bg-rose-100 text-rose-800 border-rose-200',
  plan_ending: 'bg-amber-100 text-amber-800 border-amber-200',
  trial_ending: 'bg-sky-100 text-sky-800 border-sky-200',
  expired: 'bg-slate-200 text-slate-700 border-slate-300',
  trial_ended: 'bg-slate-100 text-slate-600 border-slate-200'
};

const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
  return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const waNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length === 10 ? `91${d}` : d;
};

// Super admin: agencies whose trial or plan ends soon, is in grace days, or ended in the last 30 days.
// Call / WhatsApp / email them, note what was said, or give extra days.
export default function SuperAdminFollowups({ onChanged }) {
  const { t } = useLanguage();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('todo');
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setList(await api.getFollowups());
    } catch (err) {
      setError(err.message || t('followups.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const changed = async (text) => {
    if (text) setMessage({ type: 'success', text });
    await load();
    onChanged?.();
  };

  const todo = list.filter(f => !f.recentlyContacted);
  const visible = filter === 'todo' ? todo : list;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 max-w-2xl">{t('followups.intro')}</p>
        <div className="flex gap-1.5 shrink-0">
          {[['todo', 'followups.filterTodo', todo.length], ['all', 'followups.filterAll', list.length]].map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${filter === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'}`}
            >
              {t(label)} <span className="opacity-70 ml-1">{n}</span>
            </button>
          ))}
          <button type="button" onClick={load} className="p-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-600" aria-label={t('followups.refresh')} title={t('followups.refresh')}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {message && (
        <div className={`p-3 rounded-lg flex items-center gap-2 text-xs font-semibold ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {message.text}
        </div>
      )}
      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}

      {!loading && visible.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-400 text-sm flex flex-col items-center gap-2">
          <BellRing className="w-8 h-8" />
          {filter === 'todo' && list.length ? t('followups.allDone') : t('followups.empty')}
        </div>
      )}

      <div className="space-y-3">
        {visible.map(f => (
          <FollowupCard key={f.tenantId} item={f} onChanged={changed} onError={(text) => setMessage({ type: 'error', text })} />
        ))}
      </div>
    </div>
  );
}

function FollowupCard({ item: f, onChanged, onError }) {
  const { t } = useLanguage();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const planName = t(`plans.${String(f.plan || 'free').toLowerCase()}`);
  const vars = { name: f.ownerName || f.firmName, firm: f.firmName, plan: planName, date: formatDate(f.validUntil), link: publicSiteUrl() };
  const reminder = t(`followups.message_${f.reason}`, vars);
  const wa = waNumber(f.phone);

  const timing = f.reason === 'grace'
    ? t('followups.graceLeft', { days: f.graceDaysLeft ?? 0 })
    : f.daysLeft >= 0
      ? (f.daysLeft === 0 ? t('followups.endsToday') : t('followups.endsIn', { days: f.daysLeft }))
      : t('followups.endedAgo', { days: -f.daysLeft });

  const act = async (fn, successText) => {
    setBusy(true);
    try {
      await fn();
      await onChanged(successText);
      return true;
    } catch (err) {
      onError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async (text) => {
    if (await act(() => api.addFollowupNote(f.tenantId, text), t('followups.noteSaved'))) setNote('');
  };

  // Opening WhatsApp also notes it, so the agency leaves the to-do list
  const logWhatsapp = () => api.addFollowupNote(f.tenantId, t('followups.autoNoteWhatsapp')).then(() => onChanged()).catch(() => {});

  return (
    <div className={`bg-white rounded-2xl border shadow-sm p-4 sm:p-5 ${f.recentlyContacted ? 'border-slate-200 opacity-80' : 'border-amber-200'}`}>
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-black text-slate-900 text-base">{f.firmName}</h3>
            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${REASON_STYLES[f.reason] || REASON_STYLES.expired}`}>
              {t(`followups.reason_${f.reason}`)}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">{planName}</span>
          </div>
          <div className="text-xs text-slate-600">
            {[f.ownerName, f.phone, f.email].filter(Boolean).join(' · ')}
          </div>
          <div className="text-xs font-bold text-slate-800 inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> {timing} · {t('followups.validUntil', { date: formatDate(f.validUntil) })}
          </div>
          {f.lastFollowupAt ? (
            <div className="text-[11px] text-slate-500">
              {t('followups.lastContact', { date: formatDate(f.lastFollowupAt), count: f.followupCount })}
              {f.lastFollowupNote && <span className="italic"> — “{f.lastFollowupNote}”</span>}
            </div>
          ) : (
            <div className="text-[11px] text-amber-700 font-semibold">{t('followups.notContacted')}</div>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          {f.phone && (
            <a href={`tel:${f.phone}`} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700">
              <Phone className="w-3.5 h-3.5" /> {t('followups.call')}
            </a>
          )}
          {wa && (
            <a
              href={`https://wa.me/${wa}?text=${encodeURIComponent(reminder)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={logWhatsapp}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <MessageCircle className="w-3.5 h-3.5" /> {t('followups.whatsapp')}
            </a>
          )}
          {f.email && (
            <a
              href={`mailto:${f.email}?subject=${encodeURIComponent(t('followups.emailSubject', vars))}&body=${encodeURIComponent(reminder)}`}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700"
            >
              <Mail className="w-3.5 h-3.5" /> {t('followups.email')}
            </a>
          )}
          {[7, 30].map(days => (
            <button
              key={days}
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t('followups.extendConfirm', { days, firm: f.firmName }))) {
                  act(async () => {
                    await api.extendSubscription(f.tenantId, days);
                    await api.addFollowupNote(f.tenantId, t('followups.autoNoteExtended', { days }));
                  }, t('followups.extended', { days, firm: f.firmName }));
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold disabled:opacity-50"
            >
              <CalendarPlus className="w-3.5 h-3.5" /> {t('followups.extendDays', { days })}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); if (note.trim()) saveNote(note.trim()); }}
        className="mt-3 flex gap-2"
      >
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          placeholder={t('followups.notePlaceholder')}
          aria-label={t('followups.addNote')}
          className="flex-1 min-w-0 px-3 py-1.5 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-amber-500"
        />
        <button type="submit" disabled={busy || !note.trim()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold disabled:opacity-50">
          <StickyNote className="w-3.5 h-3.5" /> {t('followups.addNote')}
        </button>
      </form>
    </div>
  );
}
