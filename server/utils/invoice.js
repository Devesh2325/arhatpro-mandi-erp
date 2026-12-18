// Invoices for plan payments (what an agency pays ArhatPro).
//
// The invoice is built once, when the payment is confirmed, from the business details the super admin
// saved (Business & payments → Business & GST) and the agency's details, and kept with the payment
// (payments.invoice_data), so later changes to either never rewrite an issued invoice.
//
//   GST charged (tax > 0)   → "Tax invoice": CGST + SGST when the agency is in the seller's state, else IGST
//   no GST                  → "Bill of supply" (for a business that is not GST-registered)
//
// Pure functions only: the caller loads the rows.

const GST_STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const stateFromGstin = (gstin) => {
  const g = String(gstin || '').trim().toUpperCase();
  return GSTIN_RE.test(g) && GST_STATES[g.slice(0, 2)] ? g.slice(0, 2) : '';
};

const round2 = (n) => Math.round(Number(n) * 100) / 100;

// Indian financial year of a date, e.g. 2026-12-17 → "26-27"
function financialYear(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

// "AP/26-27/00012": at most 16 characters, as GST rules require
function formatInvoiceNo(prefix, fy, serial) {
  return `${prefix}/${fy}/${String(serial).padStart(5, '0')}`.slice(0, 16);
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n) {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;
}
function threeDigits(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ');
}

// 12345.5 → "Rupees Twelve Thousand Three Hundred Forty Five and Fifty Paise Only" (Indian grouping)
function rupeesInWords(amount) {
  const total = Math.round(Math.abs(Number(amount) || 0) * 100);
  let rupees = Math.floor(total / 100);
  const paise = total % 100;
  if (rupees === 0 && paise === 0) return 'Rupees Zero Only';
  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(`${crore >= 100 ? threeDigits(crore) : twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rupees) parts.push(threeDigits(rupees));
  const words = parts.join(' ');
  return `Rupees ${words || 'Zero'}${paise ? ` and ${twoDigits(paise)} Paise` : ''} Only`;
}

// The GST rate charged. The tax was rounded to whole rupees (999 × 18% = 179.82 → 180), so the plain
// ratio is a little off (18.02%): it is snapped to the GST slab it came from.
const GST_SLABS = [0.25, 3, 5, 12, 18, 28];
function taxRate(base, tax) {
  if (!(base > 0) || !(tax > 0)) return 0;
  const raw = (tax / base) * 100;
  const slab = GST_SLABS.reduce((best, s) => (Math.abs(s - raw) < Math.abs(best - raw) ? s : best), GST_SLABS[0]);
  return Math.abs(slab - raw) < 0.5 ? slab : round2(raw);
}

/**
 * payment  the payments row (base_amount, tax_amount, amount, plan, billing_cycle, valid_until, paid_at, ...)
 * tenant   the agency's row (firm_name, proprietor, shop_no, mandi_name, gstin, phone)
 * business the 'business' setting (legalName, address, gstin, pan, stateCode, sac)
 * contact  the 'contact' setting (email, phone)
 */
function buildInvoice({ payment, tenant, business, contact, invoiceNo, issuedAt }) {
  const b = business || {};
  const t = tenant || {};
  const base = round2(payment.base_amount);
  const tax = round2(payment.tax_amount);
  const total = round2(payment.amount);

  const sellerState = stateFromGstin(b.gstin) || (GST_STATES[b.stateCode] ? b.stateCode : '');
  const buyerGstin = String(t.gstin || '').trim().toUpperCase();
  const buyerState = stateFromGstin(buyerGstin);
  // An agency without a GSTIN is taken to be in the seller's state (place of supply = the seller's state)
  const placeOfSupply = buyerState || sellerState;
  const interState = Boolean(sellerState && buyerState && sellerState !== buyerState);

  const ratePct = taxRate(base, tax);
  let taxes = [];
  if (tax > 0) {
    if (interState) {
      taxes = [{ label: 'IGST', pct: ratePct, amount: tax }];
    } else {
      const half = round2(tax / 2);
      taxes = [
        { label: 'CGST', pct: round2(ratePct / 2), amount: half },
        { label: 'SGST', pct: round2(ratePct / 2), amount: round2(tax - half) }
      ];
    }
  }

  const cycle = String(payment.billing_cycle || '').toLowerCase() === 'annual' ? 'Yearly' : 'Monthly';
  const buyerAddress = [t.shop_no, t.mandi_name].map((v) => String(v || '').trim()).filter(Boolean).join(', ');

  return {
    invoiceNo: invoiceNo || payment.invoice_no || '',
    type: tax > 0 ? 'tax_invoice' : 'bill_of_supply',
    date: String(issuedAt || payment.paid_at || new Date().toISOString()).slice(0, 10),
    testMode: Boolean(Number(payment.test_mode)),
    seller: {
      name: String(b.legalName || '').trim(),
      address: String(b.address || '').trim(),
      gstin: String(b.gstin || '').trim().toUpperCase(),
      pan: String(b.pan || '').trim().toUpperCase(),
      state: sellerState ? `${GST_STATES[sellerState]} (${sellerState})` : '',
      email: String(contact?.email || '').trim(),
      phone: String(contact?.phone || '').trim()
    },
    buyer: {
      name: String(t.firm_name || '').trim(),
      contactName: String(t.proprietor || '').trim(),
      address: buyerAddress,
      gstin: buyerGstin,
      phone: String(t.phone || '').trim()
    },
    placeOfSupply: placeOfSupply ? `${GST_STATES[placeOfSupply]} (${placeOfSupply})` : '',
    items: [{
      description: `ArhatPro ${payment.plan} plan, ${cycle} subscription (software service)`,
      sac: String(b.sac || '').trim(),
      periodTo: payment.valid_until ? String(payment.valid_until).slice(0, 10) : '',
      amount: base
    }],
    subtotal: base,
    taxes,
    taxTotal: tax,
    total,
    amountInWords: rupeesInWords(total),
    paymentRef: payment.razorpay_payment_id || '',
    paymentId: payment.id
  };
}

module.exports = { GST_STATES, GSTIN_RE, stateFromGstin, financialYear, formatInvoiceNo, rupeesInWords, buildInvoice };
