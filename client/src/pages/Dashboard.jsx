import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useTenant } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getTenantRates, formatPct } from '../utils/rates';
import { formatRupees, todayIST } from '../utils/format';
import { useProduceName } from '../utils/produce';
import { unitShort, commonUnitShort } from '../i18n/units';
import {
  PenLine,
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
  X,
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  Clock
} from 'lucide-react';

const num = (v) => Number(v) || 0;
const settledValue = (r) => (r.status === 'fulfilled' ? r.value : null);
const TREND_DAYS = 7;

// 'YYYY-MM-DD' n days before the given one
const shiftDate = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
// A row's business date ('YYYY-MM-DD'); rows saved without one fall back to when they were entered
const rowDate = (row) => String(row.date || row.created_at || '').slice(0, 10);
const saleValue = (s) => num(s.gross_amount) || num(s.rate) * num(s.quantity);

// ₹1,23,456 → ₹1.2L, ₹45,000 → ₹45k (chart axis only; tooltips and tiles show the full amount)
const shortRupees = (v) => {
  const n = Math.abs(v);
  if (n >= 1e7) return `₹${+(v / 1e7).toFixed(1)}Cr`;
  if (n >= 1e5) return `₹${+(v / 1e5).toFixed(1)}L`;
  if (n >= 1e3) return `₹${+(v / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`;
  return `₹${Math.round(v)}`;
};
// A round axis top just above the biggest value (at least ₹1k, so the middle line stays a round number)
const niceMax = (v) => {
  if (v <= 1000) return 1000;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = [1, 2, 2.5, 5, 10].find(x => x * p >= v);
  return m * p;
};

// Sales per day, one bar per day (today darker). Hover / focus a day for its numbers.
function SalesChart({ days, t }) {
  const max = niceMax(Math.max(...days.map(d => d.value)));
  const empty = days.every(d => d.value === 0);
  return (
    <div className="relative flex-1 flex flex-col">
      <div className="flex gap-3 flex-1 min-h-[11rem]">
        {/* Axis */}
        <div className="flex flex-col justify-between text-[10px] text-slate-400 tabular-nums text-right w-10 shrink-0 pb-6" aria-hidden="true">
          <span>{shortRupees(max)}</span>
          <span>{shortRupees(max / 2)}</span>
          <span>₹0</span>
        </div>
        <div className="relative flex-1">
          {/* Grid */}
          <div className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between pointer-events-none" aria-hidden="true">
            <div className="border-t border-dashed border-slate-200" />
            <div className="border-t border-dashed border-slate-200" />
            <div className="border-t border-slate-300" />
          </div>
          {/* Bars */}
          <div className="absolute inset-0 flex gap-0.5">
            {days.map(d => {
              const h = (d.value / max) * 100;
              const tip = t('today.chartTip', { day: d.longLabel, amount: formatRupees(d.value), qty: d.qty.toLocaleString('en-IN'), unit: d.unit });
              return (
                <div
                  key={d.date}
                  data-chart-day={d.date}
                  tabIndex={0}
                  aria-label={tip}
                  className="group relative flex-1 flex flex-col items-center outline-none"
                >
                  <div className="relative w-full flex-1 flex items-end justify-center pb-px">
                    {d.isToday && d.value > 0 && (
                      <span className="absolute text-[10px] font-bold text-slate-700 tabular-nums" style={{ bottom: `calc(${h}% + 4px)` }}>
                        {shortRupees(d.value)}
                      </span>
                    )}
                    <div
                      className={`w-full max-w-[40px] rounded-t-[4px] transition-colors ${
                        d.isToday ? 'bg-emerald-600' : 'bg-emerald-300 group-hover:bg-emerald-400 group-focus:bg-emerald-400'
                      }`}
                      style={{ height: d.value > 0 ? `max(${h}%, 3px)` : 0 }}
                    />
                    {/* Tooltip */}
                    <div className="pointer-events-none absolute bottom-full mb-1 z-10 hidden group-hover:block group-focus:block whitespace-nowrap rounded-lg bg-slate-900 text-white text-[11px] font-semibold px-2.5 py-1.5 shadow-lg">
                      {tip}
                    </div>
                  </div>
                  <span className={`h-6 pt-1.5 text-[11px] ${d.isToday ? 'font-bold text-slate-900' : 'text-slate-500'}`}>
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
          {empty && (
            <div className="absolute inset-x-0 top-1/3 text-center text-xs text-slate-400 pointer-events-none">
              {t('today.noSalesWeek')}
            </div>
          )}
        </div>
      </div>
      {/* Same numbers as a table, for screen readers */}
      <table className="sr-only">
        <caption>{t('today.chartTable')}</caption>
        <thead><tr><th>{t('today.day')}</th><th>{t('today.amount')}</th></tr></thead>
        <tbody>
          {days.map(d => <tr key={d.date}><td>{d.longLabel}</td><td>{formatRupees(d.value)}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

// Change against yesterday: arrow + yesterday's figure
function VsYesterday({ today, yesterday, text }) {
  const up = today > yesterday;
  const down = today < yesterday;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
      {up && <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" />}
      {down && <ArrowDownRight className="w-3.5 h-3.5 text-rose-600" />}
      {text}
    </span>
  );
}

const card = 'bg-white rounded-2xl border border-slate-200 shadow-xs';

// "Aaj" (Today): what came in, what was sold, the cash, the stock, the week's sales,
// who to collect from / pay, and today's activity.
export default function Dashboard({ setActiveTab }) {
  const { currentTenant } = useTenant();
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const produceName = useProduceName();
  const rates = getTenantRates(currentTenant);
  const locale = language === 'en' ? 'en-IN' : `${language}-IN`;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [startHidden, setStartHidden] = useState(() => localStorage.getItem('mandi_start_hidden') === '1');

  const today = todayIST();
  const yesterday = shiftDate(today, 1);

  const load = async () => {
    setLoading(true);
    const day = todayIST();
    const results = await Promise.allSettled([
      api.getReportsData({ fromDate: shiftDate(day, TREND_DAYS - 1), toDate: day }),
      api.getCashbook({ mode: 'cash', date: day }),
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
  const weekArrivals = Array.isArray(report.arrivals) ? report.arrivals : [];
  const weekSales = Array.isArray(report.sales) ? report.sales : [];
  const liveLots = Array.isArray(data?.liveLots) ? data.liveLots : [];
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const farmers = Array.isArray(data?.farmers) ? data.farmers : [];
  const commodities = Array.isArray(data?.commodities) ? data.commodities : [];
  const cash = data?.cash || {};
  const cashToday = cash.period || {};

  const onDay = (rows, ymd) => rows.filter(r => rowDate(r) === ymd);
  const todayArrivals = onDay(weekArrivals, today);
  const todaySales = onDay(weekSales, today);
  const yArrivals = onDay(weekArrivals, yesterday);
  const ySales = onDay(weekSales, yesterday);

  // Today's numbers
  const sumQty = (rows) => rows.reduce((s, x) => s + num(x.quantity), 0);
  const sumValue = (rows) => rows.reduce((s, x) => s + saleValue(x), 0);
  const arrivedQty = sumQty(todayArrivals);
  const soldQty = sumQty(todaySales);
  const soldValue = sumValue(todaySales);
  const buyersToday = new Set(todaySales.map(x => String(x.buyer_name || '').trim().toLowerCase()).filter(Boolean)).size;
  const stockQty = liveLots.reduce((s, l) => s + num(l.remaining_quantity ?? l.remaining_bags), 0);

  // The week, day by day
  const trend = Array.from({ length: TREND_DAYS }, (_, i) => {
    const date = shiftDate(today, TREND_DAYS - 1 - i);
    const rows = onDay(weekSales, date);
    const d = new Date(`${date}T00:00:00Z`);
    return {
      date,
      isToday: date === today,
      value: sumValue(rows),
      qty: sumQty(rows),
      unit: commonUnitShort(rows.map(r => r.unit), t),
      label: date === today ? t('menu.today') : d.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' }),
      longLabel: d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    };
  });
  const weekTotal = trend.reduce((s, d) => s + d.value, 0);

  // Money to collect / pay
  const owing = accounts.filter(a => num(a.outstanding_udhaar ?? a.balance) > 0);
  const udhaarTotal = owing.reduce((s, a) => s + num(a.outstanding_udhaar ?? a.balance), 0);
  const overdue = owing.filter(a => num(a.overdue_days) > num(rates.creditDays));
  const overdueTotal = overdue.reduce((s, a) => s + num(a.outstanding_udhaar ?? a.balance), 0);
  const farmersToPay = farmers.filter(f => num(f.netPosition) > 0);
  const farmerDue = farmersToPay.reduce((s, f) => s + num(f.netPosition), 0);
  // Sold lots whose patti is not made yet: the farmer is owed money, the amount is known once the patti is made
  const pattiPending = farmers.reduce((s, f) => s + num(f.unsettledLots), 0);
  const pattiPendingValue = farmers.reduce((s, f) => s + num(f.unsettledSaleValue), 0);

  // Today's activity: sales and arrivals, newest first
  const stamp = (r) => `${rowDate(r)} ${r.time || ''} ${r.created_at || ''}`;
  const qtyText = (qty, unit) => t('today.units', { qty: num(qty).toLocaleString('en-IN'), unit: unitShort(unit, t) });
  const activity = [
    ...todaySales.map(s => ({ kind: 'sale', key: `s-${s.id}`, at: stamp(s), time: s.time, title: t('today.activitySale', { name: s.buyer_name || '-' }), sub: `${qtyText(s.quantity, s.unit)} · ${produceName(s.commodity_name)}`, amount: saleValue(s) })),
    ...todayArrivals.map(a => ({ kind: 'in', key: `a-${a.id}`, at: stamp(a), time: a.time, title: t('today.activityArrival', { name: a.farmer_name || '-' }), sub: `${qtyText(a.quantity, a.unit)} · ${produceName(a.commodity)}${a.truck_no ? ` · ${a.truck_no}` : ''}`, amount: null }))
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 6);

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

  const dateLabel = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
  const subLine = [currentTenant?.firm_name, currentTenant?.mandi_name, dateLabel].filter(Boolean).join(' · ');
  const firstName = String(user?.name || '').split(/[\s(]/)[0];
  const waiting = loading && !data;

  // One unit word per tile: the rows' own unit when they all agree, else "units"
  const inUnit = commonUnitShort([...todayArrivals, ...yArrivals].map(a => a.unit), t);
  const tiles = [
    {
      id: 'in', tab: 'arrivals', icon: Truck, tone: 'text-blue-700 bg-blue-50',
      label: t('today.cameIn'),
      value: t('today.units', { qty: arrivedQty.toLocaleString('en-IN'), unit: inUnit }),
      sub: t('today.entriesCount', { count: todayArrivals.length }),
      vs: { today: arrivedQty, yesterday: sumQty(yArrivals), text: t('today.yesterday', { value: t('today.units', { qty: sumQty(yArrivals).toLocaleString('en-IN'), unit: inUnit }) }) }
    },
    {
      id: 'sold', tab: 'sales', icon: Tag, tone: 'text-emerald-700 bg-emerald-50',
      label: t('today.sold'),
      value: formatRupees(soldValue),
      sub: t('today.soldSub', { qty: soldQty.toLocaleString('en-IN'), unit: commonUnitShort(todaySales.map(s => s.unit), t), buyers: buyersToday }),
      vs: { today: soldValue, yesterday: sumValue(ySales), text: t('today.yesterday', { value: formatRupees(sumValue(ySales)) }) }
    },
    {
      id: 'cash', tab: 'rokad', icon: Wallet, tone: 'text-amber-700 bg-amber-50',
      label: t('today.cashInHand'),
      value: formatRupees(cashToday.closing ?? cash.closingBalance ?? 0),
      sub: t('today.cashSub', { jama: formatRupees(cashToday.jama || 0), kharch: formatRupees(cashToday.kharch || 0) })
    },
    {
      id: 'stock', tab: 'sales', icon: Package, tone: 'text-blue-700 bg-blue-50',
      label: t('today.inStock'),
      value: t('today.units', { qty: stockQty.toLocaleString('en-IN'), unit: commonUnitShort(liveLots.map(l => l.unit), t) }),
      sub: t('today.lotsCount', { count: liveLots.length })
    }
  ];

  return (
    <div className="space-y-6">
      {/* Greeting + the two things done most */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {firstName ? t('today.greeting', { name: firstName }) : t('today.greetingNoName')}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5 sm:truncate">{subLine}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('quick-trade')}
            className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm rounded-xl shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <PenLine className="w-4 h-4" />
            {t('today.newEntry')}
            <kbd className="hidden sm:inline text-[10px] font-mono bg-black/20 px-1.5 py-0.5 rounded">F2</kbd>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('rokad')}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm rounded-xl border border-slate-300 flex items-center gap-2 cursor-pointer"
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
            className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* First steps (new agencies only; ticks itself, goes away when all are done) */}
      {showStart && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-bold text-emerald-950 text-sm flex items-center gap-2">
                <Sprout className="w-4 h-4" />
                {t('today.startTitle')}
                <span className="text-[11px] font-bold text-emerald-700 bg-white/70 border border-emerald-200 rounded-full px-2 py-0.5">
                  {t('today.stepsDone', { done: stepsDone, total: steps.length })}
                </span>
              </h3>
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
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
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
      <section aria-label={t('today.todayTitle')} className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        {tiles.map(tile => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.id}
              type="button"
              data-tile={tile.id}
              onClick={() => setActiveTab(tile.tab)}
              className={`${card} p-3.5 sm:p-4 text-left hover:border-slate-300 hover:shadow-sm transition-all cursor-pointer flex flex-col gap-2 min-w-0`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tile.tone}`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-xs font-semibold text-slate-500 truncate">{tile.label}</span>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight tabular-nums truncate">
                {waiting ? '…' : tile.value}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 text-[11px] text-slate-500 min-h-[16px]">
                <span className="truncate">{tile.sub}</span>
                {tile.vs && !waiting && <VsYesterday {...tile.vs} />}
              </div>
            </button>
          );
        })}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* The week's sales */}
        <section className={`${card} lg:col-span-2 p-5 flex flex-col`} data-sales-trend>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-600" />
                {t('today.salesTrend')}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{t('today.weekTotal', { amount: formatRupees(weekTotal) })}</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer shrink-0"
            >
              {t('menu.reports')} →
            </button>
          </div>
          <SalesChart days={trend} t={t} />
        </section>

        {/* Money to collect and to pay */}
        <section className="space-y-4" aria-label={t('today.attentionTitle')}>
          <button
            type="button"
            onClick={() => setActiveTab('bahi-khata')}
            className={`${card} w-full p-4 text-left hover:border-rose-300 cursor-pointer`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Users className="w-4 h-4 text-rose-600" /> {t('today.toCollect')}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-300" />
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1.5">{formatRupees(udhaarTotal)}</div>
            <div className="text-[11px] text-slate-500">{t('today.buyersOwe', { count: owing.length })}</div>
            {overdue.length > 0 && (
              <div className="mt-2 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2 py-1">
                {t('today.overdue', { count: overdue.length, amount: formatRupees(overdueTotal), days: rates.creditDays })}
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('kisan-patti')}
            className={`${card} w-full p-4 text-left hover:border-emerald-300 cursor-pointer`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Sprout className="w-4 h-4 text-emerald-600" /> {t('today.toPay')}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-300" />
            </div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1.5">{formatRupees(farmerDue)}</div>
            <div className="text-[11px] text-slate-500">{t('today.farmersToPay', { count: farmersToPay.length })}</div>
            {pattiPending > 0 && (
              <div data-patti-pending className="mt-2 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1">
                {t('today.pattiPending', { count: pattiPending, amount: formatRupees(pattiPendingValue) })}
              </div>
            )}
          </button>

          {/* Rates in use */}
          <div className={`${card} px-4 py-3 text-xs`}>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-semibold text-slate-500">{t('today.yourRates')}</span>
              <button type="button" onClick={() => setActiveTab('settings')} className="font-semibold text-emerald-700 hover:underline cursor-pointer">
                {t('today.changeRates')}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 py-1.5">
                <div className="font-bold text-slate-900 tabular-nums">{formatPct(rates.commissionPct)}</div>
                <div className="text-[10px] text-slate-500 truncate">{t('today.commission')}</div>
              </div>
              <div className="rounded-lg bg-slate-50 py-1.5">
                <div className="font-bold text-slate-900 tabular-nums">{formatPct(rates.marketFeePct)}</div>
                <div className="text-[10px] text-slate-500 truncate">{t('today.marketFee')}</div>
              </div>
              <div className="rounded-lg bg-slate-50 py-1.5">
                <div className="font-bold text-slate-900 tabular-nums">{t('today.days', { days: rates.creditDays })}</div>
                <div className="text-[10px] text-slate-500 truncate">{t('today.creditDays')}</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Stock waiting to be sold */}
        <section className={`${card} lg:col-span-2 overflow-hidden flex flex-col`}>
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Package className="w-4 h-4 text-blue-600" />
              {t('today.stockTitle')}
              {liveLots.length > 0 && <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">{liveLots.length}</span>}
            </h3>
            <button
              type="button"
              onClick={() => setActiveTab('sales')}
              className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
            >
              {t('today.seeAll')} →
            </button>
          </div>
          {liveLots.length === 0 ? (
            <div className="px-5 py-8 text-center space-y-3">
              <p className="text-sm text-slate-500">{t('today.stockEmpty')}</p>
              <button
                type="button"
                onClick={() => setActiveTab('quick-trade')}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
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
                  <div key={lot.id} className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/60">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 text-sm truncate">
                        {produceName(lot.commodity_name)}{lot.variety ? ` · ${lot.variety}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {lot.farmer_name} · <span className="font-mono text-[11px]">{lot.id}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right hidden sm:block">
                        <div className="text-sm font-semibold text-slate-900 tabular-nums">
                          {left.toLocaleString('en-IN')}<span className="text-xs font-normal text-slate-400"> / {total.toLocaleString('en-IN')} {unitShort(lot.unit, t)}</span>
                        </div>
                        <div className="w-28 bg-slate-100 rounded-full h-1.5 mt-1 overflow-hidden" title={`${soldPct}%`}>
                          <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${soldPct}%` }} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('sales')}
                        className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold text-xs cursor-pointer"
                      >
                        {t('today.sell')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Today's activity */}
        <section className={`${card} overflow-hidden flex flex-col`} data-activity>
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" />
              {t('today.activityTitle')}
            </h3>
          </div>
          {activity.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">{t('today.activityEmpty')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {activity.map(item => (
                <li key={item.key} className="px-5 py-2.5 flex items-center gap-3">
                  <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${item.kind === 'sale' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                    {item.kind === 'sale' ? <Tag className="w-3.5 h-3.5" /> : <Truck className="w-3.5 h-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 truncate">{item.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">{item.sub}</div>
                  </div>
                  <div className="text-right shrink-0">
                    {item.amount != null && <div className="text-xs font-semibold text-slate-900 tabular-nums">{formatRupees(item.amount)}</div>}
                    {item.time && <div className="text-[10px] text-slate-400 tabular-nums">{String(item.time).slice(0, 5)}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
