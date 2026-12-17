// Kisan Patti (farmer settlement) and farmer payments.
//
//   GET  /api/settlements/lots            lots with sales, and whether each has a patti
//   GET  /api/settlements/preview/:lotId  patti worked out for a lot (optional overrides in the query)
//   POST /api/settlements                 save a patti for a lot
//   GET  /api/settlements                 saved pattis (filters: farmer, status, fromDate, toDate)
//   GET  /api/settlements/farmers         what each farmer is owed / has been paid
//   GET  /api/settlements/payments        farmer payments (filter: farmer)
//   POST /api/settlements/payments        pay a farmer (against a patti, FIFO, or as an advance)
//   POST /api/settlements/payments/:paymentNo/cancel  cancel a farmer payment (admin)
//   GET  /api/settlements/:id             one patti with its sales and payments
//   POST /api/settlements/:id/cancel      cancel a patti that has no payments (admin)
const express = require('express');
const router = express.Router();
const { query, queryOne, run, withTransaction, auditLog } = require('../database/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendSafeError } = require('../middleware/security');
const { tenantRates, saleGross } = require('../utils/rates');
const { readPaging, filterDate, searchTerm, sendList } = require('../utils/paging');
const { computeLotSettlement } = require('../utils/settlement');
const { CREDITOR_PREFIX } = require('../utils/accounts');
const { nowTimeIST, cleanDate, toDateStr, todayIST } = require('../utils/dates');
const { moneyModeOf, bookAccount, recordMoney, postJournalLine, reverseMoney, reverseVoucher } = require('../utils/money');

const ACTIVE_SALE = `COALESCE(status, 'Active') != 'Cancelled'`;

const uid = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
const num = (v) => parseFloat(v) || 0;
const round2 = (n) => Math.round(n * 100) / 100;
const nameKey = (name) => String(name || '').trim().toLowerCase();

const PAYMENT_MODES = ['Cash', 'Bank', 'UPI', 'Cheque', 'Advance Adjust'];
const ADVANCE_ADJUST = 'Advance Adjust';
const canPay = requireRole('shop_admin', 'accountant', 'super_admin');

// One sale line as the patti shows it (weight sales carry their net weight and rate basis)
const saleLine = (s) => ({
  id: s.id, date: toDateStr(s.date || s.created_at), buyerName: s.buyer_name,
  quantity: parseInt(s.quantity, 10) || 0, rate: num(s.rate), amount: round2(saleGross(s)),
  rateBasis: s.rate_basis || 'unit', netWeight: s.net_weight !== null && s.net_weight !== undefined ? num(s.net_weight) : null,
  buyerMarketFee: num(s.market_fee_amount)
});

const statusFor = (net, paid) => {
  if (net - paid <= 0.5) return 'Paid';
  return paid > 0.005 ? 'Partial' : 'Pending';
};

function settlementView(row) {
  if (!row) return row;
  let other = [];
  try { other = row.other_deductions ? JSON.parse(row.other_deductions) : []; } catch { other = []; }
  const net = num(row.net_payable);
  const paid = num(row.amount_paid);
  return {
    ...row,
    date: toDateStr(row.date),
    other_deductions: Array.isArray(other) ? other : [],
    balance_due: row.status === 'Cancelled' ? 0 : round2(Math.max(0, net - paid))
  };
}

// Overrides for the patti, from a query string or a JSON body
function readOverrides(src = {}) {
  const o = {};
  ['commissionPct', 'marketFeePct', 'unloadingRate', 'freight'].forEach(k => {
    if (src[k] !== undefined && src[k] !== null && src[k] !== '') o[k] = src[k];
  });
  let other = src.otherDeductions;
  if (typeof other === 'string') {
    try { other = JSON.parse(other); } catch { other = undefined; }
  }
  if (Array.isArray(other)) o.otherDeductions = other;
  return o;
}

// Everything computeLotSettlement needs for one lot of this firm
async function loadLotContext(tenantId, lotId) {
  const lot = await queryOne(`SELECT * FROM sales_lots WHERE id = ? AND tenant_id = ?`, [lotId, tenantId]);
  if (!lot) return null;
  const sales = await query(`SELECT * FROM split_sales WHERE lot_id = ? AND tenant_id = ? AND ${ACTIVE_SALE} ORDER BY created_at ASC`, [lotId, tenantId]);
  const arrival = lot.arrival_id
    ? await queryOne(`SELECT * FROM arrivals WHERE id = ? AND tenant_id = ?`, [lot.arrival_id, tenantId])
    : null;
  const commodity = await queryOne(
    `SELECT * FROM commodities WHERE tenant_id = ? AND (LOWER(TRIM(name_en)) = LOWER(TRIM(?)) OR TRIM(name_hi) = TRIM(?)) LIMIT 1`,
    [tenantId, lot.commodity_name || '', lot.commodity_name || '']
  );
  const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  return { lot, sales, arrival, commodity, rates: tenantRates(tenant) };
}

const activeSettlementForLot = (tenantId, lotId) => queryOne(
  `SELECT * FROM farmer_settlements WHERE tenant_id = ? AND lot_id = ? AND status != 'Cancelled'`,
  [tenantId, lotId]
);

// ─────────────────────────── Which farmer a row belongs to ───────────────────────────
// Lots, pattis and payments carry farmer_party_id when the farmer is a saved party; older rows
// have only the name. A name that belongs to just one party counts as that party, so a farmer's
// old and new rows stay together; two farmers with the same name (two parties) stay apart.
async function loadFarmerKeys(tenantId) {
  const [parties, tagged] = await Promise.all([
    query(`SELECT id, name FROM parties WHERE tenant_id = ? AND type = 'Farmer'`, [tenantId]),
    query(`
      SELECT farmer_party_id AS pid, farmer_name AS name FROM sales_lots WHERE tenant_id = ? AND farmer_party_id IS NOT NULL
      UNION SELECT farmer_party_id, farmer_name FROM farmer_settlements WHERE tenant_id = ? AND farmer_party_id IS NOT NULL
    `, [tenantId, tenantId])
  ]);
  const pidsByName = {};
  const add = (name, pid) => {
    const k = nameKey(name);
    if (k && pid) (pidsByName[k] = pidsByName[k] || new Set()).add(pid);
  };
  parties.forEach(p => add(p.name, p.id));
  tagged.forEach(r => add(r.name, r.pid));
  const keyOf = (pid, name) => {
    if (pid) return `id:${pid}`;
    const pids = pidsByName[nameKey(name)];
    return pids && pids.size === 1 ? `id:${[...pids][0]}` : `name:${nameKey(name)}`;
  };
  const sharedName = (name) => ((pidsByName[nameKey(name)] || new Set()).size > 1);
  return { keyOf, sharedName };
}

// The rows of one farmer, picked by party id and/or name. `where(alias)` + `params` narrow the
// SQL to rows of that party or that name; `belongs(row)` then decides exactly.
async function farmerScope(tenantId, { farmerName, farmerPartyId }) {
  const keys = await loadFarmerKeys(tenantId);
  const key = keys.keyOf(farmerPartyId || null, farmerName);
  const pid = key.startsWith('id:') ? key.slice(3) : null;
  const name = String(farmerName || '').trim();
  const where = (alias = '') => {
    const a = alias ? `${alias}.` : '';
    return pid
      ? `(${a}farmer_party_id = ? OR LOWER(TRIM(${a}farmer_name)) = LOWER(TRIM(?)))`
      : `LOWER(TRIM(${a}farmer_name)) = LOWER(TRIM(?))`;
  };
  const params = pid ? [pid, name] : [name];
  const belongs = (row) => keys.keyOf(row.farmer_party_id, row.farmer_name) === key;
  return { key, pid, where, params, belongs };
}

// Advance (dadani) given to a farmer and not yet adjusted against a patti
async function unallocatedAdvance(tenantId, farmerName, farmerPartyId = null) {
  const scope = await farmerScope(tenantId, { farmerName, farmerPartyId });
  const rows = (await query(
    `SELECT settlement_id, mode, amount, farmer_name, farmer_party_id FROM farmer_payments WHERE tenant_id = ? AND ${scope.where()}`,
    [tenantId, ...scope.params]
  )).filter(scope.belongs);
  const given = rows.filter(r => !r.settlement_id && r.mode !== ADVANCE_ADJUST).reduce((s, r) => s + num(r.amount), 0);
  const adjusted = rows.filter(r => r.mode === ADVANCE_ADJUST).reduce((s, r) => s + num(r.amount), 0);
  return round2(Math.max(0, given - adjusted));
}

// Record that `amount` of a patti has been paid; returns the new status
async function applyToSettlement(settlementId, amount) {
  await run(`UPDATE farmer_settlements SET amount_paid = amount_paid + ? WHERE id = ?`, [amount, settlementId]);
  const s = await queryOne(`SELECT net_payable, amount_paid FROM farmer_settlements WHERE id = ?`, [settlementId]);
  const status = statusFor(num(s.net_payable), num(s.amount_paid));
  await run(`UPDATE farmer_settlements SET status = ? WHERE id = ?`, [status, settlementId]);
  return status;
}

async function insertPayment({ tenantId, paymentNo, settlementId, farmerName, farmerPartyId, date, amount, mode, reference, narration, createdBy }) {
  const id = uid('FP');
  await run(`
    INSERT INTO farmer_payments (id, tenant_id, payment_no, settlement_id, farmer_name, farmer_party_id, date, amount, mode, reference, narration, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [id, tenantId, paymentNo, settlementId || null, farmerName, farmerPartyId || null, date, round2(amount), mode, reference || null, narration || null, createdBy || null]);
  return id;
}

// ─────────────────────────── Lots and preview ───────────────────────────
router.get('/lots', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const filter = String(req.query.status || 'all').toLowerCase(); // pending | settled | all
    const tenant = await queryOne(`SELECT * FROM tenants WHERE id = ?`, [tenantId]);
    const rates = tenantRates(tenant);

    const [lots, sales, arrivals, commodities, settlements] = await Promise.all([
      query(`SELECT * FROM sales_lots WHERE tenant_id = ? ORDER BY created_at DESC`, [tenantId]),
      query(`SELECT * FROM split_sales WHERE tenant_id = ? AND ${ACTIVE_SALE}`, [tenantId]),
      query(`SELECT * FROM arrivals WHERE tenant_id = ?`, [tenantId]),
      query(`SELECT * FROM commodities WHERE tenant_id = ?`, [tenantId]),
      query(`SELECT * FROM farmer_settlements WHERE tenant_id = ? AND status != 'Cancelled'`, [tenantId])
    ]);
    const salesByLot = {};
    sales.forEach(s => { (salesByLot[s.lot_id] = salesByLot[s.lot_id] || []).push(s); });
    const arrivalById = {};
    arrivals.forEach(a => { arrivalById[a.id] = a; });
    const commodityByName = {};
    commodities.forEach(c => {
      if (c.name_en) commodityByName[nameKey(c.name_en)] = c;
      if (c.name_hi) commodityByName[nameKey(c.name_hi)] = commodityByName[nameKey(c.name_hi)] || c;
    });
    const settlementByLot = {};
    settlements.forEach(s => { settlementByLot[s.lot_id] = s; });

    const out = [];
    for (const lot of lots) {
      const lotSales = salesByLot[lot.id] || [];
      if (lotSales.length === 0) continue;
      const settlement = settlementByLot[lot.id] || null;
      if (filter === 'pending' && settlement) continue;
      if (filter === 'settled' && !settlement) continue;
      const arrival = lot.arrival_id ? arrivalById[lot.arrival_id] : null;
      // A saved patti keeps the figures it was saved with; otherwise work it out now
      const preview = settlement ? {
        model: settlement.model, totalQty: num(settlement.total_qty), soldQty: num(settlement.sold_qty),
        unsoldQty: Math.max(0, parseInt(lot.remaining_quantity, 10) || 0), saleValue: num(settlement.sale_value),
        gross: num(settlement.gross), commission: num(settlement.commission), marketFee: num(settlement.market_fee),
        unloading: num(settlement.unloading), freight: num(settlement.freight), otherTotal: num(settlement.other_total),
        totalDeductions: num(settlement.total_deductions), netPayable: num(settlement.net_payable)
      } : computeLotSettlement({
        lot, sales: lotSales, arrival, commodity: commodityByName[nameKey(lot.commodity_name)] || null, rates
      });
      out.push({
        lotId: lot.id,
        date: toDateStr(arrival ? arrival.date : lot.created_at),
        farmerName: lot.farmer_name,
        commodity: lot.commodity_name,
        variety: lot.variety,
        truckNo: lot.truck_no,
        // The agent (dalal) who sent the goods, from the New Entry
        agentName: lot.agent_name || (arrival && arrival.agent_name) || '',
        model: preview.model,
        totalQty: preview.totalQty,
        soldQty: preview.soldQty,
        remainingQty: preview.unsoldQty,
        saleValue: preview.saleValue,
        gross: preview.gross,
        commission: preview.commission,
        marketFee: preview.marketFee,
        unloading: preview.unloading,
        freight: preview.freight,
        otherTotal: preview.otherTotal,
        totalDeductions: preview.totalDeductions,
        netPayable: preview.netPayable,
        settlement: settlement ? {
          id: settlement.id,
          settlementNo: settlement.settlement_no,
          status: settlement.status,
          netPayable: num(settlement.net_payable),
          amountPaid: num(settlement.amount_paid)
        } : null
      });
    }
    res.json(out);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch lots for settlement.');
  }
});

router.get('/preview/:lotId', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const ctx = await loadLotContext(tenantId, req.params.lotId);
    if (!ctx) return res.status(404).json({ error: 'Lot not found.' });
    const preview = computeLotSettlement({ ...ctx, overrides: readOverrides(req.query) });
    const existing = await activeSettlementForLot(tenantId, ctx.lot.id);
    const advance = await unallocatedAdvance(tenantId, ctx.lot.farmer_name, ctx.lot.farmer_party_id);
    res.json({
      ...preview,
      sales: ctx.sales.map(saleLine),
      existingSettlement: existing ? settlementView(existing) : null,
      unallocatedAdvance: advance
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not prepare the patti.');
  }
});

// ─────────────────────────── Save a patti ───────────────────────────
router.post('/', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const lotId = String(req.body.lotId || '').trim();
    if (!lotId) return res.status(400).json({ error: 'Lot is required.' });
    const closeLot = req.body.closeLot === true || req.body.closeLot === 'true';
    const adjustAdvance = req.body.adjustAdvance === true || req.body.adjustAdvance === 'true';
    const date = cleanDate(req.body.date);
    const notes = String(req.body.notes || '').trim().slice(0, 300);

    let saved;
    await withTransaction(async () => {
      const ctx = await loadLotContext(tenantId, lotId);
      if (!ctx) throw Object.assign(new Error('Lot not found.'), { status: 404 });
      if (ctx.sales.length === 0) {
        throw Object.assign(new Error('This lot has no sales yet. Record a sale before making the patti.'), { status: 400, code: 'NO_SALES' });
      }
      if (await activeSettlementForLot(tenantId, lotId)) {
        throw Object.assign(new Error('A patti already exists for this lot.'), { status: 409, code: 'ALREADY_SETTLED' });
      }
      const unsold = Math.max(0, parseInt(ctx.lot.remaining_quantity, 10) || 0);
      if (unsold > 0 && !closeLot) {
        throw Object.assign(new Error(`${unsold} units of this lot are still unsold. Sell them, or close the lot to settle only what was sold.`), { status: 400, code: 'LOT_NOT_SOLD', unsold });
      }

      const p = computeLotSettlement({ ...ctx, overrides: readOverrides(req.body) });

      // Close the lot: unsold units are written off (wastage / returned) so no more sales are made on it
      if (unsold > 0) {
        const upd = await run(
          `UPDATE sales_lots SET remaining_quantity = 0, status = 'sold' WHERE id = ? AND tenant_id = ? AND remaining_quantity = ?`,
          [lotId, tenantId, unsold]
        );
        if (upd.changes !== 1) {
          throw Object.assign(new Error('The lot changed while the patti was being made. Refresh and try again.'), { status: 409, code: 'LOT_CHANGED' });
        }
      }

      const countRow = await queryOne(`SELECT COUNT(*) AS n FROM farmer_settlements WHERE tenant_id = ?`, [tenantId]);
      const settlementNo = `KP-${String((parseInt(countRow && countRow.n, 10) || 0) + 1).padStart(4, '0')}`;
      const id = uid('KP');

      await run(`
        INSERT INTO farmer_settlements (
          id, tenant_id, settlement_no, lot_id, date, farmer_name, farmer_phone, commodity, variety, truck_no, unit,
          model, arrival_rate, total_qty, sold_qty, unsold_qty, sale_value, gross,
          commission_pct, commission, market_fee_pct, market_fee, unloading_rate, unloading, freight,
          other_deductions, other_total, total_deductions, net_payable, amount_paid, status, lot_closed, notes, created_by, wastage_qty,
          farmer_party_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
      `, [
        id, tenantId, settlementNo, lotId, date, p.farmerName || 'Farmer', p.farmerPhone || null, p.commodity, p.variety, p.truckNo, p.unit,
        p.model, p.arrivalRate, p.totalQty, p.soldQty, unsold, p.saleValue, p.gross,
        p.commissionPct, p.commission, p.marketFeePct, p.marketFee, p.unloadingRate, p.unloading, p.freight,
        JSON.stringify(p.otherDeductions), p.otherTotal, p.totalDeductions, p.netPayable,
        statusFor(p.netPayable, 0), unsold > 0 ? 1 : 0, notes || null, req.user.name || null, p.wastageQty || 0,
        ctx.lot.farmer_party_id || null
      ]);

      // Adjust advance already given to this farmer against the new patti
      let advanceAdjusted = 0;
      if (adjustAdvance && p.netPayable > 0) {
        const available = await unallocatedAdvance(tenantId, p.farmerName, ctx.lot.farmer_party_id);
        advanceAdjusted = round2(Math.min(available, p.netPayable));
        if (advanceAdjusted > 0) {
          await insertPayment({
            tenantId, paymentNo: uid('KPAY'), settlementId: id, farmerName: p.farmerName, farmerPartyId: ctx.lot.farmer_party_id, date,
            amount: advanceAdjusted, mode: ADVANCE_ADJUST, narration: `Advance adjusted on patti ${settlementNo}`,
            createdBy: req.user.name
          });
          await applyToSettlement(id, advanceAdjusted);
        }
      }

      saved = { id, settlementNo, advanceAdjusted, netPayable: p.netPayable, farmerName: p.farmerName };
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CREATE_SETTLEMENT', entityType: 'farmer_settlement', entityId: saved.id,
      details: `Kisan Patti ${saved.settlementNo} for lot ${lotId} (${saved.farmerName}): net ₹${saved.netPayable}${saved.advanceAdjusted ? `, advance adjusted ₹${saved.advanceAdjusted}` : ''}`,
      ipAddress: req.ip
    });

    const row = await queryOne(`SELECT * FROM farmer_settlements WHERE id = ?`, [saved.id]);
    res.status(201).json({ message: `Kisan Patti ${saved.settlementNo} saved.`, settlement: settlementView(row) });
  } catch (err) {
    if (err && err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message, code: err.code, unsold: err.unsold });
    }
    return sendSafeError(res, err, 'Could not save the patti.');
  }
});

// ─────────────────────────── Lists ───────────────────────────
router.get('/', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    let q = `SELECT * FROM farmer_settlements WHERE tenant_id = ?`;
    const params = [tenantId];
    // One farmer: by name, or by party (farmerPartyId) when two farmers share the name
    let scope = null;
    if (req.query.farmer || req.query.farmerPartyId) {
      scope = await farmerScope(tenantId, { farmerName: req.query.farmer, farmerPartyId: req.query.farmerPartyId });
      q += ` AND ${scope.where()}`;
      params.push(...scope.params);
    }
    const status = String(req.query.status || '').trim();
    if (status === 'open') q += ` AND status IN ('Pending', 'Partial')`;
    else if (status) { q += ` AND status = ?`; params.push(status); }
    if (req.query.fromDate) { q += ` AND date >= ?`; params.push(cleanDate(req.query.fromDate)); }
    if (req.query.toDate) { q += ` AND date <= ?`; params.push(cleanDate(req.query.toDate)); }
    const term = searchTerm(req.query.q);
    if (term) {
      q += ` AND (LOWER(COALESCE(settlement_no, '')) LIKE ? OR LOWER(COALESCE(farmer_name, '')) LIKE ? OR LOWER(COALESCE(lot_id, '')) LIKE ?
        OR LOWER(COALESCE(commodity, '')) LIKE ? OR LOWER(COALESCE(truck_no, '')) LIKE ?)`;
      params.push(term, term, term, term, term);
    }
    const order = ` ORDER BY date DESC, created_at DESC, id DESC`;
    const paging = readPaging(req.query);
    if (scope) {
      // Few rows per farmer: pick them exactly here, then page
      const all = (await query(q + order, params)).filter(scope.belongs).map(settlementView);
      const rows = paging ? all.slice(paging.offset, paging.offset + paging.limit) : all;
      return sendList(res, paging, rows, all.length);
    }
    const total = paging
      ? parseInt((await queryOne(q.replace('SELECT * FROM', 'SELECT COUNT(*) AS n FROM'), params)).n, 10) || 0
      : null;
    q += order;
    if (paging) q += ` LIMIT ${paging.limit} OFFSET ${paging.offset}`;
    const rows = (await query(q, params)).map(settlementView);
    return sendList(res, paging, rows, paging ? total : rows.length);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch pattis.');
  }
});

// ---- Farmer statement (khata) with a running balance ----
// GET /farmers/statement?farmer=&fromDate=&toDate=
// Credit = net amount of each Kisan Patti (owed to the farmer); debit = money paid to the farmer,
// advances included. Balance > 0: the firm owes the farmer; < 0: the farmer owes the firm.
// Cancelled pattis and cancelled payments (with their reversals) are left out.
router.get('/farmers/statement', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const farmer = String(req.query.farmer || '').trim();
    const farmerPartyId = String(req.query.farmerPartyId || '').trim() || null;
    if (!farmer && !farmerPartyId) return res.status(400).json({ error: 'Farmer name is required.' });
    const fromDate = filterDate(req.query.fromDate);
    const toDate = filterDate(req.query.toDate);
    const scope = await farmerScope(tenantId, { farmerName: farmer, farmerPartyId });
    const [pattis, payments, party] = await Promise.all([
      query(`SELECT * FROM farmer_settlements WHERE tenant_id = ? AND status != 'Cancelled' AND ${scope.where()}`, [tenantId, ...scope.params]),
      query(`
        SELECT p.*, s.settlement_no FROM farmer_payments p LEFT JOIN farmer_settlements s ON s.id = p.settlement_id
        WHERE p.tenant_id = ? AND ${scope.where('p')}
          AND p.mode != ? AND p.reversal_of IS NULL AND COALESCE(p.reversed, 0) = 0
      `, [tenantId, ...scope.params, ADVANCE_ADJUST]),
      scope.pid
        ? queryOne(`SELECT name, mobile, city, address FROM parties WHERE tenant_id = ? AND id = ?`, [tenantId, scope.pid])
        : queryOne(`SELECT name, mobile, city, address FROM parties WHERE tenant_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) ORDER BY CASE WHEN type = 'Farmer' THEN 0 ELSE 1 END LIMIT 1`, [tenantId, farmer])
    ]).then(([s, p, party]) => [s.filter(scope.belongs), p.filter(scope.belongs), party]);
    if (!pattis.length && !payments.length && !party) return res.status(404).json({ error: 'Farmer not found.' });

    const timeOf = (v) => {
      if (!v) return 0;
      const t = v instanceof Date ? v.getTime() : new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    const rows = [];
    pattis.forEach(p => rows.push({
      date: toDateStr(p.date), sortKey: timeOf(p.created_at), type: 'patti', ref: p.settlement_no, settlementId: p.id,
      lotId: p.lot_id, commodity: p.commodity || '', quantity: num(p.sold_qty), gross: round2(num(p.gross)),
      deductions: round2(num(p.total_deductions)), debit: 0, credit: round2(num(p.net_payable))
    }));
    payments.forEach(p => rows.push({
      date: toDateStr(p.date), sortKey: timeOf(p.created_at), type: p.settlement_id ? 'payment' : 'advance', ref: p.payment_no,
      settlementNo: p.settlement_no || null, mode: p.mode, reference: p.reference || '', debit: round2(num(p.amount)), credit: 0
    }));
    rows.sort((a, b) => a.date.localeCompare(b.date) || (a.sortKey - b.sortKey) || (b.credit - a.credit));

    let running = 0;
    let opening = 0;
    const list = [];
    rows.forEach(r => {
      running = round2(running + r.credit - r.debit);
      if (fromDate && r.date < fromDate) { opening = running; return; }
      if (toDate && r.date > toDate) return;
      const { sortKey, ...rest } = r;
      list.push({ ...rest, balance: running });
    });
    const totalDebit = round2(list.reduce((s, r) => s + r.debit, 0));
    const totalCredit = round2(list.reduce((s, r) => s + r.credit, 0));

    // Lots sold but not yet settled on a patti (shown for information, not in the balance)
    const settledLots = new Set(pattis.map(p => p.lot_id));
    const lots = (await query(
      `SELECT id, farmer_name, farmer_party_id FROM sales_lots WHERE tenant_id = ? AND ${scope.where()} AND COALESCE(status, '') != 'cancelled'`,
      [tenantId, ...scope.params]
    )).filter(scope.belongs);
    const openLotIds = lots.map(l => l.id).filter(id => !settledLots.has(id));
    let unsettledSaleValue = 0;
    for (let i = 0; i < openLotIds.length; i += 200) {
      const chunk = openLotIds.slice(i, i + 200);
      (await query(`SELECT quantity, rate, gross_amount FROM split_sales WHERE tenant_id = ? AND ${ACTIVE_SALE} AND lot_id IN (${chunk.map(() => '?').join(', ')})`, [tenantId, ...chunk]))
        .forEach(s => { unsettledSaleValue += saleGross(s); });
    }
    const phone = (party && party.mobile) || (pattis.find(p => p.farmer_phone) || {}).farmer_phone || '';

    res.json({
      party: { type: 'farmer', name: (party && party.name) || farmer || (pattis[0] && pattis[0].farmer_name) || '', partyId: scope.pid, phone, address: (party && (party.city || party.address)) || '' },
      fromDate, toDate,
      asOn: todayIST(),
      openingBalance: round2(opening),
      rows: list,
      totalDebit,
      totalCredit,
      closingBalance: round2(opening + totalCredit - totalDebit),
      unsettledSaleValue: round2(unsettledSaleValue),
      unsettledLots: openLotIds.length
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not prepare the statement.');
  }
});

router.get('/farmers', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const [settlements, payments, lots, sales, keys, parties] = await Promise.all([
      query(`SELECT id, farmer_name, farmer_phone, farmer_party_id, net_payable, amount_paid, status FROM farmer_settlements WHERE tenant_id = ? AND status != 'Cancelled'`, [tenantId]),
      query(`SELECT settlement_id, farmer_name, farmer_party_id, amount, mode FROM farmer_payments WHERE tenant_id = ?`, [tenantId]),
      query(`SELECT id, farmer_name, farmer_phone, farmer_location, farmer_party_id FROM sales_lots WHERE tenant_id = ?`, [tenantId]),
      query(`SELECT lot_id, quantity, rate, gross_amount FROM split_sales WHERE tenant_id = ? AND ${ACTIVE_SALE}`, [tenantId]),
      loadFarmerKeys(tenantId),
      query(`SELECT id, name, mobile, city, address FROM parties WHERE tenant_id = ?`, [tenantId])
    ]);
    const partyById = {};
    parties.forEach(p => { partyById[p.id] = p; });

    // One entry per farmer: their party, or their name when they are not a saved party
    const map = {};
    const entry = (row, phone, place) => {
      if (!nameKey(row.farmer_name) && !row.farmer_party_id) return null;
      const key = keys.keyOf(row.farmer_party_id, row.farmer_name);
      if (!map[key]) {
        const pid = key.startsWith('id:') ? key.slice(3) : null;
        const party = pid ? partyById[pid] : null;
        map[key] = {
          key, farmerPartyId: pid, farmerName: String((party && party.name) || row.farmer_name || '').trim(),
          phone: (party && party.mobile) || phone || '', place: (party && (party.address || party.city)) || place || '',
          sameName: false, pattis: 0, openPattis: 0, netPayable: 0,
          paidOnPattis: 0, balanceDue: 0, advanceGiven: 0, advanceAdjusted: 0, unallocatedAdvance: 0,
          totalPaid: 0, unsettledLots: 0, unsettledSaleValue: 0, netPosition: 0
        };
      }
      if (!map[key].phone && phone) map[key].phone = phone;
      if (!map[key].place && place) map[key].place = place;
      return map[key];
    };

    const settledLots = new Set();
    settlements.forEach(s => {
      const e = entry(s, s.farmer_phone);
      if (!e) return;
      e.pattis += 1;
      if (s.status === 'Pending' || s.status === 'Partial') e.openPattis += 1;
      e.netPayable += num(s.net_payable);
      e.paidOnPattis += num(s.amount_paid);
    });
    (await query(`SELECT lot_id FROM farmer_settlements WHERE tenant_id = ? AND status != 'Cancelled'`, [tenantId]))
      .forEach(r => settledLots.add(r.lot_id));

    payments.forEach(p => {
      const e = entry(p);
      if (!e) return;
      const amt = num(p.amount);
      if (p.mode === ADVANCE_ADJUST) e.advanceAdjusted += amt;
      else {
        e.totalPaid += amt;
        if (!p.settlement_id) e.advanceGiven += amt;
      }
    });

    const saleValueByLot = {};
    sales.forEach(s => { saleValueByLot[s.lot_id] = (saleValueByLot[s.lot_id] || 0) + saleGross(s); });
    lots.forEach(l => {
      if (settledLots.has(l.id) || !saleValueByLot[l.id]) return;
      const e = entry(l, l.farmer_phone, l.farmer_location);
      if (!e) return;
      e.unsettledLots += 1;
      e.unsettledSaleValue += saleValueByLot[l.id];
    });

    const list = Object.values(map).map(e => {
      const balanceDue = Math.max(0, e.netPayable - e.paidOnPattis);
      const unallocatedAdvanceAmt = Math.max(0, e.advanceGiven - e.advanceAdjusted);
      return {
        ...e,
        netPayable: round2(e.netPayable),
        paidOnPattis: round2(e.paidOnPattis),
        balanceDue: round2(balanceDue),
        advanceGiven: round2(e.advanceGiven),
        advanceAdjusted: round2(e.advanceAdjusted),
        unallocatedAdvance: round2(unallocatedAdvanceAmt),
        totalPaid: round2(e.totalPaid),
        unsettledSaleValue: round2(e.unsettledSaleValue),
        // Positive: the agency owes the farmer; negative: the farmer owes the agency (advance)
        netPosition: round2(balanceDue - unallocatedAdvanceAmt)
      };
    }).sort((a, b) => b.netPosition - a.netPosition || a.farmerName.localeCompare(b.farmerName));

    // Two farmers with the same name: the screen shows their village / phone to tell them apart
    const nameCount = {};
    list.forEach(e => { nameCount[nameKey(e.farmerName)] = (nameCount[nameKey(e.farmerName)] || 0) + 1; });
    list.forEach(e => { e.sameName = nameCount[nameKey(e.farmerName)] > 1; });

    res.json(list);
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch farmer balances.');
  }
});

router.get('/payments', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    let q = `
      SELECT p.*, s.settlement_no FROM farmer_payments p
      LEFT JOIN farmer_settlements s ON s.id = p.settlement_id
      WHERE p.tenant_id = ?`;
    const params = [tenantId];
    let scope = null;
    if (req.query.farmer || req.query.farmerPartyId) {
      scope = await farmerScope(tenantId, { farmerName: req.query.farmer, farmerPartyId: req.query.farmerPartyId });
      q += ` AND ${scope.where('p')}`;
      params.push(...scope.params);
    }
    q += ` ORDER BY p.date DESC, p.created_at DESC LIMIT 500`;
    let rows = await query(q, params);
    if (scope) rows = rows.filter(scope.belongs);
    res.json(rows.map(r => ({ ...r, date: toDateStr(r.date) })));
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch farmer payments.');
  }
});

// ─────────────────────────── Pay a farmer ───────────────────────────
router.post('/payments', authenticate, canPay, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const amount = round2(num(req.body.amount));
    if (!(amount > 0) || amount > 1e12) return res.status(400).json({ error: 'Enter a valid amount greater than 0.' });
    const mode = PAYMENT_MODES.find(m => m.toLowerCase() === String(req.body.mode || 'Cash').trim().toLowerCase());
    if (!mode) return res.status(400).json({ error: 'Invalid payment mode.' });
    const date = cleanDate(req.body.date);
    const reference = String(req.body.reference || '').trim().slice(0, 100);
    const narration = String(req.body.narration || '').trim().slice(0, 250);
    const settlementId = String(req.body.settlementId || '').trim();
    const asAdvance = req.body.asAdvance === true || req.body.asAdvance === 'true';
    let farmerName = String(req.body.farmerName || '').trim().slice(0, 150);
    // Which of two farmers with the same name (optional; the patti decides when one is picked)
    let farmerPartyId = String(req.body.farmerPartyId || '').trim() || null;

    const paymentNo = uid('KPAY');
    const allocations = []; // [{ settlementId, settlementNo, amount }]
    let advanceAmount = 0;

    await withTransaction(async () => {
      if (settlementId) {
        const s = await queryOne(`SELECT * FROM farmer_settlements WHERE id = ? AND tenant_id = ?`, [settlementId, tenantId]);
        if (!s) throw Object.assign(new Error('Patti not found.'), { status: 404 });
        if (s.status === 'Cancelled') throw Object.assign(new Error('This patti is cancelled.'), { status: 400 });
        farmerName = s.farmer_name;
        farmerPartyId = s.farmer_party_id || null;
        const due = round2(num(s.net_payable) - num(s.amount_paid));
        if (amount > due + 0.5) {
          throw Object.assign(new Error(`Only ₹${Math.max(0, due)} is due on patti ${s.settlement_no}.`), { status: 400, code: 'OVERPAYMENT', due });
        }
        allocations.push({ settlementId: s.id, settlementNo: s.settlement_no, amount });
      } else {
        if (!farmerName && !farmerPartyId) throw Object.assign(new Error('Farmer name is required.'), { status: 400 });
        if (mode === ADVANCE_ADJUST) throw Object.assign(new Error('Choose a patti to adjust the advance against.'), { status: 400 });
        const scope = await farmerScope(tenantId, { farmerName, farmerPartyId });
        // The farmer's party (also when only the name was given and it belongs to one party)
        farmerPartyId = scope.pid;
        if (!farmerName && scope.pid) {
          const party = await queryOne(`SELECT name FROM parties WHERE id = ? AND tenant_id = ?`, [scope.pid, tenantId]);
          farmerName = String((party && party.name) || '').trim();
          if (!farmerName) throw Object.assign(new Error('Farmer not found.'), { status: 404 });
        }
        let remaining = amount;
        if (!asAdvance) {
          // Pay the oldest open pattis first; anything left over is an advance
          const open = (await query(`
            SELECT id, settlement_no, net_payable, amount_paid, farmer_name, farmer_party_id FROM farmer_settlements
            WHERE tenant_id = ? AND ${scope.where()} AND status IN ('Pending', 'Partial')
            ORDER BY date ASC, created_at ASC
          `, [tenantId, ...scope.params])).filter(scope.belongs);
          for (const s of open) {
            if (remaining <= 0.005) break;
            const due = round2(num(s.net_payable) - num(s.amount_paid));
            if (due <= 0) continue;
            const take = round2(Math.min(due, remaining));
            allocations.push({ settlementId: s.id, settlementNo: s.settlement_no, amount: take });
            remaining = round2(remaining - take);
          }
        }
        advanceAmount = round2(remaining);
      }

      if (mode === ADVANCE_ADJUST) {
        const available = await unallocatedAdvance(tenantId, farmerName, farmerPartyId);
        if (amount > available + 0.005) {
          throw Object.assign(new Error(`Only ₹${available} of advance is available to adjust.`), { status: 400, code: 'NO_ADVANCE', available });
        }
      }

      for (const a of allocations) {
        await insertPayment({
          tenantId, paymentNo, settlementId: a.settlementId, farmerName, farmerPartyId, date, amount: a.amount, mode, reference,
          narration: narration || `Payment on patti ${a.settlementNo}`, createdBy: req.user.name
        });
        a.status = await applyToSettlement(a.settlementId, a.amount);
      }
      if (advanceAmount > 0) {
        await insertPayment({
          tenantId, paymentNo, settlementId: null, farmerName, farmerPartyId, date, amount: advanceAmount, mode, reference,
          narration: narration || 'Advance to farmer', createdBy: req.user.name
        });
      }

      // Money actually leaves the agency (an advance adjustment moves no money):
      // cash from the Rokad, Bank/UPI/Cheque from the bank book
      if (mode !== ADVANCE_ADJUST) {
        const moneyMode = moneyModeOf(mode);
        await recordMoney({
          tenantId, direction: 'OUT', moneyMode, amount,
          title: `Kisan payment - ${farmerName} (${paymentNo})${moneyMode === 'bank' ? ` via ${mode}${reference ? ` Ref ${reference}` : ''}` : ''}`,
          date, time: nowTimeIST(), refType: 'farmer_payment', refId: paymentNo, voucherNo: paymentNo,
          createdBy: req.user.name || null
        });
        await postJournalLine({
          tenantId, voucherNo: paymentNo, date,
          debitAccount: `${CREDITOR_PREFIX}${farmerName}`, creditAccount: bookAccount(moneyMode), amount,
          narration: `Kisan payment to ${farmerName} via ${mode}${reference ? ` (Ref ${reference})` : ''}${allocations.length ? ` - ${allocations.map(a => a.settlementNo).join(', ')}` : ''}${advanceAmount > 0 ? ` - advance ₹${advanceAmount}` : ''}`,
          createdBy: req.user.name || 'System'
        });
      }
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'FARMER_PAYMENT', entityType: 'farmer_payment', entityId: paymentNo,
      details: `Paid ₹${amount} to ${farmerName} via ${mode}${allocations.length ? ` on ${allocations.map(a => `${a.settlementNo} ₹${a.amount}`).join(', ')}` : ''}${advanceAmount > 0 ? `, advance ₹${advanceAmount}` : ''}`,
      ipAddress: req.ip
    });

    res.status(201).json({
      message: `Payment of ₹${amount} to ${farmerName} recorded.`,
      paymentNo,
      farmerName,
      farmerPartyId,
      allocations,
      advanceAmount
    });
  } catch (err) {
    if (err && err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message, code: err.code, due: err.due, available: err.available });
    }
    return sendSafeError(res, err, 'Could not record the payment.');
  }
});

// Cancel a farmer payment (all its rows: pattis it paid and any advance part).
// Each row gets a negative reversal row, the pattis owe that money again, and the
// cash/bank entry and voucher are reversed today. An advance already adjusted on a
// patti cannot be cancelled until that patti is cancelled.
router.post('/payments/:paymentNo/cancel', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const paymentNo = String(req.params.paymentNo || '');
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.', code: 'REASON_REQUIRED' });

    let rows = [];
    let total = 0;
    await withTransaction(async () => {
      rows = await query(
        `SELECT * FROM farmer_payments WHERE tenant_id = ? AND payment_no = ? AND reversal_of IS NULL ORDER BY created_at ASC`,
        [tenantId, paymentNo]
      );
      if (!rows.length) throw Object.assign(new Error('Payment not found.'), { status: 404 });
      if (rows.some(r => num(r.reversed))) throw Object.assign(new Error('This payment is already cancelled.'), { status: 400, code: 'ALREADY_CANCELLED' });
      if (rows.some(r => r.mode === ADVANCE_ADJUST)) {
        throw Object.assign(new Error('An advance adjustment is undone by cancelling its patti.'), { status: 409, code: 'ADVANCE_ADJUST' });
      }
      const farmerName = rows[0].farmer_name;
      const advancePart = round2(rows.filter(r => !r.settlement_id).reduce((s, r) => s + num(r.amount), 0));
      if (advancePart > 0) {
        const available = await unallocatedAdvance(tenantId, farmerName, rows[0].farmer_party_id);
        if (advancePart > available + 0.005) {
          throw Object.assign(new Error('Part of this advance is already adjusted on a patti. Cancel that patti first.'), { status: 409, code: 'ADVANCE_USED' });
        }
      }

      const today = todayIST();
      for (const r of rows) {
        const amt = num(r.amount);
        total += amt;
        const revId = uid('FP');
        await run(`
          INSERT INTO farmer_payments (id, tenant_id, payment_no, settlement_id, farmer_name, farmer_party_id, date, amount, mode, reference, narration, created_by, reversal_of)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [revId, tenantId, `REV-${paymentNo}`, r.settlement_id || null, r.farmer_name, r.farmer_party_id || null, today, -round2(amt), r.mode,
          r.reference || null, `Cancelled: ${reason}`.slice(0, 250), req.user.name || null, r.id]);
        await run(`UPDATE farmer_payments SET reversed = 1 WHERE id = ?`, [r.id]);
        if (r.settlement_id) await applyToSettlement(r.settlement_id, -amt);
      }
      total = round2(total);

      const lines = await reverseVoucher({ tenantId, voucherNo: paymentNo, date: today, reason, createdBy: req.user.name });
      const reversed = await reverseMoney({
        tenantId, refType: 'farmer_payment', refId: paymentNo, journalLineIds: lines.map(l => l.id),
        date: today, time: nowTimeIST(), reason, createdBy: req.user.name
      });
      // Payments saved before money entries were linked to them
      if (!reversed && moneyModeOf(rows[0].mode) === 'cash') {
        await recordMoney({
          tenantId, direction: 'IN', moneyMode: 'cash', amount: total,
          title: `Reversal: Kisan payment - ${farmerName} (${paymentNo}) (${reason})`, date: today, time: nowTimeIST(),
          refType: 'farmer_payment', refId: paymentNo, voucherNo: `REV-${paymentNo}`, createdBy: req.user.name || null
        });
      }
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_FARMER_PAYMENT', entityType: 'farmer_payment', entityId: paymentNo,
      details: `Farmer payment ${paymentNo} of ₹${total} to ${rows[0].farmer_name} cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Payment ${paymentNo} cancelled.`, amount: total });
  } catch (err) {
    if (err && err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    return sendSafeError(res, err, 'Could not cancel the payment.');
  }
});

// ─────────────────────────── One patti ───────────────────────────
router.get('/:id', authenticate, async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const row = await queryOne(`SELECT * FROM farmer_settlements WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
    if (!row) return res.status(404).json({ error: 'Patti not found.' });
    const sales = await query(`SELECT * FROM split_sales WHERE lot_id = ? AND tenant_id = ? AND ${ACTIVE_SALE} ORDER BY created_at ASC`, [row.lot_id, tenantId]);
    const payments = await query(`SELECT * FROM farmer_payments WHERE settlement_id = ? AND tenant_id = ? ORDER BY date ASC, created_at ASC`, [row.id, tenantId]);
    // The agent (dalal) of the lot, shown on the patti
    const lot = await queryOne(`SELECT agent_name FROM sales_lots WHERE id = ? AND tenant_id = ?`, [row.lot_id, tenantId]);
    res.json({
      ...settlementView(row),
      agent_name: lot?.agent_name || '',
      sales: sales.map(saleLine),
      payments: payments.map(p => ({ ...p, date: toDateStr(p.date) }))
    });
  } catch (err) {
    return sendSafeError(res, err, 'Could not fetch the patti.');
  }
});

router.post('/:id/cancel', authenticate, requireRole('shop_admin', 'super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId;
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) return res.status(400).json({ error: 'Please give a reason for cancelling.' });

    let row;
    await withTransaction(async () => {
      row = await queryOne(`SELECT * FROM farmer_settlements WHERE id = ? AND tenant_id = ?`, [req.params.id, tenantId]);
      if (!row) throw Object.assign(new Error('Patti not found.'), { status: 404 });
      if (row.status === 'Cancelled') throw Object.assign(new Error('This patti is already cancelled.'), { status: 400 });
      // Net real money paid on it (a cancelled payment and its reversal add up to zero)
      const paid = await queryOne(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM farmer_payments WHERE settlement_id = ? AND tenant_id = ? AND mode != ?`,
        [row.id, tenantId, ADVANCE_ADJUST]
      );
      if (num(paid && paid.total) > 0.005) {
        throw Object.assign(new Error('Money has already been paid on this patti, so it cannot be cancelled.'), { status: 409, code: 'HAS_PAYMENTS' });
      }
      // An advance adjusted on this patti becomes available again
      await run(`DELETE FROM farmer_payments WHERE settlement_id = ? AND tenant_id = ? AND mode = ?`, [row.id, tenantId, ADVANCE_ADJUST]);
      await run(`
        UPDATE farmer_settlements SET status = 'Cancelled', amount_paid = 0, cancelled_at = CURRENT_TIMESTAMP, cancelled_by = ?, cancel_reason = ?
        WHERE id = ?
      `, [req.user.name || null, reason, row.id]);
      // Re-open the units that were written off when the lot was closed
      const unsold = parseInt(row.unsold_qty, 10) || 0;
      if (num(row.lot_closed) && unsold > 0) {
        await run(
          `UPDATE sales_lots SET remaining_quantity = remaining_quantity + ?, status = 'live' WHERE id = ? AND tenant_id = ?`,
          [unsold, row.lot_id, tenantId]
        );
      }
    });

    await auditLog({
      tenantId, userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      action: 'CANCEL_SETTLEMENT', entityType: 'farmer_settlement', entityId: row.id,
      details: `Kisan Patti ${row.settlement_no} (${row.farmer_name}, lot ${row.lot_id}) cancelled: ${reason}`,
      ipAddress: req.ip
    });
    res.json({ message: `Patti ${row.settlement_no} cancelled.` });
  } catch (err) {
    if (err && err.status && err.status < 500) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    return sendSafeError(res, err, 'Could not cancel the patti.');
  }
});

module.exports = router;
