import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useTenant } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getTenantRates, formatPct } from '../utils/rates';
import { formatRupees, todayIST } from '../utils/format';
import {
  Zap,
  Truck,
  Tag,
  Wallet,
  Package,
  Users,
  Sprout,
  CheckCircle2,
  Circle,
  ChevronRight,
  RefreshCw,
  X
} from 'lucide-react';

const num = (v) => Number(v) || 0;
const settledValue = (r) => (r.status === 'fulfilled' ? r.value : null);

// "Aaj" (Today): what came in, what was sold, the cash, the stock, and who to collect from / pay.
export default function Dashboard({ setActiveTab }) {
  const { currentTenant } = useTenant();
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const rates = getTenantRates(currentTenant);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [startHidden, setStartHidden] = useState(() => localStorage.getItem('mandi_start_hidden') === '1');

  const load = async () => {
    setLoading(true);
    const today = todayIST();
    const results = await Promise.allSettled([
      api.getReportsData({ fromDate: today, toDate: today }),
      api.getCashbook({ mode: 'cash', date: today }),
      api.getSalesLots({ status: 'live' }),
      api.getAccounts(),
      api.getFarmerBalances(),
      api.getArrivals({ paged: 1, limit: 1 }),
      api.getCommodities()
    ]);
    const [report, cash, liveLots, accounts, farmers, anyArrival, commodities] = results.map(settledValue);
    setData({ report, cash, liveLots, accounts, farmers, anyArrival, commodities });
    setLoading(false);
  };

  useEffect(() => { load(); }, [currentTenant?.id]);

  const report = data?.report || {};
  const todayArrivals = Array.isArray(report.arrivals) ? report.arrivals : [];
  const todaySales = Array.isArray(report.sales) ? report.sales : [];
  const liveLots = Array.isArray(data?.liveLots) ? data.liveLots : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const farmers = Array.isArray(data?.farmers) ? data.farmers : [];
  const commodities = Array.isArray(data?.commodities) ? data.commodities : [];
  const cash = data?.cash || {};
  const cashToday = cash.period || {};

  // Today's numbers
  const arrivedQty = todayArrivals.reduce((s, a) => s + num(a.quantity), 0);
  const soldQty = todaySales.reduce((s, x) => s + num(x.quantity), 0);
  const soldValue = todaySales.reduce((s, x) => s + (num(x.gross_amount) || num(x.rate) * num(x.quantity)), 0);
  const buyersToday = new Set(todaySales.map(x => String(x.buyer_name || '').trim().toLowerCase()).filter(Boolean)).size;
  const stockQty = liveLots.reduce((s, l) => s + num(l.remaining_quantity ?? l.remaining_bags), 0);

  // Money to collect / pay
  const owing = accounts.filter(a => num(a.outstanding_udhaar ?? a.balance) > 0);
  const udhaarTotal = owing.reduce((s, a) => s + num(a.outstanding_udhaar ?? a.balance), 0);
  const overdue = owing.filter(a => num(a.overdue_days) > num(rates.creditDays));
  const overdueTotal = overdue.reduce((s, a) => s + num(a.outstanding_udhaar ?? a.balance), 0);
  const farmersToPay = farmers.filter(f => num(f.netPosition) > 0);
  const farmerDue = farmersToPay.reduce((s, f) => s + num(f.netPosition), 0);
  const pattiPending = farmers.reduce((s, f) => s + num(f.unsettledLots), 0);

  // First steps of a new agency (each ticks itself from real data; the card goes once all are done)
  const anyEntry = num(data?.anyArrival?.total) > 0 || liveLots.length > 0;
  const steps = [
    { id: 'produce', done: commodities.length > 0, tab: 'settings', title: t('today.stepProduce') },
    { id: 'entry', done: anyEntry, tab: 'quick-trade', title: t('today.stepEntry') },
    { id: 'sale', done: accounts.length > 0, tab: 'sales', title: t('today.stepSale') },
    { id: 'cash', done: (cash.days || []).length > 0, tab: 'rokad', title: t('today.stepCash') }
  ];
  const stepsDone = steps.filter(s => s.done).length;
  const showStart = !!data && !startHidden && stepsDone < steps.length;

  const hideStart = () => {
    localStorage.setItem('mandi_start_hidden', '1');
    setStartHidden(true);
  };

  const dateLabel = new Date().toLocaleDateString(language === 'en' ? 'en-IN' : `${language}-IN`, {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata'
  });
  const place = [currentTenant?.shop_no, currentTenant?.mandi_name].filter(Boolean).join(' • ');
  const firstName = String(user?.name || '').split(/[\s(]/)[0];

  const tiles = [
    {
      id: 'in', tab: 'arrivals', icon: Truck, tone: 'text-blue-700 bg-blue-50 border-blue-100',
      label: t('today.cameIn'),
      value: t('today.units', { qty: arrivedQty.toLocaleString('en-IN') }),
      sub: t('today.entriesCount', { count: todayArrivals.length })
    },
    {
      id: 'sold', tab: 'sales', icon: Tag, tone: 'text-emerald-700 bg-emerald-50 border-emerald-100',
      label: t('today.sold'),
      value: formatRupees(soldValue),
      sub: t('today.soldSub', { qty: soldQty.toLocaleString('en-IN'), buyers: buyersToday })
    },
    {
      id: 'cash', tab: 'rokad', icon: Wallet, tone: 'text-amber-700 bg-amber-50 border-amber-100',
      label: t('today.cashInHand'),
      value: formatRupees(cashToday.closing ?? cash.closingBalance ?? 0),
      sub: t('today.cashSub', { jama: formatRupees(cashToday.jama || 0), kharch: formatRupees(cashToday.kharch || 0) })
    },
    {
      id: 'stock', tab: 'sales', icon: Package, tone: 'text-purple-700 bg-purple-50 border-purple-100',
      label: t('today.inStock'),
      value: t('today.units', { qty: stockQty.toLocaleString('en-IN') }),
      sub: t('today.lotsCount', { count: liveLots.length })
    }
  ];

  return (
    <div className="space-y-5">
      {/* Header: who, where, when + the two things done most */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs font-bold text-emerald-700">
            {firstName ? t('today.greeting', { name: firstName }) : t('today.greetingNoName')}
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 truncate">
            {currentTenant?.firm_name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {dateLabel}{place ? ` · ${place}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('quick-trade')}
            className="px-5 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-black text-sm rounded-2xl shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            {t('today.newEntry')}
            <span className="text-[10px] font-mono bg-black/20 px-1.5 py-0.5 rounded">F2</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rokad')}
            className="px-4 py-3 bg-white hover:bg-slate-50 text-slate-800 font-bold text-sm rounded-2xl border border-slate-300 flex items-center gap-2 cursor-pointer"
          >
            <Wallet className="w-4 h-4 text-amber-600" />
            {t('today.cashEntry')}
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            title={t('today.refresh')}
            aria-label={t('today.refresh')}
            className="p-3 rounded-2xl border border-slate-200 text-slate-500 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* First steps (new agencies only; ticks itself, goes away when all are done) */}
      {showStart && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-black text-emerald-950 text-sm flex items-center gap-2">
                <Sprout className="w-4 h-4" />
                {t('today.startTitle')}
                <span className="text-[11px] font-bold text-emerald-700 bg-white/70 border border-emerald-200 rounded-full px-2 py-0.5">
                  {t('today.stepsDone', { done: stepsDone, total: steps.length })}
                </span>
              </h2>
              <p className="text-xs text-emerald-900/80 mt-0.5">{t('today.startHelp')}</p>
            </div>
            <button
              type="button"
              onClick={hideStart}
              title={t('today.hide')}
              aria-label={t('today.hide')}
              className="p-1.5 rounded-lg text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {steps.map((step, i) => (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveTab(step.tab)}
                className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                  step.done
                    ? 'bg-white/60 border-emerald-200 text-emerald-800'
                    : 'bg-white border-emerald-300 text-slate-800 hover:border-emerald-500'
                }`}
              >
                {step.done
                  ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  : <Circle className="w-5 h-5 text-emerald-300 shrink-0" />}
                <span className={`text-xs font-bold flex-1 ${step.done ? 'line-through decoration-emerald-400' : ''}`}>
                  {i + 1}. {step.title}
                </span>
                {!step.done && <ChevronRight className="w-4 h-4 text-emerald-600 shrink-0" />}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Today's numbers */}
      <div>
        <h2 className="text-xs font-black text-slate-500 uppercase tracking-wider mb-2">{t('today.todayTitle')}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {tiles.map(tile => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                data-tile={tile.id}
                onClick={() => setActiveTab(tile.tab)}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-left hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">{tile.label}</span>
                  <span className={`w-8 h-8 rounded-xl border flex items-center justify-center ${tile.tone}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1 font-mono tracking-tight">
                  {loading && !data ? '…' : tile.value}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{tile.sub}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Stock waiting to be sold */}
        <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
              <Package className="w-4 h-4 text-purple-600" />
              {t('today.stockTitle')}
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('sales')}
              className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
            >
              {t('today.seeAll')} →
            </button>
          </div>
          {liveLots.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-slate-500">{t('today.stockEmpty')}</p>
              <button
                type="button"
                onClick={() => setActiveTab('quick-trade')}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                {t('today.newEntry')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {liveLots.slice(0, 6).map(lot => {
                const total = num(lot.total_quantity ?? lot.total_bags) || 1;
                const left = num(lot.remaining_quantity ?? lot.remaining_bags);
                const soldPct = Math.min(100, Math.max(0, Math.round(((total - left) / total) * 100)));
                return (
                  <div key={lot.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm truncate">
                        {lot.commodity_name}{lot.variety ? ` · ${lot.variety}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {lot.farmer_name} · <span className="font-mono">{lot.id}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="font-black text-sm text-slate-900 font-mono">
                          {left}<span className="text-xs font-normal text-slate-400"> / {total}</span>
                        </div>
                        <div className="w-24 bg-slate-100 rounded-full h-1.5 mt-1 overflow-hidden">
                          <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${soldPct}%` }} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('sales')}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-bold text-xs cursor-pointer"
                      >
                        {t('today.sell')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Money to collect and to pay */}
        <div className="space-y-3">
          <h3 className="text-xs font-black text-slate-500 uppercase tracking-wider">{t('today.attentionTitle')}</h3>

          <button
            type="button"
            onClick={() => setActiveTab('bahi-khata')}
            className="w-full bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-left hover:border-rose-300 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
              <Users className="w-4 h-4 text-rose-600" /> {t('today.toCollect')}
            </div>
            <div className="text-xl font-black text-slate-900 font-mono mt-1">{formatRupees(udhaarTotal)}</div>
            <div className="text-[11px] text-slate-500">{t('today.buyersOwe', { count: owing.length })}</div>
            {overdue.length > 0 && (
              <div className="mt-2 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2 py-1">
                {t('today.overdue', { count: overdue.length, amount: formatRupees(overdueTotal), days: rates.creditDays })}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('kisan-patti')}
            className="w-full bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-left hover:border-emerald-300 cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
              <Sprout className="w-4 h-4 text-emerald-600" /> {t('today.toPay')}
            </div>
            <div className="text-xl font-black text-slate-900 font-mono mt-1">{formatRupees(farmerDue)}</div>
            <div className="text-[11px] text-slate-500">{t('today.farmersToPay', { count: farmersToPay.length })}</div>
            {pattiPending > 0 && (
              <div className="mt-2 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1">
                {t('today.pattiPending', { count: pattiPending })}
              </div>
            )}
          </button>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-xs space-y-1.5">
            <div className="font-bold text-slate-500 mb-1">{t('today.yourRates')}</div>
            <div className="flex justify-between"><span className="text-slate-600">{t('today.commission')}</span><span className="font-mono font-bold text-slate-900">{formatPct(rates.commissionPct)}</span></div>
            <div className="flex justify-between"><span className="text-slate-600">{t('today.marketFee')}</span><span className="font-mono font-bold text-slate-900">{formatPct(rates.marketFeePct)}</span></div>
            <div className="flex justify-between"><span className="text-slate-600">{t('today.creditDays')}</span><span className="font-mono font-bold text-slate-900">{t('today.days', { days: rates.creditDays })}</span></div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="pt-1 text-emerald-700 font-bold hover:underline cursor-pointer"
            >
              {t('today.changeRates')} →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
