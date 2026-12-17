const express = require('express');
const router = express.Router();
const { query, queryOne, run, withTransaction, auditLog } = require('../database/db');
const { tenantRates, pctOf } = require('../utils/rates');
const { CASH_ACCOUNT, BANK_ACCOUNT, DEBTOR_PREFIX, CREDITOR_PREFIX, FREIGHT_PREFIX, partyNameFromAccount, isCashAccount } = require('../utils/accounts');
const { todayIST, nowTimeIST, cleanDate, toDateStr } = require('../utils/dates');
const { computeAging } = require('../utils/aging');
const { moneyModeOf, bookAccount, recordMoney, postJournalLine, reverseMoney, reverseVoucher, round2: r2, isImmediateMode } = require('../utils/money');
const { readPaging, filterDate, searchTerm, sendList } = require('../utils/paging');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { requireFeature } = require('../utils/planAccess');

// Trial Balance and Balance Sheet are Pro features
const booksFeature = requireFeature('books', 'Trial Balance and Balance Sheet');

const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.floor(1000 + Math.random() * 9000)}`;
const canCancel = requireRole('shop_admin', 'super_admin');

const nameKey = (name) => String(name || '').trim().toLowerCase();
const ACTIVE_SALE = `COALESCE(status, 'Active') != 'Cancelled'`;
const ACTIVE_ARRIVAL = `COALESCE(status, '') != 'Cancelled'`;

// Throw a 4xx error from inside a transaction; sendKnownError turns it into the response
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
function sendKnownError(res, err, fallback) {
  if (err && err.status && err.status < 500) {
    const { status, message, ...rest } = err;
    return res.status(status).json({ error: message, ...rest });
  }
  return sendSafeError(res, err, fallback);
}
const cancelReasonOf = (req) => String((req.body && req.body.reason) || '').trim().slice(0, 250);

// Dated credit bills per buyer: udhaar sales at their full bill value, plus manual journal
// debits to the buyer. Keyed 'id:<party_id>' for sales linked to a party that has an account,
// otherwise 'name:<lower-cased name>'. Cancelled sales and reversed vouchers are left out.
async function buyerBillsByKey(tenantId, accountPartyIds) {
  const map = {};
  const add = (key, date, amount) => {
    if (!key || !(amount > 0)) return;
    (map[key] = map[key] || []).push({ date, amount });
  };

  const sales = await query(`
    SELECT buyer_name, party_id, payment_mode, COALESCE(bill_amount, gross_amount) AS amount,
           CAST(COALESCE(date, DATE(created_at)) AS TEXT) AS bill_date
    FROM split_sales WHERE tenant_id = ? AND ${ACTIVE_SALE}
  `, [tenantId]);
  sales.forEach(s => {
    if (/^(immediate|cash|upi|paid|neft|rtgs|bank)/i.test(String(s.payment_mode || ''))) return;
    const key = s.party_id && accountPartyIds.has(s.party_id) ? `id:${s.party_id}` : `name:${nameKey(s.buyer_name)}`;
    add(key, s.bill_date, parseFloat(s.amount) || 0);
  });

  // Manual vouchers that debit a buyer (auto sale, receipt and reversal vouchers are excluded)
  const journals = await query(`
    SELECT debit_account, amount, CAST(date AS TEXT) AS jv_date FROM journal_entries
    WHERE tenant_id = ? AND voucher_no NOT LIKE 'JV-SL%' AND voucher_no NOT LIKE 'JV-QT%'
      AND voucher_no NOT LIKE 'REV-%' AND reversal_of IS NULL AND COALESCE(status, 'Active') != 'Reversed'
  `, [tenantId]);
  journals.forEach(j => {
    if (isCashAccount(j.debit_account) || j.debit_account === BANK_ACCOUNT) return;
    add(`name:${nameKey(partyNameFromAccount(j.debit_account))}`, j.jv_date, parseFloat(j.amount) || 0);
  });
  return map;
}

// ================= 1. BAHI-KHATA ACCOUNTS & AGING =================
router.get('/accounts', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const list = await query(
      `SELECT * FROM accounts WHERE tenant_id = ? ORDER BY outstanding_udhaar DESC, overdue_days DESC`,
      [tenantId]
    );
    const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
    const rates = tenantRates(tenant);
    const accountPartyIds = new Set(list.map(a => a.party_id).filter(Boolean));
    const billsByKey = await buyerBillsByKey(tenantId, accountPartyIds);
    const today = todayIST();

    // Overdue days and interest from the dates of the bills still unpaid (oldest paid first).
    // overdue_days in the response is this computed value; the stored one is only used
    // for opening balances that have no dated bill.
    const enriched = list.map(acc => {
      const aging = computeAging({
        outstanding: acc.outstanding_udhaar,
        bills: [
          ...(acc.party_id ? (billsByKey[`id:${acc.party_id}`] || []) : []),
          ...(billsByKey[`name:${nameKey(acc.party_name)}`] || [])
        ],
        today,
        rates,
        fallbackOverdueDays: acc.overdue_days
      });
      return {
        ...acc,
        overdue_days: aging.overdueDays,
        oldest_unpaid_date: aging.oldestUnpaidDate,
        accumulatedInterest: aging.interest
      };
    });

    res.json(enriched);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch accounts ledger.');
  }
});

// Record Payment Received from Buyer
// Cash goes to the Rokad, anything else (UPI, bank, cheque) to the bank book. A payment larger
// than the udhaar leaves a credit balance (advance from the buyer) instead of being lost.
router.post('/payment', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { accountId, amount } = req.body;
    const mode = String(req.body.mode || 'Cash').trim().slice(0, 40) || 'Cash';

    const amt = r2(parseFloat(amount));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12) return res.status(400).json({ error: 'Invalid payment amount.' });

    const acc = await queryOne(`SELECT * FROM accounts WHERE id = ? AND tenant_id = ?`, [accountId, tenantId]);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });

    const entryDate = cleanDate(req.body.date);
    const currentTime = nowTimeIST();
    const moneyMode = moneyModeOf(mode);
    const reference = String(req.body.reference || '').trim().slice(0, 100);
    const narration = String(req.body.narration || '').trim().slice(0, 250);
    const receiptId = uid('RCT');
    const receiptNo = uid('RCPT');

    let newOutstanding = 0;
    await withTransaction(async () => {
      // Relative update, so two payments recorded at the same time both count
      await run(`
        UPDATE accounts SET
          total_paid = total_paid + ?,
          overdue_days = CASE
            WHEN outstanding_udhaar - ? <= 0 THEN 0
            WHEN overdue_days - 7 > 0 THEN overdue_days - 7
            ELSE 0 END,
          outstanding_udhaar = outstanding_udhaar - ?,
          last_payment_date = ?
        WHERE id = ? AND tenant_id = ?
      `, [amt, amt, amt, entryDate, accountId, tenantId]);

      await run(`
        INSERT INTO buyer_receipts (id, tenant_id, receipt_no, account_id, party_id, party_name, date, amount, mode, money_mode, reference, narration, status, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)
      `, [receiptId, tenantId, receiptNo, acc.id, acc.party_id || null, acc.party_name, entryDate, amt, mode, moneyMode,
        reference || null, narration || null, req.user.name || null]);

      await recordMoney({
        tenantId, direction: 'IN', moneyMode, amount: amt,
        title: `${moneyMode === 'cash' ? 'Cash' : mode} receipt from ${acc.party_name}${reference ? ` (Ref ${reference})` : ''}`,
        date: entryDate, time: currentTime, refType: 'receipt', refId: receiptId, partyId: acc.party_id || null,
        voucherNo: receiptNo, createdBy: req.user.name || null
      });
      await postJournalLine({
        tenantId, voucherNo: receiptNo, date: entryDate,
        debitAccount: bookAccount(moneyMode), creditAccount: `${DEBTOR_PREFIX}${acc.party_name}`, amount: amt,
        narration: narration || `Payment received from ${acc.party_name} via ${mode}`, createdBy: req.user.name
      });

      const updated = await queryOne(`SELECT outstanding_udhaar FROM accounts WHERE id = ?`, [accountId]);
      newOutstanding = updated ? parseFloat(updated.outstanding_udhaar) || 0 : 0;
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'PAYMENT_RECEIVED',
      entityType: 'buyer_receipt',
      entityId: receiptId,
      details: `Payment ${receiptNo} of ₹${amt} received from ${acc.party_name} (${mode}), Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.json({ message: `Payment of ₹${amt} received from ${acc.party_name}!`, balanceRemaining: newOutstanding, receiptId, receiptNo });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to record payment.');
  }
});

// Receipts from one buyer account (or all), newest first. Optional fromDate / toDate; paged with ?paged=1
router.get('/receipts', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    let where = `tenant_id = ?`;
    const params = [tenantId];
    if (req.query.accountId) { where += ` AND account_id = ?`; params.push(String(req.query.accountId)); }
    const from = filterDate(req.query.fromDate);
    const to = filterDate(req.query.toDate);
    if (from) { where += ` AND date >= ?`; params.push(from); }
    if (to) { where += ` AND date <= ?`; params.push(to); }
    const paging = readPaging(req.query);
    const rows = await query(
      `SELECT * FROM buyer_receipts WHERE ${where} ORDER BY date DESC, created_at DESC, id DESC LIMIT ${paging ? `${paging.limit} OFFSET ${paging.offset}` : 500}`,
      params
    );
    const total = paging ? parseInt((await queryOne(`SELECT COUNT(*) AS n FROM buyer_receipts WHERE ${where}`, params)).n, 10) || 0 : rows.length;
    return sendList(res, paging, rows.map(r => ({ ...r, date: toDateStr(r.date) })), total);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch receipts.');
  }
});

// ---- Party statement (khata) of one buyer account, with a running balance ----
// GET /statement?accountId=&fromDate=&toDate=
// Debits: sale bills and manual vouchers debiting the buyer. Credits: receipts, money paid on the
// spot for cash/UPI sales, manual vouchers crediting the buyer. Cancelled entries are left out
// (their effect was reversed). Entries made before receipts were recorded one by one are carried
// in "earlier balance", so the closing balance always equals the account's udhaar.
async function buyerStatement(tenantId, acc, fromDate, toDate) {
  const nameMatch = `LOWER(TRIM(buyer_name)) = LOWER(TRIM(?))`;
  const sales = await query(`
    SELECT id, lot_id, date, created_at, quantity, rate, rate_basis, net_weight, payment_mode,
      COALESCE(bill_amount, gross_amount) AS bill, voucher_no
    FROM split_sales
    WHERE tenant_id = ? AND ${ACTIVE_SALE}
      AND (${acc.party_id ? `party_id = ? OR (party_id IS NULL AND ${nameMatch})` : nameMatch})
  `, acc.party_id ? [tenantId, acc.party_id, acc.party_name] : [tenantId, acc.party_name]);
  const lotIds = [...new Set(sales.map(s => s.lot_id).filter(Boolean))];
  const lotInfo = {};
  for (let i = 0; i < lotIds.length; i += 200) {
    const chunk = lotIds.slice(i, i + 200);
    (await query(`SELECT id, commodity_name, unit FROM sales_lots WHERE tenant_id = ? AND id IN (${chunk.map(() => '?').join(', ')})`, [tenantId, ...chunk]))
      .forEach(l => { lotInfo[l.id] = l; });
  }
  const receipts = await query(
    `SELECT id, receipt_no, date, created_at, amount, mode, reference FROM buyer_receipts WHERE tenant_id = ? AND account_id = ? AND status = 'Active'`,
    [tenantId, acc.id]
  );
  const journals = await query(`
    SELECT id, voucher_no, date, created_at, debit_account, credit_account, amount, narration FROM journal_entries
    WHERE tenant_id = ? AND reversal_of IS NULL AND COALESCE(status, 'Active') != 'Reversed'
  `, [tenantId]);

  const rows = [];
  // created_at is text in SQLite and a Date in Postgres: sort on its time value
  const timeOf = (v) => {
    if (!v) return 0;
    const t = v instanceof Date ? v.getTime() : new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')).getTime();
    return Number.isFinite(t) ? t : 0;
  };
  const push = (r) => rows.push({ ...r, date: toDateStr(r.date) || toDateStr(r.created_at), sortKey: timeOf(r.created_at) });
  sales.forEach(s => {
    const bill = r2(parseFloat(s.bill) || 0);
    const lot = lotInfo[s.lot_id] || {};
    push({
      date: s.date, created_at: s.created_at, type: 'sale', ref: s.id, lotId: s.lot_id,
      commodity: lot.commodity_name || '', unit: lot.unit || '', quantity: parseInt(s.quantity, 10) || 0,
      rate: parseFloat(s.rate) || 0, rateBasis: s.rate_basis || 'unit', netWeight: s.net_weight !== null ? parseFloat(s.net_weight) || null : null,
      debit: bill, credit: 0
    });
    if (isImmediateMode(s.payment_mode)) {
      push({ date: s.date, created_at: s.created_at, type: 'paidAtSale', ref: s.id, mode: s.payment_mode, debit: 0, credit: bill });
    }
  });
  receipts.forEach(rc => push({
    date: rc.date, created_at: rc.created_at, type: 'receipt', ref: rc.receipt_no, receiptId: rc.id,
    mode: rc.mode, reference: rc.reference || '', debit: 0, credit: r2(parseFloat(rc.amount) || 0)
  }));
  const party = nameKey(acc.party_name);
  journals.forEach(j => {
    if (!isManualVoucher(j.voucher_no)) return;
    const amt = r2(parseFloat(j.amount) || 0);
    if (nameKey(partyNameFromAccount(j.debit_account)) === party) {
      push({ date: j.date, created_at: j.created_at, type: 'journal', ref: j.voucher_no, narration: j.narration || '', debit: amt, credit: 0 });
    }
    if (nameKey(partyNameFromAccount(j.credit_account)) === party) {
      push({ date: j.date, created_at: j.created_at, type: 'journal', ref: j.voucher_no, narration: j.narration || '', debit: 0, credit: amt });
    }
  });
  // Debit before credit on the same moment (a spot sale shows the bill, then the payment)
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.sortKey - b.sortKey) || (b.debit - a.debit));

  const net = rows.reduce((s, r) => s + r.debit - r.credit, 0);
  const earlierBalance = r2((parseFloat(acc.outstanding_udhaar) || 0) - net);
  let running = earlierBalance;
  let opening = earlierBalance;
  const list = [];
  rows.forEach(r => {
    running = r2(running + r.debit - r.credit);
    if (fromDate && r.date < fromDate) { opening = running; return; }
    if (toDate && r.date > toDate) return;
    const { sortKey, created_at, ...rest } = r;
    list.push({ ...rest, balance: running });
  });
  const totalDebit = r2(list.reduce((s, r) => s + r.debit, 0));
  const totalCredit = r2(list.reduce((s, r) => s + r.credit, 0));
  return {
    party: { type: 'buyer', accountId: acc.id, partyId: acc.party_id || null, name: acc.party_name, phone: acc.contact || '', address: acc.address || '' },
    fromDate: fromDate || null,
    toDate: toDate || null,
    earlierBalance,
    openingBalance: r2(opening),
    rows: list,
    totalDebit,
    totalCredit,
    closingBalance: r2(opening + totalDebit - totalCredit)
  };
}

router.get('/statement', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const acc = await queryOne(`SELECT * FROM accounts WHERE id = ? AND tenant_id = ?`, [String(req.query.accountId || ''), tenantId]);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });
    const statement = await buyerStatement(tenantId, acc, filterDate(req.query.fromDate), filterDate(req.query.toDate));
    // Overdue days and interest as on today, from the same aging the Bahi-Khata shows
    const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
    const rates = tenantRates(tenant);
    const billsByKey = await buyerBillsByKey(tenantId, new Set(acc.party_id ? [acc.party_id] : []));
    const aging = computeAging({
      outstanding: acc.outstanding_udhaar,
      bills: [
        ...(acc.party_id ? (billsByKey[`id:${acc.party_id}`] || []) : []),
        ...(billsByKey[`name:${nameKey(acc.party_name)}`] || [])
      ],
      today: todayIST(), rates, fallbackOverdueDays: acc.overdue_days
    });
    res.json({
      ...statement,
      asOn: todayIST(),
      outstanding: r2(parseFloat(acc.outstanding_udhaar) || 0),
      overdueDays: aging.overdueDays,
      interest: aging.interest,
      creditDays: rates.creditDays,
      interestAnnualPct: rates.interestAnnualPct
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not prepare the statement.');
  }
});

// Cancel a buyer receipt: the udhaar comes back, and the cash/bank entry and voucher are reversed
async function cancelReceipt({ tenantId, receiptId, reason, user }) {
  const rec = await queryOne(`SELECT * FROM buyer_receipts WHERE id = ? AND tenant_id = ?`, [receiptId, tenantId]);
  if (!rec) throw fail(404, 'Receipt not found.');
  if (rec.status === 'Cancelled') throw fail(400, 'This receipt is already cancelled.', { code: 'ALREADY_CANCELLED' });
  const today = todayIST();
  const amt = parseFloat(rec.amount) || 0;
  await run(`
    UPDATE accounts SET total_paid = total_paid - ?, outstanding_udhaar = outstanding_udhaar + ?
    WHERE id = ? AND tenant_id = ?
  `, [amt, amt, rec.account_id, tenantId]);
  await reverseMoney({ tenantId, refType: 'receipt', refId: rec.id, date: today, time: nowTimeIST(), reason, createdBy: user.name });
  await reverseVoucher({ tenantId, voucherNo: rec.receipt_no, date: today, reason, createdBy: user.name });
  await run(`
    UPDATE buyer_receipts SET status = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
    WHERE id = ?
  `, [user.name || null, reason, rec.id]);
  return rec;
}

router.post('/receipts/:id/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = cancelReasonOf(req);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });
    let rec;
    await withTransaction(async () => {
      rec = await cancelReceipt({ tenantId, receiptId: req.params.id, reason, user: req.user });
    });
    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_RECEIPT', entityType: 'buyer_receipt', entityId: rec.id,
      details: `Receipt ${rec.receipt_no} of ₹${rec.amount} from ${rec.party_name} cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Receipt ${rec.receipt_no} cancelled.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the receipt.');
  }
});

// ================= 2. ROKAD CASHBOOK =================
// Which screen can cancel a money-book row (null = not cancellable from the Rokad)
const CANCEL_KIND = { rokad: 'entry', contra: 'entry', receipt: 'receipt', farmer_payment: 'farmerPayment', driver_payment: 'driverPayment' };
const DEFAULT_HEAD = { JAMA: 'Other Receipts', KHARCH: 'Shop Expenses' };

// GET /cashbook?mode=cash|bank&date=YYYY-MM-DD (or fromDate/toDate)
// Without a date: every entry of that book. With one: that day's (or period's) opening,
// receipts, payments, closing and entries. `days` is the day-wise opening/closing list.
// openingCash/totalJama/totalKharch/closingBalance always describe the whole book (to today).
router.get('/cashbook', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const mode = req.query.mode === 'bank' ? 'bank' : 'cash';
    const list = await query(
      `SELECT * FROM cash_transactions WHERE tenant_id = ? AND COALESCE(mode, 'cash') = ? ORDER BY date DESC, created_at DESC`,
      [tenantId, mode]
    );
    // Driver payments made before they were kept one by one cannot be undone trip by trip: not cancellable
    const driverVouchers = list.some(tx => tx.ref_type === 'driver_payment')
      ? new Set((await query(`SELECT voucher_no FROM driver_payments WHERE tenant_id = ?`, [tenantId])).map(p => p.voucher_no))
      : new Set();
    const cancelKindOf = (tx) => {
      if (tx.reversal_of || tx.reversed_by) return null;
      if (tx.ref_type === 'driver_payment' && !driverVouchers.has(tx.ref_id)) return null;
      return CANCEL_KIND[tx.ref_type] || null;
    };
    const rows = list.map(tx => ({
      ...tx,
      date: toDateStr(tx.date || tx.created_at),
      mode,
      cancelKind: cancelKindOf(tx)
    }));

    const tenantRec = await queryOne(`SELECT opening_cash, opening_bank FROM tenants WHERE id = ?`, [tenantId]);
    const openingBase = parseFloat(tenantRec && (mode === 'bank' ? tenantRec.opening_bank : tenantRec.opening_cash)) || 0;
    const signed = (tx) => (tx.type === 'JAMA' ? 1 : -1) * (parseFloat(tx.amount) || 0);

    let totalJama = 0;
    let totalKharch = 0;
    rows.forEach(tx => {
      const amt = parseFloat(tx.amount) || 0;
      if (tx.type === 'JAMA') totalJama += amt;
      if (tx.type === 'KHARCH') totalKharch += amt;
    });
    const closingBalance = r2(openingBase + totalJama - totalKharch);

    // Day-wise running balance (oldest day first, returned newest first)
    const byDay = {};
    rows.forEach(tx => {
      const d = byDay[tx.date] = byDay[tx.date] || { date: tx.date, jama: 0, kharch: 0, count: 0 };
      if (tx.type === 'JAMA') d.jama += parseFloat(tx.amount) || 0; else d.kharch += parseFloat(tx.amount) || 0;
      d.count += 1;
    });
    let running = openingBase;
    const days = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)).map(d => {
      const opening = running;
      running = running + d.jama - d.kharch;
      return { date: d.date, opening: r2(opening), jama: r2(d.jama), kharch: r2(d.kharch), closing: r2(running), count: d.count };
    }).reverse();

    let period = null;
    let transactions = rows;
    const from = req.query.date || req.query.fromDate;
    const to = req.query.date || req.query.toDate;
    if (from || to) {
      const fromDate = from ? cleanDate(from) : '0000-00-00';
      const toDate = to ? cleanDate(to) : '9999-12-31';
      const before = rows.filter(tx => tx.date < fromDate).reduce((s, tx) => s + signed(tx), 0);
      transactions = rows.filter(tx => tx.date >= fromDate && tx.date <= toDate);
      const jama = transactions.filter(tx => tx.type === 'JAMA').reduce((s, tx) => s + (parseFloat(tx.amount) || 0), 0);
      const kharch = transactions.filter(tx => tx.type === 'KHARCH').reduce((s, tx) => s + (parseFloat(tx.amount) || 0), 0);
      const opening = openingBase + before;
      period = {
        fromDate: from ? fromDate : null, toDate: to ? toDate : null,
        opening: r2(opening), jama: r2(jama), kharch: r2(kharch), closing: r2(opening + jama - kharch)
      };
    }

    res.json({
      mode,
      openingCash: openingBase,
      totalJama: r2(totalJama),
      totalKharch: r2(totalKharch),
      closingBalance,
      period,
      days: days.slice(0, 90),
      transactions,
      entries: transactions
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch cashbook.');
  }
});

// Opening balance of the cash book (default) or of the bank book ({ mode: 'bank' })
router.post('/opening-cash', authenticate, requireRole('shop_admin', 'accountant', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { amount } = req.body;
    const isBank = req.body.mode === 'bank';
    const rawAmount = parseFloat(amount);
    if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1e12) {
      return res.status(400).json({ error: 'Please provide a valid non-negative opening cash amount.' });
    }
    const parsedAmount = rawAmount;

    await run(`UPDATE tenants SET ${isBank ? 'opening_bank' : 'opening_cash'} = ? WHERE id = ?`, [parsedAmount, tenantId]);

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: isBank ? 'UPDATE_OPENING_BANK' : 'UPDATE_OPENING_CASH',
      entityType: 'tenant',
      entityId: tenantId,
      details: `Updated Opening ${isBank ? 'Bank Balance' : 'Cash in Hand'} to ₹${parsedAmount}`,
      ipAddress: req.ip
    });

    res.json({ message: `Opening ${isBank ? 'Bank Balance' : 'Cash'} set to ₹${parsedAmount}`, openingCash: parsedAmount, mode: isBank ? 'bank' : 'cash' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update opening cash.');
  }
});

// A manual Rokad / bank entry. The other side goes to an account head (expense or income), so
// the Trial Balance stays balanced. Money owed by/to parties is recorded on its own screens.
router.post('/cashbook', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { title, amount } = req.body;
    const type = req.body.type === 'JAMA' ? 'JAMA' : 'KHARCH';

    const amt = r2(parseFloat(amount));
    const cleanTitle = String(title || '').trim();
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12 || !cleanTitle || cleanTitle.length > 250) {
      return res.status(400).json({ error: 'Valid title and amount greater than 0 are required.' });
    }
    const moneyMode = req.body.mode === 'bank' ? 'bank' : 'cash';
    const head = String(req.body.head || '').trim().slice(0, 120) || DEFAULT_HEAD[type];
    if (isCashAccount(head) || head === BANK_ACCOUNT || head.startsWith(DEBTOR_PREFIX) || head.startsWith(CREDITOR_PREFIX) || head.startsWith(FREIGHT_PREFIX)) {
      return res.status(400).json({ error: 'Choose an expense or income head. Use the payment screens for buyers, farmers and drivers.', code: 'INVALID_HEAD' });
    }
    const buyerWithName = await queryOne(
      `SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))`, [tenantId, head]
    );
    if (buyerWithName) {
      return res.status(400).json({ error: `"${head}" is a buyer account. Use Receive Payment on the buyer instead.`, code: 'INVALID_HEAD' });
    }

    const entryDate = cleanDate(req.body.date);
    const currentTime = nowTimeIST();
    const voucherNo = uid('RKD');
    let id;
    await withTransaction(async () => {
      id = await recordMoney({
        tenantId, direction: type === 'JAMA' ? 'IN' : 'OUT', moneyMode, amount: amt, title: cleanTitle,
        date: entryDate, time: currentTime, refType: 'rokad', refId: voucherNo, accountHead: head,
        voucherNo, createdBy: req.user.name || null
      });
      await postJournalLine({
        tenantId, voucherNo, date: entryDate,
        debitAccount: type === 'JAMA' ? bookAccount(moneyMode) : head,
        creditAccount: type === 'JAMA' ? head : bookAccount(moneyMode),
        amount: amt, narration: cleanTitle, createdBy: req.user.name
      });
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: type === 'JAMA' ? 'CASH_RECEIPT' : 'CASH_PAYMENT',
      entityType: 'cash_transaction',
      entityId: id,
      details: `${type} (${moneyMode}): ₹${amt} - ${cleanTitle} [${head}], Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.status(201).json({ message: `${type === 'JAMA' ? 'Receipt' : 'Payment'} of ₹${amt} logged in ${moneyMode === 'bank' ? 'Bank Book' : 'Rokad'}!`, id, voucherNo });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to log cashbook entry.');
  }
});

// Contra: cash deposited into the bank, or cash withdrawn from the bank
router.post('/contra', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const deposit = req.body.direction !== 'withdraw';
    const amt = r2(parseFloat(req.body.amount));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12) return res.status(400).json({ error: 'Enter a valid amount greater than 0.' });
    const entryDate = cleanDate(req.body.date);
    const currentTime = nowTimeIST();
    const narration = String(req.body.narration || '').trim().slice(0, 200) || (deposit ? 'Cash deposited in bank' : 'Cash withdrawn from bank');
    const voucherNo = uid('CNT');

    await withTransaction(async () => {
      await recordMoney({
        tenantId, direction: deposit ? 'OUT' : 'IN', moneyMode: 'cash', amount: amt, title: narration,
        date: entryDate, time: currentTime, refType: 'contra', refId: voucherNo, voucherNo, createdBy: req.user.name || null
      });
      await recordMoney({
        tenantId, direction: deposit ? 'IN' : 'OUT', moneyMode: 'bank', amount: amt, title: narration,
        date: entryDate, time: currentTime, refType: 'contra', refId: voucherNo, voucherNo, createdBy: req.user.name || null
      });
      await postJournalLine({
        tenantId, voucherNo, date: entryDate,
        debitAccount: deposit ? BANK_ACCOUNT : CASH_ACCOUNT, creditAccount: deposit ? CASH_ACCOUNT : BANK_ACCOUNT,
        amount: amt, narration, createdBy: req.user.name
      });
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CONTRA_ENTRY', entityType: 'cash_transaction', entityId: voucherNo,
      details: `${deposit ? 'Deposit' : 'Withdrawal'} ₹${amt}: ${narration}, Date: ${entryDate}`, ipAddress: req.ip
    });
    res.status(201).json({ message: `${deposit ? 'Deposit' : 'Withdrawal'} of ₹${amt} recorded.`, voucherNo });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to record the contra entry.');
  }
});

// Cancel a Rokad/bank entry: posts the opposite entry today and reverses its voucher.
// Receipts are cancelled the same way; entries made by a sale, arrival or farmer payment
// must be cancelled from that record so everything linked to it is undone together.
router.post('/cashbook/:id/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = cancelReasonOf(req);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });

    let row;
    await withTransaction(async () => {
      row = await queryOne(`SELECT * FROM cash_transactions WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
      if (!row) throw fail(404, 'Entry not found.');
      if (row.reversal_of || row.reversed_by) throw fail(400, 'This entry is already cancelled.', { code: 'ALREADY_CANCELLED' });
      if (row.ref_type === 'receipt') {
        await cancelReceipt({ tenantId, receiptId: row.ref_id, reason, user: req.user });
        return;
      }
      if (row.ref_type !== 'rokad' && row.ref_type !== 'contra') {
        throw fail(409, row.ref_type
          ? 'This entry belongs to another record. Cancel that record instead.'
          : 'This is an older entry. Post a correcting entry instead.',
        { code: row.ref_type ? 'LINKED_ENTRY' : 'LEGACY_ENTRY', refType: row.ref_type || null, refId: row.ref_id || null });
      }
      const today = todayIST();
      await reverseMoney({ tenantId, refType: row.ref_type, refId: row.ref_id, date: today, time: nowTimeIST(), reason, createdBy: req.user.name });
      await reverseVoucher({ tenantId, voucherNo: row.voucher_no || row.ref_id, date: today, reason, createdBy: req.user.name });
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_CASH_ENTRY', entityType: 'cash_transaction', entityId: row.id,
      details: `${row.type} ₹${row.amount} (${row.title}) cancelled: ${reason}`, ipAddress: req.ip
    });
    res.json({ message: 'Entry cancelled. A reversing entry has been posted.' });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the entry.');
  }
});

// ================= 3. DOUBLE-ENTRY GENERAL JOURNAL (रोजनामचा) =================
// A voucher line on a buyer account: credited -> udhaar goes down, debited -> udhaar goes up.
// sign = -1 undoes it (used when the voucher is cancelled).
async function applyJournalToAccounts({ tenantId, debitAccount, creditAccount, amount, sign = 1 }) {
  const amt = sign * amount;
  const creditParty = partyNameFromAccount(creditAccount);
  const debitParty = partyNameFromAccount(debitAccount);
  if (creditParty) {
    await run(`
      UPDATE accounts SET total_paid = total_paid + ?, outstanding_udhaar = outstanding_udhaar - ?
      WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(?)
    `, [amt, amt, tenantId, creditParty]);
  }
  if (debitParty) {
    await run(`
      UPDATE accounts SET total_purchases = total_purchases + ?, outstanding_udhaar = outstanding_udhaar + ?
      WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(?)
    `, [amt, amt, tenantId, debitParty]);
  }
}

const isManualVoucher = (voucherNo) => /^JV-\d{4}-/.test(String(voucherNo || ''));
// Optional filters: fromDate, toDate, q (voucher / account / narration); paged with ?paged=1
router.get('/journal', authenticate, async (req, res) => {
  try {
    let where = `tenant_id = ?`;
    const params = [req.user.tenantId];
    const from = filterDate(req.query.fromDate);
    const to = filterDate(req.query.toDate);
    if (from) { where += ` AND date >= ?`; params.push(from); }
    if (to) { where += ` AND date <= ?`; params.push(to); }
    const q = searchTerm(req.query.q);
    if (q) {
      where += ` AND (LOWER(COALESCE(voucher_no, '')) LIKE ? OR LOWER(COALESCE(debit_account, '')) LIKE ? OR LOWER(COALESCE(credit_account, '')) LIKE ? OR LOWER(COALESCE(narration, '')) LIKE ?)`;
      params.push(q, q, q, q);
    }
    const paging = readPaging(req.query, { def: 100 });
    const list = await query(
      `SELECT * FROM journal_entries WHERE ${where} ORDER BY date DESC, created_at DESC, id DESC${paging ? ` LIMIT ${paging.limit} OFFSET ${paging.offset}` : ''}`,
      params
    );
    let total = list.length;
    let totalAmount = null;
    if (paging) {
      const agg = await queryOne(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS amt FROM journal_entries WHERE ${where}`, params);
      total = parseInt(agg.n, 10) || 0;
      totalAmount = r2(parseFloat(agg.amt) || 0);
    }
    const items = list.map(j => ({
      ...j,
      date: toDateStr(j.date),
      status: j.status || 'Active',
      cancellable: isManualVoucher(j.voucher_no) && !j.reversal_of && (j.status || 'Active') !== 'Reversed'
    }));
    if (paging) {
      return res.json({ items, total, totalAmount, limit: paging.limit, offset: paging.offset, hasMore: paging.offset + items.length < total });
    }
    res.json(items);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch journal register.');
  }
});

router.post('/journal', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { debitAccount, creditAccount, debitAmount, creditAmount, narration, date } = req.body;

    const drAmt = parseFloat(debitAmount);
    const crAmt = parseFloat(creditAmount);

    if (!debitAccount || !creditAccount) {
      return res.status(400).json({ error: 'Both Debit and Credit accounts are required.' });
    }
    if (debitAccount === creditAccount) {
      return res.status(400).json({ error: 'Debit and Credit accounts cannot be identical.' });
    }
    if (!Number.isFinite(drAmt) || drAmt <= 0 || drAmt > 1e12 || !Number.isFinite(crAmt)) {
      return res.status(400).json({ error: 'Debit amount must be greater than 0.' });
    }
    // Strict Double-Entry Balancing Check: Dr = Cr
    if (drAmt !== crAmt) {
      return res.status(400).json({ error: 'Double-entry failure: Debit amount must strictly equal Credit amount (Dr = Cr).' });
    }

    const jvDate = cleanDate(date);
    const vNo = `JV-${jvDate.slice(0, 4)}-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(10 + Math.random() * 90)}`;
    let jvId;

    const currentTime = nowTimeIST();
    const jvNarration = narration || 'Journal adjustment';

    await withTransaction(async () => {
      jvId = await postJournalLine({
        tenantId, voucherNo: vNo, date: jvDate, debitAccount, creditAccount, amount: drAmt,
        narration: jvNarration, createdBy: req.user.name
      });

      // 1. Cash/bank debited -> money comes in (JAMA); credited -> money goes out (KHARCH)
      for (const [account, direction, other] of [[debitAccount, 'IN', creditAccount], [creditAccount, 'OUT', debitAccount]]) {
        if (!isCashAccount(account) && account !== BANK_ACCOUNT) continue;
        await recordMoney({
          tenantId, direction, moneyMode: account === BANK_ACCOUNT ? 'bank' : 'cash', amount: drAmt,
          title: `JV ${direction === 'IN' ? 'Receipt' : 'Payment'} (${vNo}) - ${other} [${narration || ''}]`,
          date: jvDate, time: currentTime, refType: 'journal', refId: vNo, voucherNo: vNo, createdBy: req.user.name || null
        });
      }

      // 2. Party accounts are matched on the exact name ("Ram" never matches "Ramesh")
      await applyJournalToAccounts({ tenantId, debitAccount, creditAccount, amount: drAmt });
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'JOURNAL_VOUCHER_CREATED',
      entityType: 'journal_entry',
      entityId: jvId,
      details: `JV ${vNo}: Dr ${debitAccount} ₹${drAmt} / Cr ${creditAccount} ₹${drAmt} [${narration || ''}]`,
      ipAddress: req.ip
    });

    res.status(201).json({
      message: `Journal Voucher ${vNo} saved & ledgers balanced!`,
      voucherNo: vNo,
      amount: drAmt
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to post journal voucher.');
  }
});

// Cancel a manual journal voucher: swapped lines under REV-<voucher>, buyer balances and
// cash/bank entries put back. Vouchers made by sales, receipts and payments are cancelled
// from those records.
router.post('/journal/:voucherNo/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const voucherNo = String(req.params.voucherNo || '');
    const reason = cancelReasonOf(req);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });
    if (!isManualVoucher(voucherNo)) {
      return res.status(409).json({ error: 'This voucher was made by another record. Cancel that record instead.', code: 'AUTO_VOUCHER' });
    }

    await withTransaction(async () => {
      const today = todayIST();
      const time = nowTimeIST();
      const lines = await reverseVoucher({ tenantId, voucherNo, date: today, reason, createdBy: req.user.name });
      if (!lines.length) throw fail(404, 'Voucher not found or already cancelled.', { code: 'NOT_FOUND' });
      for (const line of lines) {
        await applyJournalToAccounts({
          tenantId, debitAccount: line.debit_account, creditAccount: line.credit_account,
          amount: parseFloat(line.amount) || 0, sign: -1
        });
      }
      const reversed = await reverseMoney({
        tenantId, refType: 'journal', refId: voucherNo, journalLineIds: lines.map(l => l.id),
        date: today, time, reason, createdBy: req.user.name
      });
      // Vouchers saved before the money book was linked: their cash entries carry no reference
      if (reversed === 0) {
        for (const line of lines) {
          for (const [account, direction] of [[line.debit_account, 'OUT'], [line.credit_account, 'IN']]) {
            if (!isCashAccount(account)) continue;
            await recordMoney({
              tenantId, direction, moneyMode: 'cash', amount: line.amount,
              title: `Reversal of ${voucherNo} (${reason})`, date: today, time,
              refType: 'journal', refId: voucherNo, voucherNo: `REV-${voucherNo}`, createdBy: req.user.name || null
            });
          }
        }
      }
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_JOURNAL_VOUCHER', entityType: 'journal_entry', entityId: voucherNo,
      details: `Journal voucher ${voucherNo} cancelled: ${reason}`, ipAddress: req.ip
    });
    res.json({ message: `Voucher ${voucherNo} cancelled.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the voucher.');
  }
});

// ================= 4. BOOKS: TRIAL BALANCE & BALANCE SHEET =================
// Both reports are built from the same figures. Nothing is forced to balance: if the books
// do not tie, the gap is reported as `difference` and isBalanced is false.
async function computeBooks(tenantId) {
  const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  const rates = tenantRates(tenant);
  const toNum = (v) => parseFloat(v) || 0;

  // Cash in hand and bank balance = opening + receipts - payments of each book
  const cashTxs = await query(`SELECT type, amount, mode FROM cash_transactions WHERE tenant_id = ?`, [tenantId]);
  const openingCash = toNum(tenant && tenant.opening_cash);
  const openingBank = toNum(tenant && tenant.opening_bank);
  let cash = openingCash;
  let bank = openingBank;
  cashTxs.forEach(tx => {
    const signed = (tx.type === 'JAMA' ? 1 : tx.type === 'KHARCH' ? -1 : 0) * toNum(tx.amount);
    if (tx.mode === 'bank') bank += signed; else cash += signed;
  });

  // Buyers' outstanding (Sundry Debtors)
  const buyers = await query(`
    SELECT party_name, short_code, outstanding_udhaar
    FROM accounts WHERE tenant_id = ? ORDER BY outstanding_udhaar DESC
  `, [tenantId]);
  const debtors = buyers.reduce((sum, b) => sum + toNum(b.outstanding_udhaar), 0);
  const partyNames = new Set(buyers.map(b => String(b.party_name || '').trim().toLowerCase()));

  // Unsold stock at arrival value
  const lots = await query(`SELECT remaining_quantity, arrival_rate FROM sales_lots WHERE tenant_id = ?`, [tenantId]);
  const closingStock = lots.reduce((sum, l) => {
    const rem = parseInt(l.remaining_quantity, 10) || 0;
    const rate = toNum(l.arrival_rate);
    return rem > 0 && rate > 0 ? sum + rem * rate : sum;
  }, 0);

  // Saved Kisan Pattis: their lots use the patti's own figures instead of the estimate below
  const settlements = await query(`
    SELECT lot_id, gross, commission, market_fee, unloading, other_total, freight, net_payable
    FROM farmer_settlements WHERE tenant_id = ? AND status != 'Cancelled'
  `, [tenantId]);
  const settledLots = {};
  settlements.forEach(s => { settledLots[s.lot_id] = s; });

  // Freight: advances paid out of cash and balances still owed to transporters, both recovered from growers
  const arrivals = await query(`SELECT lot_id, freight_balance, freight_advance_paid FROM arrivals WHERE tenant_id = ? AND ${ACTIVE_ARRIVAL}`, [tenantId]);
  const freightPayable = arrivals.reduce((sum, a) => sum + toNum(a.freight_balance), 0);
  let freightAdvances = 0; // unsettled lots only
  const settledFreight = {}; // lot -> advance + balance
  arrivals.forEach(a => {
    const total = toNum(a.freight_advance_paid) + toNum(a.freight_balance);
    if (a.lot_id && settledLots[a.lot_id]) settledFreight[a.lot_id] = (settledFreight[a.lot_id] || 0) + total;
    else freightAdvances += toNum(a.freight_advance_paid);
  });
  const unsettledFreightPayable = arrivals
    .filter(a => !(a.lot_id && settledLots[a.lot_id]))
    .reduce((sum, a) => sum + toNum(a.freight_balance), 0);

  // Sales: the grower's share is the agreed arrival rate, or the full sale value when no arrival rate was set
  const sales = await query(`SELECT lot_id, quantity, rate, arrival_rate, gross_amount FROM split_sales WHERE tenant_id = ? AND ${ACTIVE_SALE}`, [tenantId]);
  let salesGross = 0;
  let unsettledGross = 0;
  let growerValueOfSales = 0; // unsettled lots only
  const settledSaleValue = {}; // lot -> sale value
  sales.forEach(s => {
    const gross = toNum(s.gross_amount) || (toNum(s.quantity) * toNum(s.rate));
    salesGross += gross;
    if (s.lot_id && settledLots[s.lot_id]) {
      settledSaleValue[s.lot_id] = (settledSaleValue[s.lot_id] || 0) + gross;
      return;
    }
    const arrRate = toNum(s.arrival_rate);
    unsettledGross += gross;
    growerValueOfSales += arrRate > 0 ? toNum(s.quantity) * arrRate : gross;
  });

  // Unsettled lots: estimated with the firm's commission rate
  const unsettledCommission = pctOf(unsettledGross, rates.commissionPct);
  let commissionIncome = unsettledCommission;
  let tradingMargin = unsettledGross - growerValueOfSales;
  let growerPayables = growerValueOfSales + closingStock - freightAdvances - unsettledFreightPayable - unsettledCommission;
  // Market fee, unloading palledari and other farmer charges deducted on pattis, still to be paid over
  let mandiChargesPayable = 0;

  // Settled lots: the farmer is owed the patti's net amount; any freight deducted on the
  // patti above or below what was actually paid/owed for the truck is the agency's gain or loss
  Object.values(settledLots).forEach(s => {
    commissionIncome += toNum(s.commission);
    mandiChargesPayable += toNum(s.market_fee) + toNum(s.unloading) + toNum(s.other_total);
    growerPayables += toNum(s.net_payable);
    tradingMargin += (settledSaleValue[s.lot_id] || 0) - toNum(s.gross) + toNum(s.freight) - (settledFreight[s.lot_id] || 0);
  });

  // Money already paid to farmers (advances included; an advance adjusted on a patti is not new money)
  const farmerPaid = await queryOne(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM farmer_payments
    WHERE tenant_id = ? AND mode != 'Advance Adjust'
  `, [tenantId]);
  growerPayables -= toNum(farmerPaid && farmerPaid.total);

  // Journal vouchers. Cash, bank and party sides are skipped: they already flow through the
  // cash/bank book and buyer accounts. Auto sale vouchers (Debtors -> Creditors) are covered by
  // sales above. A cancelled voucher and its reversal cancel each other out.
  const journalList = await query(`SELECT debit_account, credit_account, amount FROM journal_entries WHERE tenant_id = ?`, [tenantId]);
  const journalAccounts = {};
  const skip = (name) => isCashAccount(name) || name === BANK_ACCOUNT || partyNames.has(partyNameFromAccount(name).toLowerCase()) ||
    String(name).startsWith(DEBTOR_PREFIX) || String(name).startsWith(CREDITOR_PREFIX) || String(name).startsWith(FREIGHT_PREFIX);
  journalList.forEach(jv => {
    const amt = toNum(jv.amount);
    if (!skip(jv.debit_account)) {
      journalAccounts[jv.debit_account] = journalAccounts[jv.debit_account] || { dr: 0, cr: 0 };
      journalAccounts[jv.debit_account].dr += amt;
    }
    if (!skip(jv.credit_account)) {
      journalAccounts[jv.credit_account] = journalAccounts[jv.credit_account] || { dr: 0, cr: 0 };
      journalAccounts[jv.credit_account].cr += amt;
    }
  });
  const otherBalances = Object.entries(journalAccounts)
    .map(([name, a]) => ({ name, net: a.dr - a.cr }))
    .filter(a => Math.abs(a.net) >= 0.01);

  return {
    rates, openingCash, openingBank, openingCapital: openingCash + openingBank, cash, bank, buyers, debtors,
    closingStock, freightPayable, salesGross, commissionIncome, tradingMargin, growerPayables,
    mandiChargesPayable, otherBalances
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

// Trial balance (तलपट)
router.get('/trial-balance', authenticate, booksFeature, async (req, res) => {
  try {
    const b = await computeBooks(req.user.tenantId);
    const side = (amount) => ({ debit: amount > 0 ? round2(amount) : 0, credit: amount < 0 ? round2(-amount) : 0 });

    // Positive amount = debit balance, negative = credit balance
    const rows = [
      { code: '1001', key: 'cash', group: 'currentAssets', ...side(b.cash) },
      {
        code: '1002', key: 'debtors', group: 'currentAssets', ...side(b.debtors),
        subItems: b.buyers.filter(x => (parseFloat(x.outstanding_udhaar) || 0) > 0).map(x => ({
          name: x.party_name, code: x.short_code, amount: parseFloat(x.outstanding_udhaar) || 0
        }))
      },
      { code: '1003', key: 'closingStock', group: 'currentAssets', ...side(b.closingStock) },
      { code: '1004', key: 'bank', group: 'currentAssets', ...side(b.bank) },
      { code: '2001', key: 'growerPayables', group: 'currentLiabilities', ...side(-b.growerPayables) },
      { code: '2002', key: 'freightPayable', group: 'currentLiabilities', ...side(-b.freightPayable) },
      { code: '2003', key: 'mandiChargesPayable', group: 'currentLiabilities', ...side(-b.mandiChargesPayable) },
      { code: '3001', key: 'commissionIncome', group: 'revenue', ...side(-b.commissionIncome), ratePct: b.rates.commissionPct },
      { code: '3002', key: 'tradingMargin', group: 'revenue', ...side(-b.tradingMargin) },
      { code: '9001', key: 'openingCapital', group: 'capital', ...side(-b.openingCapital) }
    ].filter(r => r.debit !== 0 || r.credit !== 0 || r.code === '1001');

    let code = 5001;
    b.otherBalances.forEach(a => {
      rows.push({ code: String(code++), name: a.name, group: a.net > 0 ? 'otherDebit' : 'otherCredit', ...side(a.net) });
    });

    const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
    const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
    const difference = round2(totalDebit - totalCredit);

    res.json({
      asOnDate: todayIST(),
      totalDebit,
      totalCredit,
      difference,
      isBalanced: Math.abs(difference) < 1,
      rows
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to generate trial balance.');
  }
});

// Balance sheet (तुलन पत्र)
router.get('/balance-sheet', authenticate, booksFeature, async (req, res) => {
  try {
    const b = await computeBooks(req.user.tenantId);
    const otherDebits = b.otherBalances.filter(a => a.net > 0);
    const otherCredits = b.otherBalances.filter(a => a.net < 0);

    const assets = {
      currentAssets: [
        { key: 'cash', amount: round2(b.cash) },
        ...(Math.abs(b.bank) >= 0.01 ? [{ key: 'bank', amount: round2(b.bank) }] : []),
        { key: 'debtors', amount: round2(b.debtors) },
        { key: 'closingStock', amount: round2(b.closingStock) },
        ...otherDebits.map(a => ({ name: a.name, amount: round2(a.net) }))
      ],
      // No fixed-asset register exists yet, so none are reported
      fixedAssets: []
    };
    const liabilities = {
      currentLiabilities: [
        { key: 'growerPayables', amount: round2(b.growerPayables) },
        { key: 'freightPayable', amount: round2(b.freightPayable) },
        ...(Math.abs(b.mandiChargesPayable) >= 0.01 ? [{ key: 'mandiChargesPayable', amount: round2(b.mandiChargesPayable) }] : []),
        ...otherCredits.map(a => ({ name: a.name, amount: round2(-a.net) }))
      ]
    };
    const equity = {
      capital: [
        { key: 'openingCapital', amount: round2(b.openingCapital) },
        { key: 'commissionIncome', amount: round2(b.commissionIncome), ratePct: b.rates.commissionPct },
        { key: 'tradingMargin', amount: round2(b.tradingMargin) }
      ]
    };

    const sum = (list) => round2(list.reduce((s, x) => s + x.amount, 0));
    const totalCurrentAssets = sum(assets.currentAssets);
    const totalFixedAssets = sum(assets.fixedAssets);
    const totalAssets = round2(totalCurrentAssets + totalFixedAssets);
    const totalCurrentLiabilities = sum(liabilities.currentLiabilities);
    const totalEquity = sum(equity.capital);
    const totalLiabilitiesAndEquity = round2(totalCurrentLiabilities + totalEquity);
    const difference = round2(totalAssets - totalLiabilitiesAndEquity);

    res.json({
      asOnDate: todayIST(),
      assets,
      liabilities,
      equity,
      totalCurrentAssets,
      totalFixedAssets,
      totalAssets,
      totalCurrentLiabilities,
      totalEquity,
      totalLiabilitiesAndEquity,
      difference,
      isBalanced: Math.abs(difference) < 1
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to generate balance sheet.');
  }
});

// ================= 6. DRIVER & TRANSPORTER LEDGER =================
router.get('/drivers', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    // Fetch all arrivals with driver/truck info
    const arrivals = await query(`
      SELECT 
        id, date, time, truck_no, driver_name, driver_phone, farmer_name,
        commodity, variety, quantity, unit, total_freight, freight_advance_paid, freight_balance,
        driver_crates_in, driver_crates_out, driver_crates_balance, freight_payment_mode
      FROM arrivals
      WHERE tenant_id = ? AND ${ACTIVE_ARRIVAL}
      ORDER BY date DESC, time DESC
    `, [tenantId]);

    // Fetch crate transactions for drivers
    const crateTx = await query(`
      SELECT * FROM crate_transactions 
      WHERE tenant_id = ? AND entity_type = 'driver'
      ORDER BY date DESC
    `, [tenantId]);

    // Group by driver & vehicle
    const driverMap = {};

    arrivals.forEach(a => {
      const dName = (a.driver_name || '').trim() || 'Driver';
      const truck = (a.truck_no || 'UNKNOWN').trim().toUpperCase();
      const key = `${truck}_${dName}`;

      if (!driverMap[key]) {
        driverMap[key] = {
          key,
          driverName: dName,
          driverPhone: a.driver_phone || '',
          truckNo: truck,
          tripsCount: 0,
          totalFreight: 0,
          freightPaid: 0,
          freightBalance: 0,
          cratesIn: 0,
          cratesOut: 0,
          cratesBalance: 0,
          trips: []
        };
      }

      const totalF = parseFloat(a.total_freight) || 0;
      const advF = parseFloat(a.freight_advance_paid) || 0;
      const balF = parseFloat(a.freight_balance) !== undefined ? parseFloat(a.freight_balance) : Math.max(0, totalF - advF);
      const cIn = parseInt(a.driver_crates_in, 10) || 0;
      const cOut = parseInt(a.driver_crates_out, 10) || 0;

      driverMap[key].tripsCount += 1;
      driverMap[key].totalFreight += totalF;
      driverMap[key].freightPaid += advF;
      driverMap[key].freightBalance += balF;
      driverMap[key].cratesIn += cIn;
      driverMap[key].cratesOut += cOut;
      driverMap[key].cratesBalance += (cIn - cOut);

      driverMap[key].trips.push({
        arrivalId: a.id,
        date: a.date,
        farmerName: a.farmer_name,
        commodity: a.commodity,
        quantity: a.quantity,
        unit: a.unit,
        totalFreight: totalF,
        advancePaid: advF,
        balance: balF,
        cratesIn: cIn,
        cratesOut: cOut,
        cratesBal: cIn - cOut,
        paymentMode: a.freight_payment_mode || 'cash'
      });
    });

    // Also factor in manual crate movements for drivers
    crateTx.forEach(ctx => {
      const truck = (ctx.vehicle_no || 'UNKNOWN').trim().toUpperCase();
      const dName = (ctx.entity_name || '').trim();
      const key = `${truck}_${dName}`;

      if (driverMap[key]) {
        if (ctx.reference_type !== 'arrival') {
          const cCount = parseInt(ctx.crates_count, 10) || 0;
          if (ctx.movement_type === 'RECEIVED') {
            driverMap[key].cratesIn += cCount;
            driverMap[key].cratesBalance += cCount;
          } else {
            driverMap[key].cratesOut += cCount;
            driverMap[key].cratesBalance -= cCount;
          }
        }
      }
    });

    // Freight payments made from this screen (newest first), cancelled ones included and marked
    const payments = await query(
      `SELECT id, voucher_no, date, driver_name, truck_no, amount, mode, narration, status, cancel_reason, created_by
       FROM driver_payments WHERE tenant_id = ? ORDER BY date DESC, created_at DESC`,
      [tenantId]
    );
    payments.forEach(p => {
      const key = `${(p.truck_no || 'UNKNOWN').trim().toUpperCase()}_${(p.driver_name || '').trim() || 'Driver'}`;
      if (!driverMap[key]) return;
      (driverMap[key].payments = driverMap[key].payments || []).push({
        ...p, date: toDateStr(p.date), amount: parseFloat(p.amount) || 0
      });
    });

    const driversList = Object.values(driverMap).map(d => ({ ...d, payments: d.payments || [] }));

    const summary = {
      totalDrivers: driversList.length,
      totalFreight: driversList.reduce((s, d) => s + d.totalFreight, 0),
      totalPaid: driversList.reduce((s, d) => s + d.freightPaid, 0),
      totalBalanceDue: driversList.reduce((s, d) => s + d.freightBalance, 0),
      totalCratesWithDrivers: driversList.reduce((s, d) => s + d.cratesBalance, 0)
    };

    res.json({
      summary,
      drivers: driversList
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to fetch driver ledger.');
  }
});

router.post('/drivers/payment', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { driverName, truckNo, amount, paymentMode, narration, arrivalId } = req.body;

    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12) {
      return res.status(400).json({ error: 'Please enter a valid payment amount greater than 0.' });
    }

    const dName = (driverName || 'Driver').trim();
    const truck = (truckNo || '').trim().toUpperCase();
    const mode = paymentMode || 'Cash';
    const moneyMode = moneyModeOf(mode);
    const currentTime = nowTimeIST();
    const today = cleanDate(req.body.date);

    const autoVoucherNo = uid('JV-FRT');
    await withTransaction(async () => {
    // 1. Money out of the Rokad (cash) or the bank book
    await recordMoney({
      tenantId, direction: 'OUT', moneyMode, amount: amt, title: `Driver Freight Paid (${truck} - ${dName})`,
      date: today, time: currentTime, refType: 'driver_payment', refId: autoVoucherNo, voucherNo: autoVoucherNo,
      createdBy: req.user.name || null
    });

    // 2. Balanced Double-Entry Journal Voucher (Dr = Cr)
    await postJournalLine({
      tenantId, voucherNo: autoVoucherNo, date: today,
      debitAccount: `${FREIGHT_PREFIX}${dName} (${truck})`, creditAccount: bookAccount(moneyMode), amount: amt,
      narration: narration || `Driver Freight Payment: ₹${amt} paid to ${dName} (${truck}) via ${mode}`,
      createdBy: req.user.name || 'System'
    });

    // 3. Deduct from freight_balance (driver_paid records what was paid after arrival).
    // allocations remembers what this payment changed on each trip, for cancelling it later.
    const allocations = [];
    if (arrivalId) {
      const arv = await queryOne(`SELECT id, freight_balance FROM arrivals WHERE id = ? AND tenant_id = ?`, [arrivalId, tenantId]);
      if (arv) {
        allocations.push({ arrivalId: arv.id, paid: amt, balanceCut: r2(Math.min(amt, Math.max(0, parseFloat(arv.freight_balance) || 0))) });
      }
      await run(`
        UPDATE arrivals
        SET freight_advance_paid = freight_advance_paid + ?,
            driver_paid = COALESCE(driver_paid, 0) + ?,
            freight_balance = CASE WHEN freight_balance - ? > 0 THEN freight_balance - ? ELSE 0 END
        WHERE id = ? AND tenant_id = ?
      `, [amt, amt, amt, amt, arrivalId, tenantId]);
    } else if (truck) {
      const pending = await query(`
        SELECT id, freight_balance FROM arrivals
        WHERE tenant_id = ? AND UPPER(truck_no) = ? AND freight_balance > 0 AND ${ACTIVE_ARRIVAL}
        ORDER BY date ASC, time ASC
      `, [tenantId, truck]);

      let remAmt = amt;
      for (const arv of pending) {
        if (remAmt <= 0) break;
        const toDeduct = Math.min(remAmt, parseFloat(arv.freight_balance) || 0);
        await run(`
          UPDATE arrivals
          SET freight_advance_paid = freight_advance_paid + ?,
              driver_paid = COALESCE(driver_paid, 0) + ?,
              freight_balance = CASE WHEN freight_balance - ? > 0 THEN freight_balance - ? ELSE 0 END
          WHERE id = ? AND tenant_id = ?
        `, [toDeduct, toDeduct, toDeduct, toDeduct, arv.id, tenantId]);
        if (toDeduct > 0) allocations.push({ arrivalId: arv.id, paid: r2(toDeduct), balanceCut: r2(toDeduct) });
        remAmt -= toDeduct;
      }
    }

    // 4. The payment itself (shown under the driver, cancellable)
    await run(`
      INSERT INTO driver_payments (id, tenant_id, voucher_no, date, driver_name, truck_no, amount, mode, money_mode, narration, allocations, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)
    `, [uid('DP'), tenantId, autoVoucherNo, today, dName, truck, r2(amt), mode, moneyMode, narration || null, JSON.stringify(allocations), req.user.name || null]);
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'DRIVER_FREIGHT_PAYMENT',
      entityType: 'driver',
      entityId: truck || dName,
      details: `Paid ₹${amt} freight to driver ${dName} (${truck}) via ${mode}`,
      ipAddress: req.ip
    });

    res.json({ message: `Successfully paid ₹${amt} to driver ${dName}!`, voucherNo: autoVoucherNo });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to record driver payment.');
  }
});

// Cancel a driver payment (admin, with a reason): the freight comes back as due on the trips it
// paid, and the cash/bank entry and voucher are reversed. :id is the payment id or its voucher no.
async function cancelDriverPayment({ tenantId, paymentId, reason, user }) {
  const pay = await queryOne(
    `SELECT * FROM driver_payments WHERE tenant_id = ? AND (id = ? OR voucher_no = ?)`,
    [tenantId, paymentId, paymentId]
  );
  if (!pay) throw fail(404, 'Driver payment not found.');
  if (pay.status === 'Cancelled') throw fail(400, 'This payment is already cancelled.', { code: 'ALREADY_CANCELLED' });
  let allocations = [];
  try { allocations = JSON.parse(pay.allocations || '[]'); } catch { allocations = []; }
  for (const a of allocations) {
    const paid = parseFloat(a.paid) || 0;
    const cut = parseFloat(a.balanceCut) || 0;
    await run(`
      UPDATE arrivals
      SET freight_advance_paid = CASE WHEN freight_advance_paid - ? > 0 THEN freight_advance_paid - ? ELSE 0 END,
          driver_paid = CASE WHEN COALESCE(driver_paid, 0) - ? > 0 THEN COALESCE(driver_paid, 0) - ? ELSE 0 END,
          freight_balance = COALESCE(freight_balance, 0) + ?
      WHERE id = ? AND tenant_id = ?
    `, [paid, paid, paid, paid, cut, a.arrivalId, tenantId]);
  }
  const today = todayIST();
  await reverseMoney({ tenantId, refType: 'driver_payment', refId: pay.voucher_no, date: today, time: nowTimeIST(), reason, createdBy: user.name });
  await reverseVoucher({ tenantId, voucherNo: pay.voucher_no, date: today, reason, createdBy: user.name });
  await run(`
    UPDATE driver_payments SET status = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
    WHERE id = ?
  `, [user.name || null, reason, pay.id]);
  return pay;
}

router.post('/drivers/payments/:id/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = cancelReasonOf(req);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });
    let pay;
    await withTransaction(async () => {
      pay = await cancelDriverPayment({ tenantId, paymentId: req.params.id, reason, user: req.user });
    });
    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_DRIVER_PAYMENT', entityType: 'driver_payment', entityId: pay.id,
      details: `Freight payment ${pay.voucher_no} of ₹${pay.amount} to ${pay.driver_name} (${pay.truck_no || ''}) cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Payment ${pay.voucher_no} cancelled.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the driver payment.');
  }
});

// ================= 7. PARTY CRATE LEDGER (BANANA & COLD STORAGE) =================
router.get('/crates', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;

    // 1. Fetch parties
    const parties = await query(`
      SELECT id, name, short_code, type, mobile, crates_balance 
      FROM parties 
      WHERE tenant_id = ? 
      ORDER BY name ASC
    `, [tenantId]);

    // 2. Balances come from EVERY crate movement (totals per party/driver); only the
    //    latest 100 movements are sent back for display
    const totals = await query(`
      SELECT entity_type, entity_name, vehicle_no, MAX(party_type) AS party_type, MAX(entity_phone) AS entity_phone,
             movement_type, SUM(crates_count) AS crates_count
      FROM crate_transactions
      WHERE tenant_id = ?
      GROUP BY entity_type, entity_name, vehicle_no, movement_type
    `, [tenantId]);
    const transactions = await query(`
      SELECT * FROM crate_transactions
      WHERE tenant_id = ?
      ORDER BY date DESC, created_at DESC
      LIMIT 100
    `, [tenantId]);

    // 3. Compute crate balance per party from transactions
    const partyCrateMap = {};
    parties.forEach(p => {
      partyCrateMap[p.name] = {
        id: p.id,
        name: p.name,
        shortCode: p.short_code,
        type: p.type,
        mobile: p.mobile,
        cratesReceived: 0, // Crates received from them
        cratesGiven: 0,    // Crates given/issued to them
        netBalance: 0      // Net crates
      };
    });

    totals.forEach(tx => {
      if (tx.entity_type === 'party') {
        const pName = tx.entity_name;
        if (!partyCrateMap[pName]) {
          partyCrateMap[pName] = {
            id: 'P-' + pName,
            name: pName,
            shortCode: '',
            type: tx.party_type || 'Buyer',
            mobile: tx.entity_phone || '',
            cratesReceived: 0,
            cratesGiven: 0,
            netBalance: 0
          };
        }
        const cCount = parseInt(tx.crates_count, 10) || 0;
        if (tx.movement_type === 'RECEIVED') {
          partyCrateMap[pName].cratesReceived += cCount;
        } else {
          partyCrateMap[pName].cratesGiven += cCount;
        }
      }
    });

    // For Farmers: Crates Received (mal in) - Crates Returned = Balance we owe them
    // For Buyers: Crates Given (mal out) - Crates Returned back = Balance buyer owes us
    const partyList = Object.values(partyCrateMap).map(p => {
      let net = 0;
      if (p.type === 'Farmer') {
        net = p.cratesReceived - p.cratesGiven;
      } else {
        net = p.cratesGiven - p.cratesReceived;
      }
      return {
        ...p,
        netBalance: net
      };
    });

    // 4. Compute driver crate summary
    const driverCrateMap = {};
    totals.forEach(tx => {
      if (tx.entity_type === 'driver') {
        const dName = tx.entity_name;
        const truck = tx.vehicle_no || 'UNKNOWN';
        const key = `${truck}_${dName}`;
        if (!driverCrateMap[key]) {
          driverCrateMap[key] = {
            driverName: dName,
            vehicleNo: truck,
            phone: tx.entity_phone || '',
            cratesIn: 0,
            cratesOut: 0,
            netBalance: 0
          };
        }
        const dCount = parseInt(tx.crates_count, 10) || 0;
        if (tx.movement_type === 'RECEIVED') {
          driverCrateMap[key].cratesIn += dCount;
          driverCrateMap[key].netBalance += dCount;
        } else {
          driverCrateMap[key].cratesOut += dCount;
          driverCrateMap[key].netBalance -= dCount;
        }
      }
    });

    const totalCratesWithBuyers = partyList.filter(p => p.type === 'Buyer').reduce((s, p) => s + Math.max(0, p.netBalance), 0);
    const totalCratesWithFarmers = partyList.filter(p => p.type === 'Farmer').reduce((s, p) => s + Math.max(0, p.netBalance), 0);
    const totalCratesWithDrivers = Object.values(driverCrateMap).reduce((s, d) => s + Math.max(0, d.netBalance), 0);

    res.json({
      summary: {
        totalParties: partyList.length,
        totalCratesWithBuyers,
        totalCratesWithFarmers,
        totalCratesWithDrivers,
        totalCirculatingCrates: totalCratesWithBuyers + totalCratesWithFarmers + totalCratesWithDrivers
      },
      partyCrates: partyList,
      driverCrates: Object.values(driverCrateMap),
      recentTransactions: transactions
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to fetch crate ledger.');
  }
});

router.post('/crates/movement', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { 
      entityType, // 'party' or 'driver'
      entityName, 
      entityPhone, 
      partyType, // 'Farmer', 'Buyer', 'Agent', 'Driver'
      vehicleNo,
      movementType, // 'RECEIVED' or 'GIVEN'
      cratesCount,
      referenceType, // 'manual_adjustment', 'empty_return', 'deposit', etc.
      notes,
      date
    } = req.body;

    const count = parseInt(cratesCount, 10);
    if (!Number.isFinite(count) || count <= 0 || count > 1000000) {
      return res.status(400).json({ error: 'Please enter a valid crates count greater than 0.' });
    }
    const cleanEntity = String(entityName || '').trim();
    if (!cleanEntity || cleanEntity.length > 150) {
      return res.status(400).json({ error: 'Party or Driver name is required (max 150 characters).' });
    }

    const safeEntityType = entityType === 'driver' ? 'driver' : 'party';
    const safeMovement = String(movementType || 'RECEIVED').toUpperCase() === 'GIVEN' ? 'GIVEN' : 'RECEIVED';
    const txId = 'CTX-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
    const entryDate = cleanDate(date);

    await withTransaction(async () => {
    await run(`
      INSERT INTO crate_transactions (
        id, tenant_id, date, entity_type, entity_name, entity_phone, 
        party_type, vehicle_no, movement_type, crates_count, reference_type, notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      txId, tenantId, entryDate, safeEntityType, cleanEntity, entityPhone || '',
      partyType || 'Buyer', vehicleNo ? vehicleNo.trim().toUpperCase() : null,
      safeMovement, count, referenceType || 'manual_adjustment', notes || ''
    ]);

    // Update parties table crates_balance if applicable
    if (safeEntityType === 'party') {
      const delta = safeMovement === 'GIVEN' ? count : -count;
      await run(`
        UPDATE parties 
        SET crates_balance = COALESCE(crates_balance, 0) + ? 
        WHERE tenant_id = ? AND name = ?
      `, [delta, tenantId, cleanEntity]);
    }
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'RECORD_CRATE_MOVEMENT',
      entityType: 'crate',
      entityId: txId,
      details: `Recorded ${count} crates ${safeMovement} for ${cleanEntity} (${safeEntityType}) [${notes || 'Crate Movement'}]`,
      ipAddress: req.ip
    });

    res.status(201).json({ message: `Successfully recorded ${count} crates ${safeMovement.toLowerCase()} for ${cleanEntity}!`, txId });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to record crate movement.');
  }
});

module.exports = router;
