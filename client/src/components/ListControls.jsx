import React from 'react';
import { Calendar } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { todayIST } from '../utils/format';

// "Showing 50 of 312" with a Load more button, under a paged list
export function ListFooter({ shown, total, hasMore, loading, onLoadMore }) {
  const { t } = useLanguage();
  if (!total && !shown) return null;
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-slate-500 border-t border-slate-100 bg-slate-50/60">
      <span>{t('list.showingOf', { shown, total })}</span>
      {hasMore && (
        <button
          type="button"
          disabled={loading}
          onClick={onLoadMore}
          className="px-3 py-1.5 rounded-lg font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
        >
          {loading ? t('list.loading') : t('list.loadMore')}
        </button>
      )}
    </div>
  );
}

// Optional from / to date filter with quick ranges; '' means no limit on that side
export function DateRangeFilter({ fromDate, toDate, onChange }) {
  const { t } = useLanguage();
  const quick = [
    { key: 'list.today', from: todayIST(), to: todayIST() },
    { key: 'list.last7Days', from: todayIST(-6), to: todayIST() },
    { key: 'list.last30Days', from: todayIST(-29), to: todayIST() },
    { key: 'list.allDates', from: '', to: '' }
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <Calendar className="w-4 h-4 text-slate-400" />
      <input
        type="date"
        value={fromDate}
        max={toDate || todayIST()}
        onChange={(e) => onChange(e.target.value, toDate)}
        className="px-2 py-1.5 border border-slate-300 rounded-lg font-mono"
        aria-label={t('list.fromDate')}
      />
      <span className="text-slate-400">–</span>
      <input
        type="date"
        value={toDate}
        min={fromDate || undefined}
        max={todayIST()}
        onChange={(e) => onChange(fromDate, e.target.value)}
        className="px-2 py-1.5 border border-slate-300 rounded-lg font-mono"
        aria-label={t('list.toDate')}
      />
      {quick.map(q => {
        const active = fromDate === q.from && toDate === q.to;
        return (
          <button
            key={q.key}
            type="button"
            onClick={() => onChange(q.from, q.to)}
            className={`px-2 py-1.5 rounded-lg font-bold border cursor-pointer ${active ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
          >
            {t(q.key)}
          </button>
        );
      })}
    </div>
  );
}
