import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import { INVOCATIONS } from '../constants/letterhead';
import { getTenantRates, pctOf, overdueInterest, formatPct } from '../utils/rates';
import { formatRupees, todayIST, dateIST } from '../utils/format';
import { saleGross, savedSaleBill, rateBasisKey } from '../utils/bill';
import Modal from '../components/Modal';
import { 
  FileSpreadsheet, 
  Printer, 
  Download, 
  Eye, 
  CheckCircle, 
  Search, 
  Calendar, 
  ShieldCheck, 
  Filter, 
  TrendingUp,
  Truck,
  Users,
  DollarSign,
  Package,
  Receipt,
  RotateCcw,
  X,
  FileText,
  Clock,
  ArrowRight
} from 'lucide-react';

export default function Reports() {
  const { currentTenant, activeTenant } = useTenant();
  const tenant = currentTenant || activeTenant;
  const rates = getTenantRates(tenant);
  const { t } = useLanguage();

  // Active Report Tab:
  // BUYER_PURCHA, BUYER_BALANCE, GROWER_BALANCE, BUYER_SUMMARY, GROWER_SUMMARY, GROWER_ARRIVAL, STATUTORY
  const [activeReport, setActiveReport] = useState('BUYER_PURCHA');

  // Date Filters
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Data States
  const [arrivals, setArrivals] = useState([]);
  const [lots, setLots] = useState([]);
  const [sales, setSales] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [parties, setParties] = useState([]);
  // Kisan Patti figures from the server (one formula for every screen)
  const [pattiLots, setPattiLots] = useState([]);
  const [farmerBalances, setFarmerBalances] = useState([]);
  const [lotPatti, setLotPatti] = useState(null); // { lotId, data } for the selected Teep lot
  const [loading, setLoading] = useState(true);

  // Modal / Preview State
  const [selectedPurcha, setSelectedPurcha] = useState(null);
  const [selectedStatutoryLot, setSelectedStatutoryLot] = useState(null);
  const [statutorySubTab, setStatutorySubTab] = useState('TEEP'); // TEEP, JFORM, FORMM
  const [purchaFormat, setPurchaFormat] = useState('LETTERPAD'); // 'LETTERPAD' or 'THERMAL'

  useEffect(() => {
    loadAllReportData();
  }, [tenant]);

  // Patti for the lot shown on the Teep / J-Form: the saved patti, or the server's preview
  useEffect(() => {
    const lotId = selectedStatutoryLot?.id;
    if (!lotId) return undefined;
    let cancelled = false;
    api.getSettlementPreview(lotId)
      .then(data => { if (!cancelled) setLotPatti({ lotId, data }); })
      .catch(() => { if (!cancelled) setLotPatti(null); });
    return () => { cancelled = true; };
  }, [selectedStatutoryLot?.id]);

  const loadAllReportData = async () => {
    setLoading(true);
    try {
      // 1. Fetch joined reports data from backend if available
      try {
        const repRes = await api.getReportsData();
        if (repRes && repRes.arrivals) {
          setArrivals(repRes.arrivals || []);
          const mappedRepSales = (repRes.sales || []).map(s => ({
            ...s,
            arrival_rate: Number(s.arrival_rate || s.lot_arrival_rate || 0),
            quantity: s.quantity || s.bags_sold,
            rate: s.rate || s.sale_rate
          }));
          setSales(mappedRepSales);
          setAccounts(repRes.accounts || []);
          setParties(repRes.parties || []);
        }
      } catch (err) {
        console.warn('Dedicated reports API fallback:', err);
      }

      // 2. Also fetch lots and arrivals directly
      const [arrRes, lotsRes, accRes, partiesRes] = await Promise.all([
        api.getArrivals(),
        api.getSalesLots(),
        api.getAccounts(),
        api.getParties()
      ]);

      const arrList = arrRes.arrivals || arrRes || [];
      const lotsList = lotsRes.lots || lotsRes || [];
      const accList = accRes.accounts || accRes || [];
      const partList = partiesRes.parties || partiesRes || [];

      setArrivals(arrList);
      setLots(lotsList);
      setAccounts(accList);
      setParties(partList);

      if (lotsList.length > 0 && !selectedStatutoryLot) {
        setSelectedStatutoryLot(lotsList[0]);
      }

      // Extract all split sales from lots into a flat array if not already populated
      let flatSales = [];
      lotsList.forEach(l => {
        const splitsArr = l.splitSales || l.splits || [];
        if (Array.isArray(splitsArr)) {
          splitsArr.forEach(s => {
            flatSales.push({
              ...s,
              lot_id: l.id,
              lot_number: l.lot_number,
              commodity_name: l.commodity_name,
              farmer_name: l.farmer_name,
              truck_no: l.truck_no,
              unit: l.unit || 'Box',
              arrival_rate: Number(s.arrival_rate || l.arrival_rate || 0),
              freight_advance_paid: l.freight_advance_paid,
              quantity: s.quantity || s.bags_sold,
              rate: s.rate || s.sale_rate
            });
          });
        }
      });

      if (flatSales.length > 0) {
        setSales(prev => (prev.length > 0 ? prev : flatSales));
      }

      try {
        const [lotsWithPatti, balances] = await Promise.all([api.getSettlementLots(), api.getFarmerBalances()]);
        setPattiLots(Array.isArray(lotsWithPatti) ? lotsWithPatti : []);
        setFarmerBalances(Array.isArray(balances) ? balances : []);
      } catch (err) {
        console.warn('Kisan Patti data unavailable:', err);
      }
    } catch (err) {
      console.error('Failed to load reports data:', err);
    } finally {
      setLoading(false);
    }
  };

  // Preset Date Handlers
  const setDatePreset = (preset) => {
    // Business dates are IST: toISOString() would give yesterday before 5:30 AM
    const today = todayIST();

    if (preset === 'TODAY') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'YESTERDAY') {
      const yStr = todayIST(-1);
      setFromDate(yStr);
      setToDate(yStr);
    } else if (preset === 'LAST_7_DAYS') {
      setFromDate(todayIST(-7));
      setToDate(today);
    } else if (preset === 'THIS_MONTH') {
      setFromDate(`${today.slice(0, 8)}01`);
      setToDate(today);
    } else if (preset === 'ALL') {
      setFromDate('');
      setToDate('');
    }
  };

  // Date Filter Helper
  const isDateInRange = (dateStr) => {
    if (!dateStr) return true;
    const s = String(dateStr);
    let targetDate;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      targetDate = s; // a business date already
    } else {
      // A timestamp: SQLite gives "YYYY-MM-DD HH:MM:SS" in UTC with no zone
      const d = new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
      if (isNaN(d.getTime())) return true;
      targetDate = dateIST(d);
    }
    if (fromDate && targetDate < fromDate) return false;
    if (toDate && targetDate > toDate) return false;
    return true;
  };

  // 1. Filtered Arrivals (Grower Arrivals)
  const filteredArrivals = arrivals.filter(a => {
    const matchesDate = isDateInRange(a.date || a.arrival_date || a.created_at);
    if (!matchesDate) return false;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const matchFarmer = (a.farmer_name || '').toLowerCase().includes(term);
      const matchTruck = (a.truck_no || '').toLowerCase().includes(term);
      const matchComm = (a.commodity || a.commodity_name || '').toLowerCase().includes(term);
      return matchFarmer || matchTruck || matchComm;
    }
    return true;
  });

  // 2. Filtered Sales (Buyer Purcha records)
  const filteredSales = sales.filter(s => {
    const matchesDate = isDateInRange(s.date || s.created_at);
    if (!matchesDate) return false;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const matchBuyer = (s.buyer_name || '').toLowerCase().includes(term);
      const matchFarmer = (s.farmer_name || '').toLowerCase().includes(term);
      const matchComm = (s.commodity_name || '').toLowerCase().includes(term);
      const matchCode = (s.sale_code || s.id || '').toLowerCase().includes(term);
      return matchBuyer || matchFarmer || matchComm || matchCode;
    }
    return true;
  });

  // 3. Buyer Balance Data
  const buyerBalanceData = accounts.filter(acc => {
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      return (acc.party_name || '').toLowerCase().includes(term) || (acc.short_code || '').toLowerCase().includes(term);
    }
    return true;
  });

  // 4. Grower / Kisan Balance Data (Calculated dynamically from arrivals and sales)
  const growerBalanceMap = {};
  filteredArrivals.forEach(a => {
    const name = a.farmer_name || t('reports.generalGrower');
    if (!growerBalanceMap[name]) {
      growerBalanceMap[name] = {
        farmerName: name,
        mobile: a.farmer_phone || '',
        location: a.farmer_location || a.source_location || '',
        totalArrivals: 0,
        totalBags: 0,
        grossSales: 0,
        freightAdvance: 0,
        balanceFreight: 0,
        commission: 0,
        palledari: 0,
        paymentsMade: 0
      };
    }
    const bags = parseInt(a.quantity || a.bags, 10) || 0;
    const fAdv = parseFloat(a.freight_advance_paid || a.advance_paid) || 0;
    const fTotal = parseFloat(a.total_freight || a.freight_amount) || 0;
    growerBalanceMap[name].totalArrivals += 1;
    growerBalanceMap[name].totalBags += bags;
    growerBalanceMap[name].freightAdvance += fAdv;
    growerBalanceMap[name].balanceFreight += Math.max(0, fTotal - fAdv);
  });

  // Money per grower from the Kisan Patti figures (server): a saved patti where there is
  // one, otherwise the patti the server works out for the lot. Paid = money paid on pattis,
  // plus advances not yet adjusted when no date filter is applied.
  const pattiSearch = searchTerm.toLowerCase();
  pattiLots
    .filter(l => isDateInRange(l.date))
    .filter(l => !pattiSearch || [l.farmerName, l.truckNo, l.commodity].some(v => (v || '').toLowerCase().includes(pattiSearch)))
    .forEach(l => {
      const fName = l.farmerName || t('reports.generalGrower');
      if (!growerBalanceMap[fName]) {
        growerBalanceMap[fName] = {
          farmerName: fName, mobile: '', location: '', totalArrivals: 1, totalBags: l.totalQty || 0,
          grossSales: 0, freightAdvance: 0, balanceFreight: 0, commission: 0, palledari: 0, paymentsMade: 0
        };
      }
      const g = growerBalanceMap[fName];
      g.grossSales += l.gross || 0;
      g.pattiDeductions = (g.pattiDeductions || 0) + (l.totalDeductions || 0);
      g.pattiCommission = (g.pattiCommission || 0) + (l.commission || 0);
      g.pattiFreight = (g.pattiFreight || 0) + (l.freight || 0);
      g.pattiCharges = (g.pattiCharges || 0) + (l.unloading || 0) + (l.marketFee || 0) + (l.otherTotal || 0);
      g.pattiNet = (g.pattiNet || 0) + ((l.settlement ? l.settlement.netPayable : l.netPayable) || 0);
      g.paymentsMade += l.settlement ? (l.settlement.amountPaid || 0) : 0;
      g.openLots = (g.openLots || 0) + (l.settlement ? 0 : 1);
    });
  if (!fromDate && !toDate) {
    farmerBalances.forEach(f => {
      const g = growerBalanceMap[f.farmerName];
      if (g && f.unallocatedAdvance > 0) g.paymentsMade += f.unallocatedAdvance;
    });
  }

  const growerBalanceList = Object.values(growerBalanceMap).map(g => {
    const totalDeductions = g.pattiDeductions || 0;
    const netPayable = g.pattiNet || 0;
    const balanceDue = Math.max(0, netPayable - g.paymentsMade);
    return {
      ...g,
      commission: g.pattiCommission || 0,
      pattiFreight: g.pattiFreight || 0,
      pattiCharges: g.pattiCharges || 0,
      totalDeductions,
      netPayable,
      balanceDue,
      // Settled = every lot has a patti and it is fully paid
      status: balanceDue === 0 && g.grossSales > 0 && !g.openLots ? 'Settled' : 'Pending'
    };
  });

  // 5. Buyer Summary Aggregation
  const buyerSummaryMap = {};
  filteredSales.forEach(s => {
    const bName = s.buyer_name || t('reports.counterBuyer');
    if (!buyerSummaryMap[bName]) {
      buyerSummaryMap[bName] = {
        buyerName: bName,
        contact: s.buyer_contact || '',
        totalTrades: 0,
        totalBags: 0,
        grossAmount: 0,
        damiAmount: 0
      };
    }
    const { qty, gross, dami } = savedSaleBill(s, rates);
    buyerSummaryMap[bName].totalTrades += 1;
    buyerSummaryMap[bName].totalBags += qty;
    buyerSummaryMap[bName].grossAmount += gross;
    buyerSummaryMap[bName].damiAmount += dami;
  });

  const buyerSummaryList = Object.values(buyerSummaryMap).map(b => ({
    ...b,
    avgRate: b.totalBags > 0 ? Math.round(b.grossAmount / b.totalBags) : 0,
    netInvoiced: b.grossAmount + b.damiAmount
  }));

  // 6. Grower Summary Aggregation
  const growerSummaryList = growerBalanceList.map(g => ({
    farmerName: g.farmerName,
    mobile: g.mobile,
    location: g.location,
    trucksCount: g.totalArrivals,
    totalBags: g.totalBags,
    grossSales: g.grossSales,
    freightAdvance: g.freightAdvance,
    commissionEarned: g.commission,
    netTakeHome: g.netPayable
  }));

  // Buyer bill for one sale: gross (weight sales: net weight x rate) + dami + loading palledari
  // (+ market fee when the buyer pays it), from the amounts saved with the sale
  const saleBill = (s) => savedSaleBill(s, rates);

  // Settlement for one lot: the saved Kisan Patti, or the server's patti for the lot.
  // Falls back to a local estimate only while the server figures are loading.
  const lotSettlement = (lot) => {
    if (!lot) return null;
    if (lotPatti && lotPatti.lotId === lot.id && lotPatti.data) {
      const p = lotPatti.data;
      const saved = p.existingSettlement;
      const src = saved ? {
        model: saved.model, soldQty: saved.sold_qty, gross: saved.gross, arrivalRate: saved.arrival_rate,
        commissionPct: saved.commission_pct, commission: saved.commission, marketFeePct: saved.market_fee_pct,
        marketFee: saved.market_fee, unloadingRate: saved.unloading_rate, unloading: saved.unloading,
        freight: saved.freight, otherDeductions: saved.other_deductions || [], otherTotal: saved.other_total,
        totalDeductions: saved.total_deductions, netPayable: saved.net_payable
      } : p;
      const num = (v) => Number(v) || 0;
      const isFixed = src.model === 'fixed_rate';
      // Fixed rate: the farmer's line is sold qty x Kisan Awak rate, not the auction lines
      const lotSales = isFixed
        ? [{ id: 'awak', buyer_name: '', quantity: num(src.soldQty), rate: num(src.arrivalRate) }]
        : (p.sales || []).map(s => ({ id: s.id, buyer_name: s.buyerName, quantity: s.quantity, rate: s.rate, gross_amount: s.amount, rateBasis: s.rateBasis, netWeight: s.netWeight }));
      const statutoryCharges = num(src.unloading) + num(src.commission) + num(src.marketFee) + num(src.otherTotal);
      return {
        lotSales,
        soldQty: num(src.soldQty),
        gross: num(src.gross),
        avgRate: num(src.soldQty) > 0 ? Math.round(num(src.gross) / num(src.soldQty)) : 0,
        freightAdvance: num(src.freight),
        unloading: num(src.unloading),
        unloadingRate: num(src.unloadingRate),
        commission: num(src.commission),
        commissionPct: num(src.commissionPct),
        marketFee: num(src.marketFee),
        marketFeePct: num(src.marketFeePct),
        otherDeductions: src.otherDeductions || [],
        statutoryCharges,
        totalDeductions: num(src.totalDeductions),
        netPayable: num(src.netPayable),
        settlementNo: saved ? saved.settlement_no : null,
        settlementDate: saved ? saved.date : null
      };
    }
    const lotSales = sales.filter(s => s.lot_id === lot.id);
    const soldQty = lotSales.reduce((sum, s) => sum + (parseInt(s.quantity, 10) || 0), 0);
    const gross = lotSales.reduce((sum, s) => sum + saleGross(s), 0);
    const freightAdvance = parseFloat(lot.freight_advance_paid) || 0;
    const unloading = soldQty * rates.unloadingPalledariPerUnit;
    const commission = pctOf(gross, rates.commissionPct);
    const marketFee = pctOf(gross, rates.marketFeePct);
    const statutoryCharges = unloading + commission + marketFee;
    const totalDeductions = freightAdvance + statutoryCharges;
    return {
      lotSales, soldQty, gross, avgRate: soldQty > 0 ? Math.round(gross / soldQty) : 0,
      freightAdvance, unloading, unloadingRate: rates.unloadingPalledariPerUnit,
      commission, commissionPct: rates.commissionPct, marketFee, marketFeePct: rates.marketFeePct,
      otherDeductions: [], statutoryCharges, totalDeductions,
      netPayable: gross - totalDeductions, settlementNo: null, settlementDate: null
    };
  };

  // Form M: turnover, market fee and RDF per commodity for the selected dates
  const formMRows = Object.values(filteredSales.reduce((acc, s) => {
    const key = s.commodity_name || t('reports.produce');
    if (!acc[key]) acc[key] = { commodity: key, lotIds: new Set(), gross: 0 };
    acc[key].lotIds.add(s.lot_id);
    acc[key].gross += saleGross(s);
    return acc;
  }, {})).map(r => ({
    commodity: r.commodity,
    lots: r.lotIds.size,
    gross: r.gross,
    marketFee: pctOf(r.gross, rates.marketFeePct),
    rdf: pctOf(r.gross, rates.rdfPct)
  }));
  const formMTotals = formMRows.reduce((tot, r) => ({
    lots: tot.lots + r.lots, gross: tot.gross + r.gross, marketFee: tot.marketFee + r.marketFee, rdf: tot.rdf + r.rdf
  }), { lots: 0, gross: 0, marketFee: 0, rdf: 0 });
  const reportPeriod = fromDate || toDate
    ? t('reports.periodRange', { from: fromDate || '…', to: toDate || '…' })
    : t('reports.allDates');

  // Export CSV Handler
  const exportToCSV = () => {
    let rows = [];
    let filename = `Mandi_Report_${activeReport}_${todayIST()}.csv`;

    if (activeReport === 'BUYER_PURCHA') {
      rows.push(['Date', 'Purcha No', 'Buyer Name', 'Farmer', 'Commodity', 'Quantity', 'Rate', 'Gross Amount', 'Dami %', 'Dami', 'Loading Palledari', 'Net Payable', 'Payment Mode']);
      filteredSales.forEach(s => {
        const bill = saleBill(s);
        rows.push([
          s.date || s.created_at || todayIST(),
          s.sale_code || s.id,
          s.buyer_name,
          s.farmer_name || 'N/A',
          s.commodity_name || 'Produce',
          s.quantity,
          s.rate,
          bill.gross,
          bill.damiRate,
          bill.dami,
          bill.loading,
          bill.netBill,
          s.payment_mode || 'Credit'
        ]);
      });
    } else if (activeReport === 'BUYER_BALANCE') {
      rows.push(['Short Code', 'Buyer Name', 'Contact', 'Address', 'Credit Limit', 'Total Purchases', 'Total Paid', 'Outstanding Balance', 'Overdue Days']);
      buyerBalanceData.forEach(b => {
        rows.push([
          b.short_code || '',
          b.party_name || '',
          b.contact || '',
          b.address || '',
          b.credit_limit || 0,
          b.total_purchases || 0,
          b.total_paid || 0,
          b.outstanding_udhaar || 0,
          b.overdue_days || 0
        ]);
      });
    } else if (activeReport === 'GROWER_BALANCE') {
      rows.push(['Farmer Name', 'Mobile', 'Location', 'Total Bags', 'Gross Sales', 'Truck Freight', 'Commission', 'Palledari, Market Fee & Other', 'Net Payable', 'Paid', 'Balance Due', 'Status']);
      growerBalanceList.forEach(g => {
        rows.push([
          g.farmerName,
          g.mobile,
          g.location,
          g.totalBags,
          g.grossSales,
          g.pattiFreight,
          g.commission,
          g.pattiCharges,
          g.netPayable,
          g.paymentsMade,
          g.balanceDue,
          g.status
        ]);
      });
    } else if (activeReport === 'BUYER_SUMMARY') {
      rows.push(['Buyer Name', 'Contact', 'Total Trades', 'Total Bags', 'Avg Rate', 'Gross Value', 'Dami', 'Net Invoiced']);
      buyerSummaryList.forEach(b => {
        rows.push([b.buyerName, b.contact, b.totalTrades, b.totalBags, b.avgRate, b.grossAmount, b.damiAmount, b.netInvoiced]);
      });
    } else if (activeReport === 'GROWER_SUMMARY') {
      rows.push(['Farmer Name', 'Mobile', 'Location', 'Trucks', 'Total Bags', 'Gross Sales', 'Freight Advance', `Commission (${formatPct(rates.commissionPct)})`, 'Net Take Home']);
      growerSummaryList.forEach(g => {
        rows.push([g.farmerName, g.mobile, g.location, g.trucksCount, g.totalBags, g.grossSales, g.freightAdvance, g.commissionEarned, g.netTakeHome]);
      });
    } else if (activeReport === 'GROWER_ARRIVAL') {
      rows.push(['Date', 'Gate Pass ID', 'Truck No', 'Driver Name', 'Driver Mobile', 'Farmer Name', 'Commodity', 'Bags', 'Arrival Rate (₹)', 'Total Inward Value (₹)', 'Total Freight', 'Advance Paid', 'Balance Freight', 'Status']);
      filteredArrivals.forEach(a => {
        const bags = Number(a.quantity || a.bags || 0);
        const rate = Number(a.arrival_rate || 0);
        const inwardVal = Number(a.total_arrival_amount) || (bags * rate);
        rows.push([
          a.date || a.arrival_date || '',
          a.id,
          a.truck_no,
          a.driver_name || '',
          a.driver_phone || '',
          a.farmer_name,
          a.commodity || a.commodity_name,
          bags,
          rate > 0 ? rate : 'Commission (0)',
          inwardVal > 0 ? inwardVal : 'Consignment',
          a.total_freight || a.freight_amount || 0,
          a.freight_advance_paid || a.advance_paid || 0,
          a.freight_balance || 0,
          a.status || 'Ready'
        ]);
      });
    } else if (activeReport === 'TRADING_MARGIN') {
      rows.push(['Date', 'Sale Code / Purcha', 'Lot No', 'Farmer Name', 'Buyer Name', 'Commodity', 'Bags Sold', 'Arrival Rate (₹)', 'Total Inward Cost (₹)', 'Sale Rate (₹)', 'Gross Realized (₹)', 'Trading Margin (₹)', 'Margin %']);
      filteredSales.forEach(s => {
        const qty = Number(s.quantity || s.bags_sold || 0);
        const saleRate = Number(s.rate || s.sale_rate || 0);
        const arrivalRate = Number(s.arrival_rate || 0);
        const gross = saleGross(s);
        const inwardCost = qty * arrivalRate;
        const margin = arrivalRate > 0 ? (gross - inwardCost) : 0;
        const marginPct = (inwardCost > 0 && arrivalRate > 0) ? ((margin / inwardCost) * 100).toFixed(1) + '%' : 'N/A';
        rows.push([
          s.created_at ? new Date(s.created_at).toLocaleDateString('en-IN') : (s.date || ''),
          s.sale_code || s.id,
          s.lot_number || s.lot_id || '',
          s.farmer_name || '',
          s.buyer_name || '',
          s.commodity_name || '',
          qty,
          arrivalRate > 0 ? arrivalRate : 'Consignment',
          inwardCost > 0 ? inwardCost : 'N/A',
          saleRate,
          gross,
          arrivalRate > 0 ? margin : 'Commission',
          marginPct
        ]);
      });
    }

    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.map(val => `"${val}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* 1. Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
              <FileSpreadsheet className="w-4 h-4" />
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              {t('reports.mandiCommercialStatutoryReports')}
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {t('reports.buyerPurchaVouchersPartyLedgers')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={exportToCSV}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-2xs flex items-center gap-1.5 cursor-pointer transition-colors"
            title={t('reports.downloadCsvExcel')}
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {t('reports.exportCsv')}
          </button>
          <button
            onClick={handlePrint}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            {t('reports.printReport')}
          </button>
        </div>
      </div>

      {/* 2. Global Date Filter & Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs space-y-3 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          {/* Date Range Inputs */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-700 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-700" /> {t('reports.dateFilter')}
            </span>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">{t('reports.text')}</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-medium focus:ring-1 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400 font-bold uppercase">{t('reports.text2')}</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-medium focus:ring-1 focus:ring-emerald-600 outline-none"
              />
            </div>
          </div>

          {/* Quick Date Range Preset Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setDatePreset('TODAY')}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
            >
              {t('reports.today')}
            </button>
            <button
              onClick={() => setDatePreset('YESTERDAY')}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
            >
              {t('reports.yesterday')}
            </button>
            <button
              onClick={() => setDatePreset('LAST_7_DAYS')}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
            >
              {t('reports.n7Days')}
            </button>
            <button
              onClick={() => setDatePreset('THIS_MONTH')}
              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer"
            >
              {t('reports.month')}
            </button>
            <button
              onClick={() => setDatePreset('ALL')}
              className={`px-2.5 py-1 font-bold text-[11px] rounded-lg transition-colors cursor-pointer ${
                !fromDate && !toDate ? 'bg-emerald-700 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {t('reports.allDates')}
            </button>
          </div>

          {/* Search Input */}
          <div className="relative sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('reports.searchPartyTruckCommodity')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium focus:ring-1 focus:ring-emerald-600 outline-none"
            />
          </div>
        </div>

        {/* Active Filter Indicators */}
        {(fromDate || toDate || searchTerm) && (
          <div className="flex items-center justify-between text-[11px] bg-slate-50 p-2 rounded-xl border border-slate-200 text-slate-600">
            <div className="flex items-center gap-2">
              <span className="font-bold text-emerald-800">{t('reports.filteredView')}</span>
              {fromDate && <span>{t('reports.text')}: <strong>{fromDate}</strong></span>}
              {toDate && <span>{t('reports.text2')}: <strong>{toDate}</strong></span>}
              {searchTerm && <span>{t('reports.search')}: <strong>"{searchTerm}"</strong></span>}
            </div>
            <button
              onClick={() => { setFromDate(''); setToDate(''); setSearchTerm(''); }}
              className="text-rose-600 hover:text-rose-800 font-bold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> {t('reports.resetFilter')}
            </button>
          </div>
        )}
      </div>

      {/* 3. Report Category Selector Tabs */}
      <div className="flex overflow-x-auto border-b border-slate-200 gap-1 pb-1 print:hidden">
        {[
          { id: 'BUYER_PURCHA', icon: Receipt },
          { id: 'BUYER_BALANCE', icon: DollarSign },
          { id: 'GROWER_BALANCE', icon: Users },
          { id: 'BUYER_SUMMARY', icon: TrendingUp },
          { id: 'GROWER_SUMMARY', icon: Package },
          { id: 'GROWER_ARRIVAL', icon: Truck },
          { id: 'TRADING_MARGIN', icon: TrendingUp },
          { id: 'STATUTORY', icon: ShieldCheck }
        ].map(tab => {
          const IconC = tab.icon;
          const isActive = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveReport(tab.id)}
              className={`px-3.5 py-2.5 rounded-xl font-bold text-xs transition-all text-left whitespace-nowrap cursor-pointer flex items-center gap-2 ${
                isActive
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <IconC className={`w-3.5 h-3.5 ${isActive ? 'text-amber-300' : 'text-slate-500'}`} />
              <div>
                <div>{t(`reports.tab_${tab.id}`)}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* =========================================================================
          REPORT 1: BUYER PURCHA (खरीदार कच्चा / पक्का पर्चा)
      ========================================================================== */}
      {activeReport === 'BUYER_PURCHA' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.buyerPurchaRegister')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.individualTradeSlipsIssuedWholesale')}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-bold text-slate-500 block">{t('reports.totalInvoicedVolume')}</span>
              <span className="text-base font-black text-emerald-800 font-mono">
                {filteredSales.reduce((acc, s) => acc + (parseInt(s.quantity, 10) || 0), 0)} {t('reports.bags')}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.purchaNoDate')}</th>
                  <th className="p-3">{t('common.buyer_name')}</th>
                  <th className="p-3">{t('reports.farmerLot3')}</th>
                  <th className="p-3">{t('common.commodity')}</th>
                  <th className="p-3 text-center">{t('reports.bags')}</th>
                  <th className="p-3 text-right">{t('reports.rate2')}</th>
                  <th className="p-3 text-right">{t('reports.gross')}</th>
                  <th className="p-3 text-right">{t('reports.damiLabel')}</th>
                  <th className="p-3 text-right">{t('reports.netBill')}</th>
                  <th className="p-3 text-center">{t('reports.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="text-center py-8 text-slate-400">
                      {t('reports.noBuyerPurchaRecordsFound')}
                    </td>
                  </tr>
                ) : (
                  filteredSales.map((s, idx) => {
                    const { qty, rate, gross, damiRate, dami, loading, marketFee, netBill, rateBasis, netWeight } = saleBill(s);
                    const dateFormatted = s.created_at ? new Date(s.created_at).toLocaleDateString('en-IN') : (s.date || 'Today');

                    return (
                      <tr key={s.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono">
                          <span className="font-black text-purple-900 block">{s.sale_code || s.id}</span>
                          <span className="text-[10px] text-slate-400">{dateFormatted} {s.time || ''}</span>
                        </td>
                        <td className="p-3 font-bold text-slate-900">
                          {s.buyer_name}
                          {s.buyer_contact && <span className="block text-[10px] font-mono font-normal text-slate-400">{s.buyer_contact}</span>}
                        </td>
                        <td className="p-3 font-medium text-slate-700">
                          <span className="block font-bold">{s.farmer_name || t('reports.grower')}</span>
                          <span className="font-mono text-[10px] text-slate-400">{s.lot_id || t('reports.lot')}</span>
                        </td>
                        <td className="p-3 font-medium text-slate-800">
                          {s.commodity_name || t('reports.produce')}
                          {s.variety && <span className="block text-[10px] text-slate-400">{s.variety}</span>}
                        </td>
                        <td className="p-3 text-center font-bold font-mono">{qty}</td>
                        <td className="p-3 text-right font-mono font-medium">
                          ₹{rate.toLocaleString()}{rateBasis !== 'unit' ? ` ${t(rateBasisKey(rateBasis))}` : ''}
                          {netWeight ? <span className="block text-[10px] text-slate-400">{t('statement.netWeightKg', { kg: netWeight })}</span> : null}
                        </td>
                        <td className="p-3 text-right font-mono font-bold">₹{gross.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-slate-500">₹{dami.toLocaleString()} <span className="text-[10px]">({formatPct(damiRate)})</span></td>
                        <td className="p-3 text-right font-mono font-black text-emerald-700">₹{netBill.toLocaleString()}</td>
                        <td className="p-3 text-center">
                          <button
                            onClick={() => setSelectedPurcha({ ...s, gross, damiRate, dami, loading, marketFee, netBill, rateBasis, netWeight, dateFormatted })}
                            className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold text-[11px] rounded-lg transition-colors cursor-pointer border border-purple-200 flex items-center gap-1 mx-auto"
                          >
                            <Receipt className="w-3 h-3" /> {t('reports.purchaSlip')}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 2: BUYER BALANCE REPORT (Udhaar Bahi)
      ========================================================================== */}
      {activeReport === 'BUYER_BALANCE' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.buyerBalanceAgingReport')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.wholesaleBuyerLedgerCreditLimits', { pct: formatPct(rates.interestAnnualPct) })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.totalMarketDebt')}</span>
                <span className="text-base font-black text-rose-700 font-mono">
                  ₹{buyerBalanceData.reduce((acc, b) => acc + (b.outstanding_udhaar || 0), 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.shortCode')}</th>
                  <th className="p-3">{t('reports.buyerNameContact')}</th>
                  <th className="p-3 text-right">{t('common.credit_limit')}</th>
                  <th className="p-3 text-right">{t('reports.totalPurchases')}</th>
                  <th className="p-3 text-right">{t('reports.totalPaid')}</th>
                  <th className="p-3 text-right">{t('common.udhaar')}</th>
                  <th className="p-3 text-center">{t('reports.overdueDays')}</th>
                  <th className="p-3 text-right">{t('reports.lateInterestPct', { pct: formatPct(rates.interestAnnualPct) })}</th>
                  <th className="p-3 text-center">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buyerBalanceData.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="text-center py-8 text-slate-400">{t('reports.noBuyerLedgerAccountsFound')}</td>
                  </tr>
                ) : (
                  buyerBalanceData.map(b => {
                    const isOverdue = (b.overdue_days || 0) > rates.creditDays;
                    // Server works interest out per unpaid bill from its date; local formula only as a fallback
                    const interest = b.accumulatedInterest ?? overdueInterest(b.outstanding_udhaar, b.overdue_days, rates);
                    return (
                      <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono font-black text-emerald-800">{b.short_code || '—'}</td>
                        <td className="p-3 font-bold text-slate-900">
                          {b.party_name}
                          {b.contact && <span className="block text-[10px] font-mono font-normal text-slate-400">{b.contact}</span>}
                        </td>
                        <td className="p-3 text-right font-mono">₹{(b.credit_limit || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-800">₹{(b.total_purchases || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-emerald-700">₹{(b.total_paid || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-rose-700 text-sm">₹{(b.outstanding_udhaar || 0).toLocaleString()}</td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                            isOverdue ? 'bg-rose-100 text-rose-800 font-black' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {b.overdue_days || 0} {t('reports.days')}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono text-amber-800 font-bold">
                          {interest > 0 ? `+₹${interest.toLocaleString()}` : '—'}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            (b.outstanding_udhaar || 0) === 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : isOverdue
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}>
                            {(b.outstanding_udhaar || 0) === 0 ? t('reports.clear') : isOverdue ? t('reports.overdue') : t('common.active')}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 3: GROWER / KISAN BALANCE REPORT
      ========================================================================== */}
      {activeReport === 'GROWER_BALANCE' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.growerKisanBalanceReport')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.consignorSettlementRegisterGrossAuction')}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.totalGrowerNetPayable')}</span>
              <span className="text-base font-black text-emerald-700 font-mono">
                ₹{growerBalanceList.reduce((acc, g) => acc + (g.netPayable || 0), 0).toLocaleString()}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.farmerGrowerName')}</th>
                  <th className="p-3">{t('reports.originLocation')}</th>
                  <th className="p-3 text-center">{t('reports.bagsDelivered')}</th>
                  <th className="p-3 text-right">{t('reports.grossSales')}</th>
                  <th className="p-3 text-right">{t('reports.truckFreight')}</th>
                  <th className="p-3 text-right">{t('reports.commission')}</th>
                  <th className="p-3 text-right">{t('reports.palledariMandiCharges')}</th>
                  <th className="p-3 text-right">{t('reports.netFarmerProceeds')}</th>
                  <th className="p-3 text-right">{t('reports.paidToFarmer')}</th>
                  <th className="p-3 text-right">{t('reports.balanceDueToFarmer')}</th>
                  <th className="p-3 text-center">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {growerBalanceList.length === 0 ? (
                  <tr>
                    <td colSpan="11" className="text-center py-8 text-slate-400">
                      {t('reports.noGrowerConsignmentsFoundSelected')}
                    </td>
                  </tr>
                ) : (
                  growerBalanceList.map((g, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-bold text-slate-900">
                        {g.farmerName}
                        {g.mobile && <span className="block text-[10px] font-mono font-normal text-slate-400">{g.mobile}</span>}
                      </td>
                      <td className="p-3 text-slate-600">{g.location}</td>
                      <td className="p-3 text-center font-bold font-mono">{g.totalBags}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">₹{g.grossSales.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-rose-600">₹{g.pattiFreight.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-slate-600">₹{g.commission.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-slate-600">₹{g.pattiCharges.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-black text-emerald-700 text-sm">
                        ₹{g.netPayable.toLocaleString()}
                      </td>
                      <td className="p-3 text-right font-mono text-slate-700">₹{g.paymentsMade.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-bold text-rose-700">₹{g.balanceDue.toLocaleString()}</td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          g.status === 'Settled' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {g.status === 'Settled' ? t('reports.growerSettled') : t('reports.growerPending')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 4: BUYER SUMMARY
      ========================================================================== */}
      {activeReport === 'BUYER_SUMMARY' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.buyerTradingSummary')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.aggregatedBuyerTradingPerformanceTotal')}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.aggregatedTurnover')}</span>
              <span className="text-base font-black text-purple-900 font-mono">
                ₹{buyerSummaryList.reduce((acc, b) => acc + (b.netInvoiced || 0), 0).toLocaleString()}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('common.buyer_name')}</th>
                  <th className="p-3 text-center">{t('reports.tradesLots')}</th>
                  <th className="p-3 text-center">{t('reports.totalBags')}</th>
                  <th className="p-3 text-right">{t('reports.avgRate')}</th>
                  <th className="p-3 text-right">{t('reports.grossProduceValue2')}</th>
                  <th className="p-3 text-right">{t('reports.buyerDamiLabel')}</th>
                  <th className="p-3 text-right">{t('reports.netInvoicedAmount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buyerSummaryList.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center py-8 text-slate-400">
                      {t('reports.noBuyerPurchasesFoundSelected')}
                    </td>
                  </tr>
                ) : (
                  buyerSummaryList.map((b, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-bold text-slate-900">
                        {b.buyerName}
                        {b.contact && <span className="block text-[10px] font-mono font-normal text-slate-400">{b.contact}</span>}
                      </td>
                      <td className="p-3 text-center font-mono font-medium">{b.totalTrades} {t('reports.lots')}</td>
                      <td className="p-3 text-center font-mono font-bold">{b.totalBags}</td>
                      <td className="p-3 text-right font-mono">₹{b.avgRate.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-800">₹{b.grossAmount.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-slate-600">₹{b.damiAmount.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-black text-purple-900 text-sm">
                        ₹{b.netInvoiced.toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 5: GROWER SUMMARY
      ========================================================================== */}
      {activeReport === 'GROWER_SUMMARY' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.growerProducerSummary')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.aggregatedConsignorVolumeTrucksInward')}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.totalGrowerVolume')}</span>
              <span className="text-base font-black text-emerald-800 font-mono">
                {growerSummaryList.reduce((acc, g) => acc + (g.totalBags || 0), 0)} {t('reports.bags')}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.growerFarmerName')}</th>
                  <th className="p-3">{t('reports.originLocation')}</th>
                  <th className="p-3 text-center">{t('reports.trucksInward')}</th>
                  <th className="p-3 text-center">{t('reports.totalBags')}</th>
                  <th className="p-3 text-right">{t('reports.grossSales')}</th>
                  <th className="p-3 text-right">{t('reports.driverAdvancePaid')}</th>
                  <th className="p-3 text-right">{t('reports.arhatCommissionPct', { pct: formatPct(rates.commissionPct) })}</th>
                  <th className="p-3 text-right">{t('reports.netFarmerProceeds')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {growerSummaryList.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="text-center py-8 text-slate-400">
                      {t('reports.noFarmerSummaryRecordsAvailable')}
                    </td>
                  </tr>
                ) : (
                  growerSummaryList.map((g, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="p-3 font-bold text-slate-900">
                        {g.farmerName}
                        {g.mobile && <span className="block text-[10px] font-mono font-normal text-slate-400">{g.mobile}</span>}
                      </td>
                      <td className="p-3 text-slate-600">{g.location}</td>
                      <td className="p-3 text-center font-mono font-medium">{g.trucksCount} {t('reports.trucks')}</td>
                      <td className="p-3 text-center font-mono font-bold">{g.totalBags}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">₹{g.grossSales.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-amber-700">₹{g.freightAdvance.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono text-slate-600">₹{g.commissionEarned.toLocaleString()}</td>
                      <td className="p-3 text-right font-mono font-black text-emerald-700 text-sm">
                        ₹{g.netTakeHome.toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 6: GROWER ARRIVAL
      ========================================================================== */}
      {activeReport === 'GROWER_ARRIVAL' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('reports.growerInwardArrivalRegister')}</h3>
              <p className="text-slate-500 text-[11px]">
                {t('reports.completeTruckEntryLogVehicle')}
              </p>
            </div>
            {/* Top KPI Cards for Grower Arrival */}
            <div className="flex flex-wrap items-center gap-2 text-right">
              <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.trucks')}</span>
                <span className="text-sm font-black text-blue-900 font-mono">{filteredArrivals.length}</span>
              </div>
              <div className="bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                <span className="text-[10px] text-slate-400 uppercase font-bold block">{t('reports.totalBags')}</span>
                <span className="text-sm font-black text-slate-900 font-mono">
                  {filteredArrivals.reduce((sum, a) => sum + (Number(a.quantity || a.bags) || 0), 0).toLocaleString()}
                </span>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                <span className="text-[10px] text-emerald-800 uppercase font-bold block">{t('reports.inwardValue')}</span>
                <span className="text-sm font-black text-emerald-800 font-mono">
                  ₹{filteredArrivals.reduce((sum, a) => sum + (Number(a.total_arrival_amount) || (Number(a.quantity || a.bags || 0) * Number(a.arrival_rate || 0))), 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.gatePassDate')}</th>
                  <th className="p-3">{t('reports.truckVehicleNo2')}</th>
                  <th className="p-3">{t('reports.driverNameContact')}</th>
                  <th className="p-3">{t('common.farmer')}</th>
                  <th className="p-3">{t('reports.commodityVariety')}</th>
                  <th className="p-3 text-center">{t('reports.bags')}</th>
                  <th className="p-3 text-right">{t('reports.awakRate')}</th>
                  <th className="p-3 text-right">{t('reports.inwardValue2')}</th>
                  <th className="p-3 text-right">{t('reports.totalFreight')}</th>
                  <th className="p-3 text-right">{t('reports.advancePaid')}</th>
                  <th className="p-3 text-right">{t('common.freight_balance')}</th>
                  <th className="p-3 text-center">{t('reports.lotStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredArrivals.length === 0 ? (
                  <tr>
                    <td colSpan="12" className="text-center py-8 text-slate-400">
                      {t('reports.noTruckInwardEntriesFound')}
                    </td>
                  </tr>
                ) : (
                  filteredArrivals.map((a, idx) => {
                    const bags = Number(a.quantity || a.bags) || 0;
                    const arrRate = Number(a.arrival_rate) || 0;
                    const inwardVal = Number(a.total_arrival_amount) || (bags * arrRate);

                    return (
                      <tr key={a.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono">
                          <span className="font-bold text-blue-900 block">{a.id}</span>
                          <span className="text-[10px] text-slate-400">{a.date || a.arrival_date || t('common.today')} {a.time || ''}</span>
                        </td>
                        <td className="p-3 font-mono font-black text-slate-900">{a.truck_no}</td>
                        <td className="p-3 text-slate-700">
                          <span className="font-bold block">{a.driver_name || t('reports.driver')}</span>
                          {a.driver_phone && <span className="font-mono text-[10px] text-slate-400">{a.driver_phone}</span>}
                        </td>
                        <td className="p-3 font-bold text-slate-900">
                          {a.farmer_name}
                          {a.farmer_location && <span className="block text-[10px] font-normal text-slate-400">{a.farmer_location}</span>}
                        </td>
                        <td className="p-3 font-medium text-slate-800">
                          {a.commodity || a.commodity_name}
                          {a.variety && <span className="block text-[10px] text-slate-400">{a.variety}</span>}
                        </td>
                        <td className="p-3 text-center font-bold font-mono">{bags}</td>
                        <td className="p-3 text-right font-mono">
                          {arrRate > 0 ? (
                            <span className="font-bold text-emerald-800">₹{arrRate.toLocaleString()}</span>
                          ) : (
                            <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[10px] font-medium">{t('reports.kachchiArhat')}</span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">
                          {inwardVal > 0 ? `₹${inwardVal.toLocaleString()}` : '-'}
                        </td>
                        <td className="p-3 text-right font-mono">₹{(a.total_freight || a.freight_amount || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-bold text-amber-700">₹{(a.freight_advance_paid || a.advance_paid || 0).toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-slate-600">₹{(a.freight_balance || 0).toLocaleString()}</td>
                        <td className="p-3 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            {a.status || t('reports.readySale')}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredArrivals.length > 0 && (
                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                  {(() => {
                    const sumBags = filteredArrivals.reduce((sum, a) => sum + (Number(a.quantity || a.bags) || 0), 0);
                    const sumInwardVal = filteredArrivals.reduce((sum, a) => sum + (Number(a.total_arrival_amount) || (Number(a.quantity || a.bags || 0) * Number(a.arrival_rate || 0))), 0);
                    const sumFreight = filteredArrivals.reduce((sum, a) => sum + (Number(a.total_freight || a.freight_amount) || 0), 0);
                    const sumAdvance = filteredArrivals.reduce((sum, a) => sum + (Number(a.freight_advance_paid || a.advance_paid) || 0), 0);
                    const sumBalance = filteredArrivals.reduce((sum, a) => sum + (Number(a.freight_balance) || 0), 0);

                    return (
                      <tr>
                        <td colSpan="5" className="p-3 uppercase text-[10px] tracking-wider">{t('reports.totalSummary')}</td>
                        <td className="p-3 text-center font-mono font-black">{sumBags.toLocaleString()}</td>
                        <td className="p-3"></td>
                        <td className="p-3 text-right font-mono font-black text-emerald-800">₹{sumInwardVal.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black">₹{sumFreight.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-amber-800">₹{sumAdvance.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black">₹{sumBalance.toLocaleString()}</td>
                        <td className="p-3"></td>
                      </tr>
                    );
                  })()}
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 7: TRADING MARGIN & RATE ANALYSIS (आवक-बिक्री भाव व व्यापारिक मुनाफा)
      ========================================================================== */}
      {activeReport === 'TRADING_MARGIN' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">{t('reports.tradingMarginRateAnalysisRegister')}</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800">
                  {t('reports.awakVsSaleRates')}
                </span>
              </div>
              <p className="text-slate-500 text-[11px] mt-0.5">
                {t('reports.compareKisanInwardRateAgainst')}
              </p>
            </div>
          </div>

          {/* Metric KPI Cards */}
          {(() => {
            const totalUnits = filteredSales.reduce((sum, s) => sum + (Number(s.quantity || s.bags_sold) || 0), 0);
            const totalSaleValue = filteredSales.reduce((sum, s) => sum + saleGross(s), 0);
            const totalInwardCost = filteredSales.reduce((sum, s) => sum + ((Number(s.quantity || s.bags_sold) || 0) * (Number(s.arrival_rate) || 0)), 0);
            const totalProfit = totalSaleValue - totalInwardCost;
            const overallMarginPct = totalInwardCost > 0 ? ((totalProfit / totalInwardCost) * 100).toFixed(1) : 0;
            const tradesWithAwakRate = filteredSales.filter(s => Number(s.arrival_rate) > 0).length;

            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">{t('reports.totalVolumeSold')}</span>
                  <span className="text-lg font-black text-slate-900 font-mono mt-1 block">
                    {totalUnits.toLocaleString()} <span className="text-xs font-normal text-slate-500">{t('reports.bags')}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">{filteredSales.length} {t('reports.tradesRecorded')}</span>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">{t('reports.totalInwardCost')}</span>
                  <span className="text-lg font-black text-slate-800 font-mono mt-1 block">
                    ₹{totalInwardCost.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-emerald-700 font-medium">{tradesWithAwakRate} {t('reports.fixedRateConsignments')}</span>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">{t('reports.grossRealizedSales')}</span>
                  <span className="text-lg font-black text-blue-900 font-mono mt-1 block">
                    ₹{totalSaleValue.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-400">{t('reports.buyerAuctionRevenue')}</span>
                </div>

                <div className={`p-3 rounded-xl border ${totalProfit >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
                  <span className="text-[10px] uppercase font-bold text-emerald-900 block">{t('reports.netTradingMargin')}</span>
                  <span className="text-lg font-black font-mono mt-1 block text-emerald-800">
                    ₹{totalProfit.toLocaleString()}
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700">{overallMarginPct}{t('reports.marginReturn')}</span>
                </div>
              </div>
            );
          })()}

          {/* Detailed Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('reports.dateCode')}</th>
                  <th className="p-3">{t('reports.lotFarmer')}</th>
                  <th className="p-3">{t('common.buyer_name')}</th>
                  <th className="p-3">{t('common.commodity')}</th>
                  <th className="p-3 text-center">{t('reports.bags')}</th>
                  <th className="p-3 text-right">{t('reports.awakRate')}</th>
                  <th className="p-3 text-right">{t('reports.inwardCost')}</th>
                  <th className="p-3 text-right">{t('reports.saleRate')}</th>
                  <th className="p-3 text-right">{t('reports.saleValue')}</th>
                  <th className="p-3 text-right">{t('reports.margin')}</th>
                  <th className="p-3 text-center">{t('reports.margin2')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan="11" className="text-center py-8 text-slate-400">
                      {t('reports.noTradesLotsFoundMargin')}
                    </td>
                  </tr>
                ) : (
                  filteredSales.map((s, idx) => {
                    const qty = Number(s.quantity || s.bags_sold) || 0;
                    const saleRate = Number(s.rate || s.sale_rate) || 0;
                    const arrivalRate = Number(s.arrival_rate) || 0;
                    const grossSale = saleGross(s);
                    const inwardCost = qty * arrivalRate;
                    const margin = arrivalRate > 0 ? (grossSale - inwardCost) : 0;
                    // Per bag: works for weight sales too (their rate is per kg / quintal)
                    const unitMargin = arrivalRate > 0 && qty > 0 ? Math.round((margin / qty) * 100) / 100 : 0;
                    const marginPct = (inwardCost > 0 && arrivalRate > 0) ? ((margin / inwardCost) * 100).toFixed(1) : 0;
                    const dateFormatted = s.created_at ? new Date(s.created_at).toLocaleDateString('en-IN') : (s.date || 'Today');

                    return (
                      <tr key={s.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="p-3 font-mono">
                          <span className="font-bold text-slate-900 block">{s.sale_code || s.id}</span>
                          <span className="text-[10px] text-slate-400">{dateFormatted}</span>
                        </td>
                        <td className="p-3">
                          <span className="font-mono text-purple-900 font-bold block">{s.lot_number || s.lot_id || t('reports.lot2')}</span>
                          <span className="text-slate-600 font-medium text-[11px]">{s.farmer_name || t('reports.grower')}</span>
                        </td>
                        <td className="p-3 font-bold text-slate-900">
                          {s.buyer_name || t('reports.counterBuyer')}
                        </td>
                        <td className="p-3 font-medium text-slate-800">
                          {s.commodity_name || t('reports.produce')}
                        </td>
                        <td className="p-3 text-center font-bold font-mono">{qty}</td>
                        <td className="p-3 text-right font-mono">
                          {arrivalRate > 0 ? (
                            <span className="font-bold text-slate-900">₹{arrivalRate.toLocaleString()}</span>
                          ) : (
                            <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[10px] font-medium">{t('reports.kachchiArhat')}</span>
                          )}
                        </td>
                        <td className="p-3 text-right font-mono text-slate-700">
                          {inwardCost > 0 ? `₹${inwardCost.toLocaleString()}` : '-'}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-blue-900">₹{saleRate.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">₹{grossSale.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black">
                          {arrivalRate > 0 ? (
                            <div className={margin >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                              <span>₹{margin.toLocaleString()}</span>
                              <span className="block text-[9px] font-normal opacity-80">(₹{unitMargin.toFixed(1)}{t('reports.nag')}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400 font-normal text-[10px]">{t('reports.commission')}</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono font-bold">
                          {arrivalRate > 0 ? (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              Number(marginPct) >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {marginPct}%
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredSales.length > 0 && (
                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                  {(() => {
                    const totalQty = filteredSales.reduce((sum, s) => sum + (Number(s.quantity || s.bags_sold) || 0), 0);
                    const totalInward = filteredSales.reduce((sum, s) => sum + ((Number(s.quantity || s.bags_sold) || 0) * (Number(s.arrival_rate) || 0)), 0);
                    const totalSale = filteredSales.reduce((sum, s) => sum + saleGross(s), 0);
                    const totalMargin = totalSale - totalInward;
                    const marginPercent = totalInward > 0 ? ((totalMargin / totalInward) * 100).toFixed(1) : 0;

                    return (
                      <tr>
                        <td colSpan="4" className="p-3 uppercase text-[10px] tracking-wider">{t('reports.totalSummary')}</td>
                        <td className="p-3 text-center font-mono font-black">{totalQty.toLocaleString()}</td>
                        <td className="p-3"></td>
                        <td className="p-3 text-right font-mono font-black">₹{totalInward.toLocaleString()}</td>
                        <td className="p-3"></td>
                        <td className="p-3 text-right font-mono font-black">₹{totalSale.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-black text-emerald-800">₹{totalMargin.toLocaleString()}</td>
                        <td className="p-3 text-center font-mono font-black text-emerald-800">{marginPercent}%</td>
                      </tr>
                    );
                  })()}
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          REPORT 7: STATUTORY APMC FORMS (TEEP, FORM J, FORM M)
      ========================================================================== */}
      {activeReport === 'STATUTORY' && (
        <div className="space-y-4">
          {/* Sub Navigation */}
          <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex items-center gap-1.5">
              {[
                'TEEP', 'JFORM', 'FORMM'
              ].map(id => ({ id })).map(sub => (
                <button
                  key={sub.id}
                  onClick={() => setStatutorySubTab(sub.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-colors cursor-pointer ${
                    statutorySubTab === sub.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t(`reports.form_${sub.id}`)}
                </button>
              ))}
            </div>

            {/* Controls: Select Lot & Print */}
            <div className="flex items-center gap-2">
              {statutorySubTab !== 'FORMM' && lots.length > 0 && (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-500">{t('reports.lot3')}</span>
                  <select
                    value={selectedStatutoryLot?.id || ''}
                    onChange={(e) => {
                      const found = lots.find(l => l.id.toString() === e.target.value.toString());
                      setSelectedStatutoryLot(found || null);
                    }}
                    className="p-1.5 border border-slate-300 rounded-lg font-bold bg-white focus:ring-1 focus:ring-emerald-600 outline-none"
                  >
                    {lots.map(l => (
                      <option key={l.id} value={l.id}>
                        {l.lot_number || l.id} — {l.farmer_name} ({l.commodity_name})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button
                onClick={() => window.print()}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer print:hidden transition-all"
                title={t('reports.printOfficialLetterpadDocument')}
              >
                <Printer className="w-3.5 h-3.5" /> {t('reports.printLetterpad')}
              </button>
            </div>
          </div>

          {/* Sub-Tab 1: Consignor Sealed Teep Preview on Mandi Agency Letterpad */}
          {statutorySubTab === 'TEEP' && selectedStatutoryLot && (
            <div className="bg-white p-8 sm:p-10 rounded-3xl border-4 border-double border-slate-900 shadow-xl max-w-3xl mx-auto space-y-5 text-slate-800 print:shadow-none print:border-4 print:border-slate-900 print:p-6 print:m-0 print:max-w-none print:w-full">
              
              {/* Invocations */}
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 border-b border-slate-300 pb-1 px-1">
                {INVOCATIONS.teep.map(text => <span key={text}>{text}</span>)}
              </div>

              {/* Letterhead Top Row */}
              <div className="flex items-start justify-between gap-4 pt-1">
                {/* Logo */}
                <div 
                  className="w-16 h-16 rounded-2xl flex items-center justify-center font-black text-3xl shadow-sm border-2 border-slate-400 overflow-hidden shrink-0"
                  style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
                >
                  {tenant?.logo_url ? (
                    <img src={tenant.logo_url} alt={t('reports.logo')} className="w-full h-full object-contain p-1" />
                  ) : (
                    <span>{tenant?.logo_icon || '🍎'}</span>
                  )}
                </div>

                {/* Firm Details (Center) */}
                <div className="text-center flex-1 space-y-0.5 min-w-0">
                  <div className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight leading-tight">
                    {tenant?.hindi_name || tenant?.firm_name}
                  </div>
                  <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-800">
                    {tenant?.firm_name}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                    {t('reports.commissionAgentGeneralOrderSuppliers')}
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-slate-500 font-medium">
                    {tenant?.shop_no}, {tenant?.mandi_name}
                  </div>
                </div>

                {/* Statutory Numbers (Right) */}
                <div className="text-right text-[10px] font-mono space-y-0.5 shrink-0 bg-slate-50 p-2.5 rounded-xl border border-slate-300">
                  <div><span className="text-slate-500">{t('reports.apmcLic')}</span> <span className="font-bold text-slate-900">{tenant?.apmc_license_no}</span></div>
                  <div><span className="text-slate-500">{t('reports.gstin')}</span> <span className="font-bold text-slate-900">{tenant?.gstin}</span></div>
                  <div><span className="text-slate-500">{t('reports.phone')}</span> <span className="font-bold text-slate-900">{tenant?.phone}</span></div>
                  {tenant?.proprietor && <div><span className="text-slate-500">{t('reports.prop')}</span> <span className="font-bold text-slate-900">{tenant.proprietor}</span></div>}
                </div>
              </div>

              {/* Banking & Digital UPI Band */}
              <div className="bg-slate-50 border-t border-b border-slate-300 py-1.5 px-3 text-[10px] font-mono flex flex-wrap justify-between items-center text-slate-700 rounded-lg">
                <span><b>{t('reports.bank')}</b> {tenant?.bank_name} (A/C: {tenant?.account_no})</span>
                <span><b>{t('reports.ifsc')}</b> {tenant?.ifsc}</span>
                <span className="text-emerald-800 font-bold"><b>{t('reports.upi')}</b> {tenant?.upi_id}</span>
              </div>

              {/* Title Banner */}
              <div className="text-center">
                <span className="inline-block px-5 py-1 bg-slate-900 text-white rounded-lg text-xs font-black uppercase tracking-widest shadow-xs">
                  {t('reports.consignorAccountSaleTeep')}
                </span>
              </div>

              {/* Consignor Particulars */}
              <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="space-y-1">
                  <div><span className="font-bold text-slate-500">{t('reports.consignorFarmer')}</span> <span className="font-black text-slate-900 text-sm ml-1">{selectedStatutoryLot.farmer_name}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.originVillage')}</span> <span className="ml-1">{selectedStatutoryLot.farmer_location}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.truckVehicleNo')}</span> <span className="font-mono font-bold ml-1">{selectedStatutoryLot.truck_no}</span></div>
                </div>
                <div className="space-y-1 text-right">
                  <div><span className="font-bold text-slate-500">{t('reports.teepSlipNo')}</span> <span className="font-mono font-black text-purple-800 ml-1">{t('reports.tp')}{selectedStatutoryLot.lot_number || selectedStatutoryLot.id}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.arrivalDate')}</span> <span className="ml-1">{new Date(selectedStatutoryLot.created_at || Date.now()).toLocaleDateString('en-IN')}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.settlementDate')}</span> <span className="ml-1">{(() => {
                    const st = lotSettlement(selectedStatutoryLot);
                    return st?.settlementDate ? new Date(`${st.settlementDate}T00:00:00`).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
                  })()}</span></div>
                  {lotSettlement(selectedStatutoryLot)?.settlementNo && (
                    <div><span className="font-bold text-slate-500">{t('reports.pattiNo')}</span> <span className="font-mono font-black text-emerald-800 ml-1">{lotSettlement(selectedStatutoryLot).settlementNo}</span></div>
                  )}
                </div>
              </div>

              {/* Calculation Table */}
              <table className="w-full text-xs text-left border border-slate-300">
                <thead className="bg-slate-100 font-bold border-b border-slate-300">
                  <tr>
                    <th className="p-2.5">{t('reports.commodityProduce')}</th>
                    <th className="p-2.5 text-center">{t('reports.bagsCrates')}</th>
                    <th className="p-2.5 text-right">{t('reports.auctionRate')}</th>
                    <th className="p-2.5 text-right">{t('reports.grossAmount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const st = lotSettlement(selectedStatutoryLot);
                    const { gross, freightAdvance, unloading, commission, marketFee: apmcFee, totalDeductions, netPayable, otherDeductions } = st;

                    return (
                      <>
                        {st.lotSales.length === 0 ? (
                          <tr className="border-b border-slate-200">
                            <td colSpan="4" className="p-2.5 text-center text-slate-500">{t('reports.noSalesForLot')}</td>
                          </tr>
                        ) : st.lotSales.map((sale, idx) => (
                          <tr key={sale.id || idx} className="border-b border-slate-200">
                            <td className="p-2.5 font-bold text-slate-900">{selectedStatutoryLot.commodity_name}{sale.buyer_name && <span className="block text-[10px] font-normal text-slate-500">{sale.buyer_name}</span>}</td>
                            <td className="p-2.5 text-center font-bold font-mono">{parseInt(sale.quantity, 10) || 0}</td>
                            <td className="p-2.5 text-right font-mono">
                              {formatRupees(sale.rate)}{sale.rateBasis && sale.rateBasis !== 'unit' ? ` ${t(rateBasisKey(sale.rateBasis))}` : ''}
                              {sale.netWeight ? <span className="block text-[10px] text-slate-500">{t('statement.netWeightKg', { kg: sale.netWeight })}</span> : null}
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold">{formatRupees(saleGross(sale))}</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-50 font-bold">
                          <td colSpan="3" className="p-2.5 text-right uppercase tracking-wider">{t('reports.grossProduceValue')}</td>
                          <td className="p-2.5 text-right font-mono text-sm font-black">₹{gross.toLocaleString()}</td>
                        </tr>
                        <tr className="border-t border-slate-300">
                          <td colSpan="4" className="p-2 bg-slate-100 font-bold text-slate-700 uppercase tracking-wider text-[10px]">
                            {t('reports.statutoryMandiDeductions')}
                          </td>
                        </tr>
                        <tr className="text-slate-600">
                          <td colSpan="3" className="px-2.5 py-1">{t('reports.truckFreight')}</td>
                          <td className="px-2.5 py-1 text-right font-mono text-slate-900">₹{freightAdvance.toLocaleString()}</td>
                        </tr>
                        <tr className="text-slate-600">
                          <td colSpan="3" className="px-2.5 py-1">{t('reports.palledariUnloadingAtRate', { amount: formatRupees(st.unloadingRate) })}</td>
                          <td className="px-2.5 py-1 text-right font-mono text-slate-900">₹{unloading.toLocaleString()}</td>
                        </tr>
                        <tr className="text-slate-600">
                          <td colSpan="3" className="px-2.5 py-1">{t('reports.commissionAtPct', { pct: formatPct(st.commissionPct) })}</td>
                          <td className="px-2.5 py-1 text-right font-mono text-slate-900">₹{commission.toLocaleString()}</td>
                        </tr>
                        <tr className="text-slate-600">
                          <td colSpan="3" className="px-2.5 py-1">{t('reports.marketFeeAtPct', { pct: formatPct(st.marketFeePct) })}</td>
                          <td className="px-2.5 py-1 text-right font-mono text-slate-900">₹{apmcFee.toLocaleString()}</td>
                        </tr>
                        {otherDeductions.map((d, i) => (
                          <tr key={`od-${i}`} className="text-slate-600">
                            <td colSpan="3" className="px-2.5 py-1">{d.name}</td>
                            <td className="px-2.5 py-1 text-right font-mono text-slate-900">₹{(Number(d.amount) || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                        <tr className="border-t border-slate-300 font-bold text-rose-700 bg-rose-50/50">
                          <td colSpan="3" className="p-2.5 text-right uppercase">{t('reports.totalDeductions')}</td>
                          <td className="p-2.5 text-right font-mono text-sm">₹{totalDeductions.toLocaleString()}</td>
                        </tr>
                        <tr className="border-t-2 border-slate-900 bg-emerald-50 font-black text-emerald-950 text-sm">
                          <td colSpan="3" className="p-3 text-right uppercase tracking-wide">{t('reports.netPayoutFarmer')}</td>
                          <td className="p-3 text-right font-mono text-base font-black text-emerald-700">₹{netPayable.toLocaleString()}</td>
                        </tr>
                      </>
                    );
                  })()}
                </tbody>
              </table>

              {/* Signatures & Bank Acknowledgement */}
              <div className="pt-6 border-t-2 border-slate-300 grid grid-cols-2 text-xs font-bold text-slate-600">
                <div className="space-y-1">
                  <div>{t('reports.farmerReceiverSignature')}</div>
                  <div className="text-[10px] font-normal text-slate-400">{t('reports.paymentCreditedViaBankRtgs')}</div>
                </div>
                <div className="text-right space-y-1">
                  <div>{t('reports.text3')} {tenant?.firm_name}</div>
                  <div className="text-[10px] font-normal text-slate-400">{t('reports.authorizedPartnerMunshiStampSign')}</div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab 2: APMC Form 'J' on Mandi Agency Letterpad */}
          {statutorySubTab === 'JFORM' && selectedStatutoryLot && (
            <div className="bg-white p-8 sm:p-10 rounded-3xl border-4 border-double border-slate-900 shadow-xl max-w-3xl mx-auto space-y-5 text-slate-800 print:shadow-none print:border-4 print:border-slate-900 print:p-6 print:m-0 print:max-w-none print:w-full">
              
              {/* Invocations */}
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 border-b border-slate-300 pb-1 px-1">
                {INVOCATIONS.formJ.map(text => <span key={text}>{text}</span>)}
              </div>

              {/* Letterhead Top Row */}
              <div className="flex items-start justify-between gap-4 pt-1">
                <div 
                  className="w-16 h-16 rounded-2xl flex items-center justify-center font-black text-3xl shadow-sm border-2 border-slate-400 overflow-hidden shrink-0"
                  style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
                >
                  {tenant?.logo_url ? (
                    <img src={tenant.logo_url} alt={t('reports.logo')} className="w-full h-full object-contain p-1" />
                  ) : (
                    <span>{tenant?.logo_icon || '⚖️'}</span>
                  )}
                </div>

                <div className="text-center flex-1 space-y-0.5 min-w-0">
                  <div className="text-xl sm:text-2xl font-black text-slate-950 uppercase">
                    {t('reports.apmcCommittee')}
                  </div>
                  <div className="text-xs sm:text-sm font-black uppercase text-slate-800">
                    {tenant?.firm_name}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-slate-600">
                    {t('reports.licensedCommissionAgent', { licence: tenant?.apmc_license_no || '—' })}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {t('reports.marketYard')} {tenant?.mandi_name} {t('reports.shop')} {tenant?.shop_no}
                  </div>
                </div>

                <div className="text-right text-[10px] font-mono space-y-0.5 shrink-0 bg-slate-50 p-2.5 rounded-xl border border-slate-300">
                  <div><span className="text-slate-500">{t('reports.certNo')}</span> <span className="font-bold text-slate-900">{t('reports.jf2026')}{selectedStatutoryLot.id}</span></div>
                  <div><span className="text-slate-500">{t('reports.date')}</span> <span className="font-bold text-slate-900">{new Date().toLocaleDateString('en-IN')}</span></div>
                  <div><span className="text-slate-500">{t('reports.gstin')}</span> <span className="font-bold text-slate-900">{tenant?.gstin}</span></div>
                </div>
              </div>

              {/* Title Banner */}
              <div className="text-center">
                <span className="inline-block px-5 py-1 bg-slate-900 text-white rounded-lg text-xs font-black uppercase tracking-widest shadow-xs">
                  {t('reports.formJSeeRule24')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div><span className="font-bold text-slate-500">{t('reports.sellerProducer')}</span> <span className="font-bold text-slate-900 ml-1">{selectedStatutoryLot.farmer_name}</span></div>
                <div><span className="font-bold text-slate-500">{t('reports.originBelts')}</span> <span className="ml-1">{selectedStatutoryLot.farmer_location}</span></div>
                <div><span className="font-bold text-slate-500">{t('reports.commissionAgent')}</span> <span className="font-bold text-slate-900 ml-1">{tenant?.firm_name} {t('reports.shop2')} {tenant?.shop_no})</span></div>
                <div><span className="font-bold text-slate-500">{t('reports.auctionReference')}</span> <span className="font-mono font-bold ml-1">{t('reports.aucLot')}{selectedStatutoryLot.lot_number || selectedStatutoryLot.id}</span></div>
              </div>

              <table className="w-full text-xs text-left border border-slate-300">
                <thead className="bg-slate-100 font-bold border-b border-slate-300">
                  <tr>
                    <th className="p-2.5">{t('reports.nameAgriculturalProduce')}</th>
                    <th className="p-2.5 text-center">{t('reports.noBagsWeight')}</th>
                    <th className="p-2.5 text-right">{t('reports.agreedAuctionRate')}</th>
                    <th className="p-2.5 text-right">{t('reports.statutoryCharges')}</th>
                    <th className="p-2.5 text-right">{t('reports.netRealizedValue')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const st = lotSettlement(selectedStatutoryLot);
                    if (st.lotSales.length === 0) {
                      return (
                        <tr className="border-b border-slate-200">
                          <td colSpan="5" className="p-2.5 text-center text-slate-500">{t('reports.noSalesForLot')}</td>
                        </tr>
                      );
                    }
                    return (
                      <tr className="border-b border-slate-200">
                        <td className="p-2.5 font-bold">{selectedStatutoryLot.commodity_name}</td>
                        <td className="p-2.5 text-center font-mono font-bold">{st.soldQty} {t('reports.bags')}</td>
                        <td className="p-2.5 text-right font-mono">{formatRupees(st.avgRate)}</td>
                        <td className="p-2.5 text-right font-mono text-rose-700">{formatRupees(st.statutoryCharges)}</td>
                        <td className="p-2.5 text-right font-mono font-black text-emerald-800 text-sm">{formatRupees(st.gross - st.statutoryCharges)}</td>
                      </tr>
                    );
                  })()}
                </tbody>
              </table>

              <div className="text-xs text-slate-700 leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <b>{t('reports.statutoryDeclaration')}</b> {t('reports.iHerebyCertifyThatAgricultural')}
              </div>

              <div className="pt-6 border-t-2 border-slate-300 flex justify-between text-xs font-bold text-slate-600">
                <div>{t('reports.sellerFarmerSignature')}</div>
                <div>{t('reports.apmcSecretarySignature')}</div>
              </div>
            </div>
          )}

          {/* Sub-Tab 3: Form 'M' Monthly Return on Mandi Agency Letterpad */}
          {statutorySubTab === 'FORMM' && (
            <div className="bg-white p-8 sm:p-10 rounded-3xl border-4 border-double border-slate-900 shadow-xl max-w-3xl mx-auto space-y-5 text-slate-800 print:shadow-none print:border-4 print:border-slate-900 print:p-6 print:m-0 print:max-w-none print:w-full">
              
              {/* Invocations */}
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 border-b border-slate-300 pb-1 px-1">
                {INVOCATIONS.formM.map(text => <span key={text}>{text}</span>)}
              </div>

              {/* Letterhead Top Row */}
              <div className="flex items-start justify-between gap-4 pt-1">
                <div 
                  className="w-16 h-16 rounded-2xl flex items-center justify-center font-black text-3xl shadow-sm border-2 border-slate-400 overflow-hidden shrink-0"
                  style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
                >
                  {tenant?.logo_url ? (
                    <img src={tenant.logo_url} alt={t('reports.logo')} className="w-full h-full object-contain p-1" />
                  ) : (
                    <span>{tenant?.logo_icon || '🏢'}</span>
                  )}
                </div>

                <div className="text-center flex-1 space-y-0.5 min-w-0">
                  <div className="text-xl sm:text-2xl font-black text-slate-950 uppercase">
                    {tenant?.mandi_name ? t('reports.apmcSecretaryOfficeOf', { mandi: tenant.mandi_name }) : t('reports.apmcSecretaryOffice')}
                  </div>
                  <div className="text-xs sm:text-sm font-black uppercase text-slate-800">
                    {tenant?.firm_name}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-slate-600">
                    {t('reports.monthlyReturnMarketFeeRdf')}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {tenant?.shop_no}, {tenant?.mandi_name} {t('reports.apmcLic2')} {tenant?.apmc_license_no}
                  </div>
                </div>

                <div className="text-right text-[10px] font-mono space-y-0.5 shrink-0 bg-slate-50 p-2.5 rounded-xl border border-slate-300">
                  <div><span className="text-slate-500">{t('reports.period')}</span> <span className="font-bold text-slate-900">{reportPeriod}</span></div>
                  <div><span className="text-slate-500">{t('reports.filingDate')}</span> <span className="font-bold text-slate-900">{new Date().toLocaleDateString('en-IN')}</span></div>
                  <div><span className="text-slate-500">{t('reports.challanRef')}</span> <span className="font-bold text-slate-900"><span className="inline-block w-32 border-b border-slate-400" /></span></div>
                </div>
              </div>

              {/* Title Banner */}
              <div className="text-center">
                <span className="inline-block px-5 py-1 bg-slate-900 text-white rounded-lg text-xs font-black uppercase tracking-widest shadow-xs">
                  {t('reports.formMSeeRule29')}
                </span>
              </div>

              <table className="w-full text-xs text-left border border-slate-300">
                <thead className="bg-slate-100 font-bold border-b border-slate-300">
                  <tr>
                    <th className="p-2.5">{t('reports.categoryProduce')}</th>
                    <th className="p-2.5 text-center">{t('reports.consignmentsInward')}</th>
                    <th className="p-2.5 text-right">{t('reports.grossTurnover')}</th>
                    <th className="p-2.5 text-right">{t('reports.marketFeePctHeader', { pct: formatPct(rates.marketFeePct) })}</th>
                    <th className="p-2.5 text-right">{t('reports.rdfPctHeader', { pct: formatPct(rates.rdfPct) })}</th>
                    <th className="p-2.5 text-right">{t('reports.totalCessRemitted')}</th>
                  </tr>
                </thead>
                <tbody>
                  {formMRows.length === 0 ? (
                    <tr className="border-b border-slate-200">
                      <td colSpan="6" className="p-2.5 text-center text-slate-500">{t('reports.noSalesInPeriod')}</td>
                    </tr>
                  ) : formMRows.map(row => (
                    <tr key={row.commodity} className="border-b border-slate-200">
                      <td className="p-2.5 font-bold">{row.commodity}</td>
                      <td className="p-2.5 text-center font-mono">{t('reports.lotsCount', { count: row.lots })}</td>
                      <td className="p-2.5 text-right font-mono font-bold">{formatRupees(row.gross)}</td>
                      <td className="p-2.5 text-right font-mono">{formatRupees(row.marketFee)}</td>
                      <td className="p-2.5 text-right font-mono">{formatRupees(row.rdf)}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-emerald-800">{formatRupees(row.marketFee + row.rdf)}</td>
                    </tr>
                  ))}
                  <tr className="font-black bg-slate-100 text-sm">
                    <td colSpan="2" className="p-2.5 uppercase">{t('reports.consolidatedTotal')}</td>
                    <td className="p-2.5 text-right font-mono">{formatRupees(formMTotals.gross)}</td>
                    <td className="p-2.5 text-right font-mono">{formatRupees(formMTotals.marketFee)}</td>
                    <td className="p-2.5 text-right font-mono">{formatRupees(formMTotals.rdf)}</td>
                    <td className="p-2.5 text-right font-mono text-purple-900 font-black">{formatRupees(formMTotals.marketFee + formMTotals.rdf)}</td>
                  </tr>
                </tbody>
              </table>

              <div className="pt-6 border-t-2 border-slate-300 flex justify-between text-xs font-bold text-slate-600">
                <div>{t('reports.challanRef')} <b><span className="inline-block w-32 border-b border-slate-400" /></b></div>
                <div>{t('reports.authorizedSignatoryCommissionAgentStamp')}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          BUYER MANDI PURCHA MODAL (DUAL VIEW: LETTERPAD & THERMAL 80MM)
      ========================================================================== */}
      {selectedPurcha && (
        <Modal onClose={() => setSelectedPurcha(null)} className="rounded-3xl max-w-2xl p-6 space-y-4 border border-slate-300">
          {/* Modal Controls Bar */}
          <div className="flex flex-wrap justify-between items-center border-b pb-3 print:hidden gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPurchaFormat('LETTERPAD')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    purchaFormat === 'LETTERPAD'
                      ? 'bg-white text-slate-900 shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                📄 {t('reports.letterpadInvoice')}
              </button>
              <button
                type="button"
                onClick={() => setPurchaFormat('THERMAL')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    purchaFormat === 'THERMAL'
                      ? 'bg-white text-slate-900 shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
              >
                🧾 {t('reports.n80mmThermalPos')}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => window.print()}
                className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" /> {t('reports.print')}
              </button>
              <button onClick={() => setSelectedPurcha(null)} className="text-slate-400 hover:text-slate-700 text-lg p-1 cursor-pointer">✕</button>
            </div>
          </div>

          {/* FORMAT 1: AUTHENTIC MANDI LETTERPAD PURCHA */}
          {purchaFormat === 'LETTERPAD' ? (
            <div className="border-4 border-double border-slate-900 p-6 sm:p-8 rounded-2xl space-y-5 text-slate-900 bg-white print:border-4 print:border-slate-900 print:shadow-none print:p-6 print:m-0">
              {/* Invocations */}
              <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 border-b border-slate-300 pb-1 px-1">
                {INVOCATIONS.bill.map(text => <span key={text}>{text}</span>)}
              </div>

              {/* Letterhead Top Row */}
              <div className="flex items-start justify-between gap-4 pt-1">
                <div 
                  className="w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-sm border border-slate-300 overflow-hidden shrink-0"
                  style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
                >
                  {tenant?.logo_url ? (
                    <img src={tenant.logo_url} alt={t('reports.logo')} className="w-full h-full object-contain p-1" />
                  ) : (
                    <span>{tenant?.logo_icon || '🍎'}</span>
                  )}
                </div>

                <div className="text-center flex-1 space-y-0.5 min-w-0">
                  <div className="text-xl sm:text-2xl font-black text-slate-950">
                    {tenant?.hindi_name || tenant?.firm_name}
                  </div>
                  <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-800">
                    {tenant?.firm_name}
                  </div>
                  <div className="text-[10px] font-bold text-slate-600 uppercase">
                    {t('reports.commissionAgentGeneralOrderSuppliers')}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {tenant?.shop_no}, {tenant?.mandi_name}
                  </div>
                </div>

                <div className="text-right text-[10px] font-mono space-y-0.5 shrink-0 bg-slate-50 p-2 rounded-xl border border-slate-200">
                  <div><span className="text-slate-500">{t('reports.apmcLic')}</span> <span className="font-bold">{tenant?.apmc_license_no}</span></div>
                  <div><span className="text-slate-500">{t('reports.gstin')}</span> <span className="font-bold">{tenant?.gstin}</span></div>
                  <div><span className="text-slate-500">{t('reports.phone')}</span> <span className="font-bold">{tenant?.phone}</span></div>
                </div>
              </div>

              {/* Banking Band */}
              <div className="bg-slate-50 border-t border-b border-slate-300 py-1 px-3 text-[10px] font-mono flex flex-wrap justify-between items-center text-slate-700 rounded">
                <span><b>{t('reports.bank2')}</b> {tenant?.bank_name} (A/C: {tenant?.account_no})</span>
                <span><b>{t('reports.ifsc')}</b> {tenant?.ifsc}</span>
                <span className="text-emerald-800 font-bold"><b>{t('reports.upi2')}</b> {tenant?.upi_id}</span>
              </div>

              {/* Banner */}
              <div className="text-center">
                <span className="inline-block px-4 py-1 bg-slate-900 text-white rounded-lg text-xs font-black uppercase tracking-wider shadow-xs">
                  {t('reports.buyerMandiInvoice')}
                </span>
              </div>

              {/* Particulars */}
              <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="space-y-1">
                  <div><span className="font-bold text-slate-500">{t('reports.buyerName')}</span> <span className="font-black text-slate-900 text-sm ml-1">{selectedPurcha.buyer_name}</span></div>
                  {selectedPurcha.buyer_contact && <div><span className="font-bold text-slate-500">{t('reports.contactPhone')}</span> <span className="font-mono ml-1">{selectedPurcha.buyer_contact}</span></div>}
                  <div><span className="font-bold text-slate-500">{t('reports.farmerLot')}</span> <span className="ml-1">{selectedPurcha.farmer_name || t('reports.kisan')} ({selectedPurcha.lot_id || t('reports.lot2')})</span></div>
                </div>
                <div className="space-y-1 text-right">
                  <div><span className="font-bold text-slate-500">{t('reports.purchaSlipNo')}</span> <span className="font-mono font-black text-purple-900 ml-1">{selectedPurcha.sale_code || selectedPurcha.id}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.dateTime')}</span> <span className="ml-1">{selectedPurcha.dateFormatted || t('common.today')} {selectedPurcha.time || ''}</span></div>
                  <div><span className="font-bold text-slate-500">{t('reports.paymentTerms')}</span> <span className="font-bold text-slate-800 ml-1">{t('reports.n15DaysCredit')}</span></div>
                </div>
              </div>

              {/* Items Table */}
              <table className="w-full text-xs text-left border border-slate-300">
                <thead className="bg-slate-100 font-bold border-b border-slate-300">
                  <tr>
                    <th className="p-2.5">{t('reports.produceDescription')}</th>
                    <th className="p-2.5 text-center">{t('reports.bagsCrates')}</th>
                    <th className="p-2.5 text-right">{t('reports.rateBag')}</th>
                    <th className="p-2.5 text-right">{t('reports.produceAmount')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-200">
                    <td className="p-2.5 font-bold text-slate-900">{selectedPurcha.commodity_name || t('reports.produce')}</td>
                    <td className="p-2.5 text-center font-bold font-mono">
                      {selectedPurcha.quantity}
                      {selectedPurcha.netWeight ? <span className="block text-[10px] font-normal text-slate-500">{t('statement.netWeightKg', { kg: selectedPurcha.netWeight })}</span> : null}
                    </td>
                    <td className="p-2.5 text-right font-mono">₹{parseFloat(selectedPurcha.rate || 0).toLocaleString()}{selectedPurcha.rateBasis && selectedPurcha.rateBasis !== 'unit' ? ` ${t(rateBasisKey(selectedPurcha.rateBasis))}` : ''}</td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900">₹{selectedPurcha.gross?.toLocaleString()}</td>
                  </tr>
                  <tr className="text-slate-600 bg-slate-50/50">
                    <td colSpan="3" className="px-2.5 py-1 text-right font-medium">{t('reports.buyerDamiAtPct', { pct: formatPct(selectedPurcha.damiRate) })}</td>
                    <td className="px-2.5 py-1 text-right font-mono font-bold text-slate-900">₹{selectedPurcha.dami?.toLocaleString()}</td>
                  </tr>
                  <tr className="text-slate-600 bg-slate-50/50">
                    <td colSpan="3" className="px-2.5 py-1 text-right font-medium">{t('reports.loadingPalledariAtRate', { amount: formatRupees(rates.loadingPalledariPerUnit) })}</td>
                    <td className="px-2.5 py-1 text-right font-mono font-bold text-slate-900">₹{selectedPurcha.loading?.toLocaleString()}</td>
                  </tr>
                  {selectedPurcha.marketFee > 0 && (
                    <tr className="text-slate-600 bg-slate-50/50">
                      <td colSpan="3" className="px-2.5 py-1 text-right font-medium">{t('sales.marketFeeLine')}</td>
                      <td className="px-2.5 py-1 text-right font-mono font-bold text-slate-900">₹{selectedPurcha.marketFee.toLocaleString()}</td>
                    </tr>
                  )}
                  <tr className="border-t-2 border-slate-900 bg-purple-50 font-black text-purple-950 text-sm">
                    <td colSpan="3" className="p-3 text-right uppercase tracking-wide">{t('reports.totalNetPayable')}</td>
                    <td className="p-3 text-right font-mono text-base font-black text-purple-900">
                      ₹{selectedPurcha.netBill?.toLocaleString()}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Disclaimers & Signatures */}
              <div className="text-[10px] text-slate-600 leading-relaxed bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <b>{t('reports.statutoryNotice')}</b> {t('reports.paymentTermsNotice', { days: rates.creditDays, pct: formatPct(rates.interestAnnualPct) })}
              </div>

              <div className="pt-4 border-t-2 border-slate-300 flex justify-between text-xs font-bold text-slate-600">
                <div>{t('reports.buyerConsigneeSignature')}</div>
                <div>{t('reports.text3')} {tenant?.firm_name} {t('reports.munshiStamp')}</div>
              </div>
            </div>
          ) : (
            /* FORMAT 2: THERMAL 80MM POS RECEIPT */
            <div className="max-w-sm mx-auto space-y-3 font-mono text-xs text-slate-900 p-4 border border-dashed border-slate-300 rounded-2xl bg-white print:border-none print:p-0">
              <div className="text-center space-y-0.5 border-b pb-2">
                <div className="font-black text-base uppercase">{tenant?.firm_name}</div>
                <div className="text-[10px] text-slate-600">{tenant?.mandi_name} {t('reports.shop')} {tenant?.shop_no}</div>
                <div className="text-[10px] text-slate-500">{t('reports.lic')} {tenant?.apmc_license_no} {t('reports.ph')} {tenant?.phone}</div>
                <div className="text-[11px] font-black uppercase mt-1 bg-slate-100 py-0.5 rounded">
                  {t('reports.buyerPurcha')}
                </div>
              </div>

              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('reports.purchaNo')}</span>
                  <span className="font-bold">{selectedPurcha.sale_code || selectedPurcha.id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('reports.dateTime2')}</span>
                  <span>{selectedPurcha.dateFormatted || t('common.today')} {selectedPurcha.time || ''}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('reports.buyerName')}</span>
                  <span className="font-black text-slate-900">{selectedPurcha.buyer_name}</span>
                </div>
                {selectedPurcha.buyer_contact && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('reports.buyerPhone')}</span>
                    <span>{selectedPurcha.buyer_contact}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('reports.farmerLot2')}</span>
                  <span>{selectedPurcha.farmer_name || t('reports.kisan')} ({selectedPurcha.lot_id || t('reports.lot2')})</span>
                </div>
              </div>

              <table className="w-full text-[11px] border-t border-b border-dashed border-slate-400 py-1 my-2">
                <thead>
                  <tr className="border-b border-dashed border-slate-300 text-slate-500">
                    <th className="py-1 text-left">{t('reports.item')}</th>
                    <th className="py-1 text-center">{t('reports.qty')}</th>
                    <th className="py-1 text-right">{t('reports.rate')}</th>
                    <th className="py-1 text-right">{t('reports.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="py-1 font-bold">{selectedPurcha.commodity_name || t('reports.produce')}</td>
                    <td className="py-1 text-center font-bold">{selectedPurcha.quantity}</td>
                    <td className="py-1 text-right font-mono">₹{parseFloat(selectedPurcha.rate || 0).toLocaleString()}</td>
                    <td className="py-1 text-right font-mono font-bold">₹{selectedPurcha.gross?.toLocaleString()}</td>
                  </tr>
                </tbody>
              </table>

              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-600">{t('reports.produceValue')}</span>
                  <span className="font-bold">₹{selectedPurcha.gross?.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('reports.buyerDamiAtPct', { pct: formatPct(selectedPurcha.damiRate) })}</span>
                  <span>₹{selectedPurcha.dami?.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('reports.loadingPalledariAtRate', { amount: formatRupees(rates.loadingPalledariPerUnit) })}</span>
                  <span>₹{selectedPurcha.loading?.toLocaleString()}</span>
                </div>
                {selectedPurcha.marketFee > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>{t('sales.marketFeeLine')}</span>
                    <span>₹{selectedPurcha.marketFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between font-black text-sm border-t border-slate-900 pt-1">
                  <span>{t('reports.totalPayable')}</span>
                  <span className="text-purple-900">₹{selectedPurcha.netBill?.toLocaleString()}</span>
                </div>
              </div>

              <div className="text-[9px] text-slate-500 leading-tight pt-1 border-t border-dashed border-slate-300">
                {t('reports.paymentTermsShort', { days: rates.creditDays, pct: formatPct(rates.interestAnnualPct) })}
              </div>

              <div className="flex justify-between pt-4 text-[10px] text-slate-600">
                <div>{t('reports.buyerSignature')}</div>
                <div>{t('reports.munshiSignature')}</div>
              </div>
            </div>
          )}

          {/* Modal Bottom Close */}
          <div className="flex justify-end pt-3 border-t print:hidden">
            <button
              onClick={() => setSelectedPurcha(null)}
              className="px-5 py-2 border border-slate-300 hover:bg-slate-50 rounded-xl font-bold text-xs text-slate-700 cursor-pointer"
            >
              {t('common.close')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
