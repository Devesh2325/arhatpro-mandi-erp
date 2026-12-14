// Ledger account identifiers saved in journal_entries. They are data, not UI text:
// the client shows translated labels. Must match client/src/constants/accounts.js.
const CASH_ACCOUNT = 'Cash in Hand (रोकड़ बही)';
const BANK_ACCOUNT = 'Bank / Online Account';
const DEBTOR_PREFIX = 'Sundry Debtors - ';
const CREDITOR_PREFIX = 'Sundry Creditors - ';
const FREIGHT_PREFIX = 'Transporter Freight Payable - ';

// "Sundry Debtors - Ram" -> "Ram"; "Ram" -> "Ram"
function partyNameFromAccount(accountName) {
  return String(accountName || '')
    .replace(/^Sundry (Debtors|Creditors) - /i, '')
    .trim();
}

const isCashAccount = (accountName) => String(accountName || '').trim() === CASH_ACCOUNT;

module.exports = { CASH_ACCOUNT, BANK_ACCOUNT, DEBTOR_PREFIX, CREDITOR_PREFIX, FREIGHT_PREFIX, partyNameFromAccount, isCashAccount };
