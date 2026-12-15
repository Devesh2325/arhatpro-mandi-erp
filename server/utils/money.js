// One place to post money movements and their journal vouchers, and to reverse them.
//
// The money book (cash_transactions) holds BOTH books:
//   mode = 'cash' -> Rokad (cash in hand)
//   mode = 'bank' -> Bank book (UPI, NEFT/RTGS, cheque, bank transfer)
// Every row carries its business date, and ref_type/ref_id point at what it belongs to
// (a sale, a receipt, a farmer payment...). Nothing is ever deleted: a cancellation adds
// an opposite row (reversal_of -> original) and marks the original reversed_by.
//
// Journal lines whose cash/bank side is already in the money book are saved with
// money_synced = 1, so a later data migration never adds that money twice.
const { query, run } = require('../database/db');
const { CASH_ACCOUNT, BANK_ACCOUNT } = require('./accounts');

const uid = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// 'Cash', 'Immediate Cash' -> cash; 'UPI', 'Bank / UPI', 'NEFT', 'Cheque'... -> bank
function moneyModeOf(modeText) {
  return /cash|immediate/i.test(String(modeText || 'cash')) ? 'cash' : 'bank';
}

const bookAccount = (moneyMode) => (moneyMode === 'bank' ? BANK_ACCOUNT : CASH_ACCOUNT);
const isMoneyAccount = (name) => name === CASH_ACCOUNT || name === BANK_ACCOUNT;

/**
 * Add one row to the cash or bank book. direction: 'IN' (JAMA) or 'OUT' (KHARCH).
 * Returns the new row id.
 */
async function recordMoney({
  tenantId, direction, moneyMode = 'cash', amount, title, date, time = '',
  refType = null, refId = null, partyId = null, accountHead = null, voucherNo = null,
  createdBy = null, reversalOf = null
}) {
  const id = uid('TX');
  await run(`
    INSERT INTO cash_transactions (
      id, tenant_id, type, title, amount, time, date, mode, ref_type, ref_id,
      party_id, account_head, voucher_no, reversal_of, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    id, tenantId, direction === 'IN' ? 'JAMA' : 'KHARCH', String(title || '').slice(0, 250), round2(amount),
    time || '', date, moneyMode === 'bank' ? 'bank' : 'cash', refType, refId,
    partyId, accountHead, voucherNo, reversalOf, createdBy
  ]);
  return id;
}

/** Insert one balanced journal line (Dr = Cr). */
async function postJournalLine({ tenantId, voucherNo, date, debitAccount, creditAccount, amount, narration, createdBy, reversalOf = null }) {
  if (!(Number(amount) > 0)) return null;
  const id = uid('JV');
  const synced = isMoneyAccount(debitAccount) || isMoneyAccount(creditAccount) ? 1 : 0;
  await run(`
    INSERT INTO journal_entries (id, tenant_id, voucher_no, date, debit_account, credit_account, amount, narration, created_by, status, reversal_of, money_synced)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)
  `, [id, tenantId, voucherNo, date, debitAccount, creditAccount, round2(amount), narration || null, createdBy || 'System', reversalOf, synced]);
  return id;
}

/**
 * Reverse the money rows that belong to something: rows with this ref, plus rows that the
 * migration created for the bank side of the given journal line ids. Each reversal is an
 * opposite row dated `date`. Returns the number of rows reversed.
 */
async function reverseMoney({ tenantId, refType, refId, journalLineIds = [], date, time = '', reason = '', createdBy = null }) {
  const params = [tenantId, refType, String(refId)];
  let sql = `
    SELECT * FROM cash_transactions
    WHERE tenant_id = ? AND reversal_of IS NULL AND reversed_by IS NULL
      AND ((ref_type = ? AND ref_id = ?)`;
  if (journalLineIds.length) {
    sql += ` OR (ref_type = 'jv_line' AND ref_id IN (${journalLineIds.map(() => '?').join(', ')}))`;
    params.push(...journalLineIds);
  }
  sql += `)`;
  const rows = await query(sql, params);
  for (const row of rows) {
    const revId = await recordMoney({
      tenantId,
      direction: row.type === 'JAMA' ? 'OUT' : 'IN',
      moneyMode: row.mode === 'bank' ? 'bank' : 'cash',
      amount: row.amount,
      title: `Reversal: ${row.title}${reason ? ` (${reason})` : ''}`,
      date, time,
      refType: row.ref_type, refId: row.ref_id, partyId: row.party_id, accountHead: row.account_head,
      voucherNo: row.voucher_no ? `REV-${row.voucher_no}` : null,
      createdBy, reversalOf: row.id
    });
    await run(`UPDATE cash_transactions SET reversed_by = ? WHERE id = ?`, [revId, row.id]);
  }
  return rows.length;
}

/**
 * Reverse every active line of a voucher: posts swapped lines under REV-<voucher> and marks
 * the originals 'Reversed'. Returns the original lines (so callers can reverse their money).
 */
async function reverseVoucher({ tenantId, voucherNo, date, reason = '', createdBy = null }) {
  const lines = await query(`
    SELECT * FROM journal_entries
    WHERE tenant_id = ? AND voucher_no = ? AND reversal_of IS NULL AND COALESCE(status, 'Active') != 'Reversed'
  `, [tenantId, voucherNo]);
  for (const line of lines) {
    await postJournalLine({
      tenantId,
      voucherNo: `REV-${voucherNo}`,
      date,
      debitAccount: line.credit_account,
      creditAccount: line.debit_account,
      amount: line.amount,
      narration: `Reversal of ${voucherNo}${reason ? `: ${reason}` : ''}`,
      createdBy,
      reversalOf: line.id
    });
    await run(`UPDATE journal_entries SET status = 'Reversed' WHERE id = ?`, [line.id]);
  }
  return lines;
}

// Cash/UPI/bank sales are paid on the spot; anything else goes on the buyer's udhaar
const isImmediateMode = (mode) => /^(immediate|cash|upi|paid|neft|rtgs|bank)/i.test(String(mode || ''));

module.exports = {
  uid, round2, moneyModeOf, bookAccount, isMoneyAccount, isImmediateMode,
  recordMoney, postJournalLine, reverseMoney, reverseVoucher
};
