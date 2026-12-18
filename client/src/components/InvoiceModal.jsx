import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import Modal from './Modal';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { formatRupees } from '../utils/format';

const money = (n) => formatRupees(n, 2);
const formatDate = (s) => String(s || '').slice(0, 10).split('-').reverse().join('-');

// The invoice of a paid plan payment, ready to print or save as PDF.
//   admin: the super admin's view of any agency's invoice
export default function InvoiceModal({ paymentId, admin = false, onClose }) {
  const { t } = useLanguage();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (admin ? api.getAdminInvoice(paymentId) : api.getPaymentInvoice(paymentId))
      .then((d) => { if (alive) setInv(d); })
      .catch((err) => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [paymentId, admin]);

  const title = inv?.type === 'tax_invoice' ? t('invoice.taxInvoice') : t('invoice.billOfSupply');
  const missing = (v) => v || <span className="text-slate-400">—</span>;

  return (
    <Modal onClose={onClose} printable className="max-w-3xl rounded-2xl" ariaLabel={t('invoice.title')}>
      <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2 no-print print:hidden">
        <div className="text-sm font-bold text-slate-800">{t('invoice.title')}</div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={!inv} onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white flex items-center gap-1.5 disabled:opacity-50">
            <Printer className="w-3.5 h-3.5" /> {t('invoice.print')}
          </button>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1" aria-label={t('common.close')}>
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-8 text-slate-800 text-xs space-y-5">
        {error && <div className="p-3 rounded-lg font-semibold bg-rose-50 text-rose-800 border border-rose-200">{error}</div>}
        {!inv && !error && <div className="text-center py-10 text-slate-400 text-sm">{t('invoice.loading')}</div>}
        {inv && (
          <>
            {inv.testMode && (
              <div className="p-2 rounded border border-amber-300 bg-amber-50 text-amber-900 font-bold text-center">{t('invoice.testPayment')}</div>
            )}
            <div className="flex flex-col sm:flex-row justify-between gap-4 border-b-2 border-slate-900 pb-4">
              <div className="space-y-0.5">
                <div className="text-base font-bold">{missing(inv.seller.name)}</div>
                {inv.seller.address && <div className="whitespace-pre-line text-slate-600">{inv.seller.address}</div>}
                {inv.seller.gstin && <div>{t('invoice.gstin')}: <b className="font-mono">{inv.seller.gstin}</b></div>}
                {inv.seller.pan && <div>{t('invoice.pan')}: <span className="font-mono">{inv.seller.pan}</span></div>}
                {inv.seller.state && <div>{t('invoice.state')}: {inv.seller.state}</div>}
                {(inv.seller.email || inv.seller.phone) && <div className="text-slate-600">{[inv.seller.email, inv.seller.phone].filter(Boolean).join(' • ')}</div>}
              </div>
              <div className="sm:text-right space-y-0.5">
                <div className="inline-block px-3 py-1 bg-slate-900 text-white rounded font-bold">{title}</div>
                <div>{t('invoice.number')}: <b className="font-mono">{inv.invoiceNo}</b></div>
                <div>{t('invoice.date')}: <b>{formatDate(inv.date)}</b></div>
                {inv.placeOfSupply && <div>{t('invoice.placeOfSupply')}: {inv.placeOfSupply}</div>}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{t('invoice.billedTo')}</div>
              <div className="text-sm font-bold">{inv.buyer.name}</div>
              {inv.buyer.contactName && <div>{inv.buyer.contactName}</div>}
              {inv.buyer.address && <div className="text-slate-600">{inv.buyer.address}</div>}
              {inv.buyer.gstin && <div>{t('invoice.gstin')}: <span className="font-mono">{inv.buyer.gstin}</span></div>}
              {inv.buyer.phone && <div className="font-mono text-slate-600">{inv.buyer.phone}</div>}
            </div>

            <table className="w-full border border-slate-300">
              <thead className="bg-slate-100 text-[10px] uppercase">
                <tr>
                  <th className="text-left p-2 border-b border-slate-300">{t('invoice.description')}</th>
                  <th className="text-left p-2 border-b border-slate-300">{t('invoice.sac')}</th>
                  <th className="text-right p-2 border-b border-slate-300">{t('invoice.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((item, i) => (
                  <tr key={i}>
                    <td className="p-2 border-b border-slate-200">
                      {item.description}
                      {item.periodTo && <div className="text-slate-500">{t('invoice.validTill', { date: formatDate(item.periodTo) })}</div>}
                    </td>
                    <td className="p-2 border-b border-slate-200 font-mono">{missing(item.sac)}</td>
                    <td className="p-2 border-b border-slate-200 text-right font-mono">{money(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="p-2 text-right">{t('invoice.subtotal')}</td>
                  <td className="p-2 text-right font-mono">{money(inv.subtotal)}</td>
                </tr>
                {inv.taxes.map((tax) => (
                  <tr key={tax.label}>
                    <td colSpan={2} className="p-2 text-right">{tax.label} @ {tax.pct}%</td>
                    <td className="p-2 text-right font-mono">{money(tax.amount)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold text-sm">
                  <td colSpan={2} className="p-2 text-right">{t('invoice.total')}</td>
                  <td className="p-2 text-right font-mono">{money(inv.total)}</td>
                </tr>
              </tfoot>
            </table>

            <div className="space-y-1">
              <div><span className="text-slate-500">{t('invoice.inWords')}:</span> <b>{inv.amountInWords}</b></div>
              {inv.paymentRef && <div><span className="text-slate-500">{t('invoice.paymentRef')}:</span> <span className="font-mono">{inv.paymentRef}</span></div>}
              {inv.type === 'bill_of_supply' && <div className="text-slate-500">{t('invoice.noGstNote')}</div>}
              <div className="text-slate-500">{t('invoice.computerMade')}</div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
