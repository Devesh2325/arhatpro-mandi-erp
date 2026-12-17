import React, { useMemo, useState } from 'react';
import { MessageCircle, Check, X, BookOpen, PhoneOff } from 'lucide-react';
import Modal from './Modal';
import { useLanguage } from '../context/LanguageContext';
import { useTenant } from '../context/TenantContext';
import { formatRupees, todayIST } from '../utils/format';
import { openWhatsApp, waPhone } from '../utils/whatsapp';

// Udhaar reminders one buyer after another: each WhatsApp button opens WhatsApp with the
// reminder typed in (the user presses send) and ticks the buyer off. Ticks are kept for the
// day on this device, so the list can be finished later.
//   debtors     rows of the aging list: { id, name, phone, overdue_days, calculated_interest, total_balance }
//   creditDays  the firm's credit period (who counts as overdue)
//   onOpenKhata (debtor) => void, to look at the full khata first
const sentKey = (tenantId) => `mandi_reminders_sent_${tenantId || 'x'}_${todayIST()}`;
const readSent = (tenantId) => {
  try { return new Set(JSON.parse(localStorage.getItem(sentKey(tenantId)) || '[]')); } catch { return new Set(); }
};

export default function ReminderListModal({ debtors, creditDays, onClose, onOpenKhata }) {
  const { t } = useLanguage();
  const { currentTenant, activeTenant } = useTenant();
  const tenant = currentTenant || activeTenant;
  const [onlyOverdue, setOnlyOverdue] = useState(true);
  const [sent, setSent] = useState(() => readSent(tenant?.id));

  const owing = useMemo(
    () => debtors.filter(d => d.id && (Number(d.total_balance) || 0) > 0)
      .sort((a, b) => (b.overdue_days || 0) - (a.overdue_days || 0) || (b.total_balance || 0) - (a.total_balance || 0)),
    [debtors]
  );
  const overdue = owing.filter(d => (d.overdue_days || 0) > (creditDays || 0));
  const list = onlyOverdue ? overdue : owing;
  const total = list.reduce((s, d) => s + (Number(d.total_balance) || 0), 0);
  const sentHere = list.filter(d => sent.has(d.id)).length;

  const message = (d) => {
    const lines = [
      t('statement.waBuyerHeader', { firm: tenant?.firm_name || '', name: d.name }),
      t('statement.waBalanceLine', { amount: `${formatRupees(d.total_balance, 2)} ${t('statement.dr')}`, date: todayIST() })
    ];
    if ((d.overdue_days || 0) > (creditDays || 0)) {
      lines.push(t('statement.waOverdueLine', { days: d.overdue_days, interest: formatRupees(d.calculated_interest || 0) }));
    }
    lines.push('', t('statement.waPleasePay'));
    if (tenant?.upi_id) lines.push(t('statement.waUpiLine', { upi: tenant.upi_id }));
    return lines.join('\n');
  };

  const send = (d) => {
    openWhatsApp(d.phone, message(d));
    const next = new Set(sent);
    next.add(d.id);
    setSent(next);
    try { localStorage.setItem(sentKey(tenant?.id), JSON.stringify([...next])); } catch { /* storage full or blocked */ }
  };

  return (
    <Modal onClose={onClose} className="max-w-2xl rounded-2xl" ariaLabel={t('reminders.title')}>
      <div data-reminder-list>
        <div className="px-5 pt-5 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">{t('reminders.title')}</h2>
            <p className="text-xs text-slate-500 mt-1">{t('reminders.help')}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label={t('common.close')}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 bg-slate-50 border-b border-slate-100">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold">
            <button
              type="button"
              data-reminder-filter="overdue"
              onClick={() => setOnlyOverdue(true)}
              aria-pressed={onlyOverdue}
              className={`px-3 py-1.5 rounded-md ${onlyOverdue ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {t('reminders.overdue', { days: creditDays || 0, count: overdue.length })}
            </button>
            <button
              type="button"
              data-reminder-filter="all"
              onClick={() => setOnlyOverdue(false)}
              aria-pressed={!onlyOverdue}
              className={`px-3 py-1.5 rounded-md ${!onlyOverdue ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {t('reminders.everyone', { count: owing.length })}
            </button>
          </div>
          <div className="text-xs text-slate-600">
            <span className="font-bold">{formatRupees(total)}</span>
            <span className="text-slate-400"> · </span>
            <span data-reminder-progress>{t('reminders.progress', { sent: sentHere, count: list.length })}</span>
          </div>
        </div>

        <ul className="divide-y divide-slate-100 max-h-[55vh] overflow-y-auto">
          {list.length === 0 && (
            <li className="px-5 py-10 text-center text-sm text-slate-500">{t(onlyOverdue ? 'reminders.noneOverdue' : 'reminders.none')}</li>
          )}
          {list.map(d => {
            const done = sent.has(d.id);
            const late = (d.overdue_days || 0) > (creditDays || 0);
            return (
              <li key={d.id} data-reminder-row={d.id} className={`px-5 py-3 flex items-center gap-3 ${done ? 'bg-emerald-50/50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm text-slate-900 truncate flex items-center gap-1.5">
                    {done && <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />}
                    {d.name}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
                    <span className="font-mono font-bold text-slate-800">{formatRupees(d.total_balance)}</span>
                    <span className={late ? 'text-rose-600 font-semibold' : ''}>{t('reminders.days', { days: d.overdue_days || 0 })}</span>
                    {waPhone(d.phone)
                      ? <span>{d.phone}</span>
                      : <span className="inline-flex items-center gap-1 text-amber-700"><PhoneOff className="w-3 h-3" />{t('reminders.noPhone')}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenKhata(d)}
                  className="px-2 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
                  title={t('bahiKhata.reminderHelp')}
                >
                  <BookOpen className="w-3.5 h-3.5" /> {t('reminders.khata')}
                </button>
                <button
                  type="button"
                  data-reminder-send
                  onClick={() => send(d)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                    done ? 'bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-50' : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : <MessageCircle className="w-3.5 h-3.5" />}
                  {done ? t('reminders.sentAgain') : t('reminders.send')}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
