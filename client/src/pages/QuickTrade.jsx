import React, { useState, useEffect } from 'react';
import { API } from '../api';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import { 
  Zap, 
  Plus, 
  Trash2, 
  CheckCircle2, 
  Truck, 
  User, 
  RotateCcw, 
  Sparkles,
  Users,
  Info,
  Calendar,
  UserCheck
} from 'lucide-react';
import PartySearchSelect from '../components/PartySearchSelect';
import { todayIST } from '../utils/format';
import { calcSaleAmount } from '../utils/bill';

// "Nayi Entry": the one screen for a truck / consignment that comes in. Its produce is either
// sold right away (buyers filled in here) or kept for later (it goes to stock as a live lot
// and is sold from the Sales / Stock screen). onGoToStock opens that screen.
export default function QuickTrade({ onGoToStock }) {
  const { activeTenant, workspaceConfig } = useTenant();
  const { t, localize } = useLanguage();

  // Fresh initial states - completely clean for new users
  const [entryDate, setEntryDate] = useState(todayIST());
  // true: sold now (buyer rows below); false: kept in stock to sell later
  const [saleNow, setSaleNow] = useState(true);
  // Lot number of the last entry kept for later, for the "go to stock" link
  const [stockedLotId, setStockedLotId] = useState('');
  const [inwardType, setInwardTypeState] = useState('direct'); // 'direct' or 'storage'
  // Goods put in a chamber / cold storage are usually sold later
  const setInwardType = (type) => {
    setInwardTypeState(type);
    if (type === 'storage') setSaleNow(false);
  };
  const [storageLocation, setStorageLocation] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [freightPaymentMode, setFreightPaymentMode] = useState('cash');
  const [driverCratesIn, setDriverCratesIn] = useState('');
  const [driverCratesOut, setDriverCratesOut] = useState('');
  const [farmerCratesIn, setFarmerCratesIn] = useState('');
  const [farmerCratesReturned, setFarmerCratesReturned] = useState('');
  const [manualLotNo, setManualLotNo] = useState('');
  const [truckNo, setTruckNo] = useState('');
  const [farmerName, setFarmerName] = useState('');
  const [farmerPartyId, setFarmerPartyId] = useState('');
  const [farmerPhone, setFarmerPhone] = useState('');
  const [agentName, setAgentName] = useState('');
  const [agentPhone, setAgentPhone] = useState('');
  const [commodity, setCommodity] = useState('');
  const [totalFreight, setTotalFreight] = useState('');
  const [freightAdvance, setFreightAdvance] = useState('');
  const [arrivalRate, setArrivalRate] = useState('');
  // Buyer rates: per bag/crate, or per kg / quintal on each buyer's net weight
  const [rateBasis, setRateBasis] = useState('unit');

  const [lots, setLots] = useState([
    { id: 'LOT-1', mark: '', variety: '', qty: '' }
  ]);

  const [buyerRows, setBuyerRows] = useState([
    { id: 1, targetLot: 'LOT-1', buyerName: '', buyerContact: '', qty: '', rate: '' }
  ]);

  const [commoditiesList, setCommoditiesList] = useState([]);
  const [varietiesList, setVarietiesList] = useState([]);
  const [farmerExpenses, setFarmerExpenses] = useState([]);
  const [buyerExpenses, setBuyerExpenses] = useState([]);
  const [partiesList, setPartiesList] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    API.getCommodities()
      .then(data => {
        setCommoditiesList(data);
        if (data && data.length > 0 && !commodity) {
          setCommodity(data[0].name_en || data[0].name);
        }
      })
      .catch(() => {});

    API.getVarieties()
      .then(data => {
        setVarietiesList(Array.isArray(data) ? data : []);
      })
      .catch(() => {});

    API.getExpenses()
      .then(data => {
        const list = Array.isArray(data) ? data : [];
        const f = list.filter(e => e.target === 'farmer' || e.target === 'both').map(e => ({
          id: e.id, name: e.name, hindi_name: e.hindi_name, type: e.type, amount: e.default_amount || 0, enabled: true
        }));
        const b = list.filter(e => e.target === 'buyer' || e.target === 'both').map(e => ({
          id: e.id, name: e.name, hindi_name: e.hindi_name, type: e.type, amount: e.default_amount || 0, enabled: true
        }));
        setFarmerExpenses(f);
        setBuyerExpenses(b);
      })
      .catch(() => {});

    API.getParties()
      .then(data => {
        const list = Array.isArray(data) ? data : (data?.parties || []);
        setPartiesList(list);
      })
      .catch(() => {});
  }, [activeTenant]);

  const farmers = partiesList.filter(p => {
    const tVal = (p.type || p.party_type || '').toLowerCase();
    return tVal === 'farmer' || tVal === 'both';
  });
  const buyers = partiesList.filter(p => {
    const tVal = (p.type || p.party_type || '').toLowerCase();
    return tVal === 'buyer' || tVal === 'both';
  });

  const totalArrived = lots.reduce((acc, l) => acc + (parseInt(l.qty, 10) || 0), 0);
  const totalAllocated = buyerRows.reduce((acc, r) => acc + (parseInt(r.qty, 10) || 0), 0);
  const rowSale = (r) => calcSaleAmount({ quantity: parseInt(r.qty, 10) || 0, rate: r.rate, rateBasis, grossWeight: r.grossWeight, tareWeight: r.tareWeight });
  const totalGrossValue = Math.round(buyerRows.reduce((acc, r) => acc + rowSale(r).gross, 0) * 100) / 100;
  const totalArrivalCost = totalArrived * (parseFloat(arrivalRate) || 0);
  const netTradingMargin = parseFloat(arrivalRate) > 0 ? (totalGrossValue - totalArrivalCost) : 0;
  const marginPercent = (totalArrivalCost > 0 && parseFloat(arrivalRate) > 0) ? ((netTradingMargin / totalArrivalCost) * 100).toFixed(1) : 0;

  const resetToFresh = () => {
    setEntryDate(todayIST());
    setInwardTypeState('direct');
    setSaleNow(true);
    setStockedLotId('');
    setStorageLocation('');
    setDriverName('');
    setDriverPhone('');
    setFreightPaymentMode('cash');
    setDriverCratesIn('');
    setDriverCratesOut('');
    setFarmerCratesIn('');
    setFarmerCratesReturned('');
    setManualLotNo('');
    setTruckNo('');
    setFarmerName('');
    setFarmerPartyId('');
    setFarmerPhone('');
    setAgentName('');
    setAgentPhone('');
    setTotalFreight('');
    setFreightAdvance('');
    setArrivalRate('');
    setLots([
      { id: 'LOT-1', mark: '', variety: '', qty: '' }
    ]);
    setBuyerRows([
      { id: Date.now(), targetLot: 'LOT-1', buyerName: '', buyerContact: '', qty: '', rate: '', cratesIssued: '', cratesReturned: '' }
    ]);
    setMessage(t('quickTrade.formClearedReadyFreshConsignment'));
    setError('');
    setTimeout(() => setMessage(''), 3000);
  };

  const handleFarmerChange = (val) => {
    setFarmerName(val);
    const matched = farmers.find(f => f.name.toLowerCase() === val.toLowerCase());
    if (matched && matched.mobile) {
      setFarmerPhone(matched.mobile);
    }
  };

  const handleBuyerNameChange = (idx, val) => {
    const updated = [...buyerRows];
    updated[idx].buyerName = val;
    const matched = buyers.find(b => b.name.toLowerCase() === val.toLowerCase());
    if (matched && matched.mobile) {
      updated[idx].buyerContact = matched.mobile;
    }
    setBuyerRows(updated);
  };

  const handleAddLot = () => {
    const nextNum = lots.length + 1;
    setLots([...lots, { id: `LOT-${nextNum}`, mark: '', variety: '', qty: '' }]);
  };

  const handleRemoveLot = (id) => {
    if (lots.length <= 1) return;
    setLots(lots.filter(l => l.id !== id));
  };

  const handleAddBuyerRow = () => {
    setBuyerRows([...buyerRows, {
      id: Date.now(),
      targetLot: lots[0]?.id || 'LOT-1',
      buyerName: '',
      buyerContact: '',
      qty: Math.max(0, totalArrived - totalAllocated) || '',
      rate: ''
    }]);
  };

  const handleRemoveBuyerRow = (id) => {
    if (buyerRows.length <= 1) return;
    setBuyerRows(buyerRows.filter(r => r.id !== id));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage('');
    setError('');
    setStockedLotId('');

    if (commoditiesList.length === 0) {
      setError(t('newEntry.addProduceFirst'));
      return;
    }

    if (totalArrived <= 0) {
      setError(t('quickTrade.consignmentLotQuantitiesMustGreater'));
      return;
    }

    // Kept for later: no buyer rows are sent at all
    const activeBuyerRows = saleNow
      ? buyerRows.filter(r => (r.buyerName || '').trim() || (parseInt(r.qty, 10) || 0) > 0 || (parseFloat(r.rate) || 0) > 0)
      : [];
    if (saleNow && activeBuyerRows.length === 0) {
      setError(t('quickTrade.pleaseAddLeastOneBuyer'));
      return;
    }

    for (let i = 0; i < activeBuyerRows.length; i++) {
      const r = activeBuyerRows[i];
      if (!r.buyerName || !r.buyerName.trim()) {
        setError(t('quickTrade.buyerPleaseEnterBuyerName', { value: i + 1 }));
        return;
      }
      if ((parseInt(r.qty, 10) || 0) <= 0) {
        setError(t('quickTrade.buyerQuantityMustGreaterThan', { value: i + 1, buyerName: r.buyerName }));
        return;
      }
      if ((parseFloat(r.rate) || 0) <= 0) {
        setError(t('quickTrade.buyerRateMustGreaterThan', { value: i + 1, buyerName: r.buyerName }));
        return;
      }
      if (rateBasis !== 'unit' && !rowSale(r).valid) {
        setError(t('quickTrade.buyerWeightInvalid', { value: i + 1, buyerName: r.buyerName }));
        return;
      }
    }

    if (saleNow && totalAllocated > totalArrived) {
      setError(t('quickTrade.allocatedUnitsCannotExceedArrived', { totalAllocated: totalAllocated, totalArrived: totalArrived }));
      return;
    }

    setLoading(true);
    try {
      const res = await API.quickTrade({
        entryDate,
        inwardType,
        storageLocation,
        driverName,
        driverPhone,
        freightPaymentMode,
        driverCratesIn: parseInt(driverCratesIn, 10) || 0,
        driverCratesOut: parseInt(driverCratesOut, 10) || 0,
        farmerCratesIn: parseInt(farmerCratesIn, 10) || 0,
        farmerCratesReturned: parseInt(farmerCratesReturned, 10) || 0,
        manualLotNo: manualLotNo ? manualLotNo.trim() : null,
        truckNo,
        farmerName,
        farmerPartyId: farmerPartyId || null,
        farmerPhone,
        agentName,
        agentPhone,
        arrivalRate: parseFloat(arrivalRate) || 0,
        commodity: commodity || commoditiesList[0]?.name_en || commoditiesList[0]?.name,
        sellLater: !saleNow,
        totalFreight: parseFloat(totalFreight) || 0,
        freightAdvance: parseFloat(freightAdvance) || 0,
        rateBasis,
        lots: lots.map(l => ({ ...l, qty: parseInt(l.qty, 10) || 0, quantity: parseInt(l.qty, 10) || 0 })),
        splitSales: activeBuyerRows.map(r => ({
          ...r,
          buyerName: r.buyerName.trim(),
          qty: parseInt(r.qty, 10) || 0,
          quantity: parseInt(r.qty, 10) || 0,
          rate: parseFloat(r.rate) || 0,
          rateBasis,
          grossWeight: rateBasis !== 'unit' ? parseFloat(r.grossWeight) : undefined,
          tareWeight: rateBasis !== 'unit' ? (parseFloat(r.tareWeight) || 0) : undefined,
          buyerCratesIssued: parseInt(r.cratesIssued, 10) || 0,
          buyerCratesReturned: parseInt(r.cratesReturned, 10) || 0,
          storageLocation
        })),
        customExpenses: {
          farmer: farmerExpenses.filter(e => e.enabled),
          buyer: buyerExpenses.filter(e => e.enabled)
        }
      });
      
      if (saleNow) {
        setMessage(t('quickTrade.consignmentSealedTeepGeneratedUnits', { value: res.consignmentId || 'TC-' + Date.now().toString().slice(-4), value2: res.totalArrived || totalArrived }));
      } else {
        setMessage(t('newEntry.savedToStock', { lot: res.lotId, qty: res.totalArrived || totalArrived }));
        setStockedLotId(res.lotId || '');
      }

      // Auto-reset form for fresh next trade
      setEntryDate(todayIST());
      setManualLotNo('');
      setTruckNo('');
      setFarmerName('');
      setFarmerPartyId('');
      setFarmerPhone('');
      setAgentName('');
      setAgentPhone('');
      setTotalFreight('');
      setFreightAdvance('');
      setArrivalRate('');
      setLots([
        { id: 'LOT-1', mark: '', variety: '', qty: '' }
      ]);
      setBuyerRows([
        { id: Date.now(), targetLot: 'LOT-1', buyerName: '', buyerContact: '', qty: '', rate: '' }
      ]);
    } catch (err) {
      setError(err.message || t('errors.tradeSubmit'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* HTML5 Datalists for instant party autocomplete */}
      <datalist id="farmers-datalist">
        {farmers.map(f => (
          <option key={f.id} value={f.name}>
            {f.name} {f.short_code ? `[${f.short_code}]` : ''} - {f.mobile || ''}
          </option>
        ))}
      </datalist>

      <datalist id="buyers-datalist">
        {buyers.map(b => (
          <option key={b.id} value={b.name}>
            {b.name} {b.short_code ? `[${b.short_code}]` : ''} - {b.mobile || ''}
          </option>
        ))}
      </datalist>

      <datalist id="quicktrade-varieties-list">
        {varietiesList.map(v => (
          <option key={v.id} value={v.name}>
            {v.commodity_name ? `${v.commodity_name} - ` : ''}{v.name} {v.grade ? `(${v.grade})` : ''}
          </option>
        ))}
      </datalist>

      {/* Header */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              ⚡
            </span>
            <h1 className="text-xl font-black text-slate-900">{t('newEntry.title')}</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {t('newEntry.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={resetToFresh}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200"
            title={t('quickTrade.clearAllFieldsFreshConsignment')}
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            {t('common.fresh_form')}
          </button>

          {parseFloat(arrivalRate) > 0 ? (
            <div className="flex items-center gap-2">
              <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-right">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('quickTrade.arrivalCost')}</span>
                <span className="text-sm font-black text-slate-700">₹{totalArrivalCost.toLocaleString('en-IN')}</span>
              </div>
              <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-right">
                <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('quickTrade.grossSale')}</span>
                <span className="text-sm font-black text-emerald-800">₹{totalGrossValue.toLocaleString('en-IN')}</span>
              </div>
              <div className={`px-3 py-1.5 rounded-xl text-right border ${netTradingMargin >= 0 ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-rose-50 border-rose-300 text-rose-800'}`}>
                <span className="text-[10px] font-bold uppercase block opacity-80">{t('quickTrade.netMargin')}</span>
                <span className="text-base font-black">
                  ₹{netTradingMargin.toLocaleString('en-IN')} <span className="text-xs font-normal">({marginPercent}%)</span>
                </span>
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-right">
              <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('quickTrade.grossRealizedValue')}</span>
              <span className="text-base font-black text-emerald-800">₹{totalGrossValue.toLocaleString('en-IN')}</span>
            </div>
          )}
        </div>
      </div>

      {message && (
        <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-2xl text-emerald-900 font-bold text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{message}</span>
          </div>
          {stockedLotId && onGoToStock && (
            <button
              type="button"
              onClick={onGoToStock}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-bold shrink-0 cursor-pointer"
            >
              {t('newEntry.openStock')} →
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl text-rose-900 font-bold text-xs flex items-center gap-2">
          <span className="text-base">⚠️</span>
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        
        {/* Section 1: Inward Consignment Details */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">{t('quickTrade.n1InwardTruckFarmerDetails')}</h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              {farmers.length > 0 && (
                <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 flex items-center gap-1">
                  <Users className="w-3 h-3" /> {farmers.length} {t('quickTrade.registeredFarmers')}
                </span>
              )}
              <span>{t('quickTrade.step13')}</span>
            </div>
          </div>

          {/* Row 0: Consignment Settings (Entry Date & Manual Lot) */}
          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <label className="font-bold text-slate-800 text-xs block mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                  {t('quickTrade.entryDate')}
                </label>
                <input
                  type="date"
                  required
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white text-slate-800 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none text-xs"
                />
              </div>
              <div>
                <label className="font-bold text-slate-800 text-xs block mb-1">
                  {t('quickTrade.consignmentLotNoManualAuto')}
                </label>
                <input
                  type="text"
                  value={manualLotNo}
                  onChange={(e) => setManualLotNo(e.target.value.toUpperCase())}
                  placeholder={t('quickTrade.eGLotQt101Leave')}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono uppercase font-black text-indigo-900 bg-white placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none text-xs"
                />
              </div>
            </div>

            {/* Inward Destination & Storage Flow */}
            <div className="pt-3 border-t border-slate-200 mt-3 space-y-2">
              <label className="font-bold text-slate-800 text-xs block">
                {t('quickTrade.inwardFlowStorageMode')}
              </label>
              <div className={`grid grid-cols-1 ${workspaceConfig?.showChambers !== false ? 'sm:grid-cols-2' : ''} gap-2 text-xs`}>
                <button
                  type="button"
                  onClick={() => setInwardType('direct')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                    inwardType === 'direct'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>
                    <span className="font-black">{t('quickTrade.directYardAuctionPhad')}</span>
                    <span className="text-[10px] text-slate-500 block">{t('quickTrade.directMandiAuctionSale')}</span>
                  </div>
                  {inwardType === 'direct' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>

                {workspaceConfig?.showChambers !== false && (
                  <button
                    type="button"
                    onClick={() => setInwardType('storage')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                      inwardType === 'storage'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <span className="font-black">{t('quickTrade.storageRipeningChamber')}</span>
                      <span className="text-[10px] text-slate-500 block">{t('quickTrade.storageRipeningChamberBananaCold')}</span>
                    </div>
                    {inwardType === 'storage' && <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                )}
              </div>

              {inwardType === 'storage' && (
                <div className="p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl mt-2">
                  <label className="block text-xs font-bold text-indigo-950 mb-1">
                    {t('quickTrade.chamberStorageLocation')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('quickTrade.eGChamber4Banana')}
                    value={storageLocation}
                    onChange={(e) => setStorageLocation(e.target.value)}
                    className="w-full p-2 border border-indigo-300 rounded-lg text-xs font-bold text-indigo-950 bg-white focus:ring-1 focus:ring-indigo-600 outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Subcard A: Vehicle & Transporter Freight Logistics */}
          <div className="p-4 bg-slate-50/70 rounded-2xl border border-slate-200 space-y-3">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-emerald-700" />
              <span>{t('quickTrade.transporterDriverFreightHead')}</span>
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.truckVehicleNo')}</label>
                <input
                  type="text"
                  required
                  value={truckNo}
                  onChange={(e) => setTruckNo(e.target.value)}
                  placeholder={t('quickTrade.eGDl01Ab')}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold uppercase focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.driverName')}</label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder={t('quickTrade.eGGurmelSingh')}
                  className="w-full p-2 border border-slate-300 rounded-xl focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.driverMobile')}</label>
                <input
                  type="text"
                  value={driverPhone}
                  onChange={(e) => setDriverPhone(e.target.value)}
                  placeholder={t('quickTrade.n10DigitMobile')}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-1">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.totalFreight')}</label>
                <input
                  type="number"
                  value={totalFreight}
                  onChange={(e) => setTotalFreight(e.target.value)}
                  placeholder="0"
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.freightAdvance')}</label>
                <input
                  type="number"
                  value={freightAdvance}
                  onChange={(e) => setFreightAdvance(e.target.value)}
                  placeholder="0"
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold text-amber-800 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('quickTrade.balanceFreightDue')}</label>
                <div className="w-full p-2 bg-white border border-slate-200 rounded-xl font-mono font-black text-rose-700 text-xs">
                  ₹{(Math.max(0, (parseFloat(totalFreight) || 0) - (parseFloat(freightAdvance) || 0))).toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.freightSettlementMode')}</label>
                <select
                  value={freightPaymentMode}
                  onChange={(e) => setFreightPaymentMode(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none text-xs"
                >
                  <option value="cash">💵 {t('quickTrade.cashRokadPaidCash')}</option>
                  <option value="bank">🏦 {t('quickTrade.bankUpiPaid')}</option>
                  <option value="driver_ledger">🚚 {t('quickTrade.driverLedgerPayable')}</option>
                  <option value="deduct_farmer">🌾 {t('quickTrade.deductFarmer')}</option>
                </select>
              </div>
            </div>

            {/* Driver Crate Accounting Box */}
            {workspaceConfig?.showCrates !== false && (
              <div className="bg-amber-50/80 p-3 rounded-xl border border-amber-200/80 space-y-2 mt-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <span>📦 {t('quickTrade.driverCrateTracking')}</span>
                  </span>
                  <span className="text-[10px] text-amber-700 font-mono">
                    {t('quickTrade.outBalance')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {t('quickTrade.driverCrates')}
                    </label>
                    <input
                      type="number"
                      placeholder={t('common.example', { value: '300' })}
                      value={driverCratesIn}
                      onChange={(e) => setDriverCratesIn(e.target.value)}
                      className="w-full p-1.5 border border-slate-300 rounded-lg font-mono font-bold focus:ring-1 focus:ring-amber-500 outline-none bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {t('quickTrade.emptyCratesReturned')}
                    </label>
                    <input
                      type="number"
                      placeholder={t('common.example', { value: '50' })}
                      value={driverCratesOut}
                      onChange={(e) => setDriverCratesOut(e.target.value)}
                      className="w-full p-1.5 border border-slate-300 rounded-lg font-mono font-bold focus:ring-1 focus:ring-amber-500 outline-none bg-white text-emerald-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {t('quickTrade.netBalanceCrates')}
                    </label>
                    <div className="w-full p-1.5 bg-white border border-amber-300 rounded-lg font-mono font-black text-amber-900 flex items-center justify-between text-xs">
                      <span>{(parseInt(driverCratesIn, 10) || 0) - (parseInt(driverCratesOut, 10) || 0)} {t('quickTrade.crates')}</span>
                      <span className="text-[10px] text-slate-400">{t('quickTrade.balance')}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Subcard B: Farmer & Grower Inward Logistics */}
          <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-200/80 space-y-3">
            <span className="text-xs font-bold text-emerald-950 uppercase tracking-wide flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-emerald-700" />
              <span>{t('quickTrade.farmerProduceDetails')}</span>
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <PartySearchSelect
                  partyType="Farmer"
                  label={t('quickTrade.farmerProducerName')}
                  required
                  value={farmerName}
                  placeholder={t('quickTrade.searchAddFarmer')}
                  onChange={(name, party) => {
                    setFarmerName(name);
                    setFarmerPartyId(party?.id || '');
                    if (party?.mobile) setFarmerPhone(party.mobile);
                  }}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.farmerPhone')}</label>
                <input
                  type="text"
                  value={farmerPhone}
                  onChange={(e) => setFarmerPhone(e.target.value)}
                  placeholder={t('common.example', { value: '98160 44321' })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                />
              </div>
            </div>

            {/* Agent Section */}
            {workspaceConfig?.showAgent !== false && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1 border-t border-emerald-100">
                <div>
                  <PartySearchSelect
                    partyType="Agent"
                    label={t('quickTrade.agentBrokerOptional')}
                    value={agentName}
                    placeholder={t('quickTrade.searchAddAgent')}
                    onChange={(name, party) => {
                      setAgentName(name);
                      if (party?.mobile) setAgentPhone(party.mobile);
                    }}
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.agentMobile')}</label>
                  <input
                    type="text"
                    value={agentPhone}
                    onChange={(e) => setAgentPhone(e.target.value)}
                    placeholder={t('common.example', { value: '98765...' })}
                    className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('quickTrade.commodity')}</label>
                <select
                  value={commodity}
                  onChange={(e) => setCommodity(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
                >
                  {commoditiesList.map(c => (
                    <option key={c.id} value={c.name_en || c.name}>
                      {localize(c.name_en || c.name, c.name_hi)}
                    </option>
                  ))}
                  {commoditiesList.length === 0 && (
                    <option value="">{t('newEntry.noProduceYet')}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  {t('quickTrade.kisanAwakRateUnit')}
                </label>
                <input
                  type="number"
                  value={arrivalRate}
                  onChange={(e) => setArrivalRate(e.target.value)}
                  placeholder={t('quickTrade.eG550PerCrate')}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none bg-white text-emerald-900"
                />
              </div>
            </div>

            {/* Farmer Crate Accounting Box */}
            {workspaceConfig?.showCrates !== false && (
            <div className="bg-emerald-100/60 p-3 rounded-xl border border-emerald-200 space-y-2 mt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                  <span>🌾 {t('quickTrade.growerCrateTracking')}</span>
                </span>
                <span className="text-[10px] text-emerald-800 font-mono">
                  {t('quickTrade.farmerOutBal')}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {t('quickTrade.cratesFarmer')}
                  </label>
                  <input
                    type="number"
                    placeholder={t('common.example', { value: '300' })}
                    value={farmerCratesIn}
                    onChange={(e) => setFarmerCratesIn(e.target.value)}
                    className="w-full p-1.5 border border-slate-300 rounded-lg font-mono font-bold focus:ring-1 focus:ring-emerald-500 outline-none bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {t('quickTrade.cratesReturnedFarmer')}
                  </label>
                  <input
                    type="number"
                    placeholder={t('common.example', { value: '50' })}
                    value={farmerCratesReturned}
                    onChange={(e) => setFarmerCratesReturned(e.target.value)}
                    className="w-full p-1.5 border border-slate-300 rounded-lg font-mono font-bold focus:ring-1 focus:ring-emerald-500 outline-none bg-white text-emerald-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {t('quickTrade.netCratesDueFarmer')}
                  </label>
                  <div className="w-full p-1.5 bg-white border border-emerald-300 rounded-lg font-mono font-black text-emerald-900 flex items-center justify-between text-xs">
                    <span>{(parseInt(farmerCratesIn, 10) || 0) - (parseInt(farmerCratesReturned, 10) || 0)} {t('quickTrade.crates')}</span>
                    <span className="text-[10px] text-slate-400">{t('quickTrade.balance')}</span>
                  </div>
                </div>
              </div>
            </div>
            )}
          </div>

          {/* Dynamic Mandi Expenses Checklist (Farmer & Buyer) */}
          {(farmerExpenses.length > 0 || buyerExpenses.length > 0) && (
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <span className="text-emerald-700">⚖️</span> {t('quickTrade.applicableMandiExpensesDeductions')}
                </span>
                <span className="text-[11px] text-slate-500">{t('quickTrade.autoLoadedSettingsEditable')}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Farmer Deductions */}
                {farmerExpenses.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="font-bold text-slate-600 text-[11px] block">{t('quickTrade.farmerDeductions')}</span>
                    <div className="space-y-1.5">
                      {farmerExpenses.map((exp, idx) => (
                        <div key={exp.id || idx} className="bg-white p-2 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                            <input
                              type="checkbox"
                              checked={exp.enabled}
                              onChange={(e) => {
                                const updated = [...farmerExpenses];
                                updated[idx].enabled = e.target.checked;
                                setFarmerExpenses(updated);
                              }}
                              className="rounded text-emerald-600 cursor-pointer"
                            />
                            <span>{exp.name} {exp.hindi_name ? `(${exp.hindi_name})` : ''}</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <span className="text-slate-400 font-mono text-[10px]">
                              {exp.type === 'per_unit' ? t('quickTrade.unit') : exp.type === 'percentage' ? '%' : '₹'}
                            </span>
                            <input
                              type="number"
                              step="any"
                              value={exp.amount}
                              onChange={(e) => {
                                const updated = [...farmerExpenses];
                                updated[idx].amount = parseFloat(e.target.value) || 0;
                                setFarmerExpenses(updated);
                              }}
                              className="w-16 px-1.5 py-1 border border-slate-300 rounded-lg font-mono text-right text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Buyer Charges */}
                {buyerExpenses.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="font-bold text-slate-600 text-[11px] block">{t('quickTrade.buyerCharges')}</span>
                    <div className="space-y-1.5">
                      {buyerExpenses.map((exp, idx) => (
                        <div key={exp.id || idx} className="bg-white p-2 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                            <input
                              type="checkbox"
                              checked={exp.enabled}
                              onChange={(e) => {
                                const updated = [...buyerExpenses];
                                updated[idx].enabled = e.target.checked;
                                setBuyerExpenses(updated);
                              }}
                              className="rounded text-emerald-600 cursor-pointer"
                            />
                            <span>{exp.name} {exp.hindi_name ? `(${exp.hindi_name})` : ''}</span>
                          </label>
                          <div className="flex items-center gap-1">
                            <span className="text-slate-400 font-mono text-[10px]">
                              {exp.type === 'per_unit' ? t('quickTrade.unit') : exp.type === 'percentage' ? '%' : '₹'}
                            </span>
                            <input
                              type="number"
                              step="any"
                              value={exp.amount}
                              onChange={(e) => {
                                const updated = [...buyerExpenses];
                                updated[idx].amount = parseFloat(e.target.value) || 0;
                                setBuyerExpenses(updated);
                              }}
                              className="w-16 px-1.5 py-1 border border-slate-300 rounded-lg font-mono text-right text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Kisan Arrival Rate (Awak Rate) */}
          <div className="bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-200">
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-bold text-emerald-950 text-xs block">
                {t('quickTrade.kisanArrivalRateUnit')}
              </label>
              <span className="text-[11px] text-emerald-700 font-semibold">
                {parseFloat(arrivalRate) > 0 ? t('quickTrade.pakkiArhatMerchantPurchase') : t('quickTrade.leaveBlankKachchiArhatCommission')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold text-xs">₹</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={arrivalRate}
                  onChange={(e) => setArrivalRate(e.target.value)}
                  placeholder={t('quickTrade.n0AwakRatePerBag')}
                  className="w-full pl-7 p-2 border border-emerald-300 rounded-xl font-mono font-bold text-emerald-950 bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div className="text-xs bg-white px-3 py-2 rounded-xl border border-emerald-100 flex items-center justify-between font-mono">
                <span className="text-slate-500">{t('quickTrade.totalInwardCost')}</span>
                <span className="font-black text-emerald-800 text-sm">
                  ₹{totalArrivalCost.toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Consignment Lots */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">{t('quickTrade.n2MultiLotMarksGrading')}</h2>
              <span className="text-xs text-slate-500">{t('quickTrade.totalArrivedUnits')} <strong className="text-slate-900">{totalArrived} {t('quickTrade.boxesBags')}</strong></span>
            </div>
            <button
              type="button"
              onClick={handleAddLot}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              + {t('quickTrade.addSubLot')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {lots.map((lot, idx) => (
              <div key={lot.id} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-mono font-black text-purple-900 bg-purple-100 px-2 py-0.5 rounded-lg">
                    {lot.id}
                  </span>
                  {lots.length > 1 && (
                    <button type="button" onClick={() => handleRemoveLot(lot.id)} className="text-rose-600 hover:text-rose-800 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="text-[10px] text-slate-400 font-bold block mb-0.5">{t('quickTrade.farmerMark')}</label>
                    <input
                      type="text"
                      value={lot.mark}
                      placeholder={t('quickTrade.eGMarkHn1')}
                      onChange={(e) => {
                        const updated = [...lots];
                        updated[idx].mark = e.target.value;
                        setLots(updated);
                      }}
                      className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white focus:border-emerald-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-bold block mb-0.5">{t('quickTrade.varietyGrade')}</label>
                    <input
                      type="text"
                      list="quicktrade-varieties-list"
                      value={lot.variety}
                      placeholder={t('quickTrade.eGMedium24mm')}
                      onChange={(e) => {
                        const updated = [...lots];
                        updated[idx].variety = e.target.value;
                        setLots(updated);
                      }}
                      className="w-full p-2 border border-slate-300 rounded-xl bg-white focus:border-emerald-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 font-bold block mb-0.5">{t('quickTrade.quantityUnits')}</label>
                    <input
                      data-testid="lot-qty-input"
                      type="number"
                      value={lot.qty}
                      placeholder="0"
                      onChange={(e) => {
                        const updated = [...lots];
                        updated[idx].qty = e.target.value;
                        setLots(updated);
                      }}
                      className="w-full p-2 border border-slate-300 rounded-xl font-bold font-mono text-slate-900 bg-white focus:border-emerald-600 outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Sold now, or kept in stock to sell later */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
          <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">{t('newEntry.soldNowQuestion')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs" role="radiogroup" aria-label={t('newEntry.soldNowQuestion')}>
            {[
              { value: true, title: t('newEntry.soldNow'), help: t('newEntry.soldNowHelp'), icon: '🤝' },
              { value: false, title: t('newEntry.sellLater'), help: t('newEntry.sellLaterHelp'), icon: '📦' }
            ].map(option => {
              const selected = saleNow === option.value;
              return (
                <button
                  key={String(option.value)}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSaleNow(option.value)}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                    selected
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xl leading-none" aria-hidden="true">{option.icon}</span>
                  <span className="flex-1">
                    <span className="font-black text-sm block">{option.title}</span>
                    <span className="text-[11px] text-slate-500 block">{option.help}</span>
                  </span>
                  {selected && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: Buyer Split Allocations (only when sold now) */}
        {saleNow && (
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">{t('quickTrade.n3BuyerSplitSales')}</h2>
              <div className="flex items-center gap-2 mt-0.5 text-xs">
                <span className={`font-bold ${totalAllocated === totalArrived && totalArrived > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {t('quickTrade.allocated')} {totalAllocated} / {totalArrived} {t('quickTrade.units')}
                </span>
                {totalAllocated === totalArrived && totalArrived > 0 && (
                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-full">
                    ✓ {t('quickTrade.n100Balanced')}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                {t('sales.rateBasis')}
                <select
                  value={rateBasis}
                  onChange={(e) => setRateBasis(e.target.value)}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold bg-white"
                >
                  <option value="unit">{t('bill.perUnit')}</option>
                  <option value="kg">{t('bill.perKg')}</option>
                  <option value="quintal">{t('bill.perQuintal')}</option>
                </select>
              </label>
              <button
                type="button"
                onClick={handleAddBuyerRow}
                className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl flex items-center gap-1 cursor-pointer transition-colors border border-emerald-200"
              >
                <Plus className="w-3.5 h-3.5" />
                + {t('quickTrade.addBuyerSplit')}
              </button>
            </div>
          </div>
          {rateBasis !== 'unit' && (
            <p className="text-[11px] text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2">{t('sales.weightHelp')}</p>
          )}

          <div className="overflow-visible pb-2">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 font-bold uppercase text-[10px]">
                  <th className="p-2">{t('quickTrade.targetLot')}</th>
                  <th className="p-2">{t('common.buyer_name')}</th>
                  <th className="p-2">{t('newEntry.buyerPhone')}</th>
                  <th className="p-2">{t('common.quantity')}</th>
                  <th className="p-2">{t('common.rate')}</th>
                  <th className="p-2 text-right">{t('common.gross_amount')}</th>
                  <th className="p-2 text-center">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buyerRows.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="p-2">
                      <select
                        value={row.targetLot}
                        onChange={(e) => {
                          const updated = [...buyerRows];
                          updated[idx].targetLot = e.target.value;
                          setBuyerRows(updated);
                        }}
                        className="p-2 border border-slate-300 rounded-lg font-mono font-bold bg-white focus:border-emerald-600 outline-none"
                      >
                        {lots.map(l => (
                          <option key={l.id} value={l.id}>{l.id}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 min-w-[220px]">
                      <PartySearchSelect
                        partyType="Buyer"
                        value={row.buyerName}
                        placeholder={t('quickTrade.typeSelectBuyer')}
                        onChange={(name, party) => {
                          const updated = [...buyerRows];
                          updated[idx].buyerName = name;
                          updated[idx].buyerPartyId = party?.id || '';
                          if (party?.mobile) updated[idx].buyerContact = party.mobile;
                          setBuyerRows(updated);
                        }}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={row.buyerContact}
                        placeholder={t('common.example', { value: '98110 55432' })}
                        onChange={(e) => {
                          const updated = [...buyerRows];
                          updated[idx].buyerContact = e.target.value;
                          setBuyerRows(updated);
                        }}
                        className="w-full p-2 border border-slate-300 rounded-lg font-mono text-[11px] placeholder:text-slate-400 focus:border-emerald-600 outline-none"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        data-testid="buyer-qty-input"
                        type="number"
                        value={row.qty}
                        placeholder="0"
                        onChange={(e) => {
                          const updated = [...buyerRows];
                          updated[idx].qty = e.target.value;
                          setBuyerRows(updated);
                        }}
                        className="w-24 p-2 border border-slate-300 rounded-lg font-mono font-bold focus:border-emerald-600 outline-none"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        data-testid="buyer-rate-input"
                        type="number"
                        value={row.rate}
                        placeholder="0"
                        onChange={(e) => {
                          const updated = [...buyerRows];
                          updated[idx].rate = e.target.value;
                          setBuyerRows(updated);
                        }}
                        className="w-24 p-2 border border-slate-300 rounded-lg font-mono font-bold focus:border-emerald-600 outline-none"
                      />
                      {rateBasis !== 'unit' && (
                        <div className="mt-1 flex gap-1">
                          <input
                            type="number" step="0.01" min="0"
                            value={row.grossWeight || ''}
                            placeholder={t('quickTrade.grossKg')}
                            title={t('sales.grossWeightKg')}
                            onChange={(e) => {
                              const updated = [...buyerRows];
                              updated[idx].grossWeight = e.target.value;
                              setBuyerRows(updated);
                            }}
                            className="w-20 p-1.5 border border-sky-300 rounded-lg font-mono text-[11px] outline-none"
                          />
                          <input
                            type="number" step="0.01" min="0"
                            value={row.tareWeight || ''}
                            placeholder={t('quickTrade.tareKg')}
                            title={t('sales.tareWeightKg')}
                            onChange={(e) => {
                              const updated = [...buyerRows];
                              updated[idx].tareWeight = e.target.value;
                              setBuyerRows(updated);
                            }}
                            className="w-16 p-1.5 border border-sky-300 rounded-lg font-mono text-[11px] outline-none"
                          />
                        </div>
                      )}
                    </td>
                    <td className="p-2 text-right font-bold text-slate-900 font-mono text-sm">
                      ₹{rowSale(row).gross.toLocaleString('en-IN')}
                      {rateBasis !== 'unit' && rowSale(row).valid && (
                        <div className="text-[10px] font-normal text-slate-500">{t('statement.netWeightKg', { kg: rowSale(row).netWeight })}</div>
                      )}
                    </td>
                    <td className="p-2 text-center">
                      {buyerRows.length > 1 && (
                        <button 
                          type="button" 
                          onClick={() => handleRemoveBuyerRow(row.id)} 
                          className="text-rose-500 hover:text-rose-700 p-1 rounded-md hover:bg-rose-50 cursor-pointer"
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading || totalArrived === 0}
          className="w-full py-4 bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl font-black text-sm shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          <Zap className="w-4 h-4 text-amber-300" />
          {loading ? t('common.saving') : (saleNow ? t('newEntry.saveWithSale') : t('newEntry.saveToStock'))}
        </button>

      </form>
    </div>
  );
}
