import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useTenant } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getTenantRates, formatPct } from '../utils/rates';
import { formatRupees as formatRupee } from '../utils/format';
import { 
  Zap, 
  Truck, 
  Gavel, 
  DollarSign, 
  FileText, 
  UserPlus, 
  TrendingUp, 
  Clock, 
  CheckCircle, 
  AlertCircle, 
  Package, 
  Scale, 
  ArrowUpRight, 
  ArrowDownLeft,
  Building2,
  Calendar,
  Compass,
  CheckCircle2,
  ChevronRight,
  Sun,
  Sunrise,
  Sunset,
  HelpCircle,
  Sparkles
} from 'lucide-react';

export default function Dashboard({ setActiveTab }) {
  const { currentTenant } = useTenant();
  const rates = getTenantRates(currentTenant);
  const { user } = useAuth();
  const { t } = useLanguage();

  const [arrivals, setArrivals] = useState([]);
  const [lots, setLots] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [cashbook, setCashbook] = useState(null);
  const [loading, setLoading] = useState(true);
  const [journeyView, setJourneyView] = useState('workflow'); // 'workflow' or 'clock'
  const [journeyDismissed, setJourneyDismissed] = useState(() => {
    return localStorage.getItem('mandi_journey_dismissed') === 'true';
  });

  useEffect(() => {
    loadDashboardData();
  }, [currentTenant]);

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      const [arrRes, lotsRes, accRes, cashRes] = await Promise.all([
        api.getArrivals(),
        api.getSalesLots(),
        api.getAccounts(),
        api.getCashbook()
      ]);
      setArrivals(arrRes.arrivals || arrRes || []);
      setLots(lotsRes.lots || lotsRes || []);
      setAccounts(accRes.accounts || accRes || []);
      setCashbook(cashRes || {});
    } catch (err) {
      console.error('Failed to load dashboard telemetry:', err);
    } finally {
      setLoading(false);
    }
  };

  // Metrics
  const totalInwardBags = arrivals.reduce((sum, a) => sum + (a.bags || 0), 0);
  const totalRemainingBags = lots.reduce((sum, l) => sum + (l.remaining_bags || 0), 0);
  const totalLotsCount = lots.length;
  const activeLotsCount = lots.filter(l => (l.remaining_bags || 0) > 0).length;

  const totalOutstanding = accounts.reduce((sum, a) => sum + (a.balance || 0), 0);
  const overdueAccounts = accounts.filter(a => (a.overdue_days || 0) > 15);
  const rokadClosing = cashbook?.closingBalance !== undefined && cashbook?.closingBalance !== null ? (parseFloat(cashbook.closingBalance) || 0) : ((currentTenant?.opening_cash !== undefined && currentTenant?.opening_cash !== null) ? (parseFloat(currentTenant.opening_cash) || 0) : 0);

  const isNewUser = arrivals.length === 0 && lots.length === 0;

  // Journey Steps Calculation
  const journeySteps = [
    {
      step: 1,
      id: 'settings',
      title: t('dashboard.shopMasterRegistry'),
      desc: t('dashboard.apmcLicenseBankDetailsProduce'),
      icon: Building2,
      status: t('dashboard.setupReady'),
      isCompleted: true,
      actionText: t('dashboard.configureMasters'),
      badgeColor: 'bg-blue-100 text-blue-800 border-blue-200'
    },
    {
      step: 2,
      id: 'arrivals',
      title: t('dashboard.inwardTruckArrival'),
      desc: t('dashboard.recordVehicleChallanGrossWeight'),
      icon: Truck,
      status: arrivals.length > 0 ? t('dashboard.trucksLogged', { count: arrivals.length }) : t('dashboard.readyLog'),
      isCompleted: arrivals.length > 0,
      actionText: t('dashboard.logTruckF3'),
      badgeColor: arrivals.length > 0 ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'
    },
    {
      step: 3,
      id: 'sales',
      title: t('dashboard.yardAuctionBidding'),
      desc: t('dashboard.stackLotsYardAnnounceFarmer'),
      icon: Gavel,
      status: lots.length > 0 ? t('dashboard.activeLotsCount', { count: activeLotsCount }) : t('dashboard.readyAuction'),
      isCompleted: lots.length > 0,
      actionText: t('dashboard.startBiddingF4'),
      badgeColor: lots.length > 0 ? 'bg-purple-100 text-purple-800 border-purple-200' : 'bg-slate-100 text-slate-700 border-slate-200'
    },
    {
      step: 4,
      id: 'quick-trade',
      title: t('dashboard.unifiedQuickTrade'),
      desc: t('dashboard.singleFormInwardArrivalMulti'),
      icon: Zap,
      status: t('dashboard.n1ClickFastLane'),
      isCompleted: arrivals.length > 0,
      actionText: t('dashboard.quickTradeF2'),
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-200'
    },
    {
      step: 5,
      id: 'reports',
      title: t('dashboard.apmcTeepInvoicing'),
      desc: t('dashboard.generateStatutoryFormJFarmers'),
      icon: FileText,
      status: t('dashboard.statutoryFormJI'),
      isCompleted: true,
      actionText: t('dashboard.generateBills'),
      badgeColor: 'bg-rose-100 text-rose-800 border-rose-200'
    },
    {
      step: 6,
      id: 'bahi-khata',
      title: t('dashboard.rokadClosingKhatoni'),
      desc: t('dashboard.eveningCashbookReconciliationNaqadJama'),
      icon: DollarSign,
      status: t('dashboard.cashInHandAmount', { amount: rokadClosing.toLocaleString('en-IN') }),
      isCompleted: true,
      actionText: t('dashboard.openBahiKhata'),
      badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200'
    }
  ];

  const completedCount = journeySteps.filter(s => s.isCompleted).length;
  const progressPercent = Math.round((completedCount / journeySteps.length) * 100);
  const allMilestonesDone = completedCount >= journeySteps.length;
  const shouldShowJourney = !allMilestonesDone && !journeyDismissed;

  const todayDate = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });

  return (
    <div className="space-y-6">
      {/* 1. Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden border border-slate-700/50">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
              <span className="px-3 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                {t('dashboard.apmcLiveTradingDesk')}
              </span>
              <span className="text-slate-400 text-xs flex items-center gap-1 font-mono">
                <Calendar className="w-3.5 h-3.5" /> {todayDate}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              {currentTenant?.firm_name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{currentTenant?.shop_no} • {currentTenant?.mandi_name}</span>
              <span className="text-slate-500">|</span>
              <span className="font-mono text-emerald-300">{t('dashboard.lic')} {currentTenant?.apmc_license_no}</span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            <button
              onClick={() => setActiveTab('quick-trade')}
              className="px-5 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-lg hover:shadow-emerald-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Zap className="w-4 h-4 text-amber-300" />
              {t('dashboard.startQuickTradeF2')}
            </button>
            <button
              onClick={() => setActiveTab('arrivals')}
              className="px-4 py-3 bg-white/10 hover:bg-white/20 text-white font-bold text-xs rounded-xl border border-white/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Truck className="w-4 h-4" />
              {t('dashboard.inwardTruckF3')}
            </button>
          </div>
        </div>
      </div>

      {/* Milestone Completion & Dismissal Indicator */}
      {(allMilestonesDone || journeyDismissed) && (
        <div className="bg-white px-5 py-3 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="font-bold text-slate-800">
              {allMilestonesDone ? t('dashboard.allMandiMilestonesCompleted') : t('dashboard.tradingMilestonesSectionHidden')}
            </span>
            <span className="text-slate-400 font-mono">({completedCount}/{journeySteps.length} {t('dashboard.milestones')})</span>
          </div>
          <button
            onClick={() => {
              const nextState = !journeyDismissed;
              setJourneyDismissed(nextState);
              localStorage.setItem('mandi_journey_dismissed', nextState.toString());
            }}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
          >
            {journeyDismissed ? t('dashboard.showMilestonesJourney') : t('dashboard.hideMilestones')}
          </button>
        </div>
      )}

      {/* 2. New User Onboarding Highlight (Shown if workspace has no transactions yet) */}
      {isNewUser && (
        <div className="bg-gradient-to-r from-amber-500/10 via-emerald-500/10 to-blue-500/10 border-2 border-emerald-500/30 p-5 rounded-3xl space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-md">
                🌱
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-sm">
                  {t('dashboard.welcomeFreshMandiWorkspace')}
                </h3>
                <p className="text-xs text-slate-600">
                  {t('dashboard.followStepStepMandiTrading')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setActiveTab('quick-trade')}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-amber-300" />
                {t('dashboard.freshQuickTrade')}
              </button>
              <button
                onClick={() => setActiveTab('settings')}
                className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 cursor-pointer"
              >
                {t('dashboard.setupMasters')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Mandi Trading User Journey & Workflow (Hidden once milestones done or dismissed) */}
      {shouldShowJourney && (
      <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                <Compass className="w-4 h-4" />
              </span>
              <h2 className="text-base font-black text-slate-900">
                {t('dashboard.mandiTradingUserJourney')}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-200">
                {progressPercent}% {t('dashboard.complete')}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {t('dashboard.guidedEndEndTradingWorkflow')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="bg-slate-100 p-1 rounded-xl flex items-center text-xs font-bold text-slate-600">
              <button
                onClick={() => setJourneyView('workflow')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  journeyView === 'workflow'
                    ? 'bg-white text-slate-900 shadow-xs font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t('dashboard.workflowSteps')}
              </button>
              <button
                onClick={() => setJourneyView('clock')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  journeyView === 'clock'
                    ? 'bg-white text-slate-900 shadow-xs font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t('dashboard.mandiClock')}
              </button>
            </div>
            <button
              onClick={() => {
                setJourneyDismissed(true);
                localStorage.setItem('mandi_journey_dismissed', 'true');
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-400 hover:text-slate-700 font-bold text-xs cursor-pointer transition-colors"
              title={t('dashboard.hideMilestoneSectionDashboard')}
            >
              ✕ {t('common.close')}
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs">
            <span className="font-bold text-slate-700">{t('dashboard.mandiWorkflowReadiness')}</span>
            <span className="font-mono font-bold text-emerald-700">{completedCount} {t('dashboard.text')} {journeySteps.length} {t('dashboard.milestonesActive')}</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div 
              className="bg-gradient-to-r from-emerald-500 to-teal-600 h-2.5 rounded-full transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Workflow View */}
        {journeyView === 'workflow' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            {journeySteps.map((step) => {
              const IconComp = step.icon;
              return (
                <div
                  key={step.step}
                  className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-emerald-500 hover:shadow-md transition-all flex flex-col justify-between group space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-black flex items-center justify-center font-mono">
                          {step.step}
                        </span>
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${step.badgeColor}`}>
                          {step.status}
                        </span>
                      </div>
                      <div className="w-8 h-8 rounded-xl bg-white text-slate-700 border border-slate-200 flex items-center justify-center group-hover:scale-110 group-hover:text-emerald-700 transition-transform">
                        <IconComp className="w-4 h-4" />
                      </div>
                    </div>

                    <div>
                      <h4 className="font-black text-slate-900 text-sm flex items-center gap-1.5">
                        {step.title}
                      </h4>
                      <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                        {step.desc}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => setActiveTab(step.id)}
                    className="w-full py-2 bg-white hover:bg-emerald-600 hover:text-white text-slate-800 font-bold text-xs rounded-xl border border-slate-200 hover:border-emerald-600 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <span>{step.actionText}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          /* Mandi Operating Clock View */
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {/* Phase 1 */}
            <div className="p-5 rounded-2xl border border-amber-200 bg-amber-50/40 space-y-3">
              <div className="flex items-center gap-2 text-amber-800">
                <Sunrise className="w-5 h-5" />
                <span className="font-black text-xs uppercase tracking-wider">{t('dashboard.phase1EarlyMorning4')}</span>
              </div>
              <h4 className="font-black text-slate-900 text-sm">{t('dashboard.inwardConsignmentsLotStacking')}</h4>
              <p className="text-xs text-slate-600">
                {t('dashboard.truckArrivalsAgriculturalBeltsDriver')}
              </p>
              <div className="pt-2">
                <button
                  onClick={() => setActiveTab('arrivals')}
                  className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  {t('dashboard.logTruckArrivalF3')}
                </button>
              </div>
            </div>

            {/* Phase 2 */}
            <div className="p-5 rounded-2xl border border-purple-200 bg-purple-50/40 space-y-3">
              <div className="flex items-center gap-2 text-purple-800">
                <Sun className="w-5 h-5" />
                <span className="font-black text-xs uppercase tracking-wider">{t('dashboard.phase2Midday800')}</span>
              </div>
              <h4 className="font-black text-slate-900 text-sm">{t('dashboard.openBiddingQuickTrades')}</h4>
              <p className="text-xs text-slate-600">
                {t('dashboard.highEnergyYardAuctionBuyer')}
              </p>
              <div className="pt-2">
                <button
                  onClick={() => setActiveTab('sales')}
                  className="w-full py-2 bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  {t('dashboard.startYardBiddingF4')}
                </button>
              </div>
            </div>

            {/* Phase 3 */}
            <div className="p-5 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800">
                <Sunset className="w-5 h-5" />
                <span className="font-black text-xs uppercase tracking-wider">{t('dashboard.phase3Evening200')}</span>
              </div>
              <h4 className="font-black text-slate-900 text-sm">{t('dashboard.billingRokadLedgerKhatoni')}</h4>
              <p className="text-xs text-slate-600">
                {t('dashboard.printingStatutoryApmcFormJ')}
              </p>
              <div className="pt-2">
                <button
                  onClick={() => setActiveTab('bahi-khata')}
                  className="w-full py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  {t('dashboard.openRokadCashbookF5')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* 4. Quick Action Buttons Grid */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="text-xs font-black text-slate-500 uppercase tracking-wider flex items-center justify-between">
          <span>{t('dashboard.lightningQuickActions')}</span>
          <span className="text-[11px] font-normal text-slate-400">{t('dashboard.clickAnyActionExecuteImmediately')}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <button
            onClick={() => setActiveTab('quick-trade')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-emerald-500 bg-slate-50 hover:bg-emerald-50/60 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <Zap className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('common.quick_trade')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.instantEntryF2')}</div>
          </button>

          <button
            onClick={() => setActiveTab('arrivals')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-blue-500 bg-slate-50 hover:bg-blue-50/60 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <Truck className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('common.arrivals')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.gatePassF3')}</div>
          </button>

          <button
            onClick={() => setActiveTab('sales')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-purple-500 bg-slate-50 hover:bg-purple-50/60 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <Gavel className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('common.sales')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.yardBiddingF4')}</div>
          </button>

          <button
            onClick={() => setActiveTab('bahi-khata')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-amber-500 bg-slate-50 hover:bg-amber-50/60 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <DollarSign className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('dashboard.recordRokad')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.cashOut')}</div>
          </button>

          <button
            onClick={() => setActiveTab('reports')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-rose-500 bg-slate-50 hover:bg-rose-50/60 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <FileText className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('dashboard.apmcTeepBill')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.legalBills')}</div>
          </button>

          <button
            onClick={() => setActiveTab('settings')}
            className="p-3.5 rounded-xl border border-slate-200 hover:border-slate-500 bg-slate-50 hover:bg-slate-100 transition-all text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="font-bold text-slate-900 text-xs">{t('dashboard.addMasterParty')}</div>
            <div className="text-[10px] text-slate-500">{t('dashboard.buyerFarmer')}</div>
          </button>
        </div>
      </div>

      {/* 5. Core KPI Telemetry Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Consignments */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>{t('dashboard.inwardConsignments')}</span>
            <Truck className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {arrivals.length} <span className="text-sm font-semibold text-slate-500">{t('dashboard.trucks')}</span>
          </div>
          <div className="text-xs text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100">
            <span>{t('dashboard.totalInwardBags')}</span>
            <span className="font-bold text-slate-800">{totalInwardBags.toLocaleString()}</span>
          </div>
        </div>

        {/* Card 2: Live Produce on Yard */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>{t('dashboard.liveProduceYard')}</span>
            <Package className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-600 font-mono">
            {totalRemainingBags.toLocaleString()} <span className="text-sm font-semibold text-slate-500">{t('dashboard.bags')}</span>
          </div>
          <div className="text-xs text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100">
            <span>{t('dashboard.activeAuctionLots')}</span>
            <span className="font-bold text-emerald-700">{activeLotsCount} {t('dashboard.text')} {totalLotsCount} {t('dashboard.lots')}</span>
          </div>
        </div>

        {/* Card 3: Rokad Cash in Hand */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>{t('dashboard.rokadCashHand')}</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className={`text-2xl font-black font-mono ${rokadClosing < 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
            {rokadClosing < 0 ? `-₹${Math.abs(rokadClosing).toLocaleString()}` : `₹${rokadClosing.toLocaleString()}`}
          </div>
          <div className="text-xs text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100">
            <span>{t('dashboard.counterCashbook')}</span>
            <span className="text-emerald-700 font-semibold font-mono">{t('dashboard.balanced')}</span>
          </div>
        </div>

        {/* Card 4: Outstanding Udhaar */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>{t('dashboard.debtorsOutstanding')}</span>
            <TrendingUp className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-600 font-mono">
            ₹{totalOutstanding.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100">
            <span>{t('dashboard.n15DaysOverdue')}</span>
            <span className="font-bold text-rose-700">{overdueAccounts.length} {t('dashboard.buyers')}</span>
          </div>
        </div>
      </div>

      {/* 6. Yard Auction Snapshot & Recent Arrivals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Active Lots on Mandi Yard */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gavel className="w-4 h-4 text-purple-700" />
              <h3 className="font-bold text-slate-900 text-sm">{t('dashboard.activeAuctionLotsYard')}</h3>
            </div>
            <button
              onClick={() => setActiveTab('sales')}
              className="text-xs font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
            >
              {t('dashboard.viewAllLots')} ({lots.length}) →
            </button>
          </div>

          <div className="divide-y divide-slate-100 flex-1 overflow-y-auto max-h-96">
            {lots.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                {t('dashboard.noActiveLotsYardYet')}
              </div>
            ) : (
              lots.slice(0, 5).map((lot) => {
                const totalB = lot.total_bags || lot.bags || 1;
                const remB = lot.remaining_bags !== undefined ? lot.remaining_bags : totalB;
                const percentRemaining = Math.round((remB / totalB) * 100);
                const isSoldOut = remB === 0;

                return (
                  <div key={lot.id} className="p-4 hover:bg-slate-50/60 transition-colors flex items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md">
                          {lot.lot_number || lot.id}
                        </span>
                        <span className="font-bold text-slate-900 text-sm truncate">{lot.commodity_name || t('dashboard.standardProduce')}</span>
                        {isSoldOut ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-800">
                            {t('dashboard.soldOut')}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800">
                            {t('dashboard.liveYard')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {t('dashboard.farmer')}: <strong className="text-slate-700">{lot.farmer_name}</strong> • {t('dashboard.truck')}: {lot.truck_no}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="font-black text-sm text-slate-900 font-mono">
                          {remB} <span className="text-xs font-normal text-slate-400">/ {totalB}</span>
                        </div>
                        <div className="w-24 bg-slate-200 rounded-full h-1.5 mt-1 overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full ${isSoldOut ? 'bg-emerald-500' : 'bg-purple-600'}`}
                            style={{ width: `${Math.min(100, Math.max(0, 100 - percentRemaining))}%` }}
                          />
                        </div>
                      </div>

                      {!isSoldOut && (
                        <button
                          onClick={() => setActiveTab('sales')}
                          className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-lg font-bold text-xs shadow-xs cursor-pointer"
                        >
                          {t('dashboard.hammer')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right 1 Col: APMC Bye-Laws & Statutory Mandi Deductions */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-sm border-b pb-3">
            <Scale className="w-4 h-4 text-emerald-700" />
            <span>{t('dashboard.apmcStatutoryRatesByeLaws')}</span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
              <span className="text-slate-600 font-medium">{t('dashboard.commissionArhat')}</span>
              <span className="font-mono font-bold text-emerald-700">{formatPct(rates.commissionPct)}</span>
            </div>
            <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
              <span className="text-slate-600 font-medium">{t('dashboard.buyerDami')}</span>
              <span className="font-mono font-bold text-blue-700">{formatPct(rates.damiPct)}</span>
            </div>
            <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
              <span className="text-slate-600 font-medium">{t('dashboard.apmcCessRdf')}</span>
              <span className="font-mono font-bold text-slate-800">{formatPct(rates.marketFeePct)} + {formatPct(rates.rdfPct)}</span>
            </div>
            <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
              <span className="text-slate-600 font-medium">{t('dashboard.palledariBoxUnloading')}</span>
              <span className="font-mono font-bold text-amber-700">{t('dashboard.perUnitAmount', { amount: formatRupee(rates.unloadingPalledariPerUnit) })}</span>
            </div>
            <div className="flex justify-between items-center p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-900">
              <span className="font-medium">{t('dashboard.latePaymentInterestAfterDays', { days: rates.creditDays })}</span>
              <span className="font-mono font-black text-rose-700">{t('dashboard.perAnnum', { pct: formatPct(rates.interestAnnualPct) })}</span>
            </div>
          </div>

          <div className="pt-2">
            <button
              onClick={() => setActiveTab('settings')}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {t('dashboard.configureAgencyRates')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
