import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import { useProduceName } from '../utils/produce';
import { useSearchPrefill } from '../utils/searchPrefill';
import { formatRupees, todayIST } from '../utils/format';
import { formatPct } from '../utils/rates';
import Modal from '../components/Modal';
import CancelReasonModal from '../components/CancelReasonModal';
import StatementModal from '../components/StatementModal';
import { openWhatsApp } from '../utils/whatsapp';
import { rateBasisKey } from '../utils/bill';
import {
  ClipboardCheck, Wallet, Users, Search, X, Plus, Trash2, Printer, AlertCircle, CheckCircle, RefreshCw, Ban, IndianRupee, MessageCircle, BookOpen
} from 'lucide-react';

// Rate cell of a sale line: "₹2,500 /qtl" plus the net weight for weight sales
function SaleRateCell({ s }) {
  const { t } = useLanguage();
  const weight = s.rateBasis && s.rateBasis !== 'unit';
  return (
    <>
      {formatRupees(s.rate)}{weight ? ` ${t(rateBasisKey(s.rateBasis))}` : ''}
      {weight && s.netWeight ? <span className="block text-[10px] text-slate-500">{t('statement.netWeightKg', { kg: s.netWeight })}</span> : null}
    </>
  );
}

// Payment modes are stored values (matched by the server), shown through the dictionaries
const PAY_MODES = ['Cash', 'Bank', 'UPI', 'Cheque'];
const ADVANCE_ADJUST = 'Advance Adjust';
const MODE_KEYS = { Cash: 'patti.modeCash', Bank: 'patti.modeBank', UPI: 'patti.modeUpi', Cheque: 'patti.modeCheque', [ADVANCE_ADJUST]: 'patti.modeAdvanceAdjust' };
const STATUS_KEYS = { Pending: 'patti.statusPending', Partial: 'patti.statusPartial', Paid: 'patti.statusPaid', Cancelled: 'patti.statusCancelled' };
const STATUS_STYLES = {
  Pending: 'bg-amber-100 text-amber-800',
  Partial: 'bg-blue-100 text-blue-800',
  Paid: 'bg-emerald-100 text-emerald-800',
  Cancelled: 'bg-slate-200 text-slate-600 line-through'
};

const showDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN') : '—');

function StatusBadge({ status }) {
  const { t } = useLanguage();
  return (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_STYLES[status] || 'bg-slate-100 text-slate-700'}`}>
      {STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status}
    </span>
  );
}

function Notice({ message, onClose }) {
  if (!message) return null;
  const ok = message.type === 'success';
  return (
    <div className={`p-3 rounded-xl border flex items-start gap-2 text-sm ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
      {ok ? <CheckCircle className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
      <span className="flex-1">{message.text}</span>
      {onClose && (
        <button type="button" onClick={onClose} className="text-current opacity-60 hover:opacity-100">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

// ─────────────────────────── Make a patti for a lot ───────────────────────────
function MakePattiModal({ lot, onClose, onSaved }) {
  const { t } = useLanguage();
  const produceName = useProduceName();
  const [preview, setPreview] = useState(null);
  const [form, setForm] = useState(null); // editable overrides
  const [date, setDate] = useState(todayIST());
  const [closeLot, setCloseLot] = useState(false);
  const [adjustAdvance, setAdjustAdvance] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const overridesFrom = (f) => (f ? {
    commissionPct: f.commissionPct,
    marketFeePct: f.marketFeePct,
    unloadingRate: f.unloadingRate,
    freight: f.freight,
    otherDeductions: f.otherDeductions.filter(d => d.name.trim() && Number(d.amount) > 0)
  } : {});

  const load = useCallback(async (f) => {
    setLoading(true);
    setError('');
    try {
      const data = await api.getSettlementPreview(lot.lotId, overridesFrom(f));
      setPreview(data);
      if (!f) {
        setForm({
          commissionPct: String(data.commissionPct),
          marketFeePct: String(data.marketFeePct),
          unloadingRate: String(data.unloadingRate),
          freight: String(data.freight),
          otherDeductions: (data.otherDeductions || []).map(d => ({ name: d.name, amount: String(d.amount) }))
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [lot.lotId]);

  useEffect(() => { load(null); }, [load]);

  const setField = (k, v) => setForm(prev => ({ ...prev, [k]: v }));
  const setOther = (i, k, v) => setForm(prev => ({
    ...prev,
    otherDeductions: prev.otherDeductions.map((d, idx) => (idx === i ? { ...d, [k]: v } : d))
  }));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await api.createSettlement({
        lotId: lot.lotId,
        date,
        closeLot,
        adjustAdvance: adjustAdvance && (preview?.unallocatedAdvance || 0) > 0,
        ...overridesFrom(form)
      });
      onSaved(res.settlement);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const unsold = preview?.unsoldQty || 0;
  const inputCls = 'w-full px-2 py-1.5 border border-slate-300 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-500 outline-none';

  return (
    <Modal onClose={onClose} className="max-w-3xl rounded-2xl" ariaLabel={t('patti.makePatti')}>
      <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50 rounded-t-2xl">
        <div>
          <h2 className="text-base font-bold text-emerald-950">{t('patti.makePatti')}</h2>
          <div className="text-xs text-emerald-800">{lot.farmerName} • {produceName(lot.commodity)} • {t('patti.lot')} {lot.lotId}</div>
        </div>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1"><X className="w-5 h-5" /></button>
      </div>

      <div className="p-6 space-y-4">
        <Notice message={error ? { type: 'error', text: error } : null} />

        {!preview || !form ? (
          <div className="text-center py-10 text-slate-400">{t('patti.loading')}</div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="px-2 py-1 rounded-lg bg-slate-100 font-bold text-slate-700">
                {preview.model === 'fixed_rate' ? t('patti.modelFixedRate', { rate: formatRupees(preview.arrivalRate) }) : t('patti.modelCommission')}
              </span>
              <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700">{t('patti.qtySoldOfTotal', { sold: preview.soldQty, total: preview.totalQty })}</span>
            </div>

            {/* Sales on the lot */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold text-[10px]">
                  <tr>
                    <th className="p-2 text-left">{t('patti.date')}</th>
                    <th className="p-2 text-left">{t('patti.buyer')}</th>
                    <th className="p-2 text-right">{t('patti.qty')}</th>
                    <th className="p-2 text-right">{t('patti.rate')}</th>
                    <th className="p-2 text-right">{t('patti.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.sales.map(s => (
                    <tr key={s.id}>
                      <td className="p-2">{showDate(s.date)}</td>
                      <td className="p-2 font-bold">{s.buyerName}</td>
                      <td className="p-2 text-right font-mono">{s.quantity}</td>
                      <td className="p-2 text-right font-mono"><SaleRateCell s={s} /></td>
                      <td className="p-2 text-right font-mono">{formatRupees(s.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Editable deductions */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-600">{t('patti.commissionPct')}</span>
                <input type="number" min="0" max="100" step="0.01" value={form.commissionPct} onChange={e => setField('commissionPct', e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">{t('patti.marketFeePct')}</span>
                <input type="number" min="0" max="100" step="0.01" value={form.marketFeePct} onChange={e => setField('marketFeePct', e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">{t('patti.unloadingRate')}</span>
                <input type="number" min="0" step="0.01" value={form.unloadingRate} onChange={e => setField('unloadingRate', e.target.value)} className={inputCls} />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600">{t('patti.truckFreight')}</span>
                <input type="number" min="0" step="1" value={form.freight} onChange={e => setField('freight', e.target.value)} className={inputCls} />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">{t('patti.otherDeductions')}</span>
                <button
                  type="button"
                  onClick={() => setForm(prev => ({ ...prev, otherDeductions: [...prev.otherDeductions, { name: '', amount: '' }] }))}
                  className="text-xs font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('patti.addDeduction')}
                </button>
              </div>
              {form.otherDeductions.map((d, i) => (
                <div key={i} className="flex gap-2">
                  <input type="text" value={d.name} onChange={e => setOther(i, 'name', e.target.value)} placeholder={t('patti.deductionName')} className={`${inputCls} font-sans`} />
                  <input type="number" min="0" value={d.amount} onChange={e => setOther(i, 'amount', e.target.value)} placeholder={t('patti.amount')} className={`${inputCls} w-32`} />
                  <button
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, otherDeductions: prev.otherDeductions.filter((_, idx) => idx !== i) }))}
                    className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                    aria-label={t('patti.removeDeduction')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => load(form)}
                disabled={loading}
                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {t('patti.recalculate')}
              </button>
            </div>

            {/* Totals */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm space-y-1">
              <div className="flex justify-between"><span>{t('patti.grossToFarmer')}</span><span className="font-mono font-bold">{formatRupees(preview.gross)}</span></div>
              <div className="flex justify-between text-slate-600"><span>{t('patti.commissionAt', { pct: formatPct(preview.commissionPct) })}</span><span className="font-mono">− {formatRupees(preview.commission)}</span></div>
              <div className="flex justify-between text-slate-600"><span>{t('patti.marketFeeAt', { pct: formatPct(preview.marketFeePct) })}</span><span className="font-mono">− {formatRupees(preview.marketFee)}</span></div>
              <div className="flex justify-between text-slate-600"><span>{t('patti.unloadingFor', { qty: preview.totalQty, rate: formatRupees(preview.unloadingRate) })}</span><span className="font-mono">− {formatRupees(preview.unloading)}</span></div>
              <div className="flex justify-between text-slate-600"><span>{t('patti.truckFreight')}</span><span className="font-mono">− {formatRupees(preview.freight)}</span></div>
              {preview.otherDeductions.map((d, i) => (
                <div key={i} className="flex justify-between text-slate-600"><span>{d.name}</span><span className="font-mono">− {formatRupees(d.amount)}</span></div>
              ))}
              <div className="flex justify-between border-t border-slate-300 pt-2 mt-2 text-base font-bold text-emerald-800">
                <span>{t('patti.netPayable')}</span><span className="font-mono">{formatRupees(preview.netPayable)}</span>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-600">{t('patti.pattiDate')}</span>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${inputCls} font-sans`} />
              </label>
              <div className="space-y-2 pt-1">
                {unsold > 0 && (
                  <label className="flex items-start gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                    <input type="checkbox" checked={closeLot} onChange={e => setCloseLot(e.target.checked)} className="mt-0.5" />
                    <span>{t('patti.closeLotUnsold', { qty: unsold })}</span>
                  </label>
                )}
                {(preview.unallocatedAdvance || 0) > 0 && (
                  <label className="flex items-start gap-2 p-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-900">
                    <input type="checkbox" checked={adjustAdvance} onChange={e => setAdjustAdvance(e.target.checked)} className="mt-0.5" />
                    <span>{t('patti.adjustAdvance', { amount: formatRupees(preview.unallocatedAdvance) })}</span>
                  </label>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">{t('patti.cancel')}</button>
        <button
          type="button"
          onClick={save}
          disabled={saving || loading || !preview || (unsold > 0 && !closeLot)}
          className="px-4 py-2 rounded-xl text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
        >
          {saving ? t('patti.saving') : t('patti.savePatti')}
        </button>
      </div>
    </Modal>
  );
}

// ─────────────────────────── Pay a farmer ───────────────────────────
// farmerPartyId: the farmer picked from the list (two farmers can share a name); empty when typed
function PayFarmerModal({ farmerName: initialFarmer, farmerPartyId, settlement, onClose, onPaid }) {
  const { t } = useLanguage();
  const [farmerName, setFarmerName] = useState(initialFarmer || settlement?.farmer_name || '');
  const [openPattis, setOpenPattis] = useState([]);
  const [settlementId, setSettlementId] = useState(settlement?.id || '');
  const [asAdvance, setAsAdvance] = useState(false);
  const [amount, setAmount] = useState(settlement ? String(settlement.balance_due || '') : '');
  const [mode, setMode] = useState('Cash');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(todayIST());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!farmerName.trim()) { setOpenPattis([]); return; }
    let cancelled = false;
    api.getSettlements({ farmer: farmerName.trim(), farmerPartyId: farmerPartyId || undefined, status: 'open' })
      .then(list => { if (!cancelled) setOpenPattis(Array.isArray(list) ? list : []); })
      .catch(() => { if (!cancelled) setOpenPattis([]); });
    return () => { cancelled = true; };
  }, [farmerName, farmerPartyId]);

  const selected = openPattis.find(p => p.id === settlementId);
  const totalDue = openPattis.reduce((s, p) => s + (Number(p.balance_due) || 0), 0);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.payFarmer({
        farmerName: farmerName.trim(),
        farmerPartyId: farmerPartyId || undefined,
        settlementId: settlementId || undefined,
        asAdvance: !settlementId && asAdvance,
        amount: Number(amount),
        mode,
        reference,
        date
      });
      onPaid(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none';

  return (
    <Modal onClose={onClose} className="max-w-lg rounded-2xl" ariaLabel={t('patti.payFarmer')}>
      <form onSubmit={submit}>
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50 rounded-t-2xl">
          <h2 className="text-base font-bold text-emerald-950">{t('patti.payFarmer')}</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-3 text-sm">
          <Notice message={error ? { type: 'error', text: error } : null} />
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-600">{t('patti.farmer')}</span>
            <input
              type="text"
              required
              value={farmerName}
              readOnly={Boolean(initialFarmer || settlement)}
              onChange={e => { setFarmerName(e.target.value); setSettlementId(''); }}
              className={`${inputCls} ${initialFarmer || settlement ? 'bg-slate-50' : ''}`}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-600">{t('patti.payAgainst')}</span>
            <select value={settlementId} onChange={e => { setSettlementId(e.target.value); if (!e.target.value && mode === ADVANCE_ADJUST) setMode('Cash'); }} className={inputCls}>
              <option value="">{t('patti.oldestFirst', { amount: formatRupees(totalDue) })}</option>
              {openPattis.map(p => (
                <option key={p.id} value={p.id}>
                  {t('patti.pattiOption', { no: p.settlement_no, date: showDate(p.date), due: formatRupees(p.balance_due) })}
                </option>
              ))}
            </select>
          </label>
          {!settlementId && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={asAdvance} onChange={e => setAsAdvance(e.target.checked)} />
              {t('patti.payAsAdvance')}
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600">{t('patti.amount')}</span>
              <input type="number" min="1" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} font-mono`} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600">{t('patti.mode')}</span>
              <select value={mode} onChange={e => setMode(e.target.value)} className={inputCls}>
                {PAY_MODES.map(m => <option key={m} value={m}>{t(MODE_KEYS[m])}</option>)}
                {settlementId && <option value={ADVANCE_ADJUST}>{t(MODE_KEYS[ADVANCE_ADJUST])}</option>}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600">{t('patti.reference')}</span>
              <input type="text" value={reference} onChange={e => setReference(e.target.value)} className={inputCls} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600">{t('patti.date')}</span>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
            </label>
          </div>
          {selected && (
            <div className="text-xs text-slate-500">{t('patti.dueOnPatti', { amount: formatRupees(selected.balance_due) })}</div>
          )}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">{t('patti.cancel')}</button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50">
            {saving ? t('patti.saving') : t('patti.recordPayment')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─────────────────────────── View / print a patti ───────────────────────────
function ViewPattiModal({ id, tenant, onClose, isAdmin, onChanged }) {
  const { t } = useLanguage();
  const produceName = useProduceName();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [cancelPay, setCancelPay] = useState(null);

  const reload = useCallback(() => {
    api.getSettlement(id).then(setP).catch(err => setError(err.message));
  }, [id]);
  useEffect(() => { reload(); }, [reload]);

  // A payment can be cancelled when it is real money (not an advance adjustment) and not yet reversed
  const canCancelPayment = (pay) => isAdmin && pay.payment_no && !pay.reversal_of && !Number(pay.reversed)
    && pay.mode !== ADVANCE_ADJUST && Number(pay.amount) > 0;

  // Patti summary for WhatsApp
  const pattiText = (x) => [
    t('patti.waHeader', { firm: tenant?.firm_name || '', name: x.farmer_name }),
    t('patti.waLine1', { no: x.settlement_no, date: showDate(x.date), commodity: produceName(x.commodity), qty: x.sold_qty }),
    t('patti.waGross', { amount: formatRupees(x.gross) }),
    t('patti.waDeductions', { amount: formatRupees(x.total_deductions) }),
    t('patti.waNet', { amount: formatRupees(x.net_payable) }),
    x.status !== 'Cancelled' ? t('patti.waBalance', { paid: formatRupees(x.amount_paid), due: formatRupees(x.balance_due) }) : ''
  ].filter(Boolean).join('\n');

  const row = (label, value, strong = false) => (
    <div className={`flex justify-between ${strong ? 'font-bold text-base border-t border-slate-400 pt-2 mt-1' : ''}`}>
      <span>{label}</span><span className="font-mono">{value}</span>
    </div>
  );

  return (
    <Modal onClose={onClose} printable className="max-w-2xl rounded-2xl" ariaLabel={t('patti.kisanPatti')}>
      <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-end gap-2 no-print">
        {p && (
          <button type="button" onClick={() => openWhatsApp(p.farmer_phone, pattiText(p))} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5">
            <MessageCircle className="w-3.5 h-3.5" /> {t('statement.shareWhatsApp')}
          </button>
        )}
        <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white flex items-center gap-1.5">
          <Printer className="w-3.5 h-3.5" /> {t('patti.print')}
        </button>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1"><X className="w-5 h-5" /></button>
      </div>
      <div className="p-6 sm:p-8 space-y-4 text-slate-800">
        <Notice message={error ? { type: 'error', text: error } : null} />
        {!p ? (!error && <div className="text-center py-10 text-slate-400">{t('patti.loading')}</div>) : (
          <>
            <div className="text-center border-b-2 border-slate-900 pb-3">
              <div className="text-xl font-bold">{tenant?.firm_name}</div>
              <div className="text-xs text-slate-500">{tenant?.shop_no} • {tenant?.mandi_name}</div>
              <div className="mt-2 inline-block px-4 py-1 bg-slate-900 text-white rounded text-xs font-bold">{t('patti.kisanPatti')}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-slate-500">{t('patti.farmer')}:</span> <b className="text-sm">{p.farmer_name}</b></div>
              <div className="text-right"><span className="text-slate-500">{t('patti.pattiNo')}:</span> <b className="font-mono">{p.settlement_no}</b></div>
              <div><span className="text-slate-500">{t('patti.commodity')}:</span> {produceName(p.commodity)} {p.variety ? `(${p.variety})` : ''}</div>
              <div className="text-right"><span className="text-slate-500">{t('patti.date')}:</span> {showDate(p.date)}</div>
              <div><span className="text-slate-500">{t('patti.truck')}:</span> <span className="font-mono">{p.truck_no}</span></div>
              <div className="text-right"><span className="text-slate-500">{t('patti.lot')}:</span> <span className="font-mono">{p.lot_id}</span></div>
              {p.agent_name && (
                <div className="col-span-2" data-agent><span className="text-slate-500">{t('patti.agent')}:</span> {p.agent_name}</div>
              )}
            </div>

            {p.model === 'fixed_rate' ? (
              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-2">
                {t('patti.fixedRateLine', { qty: p.sold_qty, rate: formatRupees(p.arrival_rate) })}
              </div>
            ) : (
              <table className="w-full text-xs border border-slate-300">
                <thead className="bg-slate-100 font-bold">
                  <tr>
                    <th className="p-2 text-left">{t('patti.buyer')}</th>
                    <th className="p-2 text-right">{t('patti.qty')}</th>
                    <th className="p-2 text-right">{t('patti.rate')}</th>
                    <th className="p-2 text-right">{t('patti.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.sales.map(s => (
                    <tr key={s.id} className="border-t border-slate-200">
                      <td className="p-2">{s.buyerName}</td>
                      <td className="p-2 text-right font-mono">{s.quantity}</td>
                      <td className="p-2 text-right font-mono"><SaleRateCell s={s} /></td>
                      <td className="p-2 text-right font-mono">{formatRupees(s.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="text-sm space-y-1">
              {row(t('patti.grossToFarmer'), formatRupees(p.gross))}
              {row(t('patti.commissionAt', { pct: formatPct(p.commission_pct) }), `− ${formatRupees(p.commission)}`)}
              {row(t('patti.marketFeeAt', { pct: formatPct(p.market_fee_pct) }), `− ${formatRupees(p.market_fee)}`)}
              {row(t('patti.unloadingFor', { qty: p.total_qty, rate: formatRupees(p.unloading_rate) }), `− ${formatRupees(p.unloading)}`)}
              {row(t('patti.truckFreight'), `− ${formatRupees(p.freight)}`)}
              {p.other_deductions.map((d, i) => <React.Fragment key={i}>{row(d.name, `− ${formatRupees(d.amount)}`)}</React.Fragment>)}
              {row(t('patti.netPayable'), formatRupees(p.net_payable), true)}
            </div>

            {p.unsold_qty > 0 && <div className="text-xs text-amber-700">{t('patti.unsoldWrittenOff', { qty: p.unsold_qty })}</div>}
            {Number(p.wastage_qty) > 0 && <div className="text-xs text-rose-700">{t('patti.wastageBefore', { qty: p.wastage_qty })}</div>}

            {p.payments.length > 0 && (
              <div className="text-xs space-y-1">
                <div className="font-bold text-slate-600">{t('patti.payments')}</div>
                {p.payments.map(pay => (
                  <div key={pay.id} className={`flex justify-between items-center gap-2 ${Number(pay.reversed) ? 'line-through text-slate-400' : ''}`}>
                    <span>
                      {showDate(pay.date)} • {t(MODE_KEYS[pay.mode] || 'patti.modeCash')}{pay.reference ? ` • ${pay.reference}` : ''}
                      {pay.reversal_of && <span className="ml-1 px-1 rounded bg-amber-100 text-amber-800 text-[10px] font-bold no-underline">{t('patti.paymentReversal')}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="font-mono">{formatRupees(pay.amount)}</span>
                      {canCancelPayment(pay) && (
                        <button
                          type="button"
                          onClick={() => setCancelPay(pay)}
                          className="no-print px-1.5 py-0.5 rounded text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200"
                        >
                          {t('patti.cancelPayment')}
                        </button>
                      )}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between font-bold border-t border-slate-200 pt-1">
                  <span>{t('patti.balanceDue')}</span><span className="font-mono">{formatRupees(p.balance_due)}</span>
                </div>
              </div>
            )}

            {p.status === 'Cancelled' && (
              <div className="text-xs text-rose-700 font-bold">{t('patti.cancelledBecause', { reason: p.cancel_reason || '—' })}</div>
            )}

            <div className="pt-8 grid grid-cols-2 text-xs font-bold text-slate-600">
              <div>{t('patti.farmerSignature')}</div>
              <div className="text-right">{t('patti.forFirm', { firm: tenant?.firm_name || '' })}</div>
            </div>
          </>
        )}
      </div>
      {cancelPay && (
        <CancelReasonModal
          title={t('cancelEntry.cancelFarmerPaymentTitle')}
          details={`${cancelPay.payment_no} · ${showDate(cancelPay.date)} · ${formatRupees(cancelPay.amount)}`}
          onConfirm={async (reason) => {
            await api.cancelFarmerPayment(cancelPay.payment_no, reason);
            setCancelPay(null);
            reload();
            if (onChanged) onChanged();
          }}
          onClose={() => setCancelPay(null)}
        />
      )}
    </Modal>
  );
}

// ─────────────────────────── Cancel a patti ───────────────────────────
function CancelPattiModal({ settlement, onClose, onCancelled }) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.cancelSettlement(settlement.id, reason);
      onCancelled();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} className="max-w-md rounded-2xl p-6" ariaLabel={t('patti.cancelPatti')}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-base font-bold text-rose-800">{t('patti.cancelPattiNo', { no: settlement.settlement_no })}</h2>
        <p className="text-xs text-slate-600">{t('patti.cancelHelp')}</p>
        <Notice message={error ? { type: 'error', text: error } : null} />
        <textarea
          required
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder={t('patti.cancelReason')}
          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm h-20"
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">{t('patti.back')}</button>
          <button type="submit" disabled={saving || !reason.trim()} className="px-4 py-2 rounded-xl text-sm font-bold bg-rose-700 hover:bg-rose-800 text-white disabled:opacity-50">
            {saving ? t('patti.saving') : t('patti.confirmCancel')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─────────────────────────── Page ───────────────────────────
export default function KisanPatti() {
  const { t } = useLanguage();
  const produceName = useProduceName();
  const { user, isImpersonating } = useAuth();
  const { currentTenant, activeTenant } = useTenant();
  const tenant = currentTenant || activeTenant;

  const role = user?.role;
  const canWrite = !isImpersonating;
  const canPay = canWrite && ['shop_admin', 'accountant', 'super_admin'].includes(role);
  const isAdmin = canWrite && ['shop_admin', 'super_admin'].includes(role);

  const [tab, setTab] = useState('PENDING'); // PENDING | PATTIS | FARMERS
  const [lots, setLots] = useState([]);
  const [pattis, setPattis] = useState([]);
  const [farmers, setFarmers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState(null);

  const [makeFor, setMakeFor] = useState(null);
  const [viewId, setViewId] = useState(null);
  const [payFor, setPayFor] = useState(null); // { farmerName?, settlement? } or {} for a new farmer
  const [cancelFor, setCancelFor] = useState(null);
  const [statementFarmer, setStatementFarmer] = useState(null);

  // Quick search (Ctrl+K) picked a farmer: show their account row
  useSearchPrefill('kisan-patti', ({ q }) => {
    setTab('FARMERS');
    setSearch(q || '');
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [l, p, f] = await Promise.all([api.getSettlementLots('pending'), api.getSettlements(), api.getFarmerBalances()]);
      setLots(Array.isArray(l) ? l : []);
      setPattis(Array.isArray(p) ? p : []);
      setFarmers(Array.isArray(f) ? f : []);
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll, tenant?.id]);

  const q = search.trim().toLowerCase();
  const match = (...vals) => !q || vals.some(v => String(v || '').toLowerCase().includes(q));
  const shownLots = lots.filter(l => match(l.farmerName, l.lotId, l.commodity, l.truckNo, l.agentName));
  const shownPattis = pattis.filter(p => match(p.farmer_name, p.settlement_no, p.lot_id, p.commodity));
  const shownFarmers = farmers.filter(f => match(f.farmerName, f.phone, f.place));

  const totalDue = farmers.reduce((s, f) => s + (f.balanceDue || 0), 0);
  const totalAdvance = farmers.reduce((s, f) => s + (f.unallocatedAdvance || 0), 0);
  const unsettledValue = lots.reduce((s, l) => s + (l.netPayable || 0), 0);

  const tabs = [
    { id: 'PENDING', label: t('patti.tabToSettle', { count: lots.length }), icon: ClipboardCheck },
    { id: 'PATTIS', label: t('patti.tabPattis', { count: pattis.length }), icon: Wallet },
    { id: 'FARMERS', label: t('patti.tabFarmers', { count: farmers.length }), icon: Users }
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{t('patti.pageSubtitle')}</p>
        {canPay && (
          <button
            type="button"
            onClick={() => setPayFor({})}
            className="px-4 py-2 rounded-xl text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white flex items-center gap-2 self-start"
          >
            <IndianRupee className="w-4 h-4" /> {t('patti.payOrAdvance')}
          </button>
        )}
      </div>

      <Notice message={message} onClose={() => setMessage(null)} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">{t('patti.owedOnPattis')}</span>
          <div className="mt-2 text-2xl font-bold text-rose-700 font-mono">{formatRupees(totalDue)}</div>
        </div>
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">{t('patti.lotsAwaitingPatti')}</span>
          <div className="mt-2 text-2xl font-bold text-amber-600 font-mono">{formatRupees(unsettledValue)}</div>
          <span className="text-xs text-slate-500">{t('patti.lotsCount', { count: lots.length })}</span>
        </div>
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-semibold text-slate-500">{t('patti.advancesOutstanding')}</span>
          <div className="mt-2 text-2xl font-bold text-blue-700 font-mono">{formatRupees(totalAdvance)}</div>
        </div>
      </div>

      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="flex flex-wrap gap-2">
          {tabs.map(tb => {
            const Icon = tb.icon;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => setTab(tb.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${tab === tb.id ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                <Icon className="w-3.5 h-3.5" /> {tb.label}
              </button>
            );
          })}
        </div>
        <div className="relative md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('patti.search')}
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 outline-none"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        {loading ? (
          <div className="text-center py-12 text-slate-400">{t('patti.loading')}</div>
        ) : tab === 'PENDING' ? (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 font-bold text-[10px]">
              <tr>
                <th className="p-3 text-left">{t('patti.date')}</th>
                <th className="p-3 text-left">{t('patti.farmer')}</th>
                <th className="p-3 text-left">{t('patti.lot')}</th>
                <th className="p-3 text-right">{t('patti.soldTotal')}</th>
                <th className="p-3 text-right">{t('patti.gross')}</th>
                <th className="p-3 text-right">{t('patti.estimatedNet')}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownLots.length === 0 ? (
                <tr><td colSpan="7" className="text-center py-10 text-slate-400">{t('patti.noLotsToSettle')}</td></tr>
              ) : shownLots.map(l => (
                <tr key={l.lotId} className="hover:bg-slate-50">
                  <td className="p-3 whitespace-nowrap">{showDate(l.date)}</td>
                  <td className="p-3 font-bold">{l.farmerName}<span className="block text-[11px] font-normal text-slate-500">{produceName(l.commodity)}{l.truckNo ? ` • ${l.truckNo}` : ''}</span>{l.agentName && <span className="block text-[11px] font-normal text-slate-500" data-agent>{t('patti.agentLine', { name: l.agentName })}</span>}</td>
                  <td className="p-3 font-mono text-xs">{l.lotId}</td>
                  <td className="p-3 text-right font-mono">
                    {l.soldQty} / {l.totalQty}
                    {l.remainingQty > 0 && <span className="block text-[10px] text-amber-700">{t('patti.unsoldCount', { qty: l.remainingQty })}</span>}
                  </td>
                  <td className="p-3 text-right font-mono">{formatRupees(l.gross)}</td>
                  <td className="p-3 text-right font-mono font-bold text-emerald-700">{formatRupees(l.netPayable)}</td>
                  <td className="p-3 text-right">
                    {canWrite && (
                      <button type="button" onClick={() => setMakeFor(l)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap">
                        {t('patti.makePatti')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === 'PATTIS' ? (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 font-bold text-[10px]">
              <tr>
                <th className="p-3 text-left">{t('patti.pattiNo')}</th>
                <th className="p-3 text-left">{t('patti.date')}</th>
                <th className="p-3 text-left">{t('patti.farmer')}</th>
                <th className="p-3 text-right">{t('patti.netPayable')}</th>
                <th className="p-3 text-right">{t('patti.paid')}</th>
                <th className="p-3 text-right">{t('patti.balanceDue')}</th>
                <th className="p-3 text-center">{t('patti.status')}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownPattis.length === 0 ? (
                <tr><td colSpan="8" className="text-center py-10 text-slate-400">{t('patti.noPattis')}</td></tr>
              ) : shownPattis.map(p => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="p-3 font-mono font-bold">{p.settlement_no}</td>
                  <td className="p-3 whitespace-nowrap">{showDate(p.date)}</td>
                  <td className="p-3 font-bold">{p.farmer_name}<span className="block text-[11px] font-normal text-slate-500">{produceName(p.commodity)} • {p.lot_id}</span></td>
                  <td className="p-3 text-right font-mono">{formatRupees(p.net_payable)}</td>
                  <td className="p-3 text-right font-mono">{formatRupees(p.amount_paid)}</td>
                  <td className="p-3 text-right font-mono font-bold text-rose-700">{formatRupees(p.balance_due)}</td>
                  <td className="p-3 text-center"><StatusBadge status={p.status} /></td>
                  <td className="p-3 text-right whitespace-nowrap space-x-1">
                    <button type="button" onClick={() => setViewId(p.id)} className="px-2 py-1 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">{t('patti.view')}</button>
                    {canPay && p.balance_due > 0 && (
                      <button type="button" onClick={() => setPayFor({ settlement: p })} className="px-2 py-1 rounded-lg text-xs font-bold bg-emerald-100 hover:bg-emerald-200 text-emerald-800">{t('patti.pay')}</button>
                    )}
                    {isAdmin && p.status !== 'Cancelled' && (
                      <button type="button" onClick={() => setCancelFor(p)} className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 align-middle" title={t('patti.cancelPatti')}>
                        <Ban className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 font-bold text-[10px]">
              <tr>
                <th className="p-3 text-left">{t('patti.farmer')}</th>
                <th className="p-3 text-right">{t('patti.netPayable')}</th>
                <th className="p-3 text-right">{t('patti.paid')}</th>
                <th className="p-3 text-right">{t('patti.balanceDue')}</th>
                <th className="p-3 text-right">{t('patti.advanceLeft')}</th>
                <th className="p-3 text-right">{t('patti.lotsWithoutPatti')}</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownFarmers.length === 0 ? (
                <tr><td colSpan="7" className="text-center py-10 text-slate-400">{t('patti.noFarmers')}</td></tr>
              ) : shownFarmers.map(f => (
                <tr key={f.key || f.farmerName} data-farmer-row={f.farmerPartyId || f.farmerName} className="hover:bg-slate-50">
                  <td className="p-3 font-bold">
                    {f.farmerName}
                    {/* Two farmers with the same name: their village tells them apart */}
                    {f.sameName && f.place && <span className="ml-1 text-[11px] font-semibold text-amber-700">({f.place})</span>}
                    {f.phone && <span className="block text-[11px] font-mono font-normal text-slate-500">{f.phone}</span>}
                  </td>
                  <td className="p-3 text-right font-mono">{formatRupees(f.netPayable)}</td>
                  <td className="p-3 text-right font-mono">{formatRupees(f.paidOnPattis)}</td>
                  <td className="p-3 text-right font-mono font-bold text-rose-700">{formatRupees(f.balanceDue)}</td>
                  <td className="p-3 text-right font-mono text-blue-700">{formatRupees(f.unallocatedAdvance)}</td>
                  <td className="p-3 text-right font-mono">
                    {f.unsettledLots}
                    {f.unsettledSaleValue > 0 && <span className="block text-[10px] text-slate-500">{formatRupees(f.unsettledSaleValue)}</span>}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap space-x-1">
                    <button type="button" onClick={() => setStatementFarmer({ name: f.farmerName, partyId: f.farmerPartyId || null })} className="px-2 py-1 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1" title={t('statement.farmerHelp')}>
                      <BookOpen className="w-3.5 h-3.5" /> {t('patti.statement')}
                    </button>
                    {canPay && (
                      <button type="button" onClick={() => setPayFor({ farmerName: f.farmerName, farmerPartyId: f.farmerPartyId || null })} className="px-2 py-1 rounded-lg text-xs font-bold bg-emerald-100 hover:bg-emerald-200 text-emerald-800">{t('patti.pay')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {makeFor && (
        <MakePattiModal
          lot={makeFor}
          onClose={() => setMakeFor(null)}
          onSaved={(s) => {
            setMakeFor(null);
            setMessage({ type: 'success', text: t('patti.savedMessage', { no: s.settlement_no, amount: formatRupees(s.net_payable) }) });
            loadAll();
            setViewId(s.id);
          }}
        />
      )}
      {payFor && (
        <PayFarmerModal
          farmerName={payFor.farmerName}
          farmerPartyId={payFor.farmerPartyId}
          settlement={payFor.settlement}
          onClose={() => setPayFor(null)}
          onPaid={(res) => {
            setPayFor(null);
            setMessage({
              type: 'success',
              text: res.advanceAmount > 0
                ? t('patti.paidWithAdvance', { farmer: res.farmerName, advance: formatRupees(res.advanceAmount) })
                : t('patti.paidMessage', { farmer: res.farmerName })
            });
            loadAll();
          }}
        />
      )}
      {statementFarmer && <StatementModal kind="farmer" farmerName={statementFarmer.name} farmerPartyId={statementFarmer.partyId} onClose={() => setStatementFarmer(null)} />}
      {viewId && <ViewPattiModal id={viewId} tenant={tenant} isAdmin={isAdmin} onChanged={loadAll} onClose={() => setViewId(null)} />}
      {cancelFor && (
        <CancelPattiModal
          settlement={cancelFor}
          onClose={() => setCancelFor(null)}
          onCancelled={() => {
            setCancelFor(null);
            setMessage({ type: 'success', text: t('patti.cancelledMessage', { no: cancelFor.settlement_no }) });
            loadAll();
          }}
        />
      )}
    </div>
  );
}
