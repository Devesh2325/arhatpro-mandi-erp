import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useProduceName } from '../utils/produce';
import { useTenant } from '../context/TenantContext';
import { 
  Truck, 
  Plus, 
  Search, 
  Filter, 
  Printer, 
  CheckCircle, 
  Clock, 
  AlertTriangle, 
  X, 
  Receipt, 
  Tag, 
  Calendar, 
  UserCheck,
  RotateCcw,
  Sparkles,
  ClipboardList,
  CheckCircle2,
  Package,
  ArrowRight,
  Ban
} from 'lucide-react';
import PartySearchSelect from '../components/PartySearchSelect';
import Modal from '../components/Modal';
import { todayIST } from '../utils/format';
import CancelReasonModal from '../components/CancelReasonModal';
import { useAuth } from '../context/AuthContext';
import { ListFooter, DateRangeFilter } from '../components/ListControls';

const REGISTER_PAGE = 50;

// registerOnly: show just the register of entries (new entries are made on the New Entry
// screen; onNewEntry opens it)
export default function Arrivals({ registerOnly = false, onNewEntry }) {
  const { t, localize } = useLanguage();
  const produceName = useProduceName();
  const { workspaceConfig } = useTenant();
  const { user, isImpersonating } = useAuth();
  const isAdmin = !isImpersonating && ['shop_admin', 'super_admin'].includes(user?.role);
  const [cancelArrivalTarget, setCancelArrivalTarget] = useState(null);
  const [activeView, setActiveView] = useState(registerOnly ? 'REGISTER' : 'FORM'); // 'FORM' (Default: Inline full-page entry form) | 'REGISTER' (Consignments Register)
  const [arrivals, setArrivals] = useState([]);
  const [commodities, setCommodities] = useState([]);
  const [varieties, setVarieties] = useState([]);
  const [farmerExpenses, setFarmerExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedArrival, setSelectedArrival] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  const initialFormData = {
    entry_date: todayIST(),
    inward_type: 'direct', // 'direct' (Direct Sale / Mandi Phad) | 'storage' (Cold Storage / Ripening Chamber / Godown)
    storage_location: '',
    unit: 'Crate (20kg)',
    driver_crates_in: '',
    driver_crates_out: '',
    farmer_crates_in: '',
    farmer_crates_returned: '',
    freight_payment_mode: 'cash',
    manual_lot_no: '',
    truck_no: '',
    driver_name: '',
    driver_mobile: '',
    farmer_name: '',
    farmer_party_id: '',
    farmer_phone: '',
    source_location: '',
    agent_name: '',
    agent_phone: '',
    commodity_id: '',
    variety: '',
    bags: '',
    gross_weight: '',
    arrival_rate: '',
    freight_amount: '',
    advance_paid: ''
  };

  const [formData, setFormData] = useState(initialFormData);

  // Register: loaded a page at a time, filtered on the server
  const [regFrom, setRegFrom] = useState('');
  const [regTo, setRegTo] = useState('');
  const [regTotal, setRegTotal] = useState(0);
  const [regHasMore, setRegHasMore] = useState(false);
  const [regSummary, setRegSummary] = useState(null);
  const [regLoadingMore, setRegLoadingMore] = useState(false);

  useEffect(() => {
    loadData();
  }, []);

  const registerParams = (offset) => ({
    paged: 1,
    limit: REGISTER_PAGE,
    offset,
    fromDate: regFrom,
    toDate: regTo,
    q: searchTerm.trim(),
    status: statusFilter === 'OPEN' ? 'open' : statusFilter === 'COMPLETED' ? 'done' : ''
  });

  const applyRegister = (res, append) => {
    const list = res.arrivals || [];
    setArrivals(prev => (append ? [...prev, ...list] : list));
    setRegTotal(res.total || 0);
    setRegHasMore(!!res.hasMore);
    if (res.summary) setRegSummary(res.summary);
  };

  const reloadRegister = async () => {
    try {
      applyRegister(await api.getArrivals(registerParams(0)), false);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    }
  };

  const loadMoreRegister = async () => {
    setRegLoadingMore(true);
    try {
      applyRegister(await api.getArrivals(registerParams(arrivals.length)), true);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setRegLoadingMore(false);
    }
  };

  // Filters change: reload the first page (search waits for typing to pause)
  const firstFilterRun = React.useRef(true);
  useEffect(() => {
    if (firstFilterRun.current) { firstFilterRun.current = false; return undefined; }
    const timer = setTimeout(reloadRegister, 350);
    return () => clearTimeout(timer);
  }, [regFrom, regTo, searchTerm, statusFilter]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [arrivalsRes, commsRes, varRes, expRes] = await Promise.all([
        api.getArrivals(registerParams(0)),
        api.getCommodities(),
        api.getVarieties().catch(() => []),
        api.getExpenses().catch(() => [])
      ]);
      applyRegister(arrivalsRes, false);
      setCommodities(commsRes.commodities || []);
      setVarieties(Array.isArray(varRes) ? varRes : []);

      const fExps = (Array.isArray(expRes) ? expRes : [])
        .filter(e => e.target === 'farmer' || e.target === 'both')
        .map(e => ({
          id: e.id,
          name: e.name,
          hindi_name: e.hindi_name,
          type: e.type,
          amount: e.default_amount || 0,
          enabled: true
        }));
      setFarmerExpenses(fExps);

      if (commsRes.commodities?.length > 0 && !formData.commodity_id) {
        setFormData(prev => ({ ...prev, commodity_id: commsRes.commodities[0].id }));
      }
    } catch (err) {
      console.error('Error loading arrivals:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleExpenseToggle = (idx, checked) => {
    setFarmerExpenses(prev => {
      const updated = [...prev];
      updated[idx].enabled = checked;
      return updated;
    });
  };

  const handleExpenseRateChange = (idx, val) => {
    setFarmerExpenses(prev => {
      const updated = [...prev];
      updated[idx].amount = parseFloat(val) || 0;
      return updated;
    });
  };

  const resetToFresh = () => {
    setFormData({
      ...initialFormData,
      commodity_id: commodities[0]?.id || ''
    });
    setMessage(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const selectedComm = commodities.find(c => c.id === formData.commodity_id);
      const activeExpenses = farmerExpenses.filter(e => e.enabled);

      const res = await api.createArrival({
        ...formData,
        entryDate: formData.entry_date,
        inward_type: formData.inward_type || 'direct',
        storage_location: formData.storage_location || '',
        driver_crates_in: parseInt(formData.driver_crates_in, 10) || 0,
        driver_crates_out: parseInt(formData.driver_crates_out, 10) || 0,
        farmer_crates_in: parseInt(formData.farmer_crates_in, 10) || 0,
        farmer_crates_returned: parseInt(formData.farmer_crates_returned, 10) || 0,
        freight_payment_mode: formData.freight_payment_mode || 'cash',
        unit: formData.unit || 'Crate (20kg)',
        farmer_phone: formData.farmer_phone,
        agent_name: formData.agent_name,
        agent_phone: formData.agent_phone,
        commodity_name: selectedComm?.name || selectedComm?.name_en || 'Produce',
        bags: parseInt(formData.bags, 10),
        gross_weight: parseFloat(formData.gross_weight) || 0,
        arrival_rate: parseFloat(formData.arrival_rate) || 0,
        freight_amount: parseFloat(formData.freight_amount) || 0,
        advance_paid: parseFloat(formData.advance_paid) || 0,
        manualLotNo: formData.manual_lot_no ? formData.manual_lot_no.trim() : null,
        variety: formData.variety ? formData.variety.trim() : '',
        customExpenses: activeExpenses
      });

      const lotCreated = res.lotId || res.manualLotNo || 'LOT-AUTO';
      setMessage({ 
        type: 'success', 
        text: t('arrivals.consignmentRegisteredSuccessfullyGeneratedLot', { lotCreated: lotCreated }),
        lotId: lotCreated
      });
      loadData();
      resetToFresh();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.registerConsignment') });
    } finally {
      setSubmitting(false);
    }
  };

  // Search and status are applied by the server; the register shows what it sent
  const filteredArrivals = arrivals;

  // Metric cards: totals of the whole filtered register (from the server), not just the loaded page
  const totalBags = regSummary ? regSummary.bags : arrivals.reduce((sum, a) => sum + (a.bags || 0), 0);
  const remainingBags = regSummary ? regSummary.remaining : arrivals.reduce((sum, a) => sum + (a.remaining_bags || 0), 0);
  const totalFreight = regSummary ? regSummary.freight : arrivals.reduce((sum, a) => sum + (a.freight_amount || 0), 0);
  const totalArrivalValue = regSummary ? regSummary.arrivalValue : arrivals.reduce((sum, a) => sum + ((a.bags || 0) * (parseFloat(a.arrival_rate) || 0)), 0);
  const isFiltered = !!(regFrom || regTo || searchTerm.trim() || statusFilter !== 'ALL');

  const totalInwardBagsEntered = parseInt(formData.bags, 10) || 0;
  const currentInwardValue = totalInwardBagsEntered * (parseFloat(formData.arrival_rate) || 0);
  const currentFreightDue = Math.max(0, (parseFloat(formData.freight_amount) || 0) - (parseFloat(formData.advance_paid) || 0));

  return (
    <div className="space-y-6">
      <datalist id="arrival-varieties-list">
        {varieties.map(v => (
          <option key={v.id} value={v.name}>
            {v.commodity_name ? `${v.commodity_name} - ` : ''}{v.name} {v.grade ? `(${v.grade})` : ''}
          </option>
        ))}
      </datalist>

      {/* Top Navigation Tabs: New Entry vs Register */}
      {!registerOnly && (
      <div className="flex border-b border-gray-200 gap-2 overflow-x-auto pb-1 text-xs font-bold select-none">
        <button
          type="button"
          onClick={() => { setActiveView('FORM'); setMessage(null); }}
          className={`px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
            activeView === 'FORM'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Truck className="w-4 h-4 text-emerald-400" />
          <span>{t('arrivals.n1NewInwardEntryForm')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 font-bold">
            {t('arrivals.liveForm')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveView('REGISTER'); setMessage(null); }}
          className={`px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all cursor-pointer ${
            activeView === 'REGISTER'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <ClipboardList className="w-4 h-4 text-blue-400" />
          <span>{t('arrivals.n2InwardConsignmentsRegister')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-700 font-bold border border-slate-200">
            {regTotal} {t('arrivals.trucks')}
          </span>
        </button>
      </div>
      )}

      {message && (
        <div className={`p-4 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold shadow-xs ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-900 border border-emerald-300' : 'bg-rose-50 text-rose-900 border border-rose-300'
        }`}>
          <div className="flex items-center gap-2.5">
            {message.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />}
            <span>{message.text}</span>
          </div>
          {message.lotId && activeView === 'FORM' && (
            <button
              type="button"
              onClick={() => setActiveView('REGISTER')}
              className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold shrink-0 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{t('arrivals.viewRegister')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* ================= VIEW 1: DIRECT FULL-PAGE INWARD FORM (LIKE QUICK TRADE) ================= */}
      {activeView === 'FORM' && (
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-base">
                  🚚
                </span>
                <h1 className="text-xl font-black text-slate-900">
                  {t('arrivals.inwardConsignmentTruckArrivalEngine')}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {t('arrivals.directFormMode')}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {t('arrivals.recordVehicleEntryGatePass')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={resetToFresh}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200"
                title={t('arrivals.clearAllFieldsFreshConsignment')}
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                {t('arrivals.freshForm')}
              </button>

              <button
                type="button"
                onClick={() => setActiveView('REGISTER')}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <ClipboardList className="w-3.5 h-3.5 text-slate-300" />
                <span>{t('arrivals.viewRegister2')} ({regTotal})</span>
              </button>
            </div>
          </div>

          {/* Quick Real-Time Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  {t('arrivals.inwardBagsCrates')}
                </span>
                <span className="text-xl font-black text-slate-800 font-mono mt-0.5 block">
                  {totalInwardBagsEntered ? t('arrivals.bags', { totalInwardBagsEntered: totalInwardBagsEntered }) : t('arrivals.n0Bags')}
                </span>
              </div>
              <span className="text-2xl p-2 bg-slate-50 rounded-xl border border-slate-100">📦</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  {t('arrivals.totalInwardValuation')}
                </span>
                <span className="text-xl font-black text-emerald-700 font-mono mt-0.5 block">
                  ₹{currentInwardValue.toLocaleString('en-IN')}
                </span>
              </div>
              <span className="text-2xl p-2 bg-emerald-50 rounded-xl border border-emerald-100">💰</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  {t('arrivals.freightBalancePayable')}
                </span>
                <span className="text-xl font-black text-amber-700 font-mono mt-0.5 block">
                  ₹{currentFreightDue.toLocaleString('en-IN')}
                </span>
              </div>
              <span className="text-2xl p-2 bg-amber-50 rounded-xl border border-amber-100">🚚</span>
            </div>
          </div>

          {/* Direct Full-Page Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            
            {/* Card 1: Consignment Date & Lot Number */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Calendar className="w-4 h-4 text-emerald-700" />
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('arrivals.n1ConsignmentDateLotIdentifier')}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                    {t('arrivals.entryDate')}
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.entry_date}
                    onChange={(e) => setFormData({ ...formData, entry_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block">{t('arrivals.defaultsTodayCanSelectBackdate')}</span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {t('arrivals.lotNumberManualAuto')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('arrivals.eGLotA101Blank')}
                    value={formData.manual_lot_no}
                    onChange={(e) => setFormData({ ...formData, manual_lot_no: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono uppercase font-black text-indigo-900 bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-1 block">{t('arrivals.leaveBlankAutoGenerateLot')}</span>
                </div>
              </div>

              {/* Inward Destination & Storage Flow (Direct Sale vs Storage / Chamber) */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  {t('arrivals.inwardFlowDestination')}
                </label>
                <div className={`grid grid-cols-1 ${workspaceConfig?.showChambers !== false ? 'sm:grid-cols-2' : ''} gap-3`}>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, inward_type: 'direct' })}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                      formData.inward_type === 'direct'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="font-black text-xs flex items-center gap-1.5">
                        <span>⚡ {t('arrivals.directSaleYardAuction')}</span>
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{t('arrivals.sameDayAuctionImmediateSale')}</p>
                    </div>
                    {formData.inward_type === 'direct' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                  </button>

                  {workspaceConfig?.showChambers !== false && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, inward_type: 'storage' })}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                        formData.inward_type === 'storage'
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <p className="font-black text-xs flex items-center gap-1.5">
                          <span>❄️ {t('arrivals.storageRipeningChamberGodown')}</span>
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">{t('arrivals.indirectFutureSaleChamberStorage')}</p>
                      </div>
                      {formData.inward_type === 'storage' && <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />}
                    </button>
                  )}
                </div>

                {formData.inward_type === 'storage' && (
                  <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                    <div>
                      <label className="block text-xs font-bold text-indigo-950 mb-1">
                        {t('arrivals.chamberStorageLocation')}
                      </label>
                      <input
                        type="text"
                        placeholder={t('arrivals.eGChamber4Ripening')}
                        value={formData.storage_location}
                        onChange={(e) => setFormData({ ...formData, storage_location: e.target.value })}
                        className="w-full px-3 py-2 border border-indigo-300 rounded-xl text-xs font-bold text-indigo-950 bg-white focus:ring-2 focus:ring-indigo-600 outline-none"
                      />
                    </div>
                    <div className="flex items-center text-[11px] text-indigo-800 leading-tight">
                      <span>💡 <strong>{t('arrivals.bananaColdStorage')}</strong> {t('arrivals.malWillStoredChamberCrate')}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Vehicle & Transport Logistics */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Truck className="w-4 h-4 text-emerald-700" />
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('arrivals.n2VehicleDriverTransportDetails')}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.truckNumber')}</label>
                  <input
                    type="text"
                    required
                    placeholder={t('arrivals.eGDl01Ab')}
                    value={formData.truck_no}
                    onChange={(e) => setFormData({ ...formData, truck_no: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs uppercase font-mono font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.driverName')}</label>
                  <input
                    type="text"
                    placeholder={t('arrivals.driverName')}
                    value={formData.driver_name}
                    onChange={(e) => setFormData({ ...formData, driver_name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.driverMobile')}</label>
                  <input
                    type="text"
                    placeholder={t('arrivals.n10DigitMobile')}
                    value={formData.driver_mobile}
                    onChange={(e) => setFormData({ ...formData, driver_mobile: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-1">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.totalFreight')}</label>
                  <input
                    type="number"
                    placeholder="₹ 0"
                    value={formData.freight_amount}
                    onChange={(e) => setFormData({ ...formData, freight_amount: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-semibold focus:ring-2 focus:ring-emerald-600 outline-none bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.freightAdvance')}</label>
                  <input
                    type="number"
                    placeholder="₹ 0"
                    value={formData.advance_paid}
                    onChange={(e) => setFormData({ ...formData, advance_paid: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-semibold focus:ring-2 focus:ring-emerald-600 outline-none bg-white text-amber-700"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-500 mb-1">{t('arrivals.balanceFreightDue')}</label>
                  <div className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-black text-rose-700">
                    ₹{currentFreightDue.toLocaleString('en-IN')}
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.freightSettlementHead')}</label>
                  <select
                    value={formData.freight_payment_mode}
                    onChange={(e) => setFormData({ ...formData, freight_payment_mode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                  >
                    <option value="cash">💵 {t('arrivals.cashRokadPaidCash')}</option>
                    <option value="bank">🏦 {t('arrivals.bankUpiPaid')}</option>
                    <option value="driver_ledger">🚚 {t('arrivals.driverLedgerPayable')}</option>
                    <option value="deduct_farmer">🌾 {t('arrivals.deductFarmer')}</option>
                  </select>
                </div>
              </div>

              {/* Crate & Driver Accounting Box */}
              {workspaceConfig?.showCrates !== false && (
                <div className="bg-amber-50/60 p-3.5 rounded-2xl border border-amber-200/80 space-y-2 mt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <span>📦 {t('arrivals.crateDriverAccounting')}</span>
                    </span>
                    <span className="text-[10px] text-amber-700 font-mono">
                      {t('arrivals.crateOutBalance')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.driverCrates')}
                      </label>
                      <input
                        type="number"
                        placeholder={t('common.example', { value: '350' })}
                        value={formData.driver_crates_in}
                        onChange={(e) => setFormData({ ...formData, driver_crates_in: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-amber-500 outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.emptyCratesReturned')}
                      </label>
                      <input
                        type="number"
                        placeholder={t('common.example', { value: '50' })}
                        value={formData.driver_crates_out}
                        onChange={(e) => setFormData({ ...formData, driver_crates_out: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-amber-500 outline-none bg-white text-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.netBalanceCrates')}
                      </label>
                      <div className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-xl text-xs font-mono font-black text-amber-900 flex items-center justify-between">
                        <span>{(parseInt(formData.driver_crates_in, 10) || 0) - (parseInt(formData.driver_crates_out, 10) || 0)} {t('arrivals.crates')}</span>
                        <span className="text-[10px] text-slate-400">{t('arrivals.balance')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Card 3: Farmer & Agent Details */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <UserCheck className="w-4 h-4 text-emerald-700" />
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('arrivals.n3FarmerCommissionAgentLogistics')}
                </h2>
              </div>

              {/* Farmer Section */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-1">
                  <PartySearchSelect
                    partyType="Farmer"
                    label={t('arrivals.farmerProducer')}
                    required
                    value={formData.farmer_name}
                    placeholder={t('arrivals.searchAddFarmer')}
                    onChange={(name, party) => {
                      setFormData(prev => ({
                        ...prev,
                        farmer_name: name,
                        farmer_party_id: party?.id || '',
                        farmer_phone: party?.mobile || prev.farmer_phone,
                        source_location: party?.city || prev.source_location
                      }));
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('arrivals.farmerPhone')}</label>
                  <input
                    type="text"
                    placeholder={t('common.example', { value: '98160...' })}
                    value={formData.farmer_phone}
                    onChange={(e) => setFormData({ ...formData, farmer_phone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">{t('arrivals.sourceMandiLocation')}</label>
                  <input
                    type="text"
                    placeholder={t('arrivals.eGShimlaNashik')}
                    value={formData.source_location}
                    onChange={(e) => setFormData({ ...formData, source_location: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
              </div>

              {/* Agent Section */}
              {workspaceConfig?.showAgent !== false && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                  <div>
                    <PartySearchSelect
                      partyType="Agent"
                      label={t('arrivals.agentBrokerOptional')}
                      value={formData.agent_name}
                      placeholder={t('arrivals.searchAddAgent')}
                      onChange={(name, party) => {
                        setFormData(prev => ({
                          ...prev,
                          agent_name: name,
                          agent_phone: party?.mobile || prev.agent_phone
                        }));
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">{t('arrivals.agentMobile')}</label>
                    <input
                      type="text"
                      placeholder={t('common.example', { value: '98765...' })}
                      value={formData.agent_phone}
                      onChange={(e) => setFormData({ ...formData, agent_phone: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Farmer Crate Accounting Box */}
              {workspaceConfig?.showCrates !== false && (
                <div className="bg-emerald-50/60 p-3.5 rounded-2xl border border-emerald-200/80 space-y-2 mt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <span>🌾 {t('arrivals.growerCrateAccounting')}</span>
                    </span>
                    <span className="text-[10px] text-emerald-700 font-mono">
                      {t('arrivals.farmerCratesReturnBal')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.cratesReceivedFarmer')}
                      </label>
                      <input
                        type="number"
                        placeholder={t('common.example', { value: '350' })}
                        value={formData.farmer_crates_in}
                        onChange={(e) => setFormData({ ...formData, farmer_crates_in: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.emptyCratesReturnedFarmer')}
                      </label>
                      <input
                        type="number"
                        placeholder={t('common.example', { value: '50' })}
                        value={formData.farmer_crates_returned}
                        onChange={(e) => setFormData({ ...formData, farmer_crates_returned: e.target.value })}
                        className="w-full px-3 py-1.5 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-emerald-500 outline-none bg-white text-emerald-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {t('arrivals.netCratesDueFarmer')}
                      </label>
                      <div className="w-full px-3 py-1.5 bg-white border border-emerald-300 rounded-xl text-xs font-mono font-black text-emerald-900 flex items-center justify-between">
                        <span>{(parseInt(formData.farmer_crates_in, 10) || 0) - (parseInt(formData.farmer_crates_returned, 10) || 0)} {t('arrivals.crates')}</span>
                        <span className="text-[10px] text-slate-400">{t('arrivals.balance')}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Card 4: Commodity, Variety & Quantity */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Package className="w-4 h-4 text-emerald-700" />
                <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('arrivals.n4CommodityQualityGradeQuantity')}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.commodity')}</label>
                  <select
                    value={formData.commodity_id}
                    onChange={(e) => setFormData({ ...formData, commodity_id: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-emerald-600 outline-none bg-white"
                  >
                    {commodities.map((c) => (
                      <option key={c.id} value={c.id}>{localize(c.name, c.hindi_name)}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    {t('arrivals.varietyGrade')}
                  </label>
                  <input
                    type="text"
                    list="arrival-varieties-list"
                    placeholder={t('arrivals.selectTypeVarietyEG')}
                    value={formData.variety}
                    onChange={(e) => setFormData({ ...formData, variety: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-600 outline-none bg-white font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.totalQuantity')}</label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder={t('common.example', { value: '500' })}
                    value={formData.bags}
                    onChange={(e) => setFormData({ ...formData, bags: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.packagingUnit')}</label>
                  <select
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold focus:ring-2 focus:ring-emerald-600 outline-none bg-white"
                  >
                    <option value="Crate (20kg)">📦 {t('arrivals.crate20kg')}</option>
                    <option value="Banana Crate (15kg)">🍌 {t('arrivals.bananaCrate15kg')}</option>
                    <option value="Box (20kg)">📦 {t('arrivals.box20kg')}</option>
                    <option value="Bunch">🌴 {t('arrivals.bunch')}</option>
                    <option value="Sack (50kg)">🌾 {t('arrivals.sackBag50kg')}</option>
                    <option value="Quintal">⚖️ {t('arrivals.quintal')}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{t('arrivals.grossWeightQntl')}</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder={t('common.example', { value: '100.5' })}
                    value={formData.gross_weight}
                    onChange={(e) => setFormData({ ...formData, gross_weight: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>
              </div>

              {/* Kisan Awak Rate / Purchase Rate */}
              <div className="bg-emerald-50/80 p-4 rounded-2xl border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-emerald-950 uppercase tracking-wider">
                    {t('arrivals.kisanArrivalRateUnit')}
                  </label>
                  <span className="text-xs text-emerald-700 font-medium">
                    {Number(formData.arrival_rate) > 0 ? t('arrivals.pakkiArhatMerchantPurchase') : t('arrivals.leaveBlankKachchiArhatCommission')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-bold">₹</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder={t('arrivals.n0AwakRatePerBag')}
                      value={formData.arrival_rate}
                      onChange={(e) => setFormData({ ...formData, arrival_rate: e.target.value })}
                      className="w-full pl-8 pr-3 py-2 border border-emerald-300 rounded-xl text-sm font-mono font-bold text-emerald-950 focus:ring-2 focus:ring-emerald-500 outline-none bg-white"
                    />
                  </div>
                  <div className="text-xs bg-white px-3.5 py-2.5 rounded-xl border border-emerald-100 flex items-center justify-between font-mono">
                    <span className="text-slate-500">{t('arrivals.totalInwardCost')}</span>
                    <span className="font-black text-emerald-800 text-base">
                      ₹{currentInwardValue.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 5: Mandi Farmer Expenses & Deductions Checklist */}
            {farmerExpenses.length > 0 && (
              <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-emerald-700" />
                    <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      {t('arrivals.n5FarmerExpensesMandiDeductions')}
                    </h2>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {t('arrivals.loadedSettingsEditable')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {farmerExpenses.map((exp, idx) => (
                    <div key={exp.id || idx} className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800 select-none">
                        <input
                          type="checkbox"
                          checked={exp.enabled}
                          onChange={(e) => handleExpenseToggle(idx, e.target.checked)}
                          className="rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <span>{localize(exp.name, exp.hindi_name)}</span>
                      </label>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 font-mono text-[10px]">
                          {exp.type === 'per_unit' ? t('arrivals.unit') : exp.type === 'percentage' ? '%' : '₹'}
                        </span>
                        <input
                          type="number"
                          step="any"
                          value={exp.amount}
                          onChange={(e) => handleExpenseRateChange(idx, e.target.value)}
                          className="w-16 px-1.5 py-0.5 border border-slate-300 rounded-lg font-mono text-right text-xs bg-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Bottom Form Actions Bar */}
            <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                {t('arrivals.submittingWillRecordVehicleArrival')}
              </div>
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={resetToFresh}
                  className="px-4 py-2.5 border border-slate-300 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  {t('arrivals.resetForm')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 sm:flex-none px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-xs shadow-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Truck className="w-4 h-4" />
                  {submitting ? t('arrivals.registeringConsignment') : t('arrivals.confirmRegisterInwardArrivalF3')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ================= VIEW 2: INWARD REGISTER & CONSIGNMENT HISTORY ================= */}
      {activeView === 'REGISTER' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
                <Truck className="w-7 h-7 text-indigo-600" />
                {t('arrivals.inwardConsignmentsRegister')}
              </h1>
              <p className="text-sm text-gray-500 mt-1">
                {t('arrivals.trackInwardFruitVegetableTrucks')}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  if (registerOnly) { if (onNewEntry) onNewEntry(); return; }
                  setActiveView('FORM');
                  setMessage(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl shadow-xs transition-colors cursor-pointer text-xs"
              >
                <Plus className="w-4 h-4" />
                {registerOnly ? t('newEntry.title') : t('arrivals.newTruckArrivalForm')}
              </button>
            </div>
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('arrivals.totalConsignments')}</span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-black text-gray-900">{regTotal} {t('arrivals.trucks')}</span>
                <span className="text-xs text-indigo-600 font-semibold bg-indigo-50 px-2 py-0.5 rounded">{isFiltered ? t('arrivals.filtered') : t('arrivals.allTime')}</span>
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('arrivals.liveUnsoldBags')}</span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-black text-amber-600">{remainingBags.toLocaleString()} <span className="text-sm font-normal text-gray-500">/ {totalBags.toLocaleString()}</span></span>
                <span className="text-xs text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded">{t('arrivals.yard')}</span>
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('arrivals.totalInwardValue')}</span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-black text-emerald-700 font-mono">₹{totalArrivalValue.toLocaleString()}</span>
                <span className="text-xs text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded">{t('arrivals.arrivalCost')}</span>
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('arrivals.freightRecorded')}</span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-black text-slate-800">₹{totalFreight.toLocaleString()}</span>
                <span className="text-xs text-slate-700 font-semibold bg-slate-50 px-2 py-0.5 rounded">{t('arrivals.paidDue')}</span>
              </div>
            </div>
          </div>

          {/* Filters & Search */}
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={t('arrivals.searchTruckNumberFarmerName')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                <Filter className="w-4 h-4" /> {t('arrivals.filter')}
              </div>
              {['ALL', 'OPEN', 'COMPLETED'].map((filter) => (
                <button
                  key={filter}
                  onClick={() => setStatusFilter(filter)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === filter
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {filter === 'ALL' ? t('common.all') : filter === 'OPEN' ? t('arrivals.activeLots') : t('arrivals.completed')}
                </button>
              ))}
            </div>
          </div>
          <div className="bg-white px-4 py-3 rounded-2xl border border-gray-200 shadow-xs">
            <DateRangeFilter fromDate={regFrom} toDate={regTo} onChange={(f, to) => { setRegFrom(f); setRegTo(to); }} />
          </div>

          {/* Consignments Table */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-gray-600">
                <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
                  <tr>
                    <th className="py-3.5 px-4">{t('arrivals.lotDate')}</th>
                    <th className="py-3.5 px-4">{t('arrivals.truckDriver')}</th>
                    <th className="py-3.5 px-4">{t('arrivals.farmerOrigin')}</th>
                    <th className="py-3.5 px-4">{t('common.commodity')}</th>
                    <th className="py-3.5 px-4 text-center">{t('arrivals.bagsCrates')}</th>
                    <th className="py-3.5 px-4 text-right">{t('arrivals.arrivalRate')}</th>
                    <th className="py-3.5 px-4">{t('arrivals.freight')}</th>
                    <th className="py-3.5 px-4 text-center">{t('common.status')}</th>
                    <th className="py-3.5 px-4 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loading ? (
                    <tr>
                      <td colSpan="9" className="text-center py-10 text-gray-400">{t('arrivals.loadingConsignments')}</td>
                    </tr>
                  ) : filteredArrivals.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="text-center py-10 text-gray-400">
                        {t('arrivals.noInwardConsignmentsFoundMatching')}
                      </td>
                    </tr>
                  ) : (
                    filteredArrivals.map((arr) => {
                      const balanceFreight = (arr.freight_amount || 0) - (arr.advance_paid || 0);
                      const isSoldOut = arr.remaining_bags === 0;

                      return (
                        <tr key={arr.id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-gray-900">
                            <div className="flex items-center gap-1.5">
                              <Tag className="w-3.5 h-3.5 text-indigo-600" />
                              <span>{arr.manual_lot_no || arr.lot_number}</span>
                            </div>
                            <span className="text-[11px] font-normal text-gray-400 block mt-0.5">
                              {new Date(arr.arrival_date).toLocaleDateString('en-IN')}
                            </span>
                            {arr.inward_type === 'storage' ? (
                              <span className="inline-block mt-1 bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] px-1.5 py-0.5 rounded font-black font-sans">
                                ❄️ {arr.storage_location || t('arrivals.storageChamber')}
                              </span>
                            ) : (
                              <span className="inline-block mt-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] px-1.5 py-0.5 rounded font-bold font-sans">
                                {t('arrivals.directYardSale')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-gray-800 uppercase font-mono">{arr.truck_no}</span>
                            {arr.driver_name && (
                              <span className="text-xs text-gray-500 block">
                                {arr.driver_name} {arr.driver_mobile ? `(${arr.driver_mobile})` : ''}
                              </span>
                            )}
                            {Number(arr.driver_crates_in) > 0 && (
                              <span className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono font-bold block w-fit mt-0.5">
                                {t('arrivals.crates2')}{arr.driver_crates_in} / -{arr.driver_crates_out || 0} {t('arrivals.bal')} {arr.driver_crates_balance || 0})
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-semibold text-gray-900">{arr.farmer_name}</span>
                            {arr.source_location && (
                              <span className="text-xs text-gray-400 block">{arr.source_location}</span>
                            )}
                            {arr.agent_name && (
                              <span className="text-[10px] text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded font-bold block w-fit mt-0.5">
                                {t('arrivals.agent')} {arr.agent_name}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-medium text-gray-900">{produceName(arr.commodity_name)}</span>
                            {arr.variety && (
                              <span className="text-xs text-gray-500 block">{arr.variety}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="font-bold text-gray-900">{arr.remaining_bags}</span>
                            <span className="text-xs text-gray-400 block">/ {arr.bags} {t('arrivals.total')}</span>
                            {arr.wastage_qty > 0 && (
                              <span className="text-[10px] text-rose-700 font-semibold block">{t('arrivals.wastageQty', { qty: arr.wastage_qty })}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold">
                            {Number(arr.arrival_rate) > 0 ? (
                              <div>
                                <span className="text-emerald-700 font-bold">₹{arr.arrival_rate}{t('arrivals.nag')}</span>
                                <span className="text-[10px] text-gray-400 block font-normal">
                                  {t('arrivals.tot')}{(Number(arr.total_arrival_amount) || (Number(arr.arrival_rate) * Number(arr.bags))).toLocaleString()}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-gray-400 italic font-sans">{t('arrivals.kachchiArhat')}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs">
                            <div className="font-semibold text-gray-800">{t('arrivals.tot')}{arr.freight_amount || 0}</div>
                            {balanceFreight > 0 ? (
                              <span className="text-rose-600 font-bold block">{t('arrivals.due')}{balanceFreight}</span>
                            ) : (
                              <span className="text-emerald-600 font-bold block">{t('arrivals.paidFull')}</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                              isSoldOut 
                                ? 'bg-gray-100 text-gray-700' 
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                              {isSoldOut ? <CheckCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                              {isSoldOut ? t('arrivals.soldOut') : t('arrivals.activeYard')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              onClick={() => setSelectedArrival(arr)}
                              className="p-1.5 hover:bg-gray-100 text-gray-500 hover:text-indigo-600 rounded-lg transition-colors cursor-pointer"
                              title={t('arrivals.printGateInwardPass')}
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {isAdmin && (
                              <button
                                onClick={() => setCancelArrivalTarget(arr)}
                                className="p-1.5 hover:bg-rose-50 text-gray-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                                title={t('arrivals.cancelArrival')}
                              >
                                <Ban className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {!loading && (
              <ListFooter shown={arrivals.length} total={regTotal} hasMore={regHasMore} loading={regLoadingMore} onLoadMore={loadMoreRegister} />
            )}
          </div>
        </div>
      )}

      {/* Print Gate Pass Modal */}
      {selectedArrival && (
        <Modal onClose={() => setSelectedArrival(null)} printable className="max-w-lg rounded-2xl border border-gray-200 overflow-hidden flex flex-col">
          <div className="p-6 space-y-4 print:p-0" id="gate-pass-print">
            <div className="text-center border-b pb-4">
              <div className="text-xl font-black text-gray-900 tracking-wide uppercase">{t('arrivals.apmcGateInwardSlip')}</div>
              <div className="text-xs text-gray-500">{t('arrivals.mandiYardConsignmentClearanceBilti')}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="font-bold text-gray-500">{t('arrivals.lotNo')}</span> <span className="font-mono font-black">{selectedArrival.lot_number}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.date')}</span> {new Date(selectedArrival.arrival_date).toLocaleString('en-IN')}</div>
              <div><span className="font-bold text-gray-500">{t('arrivals.truckNo')}</span> <span className="font-bold">{selectedArrival.truck_no}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.driver')}</span> {selectedArrival.driver_name || 'N/A'}</div>
              <div><span className="font-bold text-gray-500">{t('arrivals.farmer')}</span> <span className="font-bold">{selectedArrival.farmer_name}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.origin')}</span> {selectedArrival.source_location || 'N/A'}</div>
              <div><span className="font-bold text-gray-500">{t('arrivals.produce')}</span> {produceName(selectedArrival.commodity_name)}</div>
              <div><span className="font-bold text-gray-500">{t('arrivals.inwardBags')}</span> <span className="font-bold">{selectedArrival.bags}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.arrivalRate2')}</span> <span className="font-bold text-emerald-700">{Number(selectedArrival.arrival_rate) > 0 ? t('arrivals.nag2', { arrival_rate: selectedArrival.arrival_rate }) : t('arrivals.kachchiArhatConsignment')}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.inwardValue')}</span> <span className="font-bold text-emerald-700">{Number(selectedArrival.arrival_rate) > 0 ? `₹${(Number(selectedArrival.total_arrival_amount) || (Number(selectedArrival.arrival_rate) * Number(selectedArrival.bags))).toLocaleString()}` : 'N/A'}</span></div>
              <div><span className="font-bold text-gray-500">{t('arrivals.freightTotal')}</span> ₹{selectedArrival.freight_amount}</div>
              <div><span className="font-bold text-gray-500">{t('arrivals.advancePaid')}</span> ₹{selectedArrival.advance_paid}</div>
            </div>
            <div className="border-t pt-3 flex justify-between text-xs font-semibold text-gray-500">
              <div>{t('arrivals.driverSignature')}</div>
              <div>{t('arrivals.munshiArhatiya')}</div>
            </div>
          </div>
          <div className="p-4 bg-gray-50 border-t flex justify-end gap-2 print:hidden">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold"
            >
              <Printer className="w-4 h-4" /> {t('arrivals.printGateSlip')}
            </button>
            <button
              onClick={() => setSelectedArrival(null)}
              className="px-4 py-2 bg-gray-200 text-gray-800 rounded-lg text-xs font-bold"
            >
              {t('common.close')}
            </button>
          </div>
        </Modal>
      )}

      {cancelArrivalTarget && (
        <CancelReasonModal
          title={t('arrivals.cancelArrivalTitle')}
          details={`${cancelArrivalTarget.manual_lot_no || cancelArrivalTarget.lot_number || ''} · ${cancelArrivalTarget.truck_no || ''} · ${cancelArrivalTarget.farmer_name || ''}`}
          onConfirm={async (reason) => {
            await api.cancelArrival(cancelArrivalTarget.id, reason);
            setCancelArrivalTarget(null);
            setMessage({ type: 'success', text: t('arrivals.arrivalCancelled') });
            loadData();
          }}
          onClose={() => setCancelArrivalTarget(null)}
        />
      )}
    </div>
  );
}
