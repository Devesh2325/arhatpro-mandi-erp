import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useProduceName } from '../utils/produce';
import { useSearchPrefill } from '../utils/searchPrefill';
import { useTenant } from '../context/TenantContext';
import { getTenantRates, formatPct } from '../utils/rates';
import { Gavel, Plus, Search, Filter, ShoppingBag, User, CheckCircle, Clock, FileText, ArrowRight, X, AlertCircle, Calendar, Scale, Trash2, MessageCircle } from 'lucide-react';
import PartySearchSelect from '../components/PartySearchSelect';
import Modal from '../components/Modal';
import { todayIST, formatRupees } from '../utils/format';
import CancelReasonModal from '../components/CancelReasonModal';
import { useAuth } from '../context/AuthContext';
import { calcSaleAmount, previewBill, savedSaleBill, rateBasisKey } from '../utils/bill';
import { openWhatsApp } from '../utils/whatsapp';
import { ListFooter, DateRangeFilter } from '../components/ListControls';

const SOLD_PAGE = 30;

export default function Sales() {
  const { t } = useLanguage();
  const produceName = useProduceName();
  const { user, isImpersonating } = useAuth();
  const isAdmin = !isImpersonating && ['shop_admin', 'super_admin'].includes(user?.role);
  const canWrite = !isImpersonating;
  const [cancelSaleTarget, setCancelSaleTarget] = useState(null);
  const { currentTenant, activeTenant } = useTenant();
  const tenant = currentTenant || activeTenant;
  const rates = getTenantRates(tenant);
  const firmDamiPct = String(rates.damiPct);
  // Live lots are always all loaded; sold lots a page at a time, optionally by date
  const [liveLots, setLiveLots] = useState([]);
  const [soldLots, setSoldLots] = useState([]);
  const [soldTotal, setSoldTotal] = useState(0);
  const [soldHasMore, setSoldHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [soldFrom, setSoldFrom] = useState(todayIST(-29));
  const [soldTo, setSoldTo] = useState('');
  const [parties, setParties] = useState([]);
  const [commodities, setCommodities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL'); // ALL, ACTIVE, SOLD

  // Quick search (Ctrl+K) picked a stock lot: show just that lot
  useSearchPrefill('sales', ({ q }) => {
    setFilterStatus('ALL');
    setSearchTerm(q || '');
  });
  const [selectedLotForSale, setSelectedLotForSale] = useState(null);
  const [selectedSplitForPurcha, setSelectedSplitForPurcha] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);
  // Wastage / shortage write-off for one lot
  const [wastageLot, setWastageLot] = useState(null);
  const [wastageForm, setWastageForm] = useState({ quantity: '', type: 'wastage', reason: '', date: todayIST() });
  const [wastageList, setWastageList] = useState([]);
  const [wastageError, setWastageError] = useState('');
  const [cancelAdjustment, setCancelAdjustment] = useState(null);

  const emptySaleForm = {
    entry_date: todayIST(),
    buyer_party_id: '',
    buyer_name: '',
    bags_sold: '',
    sale_rate: '',
    rate_basis: 'unit',
    gross_weight: '',
    tare_weight: '',
    brokerage_rate: firmDamiPct,
    payment_terms: '15_days',
    crates_issued: '',
    crates_returned: ''
  };
  const [saleForm, setSaleForm] = useState(emptySaleForm);

  useEffect(() => {
    loadData();
  }, [soldFrom, soldTo]);

  const loadSold = (offset) => api.getSalesLots({ status: 'sold', paged: 1, limit: SOLD_PAGE, offset, fromDate: soldFrom, toDate: soldTo });

  const loadData = async () => {
    setLoading(true);
    try {
      const [liveRes, soldRes, partiesRes, commRes] = await Promise.all([
        api.getSalesLots({ status: 'live' }),
        loadSold(0),
        api.getParties(),
        api.getCommodities().catch(() => [])
      ]);
      setLiveLots(liveRes.lots || []);
      setSoldLots(soldRes.lots || []);
      setSoldTotal(soldRes.total || 0);
      setSoldHasMore(!!soldRes.hasMore);
      setParties(partiesRes.parties || []);
      setCommodities(Array.isArray(commRes) ? commRes : []);
    } catch (err) {
      console.error('Failed to load sales lots:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreSold = async () => {
    setLoadingMore(true);
    try {
      const res = await loadSold(soldLots.length);
      setSoldLots(prev => [...prev, ...(res.lots || [])]);
      setSoldTotal(res.total || 0);
      setSoldHasMore(!!res.hasMore);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoadingMore(false);
    }
  };

  const lots = [...liveLots, ...soldLots];

  // Commodity master row for a lot (for default bag weight and katauti)
  const commodityOf = (lot) => {
    const name = String(lot?.commodity_name || '').trim().toLowerCase();
    return commodities.find(c => String(c.name_en || '').trim().toLowerCase() === name || String(c.name_hi || '').trim() === String(lot?.commodity_name || '').trim());
  };

  // Switching to a weight basis fills in gross weight and katauti from the commodity master
  const setRateBasis = (basis) => {
    setSaleForm(prev => {
      const next = { ...prev, rate_basis: basis };
      if (basis !== 'unit' && !prev.gross_weight) {
        const c = commodityOf(selectedLotForSale);
        const qty = parseInt(prev.bags_sold, 10) || 0;
        const unitKg = parseFloat(c?.unit_weight_kg) || 0;
        const tareKg = parseFloat(c?.tare_deduction_kg) || 0;
        if (unitKg > 0 && qty > 0) next.gross_weight = String(Math.round(unitKg * qty * 100) / 100);
        if (tareKg > 0 && qty > 0) next.tare_weight = String(Math.round(tareKg * qty * 100) / 100);
      }
      return next;
    });
  };

  const openWastage = async (lot) => {
    setWastageLot(lot);
    setWastageForm({ quantity: '', type: 'wastage', reason: '', date: todayIST() });
    setWastageError('');
    setWastageList([]);
    try {
      const list = await api.getLotAdjustments(lot.id);
      setWastageList(Array.isArray(list) ? list : []);
    } catch {
      setWastageList([]);
    }
  };

  const submitWastage = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setWastageError('');
    try {
      const qty = parseInt(wastageForm.quantity, 10);
      await api.recordLotWastage(wastageLot.id, { ...wastageForm, quantity: qty });
      setMessage({ type: 'success', text: t('sales.wastageRecorded', { qty, lot: wastageLot.lot_number }) });
      setWastageLot(null);
      loadData();
    } catch (err) {
      setWastageError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  // Purcha summary for WhatsApp
  const purchaText = (s) => {
    const b = savedSaleBill(s, rates);
    const lines = [
      t('sales.waPurchaHeader', { firm: tenant?.firm_name || '', name: s.buyer_name }),
      `${s.sale_date || ''} · ${s.lot?.commodity_name || ''} · ${t('sales.lot')}${s.lot?.lot_number || ''}`,
      b.netWeight
        ? t('sales.waWeightLine', { qty: b.qty, kg: b.netWeight, rate: b.rate, per: t(rateBasisKey(b.rateBasis)), amount: formatRupees(b.gross, 2) })
        : t('sales.waQtyLine', { qty: b.qty, rate: b.rate, amount: formatRupees(b.gross, 2) }),
      t('sales.waChargesLine', { dami: formatRupees(b.dami), loading: formatRupees(b.loading), fee: formatRupees(b.marketFee) }),
      t('sales.waTotalLine', { amount: formatRupees(b.netBill, 2) })
    ];
    return lines.join('\n');
  };
  const buyerPhone = (s) => {
    const byId = s?.party_id && parties.find(p => String(p.id) === String(s.party_id));
    const byName = parties.find(p => String(p.name || '').trim().toLowerCase() === String(s?.buyer_name || '').trim().toLowerCase());
    return (byId || byName)?.mobile || '';
  };

  const handleOpenSaleModal = (lot) => {
    setSelectedLotForSale(lot);
    setSaleForm({
      ...emptySaleForm,
      bags_sold: lot.remaining_bags.toString(),
      crates_issued: lot.remaining_bags.toString(),
      crates_returned: '0'
    });
    setMessage(null);
  };

  const handleSaleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedLotForSale) return;

    const bagsToSell = parseInt(saleForm.bags_sold, 10);
    if (bagsToSell > selectedLotForSale.remaining_bags) {
      setMessage({ type: 'error', text: t('sales.cannotSellBagsOnlyBags', { bagsToSell: bagsToSell, remaining_bags: selectedLotForSale.remaining_bags }) });
      return;
    }
    if (saleForm.rate_basis !== 'unit' && !saleCalc.valid) {
      setMessage({ type: 'error', text: t('sales.weightInvalid') });
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      await api.splitSaleLot(selectedLotForSale.id, {
        // party ids are text (UUID-like), so never parseInt them
        buyer_party_id: saleForm.buyer_party_id ? String(saleForm.buyer_party_id) : null,
        buyer_name: saleForm.buyer_name,
        bags_sold: bagsToSell,
        sale_rate: parseFloat(saleForm.sale_rate),
        rate_basis: saleForm.rate_basis,
        gross_weight: saleForm.rate_basis !== 'unit' ? parseFloat(saleForm.gross_weight) : undefined,
        tare_weight: saleForm.rate_basis !== 'unit' ? (parseFloat(saleForm.tare_weight) || 0) : undefined,
        brokerage_rate: parseFloat(saleForm.brokerage_rate) || 0,
        payment_terms: saleForm.payment_terms,
        entry_date: saleForm.entry_date,
        buyer_crates_issued: parseInt(saleForm.crates_issued, 10) || 0,
        buyer_crates_returned: parseInt(saleForm.crates_returned, 10) || 0,
        storage_location: selectedLotForSale.storage_location || ''
      });
      setMessage({ type: 'success', text: t('sales.successfullyAuctionedRecordedBags', { bagsToSell: bagsToSell, buyer_name: saleForm.buyer_name }) });
      setSelectedLotForSale(null);
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.sale') });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredLots = lots.filter(lot => {
    const matchesSearch = 
      lot.lot_number?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lot.farmer_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lot.commodity_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      lot.truck_no?.toLowerCase().includes(searchTerm.toLowerCase());

    if (filterStatus === 'ACTIVE') return matchesSearch && lot.remaining_bags > 0;
    if (filterStatus === 'SOLD') return matchesSearch && lot.remaining_bags === 0;
    return matchesSearch;
  });

  const activeLotsCount = lots.filter(l => l.remaining_bags > 0).length;
  const totalBagsAvailable = lots.reduce((sum, l) => sum + (l.remaining_bags || 0), 0);

  // Live calculation for the modal (same formulas as the server)
  const saleCalc = calcSaleAmount({
    quantity: saleForm.bags_sold,
    rate: saleForm.sale_rate,
    rateBasis: saleForm.rate_basis,
    grossWeight: saleForm.gross_weight,
    tareWeight: saleForm.tare_weight
  });
  const salePreview = previewBill({ quantity: saleForm.bags_sold, gross: saleCalc.gross, damiPct: saleForm.brokerage_rate, rates });
  const calcGross = salePreview.gross;
  const calcBrokerage = salePreview.dami;
  const calcTotalReceivable = salePreview.total;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <Gavel className="w-7 h-7 text-indigo-600" />
            {t('sales.auctionSalesLots')}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t('sales.conductLiveMandiAuctionsSplit')}
          </p>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-lg flex items-center gap-3 text-sm font-medium ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-5 h-5 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('sales.liveAuctionLots')}</span>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-indigo-600">{activeLotsCount} {t('sales.lots')}</span>
            <span className="text-xs text-indigo-700 font-semibold bg-indigo-50 px-2 py-0.5 rounded">{t('sales.readyAuction')}</span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('sales.produceYard')}</span>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-amber-600">{totalBagsAvailable.toLocaleString()} {t('sales.bagsBoxes')}</span>
            <span className="text-xs text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded">{t('sales.available')}</span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">{t('sales.buyersNetwork')}</span>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-gray-900">{parties.filter(p => (p.type || p.party_type || '').toLowerCase() === 'buyer').length} {t('sales.registered')}</span>
            <span className="text-xs text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded">{t('sales.mandiVerified')}</span>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={t('sales.searchLotNumberFarmerCommodity')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          {['ALL', 'ACTIVE', 'SOLD'].map((status) => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                filterStatus === status
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {status === 'ALL' ? t('sales.allLots') : status === 'ACTIVE' ? t('sales.activeLotsLive') : t('sales.fullySold')}
            </button>
          ))}
        </div>
      </div>

      {/* Lots Grid / Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          <div className="col-span-full text-center py-12 text-gray-400">{t('sales.loadingAuctionLots')}</div>
        ) : filteredLots.length === 0 ? (
          <div className="col-span-full text-center py-12 text-gray-400 bg-white rounded-xl border border-dashed border-gray-200">
            {t('sales.noLotsFoundMatchingCriteria')}
          </div>
        ) : (
          filteredLots.map((lot) => {
            const isSoldOut = lot.remaining_bags === 0;
            const percentSold = Math.round(((lot.total_bags - lot.remaining_bags) / lot.total_bags) * 100);

            return (
              <div
                key={lot.id}
                className={`bg-white rounded-2xl border transition-all duration-200 overflow-hidden flex flex-col justify-between ${
                  isSoldOut
                    ? 'border-gray-200 opacity-80'
                    : 'border-indigo-100 shadow-sm hover:shadow-md hover:border-indigo-300 ring-1 ring-indigo-50/50'
                }`}
              >
                <div>
                  {/* Top Badge Row */}
                  <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/60">
                    <div>
                      <span className="font-mono text-sm font-black text-gray-900">{lot.lot_number}</span>
                      <span className="text-xs text-gray-400 ml-2">{t('sales.truck')} {lot.truck_no}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {lot.inward_type === 'storage' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-900 border border-indigo-200">
                          ❄️ {lot.storage_location || t('sales.chamber')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-200">
                          {t('sales.directYard')}
                        </span>
                      )}
                      {isSoldOut ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle className="w-3 h-3" /> {t('sales.sold')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800">
                          <Clock className="w-3 h-3" /> {t('sales.open')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Lot Details */}
                  <div className="p-5 space-y-3">
                    <div>
                      <div className="text-lg font-bold text-gray-900">{produceName(lot.commodity_name)}</div>
                      <div className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-gray-400" />
                        {t('sales.farmer')} <span className="font-semibold text-gray-700">{lot.farmer_name}</span> ({lot.source_location || t('sales.local')})
                      </div>
                    </div>

                    {/* Arrival Rate Tag */}
                    <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">
                      <span className="text-gray-500">{t('sales.awakRate')}</span>
                      <span className="font-mono font-bold text-gray-900">
                        {Number(lot.arrival_rate) > 0 ? (
                          <span className="text-emerald-700 font-bold">₹{Number(lot.arrival_rate).toLocaleString()}{t('sales.nag')}</span>
                        ) : (
                          <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[11px] font-medium">{t('sales.kachchiArhatCommission')}</span>
                        )}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div>
                      <div className="flex items-baseline justify-between text-xs mb-1.5">
                        <span className="text-gray-500 font-medium">{t('sales.bagsInward')} <b className="text-gray-800">{lot.total_bags}</b></span>
                        <span className="font-bold text-indigo-600">
                          {lot.remaining_bags} <span className="text-gray-400 font-normal">{t('sales.left')}{100 - percentSold}%)</span>
                        </span>
                      </div>
                      <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-2 rounded-full transition-all duration-300 ${
                            isSoldOut ? 'bg-emerald-500' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${percentSold}%` }}
                        />
                      </div>
                      {lot.wastage_qty > 0 && (
                        <div className="mt-1.5 text-[11px] font-semibold text-rose-700">
                          {t('sales.wastageWrittenOff', { qty: lot.wastage_qty })}
                        </div>
                      )}
                    </div>

                    {/* Splits History */}
                    {lot.splits && lot.splits.length > 0 && (
                      <div className="pt-2 border-t border-gray-100 space-y-2">
                        <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('sales.splitsRecorded')}{lot.splits.length})</div>
                        <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
                          {lot.splits.map((s, idx) => (
                            <div
                              key={idx}
                              onClick={() => setSelectedSplitForPurcha({ ...s, lot })}
                              className="p-1.5 bg-gray-50 hover:bg-indigo-50 border border-gray-200/60 rounded-lg flex items-center justify-between text-xs cursor-pointer transition-colors"
                              title={t('sales.clickViewPrintPurcha')}
                            >
                              <div className="truncate pr-2">
                                <span className="font-bold text-gray-900">{s.buyer_name}</span>
                                <span className="text-gray-500 ml-1">({s.bags_sold} {t('sales.bags')}{s.sale_rate}{s.rate_basis && s.rate_basis !== 'unit' ? ` ${t(rateBasisKey(s.rate_basis))}` : ''})</span>
                              </div>
                              <FileText className="w-3.5 h-3.5 text-indigo-600 flex-shrink-0" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Action */}
                <div className="p-4 bg-gray-50 border-t border-gray-100">
                  {!isSoldOut ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleOpenSaleModal(lot)}
                        className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                      >
                        <Gavel className="w-4 h-4" />
                        {t('sales.auctionHammerLot')}
                      </button>
                      {canWrite && (
                        <button
                          onClick={() => openWastage(lot)}
                          className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-colors flex items-center gap-1"
                          title={t('sales.wastageHelp')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {t('sales.wastage')}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-gray-400 py-1 flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-500" /> {t('sales.lotFullySoldOut')}
                      </div>
                      {lot.wastage_qty > 0 && (
                        <button onClick={() => openWastage(lot)} className="text-[11px] font-bold text-rose-700 hover:underline">
                          {t('sales.viewWastage')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sold lots come a page at a time */}
      {!loading && filterStatus !== 'ACTIVE' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('sales.soldLotsPeriod')}</div>
            <DateRangeFilter fromDate={soldFrom} toDate={soldTo} onChange={(f, to) => { setSoldFrom(f); setSoldTo(to); }} />
          </div>
          <ListFooter shown={soldLots.length} total={soldTotal} hasMore={soldHasMore} loading={loadingMore} onLoadMore={loadMoreSold} />
        </div>
      )}

      {/* Wastage / shortage write-off */}
      {wastageLot && (
        <Modal onClose={() => setWastageLot(null)} className="max-w-lg rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-rose-50">
            <div className="flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-rose-700" />
              <div>
                <h2 className="text-base font-bold text-rose-950">{t('sales.wastageTitle')}</h2>
                <div className="text-xs text-rose-700">{t('sales.lot')}{wastageLot.lot_number} • {produceName(wastageLot.commodity_name)} • {t('sales.wastageInStock', { qty: wastageLot.remaining_bags })}</div>
              </div>
            </div>
            <button onClick={() => setWastageLot(null)} className="text-gray-400 hover:text-gray-600 p-1 rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 space-y-4">
            {wastageLot.remaining_bags > 0 && canWrite && (
              <form onSubmit={submitWastage} className="space-y-3">
                <p className="text-xs text-gray-500">{t('sales.wastageHelp')}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">{t('sales.wastageQty')}</label>
                    <input
                      type="number" min="1" max={wastageLot.remaining_bags} required
                      value={wastageForm.quantity}
                      onChange={(e) => setWastageForm({ ...wastageForm, quantity: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">{t('sales.wastageType')}</label>
                    <select
                      value={wastageForm.type}
                      onChange={(e) => setWastageForm({ ...wastageForm, type: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    >
                      <option value="wastage">{t('sales.typeWastage')}</option>
                      <option value="shortage">{t('sales.typeShortage')}</option>
                      <option value="returned">{t('sales.typeReturned')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">{t('sales.wastageDate')}</label>
                    <input
                      type="date" required
                      value={wastageForm.date}
                      onChange={(e) => setWastageForm({ ...wastageForm, date: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">{t('sales.wastageReason')}</label>
                    <input
                      type="text"
                      value={wastageForm.reason}
                      onChange={(e) => setWastageForm({ ...wastageForm, reason: e.target.value })}
                      placeholder={t('sales.wastageReasonPh')}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                </div>
                {wastageError && <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{wastageError}</div>}
                <button
                  type="submit" disabled={submitting}
                  className="w-full py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-sm font-bold"
                >
                  {submitting ? t('list.loading') : t('sales.wastageSave')}
                </button>
              </form>
            )}
            <div>
              <div className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">{t('sales.wastageHistory')}</div>
              {wastageList.length === 0 ? (
                <div className="text-xs text-gray-400">{t('sales.wastageNone')}</div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {wastageList.map(a => (
                    <div key={a.id} className={`flex items-center justify-between text-xs p-2 rounded-lg border ${a.status === 'Cancelled' ? 'bg-gray-50 border-gray-200 text-gray-400 line-through' : 'bg-rose-50/50 border-rose-100'}`}>
                      <div>
                        <span className="font-bold">{a.quantity}</span>{' '}
                        <span>{t(a.type === 'shortage' ? 'sales.typeShortage' : a.type === 'returned' ? 'sales.typeReturned' : 'sales.typeWastage')}</span>
                        <span className="text-gray-500 ml-2">{String(a.date || '').slice(0, 10)}</span>
                        {a.reason && <span className="text-gray-500 ml-2">· {a.reason}</span>}
                      </div>
                      {isAdmin && a.status !== 'Cancelled' && (
                        <button onClick={() => setCancelAdjustment(a)} className="text-[11px] font-bold text-rose-700 hover:underline no-underline">
                          {t('sales.wastageUndo')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {cancelAdjustment && (
        <CancelReasonModal
          title={t('sales.wastageUndoTitle')}
          details={t('sales.wastageUndoHelp', { qty: cancelAdjustment.quantity })}
          onClose={() => setCancelAdjustment(null)}
          onConfirm={async (reason) => {
            await api.cancelLotAdjustment(cancelAdjustment.id, reason);
            setCancelAdjustment(null);
            setWastageLot(null);
            setMessage({ type: 'success', text: t('sales.wastageUndone') });
            loadData();
          }}
        />
      )}

      {/* Hammer / Split Sale Modal */}
      {selectedLotForSale && (
        <Modal onClose={() => setSelectedLotForSale(null)} className="max-w-xl rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-indigo-50">
            <div className="flex items-center gap-2">
              <Gavel className="w-5 h-5 text-indigo-700" />
              <div>
                <h2 className="text-base font-bold text-indigo-950">{t('sales.recordSplitAuction')}</h2>
                <div className="text-xs text-indigo-700">{t('sales.lot')}{selectedLotForSale.lot_number} • {produceName(selectedLotForSale.commodity_name)}</div>
              </div>
            </div>
            <button
              onClick={() => setSelectedLotForSale(null)}
              className="text-gray-400 hover:text-gray-600 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSaleSubmit} className="p-6 space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex items-center justify-between">
              <div>
                <span className="text-gray-500">{t('sales.kisanAwakRate')}</span>
                <span className="font-mono font-bold text-gray-950 ml-1.5">
                  {Number(selectedLotForSale.arrival_rate) > 0 ? (
                    <span className="text-emerald-700">₹{Number(selectedLotForSale.arrival_rate).toLocaleString()}{t('sales.nag')}</span>
                  ) : (
                    <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[11px]">{t('sales.kachchiArhatCommission')}</span>
                  )}
                </span>
              </div>
              <div>
                <span className="text-gray-500">{t('sales.available2')}</span>
                <span className="font-bold text-amber-900 text-sm ml-1.5">{selectedLotForSale.remaining_bags} {t('sales.bags2')}</span>
              </div>
            </div>

            {/* Entry Date */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                {t('sales.saleEntryDate')}
              </label>
              <input
                type="date"
                required
                value={saleForm.entry_date}
                onChange={(e) => setSaleForm({ ...saleForm, entry_date: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-semibold focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            {/* Buyer Selector with PartySearchSelect */}
            <div>
              <PartySearchSelect
                partyType="Buyer"
                label={t('sales.selectSearchBuyer')}
                required
                value={saleForm.buyer_name}
                placeholder={t('sales.searchAddBuyer')}
                onChange={(name, party) => {
                  setSaleForm(prev => ({
                    ...prev,
                    buyer_name: name,
                    buyer_party_id: party?.id || ''
                  }));
                }}
              />
            </div>

            {/* Bags & Rate */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('sales.bagsCratesSell')}</label>
                <input
                  type="number"
                  min="1"
                  max={selectedLotForSale.remaining_bags}
                  required
                  value={saleForm.bags_sold}
                  onChange={(e) => setSaleForm({ ...saleForm, bags_sold: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('sales.hammerRate')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  placeholder={t('sales.rate')}
                  value={saleForm.sale_rate}
                  onChange={(e) => setSaleForm({ ...saleForm, sale_rate: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-bold font-mono focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            {/* Rate basis: per bag/crate, or per kg / quintal on net weight (dhada / tol) */}
            <div className="bg-sky-50/60 p-3 rounded-xl border border-sky-200 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label className="text-[11px] font-bold text-sky-950 flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5" /> {t('sales.rateBasis')}
                </label>
                <select
                  value={saleForm.rate_basis}
                  onChange={(e) => setRateBasis(e.target.value)}
                  className="px-2.5 py-1.5 border border-sky-300 rounded-lg text-xs font-bold bg-white"
                >
                  <option value="unit">{t('bill.perUnit')}</option>
                  <option value="kg">{t('bill.perKg')}</option>
                  <option value="quintal">{t('bill.perQuintal')}</option>
                </select>
              </div>
              {saleForm.rate_basis !== 'unit' && (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">{t('sales.grossWeightKg')}</label>
                    <input
                      type="number" step="0.01" min="0" required
                      value={saleForm.gross_weight}
                      onChange={(e) => setSaleForm({ ...saleForm, gross_weight: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">{t('sales.tareWeightKg')}</label>
                    <input
                      type="number" step="0.01" min="0"
                      value={saleForm.tare_weight}
                      onChange={(e) => setSaleForm({ ...saleForm, tare_weight: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">{t('sales.netWeightKg')}</label>
                    <div className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-black border ${saleCalc.valid ? 'bg-white border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                      {saleCalc.valid ? saleCalc.netWeight : '—'}
                    </div>
                  </div>
                  <p className="col-span-3 text-[10px] text-slate-500">{t('sales.weightHelp')}</p>
                </div>
              )}
            </div>

            {/* Brokerage & Terms */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('sales.brokerageDami')}</label>
                <input
                  type="number"
                  step="0.1"
                  value={saleForm.brokerage_rate}
                  onChange={(e) => setSaleForm({ ...saleForm, brokerage_rate: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('sales.paymentTerm')}</label>
                <select
                  value={saleForm.payment_terms}
                  onChange={(e) => setSaleForm({ ...saleForm, payment_terms: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none font-medium"
                >
                  <option value="immediate">{t('sales.immediateCash')}</option>
                  <option value="7_days">{t('sales.n7DaysCredit')}</option>
                  <option value="15_days">{t('sales.n15DaysStandard')}</option>
                  <option value="30_days">{t('sales.n30DaysCredit')}</option>
                </select>
              </div>
            </div>

            {/* Buyer Crate Dispatch & Return Tracking */}
            <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200 space-y-1.5">
              <span className="text-[11px] font-bold text-amber-950 block">
                📦 {t('sales.buyerCrateDispatchReturn')}
              </span>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                    {t('sales.cratesIssuedBuyer')}
                  </label>
                  <input
                    type="number"
                    value={saleForm.crates_issued}
                    onChange={(e) => setSaleForm({ ...saleForm, crates_issued: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold bg-white"
                    placeholder={t('common.example', { value: '50' })}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                    {t('sales.emptyCratesReturned')}
                  </label>
                  <input
                    type="number"
                    value={saleForm.crates_returned}
                    onChange={(e) => setSaleForm({ ...saleForm, crates_returned: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold bg-white text-emerald-700"
                    placeholder={t('common.example', { value: '0' })}
                  />
                </div>
              </div>
            </div>

            {/* Live Calculation Preview */}
            <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 text-xs space-y-1.5">
              <div className="flex justify-between text-gray-600">
                <span>{t('sales.grossProduceValue')}</span>
                <span className="font-mono font-bold">₹{calcGross.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>{t('sales.brokerageDami2')}{saleForm.brokerage_rate}%):</span>
                <span className="font-mono font-bold">₹{calcBrokerage.toFixed(2)}</span>
              </div>
              {salePreview.loading > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>{t('sales.loadingPalledari')}</span>
                  <span className="font-mono font-bold">₹{salePreview.loading.toLocaleString()}</span>
                </div>
              )}
              {salePreview.marketFee > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>{t('sales.marketFeeBuyer', { pct: formatPct(rates.marketFeePct) })}</span>
                  <span className="font-mono font-bold">₹{salePreview.marketFee.toFixed(2)}</span>
                </div>
              )}
              {Number(selectedLotForSale.arrival_rate) > 0 && parseFloat(saleForm.sale_rate) > 0 && (() => {
                // Margin on a fixed-rate lot: sale value - (arrival rate x bags)
                const qty = parseFloat(saleForm.bags_sold) || 0;
                const margin = calcGross - Number(selectedLotForSale.arrival_rate) * qty;
                return (
                  <div className="flex justify-between text-xs pt-1 border-t border-dashed border-gray-300">
                    <span className="text-emerald-900 font-semibold">{t('sales.tradingMargin')}</span>
                    <span className={`font-mono font-black ${margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      ₹{(Math.round(margin * 100) / 100).toLocaleString()}
                      {qty > 0 && (
                        <span className="text-[11px] font-normal ml-1">
                          (₹{(margin / qty).toFixed(2)}{t('sales.nag2')}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })()}
              <div className="flex justify-between text-indigo-950 font-bold text-sm pt-1 border-t border-gray-200">
                <span>{t('sales.netBuyerBillReceivable')}</span>
                <span className="font-mono text-indigo-600 font-black">₹{calcTotalReceivable.toFixed(2)}</span>
              </div>
            </div>

            {/* Modal Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedLotForSale(null)}
                className="px-4 py-2 border border-gray-300 text-gray-700 font-medium rounded-lg text-sm hover:bg-gray-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-sm shadow-sm transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {submitting ? t('sales.executingAuction') : t('sales.confirmHammerCreatePurcha')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Buyer Purcha Slip Preview Modal */}
      {selectedSplitForPurcha && (
        <Modal onClose={() => setSelectedSplitForPurcha(null)} printable className="max-w-md rounded-2xl border border-gray-200 overflow-hidden flex flex-col">
          <div className="p-6 space-y-4 print:p-0">
            <div className="text-center border-b pb-3">
              <div className="text-xl font-black text-gray-900 uppercase">{t('sales.mandiBuyerPurcha')}</div>
              <div className="text-xs text-gray-500">{t('sales.apmcAuthorizedTradingVoucher')}</div>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.lotNumber')}</span> <span className="font-mono font-bold">{selectedSplitForPurcha.lot?.lot_number}</span></div>
              <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.buyerName')}</span> <span className="font-bold text-gray-900">{selectedSplitForPurcha.buyer_name}</span></div>
              <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.produce')}</span> <span>{produceName(selectedSplitForPurcha.lot?.commodity_name)}</span></div>
              {(() => {
                const b = savedSaleBill(selectedSplitForPurcha, rates);
                return (
                  <>
                    <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.quantitySold')}</span> <span className="font-bold">{b.qty} {t('sales.bagsBoxes')}</span></div>
                    {b.netWeight !== null && b.rateBasis !== 'unit' && (
                      <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.weightLine')}</span> <span className="font-mono">{t('sales.weightValue', { gross: b.grossWeight ?? '', tare: b.tareWeight ?? 0, net: b.netWeight })}</span></div>
                    )}
                    <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.saleRate')}</span> <span className="font-mono font-bold">₹{b.rate} {t(rateBasisKey(b.rateBasis))}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.grossTotal')}</span> <span className="font-mono font-bold">{formatRupees(b.gross, 2)}</span></div>
                    {b.dami > 0 && <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.damiLine', { pct: formatPct(b.damiRate) })}</span> <span className="font-mono">{formatRupees(b.dami, 2)}</span></div>}
                    {b.loading > 0 && <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.loadingPalledari')}</span> <span className="font-mono">{formatRupees(b.loading, 2)}</span></div>}
                    {b.marketFee > 0 && <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.marketFeeLine')}</span> <span className="font-mono">{formatRupees(b.marketFee, 2)}</span></div>}
                    <div className="flex justify-between border-t pt-1.5"><span className="text-gray-800 font-black">{t('sales.netBuyerBillReceivable')}</span> <span className="font-mono font-black text-indigo-700">{formatRupees(b.netBill, 2)}</span></div>
                  </>
                );
              })()}
              <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.terms')}</span> <span>{selectedSplitForPurcha.payment_terms || t('sales.n15Days')}</span></div>
            </div>
            <div className="border-t pt-4 flex justify-between text-xs text-gray-500 font-semibold">
              <div>{t('sales.buyerAck')}</div>
              <div>{t('sales.arhatiyaStamp')}</div>
            </div>
          </div>
          <div className="p-4 bg-gray-50 border-t flex justify-end gap-2 print:hidden">
            {isAdmin && selectedSplitForPurcha.id && (
              <button
                type="button"
                onClick={() => setCancelSaleTarget(selectedSplitForPurcha)}
                className="mr-auto px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold cursor-pointer"
              >
                {t('sales.cancelSale')}
              </button>
            )}
            <button
              onClick={() => openWhatsApp(buyerPhone(selectedSplitForPurcha),purchaText(selectedSplitForPurcha))}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" /> {t('statement.shareWhatsApp')}
            </button>
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold"
            >
              {t('sales.printPurcha')}
            </button>
            <button
              onClick={() => setSelectedSplitForPurcha(null)}
              className="px-4 py-2 bg-gray-200 text-gray-800 rounded-lg text-xs font-bold"
            >
              {t('common.close')}
            </button>
          </div>
        </Modal>
      )}

      {cancelSaleTarget && (
        <CancelReasonModal
          title={t('sales.cancelSaleTitle')}
          details={`${cancelSaleTarget.lot?.lot_number || ''} · ${cancelSaleTarget.buyer_name} · ${cancelSaleTarget.bags_sold} × ₹${cancelSaleTarget.sale_rate}`}
          onConfirm={async (reason) => {
            await api.cancelSale(cancelSaleTarget.id, reason);
            setCancelSaleTarget(null);
            setSelectedSplitForPurcha(null);
            setMessage({ type: 'success', text: t('sales.saleCancelled') });
            loadData();
          }}
          onClose={() => setCancelSaleTarget(null)}
        />
      )}
    </div>
  );
}
