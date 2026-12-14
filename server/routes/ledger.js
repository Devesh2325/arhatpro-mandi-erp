const express = require('express');
const router = express.Router();
const { query, queryOne, run, withTransaction, auditLog } = require('../database/db');
const { tenantRates, overdueInterest, pctOf } = require('../utils/rates');
const { CASH_ACCOUNT, BANK_ACCOUNT, DEBTOR_PREFIX, CREDITOR_PREFIX, FREIGHT_PREFIX, partyNameFromAccount, isCashAccount } = require('../utils/accounts');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');

const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.floor(1000 + Math.random() * 9000)}`;

// ================= 1. BAHI-KHATA ACCOUNTS & AGING =================
router.get('/accounts', authenticate, async (req, res) => {
  try {
    const list = await query(
      `SELECT * FROM accounts WHERE tenant_id = ? ORDER BY outstanding_udhaar DESC, overdue_days DESC`,
      [req.user.tenantId]
    );
    const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [req.user.tenantId]);
    const rates = tenantRates(tenant);

    // Interest on balances overdue beyond the firm's credit period, at its annual rate
    const enriched = list.map(acc => ({
      ...acc,
      accumulatedInterest: overdueInterest(acc.outstanding_udhaar, acc.overdue_days, rates)
    }));

    res.json(enriched);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch accounts ledger.');
  }
});

// Record Payment Received from Buyer
router.post('/payment', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { accountId, amount, mode } = req.body;

    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12) return res.status(400).json({ error: 'Invalid payment amount.' });

    const acc = await queryOne(`SELECT * FROM accounts WHERE id = ? AND tenant_id = ?`, [accountId, tenantId]);
    if (!acc) return res.status(404).json({ error: 'Account not found.' });

    const currentDate = new Date().toISOString().split('T')[0];
    const currentTime = new Date().toTimeString().split(' ')[0];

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
          outstanding_udhaar = CASE WHEN outstanding_udhaar - ? > 0 THEN outstanding_udhaar - ? ELSE 0 END,
          last_payment_date = ?
        WHERE id = ? AND tenant_id = ?
      `, [amt, amt, amt, amt, currentDate, accountId, tenantId]);

      // If payment mode is Cash, automatically log into Rokad Cashbook
      if ((mode || '').toLowerCase().includes('cash')) {
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
          VALUES (?, ?, 'JAMA', ?, ?, ?)
        `, [uid('TX'), tenantId, `Cash receipt from ${acc.party_name}`, amt, currentTime]);
      }

      const updated = await queryOne(`SELECT outstanding_udhaar FROM accounts WHERE id = ?`, [accountId]);
      newOutstanding = updated ? parseFloat(updated.outstanding_udhaar) || 0 : 0;
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'PAYMENT_RECEIVED',
      entityType: 'account',
      entityId: accountId,
      details: `Payment of ₹${amt} received from ${acc.party_name} (${mode || 'Cash'})`,
      ipAddress: req.ip
    });

    res.json({ message: `Payment of ₹${amt} received from ${acc.party_name}!`, balanceRemaining: newOutstanding });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to record payment.');
  }
});

// ================= 2. ROKAD CASHBOOK =================
router.get('/cashbook', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const list = await query(`SELECT * FROM cash_transactions WHERE tenant_id = ? ORDER BY created_at DESC`, [tenantId]);

    let totalJama = 0;
    let totalKharch = 0;
    list.forEach(tx => {
      const amt = parseFloat(tx.amount) || 0;
      if (tx.type === 'JAMA') totalJama += amt;
      if (tx.type === 'KHARCH') totalKharch += amt;
    });

    const tenantRec = await queryOne(`SELECT opening_cash FROM tenants WHERE id = ?`, [tenantId]);
    const openingCash = (tenantRec && tenantRec.opening_cash !== null && tenantRec.opening_cash !== undefined) ? (parseFloat(tenantRec.opening_cash) || 0) : 0;
    const closingBalance = openingCash + totalJama - totalKharch;

    res.json({
      openingCash,
      totalJama,
      totalKharch,
      closingBalance,
      transactions: list,
      entries: list
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch cashbook.');
  }
});

router.post('/opening-cash', authenticate, requireRole('shop_admin', 'accountant', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { amount } = req.body;
    const rawAmount = parseFloat(amount);
    if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1e12) {
      return res.status(400).json({ error: 'Please provide a valid non-negative opening cash amount.' });
    }
    const parsedAmount = rawAmount;

    await run(`UPDATE tenants SET opening_cash = ? WHERE id = ?`, [parsedAmount, tenantId]);

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'UPDATE_OPENING_CASH',
      entityType: 'tenant',
      entityId: tenantId,
      details: `Updated Opening Cash in Hand to ₹${parsedAmount}`,
      ipAddress: req.ip
    });

    res.json({ message: `Opening Cash set to ₹${parsedAmount}`, openingCash: parsedAmount });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update opening cash.');
  }
});

router.post('/cashbook', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { type, title, amount } = req.body;

    const amt = parseFloat(amount);
    const cleanTitle = String(title || '').trim();
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1e12 || !cleanTitle || cleanTitle.length > 250) {
      return res.status(400).json({ error: 'Valid title and amount greater than 0 are required.' });
    }

    const id = uid('TX');
    const currentTime = new Date().toTimeString().split(' ')[0];
    await run(`
      INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [id, tenantId, type === 'JAMA' ? 'JAMA' : 'KHARCH', cleanTitle, amt, currentTime]);

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: type === 'JAMA' ? 'CASH_RECEIPT' : 'CASH_PAYMENT',
      entityType: 'cash_transaction',
      entityId: id,
      details: `${type === 'JAMA' ? 'JAMA' : 'KHARCH'}: ₹${amt} - ${cleanTitle}`,
      ipAddress: req.ip
    });

    res.status(201).json({ message: `${type === 'JAMA' ? 'Receipt' : 'Payment'} of ₹${amt} logged in Rokad!`, id });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to log cashbook entry.');
  }
});

// ================= 3. DOUBLE-ENTRY GENERAL JOURNAL (रोजनामचा) =================
router.get('/journal', authenticate, async (req, res) => {
  try {
    const list = await query(`SELECT * FROM journal_entries WHERE tenant_id = ? ORDER BY date DESC, created_at DESC`, [req.user.tenantId]);
    res.json(list);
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

    const vNo = `JV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const jvId = uid('JV');

    const currentTime = new Date().toTimeString().split(' ')[0];
    // Party accounts are matched on the exact name ("Ram" never matches "Ramesh")
    const creditParty = partyNameFromAccount(creditAccount);
    const debitParty = partyNameFromAccount(debitAccount);

    await withTransaction(async () => {
      await run(`
        INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        jvId, tenantId, vNo, date || new Date().toISOString().split('T')[0],
        debitAccount, creditAccount, drAmt, narration || 'Journal adjustment',
        req.user.name
      ]);

      // 1. Cash debited -> cash increases (JAMA in Rokad); cash credited -> cash decreases (KHARCH)
      if (isCashAccount(debitAccount)) {
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
          VALUES (?, ?, 'JAMA', ?, ?, ?)
        `, [uid('TX'), tenantId, `JV Receipt (${vNo}) - ${creditAccount} [${narration || ''}]`, drAmt, currentTime]);
      }
      if (isCashAccount(creditAccount)) {
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
          VALUES (?, ?, 'KHARCH', ?, ?, ?)
        `, [uid('TX'), tenantId, `JV Payment (${vNo}) - ${debitAccount} [${narration || ''}]`, drAmt, currentTime]);
      }

      // 2. Buyer credited -> outstanding decreases
      if (creditParty) {
        await run(`
          UPDATE accounts SET
            total_paid = total_paid + ?,
            outstanding_udhaar = CASE WHEN outstanding_udhaar - ? > 0 THEN outstanding_udhaar - ? ELSE 0 END
          WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(?)
        `, [drAmt, drAmt, drAmt, tenantId, creditParty]);
      }

      // Buyer debited -> outstanding increases
      if (debitParty) {
        await run(`
          UPDATE accounts SET
            total_purchases = total_purchases + ?,
            outstanding_udhaar = outstanding_udhaar + ?
          WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(?)
        `, [drAmt, drAmt, tenantId, debitParty]);
      }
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

// ================= 4. BOOKS: TRIAL BALANCE & BALANCE SHEET =================
// Both reports are built from the same figures. Nothing is forced to balance: if the books
// do not tie, the gap is reported as `difference` and isBalanced is false.
async function computeBooks(tenantId) {
  const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  const rates = tenantRates(tenant);
  const toNum = (v) => parseFloat(v) || 0;

  // Cash in hand = opening cash + receipts - payments
  const cashTxs = await query(`SELECT type, amount FROM cash_transactions WHERE tenant_id = ?`, [tenantId]);
  const openingCash = toNum(tenant && tenant.opening_cash);
  let totalJama = 0;
  let totalKharch = 0;
  cashTxs.forEach(tx => {
    if (tx.type === 'JAMA') totalJama += toNum(tx.amount);
    if (tx.type === 'KHARCH') totalKharch += toNum(tx.amount);
  });
  const cash = openingCash + totalJama - totalKharch;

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

  // Freight: advances paid out of cash and balances still owed to transporters, both recovered from growers
  const arrivals = await query(`SELECT freight_balance, freight_advance_paid FROM arrivals WHERE tenant_id = ?`, [tenantId]);
  const freightAdvances = arrivals.reduce((sum, a) => sum + toNum(a.freight_advance_paid), 0);
  const freightPayable = arrivals.reduce((sum, a) => sum + toNum(a.freight_balance), 0);

  // Sales: the grower's share is the agreed arrival rate, or the full sale value when no arrival rate was set
  const sales = await query(`SELECT quantity, rate, arrival_rate, gross_amount FROM split_sales WHERE tenant_id = ?`, [tenantId]);
  let salesGross = 0;
  let growerValueOfSales = 0;
  sales.forEach(s => {
    const gross = toNum(s.gross_amount) || (toNum(s.quantity) * toNum(s.rate));
    const arrRate = toNum(s.arrival_rate);
    salesGross += gross;
    growerValueOfSales += arrRate > 0 ? toNum(s.quantity) * arrRate : gross;
  });
  const commissionIncome = pctOf(salesGross, rates.commissionPct);
  const tradingMargin = salesGross - growerValueOfSales;
  const growerPayables = growerValueOfSales + closingStock - freightAdvances - freightPayable - commissionIncome;

  // Manual journal vouchers. Cash and party sides are skipped: they already flow through the
  // cashbook and buyer accounts. Auto sale vouchers (Debtors -> Creditors) are covered by sales above.
  const journalList = await query(`SELECT debit_account, credit_account, amount FROM journal_entries WHERE tenant_id = ?`, [tenantId]);
  const journalAccounts = {};
  const skip = (name) => isCashAccount(name) || partyNames.has(partyNameFromAccount(name).toLowerCase()) ||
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
    rates, openingCash, cash, buyers, debtors, closingStock, freightPayable, salesGross,
    commissionIncome, tradingMargin, growerPayables, otherBalances
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

// Trial balance (तलपट)
router.get('/trial-balance', authenticate, async (req, res) => {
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
      { code: '2001', key: 'growerPayables', group: 'currentLiabilities', ...side(-b.growerPayables) },
      { code: '2002', key: 'freightPayable', group: 'currentLiabilities', ...side(-b.freightPayable) },
      { code: '3001', key: 'commissionIncome', group: 'revenue', ...side(-b.commissionIncome), ratePct: b.rates.commissionPct },
      { code: '3002', key: 'tradingMargin', group: 'revenue', ...side(-b.tradingMargin) },
      { code: '9001', key: 'openingCapital', group: 'capital', ...side(-b.openingCash) }
    ].filter(r => r.debit !== 0 || r.credit !== 0 || r.code === '1001');

    let code = 5001;
    b.otherBalances.forEach(a => {
      rows.push({ code: String(code++), name: a.name, group: a.net > 0 ? 'otherDebit' : 'otherCredit', ...side(a.net) });
    });

    const totalDebit = round2(rows.reduce((s, r) => s + r.debit, 0));
    const totalCredit = round2(rows.reduce((s, r) => s + r.credit, 0));
    const difference = round2(totalDebit - totalCredit);

    res.json({
      asOnDate: new Date().toISOString().split('T')[0],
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
router.get('/balance-sheet', authenticate, async (req, res) => {
  try {
    const b = await computeBooks(req.user.tenantId);
    const otherDebits = b.otherBalances.filter(a => a.net > 0);
    const otherCredits = b.otherBalances.filter(a => a.net < 0);

    const assets = {
      currentAssets: [
        { key: 'cash', amount: round2(b.cash) },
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
        ...otherCredits.map(a => ({ name: a.name, amount: round2(-a.net) }))
      ]
    };
    const equity = {
      capital: [
        { key: 'openingCapital', amount: round2(b.openingCash) },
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
      asOnDate: new Date().toISOString().split('T')[0],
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
      WHERE tenant_id = ? 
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

    const driversList = Object.values(driverMap);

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
    const currentTime = new Date().toTimeString().split(' ')[0];
    const today = new Date().toISOString().split('T')[0];

    const autoVoucherNo = uid('JV-FRT');
    await withTransaction(async () => {
    // 1. If Cash, record in Rokad Cashbook as KHARCH
    if (mode.toLowerCase().includes('cash')) {
      await run(`
        INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
        VALUES (?, ?, 'KHARCH', ?, ?, ?)
      `, [uid('TX'), tenantId, `Driver Freight Paid (${truck} - ${dName})`, amt, currentTime]);
    }

    // 2. Balanced Double-Entry Journal Voucher (Dr = Cr)
    await run(`
      INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      uid('JV'),
      tenantId,
      autoVoucherNo,
      today,
      `${FREIGHT_PREFIX}${dName} (${truck})`,
      mode.toLowerCase().includes('cash') ? CASH_ACCOUNT : BANK_ACCOUNT,
      amt,
      narration || `Driver Freight Payment: ₹${amt} paid to ${dName} (${truck}) via ${mode}`,
      req.user.name || 'System'
    ]);

    // 3. Deduct from freight_balance
    if (arrivalId) {
      await run(`
        UPDATE arrivals 
        SET freight_advance_paid = freight_advance_paid + ?,
            freight_balance = CASE WHEN freight_balance - ? > 0 THEN freight_balance - ? ELSE 0 END
        WHERE id = ? AND tenant_id = ?
      `, [amt, amt, amt, arrivalId, tenantId]);
    } else if (truck) {
      const pending = await query(`
        SELECT id, freight_balance FROM arrivals 
        WHERE tenant_id = ? AND UPPER(truck_no) = ? AND freight_balance > 0 
        ORDER BY date ASC, time ASC
      `, [tenantId, truck]);

      let remAmt = amt;
      for (const arv of pending) {
        if (remAmt <= 0) break;
        const toDeduct = Math.min(remAmt, parseFloat(arv.freight_balance) || 0);
        await run(`
          UPDATE arrivals 
          SET freight_advance_paid = freight_advance_paid + ?,
              freight_balance = CASE WHEN freight_balance - ? > 0 THEN freight_balance - ? ELSE 0 END
          WHERE id = ? AND tenant_id = ?
        `, [toDeduct, toDeduct, toDeduct, arv.id, tenantId]);
        remAmt -= toDeduct;
      }
    }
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

    // 2. Fetch all crate transactions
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

    transactions.forEach(tx => {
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
    transactions.forEach(tx => {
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
    const entryDate = date || new Date().toISOString().split('T')[0];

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
