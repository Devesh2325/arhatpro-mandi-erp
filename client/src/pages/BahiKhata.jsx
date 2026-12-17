import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { CASH_ACCOUNT } from '../constants/accounts';
import { useTenant } from '../context/TenantContext';
import { getTenantRates, formatPct } from '../utils/rates';
import { todayIST, formatRupees } from '../utils/format';
import { useSearchPrefill } from '../utils/searchPrefill';
import Modal from '../components/Modal';
import CancelReasonModal from '../components/CancelReasonModal';
import { useAuth } from '../context/AuthContext';
import StatementModal from '../components/StatementModal';
import { ListFooter, DateRangeFilter } from '../components/ListControls';
import {
  Landmark,
  ArrowLeftRight,
  Ban,
  Calendar,
  Wallet,
  BookOpen,
  DollarSign, 
  ArrowUpRight, 
  ArrowDownLeft, 
  ShieldCheck, 
  Clock, 
  Plus, 
  Search, 
  Filter, 
  AlertTriangle, 
  CheckCircle, 
  RefreshCw, 
  X, 
  Receipt,
  Scale,
  FileText,
  Printer,
  Download,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Truck,
  Package,
  MessageCircle
} from 'lucide-react';
import ReminderListModal from '../components/ReminderListModal';

const JOURNAL_PAGE = 100;

// The menu opens the books in parts, each with only its own tabs:
//   khata: party accounts (buyer udhaar first), 15-day aging, crates, driver freight
//   rokad: the cash / bank book
//   ca:    journal, trial balance, balance sheet (for the accountant)
// Without a view every tab is shown (as before).
const VIEW_TABS = {
  khata: ['ACCOUNTS', 'AGING', 'CRATES', 'DRIVERS'],
  rokad: ['CASHBOOK'],
  ca: ['JOURNAL', 'TRIAL_BALANCE', 'BALANCE_SHEET']
};
const VIEW_TITLES = {
  khata: ['menu.udhaar', 'menu.udhaarHelp'],
  rokad: ['menu.rokad', 'menu.rokadHelp'],
  ca: ['menu.caBooks', 'menu.caBooksHelp']
};

export default function BahiKhata({ view }) {
  const { t, localize } = useLanguage();
  const { workspaceConfig, currentTenant, activeTenant } = useTenant();
  const rates = getTenantRates(currentTenant || activeTenant);
  // Ledger line label: system lines carry a key, journal accounts carry their own name
  const ledgerLabel = (item) => {
    if (!item?.key) return item?.name || '';
    if (item.key === 'commissionIncome' && item.ratePct !== undefined) {
      return t('ledger.commissionIncomeAt', { pct: formatPct(item.ratePct) });
    }
    return t(`ledger.${item.key}`);
  };
  const { user, isImpersonating } = useAuth();
  // Cancelling (reversal entries) is for the owner/admin only, never while impersonating
  const isAdmin = !isImpersonating && ['shop_admin', 'super_admin'].includes(user?.role);
  const [activeTab, setActiveTab] = useState(() => (VIEW_TABS[view] ? VIEW_TABS[view][0] : 'ACCOUNTS')); // ACCOUNTS, CRATES, DRIVERS, CASHBOOK, JOURNAL, TRIAL_BALANCE, BALANCE_SHEET, AGING
  // Rokad: which book (cash / bank) and which day ('' = all days)
  const [bookMode, setBookMode] = useState('cash');
  const [bookDate, setBookDate] = useState(todayIST());
  const [cashDays, setCashDays] = useState([]);
  const [openingMode, setOpeningMode] = useState('cash');
  const [showContraModal, setShowContraModal] = useState(false);
  const [contraForm, setContraForm] = useState({ direction: 'deposit', amount: '', date: todayIST(), narration: '' });
  // { title, details, run: async (reason) => void } for the shared cancel dialog
  const [cancelTarget, setCancelTarget] = useState(null);
  const [receiptsFor, setReceiptsFor] = useState(null);
  const [receiptsList, setReceiptsList] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [cashEntries, setCashEntries] = useState([]);
  const [journalEntries, setJournalEntries] = useState([]);
  const [journalFrom, setJournalFrom] = useState('');
  const [journalTo, setJournalTo] = useState('');
  const [journalTotal, setJournalTotal] = useState(0);
  const [journalTotalAmount, setJournalTotalAmount] = useState(0);
  const [journalHasMore, setJournalHasMore] = useState(false);
  const [journalLoadingMore, setJournalLoadingMore] = useState(false);
  // Party statement (khata) being viewed: { kind: 'buyer', accountId } or { kind: 'farmer', farmerName }
  const [statementFor, setStatementFor] = useState(null);
  const [showReminders, setShowReminders] = useState(false);
  const [trialBalance, setTrialBalance] = useState(null);
  const [balanceSheet, setBalanceSheet] = useState(null);
  const [agingData, setAgingData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [message, setMessage] = useState(null);
  const [expandedRows, setExpandedRows] = useState({});

  // Driver Ledger state
  const [driversData, setDriversData] = useState({ summary: {}, drivers: [] });
  const [showDriverPaymentModal, setShowDriverPaymentModal] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState(null);
  const [driverPaymentForm, setDriverPaymentForm] = useState({
    amount: '',
    paymentMode: 'Cash',
    narration: ''
  });
  const [expandedDriverTrips, setExpandedDriverTrips] = useState({});

  // Crate Ledger state
  const [cratesData, setCratesData] = useState({ summary: {}, partyCrates: [], driverCrates: [], recentTransactions: [] });
  const [crateFilter, setCrateFilter] = useState('ALL'); // 'ALL', 'FARMER', 'BUYER', 'DRIVER'
  const [showCrateModal, setShowCrateModal] = useState(false);
  const [crateForm, setCrateForm] = useState({
    entityType: 'party',
    entityName: '',
    entityPhone: '',
    partyType: 'Buyer',
    vehicleNo: '',
    movementType: 'RECEIVED',
    cratesCount: '',
    referenceType: 'empty_return',
    notes: ''
  });

  // Buyer Payment Receipt Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedBuyerForPayment, setSelectedBuyerForPayment] = useState(null);
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    paymentMode: 'Cash',
    narration: '',
    date: todayIST(),
    reference: ''
  });

  // Account Type Filter
  // The "udhaar" menu opens on buyers; farmers have their own Kisan Hisaab screen
  const [accountTypeFilter, setAccountTypeFilter] = useState(view === 'khata' ? 'Buyer' : 'ALL'); // 'ALL', 'Buyer', 'Farmer', 'Driver', 'Agent'

  // Quick search (Ctrl+K) picked a buyer: show them in the list and open their khata
  useSearchPrefill(view === 'khata' ? 'bahi-khata' : null, ({ q, accountId }) => {
    setActiveTab('ACCOUNTS');
    setAccountTypeFilter('Buyer');
    setSearchTerm(q || '');
    if (accountId) setStatementFor({ kind: 'buyer', accountId });
  });

  // Cashbook form state
  // openingCash/totalJama/totalKharch/closingBalance describe the day picked (or all days);
  // bookOpening is the book's own opening balance (what "Edit opening" changes)
  const [cashSummary, setCashSummary] = useState({ openingCash: 0, totalJama: 0, totalKharch: 0, closingBalance: 0, bookOpening: 0 });
  const [showOpeningCashModal, setShowOpeningCashModal] = useState(false);
  const [openingCashInput, setOpeningCashInput] = useState('0');
  const [showCashModal, setShowCashModal] = useState(false);
  const emptyCashForm = () => ({ entry_type: 'cash_out', amount: '', head: '', description: '', date: bookDate || todayIST(), mode: bookMode });
  const [cashForm, setCashForm] = useState(emptyCashForm);

  // Double-entry Journal form state
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [journalDate, setJournalDate] = useState(todayIST());
  const [journalNarration, setJournalNarration] = useState('');
  const [journalRows, setJournalRows] = useState([
    { account_id: '', debit_amount: '', credit_amount: '' },
    { account_id: '', debit_amount: '', credit_amount: '' }
  ]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadData();
  }, [activeTab, bookMode, bookDate, journalFrom, journalTo]);

  // Journal search runs on the server (the register is loaded a page at a time)
  useEffect(() => {
    if (activeTab !== 'JOURNAL') return undefined;
    const timer = setTimeout(() => {
      loadJournalPage(0).then(res => applyJournalPage(res, false)).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadJournalPage = (offset) => api.getJournal({
    paged: 1, limit: JOURNAL_PAGE, offset, fromDate: journalFrom, toDate: journalTo, q: searchTerm.trim()
  });

  const applyJournalPage = (res, append) => {
    const items = Array.isArray(res) ? res : (res?.items || []);
    setJournalEntries(prev => (append ? [...prev, ...items] : items));
    setJournalTotal(Array.isArray(res) ? items.length : (Number(res?.total) || 0));
    setJournalTotalAmount(Array.isArray(res)
      ? items.reduce((s, j) => s + (parseFloat(j.amount) || 0), 0)
      : (Number(res?.totalAmount) || 0));
    setJournalHasMore(!Array.isArray(res) && !!res?.hasMore);
  };

  const loadMoreJournal = async () => {
    setJournalLoadingMore(true);
    try {
      applyJournalPage(await loadJournalPage(journalEntries.length), true);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setJournalLoadingMore(false);
    }
  };

  const loadData = async () => {
    setLoading(true);
    setMessage(null);
    try {
      if (activeTab === 'ACCOUNTS') {
        const [accRes, partiesRes, crateRes] = await Promise.all([
          api.getAccounts(),
          api.getParties().catch(() => []),
          api.getCratesLedger().catch(() => ({ partyCrates: [] }))
        ]);
        const crateMap = {};
        (crateRes.partyCrates || []).forEach(cp => {
          crateMap[cp.name] = cp.netBalance;
        });

        const rawParties = Array.isArray(partiesRes) ? partiesRes : (partiesRes?.parties || []);
        const merged = (accRes.accounts || []).map(a => ({
          ...a,
          party_type: 'Buyer',
          crates_balance: crateMap[a.party_name] || 0
        }));

        rawParties.forEach(p => {
          if (p.type !== 'Buyer' && !merged.find(m => m.name === p.name)) {
            merged.push({
              id: p.id,
              name: p.name,
              party_name: p.name,
              account_type: p.type || 'Farmer',
              phone: p.mobile,
              city: p.city || p.address,
              balance: p.current_balance || 0,
              crates_balance: crateMap[p.name] || 0
            });
          }
        });

        setAccounts(merged);
      } else if (activeTab === 'DRIVERS') {
        const res = await api.getDriversLedger();
        setDriversData(res || { summary: {}, drivers: [] });
      } else if (activeTab === 'CRATES') {
        const res = await api.getCratesLedger();
        setCratesData(res || { summary: {}, partyCrates: [], driverCrates: [], recentTransactions: [] });
      } else if (activeTab === 'CASHBOOK') {
        const [cashRes, accRes] = await Promise.all([
          api.getCashbook({ mode: bookMode, date: bookDate }),
          api.getAccounts()
        ]);
        setCashEntries(cashRes.entries || cashRes.transactions || []);
        setCashDays(cashRes.days || []);
        const opCash = cashRes.openingCash !== undefined ? (parseFloat(cashRes.openingCash) || 0) : 0;
        const p = cashRes.period;
        setCashSummary(p ? {
          openingCash: parseFloat(p.opening) || 0,
          totalJama: parseFloat(p.jama) || 0,
          totalKharch: parseFloat(p.kharch) || 0,
          closingBalance: parseFloat(p.closing) || 0,
          bookOpening: opCash
        } : {
          openingCash: opCash,
          totalJama: parseFloat(cashRes.totalJama) || 0,
          totalKharch: parseFloat(cashRes.totalKharch) || 0,
          closingBalance: cashRes.closingBalance !== undefined ? (parseFloat(cashRes.closingBalance) || 0) : 0,
          bookOpening: opCash
        });
        setOpeningCashInput(opCash.toString());
        setAccounts(accRes.accounts || []);
      } else if (activeTab === 'AGING') {
        const res = await api.getDebtorAging();
        setAgingData(res.debtors || []);
      } else if (activeTab === 'JOURNAL') {
        const [accRes, jvRes] = await Promise.all([
          api.getAccounts(),
          loadJournalPage(0)
        ]);
        setAccounts(accRes.accounts || []);
        applyJournalPage(jvRes, false);
      } else if (activeTab === 'TRIAL_BALANCE') {
        const tbRes = await api.getTrialBalance();
        setTrialBalance(tbRes);
      } else if (activeTab === 'BALANCE_SHEET') {
        const bsRes = await api.getBalanceSheet();
        setBalanceSheet(bsRes);
      }
    } catch (err) {
      console.error('Failed to load ledger data:', err);
      // e.g. Trial Balance / Balance Sheet are not in the agency's plan: say why the report is empty
      if (activeTab === 'TRIAL_BALANCE' || activeTab === 'BALANCE_SHEET') {
        setMessage({ type: 'error', text: err.message || t('bahiKhata.reportLoadFailed') });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOpeningCash = async (e) => {
    e.preventDefault();
    try {
      const amt = Math.max(0, parseFloat(openingCashInput) || 0);
      await api.setOpeningCash(amt, openingMode);
      setMessage({
        type: 'success',
        text: openingMode === 'bank'
          ? t('bahiKhata.openingBankBalanceUpdated', { amt: amt.toLocaleString() })
          : t('bahiKhata.openingCashBalanceUpdated', { amt: amt.toLocaleString() })
      });
      setShowOpeningCashModal(false);
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateOpeningCash') });
    }
  };

  // Cashbook Submit
  const handleCashSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      await api.createCashEntry({
        entry_type: cashForm.entry_type,
        amount: parseFloat(cashForm.amount),
        description: cashForm.description,
        date: cashForm.date,
        mode: cashForm.mode,
        head: cashForm.head
      });
      setMessage({ type: 'success', text: t('bahiKhata.rokadCashEntryRecordedSuccessfully') });
      setShowCashModal(false);
      setCashForm(emptyCashForm());
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.recordCashEntry') });
    } finally {
      setSubmitting(false);
    }
  };

  // Journal options helper (Cash in Hand, Bank, and all Ledger Accounts)
  const journalAccountOptions = [
    { id: CASH_ACCOUNT, name: t('bahiKhata.cashHand'), type: 'Cash' },
    { id: 'Bank / Online Account', name: 'Bank / Online Account', type: 'Bank' },
    ...accounts.map(a => ({ id: a.name, name: a.name, type: a.account_type || 'Ledger' }))
  ];
  const totalDebit = journalRows.reduce((sum, r) => sum + (parseFloat(r.debit_amount) || 0), 0);
  const totalCredit = journalRows.reduce((sum, r) => sum + (parseFloat(r.credit_amount) || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  // Buyer Payment Submit
  const handleBuyerPaymentSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const amt = parseFloat(paymentForm.amount);
      if (!amt || amt <= 0) throw new Error('Please enter a valid payment amount.');
      await api.recordPayment({
        accountId: selectedBuyerForPayment?.id,
        amount: amt,
        mode: paymentForm.paymentMode,
        narration: paymentForm.narration,
        date: paymentForm.date,
        reference: paymentForm.reference
      });
      setMessage({ type: 'success', text: t('bahiKhata.successfullyReceived', { amt: amt.toLocaleString(), value: selectedBuyerForPayment?.name || selectedBuyerForPayment?.party_name }) });
      setShowPaymentModal(false);
      setPaymentForm({ amount: '', paymentMode: 'Cash', narration: '', date: todayIST(), reference: '' });
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.recordPayment') });
    } finally {
      setSubmitting(false);
    }
  };

  // Cash deposited into / withdrawn from the bank
  const handleContraSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const amt = parseFloat(contraForm.amount);
      await api.recordContra({ ...contraForm, amount: amt });
      setMessage({ type: 'success', text: contraForm.direction === 'deposit' ? t('bahiKhata.contraDepositDone', { amt: amt.toLocaleString() }) : t('bahiKhata.contraWithdrawDone', { amt: amt.toLocaleString() }) });
      setShowContraModal(false);
      setContraForm({ direction: 'deposit', amount: '', date: todayIST(), narration: '' });
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('cancelEntry.failed') });
    } finally {
      setSubmitting(false);
    }
  };

  // Shared cancel flow: the dialog asks for a reason, then runs the request
  const askCancel = (title, details, request) => {
    setCancelTarget({
      title,
      details,
      run: async (reason) => {
        await request(reason);
        setCancelTarget(null);
        setMessage({ type: 'success', text: t('cancelEntry.done') });
        loadData();
        if (receiptsFor) openReceipts(receiptsFor);
      }
    });
  };

  // A Rokad/bank row is cancelled through the record it belongs to
  const cancelMoneyRow = (entry) => {
    const amount = `₹${(parseFloat(entry.amount) || 0).toLocaleString('en-IN')}`;
    const details = `${entry.date || ''} · ${entry.title} · ${amount}`;
    if (entry.cancelKind === 'receipt') {
      askCancel(t('cancelEntry.cancelReceiptTitle'), details, (reason) => api.cancelReceipt(entry.ref_id, reason));
    } else if (entry.cancelKind === 'farmerPayment') {
      askCancel(t('cancelEntry.cancelFarmerPaymentTitle'), details, (reason) => api.cancelFarmerPayment(entry.ref_id, reason));
    } else if (entry.cancelKind === 'driverPayment') {
      askCancel(t('drivers.cancelTitle'), details, (reason) => api.cancelDriverPayment(entry.ref_id, reason));
    } else {
      askCancel(t('cancelEntry.cancelEntryTitle'), details, (reason) => api.cancelCashEntry(entry.id, reason));
    }
  };

  const openReceipts = async (acc) => {
    setReceiptsFor(acc);
    try {
      const list = await api.getReceipts(acc.id);
      setReceiptsList(Array.isArray(list) ? list : []);
    } catch (err) {
      setReceiptsList([]);
      setMessage({ type: 'error', text: err.message });
    }
  };

  const handleAddJournalRow = () => {
    setJournalRows([...journalRows, { account_id: '', debit_amount: '', credit_amount: '' }]);
  };

  const handleJournalRowChange = (index, field, value) => {
    const updated = [...journalRows];
    updated[index][field] = value;
    // Mutually exclusive debit and credit on single line
    if (field === 'debit_amount' && value) updated[index].credit_amount = '';
    if (field === 'credit_amount' && value) updated[index].debit_amount = '';
    setJournalRows(updated);
  };

  const handleJournalSubmit = async (e) => {
    e.preventDefault();
    if (!isBalanced) {
      setMessage({ type: 'error', text: t('bahiKhata.doubleEntryRuleViolationTotal') });
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      const payloadEntries = journalRows
        .filter(r => r.account_id && (parseFloat(r.debit_amount) > 0 || parseFloat(r.credit_amount) > 0))
        .map(r => ({
          account_id: r.account_id,
          account_name: r.account_id,
          debit_amount: parseFloat(r.debit_amount) || 0,
          credit_amount: parseFloat(r.credit_amount) || 0
        }));

      await api.createJournalEntry({
        voucher_date: journalDate,
        narration: journalNarration,
        entries: payloadEntries
      });
      setMessage({ type: 'success', text: t('bahiKhata.doubleEntryJournalVoucherPosted') });
      setShowJournalModal(false);
      setJournalRows([
        { account_id: '', debit_amount: '', credit_amount: '' },
        { account_id: '', debit_amount: '', credit_amount: '' }
      ]);
      setJournalNarration('');
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.postJournal') });
    } finally {
      setSubmitting(false);
    }
  };

  // Driver Freight Payment Submit
  const handleDriverPaymentSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const amt = parseFloat(driverPaymentForm.amount);
      if (!amt || amt <= 0) throw new Error('Please enter a valid amount.');
      await api.payDriverFreight({
        driverName: selectedDriver?.driverName || 'Driver',
        truckNo: selectedDriver?.truckNo || '',
        amount: amt,
        paymentMode: driverPaymentForm.paymentMode,
        narration: driverPaymentForm.narration
      });
      setMessage({ type: 'success', text: t('bahiKhata.successfullyPaidDriver', { amt: amt.toLocaleString(), value: selectedDriver?.driverName || '', value2: selectedDriver?.truckNo || '' }) });
      setShowDriverPaymentModal(false);
      setDriverPaymentForm({ amount: '', paymentMode: 'Cash', narration: '' });
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.payment') });
    } finally {
      setSubmitting(false);
    }
  };

  // Crate Movement Submit
  const handleCrateMovementSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const count = parseInt(crateForm.cratesCount, 10);
      if (!count || count <= 0) throw new Error('Please enter valid crates count.');
      if (!crateForm.entityName.trim()) throw new Error('Please enter party or driver name.');

      await api.recordCrateMovement({
        ...crateForm,
        cratesCount: count
      });
      setMessage({ type: 'success', text: t('bahiKhata.successfullyRecordedCrates', { count: count, movementType: crateForm.movementType.toLowerCase(), entityName: crateForm.entityName }) });
      setShowCrateModal(false);
      setCrateForm({
        entityType: 'party',
        entityName: '',
        entityPhone: '',
        partyType: 'Buyer',
        vehicleNo: '',
        movementType: 'RECEIVED',
        cratesCount: '',
        referenceType: 'empty_return',
        notes: ''
      });
      loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.crateEntry') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <BookOpen className="w-7 h-7 text-indigo-600" />
            {VIEW_TITLES[view] ? t(VIEW_TITLES[view][0]) : t('bahiKhata.bahiKhataCrateDriverLedger')}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {VIEW_TITLES[view] ? t(VIEW_TITLES[view][1]) : t('bahiKhata.indianMandiDoubleEntryAccounting')}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {activeTab === 'CRATES' && (
            <button
              onClick={() => setShowCrateModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-medium rounded-lg shadow-sm text-sm cursor-pointer"
            >
              <Package className="w-4 h-4" /> {t('bahiKhata.recordCrateMovement')}
            </button>
          )}
          {activeTab === 'DRIVERS' && (
            <button
              onClick={() => {
                setSelectedDriver(driversData.drivers[0] || null);
                setShowDriverPaymentModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg shadow-sm text-sm cursor-pointer"
            >
              <Truck className="w-4 h-4" /> {t('bahiKhata.payDriverFreight')}
            </button>
          )}
          {activeTab === 'CASHBOOK' && (
            <button
              data-testid="record-cash-btn"
              onClick={() => setShowCashModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg shadow-sm text-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t('bahiKhata.recordCashOut')}
            </button>
          )}
          {activeTab === 'JOURNAL' && (
            <button
              onClick={() => setShowJournalModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg shadow-sm text-sm cursor-pointer"
            >
              <Receipt className="w-4 h-4" /> {t('bahiKhata.newJournalVoucherDrCr')}
            </button>
          )}
          {(activeTab === 'TRIAL_BALANCE' || activeTab === 'BALANCE_SHEET') && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-lg text-xs cursor-pointer border border-slate-300"
              >
                <Printer className="w-3.5 h-3.5" /> {t('bahiKhata.printStatement')}
              </button>
            </div>
          )}
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-lg flex items-center gap-3 text-sm font-medium ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-5 h-5 flex-shrink-0" /> : <AlertTriangle className="w-5 h-5 flex-shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Tabs (only those of this menu view; none when it has a single one) */}
      {(() => {
        const tabs = [
          { id: 'ACCOUNTS', label: t('bahiKhata.partyAccounts'), icon: BookOpen },
          ...(workspaceConfig?.showCrates !== false ? [{ id: 'CRATES', label: t('bahiKhata.cratesLedger'), icon: Package }] : []),
          ...(workspaceConfig?.showDriverFreight !== false ? [{ id: 'DRIVERS', label: t('bahiKhata.driverLedger'), icon: Truck }] : []),
          { id: 'CASHBOOK', label: t('bahiKhata.rokadCashbook'), icon: DollarSign },
          { id: 'JOURNAL', label: t('bahiKhata.doubleEntryJournal'), icon: ShieldCheck },
          { id: 'TRIAL_BALANCE', label: t('bahiKhata.trialBalance'), icon: Scale },
          { id: 'BALANCE_SHEET', label: t('bahiKhata.balanceSheet'), icon: FileText },
          { id: 'AGING', label: t('bahiKhata.n15DayAgingInterest'), icon: Clock }
        ].filter(tab => !VIEW_TABS[view] || VIEW_TABS[view].includes(tab.id))
          .sort((a, b) => (VIEW_TABS[view] ? VIEW_TABS[view].indexOf(a.id) - VIEW_TABS[view].indexOf(b.id) : 0));
        if (tabs.length < 2) return null;
        return (
      <div className="flex border-b border-gray-200 gap-2 sm:gap-4 overflow-x-auto pb-1 text-xs sm:text-sm font-bold select-none">
        {tabs.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              data-subtab={tab.id}
              onClick={() => { setActiveTab(tab.id); setSearchTerm(''); }}
              className={`pb-3 text-xs sm:text-sm font-bold flex items-center gap-1.5 border-b-2 transition-all shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>
        );
      })()}

      {/* TAB 1: ACCOUNTS */}
      {activeTab === 'ACCOUNTS' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
              {[
                { id: 'ALL', label: t('bahiKhata.allParties') },
                { id: 'Buyer', label: t('bahiKhata.buyers') },
                { id: 'Farmer', label: t('bahiKhata.farmers') },
                { id: 'Agent', label: t('bahiKhata.agents') }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAccountTypeFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    accountTypeFilter === f.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('bahiKhata.searchAccountNameTypePhone')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <button
                onClick={loadData}
                className="p-1.5 text-gray-500 hover:text-indigo-600 rounded-xl hover:bg-gray-100 border border-slate-200"
                title={t('common.refresh')}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
                <tr>
                  <th className="py-3.5 px-4">{t('bahiKhata.accountPartyName')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.accountType')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.contactInfo')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.financialBalance')}</th>
                  {workspaceConfig?.showCrates !== false && (
                    <th className="py-3.5 px-4 text-center">{t('bahiKhata.cratesBalance')}</th>
                  )}
                  <th className="py-3.5 px-4 text-center">{t('bahiKhata.status')}</th>
                  <th className="py-3.5 px-4 text-center">{t('bahiKhata.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan="7" className="text-center py-10 text-gray-400">{t('bahiKhata.loadingLedgerAccounts')}</td></tr>
                ) : accounts.length === 0 ? (
                  <tr><td colSpan="7" className="text-center py-10 text-gray-400">{t('bahiKhata.noAccountsRegisteredYet')}</td></tr>
                ) : (
                  accounts
                    .filter(a => {
                      if (accountTypeFilter !== 'ALL' && a.account_type?.toLowerCase() !== accountTypeFilter.toLowerCase()) {
                        return false;
                      }
                      if (!searchTerm) return true;
                      const s = searchTerm.toLowerCase();
                      return a.name?.toLowerCase().includes(s) || a.account_type?.toLowerCase().includes(s) || a.phone?.includes(s);
                    })
                    .map(acc => {
                      const isDr = (acc.balance || 0) >= 0;
                      const cBal = acc.crates_balance || 0;
                      return (
                        <tr key={acc.id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-3 px-4 font-bold text-gray-900">{acc.name}</td>
                          <td className="py-3 px-4">
                            <span className="capitalize px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">
                              {acc.account_type.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs text-gray-500">{acc.phone || acc.city || '—'}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold">
                            <span className={isDr ? 'text-emerald-600' : 'text-rose-600'}>
                              ₹{Math.abs(acc.balance || 0).toLocaleString()} {isDr ? t('bahiKhata.drLena') : t('bahiKhata.crDena')}
                            </span>
                          </td>
                          {workspaceConfig?.showCrates !== false && (
                            <td className="py-3 px-4 text-center font-mono font-bold">
                              <span className={`px-2 py-0.5 rounded text-xs ${
                                cBal > 0 ? 'bg-amber-100 text-amber-900' : cBal < 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-500'
                              }`}>
                                {cBal !== 0 ? `${Math.abs(cBal)} 📦 ${cBal > 0 ? (acc.account_type === 'Buyer' ? t('bahiKhata.due') : t('bahiKhata.held')) : ''}` : t('bahiKhata.n0Nil')}
                              </span>
                            </td>
                          )}
                          <td className="py-3 px-4 text-center">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                              {t('common.active')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            {acc.account_type === 'Buyer' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedBuyerForPayment(acc);
                                    setPaymentForm({
                                      amount: acc.balance > 0 ? String(acc.balance) : '',
                                      paymentMode: 'Cash',
                                      narration: `Payment received from ${acc.name}`,
                                      date: todayIST(),
                                      reference: ''
                                    });
                                    setShowPaymentModal(true);
                                  }}
                                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                  title={t('bahiKhata.receivePaymentBuyer')}
                                >
                                  + {t('bahiKhata.receivePay')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openReceipts(acc)}
                                  className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                >
                                  {t('bahiKhata.receipts')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStatementFor({ kind: 'buyer', accountId: acc.id })}
                                  className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                  title={t('statement.buyerHelp')}
                                >
                                  {t('bahiKhata.statement')}
                                </button>
                              </div>
                            ) : acc.account_type === 'Farmer' ? (
                              <button
                                type="button"
                                onClick={() => setStatementFor({ kind: 'farmer', farmerName: acc.name })}
                                className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                title={t('statement.farmerHelp')}
                              >
                                {t('bahiKhata.statement')}
                              </button>
                            ) : (
                              <span className="text-[10px] text-gray-400">—</span>
                            )}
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

      {/* TAB: CRATES (PARTY & DRIVER CRATE LEDGER) */}
      {activeTab === 'CRATES' && (
        <div className="space-y-4">
          {/* Crate Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.circulatingCrates')}</span>
                <span className="text-2xl font-black text-amber-700 font-mono mt-1 block">
                  {(cratesData.summary?.totalCirculatingCrates || 0).toLocaleString()} 📦
                </span>
                <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.marketStoreCrates')}</span>
              </div>
              <span className="text-3xl p-2 bg-amber-50 rounded-2xl border border-amber-100">📦</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.cratesBuyers')}</span>
                <span className="text-2xl font-black text-rose-600 font-mono mt-1 block">
                  {(cratesData.summary?.totalCratesWithBuyers || 0).toLocaleString()} 📦
                </span>
                <span className="text-[10px] text-rose-500 mt-1 block font-bold">{t('bahiKhata.recovered')}</span>
              </div>
              <span className="text-3xl p-2 bg-rose-50 rounded-2xl border border-rose-100">🛒</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.cratesFarmers')}</span>
                <span className="text-2xl font-black text-emerald-600 font-mono mt-1 block">
                  {(cratesData.summary?.totalCratesWithFarmers || 0).toLocaleString()} 📦
                </span>
                <span className="text-[10px] text-emerald-600 mt-1 block font-bold">{t('bahiKhata.growerCratesHeld')}</span>
              </div>
              <span className="text-3xl p-2 bg-emerald-50 rounded-2xl border border-emerald-100">🌾</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.cratesDrivers')}</span>
                <span className="text-2xl font-black text-indigo-700 font-mono mt-1 block">
                  {(cratesData.summary?.totalCratesWithDrivers || 0).toLocaleString()} 📦
                </span>
                <span className="text-[10px] text-indigo-500 mt-1 block font-bold">{t('bahiKhata.vehiclesTransit')}</span>
              </div>
              <span className="text-3xl p-2 bg-indigo-50 rounded-2xl border border-indigo-100">🚚</span>
            </div>
          </div>

          {/* Controls: Search, Filter & Quick Action */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">{t('bahiKhata.filter')}:</span>
              {[
                { id: 'ALL', label: t('bahiKhata.allPartiesDrivers') },
                { id: 'BUYER', label: t('bahiKhata.buyers2') },
                { id: 'FARMER', label: t('bahiKhata.farmers2') },
                { id: 'DRIVER', label: t('bahiKhata.drivers') }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCrateFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    crateFilter === f.id
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('bahiKhata.searchPartyDriver')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowCrateModal(true)}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('bahiKhata.recordCrateEntry')}</span>
              </button>
            </div>
          </div>

          {/* Party Crates Register Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <span>📦 {t('bahiKhata.mandiStorePartyCrateLedger')}</span>
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                {t('bahiKhata.bananaColdStorageCrateTracking')}
              </span>
            </div>

            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-100/70 text-slate-700 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                <tr>
                  <th className="py-3 px-4">{t('bahiKhata.partyDriverName')}</th>
                  <th className="py-3 px-4">{t('bahiKhata.type')}</th>
                  <th className="py-3 px-4">{t('bahiKhata.contactVehicle')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.crates')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.cratesOut')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.netCrateBalance')}</th>
                  <th className="py-3 px-4 text-center">{t('bahiKhata.status')}</th>
                  <th className="py-3 px-4 text-center">{t('bahiKhata.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="8" className="text-center py-10 text-slate-400">{t('bahiKhata.loadingCrateBalances')}</td></tr>
                ) : (
                  (() => {
                    const displayed = [];
                    (cratesData.partyCrates || []).forEach(p => {
                      if (crateFilter === 'DRIVER') return;
                      if (crateFilter === 'BUYER' && p.type !== 'Buyer') return;
                      if (crateFilter === 'FARMER' && p.type !== 'Farmer') return;
                      if (searchTerm) {
                        const s = searchTerm.toLowerCase();
                        if (!p.name?.toLowerCase().includes(s) && !p.mobile?.toLowerCase().includes(s)) return;
                      }
                      displayed.push({ ...p, isDriver: false });
                    });
                    if (crateFilter === 'ALL' || crateFilter === 'DRIVER') {
                      (cratesData.driverCrates || []).forEach(d => {
                        if (searchTerm) {
                          const s = searchTerm.toLowerCase();
                          if (!d.driverName?.toLowerCase().includes(s) && !d.vehicleNo?.toLowerCase().includes(s)) return;
                        }
                        displayed.push({
                          id: 'D-' + (d.vehicleNo || d.driverName),
                          name: `${d.driverName} (${d.vehicleNo})`,
                          type: 'Driver / Transporter',
                          mobile: d.phone || d.vehicleNo,
                          cratesReceived: d.cratesIn,
                          cratesGiven: d.cratesOut,
                          netBalance: d.netBalance,
                          isDriver: true,
                          rawDriver: d
                        });
                      });
                    }

                    if (displayed.length === 0) {
                      return <tr><td colSpan="8" className="text-center py-10 text-slate-400">{t('bahiKhata.noCrateRecordsFoundMatching')}</td></tr>;
                    }

                    return displayed.map((row, idx) => {
                      const net = row.netBalance || 0;
                      return (
                        <tr key={row.id || idx} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-bold text-slate-900">
                            {row.name}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              row.type === 'Farmer'
                                ? 'bg-emerald-100 text-emerald-800'
                                : row.type === 'Buyer'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}>
                              {row.type}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500">{row.mobile || '—'}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">{row.cratesReceived || 0}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">{row.cratesGiven || 0}</td>
                          <td className="py-3 px-4 text-right font-mono font-black text-sm">
                            <span className={net > 0 ? 'text-amber-800' : net < 0 ? 'text-rose-600' : 'text-slate-400'}>
                              {Math.abs(net)} {t('bahiKhata.crates2')} {net > 0 ? (row.type === 'Buyer' ? t('bahiKhata.dueReceivable') : t('bahiKhata.heldPayable')) : ''}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            {net !== 0 ? (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                row.type === 'Buyer' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}>
                                {row.type === 'Buyer' ? t('bahiKhata.receivableDue') : t('bahiKhata.depositHeld')}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {t('bahiKhata.settledNil')}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setCrateForm({
                                  entityType: row.isDriver ? 'driver' : 'party',
                                  entityName: row.isDriver ? (row.rawDriver?.driverName || row.name) : row.name,
                                  entityPhone: row.mobile || '',
                                  partyType: row.type === 'Farmer' ? 'Farmer' : row.type === 'Buyer' ? 'Buyer' : 'Driver',
                                  vehicleNo: row.isDriver ? (row.rawDriver?.vehicleNo || '') : '',
                                  movementType: row.type === 'Buyer' ? 'RECEIVED' : 'GIVEN',
                                  cratesCount: Math.abs(net) || '',
                                  referenceType: 'empty_return',
                                  notes: `Crate return / settlement with ${row.name}`
                                });
                                setShowCrateModal(true);
                              }}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold cursor-pointer"
                            >
                              {row.type === 'Buyer' ? t('bahiKhata.takeReturn') : t('bahiKhata.returnBack')}
                            </button>
                          </td>
                        </tr>
                      );
                    });
                  })()
                )}
              </tbody>
            </table>
          </div>

          {/* Recent Crate Transactions Log */}
          {(cratesData.recentTransactions || []).length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  📋 {t('bahiKhata.recentCrateMovementAudit')}
                </span>
                <span className="text-[11px] text-slate-400">{t('bahiKhata.latest50Movements')}</span>
              </div>
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {cratesData.recentTransactions.map(tx => (
                  <div key={tx.id} className="p-3 flex items-center justify-between text-xs hover:bg-slate-50">
                    <div className="flex items-center gap-3">
                      <span className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs ${
                        tx.movement_type === 'RECEIVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                      }`}>
                        {tx.movement_type === 'RECEIVED' ? '📥' : '📤'}
                      </span>
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>{tx.entity_name}</span>
                          {tx.vehicle_no && (
                            <span className="px-1.5 py-0.2 bg-slate-100 text-slate-700 rounded text-[10px] font-mono">
                              {tx.vehicle_no}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400 font-mono">({tx.party_type || tx.entity_type})</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">{tx.notes || tx.reference_type}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`font-mono font-black text-sm block ${
                        tx.movement_type === 'RECEIVED' ? 'text-emerald-700' : 'text-amber-800'
                      }`}>
                        {tx.movement_type === 'RECEIVED' ? '+' : '-'}{tx.crates_count} {t('bahiKhata.crates2')}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">{tx.date}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: DRIVERS (DRIVER FREIGHT & LOGISTICS LEDGER) */}
      {activeTab === 'DRIVERS' && (
        <div className="space-y-4">
          {/* Driver Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalTransportersTrucks')}</span>
                <span className="text-2xl font-black text-slate-900 font-mono mt-1 block">
                  {driversData.summary?.totalDrivers || (driversData.drivers || []).length}
                </span>
                <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.activeVehicles')}</span>
              </div>
              <span className="text-3xl p-2 bg-slate-50 rounded-2xl border border-slate-100">🚚</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalFreightEarned')}</span>
                <span className="text-2xl font-black text-slate-900 font-mono mt-1 block">
                  ₹{(driversData.summary?.totalFreight || 0).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.grossFreightAmount')}</span>
              </div>
              <span className="text-3xl p-2 bg-slate-50 rounded-2xl border border-slate-100">📋</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalFreightPaid')}</span>
                <span className="text-2xl font-black text-emerald-600 font-mono mt-1 block">
                  ₹{(driversData.summary?.totalPaid || 0).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.advanceSettlements')}</span>
              </div>
              <span className="text-3xl p-2 bg-emerald-50 rounded-2xl border border-emerald-100">✅</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.balanceFreightDue')}</span>
                <span className="text-2xl font-black text-rose-600 font-mono mt-1 block">
                  ₹{(driversData.summary?.totalBalanceDue || 0).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-rose-600 mt-1 block font-bold">{t('bahiKhata.outstandingPayable')}</span>
              </div>
              <span className="text-3xl p-2 bg-rose-50 rounded-2xl border border-rose-100">⏳</span>
            </div>
          </div>

          {/* Controls: Search & Pay Freight */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={t('bahiKhata.searchDriverNameTruckNumber')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedDriver(driversData.drivers[0] || null);
                setShowDriverPaymentModal(true);
              }}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('bahiKhata.payFreightDriver')}</span>
            </button>
          </div>

          {/* Driver Ledger Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-100/70 text-slate-700 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                <tr>
                  <th className="py-3 px-4">{t('bahiKhata.vehicleDriver')}</th>
                  <th className="py-3 px-4">{t('bahiKhata.contactPhone')}</th>
                  <th className="py-3 px-4 text-center">{t('bahiKhata.trips')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.totalFreight')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.paidFreight')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.balanceDue')}</th>
                  <th className="py-3 px-4 text-center">{t('bahiKhata.driverCrates')}</th>
                  <th className="py-3 px-4 text-center">{t('bahiKhata.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="8" className="text-center py-10 text-slate-400">{t('bahiKhata.loadingDriverAccounts')}</td></tr>
                ) : (driversData.drivers || []).length === 0 ? (
                  <tr><td colSpan="8" className="text-center py-10 text-slate-400">{t('bahiKhata.noDriverTripRecordsFound')}</td></tr>
                ) : (
                  (driversData.drivers || [])
                    .filter(d => {
                      if (!searchTerm) return true;
                      const s = searchTerm.toLowerCase();
                      return (
                        d.driverName?.toLowerCase().includes(s) ||
                        d.truckNo?.toLowerCase().includes(s) ||
                        d.driverPhone?.toLowerCase().includes(s)
                      );
                    })
                    .map(driver => {
                      const isExpanded = expandedDriverTrips[driver.key];
                      const isDue = driver.freightBalance > 0;
                      return (
                        <React.Fragment key={driver.key}>
                          <tr className="hover:bg-slate-50 transition-colors">
                            <td className="py-3 px-4">
                              <span className="font-mono font-black text-slate-900 block text-xs">{driver.truckNo}</span>
                              <span className="text-[11px] text-slate-500">{driver.driverName}</span>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-500">{driver.driverPhone || '—'}</td>
                            <td className="py-3 px-4 text-center">
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[10px]">
                                {driver.tripsCount} {t('bahiKhata.trips')}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">
                              ₹{(driver.totalFreight || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                              ₹{(driver.freightPaid || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-black text-sm">
                              <span className={isDue ? 'text-rose-600' : 'text-slate-400'}>
                                ₹{(driver.freightBalance || 0).toLocaleString('en-IN')} {isDue ? t('bahiKhata.due2') : t('bahiKhata.nil')}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center font-mono font-bold">
                              <span className={`px-2 py-0.5 rounded text-[11px] ${
                                driver.cratesBalance !== 0 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-500'
                              }`}>
                                {driver.cratesBalance} {t('bahiKhata.crates2')}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedDriver(driver);
                                    setDriverPaymentForm({ amount: driver.freightBalance || '', paymentMode: 'Cash', narration: '' });
                                    setShowDriverPaymentModal(true);
                                  }}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer shadow-xs"
                                >
                                  {t('bahiKhata.pay')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedDriverTrips(prev => ({ ...prev, [driver.key]: !prev[driver.key] }))}
                                  className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold cursor-pointer"
                                  title={t('bahiKhata.viewDeliveryTrips')}
                                >
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Expanded Trip Rows */}
                          {isExpanded && (
                            <tr>
                              <td colSpan="8" className="p-3 bg-slate-50 border-y border-slate-200">
                                <div className="space-y-1.5">
                                  <span className="font-bold text-[11px] text-slate-600 block uppercase tracking-wide">
                                    {t('bahiKhata.tripHistory')} {driver.truckNo} ({driver.driverName})
                                  </span>
                                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                    <table className="w-full text-left text-[11px] text-slate-600">
                                      <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                                        <tr>
                                          <th className="py-2 px-3">{t('common.date')}</th>
                                          <th className="py-2 px-3">{t('bahiKhata.consignment')}</th>
                                          <th className="py-2 px-3">{t('bahiKhata.farmerMal')}</th>
                                          <th className="py-2 px-3 text-right">{t('bahiKhata.freight')}</th>
                                          <th className="py-2 px-3 text-right">{t('bahiKhata.paid')}</th>
                                          <th className="py-2 px-3 text-right">{t('bahiKhata.balance')}</th>
                                          <th className="py-2 px-3 text-center">{t('bahiKhata.driverCrates')}</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 font-mono">
                                        {(driver.trips || []).map((trip, idx) => (
                                          <tr key={idx} className="hover:bg-slate-50">
                                            <td className="py-1.5 px-3">{trip.date}</td>
                                            <td className="py-1.5 px-3 font-bold text-slate-800">{trip.arrivalId}</td>
                                            <td className="py-1.5 px-3 font-sans font-medium">{trip.farmerName} - {trip.quantity} {trip.unit} {t('bahiKhata.text')} {trip.commodity}</td>
                                            <td className="py-1.5 px-3 text-right font-bold">₹{trip.totalFreight}</td>
                                            <td className="py-1.5 px-3 text-right text-emerald-700">₹{trip.advancePaid}</td>
                                            <td className="py-1.5 px-3 text-right text-rose-600 font-bold">₹{trip.balance}</td>
                                            <td className="py-1.5 px-3 text-center font-bold text-amber-800">
                                              +{trip.cratesIn} / -{trip.cratesOut} ({trip.cratesBal})
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>

                                  {/* Freight payments made here; the owner can cancel one (with a reason) */}
                                  {(driver.payments || []).length > 0 && (
                                    <div data-driver-payments className="pt-2 space-y-1.5">
                                      <span className="font-bold text-[11px] text-slate-600 block uppercase tracking-wide">
                                        {t('drivers.paymentsTitle')}
                                      </span>
                                      <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                                        {driver.payments.map(p => {
                                          const cancelled = p.status === 'Cancelled';
                                          return (
                                            <div key={p.id} data-driver-payment={p.voucher_no} className={`px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${cancelled ? 'text-slate-400' : 'text-slate-600'}`}>
                                              <span className="font-mono">{p.date}</span>
                                              <span className="font-mono text-slate-400">{p.voucher_no}</span>
                                              <span>{p.mode}</span>
                                              <span className={`font-mono font-bold ${cancelled ? 'line-through' : 'text-emerald-700'}`}>{formatRupees(p.amount)}</span>
                                              {cancelled && (
                                                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 font-bold" title={p.cancel_reason || ''}>
                                                  {t('drivers.cancelled')}
                                                </span>
                                              )}
                                              {!cancelled && isAdmin && (
                                                <button
                                                  type="button"
                                                  data-cancel-driver-payment
                                                  onClick={() => askCancel(
                                                    t('drivers.cancelTitle'),
                                                    `${p.date} · ${driver.truckNo} (${driver.driverName}) · ${formatRupees(p.amount)}`,
                                                    (reason) => api.cancelDriverPayment(p.id, reason)
                                                  )}
                                                  className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg text-rose-600 hover:bg-rose-50 font-bold cursor-pointer"
                                                >
                                                  <Ban className="w-3.5 h-3.5" /> {t('drivers.cancel')}
                                                </button>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CASHBOOK / ROKAD */}
      {activeTab === 'CASHBOOK' && (
        <div className="space-y-4">
          {/* Book switcher (Cash / Bank), business date and actions */}
          <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
                {[
                  { id: 'cash', label: t('bahiKhata.cashBookTab'), icon: Wallet },
                  { id: 'bank', label: t('bahiKhata.bankBookTab'), icon: Landmark }
                ].map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBookMode(b.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      bookMode === b.id ? 'bg-emerald-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <b.icon className="w-3.5 h-3.5" /> {b.label}
                  </button>
                ))}
              </div>
              <div className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-gray-400" />
                <input
                  type="date"
                  value={bookDate}
                  max={todayIST()}
                  onChange={(e) => setBookDate(e.target.value)}
                  className="px-2 py-1.5 border border-gray-300 rounded-lg text-xs font-mono"
                  aria-label={t('bahiKhata.bookDate')}
                />
                <button
                  type="button"
                  onClick={() => setBookDate(todayIST())}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${bookDate === todayIST() ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
                >
                  {t('common.today')}
                </button>
                <button
                  type="button"
                  onClick={() => setBookDate('')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${!bookDate ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
                >
                  {t('common.all_dates')}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => { setContraForm({ direction: bookMode === 'bank' ? 'withdraw' : 'deposit', amount: '', date: bookDate || todayIST(), narration: '' }); setShowContraModal(true); }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" /> {t('bahiKhata.contraEntry')}
              </button>
              <button
                type="button"
                onClick={() => { setCashForm(emptyCashForm()); setShowCashModal(true); }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {t('bahiKhata.addCashEntry')}
              </button>
            </div>
          </div>

          {/* Metrics for the day picked (or for all days) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium block">
                  {bookDate ? t('bahiKhata.dayOpeningBalance') : (bookMode === 'bank' ? t('bahiKhata.openingBankBalance') : t('bahiKhata.openingCashHand'))}
                </span>
                <span className="text-2xl font-black text-slate-900 font-mono mt-1 block">
                  ₹{cashSummary.openingCash.toLocaleString()}
                </span>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400">
                  {t('bahiKhata.bookOpeningIs', { amt: cashSummary.bookOpening.toLocaleString() })}
                </span>
                <button
                  type="button"
                  onClick={() => { setOpeningMode(bookMode); setOpeningCashInput(String(cashSummary.bookOpening)); setShowOpeningCashModal(true); }}
                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  {bookMode === 'bank' ? t('bahiKhata.editOpeningBank') : t('bahiKhata.editOpeningCash')}
                </button>
              </div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalCashJama')}</span>
              <span className="text-2xl font-black text-emerald-600 font-mono mt-1 block">
                ₹{cashSummary.totalJama.toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-400 mt-2 block">{t('bahiKhata.buyerCollectionsReceipts')}</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalCashOutKharch')}</span>
              <span className="text-2xl font-black text-rose-600 font-mono mt-1 block">
                ₹{cashSummary.totalKharch.toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-400 mt-2 block">{t('bahiKhata.farmerTeepPayoutsLabor')}</span>
            </div>

            <div className="bg-gradient-to-br from-emerald-800 to-teal-900 text-white p-4 rounded-2xl shadow-sm">
              <span className="text-xs text-emerald-200 font-medium block">
                {bookDate ? t('bahiKhata.dayClosingBalance') : (bookMode === 'bank' ? t('ledger.bank') : t('bahiKhata.netCashHandRokad'))}
              </span>
              <span className="text-2xl font-black font-mono mt-1 block">
                ₹{cashSummary.closingBalance.toLocaleString()}
              </span>
              <span className="text-[10px] text-emerald-200 mt-2 block">{bookDate || t('bahiKhata.currentLiveTillBalance')}</span>
            </div>
          </div>

          {/* Day-wise summary: click a day to open it */}
          {cashDays.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="p-3 bg-gray-50 border-b border-gray-200">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-600">{t('bahiKhata.dayWiseSummary')}</span>
              </div>
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs text-gray-600">
                  <thead className="bg-gray-50 font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-4">{t('common.date')}</th>
                      <th className="py-2 px-4 text-right">{t('bahiKhata.opening')}</th>
                      <th className="py-2 px-4 text-right">{t('bahiKhata.cash')}</th>
                      <th className="py-2 px-4 text-right">{t('bahiKhata.cashOut')}</th>
                      <th className="py-2 px-4 text-right">{t('bahiKhata.closing')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {cashDays.map(d => (
                      <tr
                        key={d.date}
                        onClick={() => setBookDate(d.date)}
                        className={`cursor-pointer hover:bg-emerald-50 ${d.date === bookDate ? 'bg-emerald-50 font-bold' : ''}`}
                      >
                        <td className="py-2 px-4 font-mono">{d.date}</td>
                        <td className="py-2 px-4 text-right font-mono">₹{(d.opening || 0).toLocaleString()}</td>
                        <td className="py-2 px-4 text-right font-mono text-emerald-600">₹{(d.jama || 0).toLocaleString()}</td>
                        <td className="py-2 px-4 text-right font-mono text-rose-600">₹{(d.kharch || 0).toLocaleString()}</td>
                        <td className="py-2 px-4 text-right font-mono font-bold text-slate-900">₹{(d.closing || 0).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-x-auto">
            <div className="p-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-600">
                {bookMode === 'bank' ? t('bahiKhata.bankTransactions') : t('bahiKhata.dailyRokadTransactions')}
              </span>
              <button onClick={loadData} className="p-1.5 text-gray-500 hover:text-emerald-600 rounded-lg hover:bg-gray-100 cursor-pointer" aria-label={t('common.refresh')}>
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
                <tr>
                  <th className="py-3.5 px-4">{t('bahiKhata.dateTime')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.entryType')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.accountHead')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.descriptionNarration')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.cash')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.cashOut')}</th>
                  {isAdmin && <th className="py-3.5 px-4 text-center">{t('common.actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan={isAdmin ? 7 : 6} className="text-center py-10 text-gray-400">{t('bahiKhata.loadingRokadCashbook')}</td></tr>
                ) : cashEntries.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 7 : 6} className="text-center py-10 text-gray-400">{t('bahiKhata.noCashTransactionsRecordedYet')}</td></tr>
                ) : (
                  cashEntries.map(entry => {
                    const isCashIn = entry.entry_type === 'cash_in' || entry.type === 'JAMA';
                    const amt = parseFloat(entry.amount) || 0;
                    const isReversed = !!entry.reversed_by;
                    const isReversal = !!entry.reversal_of;
                    return (
                      <tr key={entry.id} className={`hover:bg-gray-50 ${isReversed ? 'opacity-60' : ''}`}>
                        <td className="py-3 px-4 text-xs font-mono text-gray-500 whitespace-nowrap">
                          {entry.date || '—'}
                          {entry.time && <span className="block text-[10px] text-gray-400">{entry.time}</span>}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            isCashIn ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {isCashIn ? <ArrowDownLeft className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                            {isCashIn ? t('bahiKhata.cash') : t('bahiKhata.cashOut2')}
                          </span>
                          {isReversed && (
                            <span className="ml-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-200 text-gray-700">{t('bahiKhata.cancelledBadge')}</span>
                          )}
                          {isReversal && (
                            <span className="ml-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">{t('bahiKhata.reversalBadge')}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-semibold text-gray-900">{entry.account_head || t('bahiKhata.counterCash')}</td>
                        <td className={`py-3 px-4 text-xs text-gray-500 ${isReversed ? 'line-through' : ''}`}>
                          {entry.title || '—'}
                          {entry.voucher_no && <span className="block text-[10px] font-mono text-gray-400">{entry.voucher_no}</span>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-600">
                          {isCashIn ? `₹${amt.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-rose-600">
                          {!isCashIn ? `₹${amt.toLocaleString()}` : '—'}
                        </td>
                        {isAdmin && (
                          <td className="py-3 px-4 text-center">
                            {entry.cancelKind ? (
                              <button
                                type="button"
                                onClick={() => cancelMoneyRow(entry)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer"
                              >
                                <Ban className="w-3 h-3" /> {t('common.cancel')}
                              </button>
                            ) : '—'}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: JOURNAL REGISTER (DR = CR AUTO & MANUAL VOUCHERS) */}
      {activeTab === 'JOURNAL' && (
        <div className="space-y-6">
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-indigo-950 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-indigo-600" /> {t('bahiKhata.doubleEntryGeneralJournal')}
              </h3>
              <p className="text-xs text-indigo-800 mt-1 max-w-2xl leading-relaxed">
                {t('bahiKhata.everyTradeConsignmentQuickTrade')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowJournalModal(true)}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {t('bahiKhata.newManualJv')}
              </button>
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalVouchersLogged')}</span>
              <span className="text-xl font-black text-slate-900 font-mono mt-1 block">{journalTotal}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalJournalDebitDr')}</span>
              <span className="text-xl font-black text-emerald-700 font-mono mt-1 block">
                ₹{journalTotalAmount.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs text-slate-500 font-medium block">{t('bahiKhata.totalJournalCreditCr')}</span>
              <span className="text-xl font-black text-blue-700 font-mono mt-1 block">
                ₹{journalTotalAmount.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* Search bar */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <DateRangeFilter fromDate={journalFrom} toDate={journalTo} onChange={(f, to) => { setJournalFrom(f); setJournalTo(to); }} />
            <div className="relative flex-1 max-w-md">
              <Search className="w-5 h-5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={t('bahiKhata.searchVoucherNoAccountName')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button onClick={loadData} className="p-2 text-gray-500 hover:text-indigo-600 rounded-lg hover:bg-gray-100 cursor-pointer">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {/* Journal Entries Table */}
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
                <tr>
                  <th className="py-3.5 px-4">{t('bahiKhata.voucherNo')}</th>
                  <th className="py-3.5 px-4">{t('common.date')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.debitAccountDr')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.creditAccountCr')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.narrationTradeRef')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.amount')}</th>
                  <th className="py-3.5 px-4 text-center">{t('bahiKhata.type')}</th>
                  {isAdmin && <th className="py-3.5 px-4 text-center">{t('common.actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 font-sans">
                {loading ? (
                  <tr><td colSpan={isAdmin ? 8 : 7} className="text-center py-10 text-gray-400">{t('bahiKhata.loadingJournalVouchers')}</td></tr>
                ) : journalEntries.length === 0 ? (
                  <tr><td colSpan={isAdmin ? 8 : 7} className="text-center py-10 text-gray-400">{t('bahiKhata.noJournalVouchersFoundMake')}</td></tr>
                ) : (
                  journalEntries
                    .filter(j => {
                      const q = searchTerm.toLowerCase();
                      return (
                        j.voucher_no?.toLowerCase().includes(q) ||
                        j.debit_account?.toLowerCase().includes(q) ||
                        j.credit_account?.toLowerCase().includes(q) ||
                        j.narration?.toLowerCase().includes(q)
                      );
                    })
                    .map((j, i) => {
                      const isAuto = j.voucher_no?.includes('-SL-') || j.voucher_no?.includes('-QT-') || j.created_by?.includes('Auto');
                      const isReversedJv = j.status === 'Reversed';
                      const isReversalJv = !!j.reversal_of || j.voucher_no?.startsWith('REV-');
                      // One voucher can have several lines: offer Cancel on its first line only
                      const firstLineOfVoucher = journalEntries.findIndex(x => x.voucher_no === j.voucher_no) === journalEntries.indexOf(j);
                      return (
                        <tr key={j.id || i} className={`hover:bg-slate-50 transition-colors ${isReversedJv ? 'opacity-60' : ''}`}>
                          <td className="py-3 px-4 font-mono font-bold text-slate-900 text-xs">{j.voucher_no}</td>
                          <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{j.date}</td>
                          <td className="py-3 px-4 font-bold text-emerald-800 text-xs">{j.debit_account}</td>
                          <td className="py-3 px-4 font-bold text-blue-800 text-xs">{j.credit_account}</td>
                          <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate" title={j.narration}>{j.narration || '—'}</td>
                          <td className="py-3 px-4 text-right font-mono font-black text-slate-900 text-sm">₹{parseFloat(j.amount).toLocaleString()}</td>
                          <td className="py-3 px-4 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              isAuto ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-purple-100 text-purple-800 border border-purple-300'
                            }`}>
                              {isAuto ? t('bahiKhata.autoTrade') : t('bahiKhata.manualJv')}
                            </span>
                            {isReversedJv && (
                              <span className="block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-200 text-gray-700">{t('bahiKhata.cancelledBadge')}</span>
                            )}
                            {isReversalJv && (
                              <span className="block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">{t('bahiKhata.reversalBadge')}</span>
                            )}
                          </td>
                          {isAdmin && (
                            <td className="py-3 px-4 text-center">
                              {j.cancellable && firstLineOfVoucher ? (
                                <button
                                  type="button"
                                  onClick={() => askCancel(
                                    t('cancelEntry.cancelVoucherTitle', { value: j.voucher_no }),
                                    `${j.date || ''} · ${j.debit_account} / ${j.credit_account} · ₹${(parseFloat(j.amount) || 0).toLocaleString('en-IN')}`,
                                    (reason) => api.cancelJournalVoucher(j.voucher_no, reason)
                                  )}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer"
                                >
                                  <Ban className="w-3 h-3" /> {t('common.cancel')}
                                </button>
                              ) : '—'}
                            </td>
                          )}
                        </tr>
                      );
                    })
                )}
              </tbody>
            </table>
            {!loading && (
              <ListFooter shown={journalEntries.length} total={journalTotal} hasMore={journalHasMore} loading={journalLoadingMore} onLoadMore={loadMoreJournal} />
            )}
          </div>
        </div>
      )}

      {/* TAB 4: TRIAL BALANCE (तलपट - Dr = Cr Equilibrium) */}
      {activeTab === 'TRIAL_BALANCE' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="bg-emerald-900 text-white rounded-2xl p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Scale className="w-6 h-6 text-emerald-300" />
                <h3 className="text-xl font-bold tracking-tight">
                  {t('bahiKhata.mandiTrialBalance')}
                </h3>
              </div>
              <p className="text-emerald-200 text-xs mt-1">
                {t('bahiKhata.summarizedLedgerBalancesCashHand')}
              </p>
              <div className="text-[11px] text-emerald-300 font-mono mt-2">
                {t('bahiKhata.date2')} {trialBalance?.asOnDate || todayIST()} {t('bahiKhata.agencyBooks')}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 ${
                trialBalance?.isBalanced ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-400' : 'bg-rose-500/40 text-rose-100 border border-rose-400'
              }`}>
                <CheckCircle className="w-4 h-4" />
                {trialBalance?.isBalanced ? t('bahiKhata.drCrEquilibriumBalanced') : t('bahiKhata.unbalancedDifference')}
              </div>
              <button
                onClick={() => {
                  if (!trialBalance?.rows) return;
                  const headers = ['Code', 'Account Particulars', 'Group', 'Debit (INR)', 'Credit (INR)'];
                  const rows = trialBalance.rows.map(r => [
                    r.code,
                    `"${ledgerLabel(r).replace(/"/g, '""')}"`,
                    t(`ledger.group_${r.group}`),
                    r.debit || 0,
                    r.credit || 0
                  ]);
                  rows.push(['TOTAL', 'Grand Total', '', trialBalance.totalDebit, trialBalance.totalCredit]);
                  const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
                  const encodedUri = encodeURI(csvContent);
                  const link = document.createElement('a');
                  link.setAttribute('href', encodedUri);
                  link.setAttribute('download', `Trial_Balance_${trialBalance.asOnDate || 'report'}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                }}
                className="px-3 py-2 bg-emerald-800 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 border border-emerald-600 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t('bahiKhata.csvExport')}
              </button>
            </div>
          </div>

          {/* Trial Balance Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden" id="trial-balance-sheet">
            <table className="w-full text-left text-xs sm:text-sm text-slate-700">
              <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 w-20">{t('bahiKhata.code')}</th>
                  <th className="py-3 px-4">{t('bahiKhata.accountParticulars')}</th>
                  <th className="py-3 px-4">{t('bahiKhata.accountGroup')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.debitDr')}</th>
                  <th className="py-3 px-4 text-right">{t('bahiKhata.creditCr')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                {loading ? (
                  <tr><td colSpan="5" className="text-center py-12 text-slate-400 font-medium">{t('bahiKhata.generatingTrialBalanceLiveLedgers')}</td></tr>
                ) : !trialBalance?.rows || trialBalance.rows.length === 0 ? (
                  <tr><td colSpan="5" className="text-center py-12 text-slate-400 font-medium">{t('bahiKhata.noLedgerDataAvailableCompute')}</td></tr>
                ) : (
                  trialBalance.rows.map((row) => {
                    const hasSub = row.subItems && row.subItems.length > 0;
                    const isExpanded = expandedRows[row.code];
                    return (
                      <React.Fragment key={row.code}>
                        <tr className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-slate-400 text-xs">{row.code}</td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">{ledgerLabel(row)}</span>
                              {hasSub && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedRows(prev => ({ ...prev, [row.code]: !prev[row.code] }))}
                                  className="text-[10px] text-blue-600 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded-md font-bold flex items-center gap-0.5 cursor-pointer"
                                >
                                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  {row.subItems.length} {t('bahiKhata.parties')}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {t(`ledger.group_${row.group}`)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 text-sm">
                            {row.debit > 0 ? `₹${row.debit.toLocaleString()}` : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 text-sm">
                            {row.credit > 0 ? `₹${row.credit.toLocaleString()}` : '—'}
                          </td>
                        </tr>

                        {/* Expandable Sub-items (Individual Buyers Breakdown) */}
                        {hasSub && isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan="5" className="p-3 pl-12">
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                                {row.subItems.map((sub, sIdx) => (
                                  <div key={sIdx} className="bg-white p-2.5 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
                                    <div>
                                      <span className="font-bold text-slate-800 block truncate max-w-[150px]">{sub.name}</span>
                                      <span className="text-[10px] font-mono text-slate-400">[{sub.code}]</span>
                                    </div>
                                    <span className="font-mono font-bold text-emerald-800">₹{sub.amount.toLocaleString()}</span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
              {trialBalance?.rows && (
                <tfoot className="bg-slate-900 text-white font-black text-sm">
                  <tr>
                    <td className="py-4 px-4 font-mono text-slate-400">{t('bahiKhata.total')}</td>
                    <td colSpan="2" className="py-4 px-4 uppercase tracking-wider">
                      {t('bahiKhata.grandTotalDrCrEquilibrium')}
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-emerald-400 text-base">
                      ₹{trialBalance.totalDebit?.toLocaleString()}
                    </td>
                    <td className="py-4 px-4 text-right font-mono text-emerald-400 text-base">
                      ₹{trialBalance.totalCredit?.toLocaleString()}
                    </td>
                  </tr>
                  {!trialBalance.isBalanced && (
                    <tr className="bg-rose-900 text-rose-100 text-xs font-bold">
                      <td className="py-3 px-4 font-mono">!</td>
                      <td colSpan="2" className="py-3 px-4">
                        {t('ledger.difference')}
                        <span className="block font-normal text-rose-200 text-[11px]">{t('ledger.differenceHint')}</span>
                      </td>
                      <td colSpan="2" className="py-3 px-4 text-right font-mono text-base">
                        ₹{Math.abs(trialBalance.difference || 0).toLocaleString()}
                      </td>
                    </tr>
                  )}
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: BALANCE SHEET (आर्थिक चिट्ठा / तुलन पत्र) */}
      {activeTab === 'BALANCE_SHEET' && (
        <div className="space-y-6">
          {/* Header Card */}
          <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="w-6 h-6 text-blue-400" />
                <h3 className="text-xl font-bold tracking-tight">
                  {t('bahiKhata.balanceSheetFinancialStatement')}
                </h3>
              </div>
              <p className="text-slate-300 text-xs mt-1">
                {t('bahiKhata.statementFinancialPositionAssetsCurrent')}
              </p>
              <div className="text-[11px] text-slate-400 font-mono mt-2">
                {t('bahiKhata.date2')} {balanceSheet?.asOnDate || todayIST()}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 ${
                balanceSheet?.isBalanced ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
              }`}>
                <CheckCircle className="w-4 h-4" />
                {balanceSheet?.isBalanced ? t('bahiKhata.tallyBalanced') : t('bahiKhata.reviewRequired')}
              </div>
              <button
                onClick={() => {
                  if (!balanceSheet) return;
                  const rows = [
                    ['CATEGORY', 'ITEM', 'AMOUNT (INR)'],
                    ...(balanceSheet.assets?.currentAssets || []).map(i => [t('bahiKhata.currentAssets'), `"${ledgerLabel(i).replace(/"/g, '""')}"`, i.amount]),
                    ...(balanceSheet.assets?.fixedAssets || []).map(i => [t('bahiKhata.fixedMandiAssets'), `"${ledgerLabel(i).replace(/"/g, '""')}"`, i.amount]),
                    [t('bahiKhata.totalAssets'), '', balanceSheet.totalAssets || 0],
                    ...(balanceSheet.liabilities?.currentLiabilities || []).map(i => [t('bahiKhata.currentLiabilities'), `"${ledgerLabel(i).replace(/"/g, '""')}"`, i.amount]),
                    ...(balanceSheet.equity?.capital || []).map(i => [t('bahiKhata.capitalRetainedEarnings'), `"${ledgerLabel(i).replace(/"/g, '""')}"`, i.amount]),
                    [t('bahiKhata.totalLiabilitiesEquity'), '', balanceSheet.totalLiabilitiesAndEquity || 0],
                    ...(balanceSheet.isBalanced ? [] : [[t('ledger.difference'), '', balanceSheet.difference || 0]])
                  ];
                  const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
                  const encodedUri = encodeURI(csvContent);
                  const link = document.createElement('a');
                  link.setAttribute('href', encodedUri);
                  link.setAttribute('download', `Balance_Sheet_${balanceSheet.asOnDate || 'report'}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                }}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 border border-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t('bahiKhata.csvExport')}
              </button>
            </div>
          </div>

          {/* 2-Column Balance Sheet Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="balance-sheet-print">
            {/* COLUMN 1: LIABILITIES & EQUITY */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between overflow-hidden">
              <div>
                <div className="bg-rose-50/80 px-5 py-3.5 border-b border-rose-100 flex items-center justify-between">
                  <span className="font-black text-rose-950 text-sm uppercase tracking-wider">
                    {t('bahiKhata.liabilitiesCapital')}
                  </span>
                  <span className="text-xs text-rose-800 font-bold">{t('bahiKhata.liabilitiesSide')}</span>
                </div>

                <div className="p-5 space-y-5">
                  {/* Current Liabilities */}
                  <div>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">
                      1. {t('bahiKhata.currentLiabilities')}
                    </h4>
                    <div className="divide-y divide-slate-100">
                      {(balanceSheet?.liabilities?.currentLiabilities || []).map((item, idx) => (
                        <div key={idx} className="py-2.5 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{ledgerLabel(item)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900">₹{item.amount.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 flex justify-between text-xs font-bold text-slate-600 border-t border-slate-200">
                      <span>{t('bahiKhata.subtotalCurrentLiabilities')}</span>
                      <span className="font-mono">₹{(balanceSheet?.totalCurrentLiabilities || 0).toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Owner's Capital & Equity */}
                  <div>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">
                      2. {t('bahiKhata.capitalRetainedEarnings')}
                    </h4>
                    <div className="divide-y divide-slate-100">
                      {(balanceSheet?.equity?.capital || []).map((item, idx) => (
                        <div key={idx} className="py-2.5 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{ledgerLabel(item)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900">₹{item.amount.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 flex justify-between text-xs font-bold text-slate-600 border-t border-slate-200">
                      <span>{t('bahiKhata.subtotalCapitalEquity')}</span>
                      <span className="font-mono">₹{(balanceSheet?.totalEquity || 0).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Liabilities Total Footer */}
              <div className="bg-slate-900 text-white p-4 flex justify-between items-center border-t border-slate-900">
                <span className="font-black text-xs uppercase tracking-wider">{t('bahiKhata.totalLiabilitiesEquity')}</span>
                <span className="font-mono font-black text-base text-rose-300">
                  ₹{(balanceSheet?.totalLiabilitiesAndEquity || 0).toLocaleString()}
                </span>
              </div>
              {balanceSheet && !balanceSheet.isBalanced && (
                <div className="bg-rose-50 border-t border-rose-200 p-4 text-xs text-rose-900">
                  <div className="flex justify-between font-bold">
                    <span>{t('ledger.difference')}</span>
                    <span className="font-mono">₹{(balanceSheet.difference || 0).toLocaleString()}</span>
                  </div>
                  <p className="text-[11px] text-rose-700 mt-1">{t('ledger.differenceHint')}</p>
                </div>
              )}
            </div>

            {/* COLUMN 2: ASSETS */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between overflow-hidden">
              <div>
                <div className="bg-emerald-50/80 px-5 py-3.5 border-b border-emerald-100 flex items-center justify-between">
                  <span className="font-black text-emerald-950 text-sm uppercase tracking-wider">
                    {t('bahiKhata.assetsInventory')}
                  </span>
                  <span className="text-xs text-emerald-800 font-bold">{t('bahiKhata.assetsSide')}</span>
                </div>

                <div className="p-5 space-y-5">
                  {/* Current Assets */}
                  <div>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">
                      1. {t('bahiKhata.currentAssets')}
                    </h4>
                    <div className="divide-y divide-slate-100">
                      {(balanceSheet?.assets?.currentAssets || []).map((item, idx) => (
                        <div key={idx} className="py-2.5 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{ledgerLabel(item)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900">₹{item.amount.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 flex justify-between text-xs font-bold text-slate-600 border-t border-slate-200">
                      <span>{t('bahiKhata.subtotalCurrentAssets')}</span>
                      <span className="font-mono">₹{(balanceSheet?.totalCurrentAssets || 0).toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Fixed Assets */}
                  <div>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">
                      2. {t('bahiKhata.fixedMandiAssets')}
                    </h4>
                    <div className="divide-y divide-slate-100">
                      {(balanceSheet?.assets?.fixedAssets || []).length === 0 && (
                        <div className="py-2.5 text-xs text-slate-400">{t('ledger.noFixedAssets')}</div>
                      )}
                      {(balanceSheet?.assets?.fixedAssets || []).map((item, idx) => (
                        <div key={idx} className="py-2.5 flex justify-between items-center text-xs">
                          <div>
                            <span className="font-bold text-slate-800 block">{ledgerLabel(item)}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900">₹{item.amount.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2 flex justify-between text-xs font-bold text-slate-600 border-t border-slate-200">
                      <span>{t('bahiKhata.subtotalFixedAssets')}</span>
                      <span className="font-mono">₹{(balanceSheet?.totalFixedAssets || 0).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Assets Total Footer */}
              <div className="bg-slate-900 text-white p-4 flex justify-between items-center border-t border-slate-900">
                <span className="font-black text-xs uppercase tracking-wider">{t('bahiKhata.totalAssets')}</span>
                <span className="font-mono font-black text-base text-emerald-400">
                  ₹{(balanceSheet?.totalAssets || 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DEBTOR AGING & 15-DAY INTEREST */}
      {activeTab === 'AGING' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between text-amber-900">
            <div>
              <div className="font-bold text-sm">{t('bahiKhata.statutoryInterestTitle', { days: rates.creditDays })}</div>
              <div className="text-xs text-amber-800 mt-0.5">
                {t('bahiKhata.statutoryInterestHint', { days: rates.creditDays, pct: formatPct(rates.interestAnnualPct) })}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-open-reminders
                onClick={() => setShowReminders(true)}
                disabled={loading || !agingData.some(d => d.id && (d.total_balance || 0) > 0)}
                className="px-3 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" /> {t('reminders.button')}
              </button>
              <button
                onClick={loadData}
                className="p-2 text-amber-700 hover:text-amber-900"
                aria-label={t('common.refresh')}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
                <tr>
                  <th className="py-3.5 px-4">{t('bahiKhata.debtorBuyerName')}</th>
                  <th className="py-3.5 px-4">{t('bahiKhata.phoneCity')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.n015DaysCurrent')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.n1630DaysOverdue')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.n30DaysCritical')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.delayedInterest')}</th>
                  <th className="py-3.5 px-4 text-right">{t('bahiKhata.totalOutstanding')}</th>
                  <th className="py-3.5 px-4 text-center">{t('bahiKhata.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr><td colSpan="8" className="text-center py-10 text-gray-400">{t('bahiKhata.calculatingDebtorAging')}</td></tr>
                ) : agingData.length === 0 ? (
                  <tr><td colSpan="8" className="text-center py-10 text-gray-400">{t('bahiKhata.noOverdueDebtorBalancesDetected')}</td></tr>
                ) : (
                  agingData.map((d, i) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-bold text-gray-900">{d.name}</td>
                      <td className="py-3 px-4 text-xs text-gray-500">{d.phone || d.city || '—'}</td>
                      <td className="py-3 px-4 text-right font-mono text-gray-700">₹{(d.bucket_0_15 || 0).toLocaleString()}</td>
                      <td className="py-3 px-4 text-right font-mono text-amber-600 font-semibold">₹{(d.bucket_16_30 || 0).toLocaleString()}</td>
                      <td className="py-3 px-4 text-right font-mono text-rose-600 font-bold">₹{(d.bucket_30_plus || 0).toLocaleString()}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-rose-700 bg-rose-50/50">₹{(d.calculated_interest || 0).toFixed(2)}</td>
                      <td className="py-3 px-4 text-right font-mono font-black text-gray-900">₹{(d.total_balance || 0).toLocaleString()}</td>
                      <td className="py-3 px-4 text-center">
                        {d.id && (d.total_balance || 0) > 0 ? (
                          <button
                            type="button"
                            onClick={() => setStatementFor({ kind: 'buyer', accountId: d.id })}
                            className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                            title={t('bahiKhata.reminderHelp')}
                          >
                            {t('statement.sendReminder')}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showReminders && (
        <ReminderListModal
          debtors={agingData}
          creditDays={rates.creditDays}
          onClose={() => setShowReminders(false)}
          onOpenKhata={(d) => setStatementFor({ kind: 'buyer', accountId: d.id })}
        />
      )}

      {statementFor && (
        <StatementModal
          kind={statementFor.kind}
          accountId={statementFor.accountId}
          farmerName={statementFor.farmerName}
          onClose={() => setStatementFor(null)}
        />
      )}

      {/* Cash Modal */}
      {showCashModal && (
        <Modal onClose={() => setShowCashModal(false)} className="max-w-md rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-emerald-50">
            <h2 className="text-base font-bold text-emerald-950">{t('bahiKhata.recordRokadEntry')}</h2>
            <button onClick={() => setShowCashModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleCashSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.transactionType')}</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCashForm({ ...cashForm, entry_type: 'cash_in' })}
                  className={`py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      cashForm.entry_type === 'cash_in' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-50 text-gray-700 border-gray-300'
                    }`}
                >
                  {t('bahiKhata.cashReceipt')}
                </button>
                <button
                  type="button"
                  onClick={() => setCashForm({ ...cashForm, entry_type: 'cash_out' })}
                  className={`py-2 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      cashForm.entry_type === 'cash_out' ? 'bg-rose-600 text-white border-rose-600' : 'bg-gray-50 text-gray-700 border-gray-300'
                    }`}
                >
                  {t('bahiKhata.cashOutPayment')}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.amount2')}</label>
              <input
                type="number"
                required
                step="0.01"
                placeholder="₹ 0.00"
                value={cashForm.amount}
                onChange={(e) => setCashForm({ ...cashForm, amount: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-bold font-mono focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('common.date')}</label>
                <input
                  type="date"
                  required
                  max={todayIST()}
                  value={cashForm.date}
                  onChange={(e) => setCashForm({ ...cashForm, date: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.book')}</label>
                <select
                  value={cashForm.mode}
                  onChange={(e) => setCashForm({ ...cashForm, mode: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
                >
                  <option value="cash">{t('bahiKhata.cashBookTab')}</option>
                  <option value="bank">{t('bahiKhata.bankBookTab')}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.accountHead')}</label>
              <input
                type="text"
                list="rokad-head-suggestions"
                placeholder={cashForm.entry_type === 'cash_in' ? t('bahiKhata.headPlaceholderIn') : t('bahiKhata.headPlaceholderOut')}
                value={cashForm.head}
                onChange={(e) => setCashForm({ ...cashForm, head: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              <datalist id="rokad-head-suggestions">
                {(cashForm.entry_type === 'cash_in'
                  ? ['headOtherReceipts', 'headCommissionIncome', 'headCapitalIntroduced', 'headLoanTaken']
                  : ['headShopExpenses', 'headLabourHamali', 'headRent', 'headElectricity', 'headSalary', 'headTransport', 'headTeaRefreshment', 'headDrawings']
                ).map(k => <option key={k} value={t(`bahiKhata.${k}`)} />)}
              </datalist>
              <p className="text-[10px] text-gray-400 mt-1">{t('bahiKhata.headHelp')}</p>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.narrationDetails')}</label>
              <input
                type="text"
                placeholder={t('bahiKhata.eGReceivedTokenAdvance')}
                value={cashForm.description}
                onChange={(e) => setCashForm({ ...cashForm, description: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCashModal(false)}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-sm"
              >
                {submitting ? t('common.saving') : t('bahiKhata.postRokadEntry')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Journal Modal */}
      {showJournalModal && (
        <Modal onClose={() => setShowJournalModal(false)} className="max-w-2xl rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-indigo-50">
            <h2 className="text-base font-bold text-indigo-950">{t('bahiKhata.doubleEntryJournalVoucherDr')}</h2>
            <button onClick={() => setShowJournalModal(false)} className="text-gray-400 hover:text-gray-600">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleJournalSubmit} className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.voucherDate')}</label>
                <input
                  type="date"
                  required
                  value={journalDate}
                  onChange={(e) => setJournalDate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.narrationVoucherNote')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('bahiKhata.eGBankSettlementAgainst')}
                  value={journalNarration}
                  onChange={(e) => setJournalNarration(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            {/* Rows */}
            <div className="space-y-2">
              <div className="grid grid-cols-12 gap-2 text-xs font-bold text-gray-700 uppercase tracking-wider">
                <div className="col-span-6">{t('bahiKhata.accountName')}</div>
                <div className="col-span-3 text-right">{t('bahiKhata.debitDr')}</div>
                <div className="col-span-3 text-right">{t('bahiKhata.creditCr')}</div>
              </div>
              {journalRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-6">
                    <select
                      value={row.account_id}
                      onChange={(e) => handleJournalRowChange(idx, 'account_id', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                    >
                      <option value="">{t('bahiKhata.chooseAccount')}</option>
                      {journalAccountOptions.map(a => (
                        <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={row.debit_amount}
                      onChange={(e) => handleJournalRowChange(idx, 'debit_amount', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs text-right font-mono font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={row.credit_amount}
                      onChange={(e) => handleJournalRowChange(idx, 'credit_amount', e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs text-right font-mono font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center pt-2">
              <button
                type="button"
                onClick={handleAddJournalRow}
                className="text-xs text-indigo-600 font-bold hover:underline flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> {t('bahiKhata.addAnotherRow')}
              </button>
              <div className="text-right space-y-1">
                <div className="text-xs text-gray-500">
                  {t('bahiKhata.totalDr')} <b className="font-mono text-gray-900">₹{totalDebit.toFixed(2)}</b> {t('bahiKhata.totalCr')} <b className="font-mono text-gray-900">₹{totalCredit.toFixed(2)}</b>
                </div>
                <div className={`text-xs font-bold ${isBalanced ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {isBalanced ? t('bahiKhata.balancedDrCr') : t('bahiKhata.unbalancedDifference2', { value: Math.abs(totalDebit - totalCredit).toFixed(2) })}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setShowJournalModal(false)}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={!isBalanced || submitting}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-sm disabled:opacity-50"
              >
                {submitting ? t('bahiKhata.validatingPosting') : t('bahiKhata.postBalancedVoucher')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Opening Cash Setup Modal */}
      {showOpeningCashModal && (
        <Modal onClose={() => setShowOpeningCashModal(false)} className="rounded-3xl max-w-sm p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="font-bold text-slate-900 text-sm">
              {openingMode === 'bank' ? t('bahiKhata.configureOpeningBank') : t('bahiKhata.configureOpeningCash')}
            </h3>
            <button onClick={() => setShowOpeningCashModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>
          <form onSubmit={handleSaveOpeningCash} className="space-y-4">
            <div>
              <label className="font-bold text-slate-700 text-xs block mb-1">
                {openingMode === 'bank' ? t('bahiKhata.openingBankBalance') : t('bahiKhata.openingCashHand2')}
              </label>
              <input
                type="number"
                step="1"
                min="0"
                required
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono text-emerald-800 text-base focus:ring-2 focus:ring-emerald-600 outline-none"
                placeholder="0"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                {t('bahiKhata.setInitialCashBalanceShop')}
              </span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOpeningCashModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs shadow-sm cursor-pointer"
              >
                {t('bahiKhata.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Contra: cash deposited in bank / withdrawn from bank */}
      {showContraModal && (
        <Modal onClose={() => setShowContraModal(false)} className="max-w-md rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-slate-50">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4" /> {t('bahiKhata.contraEntry')}
            </h2>
            <button onClick={() => setShowContraModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleContraSubmit} className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'deposit', label: t('bahiKhata.contraDeposit') },
                { id: 'withdraw', label: t('bahiKhata.contraWithdraw') }
              ].map(o => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setContraForm({ ...contraForm, direction: o.id })}
                  className={`py-2 rounded-lg text-xs font-bold border cursor-pointer ${
                    contraForm.direction === o.id ? 'bg-slate-800 text-white border-slate-800' : 'bg-gray-50 text-gray-700 border-gray-300'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-gray-500">
              {contraForm.direction === 'deposit' ? t('bahiKhata.contraDepositHelp') : t('bahiKhata.contraWithdrawHelp')}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.amount2')}</label>
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  placeholder="₹ 0.00"
                  value={contraForm.amount}
                  onChange={(e) => setContraForm({ ...contraForm, amount: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-bold font-mono focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('common.date')}</label>
                <input
                  type="date"
                  required
                  max={todayIST()}
                  value={contraForm.date}
                  onChange={(e) => setContraForm({ ...contraForm, date: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">{t('bahiKhata.narrationDetails')}</label>
              <input
                type="text"
                value={contraForm.narration}
                onChange={(e) => setContraForm({ ...contraForm, narration: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowContraModal(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm cursor-pointer">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={submitting} className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg text-sm cursor-pointer disabled:opacity-60">
                {submitting ? t('common.saving') : t('bahiKhata.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Buyer receipts list (with cancel for the owner) */}
      {receiptsFor && (
        <Modal onClose={() => setReceiptsFor(null)} className="max-w-2xl rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-emerald-50">
            <h2 className="text-base font-bold text-emerald-950">
              {t('bahiKhata.receiptsOf', { value: receiptsFor.name || receiptsFor.party_name })}
            </h2>
            <button onClick={() => setReceiptsFor(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-left text-sm text-gray-600">
              <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4">{t('bahiKhata.receiptNo')}</th>
                  <th className="py-2.5 px-4">{t('common.date')}</th>
                  <th className="py-2.5 px-4">{t('bahiKhata.paymentMode')}</th>
                  <th className="py-2.5 px-4 text-right">{t('bahiKhata.amount')}</th>
                  <th className="py-2.5 px-4 text-center">{t('common.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {receiptsList.length === 0 ? (
                  <tr><td colSpan="5" className="text-center py-8 text-gray-400">{t('bahiKhata.noReceiptsYet')}</td></tr>
                ) : receiptsList.map(r => {
                  const cancelled = r.status === 'Cancelled';
                  return (
                    <tr key={r.id} className={cancelled ? 'opacity-60' : ''}>
                      <td className="py-2.5 px-4 font-mono text-xs font-bold text-slate-900">
                        {r.receipt_no}
                        {r.reference && <span className="block text-[10px] font-normal text-gray-400">{r.reference}</span>}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono">{r.date}</td>
                      <td className="py-2.5 px-4 text-xs">{r.mode}</td>
                      <td className={`py-2.5 px-4 text-right font-mono font-bold ${cancelled ? 'line-through' : 'text-emerald-700'}`}>
                        ₹{(parseFloat(r.amount) || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {cancelled ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-gray-200 text-gray-700" title={r.cancel_reason || ''}>
                            {t('bahiKhata.cancelledBadge')}
                          </span>
                        ) : isAdmin ? (
                          <button
                            type="button"
                            onClick={() => askCancel(
                              t('cancelEntry.cancelReceiptTitle'),
                              `${r.receipt_no} · ${r.date} · ₹${(parseFloat(r.amount) || 0).toLocaleString('en-IN')}`,
                              (reason) => api.cancelReceipt(r.id, reason)
                            )}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg cursor-pointer"
                          >
                            <Ban className="w-3 h-3" /> {t('common.cancel')}
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-emerald-700">{t('bahiKhata.activeBadge')}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {cancelTarget && (
        <CancelReasonModal
          title={cancelTarget.title}
          details={cancelTarget.details}
          onConfirm={cancelTarget.run}
          onClose={() => setCancelTarget(null)}
        />
      )}

      {/* Driver Freight Payment Modal */}
      {showDriverPaymentModal && (
        <Modal onClose={() => setShowDriverPaymentModal(false)} className="max-w-md rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-indigo-50">
            <h2 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
              <Truck className="w-4 h-4 text-indigo-600" />
              <span>{t('bahiKhata.payFreightDriver2')}</span>
            </h2>
            <button onClick={() => setShowDriverPaymentModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleDriverPaymentSubmit} className="p-5 space-y-3.5">
            {driversData.drivers && driversData.drivers.length > 1 && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('bahiKhata.selectTransporterDriver')}
                </label>
                <select
                  value={selectedDriver?.truckNo || ''}
                  onChange={(e) => {
                    const match = driversData.drivers.find(d => d.truckNo === e.target.value);
                    if (match) setSelectedDriver(match);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {driversData.drivers.map((d, i) => (
                    <option key={d.truckNo || i} value={d.truckNo}>
                      {d.truckNo} — {d.driverName} ({t('bahiKhata.due3')} ₹{d.freightBalance?.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-bold">{t('bahiKhata.vehicleTruck')}:</span>
                <span className="font-mono font-black text-slate-800 text-sm">{selectedDriver?.truckNo || '—'}</span>
              </div>
              <div className="flex justify-between items-center mt-1">
                <span className="text-slate-500 font-bold">{t('bahiKhata.driverName')}:</span>
                <span className="font-bold text-slate-700">{selectedDriver?.driverName || t('bahiKhata.driver')}</span>
              </div>
              <div className="flex justify-between items-center mt-1 border-t border-slate-200 pt-1">
                <span className="text-rose-600 font-bold">{t('bahiKhata.outstandingFreight')}:</span>
                <span className="font-mono font-black text-rose-700 text-sm">₹{(selectedDriver?.freightBalance || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.paymentAmount')}
              </label>
              <input
                type="number"
                required
                step="any"
                min="1"
                placeholder="₹ 0"
                value={driverPaymentForm.amount}
                onChange={(e) => setDriverPaymentForm({ ...driverPaymentForm, amount: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-base font-mono font-black text-emerald-800 focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.paymentMode')}
              </label>
              <select
                value={driverPaymentForm.paymentMode}
                onChange={(e) => setDriverPaymentForm({ ...driverPaymentForm, paymentMode: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                <option value="Cash">💵 {t('bahiKhata.cashHandRokad')}</option>
                <option value="Bank / UPI">📱 {t('bahiKhata.bankTransferUpi')}</option>
                <option value="Cheque">📜 {t('bahiKhata.cheque')}</option>
              </select>
              <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.cashPaymentAutomaticallyLogsExpense')}</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.narrationVoucherRemark')}
              </label>
              <input
                type="text"
                placeholder={t('bahiKhata.eGClearedFreightBalance')}
                value={driverPaymentForm.narration}
                onChange={(e) => setDriverPaymentForm({ ...driverPaymentForm, narration: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDriverPaymentModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                {submitting ? t('bahiKhata.processing') : t('bahiKhata.confirmFreightPayment')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Buyer Payment Receipt Modal */}
      {showPaymentModal && (
        <Modal onClose={() => setShowPaymentModal(false)} className="max-w-md rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-emerald-50">
            <h2 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-700" />
              <span>{t('bahiKhata.recordBuyerPaymentReceipt')}</span>
            </h2>
            <button onClick={() => setShowPaymentModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleBuyerPaymentSubmit} className="p-5 space-y-3.5">
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-bold">{t('bahiKhata.buyerParty')}:</span>
                <span className="font-bold text-slate-900 text-sm">{selectedBuyerForPayment?.name}</span>
              </div>
              <div className="flex justify-between items-center mt-1 border-t border-slate-200 pt-1">
                <span className="text-rose-600 font-bold">{t('bahiKhata.currentOutstandingUdhaar')}:</span>
                <span className="font-mono font-black text-rose-700 text-sm">
                  ₹{(selectedBuyerForPayment?.balance || 0).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.amountReceived')}
              </label>
              <input
                type="number"
                required
                step="any"
                min="1"
                placeholder="₹ 0.00"
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-base font-mono font-black text-emerald-800 focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.paymentMode')}
              </label>
              <select
                value={paymentForm.paymentMode}
                onChange={(e) => setPaymentForm({ ...paymentForm, paymentMode: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
              >
                <option value="Cash">💵 {t('bahiKhata.cashHandCounterRokad')}</option>
                <option value="Bank / UPI">📱 {t('bahiKhata.bankTransferUpiQr')}</option>
                <option value="Cheque">📜 {t('bahiKhata.cheque')}</option>
              </select>
              <span className="text-[10px] text-slate-400 mt-1 block">{t('bahiKhata.cashReceiptAutomaticallyLogsDeposit')}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('bahiKhata.receiptDate')}</label>
                <input
                  type="date"
                  required
                  max={todayIST()}
                  value={paymentForm.date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, date: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">{t('bahiKhata.referenceNo')}</label>
                <input
                  type="text"
                  placeholder={t('bahiKhata.referencePlaceholder')}
                  value={paymentForm.reference}
                  onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('bahiKhata.narrationNotes')}
              </label>
              <input
                type="text"
                placeholder={t('bahiKhata.eGClearedBillVia')}
                value={paymentForm.narration}
                onChange={(e) => setPaymentForm({ ...paymentForm, narration: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                {submitting ? t('bahiKhata.recording') : t('bahiKhata.recordPayment')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Crate Movement / Voucher Modal */}
      {showCrateModal && (
        <Modal onClose={() => setShowCrateModal(false)} className="max-w-md rounded-2xl border border-gray-100 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between bg-amber-50">
            <h2 className="text-sm font-bold text-amber-950 flex items-center gap-2">
              <Package className="w-4 h-4 text-amber-700" />
              <span>{t('bahiKhata.recordCrateMovementVoucher')}</span>
            </h2>
            <button onClick={() => setShowCrateModal(false)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          <form onSubmit={handleCrateMovementSubmit} className="p-5 space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.date')}</label>
                <input
                  type="date"
                  required
                  value={crateForm.date || todayIST()}
                  onChange={(e) => setCrateForm({ ...crateForm, date: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.entityCategory')}</label>
                <select
                  value={crateForm.entityType}
                  onChange={(e) => setCrateForm({ ...crateForm, entityType: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                >
                  <option value="party">{t('bahiKhata.partyFarmerBuyerStore')}</option>
                  <option value="driver">{t('bahiKhata.driverVehicleTransporter')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {crateForm.entityType === 'driver' ? t('bahiKhata.driverNameTransporter') : t('bahiKhata.partyNameFarmerBuyer')}
              </label>
              <input
                type="text"
                required
                placeholder={crateForm.entityType === 'driver' ? t('bahiKhata.crateDriverExample') : t('bahiKhata.cratePartyExample')}
                value={crateForm.entityName}
                onChange={(e) => setCrateForm({ ...crateForm, entityName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>

            {crateForm.entityType === 'driver' ? (
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.vehicleTruckNo')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('bahiKhata.eGDl01Ab')}
                  value={crateForm.vehicleNo}
                  onChange={(e) => setCrateForm({ ...crateForm, vehicleNo: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono uppercase font-bold focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.partyType')}</label>
                <select
                  value={crateForm.partyType}
                  onChange={(e) => setCrateForm({ ...crateForm, partyType: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                >
                  <option value="Buyer">🛒 {t('bahiKhata.buyerWholesaleTrader')}</option>
                  <option value="Farmer">🌾 {t('bahiKhata.farmerGrowerSupplier')}</option>
                  <option value="Agent">🤝 {t('bahiKhata.commissionAgent')}</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.movementDirection')}</label>
                <select
                  value={crateForm.movementType}
                  onChange={(e) => setCrateForm({ ...crateForm, movementType: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-black bg-white focus:ring-2 focus:ring-amber-500 outline-none"
                >
                  <option value="RECEIVED">📥 {t('bahiKhata.receivedInward')}</option>
                  <option value="GIVEN">📤 {t('bahiKhata.issuedReturned')}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.numberCrates')}</label>
                <input
                  type="number"
                  required
                  min="1"
                  placeholder={t('common.example', { value: '50' })}
                  value={crateForm.cratesCount}
                  onChange={(e) => setCrateForm({ ...crateForm, cratesCount: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-black text-amber-900 focus:ring-2 focus:ring-amber-500 outline-none text-base"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.movementTypeReason')}</label>
              <select
                value={crateForm.referenceType}
                onChange={(e) => setCrateForm({ ...crateForm, referenceType: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium bg-white focus:ring-2 focus:ring-amber-500 outline-none"
              >
                <option value="empty_return">🔄 {t('bahiKhata.emptyCrateReturn')}</option>
                <option value="manual_adjustment">📝 {t('bahiKhata.manualCrateAdjustment')}</option>
                <option value="new_issue">📦 {t('bahiKhata.newCratesDispatched')}</option>
                <option value="damage_loss">⚠️ {t('bahiKhata.damageBreakageLoss')}</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">{t('bahiKhata.challanRemarks')}</label>
              <input
                type="text"
                placeholder={t('bahiKhata.eGChallan10450')}
                value={crateForm.notes}
                onChange={(e) => setCrateForm({ ...crateForm, notes: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCrateModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-xl font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold shadow-xs cursor-pointer"
              >
                {submitting ? t('bahiKhata.saving') : t('bahiKhata.saveCrateVoucher')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
