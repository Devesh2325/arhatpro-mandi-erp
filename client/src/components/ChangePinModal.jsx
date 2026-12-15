import React, { useState } from 'react';
import { KeyRound, AlertTriangle, CheckCircle, LogOut } from 'lucide-react';
import Modal from './Modal';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

// Change your own PIN / password.
//   forced  true right after logging in with a temporary PIN set by an admin: the dialog cannot be
//           closed, only completed (or the user logs out).
export default function ChangePinModal({ forced = false, onClose }) {
  const { t } = useLanguage();
  const { updateUser, logout } = useAuth();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (newPin.trim().length < 4) { setError(t('pinReset.tooShort')); return; }
    if (newPin.trim() !== confirmPin.trim()) { setError(t('changePin.mismatch')); return; }
    if (newPin.trim() === currentPin.trim()) { setError(t('changePin.sameAsOld')); return; }
    setSaving(true);
    try {
      await api.changePin(currentPin.trim(), newPin.trim());
      updateUser({ mustChangePin: false });
      setDone(true);
    } catch (err) {
      setError(err.message || t('changePin.failed'));
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'mt-1 w-full px-3 py-2.5 border border-slate-300 rounded-xl font-mono text-sm font-bold focus:ring-2 focus:ring-emerald-600 focus:outline-none';

  return (
    <Modal onClose={forced ? undefined : onClose} closeOnEsc={!forced} zIndex={70} className="max-w-sm rounded-2xl p-6" ariaLabel={t('changePin.title')}>
      {done ? (
        <div className="space-y-4 text-center">
          <CheckCircle className="w-10 h-10 text-emerald-600 mx-auto" />
          <p className="text-sm font-bold text-slate-800">{t('changePin.done')}</p>
          <button type="button" onClick={onClose} className="w-full py-2.5 rounded-xl text-sm font-black bg-emerald-700 hover:bg-emerald-800 text-white">
            {t('changePin.continue')}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3 text-xs">
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-emerald-700" /> {t('changePin.title')}
          </h2>
          {forced && <p className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-semibold">{t('changePin.forcedHelp')}</p>}
          {error && (
            <div className="p-2.5 rounded-lg font-semibold bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}
          <label className="block font-bold text-slate-700">
            {forced ? t('changePin.tempPin') : t('changePin.currentPin')}
            <input type="password" required autoFocus autoComplete="current-password" value={currentPin} onChange={(e) => setCurrentPin(e.target.value)} className={inputCls} />
          </label>
          <label className="block font-bold text-slate-700">
            {t('changePin.newPin')}
            <input type="password" required minLength={4} maxLength={64} autoComplete="new-password" value={newPin} onChange={(e) => setNewPin(e.target.value)} className={inputCls} />
          </label>
          <label className="block font-bold text-slate-700">
            {t('changePin.confirmPin')}
            <input type="password" required minLength={4} maxLength={64} autoComplete="new-password" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value)} className={inputCls} />
          </label>
          <div className="flex justify-between gap-2 pt-1">
            {forced ? (
              <button type="button" onClick={logout} className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 flex items-center gap-1">
                <LogOut className="w-3.5 h-3.5" /> {t('app.logout')}
              </button>
            ) : (
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">
                {t('common.cancel')}
              </button>
            )}
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-black bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50">
              {saving ? t('pinReset.saving') : t('changePin.save')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
