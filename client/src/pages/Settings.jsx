import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { sanitizeText, sanitizeSafeUrl } from '../utils/sanitize';
import { shrinkImageToDataUrl } from '../utils/image';
import FirmLogo from '../components/FirmLogo';
import { useTenant, THEME_PRESETS } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { unitLabel } from '../i18n/units';
import { HINDI_NAME_EXAMPLES } from '../constants/examples';
import { PLAN_PRICES, annualSavingPct, GST_PCT, quotePlan } from '../constants/plans';
import { openRazorpayCheckout } from '../utils/razorpay';
import { getTenantRates } from '../utils/rates';
import { todayIST } from '../utils/format';
import Modal from '../components/Modal';

const PRIMARY_FLOW_KEYS = {
  'quick-trade': 'common.quick_trade',
  arrivals: 'common.arrivals',
  dashboard: 'common.dashboard'
};
import { 
  Building2, 
  Palette, 
  Scale, 
  Printer, 
  Users, 
  Tag, 
  Apple, 
  Save, 
  Plus, 
  Trash2, 
  CheckCircle, 
  AlertCircle, 
  Search, 
  X,
  CreditCard,
  QrCode,
  Edit,
  Sparkles,
  Receipt,
  Crown,
  Check,
  Download,
  Upload,
  History,
  FileSpreadsheet,
  RefreshCw,
  KeyRound
} from 'lucide-react';
import ResetPinModal from '../components/ResetPinModal';
import PlanUsageMeter from '../components/PlanUsageMeter';

export default function Settings() {
  const { currentTenant, activeTenant, applyTheme, refreshTenant, workspaceConfig, workspaceTitle, setIsOnboardingModalOpen } = useTenant();
  const tenant = currentTenant || activeTenant;
  const firmRates = getTenantRates(tenant);
  const { user, isImpersonating } = useAuth();
  const { t } = useLanguage();
  // Agency owner can set / reset a staff member's PIN (not while a super admin is viewing the agency)
  const canResetPins = user?.role === 'shop_admin' && !isImpersonating;
  const [pinTarget, setPinTarget] = useState(null);

  const [activeTab, setActiveTab] = useState(() => {
    const saved = sessionStorage.getItem('settings_active_subtab');
    if (saved) {
      sessionStorage.removeItem('settings_active_subtab');
      return saved;
    }
    return 'PROFILE';
  }); // PROFILE, THEME, STATUTORY, PRINTER, PARTIES, COMMODITIES, TEAM, VARIETIES, EXPENSES, PLANS
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(null);

  // Sub-data
  const [parties, setParties] = useState([]);
  const [commodities, setCommodities] = useState([]);
  const [members, setMembers] = useState([]);
  const [partySearch, setPartySearch] = useState('');

  // Varieties Master State
  const [varieties, setVarieties] = useState([]);
  const [showAddVarietyModal, setShowAddVarietyModal] = useState(false);
  const [showEditVarietyModal, setShowEditVarietyModal] = useState(false);
  const [varietyForm, setVarietyForm] = useState({ commodityName: '', name: '', nameHi: '', grade: 'Grade A', defaultRate: '' });
  const [editVarietyForm, setEditVarietyForm] = useState({ id: '', commodityName: '', name: '', nameHi: '', grade: 'Grade A', defaultRate: '' });

  // Mandi Expense Heads State
  const [expenseHeads, setExpenseHeads] = useState([]);
  const [expenseTargetFilter, setExpenseTargetFilter] = useState('ALL');
  const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);
  const [showEditExpenseModal, setShowEditExpenseModal] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ name: '', hindiName: '', target: 'farmer', type: 'per_unit', defaultAmount: '', isMandatory: false });
  const [editExpenseForm, setEditExpenseForm] = useState({ id: '', name: '', hindiName: '', target: 'farmer', type: 'per_unit', defaultAmount: '', isMandatory: false, isActive: true });

  // Subscription Plans & Buy Plan Flow State
  const [billingCycle, setBillingCycle] = useState('monthly'); // 'monthly' | 'annual'
  const [showBuyPlanModal, setShowBuyPlanModal] = useState(false);
  const [selectedPlanForBuy, setSelectedPlanForBuy] = useState(null);
  const [subscribing, setSubscribing] = useState(false);
  // 'idle' | 'opening' (creating order / loading Razorpay) | 'paying' (Razorpay window open) | 'confirming'
  const [checkoutStage, setCheckoutStage] = useState('idle');
  const [checkoutError, setCheckoutError] = useState('');
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [planUsage, setPlanUsage] = useState(null);
  // Plan the agency is on now (Free once a trial or a paid plan's grace days are over)
  const planState = planUsage || tenant?.plan_state || null;
  const currentPlanId = planState?.effectivePlan || 'Free';

  // Audit Logs State
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditFromDate, setAuditFromDate] = useState('');
  const [auditToDate, setAuditToDate] = useState('');
  const [auditUserId, setAuditUserId] = useState('');
  const [auditSearchText, setAuditSearchText] = useState('');
  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);

  // File input ref for Party Import
  const importFileRef = React.useRef(null);

  // 1. Profile & Bank Form
  const [profileForm, setProfileForm] = useState({
    firm_name: '',
    hindi_name: '',
    tagline: '',
    proprietor: '',
    shop_no: '',
    mandi_name: '',
    apmc_license_no: '',
    gstin: '',
    phone: '',
    upi_id: '',
    bank_name: '',
    account_no: '',
    ifsc: '',
    logo_icon: '🍎',
    logo_url: ''
  });

  // 2. Statutory Rates Form
  const ratesToForm = (record) => {
    const r = getTenantRates(record);
    return {
      standard_commission: String(r.commissionPct),
      buyer_dami_pct: String(r.damiPct),
      market_fee_pct: String(r.marketFeePct),
      market_fee_payer: r.marketFeePayer === 'buyer' ? 'buyer' : 'farmer',
      rdf_pct: String(r.rdfPct),
      palledari_rate_per_box: String(r.unloadingPalledariPerUnit),
      loading_palledari_per_unit: String(r.loadingPalledariPerUnit),
      interest_rate_annual: String(r.interestAnnualPct),
      credit_days: String(r.creditDays),
      opening_cash: (record?.opening_cash !== undefined && record?.opening_cash !== null) ? String(record.opening_cash) : '0'
    };
  };
  const [ratesForm, setRatesForm] = useState(() => ratesToForm(null));

  // 3. Printer & Format Form
  const [printerForm, setPrinterForm] = useState({
    bill_format: 'thermal',
    bill_disclaimer: t('settings.defaultBillDisclaimer')
  });

  // Modals state - Party Master
  const initialPartyState = {
    shortCode: '',
    name: '',
    type: 'Buyer',
    fatherName: '',
    mobile: '',
    alternateMobile: '',
    bankName: '',
    accountNo: '',
    ifsc: '',
    upiId: '',
    accountHolder: '',
    pan: '',
    gstin: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    creditLimit: '200000',
    openingBalance: '0',
    balanceType: 'Dr',
    paymentTermsDays: '15'
  };

  const [showAddPartyModal, setShowAddPartyModal] = useState(false);
  const [partyForm, setPartyForm] = useState(initialPartyState);
  const [partyModalTab, setPartyModalTab] = useState('BASIC'); // 'BASIC', 'BANK', 'TAX'

  const [showEditPartyModal, setShowEditPartyModal] = useState(false);
  const [editPartyForm, setEditPartyForm] = useState({ id: '', ...initialPartyState });
  const [editPartyModalTab, setEditPartyModalTab] = useState('BASIC');

  const [showAddCommodityModal, setShowAddCommodityModal] = useState(false);
  const [commodityForm, setCommodityForm] = useState({
    nameEn: '',
    nameHi: '',
    category: 'Fruit',
    defaultUnit: 'Box (20kg)',
    unitWeightKg: '20',
    tareDeductionKg: '1.0',
    standardCommissionPct: String(firmRates.commissionPct),
    palledariRatePerUnit: String(firmRates.unloadingPalledariPerUnit)
  });

  const [showEditCommodityModal, setShowEditCommodityModal] = useState(false);
  const [editCommodityForm, setEditCommodityForm] = useState({
    id: '',
    nameEn: '',
    nameHi: '',
    category: 'Fruit',
    defaultUnit: 'Box (20kg)',
    unitWeightKg: '20',
    tareDeductionKg: '1.0',
    standardCommissionPct: String(firmRates.commissionPct),
    palledariRatePerUnit: String(firmRates.unloadingPalledariPerUnit),
    active: 1
  });

  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [memberForm, setMemberForm] = useState({
    name: '',
    role: 'Munshi (Data Entry)',
    mobile: '',
    pin: '1234'
  });

  useEffect(() => {
    if (tenant) {
      setProfileForm({
        firm_name: tenant.firm_name || '',
        hindi_name: tenant.hindi_name || '',
        tagline: tenant.tagline || '',
        proprietor: tenant.proprietor || '',
        shop_no: tenant.shop_no || '',
        mandi_name: tenant.mandi_name || '',
        apmc_license_no: tenant.apmc_license_no || '',
        gstin: tenant.gstin || '',
        phone: tenant.phone || '',
        upi_id: tenant.upi_id || '',
        bank_name: tenant.bank_name || '',
        account_no: tenant.account_no || '',
        ifsc: tenant.ifsc || '',
        logo_icon: tenant.logo_icon || '🍎',
        logo_url: tenant.logo_url || ''
      });

      setRatesForm(ratesToForm(tenant));

      setPrinterForm({
        bill_format: tenant.bill_format || 'thermal',
        bill_disclaimer: tenant.bill_disclaimer || t('settings.defaultBillDisclaimer')
      });
    }
  }, [tenant]);

  useEffect(() => {
    if (activeTab === 'PARTIES') loadParties();
    if (activeTab === 'COMMODITIES') loadCommodities();
    if (activeTab === 'TEAM') loadMembers();
    if (activeTab === 'VARIETIES') loadVarieties();
    if (activeTab === 'EXPENSES') loadExpenses();
    if (activeTab === 'AUDIT_LOGS') loadAuditLogs();
  }, [activeTab]);

  const loadParties = async () => {
    setLoading(true);
    try {
      const res = await api.getParties();
      setParties(res.parties || res || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadCommodities = async () => {
    setLoading(true);
    try {
      const res = await api.getCommodities();
      setCommodities(res.commodities || res || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadMembers = async () => {
    setLoading(true);
    try {
      const res = await api.getTenantMembers();
      setMembers(res.members || res || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadVarieties = async () => {
    setLoading(true);
    try {
      const res = await api.getVarieties();
      setVarieties(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadExpenses = async () => {
    setLoading(true);
    try {
      const res = await api.getExpenses();
      setExpenseHeads(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadAuditLogs = async () => {
    setLoadingAuditLogs(true);
    try {
      const params = {};
      if (auditActionFilter) params.action = auditActionFilter;
      if (auditFromDate) params.fromDate = auditFromDate;
      if (auditToDate) params.toDate = auditToDate;
      if (auditUserId) params.userId = auditUserId;
      const res = await api.getAuditLogs(params);
      setAuditLogs(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error('Failed to load audit logs:', e);
    } finally {
      setLoadingAuditLogs(false);
    }
  };

  // Party Import / Export Handlers
  const handleExportParties = () => {
    if (!parties || parties.length === 0) {
      setMessage({ type: 'error', text: t('settings.noPartiesExport') });
      return;
    }
    const headers = [
      'Short Code', 'Party Name', 'Type', 'Father Name', 'Mobile', 'Alternate Mobile',
      'Address', 'City', 'State', 'Pincode', 'GSTIN', 'PAN',
      'Bank Name', 'Account No', 'IFSC', 'UPI ID', 'Credit Limit', 'Opening Balance', 'Balance Type', 'Payment Terms Days'
    ];
    
    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '';
      const str = String(val).replace(/"/g, '""');
      return str.includes(',') || str.includes('"') || str.includes('\n') ? `"${str}"` : str;
    };

    const rows = parties.map(p => [
      p.short_code || '',
      p.name || '',
      p.type || 'Buyer',
      p.father_name || '',
      p.mobile || '',
      p.alternate_mobile || '',
      p.address || '',
      p.city || '',
      p.state || '',
      p.pincode || '',
      p.gstin || '',
      p.pan || '',
      p.bank_name || '',
      p.account_no || '',
      p.ifsc || '',
      p.upi_id || '',
      p.credit_limit || 0,
      p.opening_balance || 0,
      p.balance_type || 'Dr',
      p.payment_terms_days || 15
    ].map(escapeCsv).join(','));

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `mandi_parties_${todayIST()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setMessage({ type: 'success', text: t('settings.exportedPartiesCsv', { length: parties.length }) });
  };

  const handleDownloadTemplate = () => {
    const headers = [
      'Short Code', 'Party Name', 'Type', 'Father Name', 'Mobile', 'Alternate Mobile',
      'Address', 'City', 'State', 'Pincode', 'GSTIN', 'PAN',
      'Bank Name', 'Account No', 'IFSC', 'UPI ID', 'Credit Limit', 'Opening Balance', 'Balance Type', 'Payment Terms Days'
    ];
    const sampleRows = [
      ['AGW', 'Aggarwal Traders', 'Buyer', 'Ram Kumar', '9811122233', '', 'Shop 24 Azadpur Mandi', 'Delhi', 'Delhi', '110033', '07AAAAA0000A1Z5', '', 'SBI', '12345678901', 'SBIN0001234', 'aggarwal@upi', '200000', '0', 'Dr', '15'],
      ['K-RAM', 'Ramesh Farmer', 'Farmer', 'Shyam Lal', '9822233344', '', 'Village Kotgarh', 'Shimla', 'HP', '172031', '', '', 'HDFC Bank', '98765432109', 'HDFC0001234', 'ramesh@okhdfcbank', '0', '0', 'Cr', '0'],
      ['AG-1', 'Suresh Broker', 'Agent', '', '9833344455', '', 'Azadpur Mandi Gate 2', 'Delhi', 'Delhi', '110033', '', '', '', '', '', '', '0', '0', 'Dr', '0']
    ];
    
    const csvContent = '\uFEFF' + [
      headers.join(','),
      ...sampleRows.map(r => r.join(','))
    ].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'parties_import_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const parseCSV = (text) => {
    const lines = text.split(/\r\n|\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return [];

    const parseRow = (line) => {
      const row = [];
      let insideQuotes = false;
      let entry = '';
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        const nextChar = line[i + 1];
        if (char === '"') {
          if (insideQuotes && nextChar === '"') {
            entry += '"';
            i++;
          } else {
            insideQuotes = !insideQuotes;
          }
        } else if (char === ',' && !insideQuotes) {
          row.push(entry.trim());
          entry = '';
        } else {
          entry += char;
        }
      }
      row.push(entry.trim());
      return row;
    };

    const headers = parseRow(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const partiesData = [];

    for (let i = 1; i < lines.length; i++) {
      const values = parseRow(lines[i]);
      if (values.length === 0 || values.every(v => !v)) continue;

      const rowObj = {};
      headers.forEach((header, idx) => {
        rowObj[header] = values[idx] || '';
      });

      const party = {
        shortCode: rowObj['shortcode'] || rowObj['code'] || '',
        name: rowObj['partyname'] || rowObj['name'] || '',
        type: rowObj['type'] || 'Buyer',
        fatherName: rowObj['fathername'] || '',
        mobile: rowObj['mobile'] || rowObj['phone'] || '',
        alternateMobile: rowObj['alternatemobile'] || '',
        address: rowObj['address'] || '',
        city: rowObj['city'] || '',
        state: rowObj['state'] || '',
        pincode: rowObj['pincode'] || '',
        gstin: rowObj['gstin'] || rowObj['gst'] || '',
        pan: rowObj['pan'] || '',
        bankName: rowObj['bankname'] || rowObj['bank'] || '',
        accountNo: rowObj['accountno'] || rowObj['account'] || '',
        ifsc: rowObj['ifsc'] || '',
        upiId: rowObj['upiid'] || rowObj['upi'] || '',
        creditLimit: parseFloat(rowObj['creditlimit']) || 0,
        openingBalance: parseFloat(rowObj['openingbalance']) || 0,
        balanceType: rowObj['balancetype'] || 'Dr',
        paymentTermsDays: parseInt(rowObj['paymenttermsdays'] || rowObj['terms']) || 15
      };

      if (party.name) {
        partiesData.push(party);
      }
    }

    return partiesData;
  };

  const handleImportParties = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target.result;
        const parsedParties = parseCSV(text);
        if (parsedParties.length === 0) {
          setMessage({ type: 'error', text: t('settings.noValidPartyRowsFound') });
          return;
        }
        setLoading(true);
        const res = await api.importParties(parsedParties);
        setMessage({ type: 'success', text: res.message || t('settings.partiesImported', { count: parsedParties.length }) });
        loadParties();
      } catch (err) {
        setMessage({ type: 'error', text: err.message || t('errors.importParties') });
      } finally {
        setLoading(false);
        if (e.target) e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  // Varieties Handlers
  const handleAddVarietySubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.addVariety({
        commodityName: varietyForm.commodityName || 'Produce',
        name: varietyForm.name.trim(),
        nameHi: varietyForm.nameHi ? varietyForm.nameHi.trim() : '',
        grade: varietyForm.grade || 'Grade A',
        defaultRate: parseFloat(varietyForm.defaultRate) || 0
      });
      setMessage({ type: 'success', text: t('settings.varietyAddedSuccessfully', { name: varietyForm.name }) });
      setShowAddVarietyModal(false);
      setVarietyForm({ commodityName: '', name: '', nameHi: '', grade: 'Grade A', defaultRate: '' });
      loadVarieties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.addVariety') });
    }
  };

  const handleOpenEditVariety = (v) => {
    setEditVarietyForm({
      id: v.id,
      commodityName: v.commodity_name || '',
      name: v.name || '',
      nameHi: v.name_hi || '',
      grade: v.grade || 'Grade A',
      defaultRate: (v.default_rate || '').toString()
    });
    setShowEditVarietyModal(true);
  };

  const handleSaveEditVariety = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.updateVariety(editVarietyForm.id, {
        commodityName: editVarietyForm.commodityName,
        name: editVarietyForm.name.trim(),
        nameHi: editVarietyForm.nameHi ? editVarietyForm.nameHi.trim() : '',
        grade: editVarietyForm.grade,
        defaultRate: parseFloat(editVarietyForm.defaultRate) || 0
      });
      setMessage({ type: 'success', text: t('settings.varietyUpdatedSuccessfully', { name: editVarietyForm.name }) });
      setShowEditVarietyModal(false);
      loadVarieties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateVariety') });
    }
  };

  const handleDeleteVariety = async (id, name) => {
    if (!window.confirm(t('settings.youSureYouWantDelete', { name: name }))) return;
    try {
      await api.deleteVariety(id);
      setMessage({ type: 'success', text: t('settings.varietyDeleted', { name: name }) });
      loadVarieties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.deleteVariety') });
    }
  };

  // Expenses Handlers
  const handleAddExpenseSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.addExpense({
        name: expenseForm.name.trim(),
        hindiName: expenseForm.hindiName ? expenseForm.hindiName.trim() : '',
        target: expenseForm.target || 'farmer',
        type: expenseForm.type || 'per_unit',
        defaultAmount: parseFloat(expenseForm.defaultAmount) || 0,
        isMandatory: expenseForm.isMandatory
      });
      setMessage({ type: 'success', text: t('settings.expenseHeadCreatedSuccessfully', { name: expenseForm.name }) });
      setShowAddExpenseModal(false);
      setExpenseForm({ name: '', hindiName: '', target: 'farmer', type: 'per_unit', defaultAmount: '', isMandatory: false });
      loadExpenses();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.createExpenseHead') });
    }
  };

  const handleOpenEditExpense = (exp) => {
    setEditExpenseForm({
      id: exp.id,
      name: exp.name || '',
      hindiName: exp.hindi_name || '',
      target: exp.target || 'farmer',
      type: exp.type || 'per_unit',
      defaultAmount: (exp.default_amount || 0).toString(),
      isMandatory: !!exp.is_mandatory,
      isActive: exp.is_active !== 0
    });
    setShowEditExpenseModal(true);
  };

  const handleSaveEditExpense = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.updateExpense(editExpenseForm.id, {
        name: editExpenseForm.name.trim(),
        hindiName: editExpenseForm.hindiName ? editExpenseForm.hindiName.trim() : '',
        target: editExpenseForm.target,
        type: editExpenseForm.type,
        defaultAmount: parseFloat(editExpenseForm.defaultAmount) || 0,
        isMandatory: editExpenseForm.isMandatory,
        isActive: editExpenseForm.isActive
      });
      setMessage({ type: 'success', text: t('settings.expenseHeadUpdatedSuccessfully', { name: editExpenseForm.name }) });
      setShowEditExpenseModal(false);
      loadExpenses();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateExpenseHead') });
    }
  };

  const handleDeleteExpense = async (id, name) => {
    if (!window.confirm(t('settings.youSureYouWantDelete2', { name: name }))) return;
    try {
      await api.deleteExpense(id);
      setMessage({ type: 'success', text: t('settings.expenseHeadDeleted', { name: name }) });
      loadExpenses();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.deleteExpenseHead') });
    }
  };

  // Buy Plan Flow Handlers
  const SUBSCRIPTION_PLANS = [
    {
      id: 'Free',
      name: t('settings.freeTrial'),
      priceMonthly: PLAN_PRICES.Free.monthly,
      priceAnnual: PLAN_PRICES.Free.annual,
      tag: t('settings.freeForever'),
      color: 'slate',
      features: [
        t('plans.freeFeature1'),
        t('plans.freeFeature2'),
        t('plans.freeFeature3'),
        t('plans.freeFeature4'),
        t('plans.freeFeature5')
      ]
    },
    {
      id: 'Starter',
      name: t('settings.mandiStarter'),
      priceMonthly: PLAN_PRICES.Starter.monthly,
      priceAnnual: PLAN_PRICES.Starter.annual,
      tag: t('settings.bestSmallAgencies'),
      color: 'blue',
      features: [
        t('plans.starterFeature1'),
        t('plans.starterFeature2'),
        t('plans.starterFeature3'),
        t('plans.starterFeature4'),
        t('plans.starterFeature5'),
        t('plans.starterFeature6')
      ]
    },
    {
      id: 'Pro',
      name: t('settings.mandiPro'),
      priceMonthly: PLAN_PRICES.Pro.monthly,
      priceAnnual: PLAN_PRICES.Pro.annual,
      tag: t('settings.mostPopular'),
      popular: true,
      color: 'emerald',
      features: [
        t('plans.proFeature1'),
        t('plans.proFeature2'),
        t('plans.proFeature3'),
        t('plans.proFeature4'),
        t('plans.proFeature5'),
        t('plans.proFeature6'),
        t('plans.proFeature7')
      ]
    },
    {
      id: 'Enterprise',
      name: t('settings.corporateMandi'),
      priceMonthly: PLAN_PRICES.Enterprise.monthly,
      priceAnnual: PLAN_PRICES.Enterprise.annual,
      tag: t('plans.enterpriseTag'),
      color: 'purple',
      features: [
        t('plans.enterpriseFeature1'),
        t('plans.enterpriseFeature2'),
        t('plans.enterpriseFeature3'),
        t('plans.enterpriseFeature4'),
        t('plans.enterpriseFeature5'),
        t('plans.enterpriseFeature6')
      ]
    }
  ];

  // SQLite gives "YYYY-MM-DD HH:MM:SS" (UTC, no zone); Postgres gives ISO with a zone
  const formatPaymentDate = (value) => {
    if (!value) return '-';
    const s = String(value);
    const d = new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
    return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('en-IN');
  };

  const loadPaymentData = async () => {
    if (!tenant?.id) return;
    // Plan usage meter (independent of the payment gateway being set up)
    api.getTenantUsage(tenant.id).then(setPlanUsage).catch(() => setPlanUsage(null));
    try {
      const [config, history] = await Promise.all([
        api.getPaymentConfig(),
        api.getPaymentHistory(tenant.id)
      ]);
      setPaymentConfig(config);
      setPaymentHistory(Array.isArray(history) ? history : []);
    } catch {
      setPaymentConfig({ enabled: false });
    }
  };

  useEffect(() => {
    if (activeTab === 'PLANS') loadPaymentData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, tenant?.id]);

  const handleOpenBuyPlan = (plan) => {
    setSelectedPlanForBuy(plan);
    setCheckoutError('');
    setCheckoutStage('idle');
    setShowBuyPlanModal(true);
  };

  const closeBuyPlanModal = () => {
    if (subscribing) return; // never close while a payment is being confirmed
    setShowBuyPlanModal(false);
  };

  const handleConfirmSubscription = async (e) => {
    e.preventDefault();
    if (!tenant || !selectedPlanForBuy) return;
    setSubscribing(true);
    setCheckoutError('');
    setMessage(null);

    // Free plan: no payment
    if (selectedPlanForBuy.priceMonthly === 0) {
      try {
        await api.subscribePlan(tenant.id, { plan: selectedPlanForBuy.id, billingCycle });
        setMessage({ type: 'success', text: t('settings.freePlanSwitched') });
        setShowBuyPlanModal(false);
        refreshTenant();
        loadPaymentData();
      } catch (err) {
        setCheckoutError(err.message || t('errors.subscription'));
      } finally {
        setSubscribing(false);
      }
      return;
    }

    let order = null;
    try {
      setCheckoutStage('opening');
      order = await api.createPaymentOrder(tenant.id, selectedPlanForBuy.id, billingCycle);

      setCheckoutStage('paying');
      const response = await openRazorpayCheckout(
        {
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: 'ArhatPro Mandi ERP',
          description: `${selectedPlanForBuy.name} · ${t(billingCycle === 'annual' ? 'settings.annual' : 'settings.monthly')}`,
          prefill: order.prefill,
          notes: { firm: order.firmName || '' },
          theme: { color: '#047857' }
        },
        {
          onFailedAttempt: (err) => {
            setCheckoutError(t('settings.paymentFailedAttempt', { reason: err.description || err.reason || t('settings.paymentDeclined') }));
            api.reportPaymentFailed(order.orderId, err.description || err.reason).catch(() => {});
          }
        }
      );

      setCheckoutStage('confirming');
      setCheckoutError('');
      const result = await api.verifyPayment(response);
      const p = result.payment || {};
      setMessage({
        type: 'success',
        text: t('settings.paymentSuccess', { name: selectedPlanForBuy.name, date: p.validUntil || '-', invoice: p.invoiceNo || '-' })
      });
      setShowBuyPlanModal(false);
      refreshTenant();
      loadPaymentData();
    } catch (err) {
      if (err.cancelled) {
        setCheckoutError(t('settings.paymentCancelled'));
        if (order) api.reportPaymentFailed(order.orderId, 'Cancelled by user').catch(() => {});
      } else {
        setCheckoutError(err.message || t('errors.subscription'));
      }
      loadPaymentData();
    } finally {
      setCheckoutStage('idle');
      setSubscribing(false);
    }
  };

  // 1. Save Profile & Bank
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!tenant) return;
    setMessage(null);
    const cleanedLogo = profileForm.logo_url
      ? sanitizeSafeUrl(profileForm.logo_url, { allowDataImage: true })
      : '';
    if (profileForm.logo_url && !cleanedLogo) {
      setMessage({ type: 'error', text: t('settings.invalidLogoUrlUseHttps') });
      return;
    }
    try {
      await api.updateTenant(tenant.id, {
        ...profileForm,
        name: sanitizeText(profileForm.name, 150),
        shop_no: sanitizeText(profileForm.shop_no, 100),
        mandi_name: sanitizeText(profileForm.mandi_name, 150),
        apmc_license_no: sanitizeText(profileForm.apmc_license_no, 100),
        logo_url: cleanedLogo
      });
      setMessage({ type: 'success', text: t('settings.firmIdentityBankingDetailsSaved') });
      refreshTenant();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.saveFirmProfile') });
    }
  };

  // 2. Multi-Theme Switching
  const handleThemeSelect = async (themeKey) => {
    if (!tenant) return;
    setMessage(null);
    try {
      applyTheme(themeKey);
      await api.updateTenant(tenant.id, { theme_color: themeKey });
      localStorage.setItem('mandi_theme', themeKey);
      setMessage({ type: 'success', text: t('settings.themeUpdatedAppliedAcrossWorkspace', { themeKey: themeKey.toUpperCase() }) });
      refreshTenant();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.saveTheme') });
    }
  };

  // 3. Save Statutory Rates
  const handleSaveRates = async (e) => {
    e.preventDefault();
    if (!tenant) return;
    setMessage(null);
    try {
      await api.updateTenant(tenant.id, {
        standard_commission: parseFloat(ratesForm.standard_commission),
        buyer_dami_pct: parseFloat(ratesForm.buyer_dami_pct),
        market_fee_pct: parseFloat(ratesForm.market_fee_pct),
        market_fee_payer: ratesForm.market_fee_payer === 'buyer' ? 'buyer' : 'farmer',
        rdf_pct: parseFloat(ratesForm.rdf_pct),
        palledari_rate_per_box: parseFloat(ratesForm.palledari_rate_per_box),
        loading_palledari_per_unit: parseFloat(ratesForm.loading_palledari_per_unit),
        interest_rate_annual: parseFloat(ratesForm.interest_rate_annual),
        credit_days: parseInt(ratesForm.credit_days, 10)
      });
      if (ratesForm.opening_cash !== undefined && ratesForm.opening_cash !== '') {
        await api.setOpeningCash(parseFloat(ratesForm.opening_cash) || 0);
      }
      setMessage({ type: 'success', text: t('settings.statutoryApmcRatesOpeningCash') });
      refreshTenant();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.saveRates') });
    }
  };

  // 4. Save Printer Config
  const handleSavePrinter = async (e) => {
    e.preventDefault();
    if (!tenant) return;
    setMessage(null);
    try {
      await api.updateTenant(tenant.id, printerForm);
      setMessage({ type: 'success', text: t('settings.defaultInvoiceFormatDisclaimerSaved') });
      refreshTenant();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.savePrinter') });
    }
  };

  // Logo Image Upload Handler: the picture is made small (max 320 px, WebP) before it is saved,
  // so any photo or large PNG works and the stored logo stays light
  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setMessage({ type: 'error', text: t('settings.onlyPngJpgWebpGif') });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: 'error', text: t('settings.logoImageMustSmallerThan') });
      return;
    }
    try {
      const dataUrl = await shrinkImageToDataUrl(file);
      const safeDataUrl = sanitizeSafeUrl(dataUrl, { allowDataImage: true });
      if (!safeDataUrl) throw new Error('IMAGE_UNREADABLE');
      setProfileForm(prev => ({ ...prev, logo_url: safeDataUrl }));
      setMessage({ type: 'success', text: t('settings.logoImageLoadedClickSave') });
    } catch {
      setMessage({ type: 'error', text: t('settings.unsupportedImageFormat') });
    }
  };

  // 5. Add Party
  const handleAddPartySubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.addParty({
        ...partyForm,
        shortCode: partyForm.shortCode.toUpperCase().trim(),
        creditLimit: parseFloat(partyForm.creditLimit) || 0,
        openingBalance: parseFloat(partyForm.openingBalance) || 0,
        paymentTermsDays: parseInt(partyForm.paymentTermsDays) || 15
      });
      setMessage({ type: 'success', text: t('settings.partyAddedSuccessfully', { name: partyForm.name, shortCode: partyForm.shortCode.toUpperCase() }) });
      setShowAddPartyModal(false);
      setPartyForm(initialPartyState);
      loadParties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.addParty') });
    }
  };

  // Edit Party Handlers
  const handleOpenEditParty = (p) => {
    setEditPartyForm({
      id: p.id,
      shortCode: p.short_code || '',
      name: p.name || '',
      type: p.type || 'Buyer',
      fatherName: p.father_name || '',
      mobile: p.mobile || '',
      alternateMobile: p.alternate_mobile || '',
      bankName: p.bank_name || '',
      accountNo: p.account_no || '',
      ifsc: p.ifsc || '',
      upiId: p.upi_id || '',
      accountHolder: p.account_holder || '',
      pan: p.pan || '',
      gstin: p.gstin || '',
      address: p.address || '',
      city: p.city || '',
      state: p.state || '',
      pincode: p.pincode || '',
      creditLimit: (p.credit_limit || 200000).toString(),
      openingBalance: (p.opening_balance || 0).toString(),
      balanceType: p.balance_type || 'Dr',
      paymentTermsDays: (p.payment_terms_days || 15).toString()
    });
    setEditPartyModalTab('BASIC');
    setShowEditPartyModal(true);
  };

  const handleSaveEditParty = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.updateParty(editPartyForm.id, {
        ...editPartyForm,
        shortCode: editPartyForm.shortCode.toUpperCase().trim(),
        creditLimit: parseFloat(editPartyForm.creditLimit) || 0,
        openingBalance: parseFloat(editPartyForm.openingBalance) || 0,
        paymentTermsDays: parseInt(editPartyForm.paymentTermsDays) || 15
      });
      setMessage({ type: 'success', text: t('settings.partyUpdatedSuccessfully', { name: editPartyForm.name, shortCode: editPartyForm.shortCode.toUpperCase() }) });
      setShowEditPartyModal(false);
      loadParties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateParty') });
    }
  };

  // Delete Party
  const handleDeleteParty = async (id, partyName) => {
    if (!window.confirm(t('settings.deleteParty', { partyName: partyName }))) return;
    try {
      await api.deleteParty(id);
      setMessage({ type: 'success', text: t('settings.partyDeleted') });
      loadParties();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.deleteParty') });
    }
  };

  // 6. Add Commodity
  const handleAddCommoditySubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.addCommodity(commodityForm);
      setMessage({ type: 'success', text: t('settings.commodityAddedMasterCatalog', { nameEn: commodityForm.nameEn }) });
      setShowAddCommodityModal(false);
      setCommodityForm({
        nameEn: '',
        nameHi: '',
        category: 'Fruit',
        defaultUnit: 'Box (20kg)',
        unitWeightKg: '20',
        tareDeductionKg: '1.0',
        standardCommissionPct: String(firmRates.commissionPct),
        palledariRatePerUnit: String(firmRates.unloadingPalledariPerUnit)
      });
      loadCommodities();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.addCommodity') });
    }
  };

  // Edit Commodity Handlers
  const handleOpenEditCommodity = (c) => {
    setEditCommodityForm({
      id: c.id,
      nameEn: c.name_en || c.name || '',
      nameHi: c.name_hi || '',
      category: c.category || 'Fruit',
      defaultUnit: c.default_unit || 'Box (20kg)',
      unitWeightKg: (c.unit_weight_kg || 20).toString(),
      tareDeductionKg: (c.tare_deduction_kg || 1.0).toString(),
      standardCommissionPct: String(c.standard_commission_pct ?? firmRates.commissionPct),
      palledariRatePerUnit: String(c.palledari_rate_per_unit ?? firmRates.unloadingPalledariPerUnit),
      active: c.active !== undefined ? c.active : 1
    });
    setShowEditCommodityModal(true);
  };

  const handleSaveEditCommodity = async (e) => {
    e.preventDefault();
    setMessage(null);
    try {
      await api.updateCommodity(editCommodityForm.id, editCommodityForm);
      setMessage({ type: 'success', text: t('settings.commodityUpdatedSuccessfully', { nameEn: editCommodityForm.nameEn }) });
      setShowEditCommodityModal(false);
      loadCommodities();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateCommodity') });
    }
  };

  const handleDeleteCommodity = async (id, name) => {
    if (!window.confirm(t('settings.youSureYouWantDelete3', { name: name }))) return;
    setMessage(null);
    try {
      await api.deleteCommodity(id);
      setMessage({ type: 'success', text: t('settings.commodityDeletedSuccessfully', { name: name }) });
      loadCommodities();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.deleteCommodity') });
    }
  };

  // 7. Add Member
  const handleAddMemberSubmit = async (e) => {
    e.preventDefault();
    setMessage(null);
    const cleanName = sanitizeText(memberForm.name, 100);
    const cleanPin = String(memberForm.pin || '').trim();
    if (!cleanName || cleanPin.length < 4) {
      setMessage({ type: 'error', text: t('settings.staffNamePinPasswordLeast') });
      return;
    }
    try {
      await api.addTenantMember({
        name: cleanName,
        role: memberForm.role,
        phone: sanitizeText(memberForm.mobile, 30),
        pin: cleanPin
      });
      setMessage({ type: 'success', text: t('settings.staffMemberAddedSuccessfully', { cleanName: cleanName }) });
      setShowAddMemberModal(false);
      setMemberForm({ name: '', role: 'Munshi (Data Entry)', mobile: '', pin: '' });
      loadMembers();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.addMember') });
    }
  };

  const handleDeleteMember = async (userId, memberName) => {
    if (!window.confirm(t('settings.removeStaffMember', { memberName: memberName }))) return;
    try {
      await api.deleteTenantMember(userId);
      setMessage({ type: 'success', text: t('settings.staffMemberRemoved') });
      loadMembers();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.removeMember') });
    }
  };

  const filteredParties = parties.filter(p => 
    p.short_code?.toLowerCase().includes(partySearch.toLowerCase()) ||
    p.name?.toLowerCase().includes(partySearch.toLowerCase()) ||
    p.mobile?.includes(partySearch)
  );

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
          <Building2 className="w-7 h-7 text-emerald-700" />
          {t('settings.mandiSettingsMasterConfiguration')}
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          {t('settings.fullControlApmcAgencyIdentity')}
        </p>
      </div>

      {message && (
        <div className={`p-4 rounded-xl flex items-center gap-3 text-xs font-bold ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Settings Navigation Tabs (Same as previous system) */}
      <div className="flex border-b border-gray-200 gap-2 overflow-x-auto pb-1 text-xs font-bold select-none">
        {[
          { id: 'PROFILE', icon: Building2 },
          { id: 'THEME', icon: Palette },
          { id: 'STATUTORY', icon: Scale },
          { id: 'PRINTER', icon: Printer },
          { id: 'PARTIES', icon: Tag },
          { id: 'COMMODITIES', icon: Apple },
          { id: 'TEAM', icon: Users },
          { id: 'VARIETIES', icon: Sparkles },
          { id: 'EXPENSES', icon: Receipt },
          { id: 'PLANS', icon: Crown },
          { id: 'AUDIT_LOGS', icon: History },
          { id: 'WORKSPACE', icon: Sparkles }
        ].map(tItem => {
          const Icon = tItem.icon;
          const isActive = activeTab === tItem.id;
          return (
            <button
              key={tItem.id}
              type="button"
              onClick={() => { setActiveTab(tItem.id); setMessage(null); }}
              className={`px-3 py-2.5 rounded-xl flex items-center gap-1.5 transition-all shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t(`settings.tab_${tItem.id}`)}
            </button>
          );
        })}
      </div>

      {/* ================= SUB-TAB 1: FIRM PROFILE & BANK ================= */}
      {activeTab === 'PROFILE' && (
        <form onSubmit={handleSaveProfile} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 text-xs">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">{t('settings.firmProfileBankingDetails')}</h3>
            <p className="text-slate-500 text-[11px]">{t('settings.printedOfficialBillsJForms')}</p>
          </div>

          {/* Logo & Agency Brand Identity Section */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-bold text-slate-800 text-xs block">{t('settings.agencyLogoBrandIcon')}</span>
                <span className="text-[11px] text-slate-500">{t('settings.appearsSidebarInvoicesFormJ')}</span>
              </div>
              {profileForm.logo_url && (
                <button
                  type="button"
                  onClick={() => setProfileForm({ ...profileForm, logo_url: '' })}
                  className="text-rose-600 hover:text-rose-800 text-[11px] font-bold cursor-pointer"
                >
                  {t('settings.removeImageLogo')}
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              {/* Logo Preview */}
              <div 
                className="w-16 h-16 rounded-2xl flex items-center justify-center font-black text-3xl shadow-sm border border-slate-300 overflow-hidden shrink-0"
                style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
              >
                <FirmLogo src={sanitizeSafeUrl(profileForm.logo_url, { allowDataImage: true })} icon={profileForm.logo_icon} alt={t('settings.logo')} />
              </div>

              {/* Upload & URL Inputs */}
              <div className="flex-1 space-y-2 w-full">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.uploadLogoImagePngJpg')}</label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="w-full text-[11px] file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-900 file:text-white hover:file:bg-black cursor-pointer text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.logoImageUrl')}</label>
                    <input
                      type="url"
                      placeholder={t('settings.httpsExampleComLogoPng')}
                      value={profileForm.logo_url}
                      onChange={(e) => setProfileForm({ ...profileForm, logo_url: e.target.value })}
                      className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono text-[11px]"
                    />
                  </div>
                </div>

                {/* Quick Emoji Picker */}
                <div>
                  <label className="font-bold text-slate-600 block mb-1 text-[11px]">{t('settings.chooseStandardMandiEmojiIcon')}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {['🍎', '🥭', '🍇', '🍌', '🥔', '🧅', '🌾', '🌽', '🥦', '🥑', '🏢', '📦', '⚖️', '💰', '🚚'].map(emoji => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setProfileForm({ ...profileForm, logo_icon: emoji })}
                        className={`w-7 h-7 text-base rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                          profileForm.logo_icon === emoji && !profileForm.logo_url
                            ? 'bg-slate-900 text-white ring-2 ring-slate-900/30 shadow-xs'
                            : 'bg-white border border-slate-200 hover:bg-slate-100'
                        }`}
                        title={t('settings.selectIcon', { icon: emoji })}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.firmLegalName')}</label>
              <input
                type="text"
                required
                value={profileForm.firm_name}
                onChange={(e) => setProfileForm({ ...profileForm, firm_name: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName')}</label>
              <input
                type="text"
                placeholder={HINDI_NAME_EXAMPLES.firm}
                value={profileForm.hindi_name}
                onChange={(e) => setProfileForm({ ...profileForm, hindi_name: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-medium"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.proprietorName')}</label>
              <input
                type="text"
                value={profileForm.proprietor}
                onChange={(e) => setProfileForm({ ...profileForm, proprietor: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.shopShedNo')}</label>
              <input
                type="text"
                required
                value={profileForm.shop_no}
                onChange={(e) => setProfileForm({ ...profileForm, shop_no: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-medium"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.apmcLicenseNo')}</label>
              <input
                type="text"
                required
                value={profileForm.apmc_license_no}
                onChange={(e) => setProfileForm({ ...profileForm, apmc_license_no: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.mandiMarketName')}</label>
              <input
                type="text"
                value={profileForm.mandi_name}
                onChange={(e) => setProfileForm({ ...profileForm, mandi_name: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.officialMobilePhone')}</label>
              <input
                type="text"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.gstinNumber')}</label>
              <input
                type="text"
                value={profileForm.gstin}
                onChange={(e) => setProfileForm({ ...profileForm, gstin: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
              />
            </div>
          </div>

          {/* Bank & UPI Section */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="font-bold text-slate-800 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <span>{t('settings.bankingDigitalUpiSettlement')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.bankName')}</label>
                <input
                  type="text"
                  placeholder={t('settings.eGStateBankIndia')}
                  value={profileForm.bank_name}
                  onChange={(e) => setProfileForm({ ...profileForm, bank_name: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.accountNumber')}</label>
                <input
                  type="text"
                  placeholder={t('settings.accountNo')}
                  value={profileForm.account_no}
                  onChange={(e) => setProfileForm({ ...profileForm, account_no: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.ifscCode')}</label>
                <input
                  type="text"
                  placeholder={t('settings.eGSbin0001234')}
                  value={profileForm.ifsc}
                  onChange={(e) => setProfileForm({ ...profileForm, ifsc: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.upiIdScanPay')}</label>
                <input
                  type="text"
                  placeholder={t('settings.mandiUpi')}
                  value={profileForm.upi_id}
                  onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })}
                  className="w-full p-2 bg-white border border-slate-300 rounded-xl font-mono text-emerald-800 font-bold"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-sm transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> {t('settings.saveProfileBanking')}
            </button>
          </div>
        </form>
      )}

      {/* ================= SUB-TAB 2: MULTI-THEME PALETTE ================= */}
      {activeTab === 'THEME' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 text-xs">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">{t('settings.multiThemePalette')}</h3>
            <p className="text-slate-500 text-[11px]">{t('settings.selectTailoredWholesaleMarketColor')}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {THEME_PRESETS.map(preset => {
              const isSelected = (tenant?.theme_color === preset.id);
              return (
                <div
                  key={preset.id}
                  onClick={() => handleThemeSelect(preset.id)}
                  className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between space-y-3 ${
                    isSelected
                      ? 'border-slate-900 bg-slate-50 shadow-md ring-2 ring-slate-900/10'
                      : 'border-slate-200 hover:border-slate-400 bg-white hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-full shadow-inner border border-white" style={{ backgroundColor: preset.value }}></span>
                      <span className="font-bold text-slate-900 text-xs">{t(`themes.${preset.id}`)}</span>
                    </div>
                    {isSelected && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-900 text-white flex items-center gap-1">
                        {t('settings.active')}
                      </span>
                    )}
                  </div>

                  {/* Visual Swatch Preview */}
                  <div className="flex items-center gap-1 rounded-lg p-1.5 bg-white border border-slate-200">
                    <div className="w-8 h-4 rounded" style={{ backgroundColor: preset.value }} title={t('settings.primary')}></div>
                    <div className="w-8 h-4 rounded" style={{ backgroundColor: preset.dark }} title={t('settings.dark')}></div>
                    <div className="w-8 h-4 rounded" style={{ backgroundColor: preset.light }} title={t('settings.light')}></div>
                    <span className="text-[10px] font-mono text-slate-400 ml-auto">{preset.value}</span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleThemeSelect(preset.id); }}
                    className={`w-full py-1.5 rounded-lg font-bold text-[11px] transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {isSelected ? t('settings.currentlyApplied') : t('settings.applyTheme')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 3: STATUTORY APMC RATES ================= */}
      {activeTab === 'STATUTORY' && (
        <form onSubmit={handleSaveRates} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 text-xs max-w-2xl">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">{t('settings.statutoryApmcDelhiRatesBye')}</h3>
            <p className="text-slate-500 text-[11px]">{t('settings.appliedAuctionLotsConsignorSettlement')}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.standardArhatCommission')}</label>
              <input
                type="number"
                step="0.1"
                required
                value={ratesForm.standard_commission}
                onChange={(e) => setRatesForm({ ...ratesForm, standard_commission: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono text-emerald-800"
              />
              <span className="text-[10px] text-slate-400">{t('settings.commissionRateHint')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.buyerBrokerageDami')}</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                value={ratesForm.buyer_dami_pct}
                onChange={(e) => setRatesForm({ ...ratesForm, buyer_dami_pct: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono"
              />
              <span className="text-[10px] text-slate-400">{t('settings.damiRateHint')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.palledariBoxUnloadingRate')}</label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={ratesForm.palledari_rate_per_box}
                onChange={(e) => setRatesForm({ ...ratesForm, palledari_rate_per_box: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono"
              />
              <span className="text-[10px] text-slate-400">{t('settings.perBoxSackUnloadingLabor')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.loadingPalledariRate')}</label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={ratesForm.loading_palledari_per_unit}
                onChange={(e) => setRatesForm({ ...ratesForm, loading_palledari_per_unit: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono"
              />
              <span className="text-[10px] text-slate-400">{t('settings.loadingPalledariHint')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.marketFeePct')}</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                value={ratesForm.market_fee_pct}
                onChange={(e) => setRatesForm({ ...ratesForm, market_fee_pct: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono"
              />
              <span className="text-[10px] text-slate-400">{t('settings.remittedMonthlyViaFormM')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.marketFeePayer')}</label>
              <select
                value={ratesForm.market_fee_payer}
                onChange={(e) => setRatesForm({ ...ratesForm, market_fee_payer: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold bg-white"
              >
                <option value="farmer">{t('settings.marketFeePayerFarmer')}</option>
                <option value="buyer">{t('settings.marketFeePayerBuyer')}</option>
              </select>
              <span className="text-[10px] text-slate-400">{t('settings.marketFeePayerHint')}</span>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.rdfPct')}</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                value={ratesForm.rdf_pct}
                onChange={(e) => setRatesForm({ ...ratesForm, rdf_pct: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold font-mono"
              />
              <span className="text-[10px] text-slate-400">{t('settings.remittedMonthlyViaFormM')}</span>
            </div>

            <div className="sm:col-span-2 p-3 bg-rose-50 border border-rose-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-rose-900 block mb-1">{t('settings.creditDays')}</label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="365"
                  required
                  value={ratesForm.credit_days}
                  onChange={(e) => setRatesForm({ ...ratesForm, credit_days: e.target.value })}
                  className="w-full p-2.5 border border-rose-300 rounded-xl font-bold font-mono text-rose-800 bg-white"
                />
              </div>
              <div>
                <label className="font-bold text-rose-900 block mb-1">{t('settings.delayedPaymentInterest')}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  required
                  value={ratesForm.interest_rate_annual}
                  onChange={(e) => setRatesForm({ ...ratesForm, interest_rate_annual: e.target.value })}
                  className="w-full p-2.5 border border-rose-300 rounded-xl font-bold font-mono text-rose-800 bg-white"
                />
              </div>
              <span className="sm:col-span-2 text-[10px] text-rose-700 block">
                {t('settings.delayedPaymentInterestHint', { days: ratesForm.credit_days || 0, pct: ratesForm.interest_rate_annual || 0 })}
              </span>
            </div>

            <div className="sm:col-span-2 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
              <label className="font-bold text-emerald-950 block mb-1">
                {t('settings.openingCashHand')}
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={ratesForm.opening_cash}
                onChange={(e) => setRatesForm({ ...ratesForm, opening_cash: e.target.value })}
                className="w-full p-2.5 border border-emerald-300 rounded-xl font-bold font-mono text-emerald-900 bg-white"
                placeholder="0"
              />
              <span className="text-[10px] text-emerald-700 mt-1 block">
                {t('settings.default0NewAccountsEnter')}
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-sm transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> {t('settings.saveRatesCharges')}
            </button>
          </div>
        </form>
      )}

      {/* ================= SUB-TAB 4: PRINTER & FORMATS ================= */}
      {activeTab === 'PRINTER' && (
        <form onSubmit={handleSavePrinter} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 text-xs max-w-2xl">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">{t('settings.printerFormatCustomDisclaimers')}</h3>
            <p className="text-slate-500 text-[11px]">{t('settings.configureDefaultInvoicePrintLayout')}</p>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">{t('settings.defaultBillSlipFormat')}</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPrinterForm({ ...printerForm, bill_format: 'thermal' })}
                className={`p-3.5 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                  printerForm.bill_format === 'thermal'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-base mb-1">🧾</div>
                <div>{t('settings.thermalPosReceipt80mm58mm')}</div>
                <div className="text-[10px] font-normal text-slate-500 mt-0.5">{t('settings.highSpeedRollPrinterFast')}</div>
              </button>

              <button
                type="button"
                onClick={() => setPrinterForm({ ...printerForm, bill_format: 'a4' })}
                className={`p-3.5 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                  printerForm.bill_format === 'a4'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-base mb-1">📄</div>
                <div>{t('settings.standardA4A5LegalBill')}</div>
                <div className="text-[10px] font-normal text-slate-500 mt-0.5">{t('settings.fullPageInvoiceOfficialAccounting')}</div>
              </button>
            </div>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">{t('settings.customBillTermsApmcDisclaimers')}</label>
            <textarea
              rows={4}
              value={printerForm.bill_disclaimer}
              onChange={(e) => setPrinterForm({ ...printerForm, bill_disclaimer: e.target.value })}
              className="w-full p-3 border border-slate-300 rounded-xl leading-relaxed"
            />
            <span className="text-[10px] text-slate-400">{t('settings.printedBottomBuyerPurchaFarmer')}</span>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-sm transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> {t('settings.savePrinterSettings')}
            </button>
          </div>
        </form>
      )}

      {/* ================= SUB-TAB 5: PARTY MASTER (SHORT CODES) ================= */}
      {activeTab === 'PARTIES' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('settings.partyMasterShortCodes')}</h3>
              <p className="text-slate-500 text-[11px]">{t('settings.manageBuyerShortCodesAgw')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-44">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('settings.searchShortCodeName')}
                  value={partySearch}
                  onChange={(e) => setPartySearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>

              {/* Download Template CSV */}
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-bold shadow-xs shrink-0 flex items-center gap-1 cursor-pointer transition-all"
                title={t('settings.downloadCsvFormatTemplateSample')}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>{t('settings.template')}</span>
              </button>

              {/* Export Parties CSV */}
              <button
                type="button"
                onClick={handleExportParties}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-bold shadow-xs shrink-0 flex items-center gap-1 cursor-pointer transition-all"
                title={t('settings.exportAllPartiesExcelCsv')}
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>{t('settings.export')}</span>
              </button>

              {/* Import Parties CSV */}
              <input
                type="file"
                ref={importFileRef}
                accept=".csv"
                onChange={handleImportParties}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-bold shadow-xs shrink-0 flex items-center gap-1 cursor-pointer transition-all"
                title={t('settings.uploadImportPartiesExcelCsv')}
              >
                <Upload className="w-3.5 h-3.5 text-amber-700" />
                <span>{t('settings.import')}</span>
              </button>

              <button
                onClick={() => setShowAddPartyModal(true)}
                className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs shrink-0 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {t('settings.addParty')}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.shortCode')}</th>
                  <th className="p-3">{t('settings.partyNameDetails')}</th>
                  <th className="p-3 text-center">{t('settings.type')}</th>
                  <th className="p-3">{t('settings.mobileBankUpi')}</th>
                  <th className="p-3 text-right">{t('settings.creditTerms')}</th>
                  <th className="p-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan="6" className="text-center py-8 text-slate-400">{t('settings.loadingParties')}</td></tr>
                ) : filteredParties.length === 0 ? (
                  <tr><td colSpan="6" className="text-center py-8 text-slate-400">{t('settings.noPartiesFoundMatchingCriteria')}</td></tr>
                ) : (
                  filteredParties.map(p => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono font-black text-emerald-800 text-sm">{p.short_code}</td>
                      <td className="p-3 font-bold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>{p.name}</span>
                          {p.father_name && <span className="text-[10px] text-slate-500 font-normal">s/o {p.father_name}</span>}
                        </div>
                        {(p.address || p.city) && (
                          <span className="block text-[10px] font-normal text-slate-400">
                            {[p.address, p.city, p.state].filter(Boolean).join(', ')}
                          </span>
                        )}
                        {(p.gstin || p.pan) && (
                          <span className="block text-[9px] font-mono text-slate-400">
                            {p.gstin ? t('settings.gst', { gstin: p.gstin }) : t('settings.pan', { pan: p.pan })}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          p.type === 'Buyer' ? 'bg-blue-100 text-blue-800' : p.type === 'Agent' ? 'bg-purple-100 text-purple-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {p.type}
                        </span>
                      </td>
                      <td className="p-3 text-slate-700">
                        <div className="font-mono text-xs">{p.mobile || '—'}</div>
                        {(p.bank_name || p.account_no) && (
                          <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                            <span>🏦 {p.bank_name || t('settings.bank')}</span>
                            {p.account_no && <span>• ...{p.account_no.slice(-4)}</span>}
                          </div>
                        )}
                        {p.upi_id && (
                          <div className="text-[10px] font-mono text-emerald-700 font-bold">
                            ⚡ {p.upi_id}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="font-mono font-bold text-slate-900">₹{(p.credit_limit || 0).toLocaleString()}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {p.payment_terms_days ? t('settings.days', { payment_terms_days: p.payment_terms_days }) : t('settings.n15Days')} {t('settings.credit')}
                        </div>
                        {p.opening_balance > 0 && (
                          <div className="text-[9px] font-mono text-amber-700 font-bold">
                            {t('settings.op')}{p.opening_balance} ({p.balance_type || t('settings.dr')})
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEditParty(p)}
                          className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors border border-blue-200"
                          title={t('settings.editPartyDetailsBank')}
                        >
                          <Edit className="w-3 h-3" /> {t('common.edit')}
                        </button>
                        <button
                          onClick={() => handleDeleteParty(p.id, p.name)}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                          title={t('settings.deleteParty2')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 6: COMMODITY MASTER ================= */}
      {activeTab === 'COMMODITIES' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('settings.commodityMasterCatalog')}</h3>
              <p className="text-slate-500 text-[11px]">{t('settings.configuredProduceVarietiesTareWeights')}</p>
            </div>
            <button
              onClick={() => setShowAddCommodityModal(true)}
              className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {t('settings.addCommodity')}
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.commodityName')}</th>
                  <th className="p-3 text-center">{t('settings.category')}</th>
                  <th className="p-3">{t('settings.unitWtKg')}</th>
                  <th className="p-3 text-right">{t('settings.tareDeduction')}</th>
                  <th className="p-3 text-right">{t('settings.commission')}</th>
                  <th className="p-3 text-right">{t('settings.palledari')}</th>
                  <th className="p-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commodities.length === 0 ? (
                  <tr><td colSpan="7" className="text-center py-8 text-slate-400">{t('settings.noCommoditiesRegisteredYet')}</td></tr>
                ) : (
                  commodities.map(c => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-900">
                        {c.name_en || c.name}
                        {c.name_hi && <span className="block text-[10px] font-normal text-slate-500">{c.name_hi}</span>}
                      </td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700">
                          {c.category || t('settings.produce')}
                        </span>
                      </td>
                      <td className="p-3 font-mono">{c.default_unit || t('settings.box')} ({c.unit_weight_kg || 20} {t('settings.kg')}</td>
                      <td className="p-3 text-right font-mono">{c.tare_deduction_kg || 1.0} {t('settings.kg2')}</td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">{c.standard_commission_pct ?? firmRates.commissionPct}%</td>
                      <td className="p-3 text-right font-mono">₹{c.palledari_rate_per_unit ?? firmRates.unloadingPalledariPerUnit}</td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEditCommodity(c)}
                          className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors border border-blue-200"
                          title={t('settings.editCommodity')}
                        >
                          <Edit className="w-3 h-3" /> {t('common.edit')}
                        </button>
                        <button
                          onClick={() => handleDeleteCommodity(c.id, c.name_en || c.name)}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                          title={t('settings.deleteCommodity')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 7: STAFF & MUNSHI TEAM ================= */}
      {activeTab === 'TEAM' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{t('settings.agencyTeamMunshis')}</h3>
              <p className="text-slate-500 text-[11px]">{t('settings.staffMembersAuthorizedEnterTrade')}</p>
            </div>
            <button
              onClick={() => setShowAddMemberModal(true)}
              className="px-3.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl font-bold shadow-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {t('settings.addStaffMember')}
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.staffName')}</th>
                  <th className="p-3">{t('settings.roleResponsibilities')}</th>
                  <th className="p-3">{t('settings.mobilePhone2')}</th>
                  <th className="p-3">{t('settings.permissions')}</th>
                  <th className="p-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.length === 0 ? (
                  <tr><td colSpan="5" className="text-center py-8 text-slate-400">{t('settings.noStaffMembersFound')}</td></tr>
                ) : (
                  members.map(m => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-900">
                        {m.name}
                        {Number(m.pending_requests) > 0 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold">{t('settings.pinResetRequested')}</span>
                        )}
                        {Number(m.must_change_pin) === 1 && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[9px] font-bold">{t('settings.tempPinActive')}</span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-800">
                          {m.role_label || m.role}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-600">{m.phone || '—'}</td>
                      <td className="p-3 text-slate-500 text-[11px]">{m.permissions || t('settings.standardAccess')}</td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {canResetPins && m.id !== user?.id && m.role !== 'super_admin' && (
                          <button
                            onClick={() => setPinTarget(m)}
                            className="p-1 mr-1 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded"
                            title={t('settings.resetMemberPin')}
                            aria-label={t('settings.resetMemberPin')}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {m.role !== 'shop_admin' && (
                          <button
                            onClick={() => handleDeleteMember(m.id, m.name)}
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded"
                            title={t('settings.removeMember')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {pinTarget && (
            <ResetPinModal
              target={pinTarget}
              onReset={(data) => api.resetTeamMemberPin(pinTarget.id, data)}
              onClose={() => setPinTarget(null)}
              onDone={loadMembers}
            />
          )}
        </div>
      )}

      {/* ================= SUB-TAB 8: VARIETIES & QUALITY GRADES ================= */}
      {activeTab === 'VARIETIES' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex justify-between items-center flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                {t('settings.varietiesQualityGradesMaster')}
              </h3>
              <p className="text-slate-500 text-[11px]">
                {t('settings.configureProduceVarietyNamesE')}
              </p>
            </div>
            <button
              onClick={() => {
                setVarietyForm({ commodityName: commodities[0]?.name_en || commodities[0]?.name || 'Produce', name: '', nameHi: '', grade: 'Grade A', defaultRate: '' });
                setShowAddVarietyModal(true);
              }}
              className="px-3.5 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl font-bold shadow-xs flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> {t('settings.addVariety')}
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.varietyQualityName')}</th>
                  <th className="p-3">{t('settings.linkedCommodity')}</th>
                  <th className="p-3 text-center">{t('settings.grade')}</th>
                  <th className="p-3 text-right">{t('settings.defaultRate')}</th>
                  <th className="p-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {varieties.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="text-center py-10 text-slate-400">
                      <Sparkles className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      {t('settings.noProduceVarietiesRegisteredYet')}
                    </td>
                  </tr>
                ) : (
                  varieties.map(v => (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-900">
                        {v.name}
                        {v.name_hi && <span className="block text-[10px] font-normal text-slate-500">{v.name_hi}</span>}
                      </td>
                      <td className="p-3 text-slate-700 font-medium">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-800">
                          {v.commodity_name || t('settings.allCommodities')}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                          {v.grade || t('settings.standard')}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-emerald-700">
                        {v.default_rate ? `₹${Number(v.default_rate).toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => handleOpenEditVariety(v)}
                          className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors border border-blue-200"
                          title={t('settings.editVariety')}
                        >
                          <Edit className="w-3 h-3" /> {t('common.edit')}
                        </button>
                        <button
                          onClick={() => handleDeleteVariety(v.id, v.name)}
                          className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                          title={t('settings.deleteVariety')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 9: MANDI EXPENSE HEADS ================= */}
      {activeTab === 'EXPENSES' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex justify-between items-center flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                {t('settings.mandiExpenseHeadsDeductions')}
              </h3>
              <p className="text-slate-500 text-[11px]">
                {t('settings.configureStandardApmcChargesPalledari')}
              </p>
            </div>
            <button
              onClick={() => {
                setExpenseForm({ name: '', hindiName: '', target: 'farmer', type: 'per_unit', defaultAmount: '', isMandatory: false });
                setShowAddExpenseModal(true);
              }}
              className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> {t('settings.addExpenseHead')}
            </button>
          </div>

          {/* Filter Bar */}
          <div className="flex items-center gap-2 pt-1 border-b border-slate-100 pb-2">
            <span className="text-slate-400 font-bold uppercase text-[10px]">{t('settings.filterTarget')}</span>
            {[
              { id: 'ALL', label: t('settings.allExpenses') },
              { id: 'farmer', label: t('settings.farmerDeductions') },
              { id: 'buyer', label: t('settings.buyerCharges') }
            ].map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setExpenseTargetFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  expenseTargetFilter === f.id
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.expenseHead')}</th>
                  <th className="p-3 text-center">{t('settings.appliedTarget')}</th>
                  <th className="p-3 text-center">{t('settings.calculationType')}</th>
                  <th className="p-3 text-right">{t('settings.defaultAmountRate')}</th>
                  <th className="p-3 text-center">{t('settings.mandatory')}</th>
                  <th className="p-3 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenseHeads.filter(e => expenseTargetFilter === 'ALL' || e.target === expenseTargetFilter).length === 0 ? (
                  <tr>
                    <td colSpan="6" className="text-center py-10 text-slate-400">
                      <Receipt className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      {t('settings.noExpenseHeadsConfiguredFilter')}
                    </td>
                  </tr>
                ) : (
                  expenseHeads
                    .filter(e => expenseTargetFilter === 'ALL' || e.target === expenseTargetFilter)
                    .map(exp => (
                      <tr key={exp.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-900">
                          {exp.name}
                          {exp.hindi_name && <span className="block text-[10px] font-normal text-slate-500">{exp.hindi_name}</span>}
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            exp.target === 'farmer'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            {exp.target === 'farmer' ? t('settings.farmerInward') : t('settings.buyerSales')}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700">
                            {exp.type === 'per_unit' && t('settings.unit')}
                            {exp.type === 'percentage' && t('settings.gross')}
                            {exp.type === 'fixed' && t('settings.flatFixed')}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">
                          {exp.type === 'percentage' ? `${exp.default_amount}%` : `₹${exp.default_amount}`}
                        </td>
                        <td className="p-3 text-center">
                          {exp.is_mandatory ? (
                            <span className="text-emerald-700 font-bold text-[10px] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              {t('settings.mandatory')}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">{t('settings.optional')}</span>
                          )}
                        </td>
                        <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => handleOpenEditExpense(exp)}
                            className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors border border-blue-200"
                            title={t('settings.editExpense')}
                          >
                            <Edit className="w-3 h-3" /> {t('common.edit')}
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(exp.id, exp.name)}
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                            title={t('settings.deleteExpense')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 10: SUBSCRIPTION PLANS & BUY PLAN ================= */}
      {activeTab === 'PLANS' && (
        <div className="space-y-6">
          {/* Active Plan Header Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
            <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 mb-2">
                  <Crown className="w-3.5 h-3.5" /> {t('settings.currentActivePlan')}
                </span>
                <h2 className="text-2xl font-black tracking-tight flex items-center gap-2 flex-wrap">
                  {t(`plans.${currentPlanId.toLowerCase()}`).toUpperCase()} {t('settings.tier')}
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                    ['grace', 'expired', 'trial_ended'].includes(planState?.state)
                      ? 'text-rose-300 bg-rose-500/10 border-rose-500/30'
                      : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                  }`}>
                    {t(`planState.${planState?.state || 'active'}`)}
                    {planState?.validUntil && planState?.state !== 'free' ? ` · ${t('planState.validTill', { date: planState.validUntil.split('-').reverse().join('-') })}` : ''}
                  </span>
                </h2>
                <p className="text-slate-300 text-xs mt-1 max-w-xl">
                  {tenant?.firm_name} {t('settings.operating')} {t(`plans.${currentPlanId.toLowerCase()}`)} {t('settings.tierUpgradeUnlockUnlimitedConsignments')}
                </p>
              </div>

              {/* Billing Cycle Toggle */}
              <div className="bg-white/10 p-1.5 rounded-2xl flex items-center gap-1 border border-white/10 shrink-0 self-start md:self-auto">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    billingCycle === 'monthly'
                      ? 'bg-white text-slate-950 shadow-md'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  {t('settings.monthly')}
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('annual')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    billingCycle === 'annual'
                      ? 'bg-emerald-500 text-white shadow-md'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  {t('settings.annual')}
                  <span className="bg-amber-400 text-slate-900 text-[9px] font-black px-1.5 py-0.5 rounded-full uppercase">
                    {t('settings.savePct', { pct: annualSavingPct() })}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* This month's gaadi entries and user logins against the plan's limits */}
          <PlanUsageMeter usage={planUsage} />

          {/* 4 Tier Plan Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {SUBSCRIPTION_PLANS.map(plan => {
              // A trial is not a bought plan: every card stays buyable during the trial
              const isCurrent = currentPlanId === plan.id && planState?.state !== 'trial';
              const price = billingCycle === 'annual' ? plan.priceAnnual : plan.priceMonthly;
              const period = billingCycle === 'annual' ? '/year' : '/month';

              return (
                <div
                  key={plan.id}
                  className={`relative rounded-3xl p-5 flex flex-col justify-between transition-all duration-200 ${
                    plan.popular
                      ? 'bg-white border-2 border-emerald-500 shadow-xl ring-2 ring-emerald-500/20'
                      : 'bg-white border border-slate-200 shadow-sm hover:shadow-md'
                  }`}
                >
                  {plan.popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-emerald-600 text-white text-[10px] font-black uppercase px-3 py-0.5 rounded-full shadow-sm tracking-wider">
                      {t('settings.mostPopular2')}
                    </div>
                  )}

                  <div>
                    {/* Header */}
                    <div className="flex items-center justify-between gap-1 mb-2">
                      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${
                        plan.id === 'Pro'
                          ? 'bg-emerald-100 text-emerald-800'
                          : plan.id === 'Enterprise'
                          ? 'bg-purple-100 text-purple-800'
                          : plan.id === 'Starter'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {plan.tag}
                      </span>
                    </div>

                    <h3 className="font-black text-slate-900 text-base">{plan.name}</h3>

                    {/* Price */}
                    <div className="mt-3 mb-4">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-black text-slate-900 tracking-tight">
                          ₹{price.toLocaleString('en-IN')}
                        </span>
                        <span className="text-slate-400 text-xs font-medium">{period}</span>
                      </div>
                      {price > 0 && (
                        <p className="text-[10px] text-slate-400 font-medium">{t('settings.plusGst', { pct: GST_PCT })}</p>
                      )}
                      {billingCycle === 'annual' && plan.priceMonthly > 0 && (
                        <p className="text-[10px] text-emerald-600 font-bold mt-0.5">
                          {t('settings.equivalent')}{Math.round(price / 12).toLocaleString('en-IN')}{t('settings.mo2MonthsFree')}
                        </p>
                      )}
                    </div>

                    {/* Features List */}
                    <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                      {plan.features.map((feat, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="text-slate-600 font-medium leading-tight text-[11px]">{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Action Button */}
                  <div className="pt-5 mt-4 border-t border-slate-100">
                    {isCurrent ? (
                      <button
                        type="button"
                        disabled
                        className="w-full py-2.5 rounded-xl font-bold text-xs bg-slate-100 text-slate-500 cursor-default flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle className="w-4 h-4 text-emerald-600" /> {t('settings.currentPlan')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenBuyPlan(plan)}
                        className={`w-full py-2.5 rounded-xl font-bold text-xs transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5 ${
                          plan.popular
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : plan.id === 'Enterprise'
                            ? 'bg-purple-700 hover:bg-purple-800 text-white'
                            : 'bg-slate-900 hover:bg-slate-800 text-white'
                        }`}
                      >
                        <Crown className="w-3.5 h-3.5" /> {t('settings.buyPlan')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Payment History */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 text-xs space-y-3">
            <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-700" /> {t('settings.paymentHistory')}
            </h3>
            {paymentHistory.length === 0 ? (
              <p className="text-slate-500">{t('settings.noPaymentsYet')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3 font-black">{t('settings.phDate')}</th>
                      <th className="py-2 pr-3 font-black">{t('settings.phPlan')}</th>
                      <th className="py-2 pr-3 font-black text-right">{t('settings.phAmount')}</th>
                      <th className="py-2 pr-3 font-black">{t('settings.phStatus')}</th>
                      <th className="py-2 font-black">{t('settings.phInvoice')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentHistory.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-600">
                          {formatPaymentDate(p.paidAt || p.createdAt)}
                        </td>
                        <td className="py-2 pr-3 font-bold text-slate-800 whitespace-nowrap">
                          {p.plan} · {t(p.billingCycle === 'annual' ? 'settings.annual' : 'settings.monthly')}
                          {p.testMode && <span className="ml-1.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{t('settings.testBadge')}</span>}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono font-bold">₹{Number(p.amount).toLocaleString('en-IN')}</td>
                        <td className="py-2 pr-3">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                            p.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : p.status === 'failed' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {t(`settings.payStatus_${['paid', 'failed'].includes(p.status) ? p.status : 'created'}`)}
                          </span>
                        </td>
                        <td className="py-2 font-mono text-slate-600">{p.invoiceNo || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 11: AUDIT LOGS ================= */}
      {activeTab === 'AUDIT_LOGS' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-xs space-y-4 p-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-700" />
                {t('settings.auditLogsActivityTrail')}
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                {t('settings.trackWhoMadeWhatEntry')}
              </p>
            </div>
            <button
              type="button"
              onClick={loadAuditLogs}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAuditLogs ? 'animate-spin' : ''}`} />
              {t('settings.refreshLogs')}
            </button>
          </div>

          {/* Filters Bar */}
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="font-bold text-slate-700 block mb-1 text-[11px]">{t('settings.date')}</label>
              <input
                type="date"
                value={auditFromDate}
                onChange={(e) => setAuditFromDate(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1 text-[11px]">{t('settings.date2')}</label>
              <input
                type="date"
                value={auditToDate}
                onChange={(e) => setAuditToDate(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1 text-[11px]">{t('settings.filterAction')}</label>
              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              >
                <option value="">{t('settings.allActions')}</option>
                <option value="CREATE_ARRIVAL">{t('settings.createArrival')}</option>
                <option value="CREATE_SPLIT_SALE">{t('settings.createSplitSale')}</option>
                <option value="QUICK_TRADE">{t('settings.quickTrade')}</option>
                <option value="ADD_PARTY">{t('settings.addParty2')}</option>
                <option value="UPDATE_PARTY">{t('settings.updateParty')}</option>
                <option value="DELETE_PARTY">{t('settings.deleteParty3')}</option>
                <option value="IMPORT_PARTIES">{t('settings.importParties')}</option>
                <option value="UPDATE_OPENING_CASH">{t('settings.updateOpeningCash')}</option>
                <option value="PAYMENT_RECEIVED">{t('settings.paymentReceived')}</option>
                <option value="CASH_RECEIPT">{t('settings.cashReceipt')}</option>
                <option value="CASH_PAYMENT">{t('settings.cashPayment')}</option>
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1 text-[11px]">{t('settings.filterStaffMunshi')}</label>
              <select
                value={auditUserId}
                onChange={(e) => setAuditUserId(e.target.value)}
                className="w-full p-2 bg-white border border-slate-300 rounded-lg text-xs font-medium"
              >
                <option value="">{t('settings.allStaffMembers')}</option>
                {members.map(m => (
                  <option key={m.id} value={m.id}>{m.name} ({m.role})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1 text-[11px]">{t('settings.searchDetails')}</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('settings.lotPartyVehicle')}
                  value={auditSearchText}
                  onChange={(e) => setAuditSearchText(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                />
              </div>
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
            <span>
              {t('settings.showing')} <b className="text-slate-900">{auditLogs.filter(l => !auditSearchText || l.details?.toLowerCase().includes(auditSearchText.toLowerCase()) || l.user_name?.toLowerCase().includes(auditSearchText.toLowerCase())).length}</b> {t('settings.auditRecords')}
            </span>
            {(auditActionFilter || auditFromDate || auditToDate || auditUserId || auditSearchText) && (
              <button
                type="button"
                onClick={() => {
                  setAuditActionFilter('');
                  setAuditFromDate('');
                  setAuditToDate('');
                  setAuditUserId('');
                  setAuditSearchText('');
                }}
                className="text-rose-600 font-bold hover:underline cursor-pointer"
              >
                {t('settings.resetFilters')}
              </button>
            )}
          </div>

          {/* Audit Logs Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase text-[10px]">
                <tr>
                  <th className="p-3">{t('settings.timestamp')}</th>
                  <th className="p-3">{t('settings.userRole')}</th>
                  <th className="p-3">{t('settings.action')}</th>
                  <th className="p-3">{t('settings.targetEntity')}</th>
                  <th className="p-3">{t('settings.details')}</th>
                  <th className="p-3 text-right">{t('settings.ipAddress')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingAuditLogs ? (
                  <tr><td colSpan="6" className="text-center py-10 text-slate-400">{t('settings.loadingAuditRecords')}</td></tr>
                ) : auditLogs.length === 0 ? (
                  <tr><td colSpan="6" className="text-center py-10 text-slate-400">{t('settings.noAuditActivityRecordedSelected')}</td></tr>
                ) : (
                  auditLogs
                    .filter(l => !auditSearchText || l.details?.toLowerCase().includes(auditSearchText.toLowerCase()) || l.user_name?.toLowerCase().includes(auditSearchText.toLowerCase()) || l.entity_id?.toLowerCase().includes(auditSearchText.toLowerCase()))
                    .map(log => {
                      const getActionBadge = (act) => {
                        if (act?.includes('CREATE') || act?.includes('QUICK_TRADE') || act === 'CASH_RECEIPT' || act === 'PAYMENT_RECEIVED') {
                          return 'bg-emerald-100 text-emerald-800 border-emerald-200';
                        }
                        if (act?.includes('UPDATE')) {
                          return 'bg-amber-100 text-amber-800 border-amber-200';
                        }
                        if (act?.includes('DELETE')) {
                          return 'bg-rose-100 text-rose-800 border-rose-200';
                        }
                        if (act?.includes('IMPORT')) {
                          return 'bg-purple-100 text-purple-800 border-purple-200';
                        }
                        return 'bg-blue-100 text-blue-800 border-blue-200';
                      };

                      return (
                        <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                          <td className="p-3 text-[11px] font-mono text-slate-600 whitespace-nowrap">
                            {new Date(log.created_at).toLocaleString('en-IN', {
                              day: '2-digit', month: 'short', year: 'numeric',
                              hour: '2-digit', minute: '2-digit', second: '2-digit'
                            })}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-900">{log.user_name || t('settings.systemAdmin')}</div>
                            <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {log.user_role || t('settings.staff')}
                            </span>
                          </td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold border ${getActionBadge(log.action)}`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="p-3 font-mono text-[11px] text-slate-600">
                            <span className="font-bold capitalize text-slate-800">{log.entity_type}</span>
                            {log.entity_id && <span className="text-slate-400 block text-[10px]">{log.entity_id}</span>}
                          </td>
                          <td className="p-3 text-[11px] text-slate-700 max-w-md font-medium">
                            {log.details || '—'}
                          </td>
                          <td className="p-3 text-right font-mono text-[10px] text-slate-400 whitespace-nowrap">
                            {log.ip_address || '127.0.0.1'}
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

      {/* ================= SUB-TAB 12: WORKSPACE & ONBOARDING ================= */}
      {activeTab === 'WORKSPACE' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6 text-xs">
          <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span>{workspaceConfig?.icon || '🏢'}</span>
                <span>{t('settings.workspacePersonalizationBusinessFlow')}</span>
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                {t('settings.configureMandiBusinessTypeSystem')}
              </p>
            </div>
            {user?.role === 'super_admin' ? (
              <button
                type="button"
                onClick={() => setIsOnboardingModalOpen(true)}
                className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer w-fit"
                title={t('settings.superAdminUpdateMandiBusiness')}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('settings.changeBusinessType')}</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl border border-slate-200">
                <span>🔒</span>
                <span>{t('settings.managedSuperAdmin')}</span>
              </div>
            )}
          </div>

          {/* Current Active Mode Card */}
          <div className="p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <span className="text-4xl p-2.5 bg-white rounded-2xl border border-emerald-200 shadow-xs">
                {workspaceConfig?.icon || '🏢'}
              </span>
              <div>
                <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wider">{t('settings.currentActiveFlow')}</span>
                <h4 className="text-base font-black text-slate-900 leading-tight">
                  {workspaceTitle}
                </h4>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <div className="bg-white px-3 py-1.5 rounded-xl border border-emerald-200 shadow-2xs">
                <span className="text-[10px] text-slate-400 block font-bold">{t('settings.defaultUnit3')}</span>
                <span className="font-bold text-slate-800">{unitLabel(workspaceConfig?.defaultUnit || 'Box (20kg)', t)}</span>
              </div>
              <div className="bg-white px-3 py-1.5 rounded-xl border border-emerald-200 shadow-2xs">
                <span className="text-[10px] text-slate-400 block font-bold">{t('settings.primaryScreen')}</span>
                <span className="font-bold text-slate-800">{t(PRIMARY_FLOW_KEYS[workspaceConfig?.primaryFlow] || 'common.quick_trade')}</span>
              </div>
            </div>
          </div>

          {/* Feature Matrix / Active Toggles Display */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              {t('settings.activeFeaturesWorkspace')}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div className={`p-4 rounded-xl border ${workspaceConfig?.showCrates !== false ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-black text-sm flex items-center gap-1.5">
                  <span>📦</span> {t('settings.crateLedger')}
                </div>
                <div className="text-[11px] mt-1 font-medium">
                  {workspaceConfig?.showCrates !== false ? t('settings.enabledInwardQuicktradeBahikhata') : t('settings.hiddenNotApplicable')}
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${workspaceConfig?.showChambers ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-black text-sm flex items-center gap-1.5">
                  <span>❄️</span> {t('settings.ripeningChambers')}
                </div>
                <div className="text-[11px] mt-1 font-medium">
                  {workspaceConfig?.showChambers ? t('settings.enabledColdStorageLotAllocation') : t('settings.hiddenDirectTradeOnly')}
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${workspaceConfig?.showDriverFreight !== false ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-black text-sm flex items-center gap-1.5">
                  <span>🚚</span> {t('settings.driverFreightHead')}
                </div>
                <div className="text-[11px] mt-1 font-medium">
                  {workspaceConfig?.showDriverFreight !== false ? t('settings.enabledTransportDriverLedger') : t('settings.hidden')}
                </div>
              </div>

              <div className={`p-4 rounded-xl border ${workspaceConfig?.showAgent !== false ? 'border-emerald-300 bg-emerald-50/40 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-black text-sm flex items-center gap-1.5">
                  <span>🤝</span> {t('settings.brokerAgent')}
                </div>
                <div className="text-[11px] mt-1 font-medium">
                  {workspaceConfig?.showAgent !== false ? t('settings.enabledAgentBrokerage') : t('settings.hidden')}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 1: ADD PARTY ================= */}
      {showAddPartyModal && (
        <Modal onClose={() => setShowAddPartyModal(false)} className="rounded-3xl max-w-xl p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">{t('settings.addNewPartyMaster')}</h3>
              <p className="text-[11px] text-slate-500">{t('settings.configureBuyerFarmerProfileBank')}</p>
            </div>
            <button onClick={() => setShowAddPartyModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          {/* Modal Internal Tabs */}
          <div className="flex border-b border-slate-200 gap-1 pb-1 text-xs font-bold">
            {[
              { id: 'BASIC', label: t('settings.partyTab_BASIC') },
              { id: 'BANK', label: t('settings.partyTab_BANK') },
              { id: 'TAX', label: t('settings.partyTab_TAX') }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPartyModalTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                    partyModalTab === tab.id
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAddPartySubmit} className="space-y-3.5 text-xs">
            {/* TAB 1: BASIC & CONTACT */}
            {partyModalTab === 'BASIC' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.shortCode2')}</label>
                    <input
                      type="text"
                      required
                      placeholder={t('settings.eGAgw')}
                      value={partyForm.shortCode}
                      onChange={(e) => setPartyForm({ ...partyForm, shortCode: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase font-black text-emerald-800 focus:ring-2 focus:ring-emerald-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.type2')}</label>
                    <select
                      value={partyForm.type}
                      onChange={(e) => setPartyForm({ ...partyForm, type: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                    >
                      <option value="Buyer">{t('settings.buyer')}</option>
                      <option value="Farmer">{t('settings.farmer')}</option>
                      <option value="Agent">{t('settings.agent')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.fullLegalTradeName')}</label>
                  <input
                    type="text"
                    required
                    placeholder={t('settings.eGAggarwalWholesaleMart')}
                    value={partyForm.name}
                    onChange={(e) => setPartyForm({ ...partyForm, name: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.proprietorFatherSName')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.eGRameshAggarwal')}
                      value={partyForm.fatherName}
                      onChange={(e) => setPartyForm({ ...partyForm, fatherName: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.primaryMobilePhone')}</label>
                    <input
                      type="tel"
                      required
                      placeholder="+91 98..."
                      value={partyForm.mobile}
                      onChange={(e) => setPartyForm({ ...partyForm, mobile: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.alternatePhoneWhatsapp')}</label>
                  <input
                    type="tel"
                    placeholder={t('settings.optionalAlternateMobile')}
                    value={partyForm.alternateMobile}
                    onChange={(e) => setPartyForm({ ...partyForm, alternateMobile: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: BANK & UPI */}
            {partyModalTab === 'BANK' && (
              <div className="space-y-3">
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 text-[11px]">
                  {t('settings.usedDirectRtgsNeftOnline')}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.accountHolderName')}</label>
                  <input
                    type="text"
                    placeholder={t('settings.perBankPassbook')}
                    value={partyForm.accountHolder}
                    onChange={(e) => setPartyForm({ ...partyForm, accountHolder: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-bold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.bankName')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.eGStateBankIndia2')}
                      value={partyForm.bankName}
                      onChange={(e) => setPartyForm({ ...partyForm, bankName: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.accountNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.bankAccountNumber')}
                      value={partyForm.accountNo}
                      onChange={(e) => setPartyForm({ ...partyForm, accountNo: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.ifscCode')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.eGSbin0001234')}
                      value={partyForm.ifsc}
                      onChange={(e) => setPartyForm({ ...partyForm, ifsc: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.upiIdVpa')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.partyUpi')}
                      value={partyForm.upiId}
                      onChange={(e) => setPartyForm({ ...partyForm, upiId: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono text-emerald-800 font-bold"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: TAX, ADDRESS & CREDIT */}
            {partyModalTab === 'TAX' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.panNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.abcde1234f')}
                      value={partyForm.pan}
                      onChange={(e) => setPartyForm({ ...partyForm, pan: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.gstinNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.n07aaaaa0000a1z5')}
                      value={partyForm.gstin}
                      onChange={(e) => setPartyForm({ ...partyForm, gstin: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.addressMandiShopNo')}</label>
                  <input
                    type="text"
                    placeholder={t('settings.shop14NewSubziMandi')}
                    value={partyForm.address}
                    onChange={(e) => setPartyForm({ ...partyForm, address: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.cityDistrict')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.delhiShimla')}
                      value={partyForm.city}
                      onChange={(e) => setPartyForm({ ...partyForm, city: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.state')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.delhiHp')}
                      value={partyForm.state}
                      onChange={(e) => setPartyForm({ ...partyForm, state: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.pinCode')}</label>
                    <input
                      type="text"
                      placeholder="110033"
                      value={partyForm.pincode}
                      onChange={(e) => setPartyForm({ ...partyForm, pincode: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.creditLimit')}</label>
                    <input
                      type="number"
                      value={partyForm.creditLimit}
                      onChange={(e) => setPartyForm({ ...partyForm, creditLimit: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.openingBalance')}</label>
                    <input
                      type="number"
                      value={partyForm.openingBalance}
                      onChange={(e) => setPartyForm({ ...partyForm, openingBalance: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.balanceType')}</label>
                    <select
                      value={partyForm.balanceType}
                      onChange={(e) => setPartyForm({ ...partyForm, balanceType: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white"
                    >
                      <option value="Dr">{t('settings.dr2')}</option>
                      <option value="Cr">{t('settings.cr')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.paymentCreditTerms')}</label>
                  <input
                    type="number"
                    value={partyForm.paymentTermsDays}
                    onChange={(e) => setPartyForm({ ...partyForm, paymentTermsDays: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                  <span className="text-[10px] text-slate-400">{t('settings.standardApmcCreditCycle15')}</span>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-3 border-t">
              <button 
                type="submit" 
                className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" /> {t('settings.savePartyCode')}
              </button>
              <button 
                type="button" 
                onClick={() => setShowAddPartyModal(false)} 
                className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL 1B: EDIT PARTY ================= */}
      {showEditPartyModal && (
        <Modal onClose={() => setShowEditPartyModal(false)} className="rounded-3xl max-w-xl p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">{t('settings.editPartyDetails')}</h3>
              <p className="text-[11px] text-slate-500 font-mono">{t('settings.code')} {editPartyForm.shortCode} {t('settings.id')} {editPartyForm.id}</p>
            </div>
            <button onClick={() => setShowEditPartyModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          {/* Modal Internal Tabs */}
          <div className="flex border-b border-slate-200 gap-1 pb-1 text-xs font-bold">
            {[
              { id: 'BASIC', label: t('settings.partyTab_BASIC') },
              { id: 'BANK', label: t('settings.partyTab_BANK') },
              { id: 'TAX', label: t('settings.partyTab_TAX') }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEditPartyModalTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                    editPartyModalTab === tab.id
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSaveEditParty} className="space-y-3.5 text-xs">
            {/* TAB 1: BASIC & CONTACT */}
            {editPartyModalTab === 'BASIC' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.shortCode2')}</label>
                    <input
                      type="text"
                      required
                      value={editPartyForm.shortCode}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, shortCode: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase font-black text-blue-900 focus:ring-2 focus:ring-blue-600 outline-none"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.type2')}</label>
                    <select
                      value={editPartyForm.type}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, type: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-blue-600 outline-none"
                    >
                      <option value="Buyer">{t('settings.buyer')}</option>
                      <option value="Farmer">{t('settings.farmer')}</option>
                      <option value="Agent">{t('settings.agent')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.fullLegalTradeName')}</label>
                  <input
                    type="text"
                    required
                    value={editPartyForm.name}
                    onChange={(e) => setEditPartyForm({ ...editPartyForm, name: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-blue-600 outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.proprietorFatherSName')}</label>
                    <input
                      type="text"
                      value={editPartyForm.fatherName}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, fatherName: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.primaryMobilePhone')}</label>
                    <input
                      type="tel"
                      required
                      value={editPartyForm.mobile}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, mobile: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-blue-600 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.alternatePhoneWhatsapp')}</label>
                  <input
                    type="tel"
                    value={editPartyForm.alternateMobile}
                    onChange={(e) => setEditPartyForm({ ...editPartyForm, alternateMobile: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: BANK & UPI */}
            {editPartyModalTab === 'BANK' && (
              <div className="space-y-3">
                <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 text-blue-900 text-[11px]">
                  {t('settings.bankingInformationFarmerRtgsNeft')}
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.accountHolderName')}</label>
                  <input
                    type="text"
                    placeholder={t('settings.accountHolderName2')}
                    value={editPartyForm.accountHolder}
                    onChange={(e) => setEditPartyForm({ ...editPartyForm, accountHolder: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-bold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.bankName')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.eGStateBankIndia')}
                      value={editPartyForm.bankName}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, bankName: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.accountNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.accountNumber')}
                      value={editPartyForm.accountNo}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, accountNo: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.ifscCode')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.eGSbin0001234')}
                      value={editPartyForm.ifsc}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, ifsc: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.upiIdVpa')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.partyUpi')}
                      value={editPartyForm.upiId}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, upiId: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono text-blue-900 font-bold"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: TAX, ADDRESS & CREDIT */}
            {editPartyModalTab === 'TAX' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.panNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.abcde1234f')}
                      value={editPartyForm.pan}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, pan: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.gstinNumber')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.n07aaaaa0000a1z5')}
                      value={editPartyForm.gstin}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, gstin: e.target.value.toUpperCase() })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl font-mono uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.addressMandiShopNo')}</label>
                  <input
                    type="text"
                    placeholder={t('settings.shop14MandiYard')}
                    value={editPartyForm.address}
                    onChange={(e) => setEditPartyForm({ ...editPartyForm, address: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.cityDistrict')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.city')}
                      value={editPartyForm.city}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, city: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.state')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.state')}
                      value={editPartyForm.state}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, state: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.pinCode')}</label>
                    <input
                      type="text"
                      placeholder={t('settings.pin')}
                      value={editPartyForm.pincode}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, pincode: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.creditLimit')}</label>
                    <input
                      type="number"
                      value={editPartyForm.creditLimit}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, creditLimit: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.openingBalance')}</label>
                    <input
                      type="number"
                      value={editPartyForm.openingBalance}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, openingBalance: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">{t('settings.balanceType')}</label>
                    <select
                      value={editPartyForm.balanceType}
                      onChange={(e) => setEditPartyForm({ ...editPartyForm, balanceType: e.target.value })}
                      className="w-full p-2 border border-slate-300 rounded-xl font-bold bg-white"
                    >
                      <option value="Dr">{t('settings.drReceivable')}</option>
                      <option value="Cr">{t('settings.crPayable')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">{t('settings.paymentCreditTermsDays')}</label>
                  <input
                    type="number"
                    value={editPartyForm.paymentTermsDays}
                    onChange={(e) => setEditPartyForm({ ...editPartyForm, paymentTermsDays: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-3 border-t">
              <button 
                type="submit" 
                className="flex-1 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl font-bold shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" /> {t('settings.updatePartyDetails')}
              </button>
              <button 
                type="button" 
                onClick={() => setShowEditPartyModal(false)} 
                className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                {t('settings.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL 2: ADD COMMODITY ================= */}
      {showAddCommodityModal && (
        <Modal onClose={() => setShowAddCommodityModal(false)} className="rounded-3xl max-w-sm p-5 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="font-bold text-slate-900 text-sm">{t('settings.addCommodity')}</h3>
            <button onClick={() => setShowAddCommodityModal(false)} className="text-slate-400">✕</button>
          </div>
          <form onSubmit={handleAddCommoditySubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.commodityNameEnglish')}</label>
              <input
                type="text"
                required
                placeholder={t('settings.eGAppleRoyalDelicious')}
                value={commodityForm.nameEn}
                onChange={(e) => setCommodityForm({ ...commodityForm, nameEn: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName2')}</label>
                <input
                  type="text"
                  placeholder={HINDI_NAME_EXAMPLES.commodity}
                  value={commodityForm.nameHi}
                  onChange={(e) => setCommodityForm({ ...commodityForm, nameHi: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.category')}</label>
                <select
                  value={commodityForm.category}
                  onChange={(e) => setCommodityForm({ ...commodityForm, category: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-bold"
                >
                  <option value="Fruit">{t('settings.fruit')}</option>
                  <option value="Vegetable">{t('settings.vegetable')}</option>
                  <option value="Grain">{t('settings.grain')}</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.defaultUnit')}</label>
                <input
                  type="text"
                  value={commodityForm.defaultUnit}
                  onChange={(e) => setCommodityForm({ ...commodityForm, defaultUnit: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.unitWeightKg')}</label>
                <input
                  type="number"
                  value={commodityForm.unitWeightKg}
                  onChange={(e) => setCommodityForm({ ...commodityForm, unitWeightKg: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold cursor-pointer">
                {t('settings.saveCommodity')}
              </button>
              <button type="button" onClick={() => setShowAddCommodityModal(false)} className="px-4 py-2.5 border rounded-xl cursor-pointer">
                {t('settings.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL 2B: EDIT COMMODITY CONFIGURATION ================= */}
      {showEditCommodityModal && (
        <Modal onClose={() => setShowEditCommodityModal(false)} className="rounded-3xl max-w-md p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">{t('settings.editCommodityConfiguration')}</h3>
              <p className="text-[11px] text-slate-500 font-mono">{t('settings.id2')} {editCommodityForm.id}</p>
            </div>
            <button onClick={() => setShowEditCommodityModal(false)} className="text-slate-400 hover:text-slate-700 text-lg p-1 cursor-pointer">✕</button>
          </div>
          <form onSubmit={handleSaveEditCommodity} className="space-y-3.5 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.commodityNameEnglish')}</label>
              <input
                type="text"
                required
                value={editCommodityForm.nameEn}
                onChange={(e) => setEditCommodityForm({ ...editCommodityForm, nameEn: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName2')}</label>
                <input
                  type="text"
                  value={editCommodityForm.nameHi}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, nameHi: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.category')}</label>
                <select
                  value={editCommodityForm.category}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, category: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                >
                  <option value="Fruit">{t('settings.fruit')}</option>
                  <option value="Vegetable">{t('settings.vegetable')}</option>
                  <option value="Grain">{t('settings.grain')}</option>
                  <option value="Exotic">{t('settings.exoticProduce')}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.defaultUnit2')}</label>
                <input
                  type="text"
                  value={editCommodityForm.defaultUnit}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, defaultUnit: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.unitWeightKg')}</label>
                <input
                  type="number"
                  step="0.1"
                  value={editCommodityForm.unitWeightKg}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, unitWeightKg: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.tareWtKg')}</label>
                <input
                  type="number"
                  step="0.1"
                  value={editCommodityForm.tareDeductionKg}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, tareDeductionKg: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.commission')}</label>
                <input
                  type="number"
                  step="0.1"
                  value={editCommodityForm.standardCommissionPct}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, standardCommissionPct: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold text-emerald-700 focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.palledari')}</label>
                <input
                  type="number"
                  step="1"
                  value={editCommodityForm.palledariRatePerUnit}
                  onChange={(e) => setEditCommodityForm({ ...editCommodityForm, palledariRatePerUnit: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="commodityActive"
                checked={editCommodityForm.active === 1 || editCommodityForm.active === true}
                onChange={(e) => setEditCommodityForm({ ...editCommodityForm, active: e.target.checked ? 1 : 0 })}
                className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
              />
              <label htmlFor="commodityActive" className="text-xs font-bold text-slate-700 cursor-pointer">
                {t('settings.activeProduceTradingAuctions')}
              </label>
            </div>

            <div className="flex gap-2 pt-3 border-t">
              <button 
                type="submit" 
                className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Save className="w-4 h-4" /> {t('settings.updateCommodityConfiguration')}
              </button>
              <button 
                type="button" 
                onClick={() => setShowEditCommodityModal(false)} 
                className="px-4 py-2.5 border border-slate-300 hover:bg-slate-50 rounded-xl font-bold text-slate-600 cursor-pointer"
              >
                {t('settings.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL 3: ADD STAFF ================= */}
      {showAddMemberModal && (
        <Modal onClose={() => setShowAddMemberModal(false)} className="rounded-3xl max-w-sm p-5 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="font-bold text-slate-900 text-sm">{t('settings.addStaffMunshi')}</h3>
            <button onClick={() => setShowAddMemberModal(false)} className="text-slate-400">✕</button>
          </div>
          <form onSubmit={handleAddMemberSubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.fullName')}</label>
              <input
                type="text"
                required
                placeholder={t('settings.eGRadheShyam')}
                value={memberForm.name}
                onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.role')}</label>
              <select
                value={memberForm.role}
                onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              >
                <option value="Munshi (Data Entry)">{t('settings.munshiDataEntryArrivalsSales')}</option>
                <option value="Accountant (Cashier)">{t('settings.accountantCashierLedgersCash')}</option>
                <option value="Shop Admin">{t('settings.shopAdminPartnerFullAccess')}</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.mobilePhone')}</label>
                <input
                  type="tel"
                  required
                  placeholder="+91 98..."
                  value={memberForm.mobile}
                  onChange={(e) => setMemberForm({ ...memberForm, mobile: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.n4DigitPin')}</label>
                <input
                  type="password"
                  required
                  maxLength={4}
                  value={memberForm.pin}
                  onChange={(e) => setMemberForm({ ...memberForm, pin: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono text-center font-bold"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl font-bold">
                {t('settings.confirmAddStaff')}
              </button>
              <button type="button" onClick={() => setShowAddMemberModal(false)} className="px-4 py-2.5 border rounded-xl">
                {t('settings.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: ADD VARIETY ================= */}
      {showAddVarietyModal && (
        <Modal onClose={() => setShowAddVarietyModal(false)} className="rounded-3xl max-w-md p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                {t('settings.addVarietyGrade')}
              </h3>
              <p className="text-[11px] text-slate-500">{t('settings.configureQualityGradeBenchmarkRate')}</p>
            </div>
            <button onClick={() => setShowAddVarietyModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          <form onSubmit={handleAddVarietySubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.linkedCommodity2')}</label>
              <select
                value={varietyForm.commodityName}
                onChange={(e) => setVarietyForm({ ...varietyForm, commodityName: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                required
              >
                <option value="">{t('settings.selectCommodity')}</option>
                {commodities.map(c => (
                  <option key={c.id} value={c.name_en || c.name}>
                    {c.name_en || c.name} {c.name_hi ? `(${c.name_hi})` : ''}
                  </option>
                ))}
                <option value="Produce">{t('settings.otherProduce')}</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.varietyNameEnglish')}</label>
              <input
                type="text"
                required
                placeholder={t('settings.eGRoyalDeliciousGolden')}
                value={varietyForm.name}
                onChange={(e) => setVarietyForm({ ...varietyForm, name: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName3')}</label>
              <input
                type="text"
                placeholder={HINDI_NAME_EXAMPLES.variety}
                value={varietyForm.nameHi}
                onChange={(e) => setVarietyForm({ ...varietyForm, nameHi: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.gradeQuality')}</label>
                <select
                  value={varietyForm.grade}
                  onChange={(e) => setVarietyForm({ ...varietyForm, grade: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="Grade A">{t('settings.grade2')}</option>
                  <option value="Grade B">{t('settings.gradeB')}</option>
                  <option value="Grade C">{t('settings.gradeC')}</option>
                  <option value="Supreme">{t('settings.supremePremium')}</option>
                  <option value="Standard">{t('settings.standardMedium')}</option>
                  <option value="Small">{t('settings.smallChhanta')}</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.defaultRateNag')}</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder={t('common.example', { value: '1200' })}
                  value={varietyForm.defaultRate}
                  onChange={(e) => setVarietyForm({ ...varietyForm, defaultRate: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t">
              <button type="submit" className="flex-1 py-2.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl font-bold shadow-xs cursor-pointer">
                {t('settings.saveVariety')}
              </button>
              <button type="button" onClick={() => setShowAddVarietyModal(false)} className="px-4 py-2.5 border rounded-xl cursor-pointer">
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: EDIT VARIETY ================= */}
      {showEditVarietyModal && (
        <Modal onClose={() => setShowEditVarietyModal(false)} className="rounded-3xl max-w-md p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Edit className="w-4 h-4 text-blue-600" />
                {t('settings.editVarietyGrade')}
              </h3>
              <p className="text-[11px] text-slate-500">{t('settings.updateQualityGradeRateConfiguration')}</p>
            </div>
            <button onClick={() => setShowEditVarietyModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          <form onSubmit={handleSaveEditVariety} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.linkedCommodity2')}</label>
              <select
                value={editVarietyForm.commodityName}
                onChange={(e) => setEditVarietyForm({ ...editVarietyForm, commodityName: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                required
              >
                <option value="">{t('settings.selectCommodity')}</option>
                {commodities.map(c => (
                  <option key={c.id} value={c.name_en || c.name}>
                    {c.name_en || c.name} {c.name_hi ? `(${c.name_hi})` : ''}
                  </option>
                ))}
                <option value="Produce">{t('settings.otherProduce')}</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.varietyNameEnglish')}</label>
              <input
                type="text"
                required
                value={editVarietyForm.name}
                onChange={(e) => setEditVarietyForm({ ...editVarietyForm, name: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName3')}</label>
              <input
                type="text"
                value={editVarietyForm.nameHi}
                onChange={(e) => setEditVarietyForm({ ...editVarietyForm, nameHi: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.gradeQuality')}</label>
                <select
                  value={editVarietyForm.grade}
                  onChange={(e) => setEditVarietyForm({ ...editVarietyForm, grade: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="Grade A">{t('settings.grade2')}</option>
                  <option value="Grade B">{t('settings.gradeB')}</option>
                  <option value="Grade C">{t('settings.gradeC')}</option>
                  <option value="Supreme">{t('settings.supremePremium')}</option>
                  <option value="Standard">{t('settings.standardMedium')}</option>
                  <option value="Small">{t('settings.smallChhanta')}</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.defaultRateNag')}</label>
                <input
                  type="number"
                  step="0.01"
                  value={editVarietyForm.defaultRate}
                  onChange={(e) => setEditVarietyForm({ ...editVarietyForm, defaultRate: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-3 border-t">
              <button type="submit" className="flex-1 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl font-bold shadow-xs cursor-pointer">
                {t('settings.updateVariety')}
              </button>
              <button type="button" onClick={() => setShowEditVarietyModal(false)} className="px-4 py-2.5 border rounded-xl cursor-pointer">
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: ADD EXPENSE HEAD ================= */}
      {showAddExpenseModal && (
        <Modal onClose={() => setShowAddExpenseModal(false)} className="rounded-3xl max-w-md p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                {t('settings.addMandiExpenseHead')}
              </h3>
              <p className="text-[11px] text-slate-500">{t('settings.configureStandardDeductionChargeRule')}</p>
            </div>
            <button onClick={() => setShowAddExpenseModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          <form onSubmit={handleAddExpenseSubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.expenseNameEnglish')}</label>
              <input
                type="text"
                required
                placeholder={t('settings.eGMandiFeePalledari')}
                value={expenseForm.name}
                onChange={(e) => setExpenseForm({ ...expenseForm, name: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName3')}</label>
              <input
                type="text"
                placeholder={HINDI_NAME_EXAMPLES.expense}
                value={expenseForm.hindiName}
                onChange={(e) => setExpenseForm({ ...expenseForm, hindiName: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.appliesTargetParty')}</label>
                <select
                  value={expenseForm.target}
                  onChange={(e) => setExpenseForm({ ...expenseForm, target: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                >
                  <option value="farmer">{t('settings.farmer2')}</option>
                  <option value="buyer">{t('settings.buyer2')}</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.calculationType2')}</label>
                <select
                  value={expenseForm.type}
                  onChange={(e) => setExpenseForm({ ...expenseForm, type: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                >
                  <option value="per_unit">{t('settings.nag')}</option>
                  <option value="percentage">{t('settings.gross2')}</option>
                  <option value="fixed">{t('settings.flatFixed2')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                {t('settings.defaultAmountRate2')}{expenseForm.type === 'percentage' ? '%' : '₹'}) *
              </label>
              <input
                type="number"
                step="0.01"
                required
                placeholder={t('common.example', { value: expenseForm.type === 'percentage' ? '1.5' : '10' })}
                value={expenseForm.defaultAmount}
                onChange={(e) => setExpenseForm({ ...expenseForm, defaultAmount: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="isMandatory"
                checked={expenseForm.isMandatory}
                onChange={(e) => setExpenseForm({ ...expenseForm, isMandatory: e.target.checked })}
                className="w-4 h-4 text-emerald-600 rounded cursor-pointer"
              />
              <label htmlFor="isMandatory" className="text-slate-700 font-bold cursor-pointer select-none">
                {t('settings.mandatoryDefault')}
              </label>
            </div>

            <div className="flex gap-2 pt-3 border-t">
              <button type="submit" className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold shadow-xs cursor-pointer">
                {t('settings.saveExpenseHead')}
              </button>
              <button type="button" onClick={() => setShowAddExpenseModal(false)} className="px-4 py-2.5 border rounded-xl cursor-pointer">
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: EDIT EXPENSE HEAD ================= */}
      {showEditExpenseModal && (
        <Modal onClose={() => setShowEditExpenseModal(false)} className="rounded-3xl max-w-md p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Edit className="w-4 h-4 text-blue-600" />
                {t('settings.editExpenseHead')}
              </h3>
              <p className="text-[11px] text-slate-500">{t('settings.updateDeductionRateActiveStatus')}</p>
            </div>
            <button onClick={() => setShowEditExpenseModal(false)} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer">✕</button>
          </div>

          <form onSubmit={handleSaveEditExpense} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.expenseNameEnglish')}</label>
              <input
                type="text"
                required
                value={editExpenseForm.name}
                onChange={(e) => setEditExpenseForm({ ...editExpenseForm, name: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('settings.hindiName3')}</label>
              <input
                type="text"
                value={editExpenseForm.hindiName}
                onChange={(e) => setEditExpenseForm({ ...editExpenseForm, hindiName: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.appliesTargetParty')}</label>
                <select
                  value={editExpenseForm.target}
                  onChange={(e) => setEditExpenseForm({ ...editExpenseForm, target: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                >
                  <option value="farmer">{t('settings.farmer2')}</option>
                  <option value="buyer">{t('settings.buyer2')}</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">{t('settings.calculationType2')}</label>
                <select
                  value={editExpenseForm.type}
                  onChange={(e) => setEditExpenseForm({ ...editExpenseForm, type: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                >
                  <option value="per_unit">{t('settings.nag')}</option>
                  <option value="percentage">{t('settings.gross2')}</option>
                  <option value="fixed">{t('settings.flatFixed2')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                {t('settings.defaultAmountRate2')}{editExpenseForm.type === 'percentage' ? '%' : '₹'}) *
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={editExpenseForm.defaultAmount}
                onChange={(e) => setEditExpenseForm({ ...editExpenseForm, defaultAmount: e.target.value })}
                className="w-full p-2 border border-slate-300 rounded-xl font-mono font-bold"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-slate-700 font-bold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editExpenseForm.isMandatory}
                  onChange={(e) => setEditExpenseForm({ ...editExpenseForm, isMandatory: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 rounded cursor-pointer"
                />
                {t('settings.mandatoryDefault2')}
              </label>

              <label className="flex items-center gap-2 text-slate-700 font-bold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editExpenseForm.isActive}
                  onChange={(e) => setEditExpenseForm({ ...editExpenseForm, isActive: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 rounded cursor-pointer"
                />
                {t('settings.activeForms')}
              </label>
            </div>

            <div className="flex gap-2 pt-3 border-t">
              <button type="submit" className="flex-1 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl font-bold shadow-xs cursor-pointer">
                {t('settings.updateExpense')}
              </button>
              <button type="button" onClick={() => setShowEditExpenseModal(false)} className="px-4 py-2.5 border rounded-xl cursor-pointer">
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ================= MODAL: BUY PLAN / CHECKOUT ================= */}
      {showBuyPlanModal && selectedPlanForBuy && (
        <Modal onClose={closeBuyPlanModal} className="rounded-3xl max-w-lg p-6 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <span className="text-[10px] font-black uppercase text-emerald-600 tracking-wider">{t('settings.checkoutBuyPlan')}</span>
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Crown className="w-5 h-5 text-emerald-600" />
                {t('settings.upgrade')} {selectedPlanForBuy.name}
              </h3>
            </div>
            <button onClick={closeBuyPlanModal} disabled={subscribing} aria-label={t('common.close')} className="text-slate-400 hover:text-slate-700 text-lg cursor-pointer disabled:opacity-40">✕</button>
          </div>

          <form onSubmit={handleConfirmSubscription} className="space-y-4 text-xs">
            {/* Plan Pricing Summary Card */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-600">{t('settings.selectedPlanTier')}</span>
                <span className="font-black text-slate-900 text-sm">{selectedPlanForBuy.id.toUpperCase()}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-600">{t('settings.billingCycle')}</span>
                <div className="flex items-center gap-1 bg-white border border-slate-200 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                        billingCycle === 'monthly' ? 'bg-slate-900 text-white' : 'text-slate-600'
                      }`}
                  >
                    {t('settings.monthly')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                        billingCycle === 'annual' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                      }`}
                  >
                    {t('settings.annualSavePct', { pct: annualSavingPct() })}
                  </button>
                </div>
              </div>
              {(() => {
                const q = quotePlan(selectedPlanForBuy.id, billingCycle);
                if (!q || q.total === 0) {
                  return (
                    <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                      <span className="font-black text-slate-900 text-sm">{t('settings.totalPayable')}</span>
                      <span className="font-black text-emerald-700 text-lg">₹0</span>
                    </div>
                  );
                }
                return (
                  <>
                    <div className="flex justify-between items-center pt-2 border-t border-slate-200 text-slate-600">
                      <span className="font-bold">{t('settings.planPrice')}</span>
                      <span className="font-mono font-bold">₹{q.base.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600">
                      <span className="font-bold">{t('settings.gstPct', { pct: GST_PCT })}</span>
                      <span className="font-mono font-bold">₹{q.tax.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                      <span className="font-black text-slate-900 text-sm">{t('settings.totalPayable')}</span>
                      <span className="font-black text-emerald-700 text-lg">₹{q.total.toLocaleString('en-IN')}</span>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Payment gateway status */}
            {selectedPlanForBuy.priceMonthly > 0 && (
              paymentConfig && !paymentConfig.enabled ? (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-[11px] text-rose-900 flex gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <p>{t('settings.paymentsNotConfigured')}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] text-slate-700 flex gap-2">
                    <CreditCard className="w-4 h-4 text-emerald-700 shrink-0" />
                    <p>{t('settings.razorpayMethodsNote')}</p>
                  </div>
                  {paymentConfig?.testMode && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-[11px] text-amber-900 space-y-1">
                      <p className="font-black flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        {t('settings.razorpayTestMode')}
                      </p>
                      <p className="text-amber-800 text-[10px] leading-relaxed">{t('settings.razorpayTestHint')}</p>
                    </div>
                  )}
                </div>
              )
            )}

            {checkoutError && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-[11px] font-bold flex gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex gap-2 pt-2 border-t">
              <button
                type="submit"
                disabled={subscribing || (selectedPlanForBuy.priceMonthly > 0 && (!paymentConfig || !paymentConfig.enabled))}
                className="flex-1 py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs shadow-md cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {checkoutStage === 'opening' ? (
                  <span>{t('settings.openingPayment')}</span>
                ) : checkoutStage === 'paying' ? (
                  <span>{t('settings.completePaymentInWindow')}</span>
                ) : checkoutStage === 'confirming' ? (
                  <span>{t('settings.confirmingPayment')}</span>
                ) : subscribing ? (
                  <span>{t('settings.activatingSubscription')}</span>
                ) : selectedPlanForBuy.priceMonthly === 0 ? (
                  <>
                    <Crown className="w-4 h-4" />
                    {t('settings.switchToFreePlan')}
                  </>
                ) : (
                  <>
                    <CreditCard className="w-4 h-4" />
                    {t('settings.payAmountSecurely', { amount: (quotePlan(selectedPlanForBuy.id, billingCycle)?.total || 0).toLocaleString('en-IN') })}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={closeBuyPlanModal}
                disabled={subscribing}
                className="px-4 py-3 border border-slate-300 rounded-xl font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
