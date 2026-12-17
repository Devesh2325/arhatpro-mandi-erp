const express = require('express');
const router = express.Router();
const { query, queryOne, run, withTransaction, auditLog } = require('../database/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { CASH_ACCOUNT, DEBTOR_PREFIX, CREDITOR_PREFIX, FREIGHT_PREFIX, DAMI_INCOME_ACCOUNT, LOADING_PALLEDARI_ACCOUNT, MARKET_FEE_PAYABLE_ACCOUNT } = require('../utils/accounts');
const { tenantRates, buyerBill, saleAmount } = require('../utils/rates');
const { nowTimeIST, cleanDate, todayIST, toDateStr } = require('../utils/dates');
const { moneyModeOf, bookAccount, recordMoney, postJournalLine, reverseMoney, reverseVoucher } = require('../utils/money');
const { readPaging, filterDate, searchTerm, sendList } = require('../utils/paging');
const { assertConsignmentQuota, sendPlanError } = require('../utils/planAccess');
const crypto = require('crypto');
const { CROPS, OTHER_CROP } = require('../utils/crops');

// "12 Bag @ ₹100/unit" or "12 Bag, 1180 kg net @ ₹2450/qtl" for narrations
function saleQtyText(qty, unit, rate, amt) {
  if (amt.rateBasis === 'unit') return `${qty} ${unit} @ ₹${rate}/unit`;
  return `${qty} ${unit}, ${amt.netWeight} kg net @ ₹${rate}/${amt.rateBasis === 'kg' ? 'kg' : 'qtl'}`;
}

const ACTIVE_SALE = `COALESCE(status, 'Active') != 'Cancelled'`;
const ACTIVE_ARRIVAL = `COALESCE(status, '') != 'Cancelled'`;
const nameKey = (name) => String(name || '').trim().toLowerCase();
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

// Packing unit of an entry: the one sent, else the produce's own (Settings > Commodities, or
// the first-time setup), else a 20 kg box as before
async function unitForProduce(tenantId, commodity, given) {
  const sent = String(given || '').trim().slice(0, 60);
  if (sent) return sent;
  const name = String(commodity || '').trim();
  if (name) {
    const row = await queryOne(
      `SELECT default_unit FROM commodities WHERE tenant_id = ? AND LOWER(TRIM(name_en)) = LOWER(?) ORDER BY active DESC LIMIT 1`,
      [tenantId, name]
    );
    if (row && String(row.default_unit || '').trim()) return String(row.default_unit).trim();
  }
  return 'Box (20kg)';
}

// The produce of a New Entry, added to the agency's list the first time it is typed.
// A name matching saved produce (English or Hindi, any case) uses that produce; a known crop
// ("Banana" / "केला") gets its usual starting values; any other name gets plain ones.
// Returns the English name to save on the entry ('' when none was given).
async function ensureProduce(tenantId, typed) {
  const name = String(typed || '').trim().slice(0, 60);
  if (!name) return '';
  const lower = name.toLowerCase();
  const saved = await queryOne(
    `SELECT name_en FROM commodities WHERE tenant_id = ? AND (LOWER(TRIM(name_en)) = ? OR LOWER(TRIM(COALESCE(name_hi, ''))) = ?) ORDER BY active DESC LIMIT 1`,
    [tenantId, lower, lower]
  );
  if (saved) return String(saved.name_en).trim();
  const known = Object.values(CROPS).find(c => c.nameEn.toLowerCase() === lower || c.nameHi === name);
  const crop = known || { ...OTHER_CROP, nameEn: name, nameHi: '' };
  await run(
    `INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [`COMM-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, tenantId, crop.nameEn, crop.nameHi, crop.category, crop.unit, crop.weight, crop.tare, crop.commission, crop.palledari]
  );
  return crop.nameEn;
}

// Freight advance paid at arrival: 'cash' (Rokad) or 'bank' (UPI/bank) moves money now;
// 'driver_ledger' / 'deduct_farmer' do not
const freightMoneyMode = (mode) => (mode === 'cash' ? 'cash' : mode === 'bank' ? 'bank' : null);

// Pay the arrival's freight advance out of the cash or bank book, with its voucher
async function postFreightAdvance({ tenantId, arrivalId, truck, driverName, farmerName, amount, freightMode, entryDate, time, createdBy }) {
  const moneyMode = freightMoneyMode(freightMode);
  if (!(amount > 0) || !moneyMode) return;
  const voucherNo = `JV-ARV-${arrivalId}`;
  await recordMoney({
    tenantId, direction: 'OUT', moneyMode, amount, title: `Driver Freight Advance (${truck} - ${farmerName})`,
    date: entryDate, time, refType: 'arrival', refId: arrivalId, voucherNo, createdBy
  });
  await postJournalLine({
    tenantId, voucherNo, date: entryDate,
    debitAccount: `${FREIGHT_PREFIX}${driverName || 'Driver'} (${truck})`, creditAccount: bookAccount(moneyMode),
    amount, narration: `Freight advance for ${truck} (${farmerName})`, createdBy
  });
}

// Dami % for a sale: the value sent with the sale if valid, otherwise the firm's rate
function saleDamiPct(raw, rates) {
  const n = parseFloat(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : rates.damiPct;
}

const uid = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

const { isImmediateMode } = require('../utils/money');

// Post one buyer sale to the books (call inside withTransaction).
// The buyer is charged the full bill (gross + dami + loading palledari), the same
// amount the Purcha prints: the farmer is credited the gross, and dami and loading
// palledari go to their own income accounts.
async function postSaleToBooks({ tenantId, accountId, buyerName, farmerName, bill, mode, entryDate, time, voucherNo, narration, cashTitle, createdBy, saleId, partyId }) {
  const immediate = isImmediateMode(mode);
  const moneyMode = moneyModeOf(mode);
  // The buyer's account is found by id (from ensurePartyAndAccount); by name only as a fallback
  const where = accountId ? `id = ? AND tenant_id = ?` : `tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))`;
  const whereParams = accountId ? [accountId, tenantId] : [tenantId, buyerName];
  if (immediate) {
    await run(`
      UPDATE accounts SET
        total_purchases = total_purchases + ?,
        total_paid = total_paid + ?
      WHERE ${where}
    `, [bill.total, bill.total, ...whereParams]);
    // Paid on the spot: cash goes to the Rokad, UPI/bank to the bank book
    await recordMoney({
      tenantId, direction: 'IN', moneyMode, amount: bill.total,
      title: moneyMode === 'cash' ? cashTitle : cashTitle.replace(/^(Spot |Quick )?Cash /, '$1Bank '),
      date: entryDate, time, refType: 'sale', refId: saleId, partyId: partyId || null, voucherNo, createdBy
    });
  } else {
    await run(`
      UPDATE accounts SET
        total_purchases = total_purchases + ?,
        outstanding_udhaar = outstanding_udhaar + ?
      WHERE ${where}
    `, [bill.total, bill.total, ...whereParams]);
  }

  // Balanced journal lines under one voucher number (Dr = Cr on every line)
  const debitAccount = immediate ? bookAccount(moneyMode) : `${DEBTOR_PREFIX}${buyerName}`;
  const lines = [
    [`${CREDITOR_PREFIX}${farmerName || 'Farmer Produce'}`, bill.gross, narration],
    [DAMI_INCOME_ACCOUNT, bill.dami, `Dami on ${narration}`],
    [LOADING_PALLEDARI_ACCOUNT, bill.loading, `Loading palledari on ${narration}`],
    [MARKET_FEE_PAYABLE_ACCOUNT, bill.marketFee || 0, `Market fee on ${narration}`]
  ];
  for (const [creditAccount, amount, text] of lines) {
    await postJournalLine({ tenantId, voucherNo, date: entryDate, debitAccount, creditAccount, amount, narration: text, createdBy });
  }
}

// Find (or auto-create) the party, and for buyers their Bahi-Khata account, when a name is
// picked or free-typed in QuickTrade, Arrivals or Sales. A partyId chosen from the party master
// is used as-is, so two parties with the same name keep separate ledgers.
// Returns { partyId, accountId } (accountId only for buyers).
async function ensurePartyAndAccount({ tenantId, name, type = 'Buyer', phone = '', location = '', partyId = null }) {
  const cleanName = (name || '').trim();
  if (!cleanName) return { partyId: null, accountId: null };

  let party = null;
  if (partyId) {
    party = await queryOne(`SELECT id, name, short_code FROM parties WHERE id = ? AND tenant_id = ?`, [String(partyId), tenantId]);
    // Only trust the id when it belongs to this firm and is the party that was named
    if (party && nameKey(party.name) !== nameKey(cleanName)) party = null;
  }
  if (!party) {
    party = await queryOne(`
      SELECT id, name, short_code FROM parties
      WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
      ORDER BY CASE WHEN type = ? THEN 0 ELSE 1 END, created_at ASC LIMIT 1
    `, [tenantId, cleanName, type]);
  }

  if (!party) {
    const shortCodeBase = cleanName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase() || 'PTY';
    party = { id: uid('P'), name: cleanName, short_code: `${shortCodeBase}${Math.floor(10 + Math.random() * 89)}` };
    await run(`
      INSERT INTO parties (id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `, [party.id, tenantId, party.short_code, cleanName, type, (phone || '').trim(), (location || '').trim(), type === 'Buyer' ? 100000 : 0]);
  }

  if (type !== 'Buyer') return { partyId: party.id, accountId: null };

  // The account linked to this party; else an unlinked account with the same name (link it now)
  let acc = await queryOne(`SELECT id FROM accounts WHERE tenant_id = ? AND party_id = ?`, [tenantId, party.id]);
  if (!acc) {
    acc = await queryOne(
      `SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?)) AND party_id IS NULL`,
      [tenantId, cleanName]
    );
    if (acc) await run(`UPDATE accounts SET party_id = ? WHERE id = ?`, [party.id, acc.id]);
  }
  if (!acc) {
    acc = { id: uid('ACC') };
    await run(`
      INSERT INTO accounts (id, tenant_id, party_id, party_name, short_code, contact, address, total_purchases, total_paid, outstanding_udhaar, credit_limit, overdue_days, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 100000, 0, 'Good')
    `, [acc.id, tenantId, party.id, cleanName, party.short_code || '', (phone || '').trim(), (location || '').trim()]);
  }
  return { partyId: party.id, accountId: acc.id };
}

// ================= 1. COMMODITIES =================
router.get('/commodities', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const list = await query(`SELECT * FROM commodities WHERE tenant_id = ? ORDER BY name_en ASC`, [tenantId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch commodities.' });
  }
});

router.post('/commodities', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { nameEn, nameHi, category, defaultUnit, unitWeightKg, tareDeductionKg, standardCommissionPct, palledariRatePerUnit } = req.body;
    const cleanName = String(nameEn || '').trim();
    if (!cleanName || cleanName.length > 120) {
      return res.status(400).json({ error: 'Commodity name is required (max 120 characters).' });
    }
    const unitWt = parseFloat(unitWeightKg);
    const tare = parseFloat(tareDeductionKg);
    const commPct = parseFloat(standardCommissionPct);
    const palledari = parseFloat(palledariRatePerUnit);
    const id = 'COMM-' + Date.now();

    await run(`
      INSERT INTO commodities (id, tenant_id, name_en, name_hi, category, default_unit, unit_weight_kg, tare_deduction_kg, standard_commission_pct, palledari_rate_per_unit, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `, [
      id, tenantId, cleanName, String(nameHi || '').slice(0, 120), String(category || 'Fruit').slice(0, 60), String(defaultUnit || 'Box (20kg)').slice(0, 60),
      Number.isFinite(unitWt) && unitWt > 0 ? unitWt : 20,
      Number.isFinite(tare) && tare >= 0 ? tare : 1.0,
      Number.isFinite(commPct) && commPct >= 0 && commPct <= 100 ? commPct : 2.5,
      Number.isFinite(palledari) && palledari >= 0 ? palledari : 10
    ]);

    res.status(201).json({ message: 'Commodity added.', id });
  } catch (err) {
    return sendSafeError(res, err, 'Could not add commodity.');
  }
});

router.put('/commodities/:id', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const { nameEn, nameHi, category, defaultUnit, unitWeightKg, tareDeductionKg, standardCommissionPct, palledariRatePerUnit, active } = req.body;

    const existing = await queryOne(`SELECT id FROM commodities WHERE id = ? AND tenant_id = ?`, [id, tenantId]);
    if (!existing) {
      return res.status(404).json({ error: 'Commodity not found.' });
    }

    await run(`
      UPDATE commodities SET
        name_en = ?,
        name_hi = ?,
        category = ?,
        default_unit = ?,
        unit_weight_kg = ?,
        tare_deduction_kg = ?,
        standard_commission_pct = ?,
        palledari_rate_per_unit = ?,
        active = ?
      WHERE id = ? AND tenant_id = ?
    `, [
      nameEn ? nameEn.trim() : 'Produce',
      nameHi || '',
      category || 'Fruit',
      defaultUnit || 'Box (20kg)',
      parseFloat(unitWeightKg) || 20,
      parseFloat(tareDeductionKg) || 1.0,
      parseFloat(standardCommissionPct) || 2.5,
      parseFloat(palledariRatePerUnit) || 10,
      active !== undefined ? (active ? 1 : 0) : 1,
      id,
      tenantId
    ]);

    res.json({ message: 'Commodity configuration updated.', id });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update commodity.');
  }
});

router.delete('/commodities/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    await run(`DELETE FROM commodities WHERE id = ? AND tenant_id = ?`, [id, tenantId]);
    res.json({ message: 'Commodity deleted.' });
  } catch (err) {
    return sendSafeError(res, err, 'Could not delete commodity.');
  }
});

// ================= 1.1 VARIETIES & GRADES MASTER =================
router.get('/varieties', authenticate, async (req, res) => {
  try {
    const list = await query(`SELECT * FROM varieties WHERE tenant_id = ? ORDER BY name ASC`, [req.user.tenantId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch varieties.' });
  }
});

router.post('/varieties', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { commodityId, commodityName, name, nameHi, grade, defaultRate } = req.body;
    const cleanVar = String(name || '').trim();
    if (!cleanVar || cleanVar.length > 120) return res.status(400).json({ error: 'Variety name is required (max 120 characters).' });

    const defRate = parseFloat(defaultRate);
    const id = 'VAR-' + Date.now();
    await run(`
      INSERT INTO varieties (id, tenant_id, commodity_id, commodity_name, name, name_hi, grade, default_rate)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, tenantId, commodityId || null, commodityName || '', cleanVar, nameHi || '', grade || 'Grade A', Number.isFinite(defRate) && defRate >= 0 ? defRate : 0]);

    res.status(201).json({ message: 'Variety added.', id });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to add variety.');
  }
});

router.put('/varieties/:id', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const { commodityId, commodityName, name, nameHi, grade, defaultRate } = req.body;

    await run(`
      UPDATE varieties SET
        commodity_id = COALESCE(?, commodity_id),
        commodity_name = COALESCE(?, commodity_name),
        name = COALESCE(?, name),
        name_hi = COALESCE(?, name_hi),
        grade = COALESCE(?, grade),
        default_rate = COALESCE(?, default_rate)
      WHERE id = ? AND tenant_id = ?
    `, [commodityId || null, commodityName || null, name ? name.trim().slice(0, 120) : null, nameHi || null, grade || null, defaultRate !== undefined ? parseFloat(defaultRate) : null, id, tenantId]);

    res.json({ message: 'Variety updated.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update variety.');
  }
});

router.delete('/varieties/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    await run(`DELETE FROM varieties WHERE id = ? AND tenant_id = ?`, [req.params.id, req.user.tenantId]);
    res.json({ message: 'Variety removed.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to delete variety.');
  }
});

// ================= 1.2 EXPENSE HEADS MASTER (कटौती व खर्चे) =================
router.get('/expenses', authenticate, async (req, res) => {
  try {
    const list = await query(`SELECT * FROM expense_heads WHERE tenant_id = ? ORDER BY target ASC, name ASC`, [req.user.tenantId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch expense heads.' });
  }
});

router.post('/expenses', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { name, hindiName, target, type, defaultAmount, isMandatory } = req.body;
    const cleanExp = String(name || '').trim();
    if (!cleanExp || cleanExp.length > 120) return res.status(400).json({ error: 'Expense head name is required (max 120 characters).' });

    const defAmt = parseFloat(defaultAmount);
    const id = 'EXP-' + Date.now();
    await run(`
      INSERT INTO expense_heads (id, tenant_id, name, hindi_name, target, type, default_amount, is_mandatory, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `, [id, tenantId, cleanExp, hindiName || '', target || 'farmer', type || 'per_unit', Number.isFinite(defAmt) && defAmt >= 0 ? defAmt : 0, isMandatory ? 1 : 0]);

    res.status(201).json({ message: 'Expense head created.', id });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to create expense head.');
  }
});

router.put('/expenses/:id', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const { name, hindiName, target, type, defaultAmount, isMandatory, isActive } = req.body;

    await run(`
      UPDATE expense_heads SET
        name = COALESCE(?, name),
        hindi_name = COALESCE(?, hindi_name),
        target = COALESCE(?, target),
        type = COALESCE(?, type),
        default_amount = COALESCE(?, default_amount),
        is_mandatory = COALESCE(?, is_mandatory),
        is_active = COALESCE(?, is_active)
      WHERE id = ? AND tenant_id = ?
    `, [
      name ? name.trim().slice(0, 120) : null,
      hindiName || null,
      target || null,
      type || null,
      defaultAmount !== undefined ? parseFloat(defaultAmount) : null,
      isMandatory !== undefined ? (isMandatory ? 1 : 0) : null,
      isActive !== undefined ? (isActive ? 1 : 0) : null,
      id,
      tenantId
    ]);

    res.json({ message: 'Expense head updated.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update expense head.');
  }
});

router.delete('/expenses/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    await run(`DELETE FROM expense_heads WHERE id = ? AND tenant_id = ?`, [req.params.id, req.user.tenantId]);
    res.json({ message: 'Expense head deleted.' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to delete expense head.');
  }
});

// ================= 2. PARTIES (Farmers & Buyers) =================
router.get('/parties', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const list = await query(`SELECT * FROM parties WHERE tenant_id = ? ORDER BY name ASC`, [tenantId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch parties.' });
  }
});

router.post('/parties', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { 
      shortCode, name, type, mobile, address, creditLimit,
      bankName, accountNo, ifsc, upiId, accountHolder,
      pan, gstin, state, city, pincode, fatherName, alternateMobile,
      paymentTermsDays, openingBalance, balanceType
    } = req.body;

    if (!name || !name.trim() || name.trim().length > 150) {
      return res.status(400).json({ error: 'Party name is required (max 150 characters).' });
    }

    const rawType = String(type || 'Buyer').trim();
    const normalizedType = rawType.toLowerCase() === 'farmer' ? 'Farmer' : rawType.toLowerCase() === 'agent' ? 'Agent' : rawType.toLowerCase() === 'driver' ? 'Driver' : 'Buyer';

    let cleanCode = (shortCode || '').trim().toUpperCase();
    if (cleanCode) {
      const existing = await queryOne(`SELECT id FROM parties WHERE tenant_id = ? AND short_code = ?`, [tenantId, cleanCode]);
      if (existing) {
        return res.status(409).json({ error: `Short code "${cleanCode}" already exists.` });
      }
    } else {
      const prefix = name.trim().replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase() || 'P';
      cleanCode = `${prefix}${Math.floor(100 + Math.random() * 900)}`;
      const existing = await queryOne(`SELECT id FROM parties WHERE tenant_id = ? AND short_code = ?`, [tenantId, cleanCode]);
      if (existing) {
        cleanCode = `${prefix}${Date.now().toString().slice(-4)}`;
      }
    }

    const id = uid('P');
    await run(`
      INSERT INTO parties (
        id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance,
        bank_name, account_no, ifsc, upi_id, account_holder,
        pan, gstin, state, city, pincode, father_name, alternate_mobile,
        payment_terms_days, opening_balance, balance_type
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id, tenantId, cleanCode, name.trim(), normalizedType, (mobile || '').trim(), address || '', 
      parseFloat(creditLimit) || 0, parseFloat(openingBalance) || 0,
      bankName || '', accountNo || '', ifsc || '', upiId || '', accountHolder || name.trim(),
      pan || '', gstin || '', state || 'Delhi', city || 'Delhi', pincode || '', 
      fatherName || '', alternateMobile || '', parseInt(paymentTermsDays) || 15,
      parseFloat(openingBalance) || 0, balanceType || 'Dr'
    ]);

    // If Buyer, also create entry in accounts table if not present
    if (normalizedType === 'Buyer') {
      // An existing unlinked account with this name is linked to the new party; a name already
      // linked to another party gets its own account, so the two ledgers never mix
      const accExists = await queryOne(
        `SELECT id, party_id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?)) AND (party_id IS NULL OR party_id = ?)`,
        [tenantId, name.trim(), id]
      );
      if (accExists) {
        if (!accExists.party_id) await run(`UPDATE accounts SET party_id = ? WHERE id = ?`, [id, accExists.id]);
      } else {
        await run(`
          INSERT INTO accounts (id, tenant_id, party_id, party_name, short_code, contact, address, credit_limit, outstanding_udhaar)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          uid('ACC'), tenantId, id, name.trim(), cleanCode, (mobile || '').trim(), address || '',
          parseFloat(creditLimit) || 0, parseFloat(openingBalance) || 0
        ]);
      }
    }

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'CREATE_PARTY',
      entityType: 'party',
      entityId: id,
      details: `Created party ${name.trim()} (${type || 'Buyer'}) [${cleanCode}]`,
      ipAddress: req.ip
    });

    res.status(201).json({ message: 'Party registered.', id, shortCode: cleanCode });
  } catch (err) {
    return sendSafeError(res, err, 'Could not create party.');
  }
});

router.post('/parties/import', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { parties } = req.body;
    if (!Array.isArray(parties) || parties.length === 0) {
      return res.status(400).json({ error: 'No parties provided for import.' });
    }
    if (parties.length > 500) {
      return res.status(400).json({ error: 'Maximum 500 parties allowed per import batch.' });
    }

    let importedCount = 0;
    const existingList = await query(`SELECT short_code FROM parties WHERE tenant_id = ?`, [tenantId]);
    const existingCodes = new Set(existingList.map(p => (p.short_code || '').toUpperCase()));

    for (const p of parties) {
      const name = (p.name || '').trim();
      if (!name) continue;

      let type = (p.type || 'Buyer').trim();
      if (!['Buyer', 'Farmer', 'Agent'].includes(type)) {
        type = 'Buyer';
      }

      // Generate or normalize short code
      let code = (p.shortCode || p.short_code || '').trim().toUpperCase();
      if (!code) {
        const initials = name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'PTY';
        code = initials + Math.floor(100 + Math.random() * 900);
      }
      // Ensure unique code
      let counter = 1;
      let finalCode = code;
      while (existingCodes.has(finalCode)) {
        finalCode = `${code.slice(0, 4)}${counter++}`;
      }
      existingCodes.add(finalCode);

      const id = 'P-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
      const creditLimit = parseFloat(p.creditLimit || p.credit_limit) || 0;
      const openingBalance = parseFloat(p.openingBalance || p.opening_balance) || 0;
      const balanceType = p.balanceType || p.balance_type || 'Dr';

      await run(`
        INSERT INTO parties (
          id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance,
          bank_name, account_no, ifsc, upi_id, account_holder,
          pan, gstin, state, city, pincode, father_name, alternate_mobile,
          payment_terms_days, opening_balance, balance_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id, tenantId, finalCode, name, type, (p.mobile || '').toString().trim(), (p.address || '').trim(),
        creditLimit, openingBalance,
        p.bankName || p.bank_name || '', p.accountNo || p.account_no || '', p.ifsc || '', p.upiId || p.upi_id || '', p.accountHolder || p.account_holder || name,
        p.pan || '', p.gstin || '', p.state || 'Delhi', p.city || 'Delhi', p.pincode || '',
        p.fatherName || p.father_name || '', p.alternateMobile || p.alternate_mobile || '', parseInt(p.paymentTermsDays || p.payment_terms_days) || 15,
        openingBalance, balanceType
      ]);

      if (type === 'Buyer') {
        const accExists = await queryOne(
          `SELECT id, party_id FROM accounts WHERE tenant_id = ? AND party_name = ? AND party_id IS NULL`, [tenantId, name]
        );
        if (accExists) {
          await run(`UPDATE accounts SET party_id = ? WHERE id = ?`, [id, accExists.id]);
        } else {
          await run(`
            INSERT INTO accounts (id, tenant_id, party_id, party_name, short_code, contact, address, credit_limit, outstanding_udhaar)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            'ACC-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900), tenantId, id, name, finalCode, (p.mobile || '').toString().trim(), (p.address || '').trim(),
            creditLimit, openingBalance
          ]);
        }
      }

      importedCount++;
    }

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'IMPORT_PARTIES',
      entityType: 'party',
      entityId: null,
      details: `Batch imported ${importedCount} parties`,
      ipAddress: req.ip
    });

    res.json({ message: `Imported ${importedCount} parties.`, importedCount });
  } catch (err) {
    return sendSafeError(res, err, 'Party import failed.');
  }
});

router.put('/parties/:id', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    const { 
      shortCode, name, type, mobile, address, creditLimit,
      bankName, accountNo, ifsc, upiId, accountHolder,
      pan, gstin, state, city, pincode, fatherName, alternateMobile,
      paymentTermsDays, openingBalance, balanceType
    } = req.body;

    await run(`
      UPDATE parties SET
        short_code = COALESCE(?, short_code),
        name = COALESCE(?, name),
        type = COALESCE(?, type),
        mobile = COALESCE(?, mobile),
        address = COALESCE(?, address),
        credit_limit = COALESCE(?, credit_limit),
        bank_name = COALESCE(?, bank_name),
        account_no = COALESCE(?, account_no),
        ifsc = COALESCE(?, ifsc),
        upi_id = COALESCE(?, upi_id),
        account_holder = COALESCE(?, account_holder),
        pan = COALESCE(?, pan),
        gstin = COALESCE(?, gstin),
        state = COALESCE(?, state),
        city = COALESCE(?, city),
        pincode = COALESCE(?, pincode),
        father_name = COALESCE(?, father_name),
        alternate_mobile = COALESCE(?, alternate_mobile),
        payment_terms_days = COALESCE(?, payment_terms_days),
        opening_balance = COALESCE(?, opening_balance),
        balance_type = COALESCE(?, balance_type)
      WHERE id = ? AND tenant_id = ?
    `, [
      shortCode ? shortCode.trim().toUpperCase() : null,
      name ? name.trim() : null,
      type || null,
      mobile || null,
      address || null,
      creditLimit !== undefined ? parseFloat(creditLimit) : null,
      bankName || null,
      accountNo || null,
      ifsc || null,
      upiId || null,
      accountHolder || null,
      pan || null,
      gstin || null,
      state || null,
      city || null,
      pincode || null,
      fatherName || null,
      alternateMobile || null,
      paymentTermsDays !== undefined ? parseInt(paymentTermsDays) : null,
      openingBalance !== undefined ? parseFloat(openingBalance) : null,
      balanceType || null,
      id,
      tenantId
    ]);

    // Update the party's account: the one linked by party_id, else (older data) by code or name
    const accountFields = [
      name ? name.trim() : null,
      shortCode ? shortCode.trim().toUpperCase() : null,
      mobile || null,
      address || null,
      creditLimit !== undefined ? parseFloat(creditLimit) : null
    ];
    const setAccount = `
      UPDATE accounts SET
        party_name = COALESCE(?, party_name),
        short_code = COALESCE(?, short_code),
        contact = COALESCE(?, contact),
        address = COALESCE(?, address),
        credit_limit = COALESCE(?, credit_limit)`;
    const linked = await run(`${setAccount} WHERE tenant_id = ? AND party_id = ?`, [...accountFields, tenantId, id]);
    if (!(linked && linked.changes > 0) && (shortCode || name)) {
      await run(`${setAccount} WHERE tenant_id = ? AND party_id IS NULL AND (short_code = ? OR party_name = ?)`, [
        ...accountFields,
        tenantId,
        shortCode ? shortCode.trim().toUpperCase() : '',
        name ? name.trim() : ''
      ]);
    }

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'UPDATE_PARTY',
      entityType: 'party',
      entityId: id,
      details: `Updated party ${name || id}`,
      ipAddress: req.ip
    });

    res.json({ message: 'Party details updated.', id });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update party.');
  }
});

router.delete('/parties/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    await run(`DELETE FROM parties WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'DELETE_PARTY',
      entityType: 'party',
      entityId: req.params.id,
      details: `Deleted party ID: ${req.params.id}`,
      ipAddress: req.ip
    });

    res.json({ message: 'Party deleted.' });
  } catch (err) {
    return sendSafeError(res, err, 'Could not delete party.');
  }
});

// ================= 3. INWARD ARRIVALS (गाड़ी आवक) =================
// Optional filters: fromDate, toDate, q (truck / farmer / lot / commodity / agent), status (open | done);
// paged with ?paged=1&limit=&offset= (see utils/paging.js)
router.get('/arrivals', authenticate, async (req, res) => {
  try {
    // Cancelled arrivals stay on record; they are listed only when asked for
    const withCancelled = req.query.includeCancelled === '1' || req.query.includeCancelled === 'true';
    let where = `a.tenant_id = ?${withCancelled ? '' : ` AND COALESCE(a.status, '') != 'Cancelled'`}`;
    const params = [req.user.tenantId];
    const from = filterDate(req.query.fromDate);
    const to = filterDate(req.query.toDate);
    if (from) { where += ` AND a.date >= ?`; params.push(from); }
    if (to) { where += ` AND a.date <= ?`; params.push(to); }
    const q = searchTerm(req.query.q);
    if (q) {
      where += ` AND (LOWER(COALESCE(a.truck_no, '')) LIKE ? OR LOWER(COALESCE(a.farmer_name, '')) LIKE ? OR LOWER(COALESCE(a.lot_id, '')) LIKE ?
        OR LOWER(COALESCE(a.manual_lot_no, '')) LIKE ? OR LOWER(COALESCE(a.commodity, '')) LIKE ? OR LOWER(COALESCE(a.agent_name, '')) LIKE ?)`;
      params.push(q, q, q, q, q, q);
    }
    if (req.query.status === 'open') where += ` AND COALESCE(l.remaining_quantity, 0) > 0`;
    if (req.query.status === 'done') where += ` AND COALESCE(l.remaining_quantity, 0) <= 0`;

    // lot_remaining / lot_wastage: what is left of the arrival's lot after sales and wastage
    const base = `FROM arrivals a LEFT JOIN sales_lots l ON l.id = a.lot_id AND l.tenant_id = a.tenant_id WHERE ${where}`;
    const paging = readPaging(req.query);
    const list = await query(
      `SELECT a.*, l.remaining_quantity AS lot_remaining, l.wastage_qty AS lot_wastage ${base}
       ORDER BY a.date DESC, a.time DESC, a.id DESC${paging ? ` LIMIT ${paging.limit} OFFSET ${paging.offset}` : ''}`,
      params
    );
    let total = list.length;
    let summary = null;
    if (paging) {
      // Totals of the whole filtered register, for the screen's metric cards
      const agg = await queryOne(
        `SELECT COUNT(*) AS n, COALESCE(SUM(a.quantity), 0) AS bags,
                COALESCE(SUM(COALESCE(l.remaining_quantity, a.quantity)), 0) AS remaining,
                COALESCE(SUM(a.total_freight), 0) AS freight,
                COALESCE(SUM(a.quantity * COALESCE(a.arrival_rate, 0)), 0) AS arrival_value ${base}`,
        params
      );
      total = parseInt(agg.n, 10) || 0;
      summary = {
        bags: Number(agg.bags) || 0,
        remaining: Number(agg.remaining) || 0,
        freight: Number(agg.freight) || 0,
        arrivalValue: Number(agg.arrival_value) || 0
      };
    }
    return sendList(res, paging, list.map(a => ({ ...a, date: toDateStr(a.date) || a.date })), total, summary ? { summary } : {});
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch arrivals.');
  }
});

router.post('/arrivals', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    // Monthly gaadi limit of the agency's plan
    try { await assertConsignmentQuota(req, tenantId); } catch (e) { if (sendPlanError(res, e)) return; throw e; }
    const truck = (req.body.truckNo || req.body.truck_no || '').trim().toUpperCase();
    const dName = req.body.driverName || req.body.driver_name || '';
    const dPhone = req.body.driverPhone || req.body.driver_mobile || '';
    const fName = req.body.farmerName || req.body.farmer_name || 'Farmer';
    const fPhone = req.body.farmerPhone || req.body.farmer_mobile || '';
    const fLoc = req.body.farmerLocation || req.body.source_location || '';
    const agentName = (req.body.agentName || req.body.agent_name || '').trim();
    const agentPhone = (req.body.agentPhone || req.body.agent_phone || '').trim();
    const comm = req.body.commodity || req.body.commodity_name || 'Produce';
    const varName = req.body.variety || '';
    const qty = Math.max(1, parseInt(req.body.quantity || req.body.bags, 10) || 1);
    const u = await unitForProduce(tenantId, comm, req.body.unit);
    const rawTotalF = parseFloat(req.body.totalFreight || req.body.freight_amount);
    const rawAdvF = parseFloat(req.body.freightAdvance || req.body.advance_paid);
    const rawArrRate = parseFloat(req.body.arrivalRate || req.body.arrival_rate);
    const totalF = Number.isFinite(rawTotalF) && rawTotalF >= 0 ? rawTotalF : 0;
    const advF = Number.isFinite(rawAdvF) && rawAdvF >= 0 ? rawAdvF : 0;
    const balF = Math.max(0, totalF - advF);
    const arrRate = Number.isFinite(rawArrRate) && rawArrRate >= 0 ? rawArrRate : 0;
    const totalArrAmount = qty * arrRate;
    const id = uid('ARV');
    const manualLotNo = (req.body.manualLotNo || req.body.lotNumber || req.body.manual_lot_no || '').trim();
    let lotId = id.replace('ARV-', 'LOT-');
    if (manualLotNo) {
      const existingLot = await queryOne(`SELECT id FROM sales_lots WHERE id = ?`, [manualLotNo]);
      lotId = existingLot ? uid('LOT-' + manualLotNo.replace(/[^a-zA-Z0-9_-]/g, '')) : manualLotNo;
    }
    const customExpStr = req.body.customExpenses ? (typeof req.body.customExpenses === 'string' ? req.body.customExpenses : JSON.stringify(req.body.customExpenses)) : null;

    const entryDate = cleanDate(req.body.entryDate || req.body.date);
    const currentTime = nowTimeIST();

    const inwardType = (req.body.inwardType || req.body.inward_type || 'direct').trim();
    const storageLocation = (req.body.storageLocation || req.body.storage_location || '').trim();
    const driverCratesIn = parseInt(req.body.driverCratesIn || req.body.driver_crates_in, 10) || 0;
    const driverCratesOut = parseInt(req.body.driverCratesOut || req.body.driver_crates_out, 10) || 0;
    const driverCratesBal = driverCratesIn - driverCratesOut;
    const farmerCratesIn = parseInt(req.body.farmerCratesIn || req.body.farmer_crates_in, 10) || 0;
    const farmerCratesReturned = parseInt(req.body.farmerCratesReturned || req.body.farmer_crates_returned, 10) || 0;
    const farmerCratesBal = farmerCratesIn - farmerCratesReturned;
    const freightPaymentMode = (req.body.freightPaymentMode || req.body.freight_payment_mode || 'cash').trim();

    await withTransaction(async () => {
      let farmerPartyId = null;
      if (fName && fName !== 'Farmer') {
        ({ partyId: farmerPartyId } = await ensurePartyAndAccount({
          tenantId, name: fName, type: 'Farmer', phone: fPhone, location: fLoc, partyId: req.body.farmerPartyId || null
        }));
      }

      await run(`
        INSERT INTO arrivals (
          id, tenant_id, date, time, truck_no, driver_name, driver_phone, farmer_name, farmer_phone, farmer_location,
          commodity, variety, quantity, unit, total_freight, freight_advance_paid, freight_balance, arrival_rate,
          total_arrival_amount, status, transferred_to_lot, lot_id, manual_lot_no, custom_expenses, agent_name, agent_phone,
          inward_type, storage_location, driver_crates_in, driver_crates_out, driver_crates_balance,
          farmer_crates_in, farmer_crates_returned, farmer_crates_balance, freight_payment_mode, farmer_party_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ready for Sale', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id, tenantId, entryDate, currentTime, truck, dName, dPhone,
        fName, fPhone, fLoc, comm, varName,
        qty, u, totalF, advF, balF, arrRate, totalArrAmount, lotId,
        manualLotNo || null, customExpStr, agentName || null, agentPhone || null,
        inwardType, storageLocation || null, driverCratesIn, driverCratesOut, driverCratesBal,
        farmerCratesIn, farmerCratesReturned, farmerCratesBal, freightPaymentMode, farmerPartyId
      ]);

      // Create corresponding sales lot
      await run(`
        INSERT INTO sales_lots (id, tenant_id, arrival_id, commodity_name, variety, farmer_name, farmer_location, farmer_phone, total_quantity, remaining_quantity, unit, arrival_rate, truck_no, freight_advance_paid, custom_expenses, status, agent_name, inward_type, storage_location, crates_balance, farmer_party_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)
      `, [
        lotId, tenantId, id, comm, varName, fName, fLoc,
        fPhone, qty, qty, u, arrRate, truck, advF, customExpStr, agentName || null,
        inwardType, storageLocation || null, driverCratesIn || qty, farmerPartyId
      ]);

      // Log Driver & Farmer Crate Transactions for real-time crate ledger
      if (driverCratesIn > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'driver', ?, ?, 'Driver', ?, 'RECEIVED', ?, 'arrival', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, dName, dPhone, truck, driverCratesIn, id, `Loaded crates inward with vehicle ${truck}`]);
      }
      if (driverCratesOut > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'driver', ?, ?, 'Driver', ?, 'GIVEN', ?, 'empty_return', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, dName, dPhone, truck, driverCratesOut, id, `Empty crates returned to driver ${dName} (${truck})`]);
      }
      if (farmerCratesIn > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Farmer', NULL, 'RECEIVED', ?, 'arrival', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, fName, fPhone, farmerCratesIn, id, `Produce received in ${farmerCratesIn} grower crates`]);
      }
      if (farmerCratesReturned > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Farmer', NULL, 'GIVEN', ?, 'empty_return', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, fName, fPhone, farmerCratesReturned, id, `Empty crates returned to grower ${fName}`]);
      }

      // Freight advance paid now (cash or bank) leaves the Rokad / bank book
      await postFreightAdvance({
        tenantId, arrivalId: id, truck, driverName: dName, farmerName: fName, amount: advF,
        freightMode: freightPaymentMode, entryDate, time: currentTime, createdBy: req.user.name || null
      });
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'CREATE_ARRIVAL',
      entityType: 'arrival',
      entityId: id,
      details: `Arrival logged: ${truck} - ${fName}${agentName ? ` (Agent: ${agentName})` : ''}, ${qty} ${u} of ${comm}, Lot #${lotId}, Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.status(201).json({ message: 'Truck arrival logged & Sales Lot created.', id, lotId, arrivalRate: arrRate, totalArrivalAmount: totalArrAmount, manualLotNo, entryDate });
  } catch (err) {
    return sendSafeError(res, err, 'Could not log truck arrival.');
  }
});

// ================= 4. SALES LOTS & MULTI-BUYER SPLIT SALES =================
// Optional filters: status (live | sold | all), fromDate / toDate (lot created), q (lot / farmer /
// commodity / truck); paged with ?paged=1&limit=&offset=. Live lots are always listed first.
router.get('/lots', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    let where = `tenant_id = ? AND COALESCE(status, '') != 'cancelled'`;
    const params = [tenantId];
    const status = String(req.query.status || 'all').toLowerCase();
    if (status === 'live') where += ` AND remaining_quantity > 0`;
    if (status === 'sold') where += ` AND remaining_quantity <= 0`;
    const from = filterDate(req.query.fromDate);
    const to = filterDate(req.query.toDate);
    // Lots carry no business date of their own: the arrival's date is used, else when the lot was made
    const lotDate = `COALESCE((SELECT a.date FROM arrivals a WHERE a.id = sales_lots.arrival_id), DATE(sales_lots.created_at))`;
    if (from) { where += ` AND ${lotDate} >= ?`; params.push(from); }
    if (to) { where += ` AND ${lotDate} <= ?`; params.push(to); }
    const q = searchTerm(req.query.q);
    if (q) {
      where += ` AND (LOWER(id) LIKE ? OR LOWER(COALESCE(farmer_name, '')) LIKE ? OR LOWER(COALESCE(commodity_name, '')) LIKE ? OR LOWER(COALESCE(truck_no, '')) LIKE ?)`;
      params.push(q, q, q, q);
    }
    const paging = readPaging(req.query);
    const lots = await query(
      `SELECT * FROM sales_lots WHERE ${where}
       ORDER BY CASE WHEN remaining_quantity > 0 THEN 0 ELSE 1 END, created_at DESC, id DESC${paging ? ` LIMIT ${paging.limit} OFFSET ${paging.offset}` : ''}`,
      params
    );
    const total = paging ? parseInt((await queryOne(`SELECT COUNT(*) AS n FROM sales_lots WHERE ${where}`, params)).n, 10) || 0 : lots.length;

    // Active sales of the listed lots (cancelled sales stay on record but no longer count)
    const byLot = {};
    if (lots.length) {
      const ids = lots.map(l => l.id);
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const sales = await query(
          `SELECT * FROM split_sales WHERE tenant_id = ? AND lot_id IN (${chunk.map(() => '?').join(', ')}) AND ${ACTIVE_SALE} ORDER BY created_at ASC`,
          [tenantId, ...chunk]
        );
        sales.forEach(s => { (byLot[s.lot_id] = byLot[s.lot_id] || []).push({ ...s, date: toDateStr(s.date) || s.date }); });
      }
    }
    for (let lot of lots) {
      lot.splitSales = byLot[lot.id] || [];
    }

    return sendList(res, paging, lots, total);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch sales lots.');
  }
});

// ================= 4.1 LOT WASTAGE / SHORTAGE (kharab maal) =================
// Units that rotted, went short on weighing or went back to the farmer are written off the lot,
// so it no longer shows as live stock. The farmer's patti then settles only what was sold.
const ADJUST_TYPES = ['wastage', 'shortage', 'returned'];

router.get('/lots/:id/adjustments', authenticate, async (req, res) => {
  try {
    const rows = await query(
      `SELECT * FROM lot_adjustments WHERE tenant_id = ? AND lot_id = ? ORDER BY date DESC, created_at DESC, id DESC`,
      [req.user.tenantId, req.params.id]
    );
    res.json(rows.map(r => ({ ...r, date: toDateStr(r.date) })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch lot adjustments.');
  }
});

router.post('/lots/:id/wastage', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const lotId = req.params.id;
    const qty = parseInt(req.body.quantity, 10) || 0;
    const type = ADJUST_TYPES.includes(req.body.type) ? req.body.type : 'wastage';
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    const date = cleanDate(req.body.date);
    if (qty <= 0) return res.status(400).json({ error: 'Quantity must be at least 1.', code: 'INVALID_QTY' });

    let result;
    await withTransaction(async () => {
      const lot = await queryOne(`SELECT * FROM sales_lots WHERE id = ? AND tenant_id = ?`, [lotId, tenantId]);
      if (!lot || lot.status === 'cancelled') throw fail(404, 'Lot not found.');
      const patti = await queryOne(
        `SELECT settlement_no FROM farmer_settlements WHERE tenant_id = ? AND lot_id = ? AND status != 'Cancelled'`,
        [tenantId, lotId]
      );
      if (patti) throw fail(409, `Kisan Patti ${patti.settlement_no} is already made for this lot.`, { code: 'PATTI_EXISTS' });
      // Only stock that is still unsold can be written off (guards against a sale made at the same time)
      const upd = await run(`
        UPDATE sales_lots SET
          remaining_quantity = remaining_quantity - ?,
          wastage_qty = COALESCE(wastage_qty, 0) + ?,
          status = CASE WHEN remaining_quantity - ? <= 0 THEN 'sold' ELSE status END
        WHERE id = ? AND tenant_id = ? AND remaining_quantity >= ?
      `, [qty, qty, qty, lotId, tenantId, qty]);
      if (upd.changes !== 1) {
        throw fail(400, `Only ${parseInt(lot.remaining_quantity, 10) || 0} units of this lot are unsold.`, { code: 'QTY_MORE_THAN_STOCK' });
      }
      const fresh = await queryOne(`SELECT remaining_quantity FROM sales_lots WHERE id = ?`, [lotId]);
      if (fresh && (parseInt(fresh.remaining_quantity, 10) || 0) <= 0 && lot.arrival_id) {
        await run(`UPDATE arrivals SET status = 'Sold Out' WHERE id = ? AND tenant_id = ? AND status = 'Ready for Sale'`, [lot.arrival_id, tenantId]);
      }
      const id = uid('ADJ');
      await run(`
        INSERT INTO lot_adjustments (id, tenant_id, lot_id, date, quantity, type, reason, status, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?)
      `, [id, tenantId, lotId, date, qty, type, reason || null, req.user.name || null]);
      result = { id, remaining: fresh ? parseInt(fresh.remaining_quantity, 10) || 0 : 0 };
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'LOT_WASTAGE', entityType: 'sales_lot', entityId: lotId,
      details: `${qty} units written off lot ${lotId} as ${type}${reason ? `: ${reason}` : ''}, Date: ${date}`,
      ipAddress: req.ip
    });
    res.status(201).json({ message: `${qty} units written off as ${type}.`, ...result });
  } catch (err) {
    return sendKnownError(res, err, 'Could not record the wastage.');
  }
});

// Undo a wastage entry (admin): the units come back into the lot as unsold stock
router.post('/lot-adjustments/:id/cancel', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });
    let adj;
    await withTransaction(async () => {
      adj = await queryOne(`SELECT * FROM lot_adjustments WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
      if (!adj) throw fail(404, 'Entry not found.');
      if (adj.status === 'Cancelled') throw fail(400, 'This entry is already cancelled.', { code: 'ALREADY_CANCELLED' });
      const patti = await queryOne(
        `SELECT settlement_no FROM farmer_settlements WHERE tenant_id = ? AND lot_id = ? AND status != 'Cancelled'`,
        [tenantId, adj.lot_id]
      );
      if (patti) throw fail(409, `Kisan Patti ${patti.settlement_no} is made for this lot. Cancel the patti first.`, { code: 'PATTI_EXISTS' });
      const qty = parseInt(adj.quantity, 10) || 0;
      await run(`
        UPDATE sales_lots SET remaining_quantity = remaining_quantity + ?,
          wastage_qty = CASE WHEN COALESCE(wastage_qty, 0) - ? > 0 THEN COALESCE(wastage_qty, 0) - ? ELSE 0 END,
          status = 'live'
        WHERE id = ? AND tenant_id = ?
      `, [qty, qty, qty, adj.lot_id, tenantId]);
      await run(`UPDATE arrivals SET status = 'Ready for Sale' WHERE tenant_id = ? AND lot_id = ? AND status = 'Sold Out'`, [tenantId, adj.lot_id]);
      await run(`
        UPDATE lot_adjustments SET status = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
        WHERE id = ?
      `, [req.user.name || null, reason, adj.id]);
    });
    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_LOT_WASTAGE', entityType: 'sales_lot', entityId: adj.lot_id,
      details: `Wastage entry ${adj.id} (${adj.quantity} units) on lot ${adj.lot_id} cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `${adj.quantity} units are back in lot ${adj.lot_id}.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the wastage entry.');
  }
});

router.post('/lots/:id/split', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const lotId = req.params.id;
    const { buyerName, buyerContact, quantity, rate, paymentMode, customExpenses } = req.body;

    const lot = await queryOne(`SELECT * FROM sales_lots WHERE id = ? AND tenant_id = ?`, [lotId, tenantId]);
    if (!lot) return res.status(404).json({ error: 'Lot not found.' });

    const qty = parseInt(quantity !== undefined ? quantity : req.body.qty, 10) || 0;
    const r = parseFloat(rate);
    if (!Number.isFinite(r) || r < 0) {
      return res.status(400).json({ error: 'Valid non-negative rate is required.' });
    }
    const lotArrRate = parseFloat(lot.arrival_rate) || 0;
    if (qty <= 0 || qty > lot.remaining_quantity) {
      return res.status(400).json({ error: `Quantity must be between 1 and ${lot.remaining_quantity}` });
    }

    const cleanBuyerName = (buyerName || '').trim();
    if (!cleanBuyerName) {
      return res.status(400).json({ error: 'Buyer name is required.' });
    }

    // Per bag/crate, or per kg / quintal of net weight (gross weight - katauti)
    const amt = saleAmount({
      quantity: qty, rate: r, rateBasis: req.body.rateBasis,
      grossWeight: req.body.grossWeight, tareWeight: req.body.tareWeight
    });
    const saleValue = amt.gross;
    const saleId = uid('SL');
    const customExpStr = customExpenses ? (typeof customExpenses === 'string' ? customExpenses : JSON.stringify(customExpenses)) : null;

    const entryDate = cleanDate(req.body.entryDate || req.body.date);
    const currentTime = nowTimeIST();

    const buyerCratesIssued = parseInt(req.body.buyerCratesIssued || req.body.buyer_crates_issued || req.body.cratesIssued, 10) || 0;
    const buyerCratesReturned = parseInt(req.body.buyerCratesReturned || req.body.buyer_crates_returned || req.body.cratesReturned, 10) || 0;
    const storageLoc = (req.body.storageLocation || req.body.storage_location || lot.storage_location || '').trim();
    const modeStr = String(paymentMode || 'Credit (7 Days)').trim();
    const tenantRow = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
    const rates = tenantRates(tenantRow);
    const damiPct = saleDamiPct(req.body.damiPct, rates);
    const bill = buyerBill(qty, r, damiPct, rates, saleValue);

    let newRemaining = 0;
    const autoVoucherNo = uid('JV-SL');
    await withTransaction(async () => {
      // Take the quantity from the lot only if it is still available (guards against two users selling the same stock)
      const lotUpdate = await run(`
        UPDATE sales_lots SET
          remaining_quantity = remaining_quantity - ?,
          status = CASE WHEN remaining_quantity - ? <= 0 THEN 'sold' ELSE 'live' END,
          crates_balance = CASE WHEN COALESCE(crates_balance, 0) - ? > 0 THEN COALESCE(crates_balance, 0) - ? ELSE 0 END
        WHERE id = ? AND tenant_id = ? AND remaining_quantity >= ?
      `, [qty, qty, buyerCratesIssued, buyerCratesIssued, lotId, tenantId, qty]);
      if (lotUpdate.changes !== 1) {
        throw Object.assign(new Error('Lot quantity changed'), { status: 409, code: 'LOT_QTY_CHANGED' });
      }
      const freshLot = await queryOne(`SELECT remaining_quantity FROM sales_lots WHERE id = ?`, [lotId]);
      newRemaining = freshLot ? freshLot.remaining_quantity : 0;

      const buyer = await ensurePartyAndAccount({
        tenantId, name: cleanBuyerName, type: 'Buyer', phone: buyerContact || '', partyId: req.body.buyerPartyId || null
      });

      // Insert split sale with date and crate tracking
      await run(`
        INSERT INTO split_sales (id, lot_id, tenant_id, sale_code, buyer_name, buyer_contact, quantity, rate, arrival_rate, gross_amount, time, payment_mode, custom_expenses, date, buyer_crates_issued, buyer_crates_returned, storage_location, dami_pct, dami_amount, loading_amount, bill_amount, party_id, voucher_no, status, rate_basis, gross_weight, tare_weight, net_weight, market_fee_amount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?)
      `, [saleId, lotId, tenantId, saleId, cleanBuyerName, buyerContact || '', qty, r, lotArrRate, saleValue, currentTime, modeStr, customExpStr, entryDate, buyerCratesIssued, buyerCratesReturned, storageLoc || null, damiPct, bill.dami, bill.loading, bill.total, buyer.partyId, autoVoucherNo, amt.rateBasis, amt.grossWeight, amt.tareWeight, amt.netWeight, bill.marketFee]);

      // Record Buyer Crate Transactions
      if (buyerCratesIssued > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Buyer', NULL, 'GIVEN', ?, 'sale', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, cleanBuyerName, buyerContact || '', buyerCratesIssued, saleId, `Dispatched with produce sale [Lot #${lotId}]`]);
      }
      if (buyerCratesReturned > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Buyer', NULL, 'RECEIVED', ?, 'empty_return', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, cleanBuyerName, buyerContact || '', buyerCratesReturned, saleId, `Empty crates returned by buyer ${cleanBuyerName}`]);
      }

      // Buyer ledger (full bill), cash receipt for spot cash sales, and balanced journal lines
      await postSaleToBooks({
        tenantId,
        accountId: buyer.accountId,
        partyId: buyer.partyId,
        saleId,
        buyerName: cleanBuyerName,
        farmerName: lot.farmer_name,
        bill,
        mode: modeStr,
        entryDate,
        time: currentTime,
        voucherNo: autoVoucherNo,
        narration: `Lot Sale: ${saleQtyText(qty, lot.unit || 'units', r, amt)} of ${lot.commodity_name} (${lot.variety || 'Grade A'}) [Lot #${lotId}]`,
        cashTitle: `Spot Cash Sale - ${cleanBuyerName} [Lot #${lotId}]`,
        createdBy: req.user.name || 'System Auto Trade'
      });
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'SPLIT_SALE',
      entityType: 'split_sale',
      entityId: saleId,
      details: `Sale ${saleId} from Lot #${lotId}: ${saleQtyText(qty, 'units', r, amt)} to ${buyerName} (Total: ₹${saleValue}), Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.json({
      message: `Sold ${qty} units to ${buyerName} at ₹${r}. Journal Voucher ${autoVoucherNo} posted.`,
      saleId,
      remaining: newRemaining,
      voucherNo: autoVoucherNo,
      bill
    });
  } catch (err) {
    if (err && err.code === 'LOT_QTY_CHANGED') {
      return res.status(409).json({ error: 'This lot no longer has that much stock. Refresh and try again.', code: 'LOT_QTY_CHANGED' });
    }
    if (err && err.status && err.status < 500) return res.status(err.status).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Failed to record split sale.');
  }
});

// ================= 5. ATOMIC QUICK-TRADE (एकल सौदा) =================
router.post('/quick-trade', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    // Monthly gaadi limit of the agency's plan
    try { await assertConsignmentQuota(req, tenantId); } catch (e) { if (sendPlanError(res, e)) return; throw e; }
    const { truckNo, farmerName, farmerPhone, variety, totalFreight, freightAdvance, lots, splitSales, arrivalRate, manualLotNo, customExpenses } = req.body;
    let commodity = req.body.commodity;
    const agentName = (req.body.agentName || req.body.agent_name || '').trim();
    const agentPhone = (req.body.agentPhone || req.body.agent_phone || '').trim();
    const entryDate = cleanDate(req.body.entryDate || req.body.date);

    // 1. Sanitize and validate lots
    const rawLots = Array.isArray(lots) ? lots : [];
    let totalArrived = rawLots.reduce((acc, l) => acc + (parseInt(l.quantity !== undefined ? l.quantity : l.qty, 10) || 0), 0);

    // 2. Sanitize and validate split sales
    const rawSales = Array.isArray(splitSales) ? splitSales : [];
    const validSales = rawSales
      .map(s => {
        const qty = parseInt(s.quantity !== undefined ? s.quantity : s.qty, 10) || 0;
        const parsedRate = parseFloat(s.rate);
        const rate = Number.isFinite(parsedRate) && parsedRate >= 0 ? parsedRate : 0;
        const bName = (s.buyerName || '').trim().slice(0, 150);
        return { ...s, buyerName: bName, quantity: qty, rate: rate };
      })
      .filter(s => s.buyerName && s.quantity > 0)
      .map(s => {
        // Per bag/crate, or by net weight; the consignment's rate basis applies when a row has none
        const amt = saleAmount({
          quantity: s.quantity, rate: s.rate, rateBasis: s.rateBasis || req.body.rateBasis,
          grossWeight: s.grossWeight, tareWeight: s.tareWeight
        });
        return { ...s, amt, gross: amt.gross };
      });

    if (totalArrived <= 0 && validSales.length > 0) {
      totalArrived = validSales.reduce((sum, s) => sum + s.quantity, 0);
    }

    if (totalArrived <= 0) {
      return res.status(400).json({ error: 'Consignment total arrived quantity must be greater than 0.' });
    }

    // "Sell later" (New Entry screen): the whole consignment goes to stock as a live lot,
    // sold later from the Sales / Stock screen. Without it at least one buyer is needed.
    const sellLater = req.body.sellLater === true;
    if (sellLater && validSales.length > 0) {
      return res.status(400).json({ error: 'An entry kept for later sale cannot have buyers.', code: 'SELL_LATER_WITH_BUYERS' });
    }
    if (!sellLater && validSales.length === 0) {
      return res.status(400).json({ error: 'Please specify at least one buyer sale with buyer name, quantity and rate.' });
    }

    const totalSold = validSales.reduce((sum, sale) => sum + sale.quantity, 0);
    if (totalSold > totalArrived) {
      return res.status(400).json({ error: `Sold quantity (${totalSold}) is more than the arrived quantity (${totalArrived}).`, code: 'OVERSOLD' });
    }
    const remainingQty = totalArrived - totalSold;
    const lotStatus = remainingQty > 0 ? 'live' : 'sold';
    const arrivalStatus = remainingQty > 0 ? 'Ready for Sale' : 'Sold Out';

    const rates = tenantRates(await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]));
    const consignmentId = uid('ARV');
    const customLot = (manualLotNo || (rawLots[0] && (rawLots[0].manualLotNo || rawLots[0].manual_lot_no)) || '').trim();
    let lotId = consignmentId.replace('ARV-', 'LOT-');
    if (customLot) {
      const existingLot = await queryOne(`SELECT id FROM sales_lots WHERE id = ?`, [customLot]);
      lotId = existingLot ? uid('LOT-' + customLot.replace(/[^a-zA-Z0-9_-]/g, '')) : customLot;
    }

    const totalF = parseFloat(totalFreight) || 0;
    const advF = parseFloat(freightAdvance) || 0;
    const arrRate = parseFloat(arrivalRate || (rawLots[0] && (rawLots[0].arrivalRate || rawLots[0].arrival_rate))) || 0;
    const totalArrAmount = totalArrived * arrRate;
    const customExpStr = customExpenses ? (typeof customExpenses === 'string' ? customExpenses : JSON.stringify(customExpenses)) : null;
    const selectedVariety = variety || (rawLots[0] && rawLots[0].variety) || '';

    const currentTime = nowTimeIST();

    const inwardType = (req.body.inwardType || req.body.inward_type || 'direct').trim();
    const storageLocation = (req.body.storageLocation || req.body.storage_location || '').trim();
    const dName = (req.body.driverName || req.body.driver_name || '').trim();
    const dPhone = (req.body.driverPhone || req.body.driver_phone || '').trim();
    const driverCratesIn = parseInt(req.body.driverCratesIn || req.body.driver_crates_in, 10) || 0;
    const driverCratesOut = parseInt(req.body.driverCratesOut || req.body.driver_crates_out, 10) || 0;
    const driverCratesBal = driverCratesIn - driverCratesOut;
    const farmerCratesIn = parseInt(req.body.farmerCratesIn || req.body.farmer_crates_in, 10) || 0;
    const farmerCratesReturned = parseInt(req.body.farmerCratesReturned || req.body.farmer_crates_returned, 10) || 0;
    const farmerCratesBal = farmerCratesIn - farmerCratesReturned;
    const freightPaymentMode = (req.body.freightPaymentMode || req.body.freight_payment_mode || 'cash').trim();
    // Produce typed for the first time is added to the agency's list (checks above have passed)
    commodity = (await ensureProduce(tenantId, commodity)) || commodity;
    // Packing of this produce (crate, sack...): as sent, else the produce's own unit
    const lotUnit = await unitForProduce(tenantId, commodity, req.body.unit);

    const postedVouchers = [];
    await withTransaction(async () => {
      let farmerPartyId = null;
      if (farmerName && farmerName.trim() && farmerName.trim() !== 'Produce Consignor') {
        ({ partyId: farmerPartyId } = await ensurePartyAndAccount({
          tenantId, name: farmerName, type: 'Farmer', phone: farmerPhone || '', partyId: req.body.farmerPartyId || null
        }));
      }

      // 1. Inward Arrival with agent, custom entryDate, driver, and Crate/Storage fields
      await run(`
        INSERT INTO arrivals (
          id, tenant_id, date, time, truck_no, driver_name, driver_phone, farmer_name, farmer_phone,
          commodity, variety, quantity, total_freight, freight_advance_paid, freight_balance, arrival_rate,
          total_arrival_amount, status, transferred_to_lot, lot_id, manual_lot_no, custom_expenses, agent_name, agent_phone,
          inward_type, storage_location, driver_crates_in, driver_crates_out, driver_crates_balance,
          farmer_crates_in, farmer_crates_returned, farmer_crates_balance, freight_payment_mode, farmer_party_id, unit
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        consignmentId, tenantId, entryDate, currentTime, (truckNo || 'LOCAL-TRUCK').toUpperCase(),
        dName || null, dPhone || null, farmerName || 'Produce Consignor', farmerPhone || '',
        commodity || 'Produce', selectedVariety, totalArrived, totalF, advF, Math.max(0, totalF - advF),
        arrRate, totalArrAmount, arrivalStatus, lotId, customLot || null, customExpStr, agentName || null, agentPhone || null,
        inwardType, storageLocation || null, driverCratesIn, driverCratesOut, driverCratesBal,
        farmerCratesIn, farmerCratesReturned, farmerCratesBal, freightPaymentMode, farmerPartyId, lotUnit
      ]);

      // 2. Sales Lot with Storage and Crate fields
      await run(`
        INSERT INTO sales_lots (id, tenant_id, arrival_id, commodity_name, variety, farmer_name, farmer_phone, total_quantity, remaining_quantity, arrival_rate, status, truck_no, freight_advance_paid, custom_expenses, agent_name, inward_type, storage_location, crates_balance, farmer_party_id, unit)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [lotId, tenantId, consignmentId, commodity || 'Produce', selectedVariety, farmerName || 'Produce Consignor', farmerPhone || '', totalArrived, remainingQty, arrRate, lotStatus, (truckNo || 'LOCAL-TRUCK').toUpperCase(), advF, customExpStr, agentName || null, inwardType, storageLocation || null,
        // A lot kept for later sale counts its crates like a plain arrival does
        sellLater ? (driverCratesIn || totalArrived) : 0,
        farmerPartyId, lotUnit]);

      // Crate Transactions for Driver and Farmer
      if (driverCratesIn > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'driver', ?, ?, 'Driver', ?, 'RECEIVED', ?, 'arrival', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, dName || 'Driver', dPhone, truckNo, driverCratesIn, consignmentId, `Quick trade vehicle inward: ${driverCratesIn} crates`]);
      }
      if (driverCratesOut > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'driver', ?, ?, 'Driver', ?, 'GIVEN', ?, 'empty_return', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, dName || 'Driver', dPhone, truckNo, driverCratesOut, consignmentId, `Empty crates returned to driver ${dName || truckNo}`]);
      }
      if (farmerCratesIn > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Farmer', NULL, 'RECEIVED', ?, 'arrival', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, farmerName, farmerPhone, farmerCratesIn, consignmentId, `Grower produce inward in ${farmerCratesIn} crates`]);
      }
      if (farmerCratesReturned > 0) {
        await run(`
          INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
          VALUES (?, ?, ?, 'party', ?, ?, 'Farmer', NULL, 'GIVEN', ?, 'empty_return', ?, ?)
        `, [uid('CTX'), tenantId, entryDate, farmerName, farmerPhone, farmerCratesReturned, consignmentId, `Empty crates returned to grower ${farmerName}`]);
      }

      // 3. Buyer Split Sales, Ledgers & Auto Double-Entry Journal Vouchers
      for (let s of validSales) {
        const sId = uid('SL');
        const gross = s.gross;
        const sExpStr = s.customExpenses ? (typeof s.customExpenses === 'string' ? s.customExpenses : JSON.stringify(s.customExpenses)) : null;
        const bCratesIn = parseInt(s.buyerCratesIssued || s.buyer_crates_issued, 10) || 0;
        const bCratesOut = parseInt(s.buyerCratesReturned || s.buyer_crates_returned, 10) || 0;
        const sMode = String(s.paymentMode || 'Credit (7 Days)').trim();
        const sDamiPct = saleDamiPct(s.damiPct, rates);
        const bill = buyerBill(s.quantity, s.rate, sDamiPct, rates, gross);

        const buyer = await ensurePartyAndAccount({
          tenantId, name: s.buyerName, type: 'Buyer', phone: s.buyerContact || '', partyId: s.buyerPartyId || null
        });
        const autoVoucherNo = uid('JV-QT');

        await run(`
          INSERT INTO split_sales (id, lot_id, tenant_id, sale_code, buyer_name, buyer_contact, quantity, rate, arrival_rate, gross_amount, time, payment_mode, custom_expenses, date, buyer_crates_issued, buyer_crates_returned, dami_pct, dami_amount, loading_amount, bill_amount, party_id, voucher_no, status, rate_basis, gross_weight, tare_weight, net_weight, market_fee_amount)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?)
        `, [sId, lotId, tenantId, sId, s.buyerName, s.buyerContact || '', s.quantity, s.rate, arrRate, gross, currentTime, sMode, sExpStr, entryDate, bCratesIn, bCratesOut, sDamiPct, bill.dami, bill.loading, bill.total, buyer.partyId, autoVoucherNo, s.amt.rateBasis, s.amt.grossWeight, s.amt.tareWeight, s.amt.netWeight, bill.marketFee]);

        // Record buyer crate transaction
        if (bCratesIn > 0) {
          await run(`
            INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
            VALUES (?, ?, ?, 'party', ?, ?, 'Buyer', NULL, 'GIVEN', ?, 'sale', ?, ?)
          `, [uid('CTX'), tenantId, entryDate, s.buyerName, s.buyerContact || '', bCratesIn, sId, `Crates dispatched to ${s.buyerName} [Quick Trade]`]);
        }
        if (bCratesOut > 0) {
          await run(`
            INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
            VALUES (?, ?, ?, 'party', ?, ?, 'Buyer', NULL, 'RECEIVED', ?, 'empty_return', ?, ?)
          `, [uid('CTX'), tenantId, entryDate, s.buyerName, s.buyerContact || '', bCratesOut, sId, `Empty crates returned by ${s.buyerName}`]);
        }

        // Buyer ledger (full bill, auto-created above if free-typed), cash receipt and journal lines
        await postSaleToBooks({
          tenantId,
          accountId: buyer.accountId,
          partyId: buyer.partyId,
          saleId: sId,
          buyerName: s.buyerName,
          farmerName,
          bill,
          mode: sMode,
          entryDate,
          time: currentTime,
          voucherNo: autoVoucherNo,
          narration: `Quick Trade Sale: ${saleQtyText(s.quantity, 'units', s.rate, s.amt)} ${commodity || 'Produce'} (${selectedVariety || 'Standard'}) to ${s.buyerName} [Consignment #${consignmentId}]`,
          cashTitle: `Quick Cash Sale - ${s.buyerName} [Consignment #${consignmentId}]`,
          createdBy: req.user.name || 'System Auto Trade'
        });
        postedVouchers.push(autoVoucherNo);
      }

      // 4. Freight advance paid now (cash or bank) leaves the Rokad / bank book
      await postFreightAdvance({
        tenantId, arrivalId: consignmentId, truck: (truckNo || 'LOCAL-TRUCK').toUpperCase(), driverName: dName,
        farmerName: farmerName || 'Produce Consignor', amount: advF, freightMode: freightPaymentMode,
        entryDate, time: currentTime, createdBy: req.user.name || null
      });
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'QUICK_TRADE',
      entityType: 'arrival',
      entityId: consignmentId,
      details: `${sellLater ? 'New entry (sell later)' : 'Quick trade'} consignment ${consignmentId} (Lot #${lotId}): ${totalArrived} units ${commodity || 'Produce'}${agentName ? ` (Agent: ${agentName})` : ''}, ${validSales.length} buyers, Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.status(201).json({
      message: sellLater
        ? `Entry saved. Lot ${lotId} is in stock for sale.`
        : `Entry ${consignmentId} saved with its sales. Teep and accounts are made.`,
      sellLater,
      consignmentId,
      lotId,
      totalArrived,
      arrivalRate: arrRate,
      totalArrivalAmount: totalArrAmount,
      postedVouchers,
      entryDate
    });
  } catch (err) {
    if (err && err.status && err.status < 500) return res.status(err.status).json({ error: err.message, code: err.code });
    return sendSafeError(res, err, 'Failed to process quick trade.');
  }
});

// ================= 5.1 CANCEL A SALE OR AN ARRIVAL (admin, with reason) =================
// Nothing is deleted. The record is marked Cancelled and everything it posted is reversed
// with entries dated today: buyer account, cash/bank entry, journal voucher, crates, lot stock.
const canCancel = requireRole('shop_admin', 'super_admin');
const num = (v) => parseFloat(v) || 0;

function sendKnownError(res, err, fallback) {
  if (err && err.status && err.status < 500) {
    const { status, message, ...rest } = err;
    return res.status(status).json({ error: message, ...rest });
  }
  return sendSafeError(res, err, fallback);
}

// Opposite crate movements for everything a sale/arrival recorded
async function reverseCrates(tenantId, referenceId, date, reason) {
  const rows = await query(
    `SELECT * FROM crate_transactions WHERE tenant_id = ? AND reference_id = ? AND COALESCE(reference_type, '') != 'reversal'`,
    [tenantId, referenceId]
  );
  for (const c of rows) {
    await run(`
      INSERT INTO crate_transactions (id, tenant_id, date, entity_type, entity_name, entity_phone, party_type, vehicle_no, movement_type, crates_count, reference_type, reference_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'reversal', ?, ?)
    `, [uid('CTX'), tenantId, date, c.entity_type, c.entity_name, c.entity_phone, c.party_type, c.vehicle_no,
      c.movement_type === 'GIVEN' ? 'RECEIVED' : 'GIVEN', c.crates_count, referenceId, `Reversal (${reason}): ${c.notes || ''}`.slice(0, 250)]);
  }
}

router.post('/sales/:id/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });

    let sale;
    await withTransaction(async () => {
      sale = await queryOne(`SELECT * FROM split_sales WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
      if (!sale) throw fail(404, 'Sale not found.');
      if (sale.status === 'Cancelled') throw fail(400, 'This sale is already cancelled.', { code: 'ALREADY_CANCELLED' });
      const patti = await queryOne(
        `SELECT settlement_no FROM farmer_settlements WHERE tenant_id = ? AND lot_id = ? AND status != 'Cancelled'`,
        [tenantId, sale.lot_id]
      );
      if (patti) {
        throw fail(409, `Kisan Patti ${patti.settlement_no} is made for this lot. Cancel the patti first.`, { code: 'PATTI_EXISTS', settlementNo: patti.settlement_no });
      }

      const lot = await queryOne(`SELECT * FROM sales_lots WHERE id = ? AND tenant_id = ?`, [sale.lot_id, tenantId]);
      const today = todayIST();
      const time = nowTimeIST();
      const gross = num(sale.gross_amount);
      const billTotal = sale.bill_amount !== null && sale.bill_amount !== undefined ? num(sale.bill_amount) : gross;
      const mode = String(sale.payment_mode || '');
      const immediate = isImmediateMode(mode);

      // 1. Buyer account: the bill comes off (a credit balance remains if it was already paid)
      const acc = (sale.party_id && await queryOne(`SELECT id FROM accounts WHERE tenant_id = ? AND party_id = ?`, [tenantId, sale.party_id]))
        || await queryOne(`SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))`, [tenantId, sale.buyer_name]);
      if (acc) {
        await run(
          immediate
            ? `UPDATE accounts SET total_purchases = total_purchases - ?, total_paid = total_paid - ? WHERE id = ?`
            : `UPDATE accounts SET total_purchases = total_purchases - ?, outstanding_udhaar = outstanding_udhaar - ? WHERE id = ?`,
          [billTotal, billTotal, acc.id]
        );
      }

      // 2. Money received on the spot goes back out of the Rokad / bank book
      const reversed = await reverseMoney({ tenantId, refType: 'sale', refId: sale.id, date: today, time, reason, createdBy: req.user.name });
      if (!reversed && immediate && moneyModeOf(mode) === 'cash' && !sale.voucher_no) {
        // Older cash sale, saved before entries were linked to their sale
        await recordMoney({
          tenantId, direction: 'OUT', moneyMode: 'cash', amount: billTotal,
          title: `Reversal: Spot Cash Sale - ${sale.buyer_name} (${reason})`, date: today, time,
          refType: 'sale', refId: sale.id, createdBy: req.user.name || null
        });
      }

      // 3. Journal: reverse the sale voucher (older sales: post the reversing lines directly)
      if (sale.voucher_no) {
        await reverseVoucher({ tenantId, voucherNo: sale.voucher_no, date: today, reason, createdBy: req.user.name });
      } else {
        const creditBack = immediate ? CASH_ACCOUNT : `${DEBTOR_PREFIX}${sale.buyer_name}`;
        const lines = [
          [`${CREDITOR_PREFIX}${(lot && lot.farmer_name) || 'Farmer Produce'}`, gross],
          [DAMI_INCOME_ACCOUNT, num(sale.dami_amount)],
          [LOADING_PALLEDARI_ACCOUNT, num(sale.loading_amount)]
        ];
        for (const [debitAccount, amount] of lines) {
          await postJournalLine({
            tenantId, voucherNo: `REV-SALE-${sale.id}`, date: today, debitAccount, creditAccount: creditBack, amount,
            narration: `Reversal of sale ${sale.id}: ${reason}`, createdBy: req.user.name
          });
        }
      }

      // 4. Stock and crates go back to the lot
      await run(`
        UPDATE sales_lots SET remaining_quantity = remaining_quantity + ?, status = 'live',
          crates_balance = COALESCE(crates_balance, 0) + ?
        WHERE id = ? AND tenant_id = ?
      `, [parseInt(sale.quantity, 10) || 0, parseInt(sale.buyer_crates_issued, 10) || 0, sale.lot_id, tenantId]);
      await run(`UPDATE arrivals SET status = 'Ready for Sale' WHERE tenant_id = ? AND lot_id = ? AND status = 'Sold Out'`, [tenantId, sale.lot_id]);
      await reverseCrates(tenantId, sale.id, today, reason);

      await run(`
        UPDATE split_sales SET status = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
        WHERE id = ?
      `, [req.user.name || null, reason, sale.id]);
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_SALE', entityType: 'split_sale', entityId: sale.id,
      details: `Sale ${sale.id} (${sale.quantity} units to ${sale.buyer_name} @ ₹${sale.rate}, Lot #${sale.lot_id}) cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Sale cancelled. ${sale.quantity} units are back in lot ${sale.lot_id}.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the sale.');
  }
});

router.post('/arrivals/:id/cancel', authenticate, canCancel, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });

    let arrival;
    await withTransaction(async () => {
      arrival = await queryOne(`SELECT * FROM arrivals WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
      if (!arrival) throw fail(404, 'Arrival not found.');
      if (arrival.status === 'Cancelled') throw fail(400, 'This arrival is already cancelled.', { code: 'ALREADY_CANCELLED' });
      const salesCount = await queryOne(
        `SELECT COUNT(*) AS n FROM split_sales WHERE tenant_id = ? AND lot_id = ? AND ${ACTIVE_SALE}`,
        [tenantId, arrival.lot_id]
      );
      if ((parseInt(salesCount && salesCount.n, 10) || 0) > 0) {
        throw fail(409, 'This lot has sales. Cancel its sales first.', { code: 'HAS_SALES' });
      }
      if (num(arrival.driver_paid) > 0.005) {
        throw fail(409, 'Freight has been paid to the driver against this arrival, so it cannot be cancelled.', { code: 'HAS_DRIVER_PAYMENT' });
      }

      const today = todayIST();
      const time = nowTimeIST();
      // Freight advance paid at arrival comes back into the Rokad / bank book
      const reversed = await reverseMoney({ tenantId, refType: 'arrival', refId: arrival.id, date: today, time, reason, createdBy: req.user.name });
      if (!reversed && num(arrival.freight_advance_paid) > 0 && arrival.freight_payment_mode === 'cash') {
        await recordMoney({
          tenantId, direction: 'IN', moneyMode: 'cash', amount: num(arrival.freight_advance_paid),
          title: `Reversal: Driver Freight Advance (${arrival.truck_no} - ${arrival.farmer_name}) (${reason})`,
          date: today, time, refType: 'arrival', refId: arrival.id, createdBy: req.user.name || null
        });
      }
      await reverseVoucher({ tenantId, voucherNo: `JV-ARV-${arrival.id}`, date: today, reason, createdBy: req.user.name });
      await reverseCrates(tenantId, arrival.id, today, reason);

      await run(`
        UPDATE arrivals SET status = 'Cancelled', cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
        WHERE id = ?
      `, [req.user.name || null, reason, arrival.id]);
      if (arrival.lot_id) {
        await run(
          `UPDATE sales_lots SET status = 'cancelled', remaining_quantity = 0, crates_balance = 0 WHERE id = ? AND tenant_id = ?`,
          [arrival.lot_id, tenantId]
        );
      }
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_ARRIVAL', entityType: 'arrival', entityId: arrival.id,
      details: `Arrival ${arrival.id} (${arrival.truck_no}, ${arrival.farmer_name}, ${arrival.quantity} units, Lot #${arrival.lot_id}) cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Arrival ${arrival.truck_no} cancelled.` });
  } catch (err) {
    return sendKnownError(res, err, 'Could not cancel the arrival.');
  }
});

// ================= 6. MANDI COMPREHENSIVE REPORTS =================
router.get('/reports/data', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { fromDate, toDate } = req.query;

    let arrivalQuery = `SELECT * FROM arrivals WHERE tenant_id = ? AND ${ACTIVE_ARRIVAL}`;
    let arrivalParams = [tenantId];
    if (fromDate) {
      arrivalQuery += ` AND date >= ?`;
      arrivalParams.push(fromDate);
    }
    if (toDate) {
      arrivalQuery += ` AND date <= ?`;
      arrivalParams.push(toDate);
    }
    arrivalQuery += ` ORDER BY date DESC, time DESC`;
    const arrivals = await query(arrivalQuery, arrivalParams);

    // Fetch joined sales with lot information and margin
    let salesQuery = `
      SELECT 
        s.id,
        s.lot_id,
        s.sale_code,
        s.buyer_name,
        s.buyer_contact,
        s.quantity,
        s.rate,
        COALESCE(s.arrival_rate, l.arrival_rate, 0) as arrival_rate,
        (COALESCE(s.gross_amount, s.rate * s.quantity) - COALESCE(s.arrival_rate, l.arrival_rate, 0) * s.quantity) as gross_margin,
        s.gross_amount,
        s.dami_pct,
        s.dami_amount,
        s.loading_amount,
        s.market_fee_amount,
        s.bill_amount,
        s.rate_basis,
        s.gross_weight,
        s.tare_weight,
        s.net_weight,
        s.party_id,
        s.date,
        s.time,
        s.payment_mode,
        s.created_at,
        l.commodity_name,
        l.variety,
        l.farmer_name,
        l.farmer_location,
        l.farmer_phone,
        l.truck_no,
        l.unit,
        l.freight_advance_paid
      FROM split_sales s
      JOIN sales_lots l ON s.lot_id = l.id
      WHERE s.tenant_id = ? AND COALESCE(s.status, 'Active') != 'Cancelled'
    `;
    let salesParams = [tenantId];
    // Filter on the sale (business) date; older rows saved without one fall back to when they were entered
    if (fromDate) {
      salesQuery += ` AND COALESCE(s.date, DATE(s.created_at)) >= ?`;
      salesParams.push(fromDate);
    }
    if (toDate) {
      salesQuery += ` AND COALESCE(s.date, DATE(s.created_at)) <= ?`;
      salesParams.push(toDate);
    }
    salesQuery += ` ORDER BY s.created_at DESC`;
    const sales = await query(salesQuery, salesParams);

    const accounts = await query(`SELECT * FROM accounts WHERE tenant_id = ? ORDER BY party_name ASC`, [tenantId]);
    const parties = await query(`SELECT * FROM parties WHERE tenant_id = ? ORDER BY name ASC`, [tenantId]);

    res.json({
      arrivals,
      sales,
      accounts,
      parties
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to fetch reports data.');
  }
});

// ================= 7. AUDIT LOGS (ऑडिट लॉग्स) =================
router.get('/audit-logs', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { fromDate, toDate, userId, action } = req.query;
    let q = `SELECT * FROM audit_logs WHERE tenant_id = ?`;
    const params = [tenantId];
    if (fromDate) {
      q += ` AND created_at >= ?`;
      params.push(fromDate + ' 00:00:00');
    }
    if (toDate) {
      q += ` AND created_at <= ?`;
      params.push(toDate + ' 23:59:59');
    }
    if (userId) {
      q += ` AND user_id = ?`;
      params.push(userId);
    }
    if (action) {
      q += ` AND action = ?`;
      params.push(action);
    }
    q += ` ORDER BY created_at DESC LIMIT 300`;
    const logs = await query(q, params);
    res.json(logs);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch audit logs.');
  }
});

module.exports = router;
