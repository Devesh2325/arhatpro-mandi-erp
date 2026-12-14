const express = require('express');
const router = express.Router();
const { query, queryOne, run, withTransaction, auditLog } = require('../database/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { CASH_ACCOUNT, DEBTOR_PREFIX, CREDITOR_PREFIX } = require('../utils/accounts');
const { tenantRates } = require('../utils/rates');

// Dami % for a sale: the value sent with the sale if valid, otherwise the firm's rate
function saleDamiPct(raw, rates) {
  const n = parseFloat(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : rates.damiPct;
}

const uid = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

// Auto-create party and buyer account when free-typed in QuickTrade, Arrivals, or Sales
async function ensurePartyAndAccount({ tenantId, name, type = 'Buyer', phone = '', location = '' }) {
  const cleanName = (name || '').trim();
  if (!cleanName) return;

  const existingParty = await queryOne(
    `SELECT id FROM parties WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))`,
    [tenantId, cleanName]
  );

  const shortCodeBase = cleanName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase() || 'PTY';
  const shortCode = `${shortCodeBase}${Math.floor(10 + Math.random() * 89)}`;

  if (!existingParty) {
    await run(`
      INSERT INTO parties (id, tenant_id, short_code, name, type, mobile, address, credit_limit, current_balance)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `, [uid('P'), tenantId, shortCode, cleanName, type, (phone || '').trim(), (location || '').trim(), type === 'Buyer' ? 100000 : 0]);
  }

  if (type === 'Buyer') {
    const existingAcc = await queryOne(
      `SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))`,
      [tenantId, cleanName]
    );
    if (!existingAcc) {
      await run(`
        INSERT INTO accounts (id, tenant_id, party_name, short_code, contact, address, total_purchases, total_paid, outstanding_udhaar, credit_limit, overdue_days, status)
        VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 100000, 0, 'Good')
      `, [uid('ACC'), tenantId, cleanName, shortCode, (phone || '').trim(), (location || '').trim()]);
    }
  }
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

    res.status(201).json({ message: 'Commodity added!', id });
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

    res.json({ message: 'Commodity configuration updated successfully!', id });
  } catch (err) {
    return sendSafeError(res, err, 'Could not update commodity.');
  }
});

router.delete('/commodities/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { id } = req.params;
    await run(`DELETE FROM commodities WHERE id = ? AND tenant_id = ?`, [id, tenantId]);
    res.json({ message: 'Commodity deleted successfully.' });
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

    res.status(201).json({ message: 'Variety added successfully!', id });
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

    res.json({ message: 'Variety updated successfully!' });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to update variety.');
  }
});

router.delete('/varieties/:id', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    await run(`DELETE FROM varieties WHERE id = ? AND tenant_id = ?`, [req.params.id, req.user.tenantId]);
    res.json({ message: 'Variety removed successfully.' });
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

    res.status(201).json({ message: 'Expense head created!', id });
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

    res.json({ message: 'Expense head updated!' });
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
      const accExists = await queryOne(`SELECT id FROM accounts WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))`, [tenantId, name.trim()]);
      if (!accExists) {
        await run(`
          INSERT INTO accounts (id, tenant_id, party_name, short_code, contact, address, credit_limit, outstanding_udhaar)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          uid('ACC'), tenantId, name.trim(), cleanCode, (mobile || '').trim(), address || '', 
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

    res.status(201).json({ message: 'Party registered successfully!', id, shortCode: cleanCode });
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
        const accExists = await queryOne(`SELECT id FROM accounts WHERE tenant_id = ? AND party_name = ?`, [tenantId, name]);
        if (!accExists) {
          await run(`
            INSERT INTO accounts (id, tenant_id, party_name, short_code, contact, address, credit_limit, outstanding_udhaar)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `, [
            'ACC-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900), tenantId, name, finalCode, (p.mobile || '').toString().trim(), (p.address || '').trim(),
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

    res.json({ message: `Successfully imported ${importedCount} parties!`, importedCount });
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

    // Update corresponding account if exists
    if (shortCode || name) {
      await run(`
        UPDATE accounts SET
          party_name = COALESCE(?, party_name),
          short_code = COALESCE(?, short_code),
          contact = COALESCE(?, contact),
          address = COALESCE(?, address),
          credit_limit = COALESCE(?, credit_limit)
        WHERE tenant_id = ? AND (short_code = ? OR party_name = ?)
      `, [
        name ? name.trim() : null,
        shortCode ? shortCode.trim().toUpperCase() : null,
        mobile || null,
        address || null,
        creditLimit !== undefined ? parseFloat(creditLimit) : null,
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

    res.json({ message: 'Party details updated successfully!', id });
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

    res.json({ message: 'Party deleted successfully.' });
  } catch (err) {
    return sendSafeError(res, err, 'Could not delete party.');
  }
});

// ================= 3. INWARD ARRIVALS (गाड़ी आवक) =================
router.get('/arrivals', authenticate, async (req, res) => {
  try {
    const list = await query(`SELECT * FROM arrivals WHERE tenant_id = ? ORDER BY date DESC, time DESC`, [req.user.tenantId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch arrivals.' });
  }
});

router.post('/arrivals', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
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
    const u = req.body.unit || 'Box (20kg)';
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

    const entryDate = req.body.entryDate || req.body.date || new Date().toISOString().split('T')[0];
    const currentTime = new Date().toTimeString().split(' ')[0];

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
      if (fName && fName !== 'Farmer') {
        await ensurePartyAndAccount({ tenantId, name: fName, type: 'Farmer', phone: fPhone, location: fLoc });
      }

      await run(`
        INSERT INTO arrivals (
          id, tenant_id, date, time, truck_no, driver_name, driver_phone, farmer_name, farmer_phone, farmer_location, 
          commodity, variety, quantity, unit, total_freight, freight_advance_paid, freight_balance, arrival_rate, 
          total_arrival_amount, status, transferred_to_lot, lot_id, manual_lot_no, custom_expenses, agent_name, agent_phone, 
          inward_type, storage_location, driver_crates_in, driver_crates_out, driver_crates_balance,
          farmer_crates_in, farmer_crates_returned, farmer_crates_balance, freight_payment_mode
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ready for Sale', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id, tenantId, entryDate, currentTime, truck, dName, dPhone,
        fName, fPhone, fLoc, comm, varName,
        qty, u, totalF, advF, balF, arrRate, totalArrAmount, lotId,
        manualLotNo || null, customExpStr, agentName || null, agentPhone || null,
        inwardType, storageLocation || null, driverCratesIn, driverCratesOut, driverCratesBal,
        farmerCratesIn, farmerCratesReturned, farmerCratesBal, freightPaymentMode
      ]);

      // Create corresponding sales lot
      await run(`
        INSERT INTO sales_lots (id, tenant_id, arrival_id, commodity_name, variety, farmer_name, farmer_location, farmer_phone, total_quantity, remaining_quantity, unit, arrival_rate, truck_no, freight_advance_paid, custom_expenses, status, agent_name, inward_type, storage_location, crates_balance)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?, ?)
      `, [
        lotId, tenantId, id, comm, varName, fName, fLoc,
        fPhone, qty, qty, u, arrRate, truck, advF, customExpStr, agentName || null,
        inwardType, storageLocation || null, driverCratesIn || qty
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

      // If freight advance paid in cash, record in cashbook
      if (advF > 0 && freightPaymentMode === 'cash') {
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
          VALUES (?, ?, 'KHARCH', ?, ?, ?)
        `, [uid('TX'), tenantId, `Driver Freight Advance (${truck} - ${fName})`, advF, currentTime]);
      }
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

    res.status(201).json({ message: 'Truck arrival logged & Sales Lot created!', id, lotId, arrivalRate: arrRate, totalArrivalAmount: totalArrAmount, manualLotNo, entryDate });
  } catch (err) {
    return sendSafeError(res, err, 'Could not log truck arrival.');
  }
});

// ================= 4. SALES LOTS & MULTI-BUYER SPLIT SALES =================
router.get('/lots', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const lots = await query(`SELECT * FROM sales_lots WHERE tenant_id = ? ORDER BY created_at DESC`, [tenantId]);
    
    // Fetch split sales for each lot
    for (let lot of lots) {
      lot.splitSales = await query(`SELECT * FROM split_sales WHERE lot_id = ?`, [lot.id]);
    }

    res.json(lots);
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch sales lots.' });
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

    const saleAmount = qty * r;
    const saleId = uid('SL');
    const customExpStr = customExpenses ? (typeof customExpenses === 'string' ? customExpenses : JSON.stringify(customExpenses)) : null;

    const entryDate = req.body.entryDate || req.body.date || new Date().toISOString().split('T')[0];
    const currentTime = new Date().toTimeString().split(' ')[0];

    const buyerCratesIssued = parseInt(req.body.buyerCratesIssued || req.body.buyer_crates_issued || req.body.cratesIssued, 10) || 0;
    const buyerCratesReturned = parseInt(req.body.buyerCratesReturned || req.body.buyer_crates_returned || req.body.cratesReturned, 10) || 0;
    const storageLoc = (req.body.storageLocation || req.body.storage_location || lot.storage_location || '').trim();
    const modeStr = String(paymentMode || 'Credit (7 Days)').trim();
    const isImmediatePaid = /^(immediate|cash|upi|paid|neft|rtgs|bank)/i.test(modeStr);
    const tenantRow = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
    const damiPct = saleDamiPct(req.body.damiPct, tenantRates(tenantRow));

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

      await ensurePartyAndAccount({ tenantId, name: cleanBuyerName, type: 'Buyer', phone: buyerContact || '' });

      // Insert split sale with date and crate tracking
      await run(`
        INSERT INTO split_sales (id, lot_id, tenant_id, sale_code, buyer_name, buyer_contact, quantity, rate, arrival_rate, gross_amount, time, payment_mode, custom_expenses, date, buyer_crates_issued, buyer_crates_returned, storage_location, dami_pct)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [saleId, lotId, tenantId, saleId, cleanBuyerName, buyerContact || '', qty, r, lotArrRate, saleAmount, currentTime, modeStr, customExpStr, entryDate, buyerCratesIssued, buyerCratesReturned, storageLoc || null, damiPct]);

      // Update Buyer Ledger debt (Cash/Immediate pays upfront; Credit increases Udhaar)
      if (isImmediatePaid) {
        await run(`
          UPDATE accounts SET 
            total_purchases = total_purchases + ?, 
            total_paid = total_paid + ? 
          WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))
        `, [saleAmount, saleAmount, tenantId, cleanBuyerName]);
        if (/cash|immediate/i.test(modeStr)) {
          await run(`
            INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
            VALUES (?, ?, 'JAMA', ?, ?, ?)
          `, [uid('TX'), tenantId, `Spot Cash Sale - ${cleanBuyerName} [Lot #${lotId}]`, saleAmount, currentTime]);
        }
      } else {
        await run(`
          UPDATE accounts SET 
            total_purchases = total_purchases + ?, 
            outstanding_udhaar = outstanding_udhaar + ? 
          WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))
        `, [saleAmount, saleAmount, tenantId, cleanBuyerName]);
      }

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

      // Automatic Balanced Double-Entry Journal Voucher (Dr = Cr)
      await run(`
        INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        uid('JV'),
        tenantId,
        autoVoucherNo,
        entryDate,
        isImmediatePaid ? CASH_ACCOUNT : `${DEBTOR_PREFIX}${cleanBuyerName}`,
        `${CREDITOR_PREFIX}${lot.farmer_name || 'Farmer Produce'}`,
        saleAmount,
        `Lot Sale: ${qty} ${lot.unit || 'units'} of ${lot.commodity_name} (${lot.variety || 'Grade A'}) @ ₹${r}/unit [Lot #${lotId}]`,
        req.user.name || 'System Auto Trade'
      ]);
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'SPLIT_SALE',
      entityType: 'split_sale',
      entityId: saleId,
      details: `Sale ${saleId} from Lot #${lotId}: ${qty} units to ${buyerName} @ ₹${r} (Total: ₹${saleAmount}), Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.json({ message: `Sold ${qty} units to ${buyerName} at ₹${r}! Journal Voucher ${autoVoucherNo} posted.`, saleId, remaining: newRemaining, voucherNo: autoVoucherNo });
  } catch (err) {
    if (err && err.code === 'LOT_QTY_CHANGED') {
      return res.status(409).json({ error: 'This lot no longer has that much stock. Refresh and try again.', code: 'LOT_QTY_CHANGED' });
    }
    return sendSafeError(res, err, 'Failed to record split sale.');
  }
});

// ================= 5. ATOMIC QUICK-TRADE (एकल सौदा) =================
router.post('/quick-trade', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { truckNo, farmerName, farmerPhone, commodity, variety, totalFreight, freightAdvance, lots, splitSales, arrivalRate, manualLotNo, customExpenses } = req.body;
    const agentName = (req.body.agentName || req.body.agent_name || '').trim();
    const agentPhone = (req.body.agentPhone || req.body.agent_phone || '').trim();
    const entryDate = req.body.entryDate || req.body.date || new Date().toISOString().split('T')[0];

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
        return {
          ...s,
          buyerName: bName,
          quantity: qty,
          rate: rate,
          gross: qty * rate
        };
      })
      .filter(s => s.buyerName && s.quantity > 0);

    if (totalArrived <= 0 && validSales.length > 0) {
      totalArrived = validSales.reduce((sum, s) => sum + s.quantity, 0);
    }

    if (totalArrived <= 0) {
      return res.status(400).json({ error: 'Consignment total arrived quantity must be greater than 0.' });
    }

    if (validSales.length === 0) {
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

    const currentTime = new Date().toTimeString().split(' ')[0];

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

    const postedVouchers = [];
    await withTransaction(async () => {
      if (farmerName && farmerName.trim() && farmerName.trim() !== 'Produce Consignor') {
        await ensurePartyAndAccount({ tenantId, name: farmerName, type: 'Farmer', phone: farmerPhone || '' });
      }

      // 1. Inward Arrival with agent, custom entryDate, driver, and Crate/Storage fields
      await run(`
        INSERT INTO arrivals (
          id, tenant_id, date, time, truck_no, driver_name, driver_phone, farmer_name, farmer_phone, 
          commodity, variety, quantity, total_freight, freight_advance_paid, freight_balance, arrival_rate, 
          total_arrival_amount, status, transferred_to_lot, lot_id, manual_lot_no, custom_expenses, agent_name, agent_phone, 
          inward_type, storage_location, driver_crates_in, driver_crates_out, driver_crates_balance,
          farmer_crates_in, farmer_crates_returned, farmer_crates_balance, freight_payment_mode
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        consignmentId, tenantId, entryDate, currentTime, (truckNo || 'LOCAL-TRUCK').toUpperCase(),
        dName || null, dPhone || null, farmerName || 'Produce Consignor', farmerPhone || '',
        commodity || 'Produce', selectedVariety, totalArrived, totalF, advF, Math.max(0, totalF - advF),
        arrRate, totalArrAmount, arrivalStatus, lotId, customLot || null, customExpStr, agentName || null, agentPhone || null,
        inwardType, storageLocation || null, driverCratesIn, driverCratesOut, driverCratesBal,
        farmerCratesIn, farmerCratesReturned, farmerCratesBal, freightPaymentMode
      ]);

      // 2. Sales Lot with Storage and Crate fields
      await run(`
        INSERT INTO sales_lots (id, tenant_id, arrival_id, commodity_name, variety, farmer_name, total_quantity, remaining_quantity, arrival_rate, status, truck_no, freight_advance_paid, custom_expenses, agent_name, inward_type, storage_location, crates_balance)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `, [lotId, tenantId, consignmentId, commodity || 'Produce', selectedVariety, farmerName || 'Produce Consignor', totalArrived, remainingQty, arrRate, lotStatus, (truckNo || 'LOCAL-TRUCK').toUpperCase(), advF, customExpStr, agentName || null, inwardType, storageLocation || null]);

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
        const sIsImmediate = /^(immediate|cash|upi|paid|neft|rtgs|bank)/i.test(sMode);

        await ensurePartyAndAccount({ tenantId, name: s.buyerName, type: 'Buyer', phone: s.buyerContact || '' });

        await run(`
          INSERT INTO split_sales (id, lot_id, tenant_id, sale_code, buyer_name, buyer_contact, quantity, rate, arrival_rate, gross_amount, time, payment_mode, custom_expenses, date, buyer_crates_issued, buyer_crates_returned, dami_pct)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [sId, lotId, tenantId, sId, s.buyerName, s.buyerContact || '', s.quantity, s.rate, arrRate, gross, currentTime, sMode, sExpStr, entryDate, bCratesIn, bCratesOut, saleDamiPct(s.damiPct, rates)]);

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

        // Update buyer ledger (auto-created above if free-typed)
        if (sIsImmediate) {
          await run(`
            UPDATE accounts SET 
              total_purchases = total_purchases + ?, 
              total_paid = total_paid + ? 
            WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))
          `, [gross, gross, tenantId, s.buyerName]);
          if (/cash|immediate/i.test(sMode)) {
            await run(`
              INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
              VALUES (?, ?, 'JAMA', ?, ?, ?)
            `, [uid('TX'), tenantId, `Quick Cash Sale - ${s.buyerName} [Consignment #${consignmentId}]`, gross, currentTime]);
          }
        } else {
          await run(`
            UPDATE accounts SET 
              total_purchases = total_purchases + ?, 
              outstanding_udhaar = outstanding_udhaar + ? 
            WHERE tenant_id = ? AND LOWER(TRIM(party_name)) = LOWER(TRIM(?))
          `, [gross, gross, tenantId, s.buyerName]);
        }

        // Automatic Double Entry Journal Voucher (Dr = Cr)
        const autoVoucherNo = uid('JV-QT');
        await run(`
          INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          uid('JV'),
          tenantId,
          autoVoucherNo,
          entryDate,
          sIsImmediate ? CASH_ACCOUNT : `${DEBTOR_PREFIX}${s.buyerName}`,
          `${CREDITOR_PREFIX}${farmerName || 'Farmer Produce'}`,
          gross,
          `Quick Trade Sale: ${s.quantity} units ${commodity || 'Produce'} (${selectedVariety || 'Standard'}) @ ₹${s.rate}/unit to ${s.buyerName} [Consignment #${consignmentId}]`,
          req.user.name || 'System Auto Trade'
        ]);
        postedVouchers.push(autoVoucherNo);
      }

      // 4. Log Driver Cash Advance in Rokad if paid in cash
      if (advF > 0 && freightPaymentMode === 'cash') {
        await run(`
          INSERT INTO cash_transactions (id, tenant_id, type, title, amount, time)
          VALUES (?, ?, 'KHARCH', ?, ?, ?)
        `, [uid('TX'), tenantId, `Driver Freight Advance (${truckNo} / ${farmerName})`, advF, currentTime]);
      }
    });

    await auditLog({
      tenantId,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'QUICK_TRADE',
      entityType: 'arrival',
      entityId: consignmentId,
      details: `Quick trade consignment ${consignmentId} (Lot #${lotId}): ${totalArrived} units ${commodity || 'Produce'}${agentName ? ` (Agent: ${agentName})` : ''}, ${validSales.length} buyers, Date: ${entryDate}`,
      ipAddress: req.ip
    });

    res.status(201).json({
      message: `⚡ Consignment ${consignmentId} sealed & Teep finalized! Auto JV posted.`,
      consignmentId,
      lotId,
      totalArrived,
      arrivalRate: arrRate,
      totalArrivalAmount: totalArrAmount,
      postedVouchers,
      entryDate
    });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to process quick trade.');
  }
});

// ================= 6. MANDI COMPREHENSIVE REPORTS =================
router.get('/reports/data', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const { fromDate, toDate } = req.query;

    let arrivalQuery = `SELECT * FROM arrivals WHERE tenant_id = ?`;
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
        (s.rate - COALESCE(s.arrival_rate, l.arrival_rate, 0)) as unit_margin,
        ((s.rate - COALESCE(s.arrival_rate, l.arrival_rate, 0)) * s.quantity) as gross_margin,
        s.gross_amount,
        s.dami_pct,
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
      WHERE s.tenant_id = ?
    `;
    let salesParams = [tenantId];
    if (fromDate) {
      salesQuery += ` AND DATE(s.created_at) >= ?`;
      salesParams.push(fromDate);
    }
    if (toDate) {
      salesQuery += ` AND DATE(s.created_at) <= ?`;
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
