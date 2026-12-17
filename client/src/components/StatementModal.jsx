import React, { useCallback, useEffect, useState } from 'react';
import { Printer, X, MessageCircle, RefreshCw } from 'lucide-react';
import Modal from './Modal';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useTenant } from '../context/TenantContext';
import { formatRupees, todayIST } from '../utils/format';
import { openWhatsApp } from '../utils/whatsapp';
import { rateBasisKey } from '../utils/bill';

// Party statement (khata) with a running balance, printable and shareable on WhatsApp.
//   kind        'buyer' (Bahi-Khata account) or 'farmer' (Kisan Patti / payments)
//   accountId   buyer account id (kind 'buyer')
//   farmerName  farmer name (kind 'farmer')
//   farmerPartyId  the farmer's party, when known (keeps two farmers with the same name apart)
// For a buyer who owes money the WhatsApp button sends a payment reminder (balance, overdue
// days, interest, the firm's UPI id).
export default function StatementModal({ kind, accountId, farmerName, farmerPartyId, onClose }) {
  const { t } = useLanguage();
  const { currentTenant, activeTenant } = useTenant();
  const tenant = currentTenant || activeTenant;
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { fromDate, toDate };
      const res = kind === 'buyer'
        ? await api.getBuyerStatement(accountId, params)
        : await api.getFarmerStatement(farmerName, { ...params, farmerPartyId });
      setData(res);
    } catch (err) {
      setError(err.message || t('statement.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [kind, accountId, farmerName, farmerPartyId, fromDate, toDate, t]);

  useEffect(() => { load(); }, [load]);

  // Buyer: a positive balance is owed by the buyer (Dr). Farmer: a positive balance is owed to the farmer (Cr).
  const drCr = (amount) => {
    const n = Number(amount) || 0;
    if (Math.abs(n) < 0.005) return formatRupees(0);
    const owedByParty = kind === 'buyer' ? n > 0 : n < 0;
    return `${formatRupees(Math.abs(n), 2)} ${owedByParty ? t('statement.dr') : t('statement.cr')}`;
  };

  const particulars = (r) => {
    switch (r.type) {
      case 'sale': {
        const weight = r.netWeight ? ` · ${t('statement.netWeightKg', { kg: r.netWeight })}` : '';
        return `${t('statement.saleLine', { qty: r.quantity, commodity: r.commodity || '', lot: r.lotId || '' })}${weight} @ ₹${r.rate} ${t(rateBasisKey(r.rateBasis))}`;
      }
      case 'paidAtSale': return t('statement.paidAtSale', { mode: r.mode || '' });
      case 'receipt': return t('statement.receiptLine', { mode: r.mode || '', ref: r.reference ? ` (${r.reference})` : '' });
      case 'journal': return `${t('statement.journalLine')}${r.narration ? ` · ${r.narration}` : ''}`;
      case 'patti': return t('statement.pattiLine', { no: r.ref, commodity: r.commodity || '', qty: r.quantity || 0 });
      case 'payment': return t('statement.paymentLine', { mode: r.mode || '', no: r.settlementNo || '' });
      case 'advance': return t('statement.advanceLine', { mode: r.mode || '' });
      default: return r.type;
    }
  };

  const shareText = () => {
    if (!data) return '';
    const firm = tenant?.firm_name || '';
    const lines = [];
    if (kind === 'buyer') {
      lines.push(t('statement.waBuyerHeader', { firm, name: data.party.name }));
      lines.push(t('statement.waBalanceLine', { amount: drCr(data.closingBalance), date: data.toDate || data.asOn }));
      if (data.overdueDays > (data.creditDays || 0) && data.outstanding > 0) {
        lines.push(t('statement.waOverdueLine', { days: data.overdueDays, interest: formatRupees(data.interest) }));
      }
    } else {
      lines.push(t('statement.waFarmerHeader', { firm, name: data.party.name }));
      lines.push(t('statement.waBalanceLine', { amount: drCr(data.closingBalance), date: data.toDate || data.asOn }));
    }
    const recent = data.rows.slice(-8);
    if (recent.length) {
      lines.push('');
      lines.push(t('statement.waRecentHeader'));
      recent.forEach(r => {
        const amt = r.debit > 0 ? `${formatRupees(r.debit, 2)} ${t('statement.dr')}` : `${formatRupees(r.credit, 2)} ${t('statement.cr')}`;
        lines.push(`${r.date} · ${particulars(r)} · ${amt}`);
      });
    }
    if (kind === 'buyer' && data.closingBalance > 0) {
      lines.push('');
      lines.push(t('statement.waPleasePay'));
      if (tenant?.upi_id) lines.push(t('statement.waUpiLine', { upi: tenant.upi_id }));
    }
    return lines.join('\n');
  };

  const title = kind === 'buyer' ? t('statement.buyerTitle') : t('statement.farmerTitle');

  return (
    <Modal onClose={onClose} printable className="max-w-3xl rounded-2xl" ariaLabel={title}>
      <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 no-print print:hidden">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1 font-bold text-slate-600">
            {t('statement.from')}
            <input type="date" value={fromDate} max={toDate || todayIST()} onChange={(e) => setFromDate(e.target.value)} className="px-2 py-1 border border-slate-300 rounded-lg font-mono" />
          </label>
          <label className="flex items-center gap-1 font-bold text-slate-600">
            {t('statement.to')}
            <input type="date" value={toDate} min={fromDate || undefined} max={todayIST()} onChange={(e) => setToDate(e.target.value)} className="px-2 py-1 border border-slate-300 rounded-lg font-mono" />
          </label>
          {(fromDate || toDate) && (
            <button type="button" onClick={() => { setFromDate(''); setToDate(''); }} className="px-2 py-1 rounded-lg font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">
              {t('common.all_dates')}
            </button>
          )}
          <button type="button" onClick={load} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={t('common.refresh')}>
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={() => openWhatsApp(data?.party?.phone, shareText())}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            <MessageCircle className="w-3.5 h-3.5" /> {kind === 'buyer' && data?.closingBalance > 0 ? t('statement.sendReminder') : t('statement.shareWhatsApp')}
          </button>
          <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white flex items-center gap-1.5">
            <Printer className="w-3.5 h-3.5" /> {t('statement.print')}
          </button>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1" aria-label={t('common.close')}>
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-7 space-y-4 text-slate-800">
        {error && <div className="p-3 rounded-lg text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">{error}</div>}
        {loading && !data ? (
          <div className="text-center py-10 text-slate-400 text-sm">{t('statement.loading')}</div>
        ) : data && (
          <>
            <div className="text-center border-b-2 border-slate-900 pb-3">
              <div className="text-lg font-black uppercase">{tenant?.firm_name}</div>
              <div className="text-xs text-slate-500">{[tenant?.shop_no, tenant?.mandi_name].filter(Boolean).join(' • ')}</div>
              <div className="mt-2 inline-block px-4 py-1 bg-slate-900 text-white rounded text-xs font-black uppercase tracking-widest">{title}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-slate-500">{kind === 'buyer' ? t('statement.buyer') : t('statement.farmer')}:</span>{' '}
                <b className="text-sm">{data.party.name}</b>
                {data.party.phone && <span className="block font-mono text-slate-500">{data.party.phone}</span>}
                {data.party.address && <span className="block text-slate-500">{data.party.address}</span>}
              </div>
              <div className="text-right">
                <span className="text-slate-500">{t('statement.period')}:</span>{' '}
                <b>{data.fromDate || t('statement.beginning')} – {data.toDate || data.asOn}</b>
                {kind === 'buyer' && data.outstanding > 0 && (
                  <span className="block text-rose-700 font-semibold">
                    {t('statement.overdueInfo', { days: data.overdueDays, interest: formatRupees(data.interest) })}
                  </span>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-slate-300">
                <thead className="bg-slate-100 font-bold">
                  <tr>
                    <th className="p-2 text-left">{t('statement.date')}</th>
                    <th className="p-2 text-left">{t('statement.particulars')}</th>
                    <th className="p-2 text-left">{t('statement.ref')}</th>
                    <th className="p-2 text-right">{t('statement.debit')}</th>
                    <th className="p-2 text-right">{t('statement.credit')}</th>
                    <th className="p-2 text-right">{t('statement.balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td className="p-2" colSpan="5">{data.fromDate ? t('statement.openingBalance') : t('statement.earlierBalance')}</td>
                    <td className="p-2 text-right font-mono">{drCr(data.openingBalance)}</td>
                  </tr>
                  {data.rows.length === 0 ? (
                    <tr><td colSpan="6" className="p-4 text-center text-slate-400">{t('statement.noEntries')}</td></tr>
                  ) : data.rows.map((r, i) => (
                    <tr key={`${r.ref}-${r.type}-${i}`} className="border-t border-slate-200">
                      <td className="p-2 font-mono whitespace-nowrap">{r.date}</td>
                      <td className="p-2">{particulars(r)}</td>
                      <td className="p-2 font-mono text-[10px] text-slate-500">{r.ref}</td>
                      <td className="p-2 text-right font-mono">{r.debit > 0 ? formatRupees(r.debit, 2) : ''}</td>
                      <td className="p-2 text-right font-mono">{r.credit > 0 ? formatRupees(r.credit, 2) : ''}</td>
                      <td className="p-2 text-right font-mono font-semibold whitespace-nowrap">{drCr(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-black">
                  <tr className="border-t-2 border-slate-400">
                    <td className="p-2" colSpan="3">{t('statement.closingBalance')}</td>
                    <td className="p-2 text-right font-mono">{formatRupees(data.totalDebit, 2)}</td>
                    <td className="p-2 text-right font-mono">{formatRupees(data.totalCredit, 2)}</td>
                    <td className="p-2 text-right font-mono">{drCr(data.closingBalance)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {kind === 'farmer' && data.unsettledLots > 0 && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                {t('statement.unsettledNote', { lots: data.unsettledLots, amount: formatRupees(data.unsettledSaleValue) })}
              </div>
            )}
            <div className="text-[10px] text-slate-400">
              {kind === 'buyer' ? t('statement.buyerHelp') : t('statement.farmerHelp')}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
