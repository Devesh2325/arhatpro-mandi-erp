import React, { useState } from 'react';
import { KeyRound, Copy, MessageCircle, CheckCircle, AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import { useLanguage } from '../context/LanguageContext';
import { openWhatsApp } from '../utils/whatsapp';

// Set / reset another user's PIN (super admin: any user; agency owner: own staff).
//   target    { id, name, phone, email, role, firm_name }
//   onReset   async ({ newPin?, mustChange }) => { pin, generated, mustChange }  (throws to show the error)
//   onDone    called after the new PIN has been shown (to reload lists)
// A generated PIN is shown once, to copy or send to the user on WhatsApp; it is never stored in clear.
export default function ResetPinModal({ target, onReset, onClose, onDone }) {
  const { t } = useLanguage();
  const [mode, setMode] = useState('auto'); // auto | manual
  const [newPin, setNewPin] = useState('');
  const [mustChange, setMustChange] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (mode === 'manual' && newPin.trim().length < 4) {
      setError(t('pinReset.tooShort'));
      return;
    }
    setSaving(true);
    try {
      const res = await onReset({ newPin: mode === 'manual' ? newPin.trim() : undefined, mustChange });
      setResult(res);
      if (onDone) onDone();
    } catch (err) {
      setError(err.message || t('pinReset.failed'));
    } finally {
      setSaving(false);
    }
  };

  const loginId = target.phone || target.email || '';
  const shareText = result ? t('pinReset.waMessage', {
    name: target.name,
    login: loginId,
    pin: result.pin,
    url: window.location.origin
  }) + (result.mustChange ? `\n${t('pinReset.waChangeNote')}` : '') : '';

  const copyPin = async () => {
    try {
      await navigator.clipboard.writeText(result.pin);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal onClose={onClose} zIndex={60} className="max-w-md rounded-2xl p-6" ariaLabel={t('pinReset.title')}>
      <div className="space-y-4 text-xs">
        <div>
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-indigo-600" /> {t('pinReset.title')}
          </h2>
          <p className="text-slate-600 mt-1">
            <b>{target.name}</b>
            {target.firm_name ? ` · ${target.firm_name}` : ''}
            {loginId ? <span className="font-mono"> · {loginId}</span> : null}
          </p>
        </div>

        {result ? (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-2">
              <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{result.mustChange ? t('pinReset.doneMustChange') : t('pinReset.done')}</span>
            </div>
            <div>
              <div className="font-bold text-slate-600 mb-1">{t('pinReset.newPinLabel')}</div>
              <div className="flex items-center gap-2">
                <span className="flex-1 px-3 py-2.5 rounded-xl bg-slate-900 text-white font-mono text-xl font-black tracking-[0.3em] text-center">{result.pin}</span>
                <button type="button" onClick={copyPin} className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700" title={t('pinReset.copy')}>
                  {copied ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">{t('pinReset.shownOnce')}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => openWhatsApp(target.phone, shareText)}
                className="px-4 py-2 rounded-xl text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" /> {t('pinReset.sendWhatsApp')}
              </button>
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">
                {t('common.close')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {error && (
              <div className="p-2.5 rounded-lg font-semibold bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
              </div>
            )}
            <label className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input type="radio" name="pin-mode" checked={mode === 'auto'} onChange={() => setMode('auto')} className="mt-0.5" />
              <span>
                <b className="block text-slate-800">{t('pinReset.autoTitle')}</b>
                <span className="text-slate-500">{t('pinReset.autoHelp')}</span>
              </span>
            </label>
            <label className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input type="radio" name="pin-mode" checked={mode === 'manual'} onChange={() => setMode('manual')} className="mt-0.5" />
              <span className="flex-1">
                <b className="block text-slate-800">{t('pinReset.manualTitle')}</b>
                {mode === 'manual' && (
                  <input
                    type="text"
                    autoFocus
                    autoComplete="off"
                    maxLength={64}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder={t('pinReset.manualPlaceholder')}
                    className="mt-1.5 w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-sm"
                  />
                )}
              </span>
            </label>
            <label className="flex items-center gap-2 text-slate-700 font-semibold">
              <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
              {t('pinReset.mustChange')}
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">
                {t('common.cancel')}
              </button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-black bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50">
                {saving ? t('pinReset.saving') : t('pinReset.confirm')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
