import { CASH_ACCOUNT } from './constants/accounts';
import { translateServerText } from './utils/serverText';

const BASE_URL = '/api';

export async function apiRequest(endpoint, method = 'GET', body = null) {
  const token = localStorage.getItem('mandi_jwt_token');
  const activeTenantId = localStorage.getItem('mandi_active_tenant_id');
  const headers = {
    'Content-Type': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (activeTenantId) {
    headers['x-tenant-id'] = activeTenantId;
  }

  const config = {
    method,
    headers
  };

  if (body && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    config.body = JSON.stringify(body);
  }

  const res = await fetch(`${BASE_URL}${endpoint}`, config);
  let data = {};
  const rawText = await res.text();
  try {
    data = JSON.parse(rawText);
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errorMsg = data.error || (rawText && rawText.length < 200 ? rawText : `HTTP ${res.status}: ${res.statusText || 'Server Error'}`);
    // The server answers in English: show its message in the user's language
    const err = new Error(translateServerText(errorMsg));
    err.status = res.status; // lets callers tell "signed out" (401/403) from "server busy" (5xx)
    if (data.code) err.code = data.code;
    throw err;
  }

  if (data && !Array.isArray(data) && typeof data.message === 'string') {
    data.message = translateServerText(data.message);
  }
  return data;
}

// Download a file the server makes (backup, CSV) with the signed-in user's token, and save it
export async function downloadFile(endpoint, fallbackName) {
  const token = localStorage.getItem('mandi_jwt_token');
  const res = await fetch(`${BASE_URL}${endpoint}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
    const err = new Error(translateServerText(msg));
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = match ? match[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A crash in the browser, for the super admin's error list. Never throws.
export function reportClientError(payload) {
  try {
    fetch(`${BASE_URL}/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(() => {});
  } catch { /* nothing to do */ }
}

const commoditiesChanged = (result) => {
  window.dispatchEvent(new Event('commodities:changed'));
  return result;
};

export const API = {
  // Auth
  // adminLogin: sent only by the separate admin sign-in page (the super admin cannot sign in anywhere else)
  login: (identifier, pinOrPassword, adminLogin = false) =>
    apiRequest('/auth/login', 'POST', { identifier, pinOrPassword, ...(adminLogin ? { adminLogin: true } : {}) }),
  signup: (formData) => apiRequest('/auth/signup', 'POST', formData),
  getMe: () => apiRequest('/auth/me'),
  // Forgot PIN: sends a request to the agency owner and the super admin (no email / SMS)
  forgotPassword: (identifier, note) => apiRequest('/auth/forgot-password', 'POST', { identifier, note }),
  changePin: (currentPin, newPin) => apiRequest('/auth/change-pin', 'POST', { currentPin, newPin }),
  startImpersonation: (targetTenantId) => apiRequest('/auth/impersonate/start', 'POST', { targetTenantId }),
  stopImpersonation: () => apiRequest('/auth/impersonate/stop', 'POST'),

  // Tenants
  getTenants: async () => {
    const data = await apiRequest('/tenants');
    const arr = Array.isArray(data) ? [...data] : (data?.tenants ? [...data.tenants] : []);
    arr.tenants = arr;
    return arr;
  },
  getTenant: (id) => apiRequest(`/tenants/${id}`),
  updateTenant: (id, data) => apiRequest(`/tenants/${id}`, 'PUT', data),
  // First-time setup / "My work": { showCrates, showChambers, showDriverFreight, showAgent, crops, otherCrops, mandiName, shopNo }
  setupTenant: (id, data) => apiRequest(`/tenants/${encodeURIComponent(id)}/setup`, 'POST', data).then(commoditiesChanged),
  updateTenantBranding: async (data) => {
    const me = await apiRequest('/auth/me');
    const tId = me.tenant?.id || me.user?.tenant_id;
    return apiRequest(`/tenants/${tId}`, 'PUT', data);
  },
  getTeam: (tenantId) => apiRequest(`/tenants/${tenantId}/team`),
  getTenantMembers: async () => {
    const me = await apiRequest('/auth/me');
    const tId = me.tenant?.id || me.user?.tenant_id;
    const list = await apiRequest(`/tenants/${tId}/team`);
    const arr = Array.isArray(list) ? [...list] : [];
    arr.members = arr;
    return arr;
  },
  addTeamMember: (tenantId, memberData) => apiRequest(`/tenants/${tenantId}/team`, 'POST', memberData),
  addTenantMember: async (memberData) => {
    const me = await apiRequest('/auth/me');
    const tId = me.tenant?.id || me.user?.tenant_id;
    return apiRequest(`/tenants/${tId}/team`, 'POST', {
      name: memberData.name,
      role: memberData.role === 'shop_admin' ? 'Shop Admin' : memberData.role === 'cashier' ? 'Accountant (Cashier)' : 'Munshi (Data Entry)',
      phone: memberData.email || memberData.phone || '9999999999',
      pin: memberData.password || '1234'
    });
  },
  // Agency owner: set / reset a staff member's PIN. data: { newPin?, mustChange? }
  resetTeamMemberPin: async (userId, data = {}) => {
    const me = await apiRequest('/auth/me');
    const tId = me.tenant?.id || me.user?.tenant_id;
    return apiRequest(`/tenants/${tId}/team/${encodeURIComponent(userId)}/reset-pin`, 'POST', data);
  },
  deleteTeamMember: (tenantId, userId) => apiRequest(`/tenants/${tenantId}/team/${userId}`, 'DELETE'),
  deleteTenantMember: async (userId) => {
    const me = await apiRequest('/auth/me');
    const tId = me.tenant?.id || me.user?.tenant_id;
    return apiRequest(`/tenants/${tId}/team/${userId}`, 'DELETE');
  },

  // Trade
  getCommodities: async () => {
    const data = await apiRequest('/trade/commodities');
    const arr = Array.isArray(data) ? [...data] : (data?.commodities ? [...data.commodities] : []);
    arr.commodities = arr;
    return arr;
  },
  // Changes to the produce list tell the screens to reload produce names (utils/produce.js)
  addCommodity: (data) => apiRequest('/trade/commodities', 'POST', data).then(commoditiesChanged),
  updateCommodity: (id, data) => apiRequest(`/trade/commodities/${id}`, 'PUT', data).then(commoditiesChanged),
  deleteCommodity: (id) => apiRequest(`/trade/commodities/${id}`, 'DELETE').then(commoditiesChanged),
  getReportsData: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest(`/trade/reports/data${q ? '?' + q : ''}`);
  },

  // Varieties Master
  getVarieties: () => apiRequest('/trade/varieties'),
  addVariety: (data) => apiRequest('/trade/varieties', 'POST', data),
  updateVariety: (id, data) => apiRequest(`/trade/varieties/${id}`, 'PUT', data),
  deleteVariety: (id) => apiRequest(`/trade/varieties/${id}`, 'DELETE'),

  // Mandi Expense Heads
  getExpenses: () => apiRequest('/trade/expenses'),
  addExpense: (data) => apiRequest('/trade/expenses', 'POST', data),
  updateExpense: (id, data) => apiRequest(`/trade/expenses/${id}`, 'PUT', data),
  deleteExpense: (id) => apiRequest(`/trade/expenses/${id}`, 'DELETE'),

  getParties: async () => {
    const data = await apiRequest('/trade/parties');
    const arr = Array.isArray(data) ? [...data] : (data?.parties ? [...data.parties] : []);
    arr.parties = arr;
    return arr;
  },
  addParty: (data) => apiRequest('/trade/parties', 'POST', data),
  importParties: (parties) => apiRequest('/trade/parties/import', 'POST', { parties }),
  updateParty: (id, data) => apiRequest(`/trade/parties/${id}`, 'PUT', data),
  deleteParty: (id) => apiRequest(`/trade/parties/${id}`, 'DELETE'),
  getAuditLogs: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return apiRequest(`/trade/audit-logs${q ? '?' + q : ''}`);
  },
  // params (optional): { paged: 1, limit, offset, fromDate, toDate, q, status: 'open' | 'done' }.
  // Without `paged` the whole list comes back as before; with it, { items, total, hasMore } and
  // the mapped items are also on the returned array (arr.total, arr.hasMore).
  getArrivals: async (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
    const data = await apiRequest(`/trade/arrivals${qs ? '?' + qs : ''}`);
    const list = Array.isArray(data) ? data : (data?.items || data?.arrivals || []);
    const mapped = list.map(a => ({
      ...a,
      truck_no: a.truck_no,
      farmer_name: a.farmer_name,
      source_location: a.farmer_location,
      agent_name: a.agent_name,
      agent_phone: a.agent_phone,
      commodity_name: a.commodity,
      variety: a.variety,
      bags: a.quantity,
      // What is left of the arrival's lot after sales and wastage
      remaining_bags: a.lot_remaining !== undefined && a.lot_remaining !== null ? Number(a.lot_remaining) : a.quantity,
      wastage_qty: Number(a.lot_wastage) || 0,
      arrival_rate: a.arrival_rate || 0,
      total_arrival_amount: a.total_arrival_amount || 0,
      freight_amount: a.total_freight,
      advance_paid: a.freight_advance_paid,
      lot_number: a.lot_id,
      manual_lot_no: a.manual_lot_no,
      custom_expenses: a.custom_expenses,
      arrival_date: a.date,
      inward_type: a.inward_type || 'direct',
      storage_location: a.storage_location || '',
      driver_crates_in: a.driver_crates_in || 0,
      driver_crates_out: a.driver_crates_out || 0,
      driver_crates_balance: a.driver_crates_balance || 0
    }));
    mapped.arrivals = mapped;
    mapped.total = Array.isArray(data) ? mapped.length : (Number(data?.total) || mapped.length);
    mapped.hasMore = !Array.isArray(data) && !!data?.hasMore;
    mapped.summary = Array.isArray(data) ? null : (data?.summary || null);
    return mapped;
  },
  createArrival: async (data) => {
    return apiRequest('/trade/arrivals', 'POST', {
      truckNo: data.truck_no,
      driverName: data.driver_name,
      driverPhone: data.driver_mobile,
      farmerName: data.farmer_name,
      farmerPhone: data.farmer_phone || data.farmer_mobile,
      farmerLocation: data.source_location,
      agentName: data.agent_name || data.agentName,
      agentPhone: data.agent_phone || data.agentPhone,
      commodity: data.commodity_name || 'General Produce',
      variety: data.variety || '',
      quantity: data.bags,
      arrivalRate: data.arrival_rate || 0,
      totalFreight: data.freight_amount,
      freightAdvance: data.advance_paid,
      manualLotNo: data.manual_lot_no || data.manualLotNo || data.lot_number,
      customExpenses: data.custom_expenses || data.customExpenses,
      entryDate: data.entry_date || data.entryDate || data.arrival_date || data.date,
      farmerPartyId: data.farmer_party_id || data.farmerPartyId || null,
      inwardType: data.inward_type || data.inwardType || 'direct',
      storageLocation: data.storage_location || data.storageLocation || '',
      driverCratesIn: data.driver_crates_in || data.driverCratesIn || 0,
      driverCratesOut: data.driver_crates_out || data.driverCratesOut || 0,
      farmerCratesIn: data.farmer_crates_in || data.farmerCratesIn || 0,
      farmerCratesReturned: data.farmer_crates_returned || data.farmerCratesReturned || 0,
      freightPaymentMode: data.freight_payment_mode || data.freightPaymentMode || 'cash'
    });
  },
  addArrival: (data) => apiRequest('/trade/arrivals', 'POST', data),
  getLots: async () => {
    const data = await apiRequest('/trade/lots');
    const arr = Array.isArray(data) ? [...data] : (data?.lots ? [...data.lots] : []);
    arr.lots = arr;
    return arr;
  },
  // params (optional): { status: 'live' | 'sold', paged: 1, limit, offset, fromDate, toDate, q }
  getSalesLots: async (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
    const data = await apiRequest(`/trade/lots${qs ? '?' + qs : ''}`);
    const list = Array.isArray(data) ? data : (data?.items || data?.lots || []);
    const mapped = list.map(l => ({
      ...l,
      lot_number: l.id,
      commodity_name: l.commodity_name,
      variety: l.variety,
      farmer_name: l.farmer_name,
      farmer_location: l.farmer_location,
      agent_name: l.agent_name,
      total_bags: l.total_quantity,
      remaining_bags: l.remaining_quantity,
      arrival_rate: l.arrival_rate || 0,
      truck_no: l.truck_no,
      inward_type: l.inward_type || 'direct',
      storage_location: l.storage_location || '',
      crates_balance: l.crates_balance !== undefined ? l.crates_balance : l.remaining_quantity,
      wastage_qty: Number(l.wastage_qty) || 0,
      splits: (l.splitSales || []).map(s => ({
        ...s,
        id: s.id,
        sale_date: s.date,
        buyer_name: s.buyer_name,
        bags_sold: s.quantity,
        sale_rate: s.rate,
        arrival_rate: s.arrival_rate || l.arrival_rate || 0,
        payment_terms: s.payment_mode,
        buyer_crates_issued: s.buyer_crates_issued || 0,
        buyer_crates_returned: s.buyer_crates_returned || 0,
        storage_location: s.storage_location || ''
      }))
    }));
    mapped.lots = mapped;
    mapped.total = Array.isArray(data) ? mapped.length : (Number(data?.total) || mapped.length);
    mapped.hasMore = !Array.isArray(data) && !!data?.hasMore;
    return mapped;
  },
  // Wastage / shortage written off a lot, and undoing it (admin, with a reason)
  getLotAdjustments: (lotId) => apiRequest(`/trade/lots/${encodeURIComponent(lotId)}/adjustments`),
  recordLotWastage: (lotId, data) => apiRequest(`/trade/lots/${encodeURIComponent(lotId)}/wastage`, 'POST', data),
  cancelLotAdjustment: (id, reason) => apiRequest(`/trade/lot-adjustments/${encodeURIComponent(id)}/cancel`, 'POST', { reason }),
  splitSale: (lotId, data) => apiRequest(`/trade/lots/${lotId}/split`, 'POST', data),
  splitSaleLot: (lotId, data) => apiRequest(`/trade/lots/${lotId}/split`, 'POST', {
    buyerName: data.buyer_name || data.buyerName,
    buyerPartyId: data.buyer_party_id || data.buyerPartyId || null,
    quantity: data.bags_sold || data.quantity,
    rate: data.sale_rate || data.rate,
    paymentMode: data.payment_terms || data.paymentMode,
    customExpenses: data.customExpenses || data.custom_expenses,
    entryDate: data.entry_date || data.entryDate || data.date,
    buyerCratesIssued: data.buyer_crates_issued || data.buyerCratesIssued || 0,
    buyerCratesReturned: data.buyer_crates_returned || data.buyerCratesReturned || 0,
    storageLocation: data.storage_location || data.storageLocation || '',
    damiPct: data.brokerage_rate ?? data.damiPct,
    // 'unit' (per bag/crate), 'kg' or 'quintal' (on net weight = gross weight - katauti)
    rateBasis: data.rate_basis || data.rateBasis || 'unit',
    grossWeight: data.gross_weight ?? data.grossWeight,
    tareWeight: data.tare_weight ?? data.tareWeight
  }),
  quickTrade: (data) => apiRequest('/trade/quick-trade', 'POST', data),
  // Cancel with reversal (admin; a reason is required)
  cancelSale: (saleId, reason) => apiRequest(`/trade/sales/${encodeURIComponent(saleId)}/cancel`, 'POST', { reason }),
  cancelArrival: (arrivalId, reason) => apiRequest(`/trade/arrivals/${encodeURIComponent(arrivalId)}/cancel`, 'POST', { reason }),

  // Ledger
  getAccounts: async () => {
    const data = await apiRequest('/ledger/accounts');
    const list = Array.isArray(data) ? data : (data?.accounts || []);
    const mapped = list.map(a => ({
      ...a,
      name: a.party_name,
      account_type: 'Buyer',
      balance: a.outstanding_udhaar,
      phone: a.contact,
      city: a.address
    }));
    mapped.accounts = mapped;
    return mapped;
  },
  getDriversLedger: () => apiRequest('/ledger/drivers'),
  payDriverFreight: (data) => apiRequest('/ledger/drivers/payment', 'POST', data),
  // Cancel a freight payment (admin; reason required): its trips owe the freight again
  cancelDriverPayment: (paymentId, reason) => apiRequest(`/ledger/drivers/payments/${encodeURIComponent(paymentId)}/cancel`, 'POST', { reason }),
  getCratesLedger: () => apiRequest('/ledger/crates'),
  recordCrateMovement: (data) => apiRequest('/ledger/crates/movement', 'POST', data),
  recordPayment: (data) => apiRequest('/ledger/payment', 'POST', data),
  getReceipts: (accountId) => apiRequest(`/ledger/receipts${accountId ? '?accountId=' + encodeURIComponent(accountId) : ''}`),
  cancelReceipt: (receiptId, reason) => apiRequest(`/ledger/receipts/${encodeURIComponent(receiptId)}/cancel`, 'POST', { reason }),
  // params: { mode: 'cash' | 'bank', date } or { mode, fromDate, toDate }
  getCashbook: async (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    const data = await apiRequest(`/ledger/cashbook${q ? '?' + q : ''}`);
    const txs = data?.transactions || [];
    const mapped = txs.map(t => ({
      ...t,
      transaction_date: t.date || t.created_at,
      entry_type: t.type === 'JAMA' ? 'cash_in' : 'cash_out',
      account_name: t.account_head || t.title,
      description: t.title,
      amount: t.amount
    }));
    return { ...data, entries: mapped };
  },
  addCashbookEntry: (data) => apiRequest('/ledger/cashbook', 'POST', data),
  setOpeningCash: (amount, mode = 'cash') => apiRequest('/ledger/opening-cash', 'POST', { amount, mode }),
  createCashEntry: (data) => apiRequest('/ledger/cashbook', 'POST', {
    type: data.entry_type === 'cash_in' ? 'JAMA' : 'KHARCH',
    title: data.description || 'Counter Cash Entry', // i18n-ignore — default ledger narration saved to the DB
    amount: data.amount,
    date: data.date,
    mode: data.mode,
    head: data.head
  }),
  recordContra: (data) => apiRequest('/ledger/contra', 'POST', data),
  cancelCashEntry: (id, reason) => apiRequest(`/ledger/cashbook/${encodeURIComponent(id)}/cancel`, 'POST', { reason }),
  cancelJournalVoucher: (voucherNo, reason) => apiRequest(`/ledger/journal/${encodeURIComponent(voucherNo)}/cancel`, 'POST', { reason }),
  // params (optional): { paged: 1, limit, offset, fromDate, toDate, q } -> { items, total, totalAmount, hasMore }
  getJournal: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
    return apiRequest(`/ledger/journal${q ? '?' + q : ''}`);
  },
  // Party statements (khata) with a running balance
  getBuyerStatement: (accountId, params = {}) => {
    const q = new URLSearchParams(Object.entries({ accountId, ...params }).filter(([, v]) => v)).toString();
    return apiRequest(`/ledger/statement?${q}`);
  },
  getFarmerStatement: (farmer, params = {}) => {
    const q = new URLSearchParams(Object.entries({ farmer, ...params }).filter(([, v]) => v)).toString();
    return apiRequest(`/settlements/farmers/statement?${q}`);
  },
  postJournal: (data) => apiRequest('/ledger/journal', 'POST', data),
  createJournalEntry: (data) => {
    const dr = (data.entries || []).find(e => e.debit_amount > 0);
    const cr = (data.entries || []).find(e => e.credit_amount > 0);
    return apiRequest('/ledger/journal', 'POST', {
      debitAccount: data.debitAccount || (dr ? (dr.account_name || dr.account_id || `Account #${dr.account_id}`) : CASH_ACCOUNT),
      creditAccount: data.creditAccount || (cr ? (cr.account_name || cr.account_id || `Account #${cr.account_id}`) : 'Bank / Online Account'),
      debitAmount: data.debitAmount !== undefined ? data.debitAmount : (dr ? dr.debit_amount : 0),
      creditAmount: data.creditAmount !== undefined ? data.creditAmount : (cr ? cr.credit_amount : 0),
      narration: data.narration,
      date: data.voucher_date || data.date
    });
  },
  // Kisan Patti (farmer settlement) & farmer payments
  getSettlementLots: (status = 'all') => apiRequest(`/settlements/lots?status=${encodeURIComponent(status)}`),
  getSettlementPreview: (lotId, overrides = {}) => {
    const params = new URLSearchParams();
    Object.entries(overrides).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '') return;
      params.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
    const q = params.toString();
    return apiRequest(`/settlements/preview/${encodeURIComponent(lotId)}${q ? '?' + q : ''}`);
  },
  createSettlement: (data) => apiRequest('/settlements', 'POST', data),
  getSettlements: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
    return apiRequest(`/settlements${q ? '?' + q : ''}`);
  },
  getSettlement: (id) => apiRequest(`/settlements/${encodeURIComponent(id)}`),
  cancelSettlement: (id, reason) => apiRequest(`/settlements/${encodeURIComponent(id)}/cancel`, 'POST', { reason }),
  getFarmerBalances: () => apiRequest('/settlements/farmers'),
  getFarmerPayments: (farmer) => apiRequest(`/settlements/payments${farmer ? '?farmer=' + encodeURIComponent(farmer) : ''}`),
  payFarmer: (data) => apiRequest('/settlements/payments', 'POST', data),
  cancelFarmerPayment: (paymentNo, reason) => apiRequest(`/settlements/payments/${encodeURIComponent(paymentNo)}/cancel`, 'POST', { reason }),

  getTrialBalance: () => apiRequest('/ledger/trial-balance'),
  getBalanceSheet: () => apiRequest('/ledger/balance-sheet'),
  getDebtorAging: async () => {
    const data = await apiRequest('/ledger/accounts');
    const list = Array.isArray(data) ? data : [];
    const debtors = list.map(a => ({
      id: a.id,
      name: a.party_name,
      phone: a.contact,
      overdue_days: a.overdue_days || 0,
      city: a.address,
      bucket_0_15: a.overdue_days <= 15 ? a.outstanding_udhaar : 0,
      bucket_16_30: (a.overdue_days > 15 && a.overdue_days <= 30) ? a.outstanding_udhaar : 0,
      bucket_30_plus: a.overdue_days > 30 ? a.outstanding_udhaar : 0,
      calculated_interest: a.accumulatedInterest || 0,
      total_balance: a.outstanding_udhaar
    }));
    return { debtors };
  },

  // Tenant Subscriptions
  subscribePlan: (tenantId, data) => apiRequest(`/tenants/${tenantId}/subscribe`, 'POST', data),

  // Online plan payments (Razorpay)
  getPaymentConfig: () => apiRequest('/payments/config'),
  createPaymentOrder: (tenantId, plan, billingCycle) => apiRequest('/payments/order', 'POST', { tenantId, plan, billingCycle }),
  verifyPayment: (response) => apiRequest('/payments/verify', 'POST', response),
  reportPaymentFailed: (orderId, reason) => apiRequest('/payments/failed', 'POST', { orderId, reason }),
  getPaymentHistory: (tenantId) => apiRequest(`/payments/history?tenantId=${encodeURIComponent(tenantId)}`),
  getPaymentInvoice: (paymentId) => apiRequest(`/payments/${encodeURIComponent(paymentId)}/invoice`),
  // Plan state + this month's gaadi entries and user logins against the plan's limits
  getTenantUsage: (tenantId) => apiRequest(`/tenants/${encodeURIComponent(tenantId)}/usage`),

  // Super Admin
  getAdminMetrics: async () => {
    const data = await apiRequest('/admin/metrics');
    return { metrics: data };
  },
  getAdminTenants: async () => {
    const data = await apiRequest('/admin/tenants');
    const list = Array.isArray(data) ? data : (data?.tenants || []);
    const mapped = list.map(t => ({
      ...t,
      name: t.firm_name,
      apmc_license: t.apmc_license_no,
      subdomain: t.id,
      status: (t.status || 'active').toLowerCase(),
      plan: (t.plan || 'free').toLowerCase(),
      valid_until: t.valid_until
    }));
    return { tenants: mapped };
  },
  updateTenantSubscription: (tenantId, { plan }) => {
    const capitalized = plan.charAt(0).toUpperCase() + plan.slice(1);
    return apiRequest(`/admin/subscriptions/${tenantId}`, 'PUT', { plan: capitalized });
  },
  updateSubscription: (tenantId, plan) => apiRequest(`/admin/subscriptions/${tenantId}`, 'PUT', { plan }),
  extendSubscription: (tenantId, days) => apiRequest(`/admin/subscriptions/${tenantId}/extend`, 'POST', { days }),
  toggleTenantStatus: (tenantId) => apiRequest(`/admin/tenants/${tenantId}/status`, 'PUT'),
  // Extras for one agency over its plan: { showCrates: 'on' | 'off' | 'plan', ... }
  setTenantExtras: (tenantId, extras) => apiRequest(`/admin/tenants/${tenantId}/extras`, 'PUT', extras),
  getAdminRequests: async () => {
    const data = await apiRequest('/admin/requests');
    return { requests: Array.isArray(data) ? data : [] };
  },
  getRequests: () => apiRequest('/admin/requests'),
  getAdminLeads: async (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.q) params.set('q', filters.q);
    const qs = params.toString();
    const data = await apiRequest(`/admin/leads${qs ? `?${qs}` : ''}`);
    return Array.isArray(data) ? data : [];
  },
  // Website enquiries: full history, email replies, notes
  getAdminLead: (id) => apiRequest(`/admin/leads/${encodeURIComponent(id)}`),
  updateLead: (id, data) => apiRequest(`/admin/leads/${encodeURIComponent(id)}`, 'PUT', data),
  replyToLead: (id, subject, body) => apiRequest(`/admin/leads/${encodeURIComponent(id)}/reply`, 'POST', { subject, body }),
  addLeadNote: (id, body) => apiRequest(`/admin/leads/${encodeURIComponent(id)}/notes`, 'POST', { body }),
  deleteLead: (id) => apiRequest(`/admin/leads/${encodeURIComponent(id)}`, 'DELETE'),
  getEmailStatus: () => apiRequest('/admin/email-status'),
  // Website settings: public read, super admin edit
  getSite: () => apiRequest('/site'),
  // Terms / Privacy / Refund page: { title, body (Markdown), language, fallback, updatedAt }
  getLegalPage: (page, lang) => apiRequest(`/site/legal/${encodeURIComponent(page)}?lang=${encodeURIComponent(lang || 'en')}`),
  // Super admin: business & payments
  getAdminBusiness: () => apiRequest('/admin/business'),
  saveSecrets: (values) => apiRequest('/admin/secrets', 'PUT', { values }),
  testRazorpay: () => apiRequest('/admin/secrets/test-razorpay', 'POST', {}),
  testEmail: (to) => apiRequest('/admin/secrets/test-email', 'POST', { to }),
  getAdminErrors: () => apiRequest('/admin/errors'),
  clearAdminErrors: () => apiRequest('/admin/errors', 'DELETE'),
  runDailyJob: () => apiRequest('/admin/daily-run', 'POST', {}),
  getAdminPayments: (status = '') => apiRequest(`/admin/payments${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  getAdminInvoice: (paymentId) => apiRequest(`/admin/payments/${encodeURIComponent(paymentId)}/invoice`),
  getAdminSite: () => apiRequest('/admin/site'),
  saveSiteSetting: (key, value) => apiRequest(`/admin/site/${encodeURIComponent(key)}`, 'PUT', { value }),
  resetSiteSetting: (key) => apiRequest(`/admin/site/${encodeURIComponent(key)}`, 'DELETE'),
  // Blog: public read, super admin write. A post: { title, slug, excerpt, postBody, coverImage, language, status, seoTitle, seoDescription }
  getBlogPosts: ({ limit = 12, offset = 0, lang = '' } = {}) =>
    apiRequest(`/blog?limit=${limit}&offset=${offset}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}`),
  getBlogPost: (slug) => apiRequest(`/blog/${encodeURIComponent(slug)}`),
  getAdminPosts: () => apiRequest('/admin/blog'),
  getAdminPost: (id) => apiRequest(`/admin/blog/${encodeURIComponent(id)}`),
  createPost: (post) => apiRequest('/admin/blog', 'POST', post),
  updatePost: (id, post) => apiRequest(`/admin/blog/${encodeURIComponent(id)}`, 'PUT', post),
  deletePost: (id) => apiRequest(`/admin/blog/${encodeURIComponent(id)}`, 'DELETE'),
  // Plan expiry follow-ups
  getFollowups: () => apiRequest('/admin/followups'),
  getFollowupNotes: (tenantId) => apiRequest(`/admin/followups/${encodeURIComponent(tenantId)}/notes`),
  addFollowupNote: (tenantId, note) => apiRequest(`/admin/followups/${encodeURIComponent(tenantId)}`, 'POST', { note }),
  // Super admin: users & passwords
  getAdminUsers: (q = '') => apiRequest(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminResetPassword: (userId, data = {}) => apiRequest(`/admin/users/${encodeURIComponent(userId)}/reset-password`, 'POST', data),
  getResetRequests: () => apiRequest('/admin/reset-requests'),
  dismissResetRequest: (id) => apiRequest(`/admin/reset-requests/${encodeURIComponent(id)}/dismiss`, 'POST'),
  updateLeadStatus: (id, status) => apiRequest(`/admin/leads/${id}`, 'PUT', { status }),
  submitDemoRequest: (lead) => apiRequest('/leads', 'POST', lead),
  approveRequest: (id) => apiRequest(`/admin/requests/${id}/approve`, 'POST'),
  resolveAdminRequest: (id, status) => {
    if (status === 'approved') {
      return apiRequest(`/admin/requests/${id}/approve`, 'POST');
    }
    return apiRequest(`/admin/requests/${encodeURIComponent(id)}/reject`, 'POST');
  }
};

export const api = API;
export default API;
