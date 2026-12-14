import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useTenant } from '../context/TenantContext';
import { getTenantRates } from '../utils/rates';
import { Gavel, Plus, Search, Filter, ShoppingBag, User, CheckCircle, Clock, FileText, ArrowRight, X, AlertCircle, Calendar } from 'lucide-react';
import PartySearchSelect from '../components/PartySearchSelect';

export default function Sales() {
  const { t } = useLanguage();
  const { currentTenant, activeTenant } = useTenant();
  const firmDamiPct = String(getTenantRates(currentTenant || activeTenant).damiPct);
  const [lots, setLots] = useState([]);
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL'); // ALL, ACTIVE, SOLD
  const [selectedLotForSale, setSelectedLotForSale] = useState(null);
  const [selectedSplitForPurcha, setSelectedSplitForPurcha] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  const [saleForm, setSaleForm] = useState({
    entry_date: new Date().toISOString().split('T')[0],
    buyer_party_id: '',
    buyer_name: '',
    bags_sold: '',
    sale_rate: '',
    rate_unit: 'quintal',
    brokerage_rate: firmDamiPct,
    payment_terms: '15_days',
    crates_issued: '',
    crates_returned: ''
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [lotsRes, partiesRes] = await Promise.all([
        api.getSalesLots(),
        api.getParties()
      ]);
      setLots(lotsRes.lots || []);
      setParties(partiesRes.parties || []);
    } catch (err) {
      console.error('Failed to load sales lots:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenSaleModal = (lot) => {
    setSelectedLotForSale(lot);
    setSaleForm({
      entry_date: new Date().toISOString().split('T')[0],
      buyer_party_id: '',
      buyer_name: '',
      bags_sold: lot.remaining_bags.toString(),
      sale_rate: '',
      rate_unit: lot.unit || 'quintal',
      brokerage_rate: firmDamiPct,
      payment_terms: '15_days',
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

    setSubmitting(true);
    setMessage(null);
    try {
      await api.splitSaleLot(selectedLotForSale.id, {
        buyer_party_id: saleForm.buyer_party_id ? parseInt(saleForm.buyer_party_id, 10) : null,
        buyer_name: saleForm.buyer_name,
        bags_sold: bagsToSell,
        sale_rate: parseFloat(saleForm.sale_rate),
        rate_unit: saleForm.rate_unit,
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

  // Live calculation for the modal
  const calcGross = (parseFloat(saleForm.bags_sold) || 0) * (parseFloat(saleForm.sale_rate) || 0);
  const calcBrokerage = (calcGross * (parseFloat(saleForm.brokerage_rate) || 0)) / 100;
  const calcTotalReceivable = calcGross + calcBrokerage;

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
                      <div className="text-lg font-bold text-gray-900">{lot.commodity_name}</div>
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
                                <span className="text-gray-500 ml-1">({s.bags_sold} {t('sales.bags')}{s.sale_rate})</span>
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
                    <button
                      onClick={() => handleOpenSaleModal(lot)}
                      className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                    >
                      <Gavel className="w-4 h-4" />
                      {t('sales.auctionHammerLot')}
                    </button>
                  ) : (
                    <div className="text-center text-xs font-semibold text-gray-400 py-1 flex items-center justify-center gap-1">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-500" /> {t('sales.lotFullySoldOut')}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Hammer / Split Sale Modal */}
      {selectedLotForSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xl rounded-2xl shadow-2xl border border-gray-100 overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-indigo-50">
              <div className="flex items-center gap-2">
                <Gavel className="w-5 h-5 text-indigo-700" />
                <div>
                  <h2 className="text-base font-bold text-indigo-950">{t('sales.recordSplitAuction')}</h2>
                  <div className="text-xs text-indigo-700">{t('sales.lot')}{selectedLotForSale.lot_number} • {selectedLotForSale.commodity_name}</div>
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
                      placeholder="e.g. 50"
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
                      placeholder="e.g. 0"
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
                {Number(selectedLotForSale.arrival_rate) > 0 && parseFloat(saleForm.sale_rate) > 0 && (
                  <div className="flex justify-between text-xs pt-1 border-t border-dashed border-gray-300">
                    <span className="text-emerald-900 font-semibold">{t('sales.tradingMargin')}</span>
                    <span className={`font-mono font-black ${parseFloat(saleForm.sale_rate) >= Number(selectedLotForSale.arrival_rate) ? 'text-emerald-700' : 'text-rose-600'}`}>
                      ₹{((parseFloat(saleForm.sale_rate) - Number(selectedLotForSale.arrival_rate)) * (parseFloat(saleForm.bags_sold) || 0)).toLocaleString()} 
                      <span className="text-[11px] font-normal ml-1">
                        (₹{(parseFloat(saleForm.sale_rate) - Number(selectedLotForSale.arrival_rate)).toFixed(2)}{t('sales.nag2')}
                      </span>
                    </span>
                  </div>
                )}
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
          </div>
        </div>
      )}

      {/* Buyer Purcha Slip Preview Modal */}
      {selectedSplitForPurcha && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm print:p-0 print:bg-white">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col">
            <div className="p-6 space-y-4 print:p-0">
              <div className="text-center border-b pb-3">
                <div className="text-xl font-black text-gray-900 uppercase">{t('sales.mandiBuyerPurcha')}</div>
                <div className="text-xs text-gray-500">{t('sales.apmcAuthorizedTradingVoucher')}</div>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.lotNumber')}</span> <span className="font-mono font-bold">{selectedSplitForPurcha.lot?.lot_number}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.buyerName')}</span> <span className="font-bold text-gray-900">{selectedSplitForPurcha.buyer_name}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.produce')}</span> <span>{selectedSplitForPurcha.lot?.commodity_name}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.quantitySold')}</span> <span className="font-bold">{selectedSplitForPurcha.bags_sold} {t('sales.bagsBoxes')}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.saleRate')}</span> <span className="font-mono font-bold">₹{selectedSplitForPurcha.sale_rate}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.grossTotal')}</span> <span className="font-mono font-bold">₹{(selectedSplitForPurcha.bags_sold * selectedSplitForPurcha.sale_rate).toLocaleString()}</span></div>
                <div className="flex justify-between"><span className="text-gray-500 font-bold">{t('sales.terms')}</span> <span>{selectedSplitForPurcha.payment_terms || t('sales.n15Days')}</span></div>
              </div>
              <div className="border-t pt-4 flex justify-between text-xs text-gray-500 font-semibold">
                <div>{t('sales.buyerAck')}</div>
                <div>{t('sales.arhatiyaStamp')}</div>
              </div>
            </div>
            <div className="p-4 bg-gray-50 border-t flex justify-end gap-2 print:hidden">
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
          </div>
        </div>
      )}
    </div>
  );
}
