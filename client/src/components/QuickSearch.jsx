import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Users, Sprout, Package, CornerDownLeft, X } from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useTenant } from '../context/TenantContext';
import { MENU_GROUPS, menuItemFor } from './Sidebar';
import { sendToScreen } from '../utils/searchPrefill';
import { useProduceName } from '../utils/produce';

const PER_GROUP = 5;
const STALE_MS = 60000;

// Ctrl+K (or the search button): find a buyer, farmer, stock lot or screen and open it.
export default function QuickSearch({ open, onClose, setActiveTab }) {
  const { t } = useLanguage();
  const { currentTenant, activeTenant } = useTenant();
  const tenantId = (currentTenant || activeTenant)?.id;
  const produceName = useProduceName();
  const [q, setQ] = useState('');
  const [data, setData] = useState({ accounts: [], parties: [], lots: [], at: 0, tenantId: null });
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  // Names and lots, loaded when opened (kept for a minute)
  useEffect(() => {
    // Cleared when the box closes, not when it opens: clearing on open could run after the first
    // typed letter and leave the last search in front of it ("gurmelPB-10")
    if (!open) {
      setQ('');
      return;
    }
    setCursor(0);
    setTimeout(() => inputRef.current?.focus(), 0);
    if (data.tenantId === tenantId && Date.now() - data.at < STALE_MS) return;
    let alive = true;
    setLoading(true);
    Promise.allSettled([api.getAccounts(), api.getParties(), api.getSalesLots({ status: 'live' })]).then(([a, p, l]) => {
      if (!alive) return;
      const val = (r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []);
      setData({ accounts: val(a), parties: val(p), lots: val(l), at: Date.now(), tenantId });
      setLoading(false);
    });
    return () => { alive = false; };
  }, [open, tenantId]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const has = (...vals) => vals.some(v => String(v || '').toLowerCase().includes(term));
    const screens = MENU_GROUPS.flatMap(g => g.items).concat([menuItemFor('settings')])
      .filter(i => !term || has(t(i.labelKey), i.shortcut))
      .map(i => ({ kind: 'screen', key: `screen-${i.id}`, title: t(i.labelKey), sub: i.shortcut, icon: i.icon, item: i }));
    if (!term) return screens;

    // Buyers: their udhaar accounts (open the khata); farmers: the farmer list (open their account)
    const seen = new Set();
    const buyers = data.accounts
      .filter(a => String(a.account_type || a.type || '').toLowerCase() === 'buyer' && has(a.name, a.phone))
      .slice(0, PER_GROUP)
      .map(a => { seen.add(String(a.name).toLowerCase()); return { kind: 'buyer', key: `b-${a.id}`, title: a.name, sub: a.phone || '', icon: Users, account: a }; });
    data.parties
      .filter(p => String(p.type || '').toLowerCase() === 'buyer' && !seen.has(String(p.name).toLowerCase()) && has(p.name, p.mobile, p.short_code))
      .slice(0, Math.max(0, PER_GROUP - buyers.length))
      .forEach(p => buyers.push({ kind: 'buyer', key: `bp-${p.id}`, title: p.name, sub: p.mobile || '', icon: Users }));
    const farmers = data.parties
      .filter(p => String(p.type || '').toLowerCase() === 'farmer' && has(p.name, p.mobile, p.short_code, p.address))
      .slice(0, PER_GROUP)
      .map(p => ({ kind: 'farmer', key: `f-${p.id}`, title: p.name, sub: [p.mobile, p.address].filter(Boolean).join(' · '), icon: Sprout }));
    // Farmers typed in without a saved party still show up through their stock
    const farmerNames = new Set(farmers.map(f => String(f.title).toLowerCase()));
    data.lots.forEach(l => {
      const name = String(l.farmer_name || '').trim();
      if (!name || farmers.length >= PER_GROUP || farmerNames.has(name.toLowerCase()) || !has(name)) return;
      farmerNames.add(name.toLowerCase());
      farmers.push({ kind: 'farmer', key: `fl-${name.toLowerCase()}`, title: name, sub: l.farmer_location || '', icon: Sprout });
    });
    const lots = data.lots
      .filter(l => has(l.id, l.farmer_name, l.commodity_name, produceName(l.commodity_name), l.truck_no))
      .slice(0, PER_GROUP)
      .map(l => ({ kind: 'lot', key: `l-${l.id}`, title: `${produceName(l.commodity_name)} · ${l.farmer_name || ''}`, sub: `${l.id}${l.truck_no ? ` · ${l.truck_no}` : ''}`, icon: Package, lot: l }));
    return [...buyers, ...farmers, ...lots, ...screens];
  }, [q, data, t, produceName]);

  useEffect(() => { setCursor(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-result-index="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!open) return null;

  const choose = (r) => {
    if (!r) return;
    if (r.kind === 'screen') setActiveTab(r.item.id);
    if (r.kind === 'buyer') { sendToScreen('bahi-khata', { q: r.title, accountId: r.account?.id || null }); setActiveTab('bahi-khata'); }
    if (r.kind === 'farmer') { sendToScreen('kisan-patti', { q: r.title }); setActiveTab('kisan-patti'); }
    if (r.kind === 'lot') { sendToScreen('sales', { q: r.lot.id }); setActiveTab('sales'); }
    onClose();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(results.length - 1, c + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(0, c - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[cursor]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  const groupTitle = { screen: t('search.screens'), buyer: t('search.buyers'), farmer: t('search.farmers'), lot: t('search.lots') };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh] bg-black/50 backdrop-blur-xs animate-fade-in no-print" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('search.title')}
        data-quick-search
        className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-modal-in"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 border-b border-slate-200">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            className="flex-1 py-4 bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none"
          />
          <button type="button" onClick={onClose} aria-label={t('search.close')} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} className="max-h-[50vh] overflow-y-auto py-2">
          {loading && q.trim() && <div className="px-4 py-3 text-xs text-slate-400">{t('search.loading')}</div>}
          {!loading && results.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-slate-500">{t('search.noResults', { q: q.trim() })}</div>
          )}
          {results.map((r, i) => {
            const Icon = r.icon;
            const first = i === 0 || results[i - 1].kind !== r.kind;
            return (
              <React.Fragment key={r.key}>
                {first && <div className="px-4 pt-2 pb-1 text-[10px] font-bold text-slate-400">{groupTitle[r.kind]}</div>}
                <button
                  type="button"
                  data-result-index={i}
                  data-result-kind={r.kind}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => choose(r)}
                  className={`w-full px-4 py-2 flex items-center gap-3 text-left cursor-pointer ${i === cursor ? 'bg-emerald-50' : ''}`}
                >
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${i === cursor ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {Icon && <Icon className="w-4 h-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{r.title}</span>
                    {r.sub && <span className="block text-[11px] text-slate-500 truncate">{r.sub}</span>}
                  </span>
                  {i === cursor && <CornerDownLeft className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <div className="px-4 py-2 border-t border-slate-100 text-[11px] text-slate-400 bg-slate-50">{t('search.hint')}</div>
      </div>
    </div>
  );
}
