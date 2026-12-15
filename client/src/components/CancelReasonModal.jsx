import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import { useLanguage } from '../context/LanguageContext';

// Ask for a reason, then cancel a record. Cancelling never deletes anything: the server
// posts reversing entries dated today and keeps the original, marked cancelled.
//   title     heading, e.g. "Cancel sale to Ram Singh?"
//   details   optional line describing what will be undone
//   onConfirm async (reason) => void; throw to show the error in the dialog
export default function CancelReasonModal({ title, details, onConfirm, onClose }) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setSaving(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setError(err.message || t('cancelEntry.failed'));
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} zIndex={60} className="max-w-md rounded-2xl p-6" ariaLabel={title}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-base font-black text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" /> {title}
        </h2>
        {details && <p className="text-xs text-slate-700 font-semibold">{details}</p>}
        <p className="text-xs text-slate-500">{t('cancelEntry.help')}</p>
        {error && (
          <div className="p-2.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">{error}</div>
        )}
        <label className="block text-xs font-bold text-slate-700">
          {t('cancelEntry.reason')}
          <textarea
            required
            autoFocus
            maxLength={250}
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder={t('cancelEntry.reasonPlaceholder')}
            className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm h-20 font-normal"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer">
            {t('cancelEntry.back')}
          </button>
          <button type="submit" disabled={saving || !reason.trim()} className="px-4 py-2 rounded-xl text-sm font-black bg-rose-700 hover:bg-rose-800 text-white disabled:opacity-50 cursor-pointer">
            {saving ? t('cancelEntry.cancelling') : t('cancelEntry.confirm')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
