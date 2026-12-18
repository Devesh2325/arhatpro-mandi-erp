import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { sanitizeText, isValidPhone } from '../utils/sanitize';
import { KeyRound, UserPlus, BookOpen, AlertTriangle, X, Lock, ArrowLeft, CheckCircle, MessageCircle } from 'lucide-react';
import Modal from '../components/Modal';
import { api } from '../api';
import { whatsappLink } from '../config/site';

export default function AuthModal({
  initialTab = 'login',
  isOpen = true,
  onClose = null,
  isModal = false,
  adminLogin = false
}) {
  const { login, signup } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState(adminLogin ? 'login' : initialTab);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialTab && !adminLogin) setTab(initialTab);
  }, [initialTab, adminLogin]);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Forgot PIN form state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [forgotSent, setForgotSent] = useState('');

  const openForgot = () => {
    setForgotIdentifier(loginIdentifier);
    setForgotNote('');
    setForgotSent('');
    setError('');
    setTab('forgot');
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const identifier = forgotIdentifier.trim();
    if (!identifier) {
      setError(t('auth.forgotNeedIdentifier'));
      return;
    }
    setLoading(true);
    try {
      await api.forgotPassword(identifier, sanitizeText(forgotNote, 300));
      setForgotSent(t('auth.forgotSent'));
    } catch (err) {
      setError(err.message || t('auth.forgotFailed'));
    } finally {
      setLoading(false);
    }
  };

  const supportLink = whatsappLink(t('auth.forgotWhatsappMessage', { login: forgotIdentifier.trim() }));

  // Sign-up asks only what is needed to open the account. Produce is added the first time it is
  // typed in New Entry; crates, chambers... are switched on in Settings > My work; shop, mandi
  // and logo are in Settings.
  const [signupForm, setSignupForm] = useState({ firmName: '', proprietor: '', phone: '', pin: '' });

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!loginIdentifier.trim() || !loginPassword.trim()) {
      setError(t('auth.pleaseEnterMobileNumberEmail'));
      return;
    }

    setLoading(true);
    try {
      await login(loginIdentifier.trim(), loginPassword.trim(), adminLogin);
    } catch (err) {
      setError(err.message || t('auth.loginFailedPleaseVerifyCredentials'));
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanFirm = sanitizeText(signupForm.firmName, 150);
    const cleanProp = sanitizeText(signupForm.proprietor, 120);
    const cleanPhone = sanitizeText(signupForm.phone, 30);
    const cleanPin = String(signupForm.pin || '').trim();

    if (!cleanFirm || !cleanProp || !cleanPhone || !cleanPin) {
      setError(t('auth.firmNameProprietorNameMobile'));
      return;
    }
    if (!isValidPhone(cleanPhone)) {
      setError(t('auth.pleaseEnterValidMobileNumber'));
      return;
    }
    if (cleanPin.length < 4) {
      setError(t('auth.pinPasswordMustLeast4'));
      return;
    }

    setLoading(true);
    try {
      await signup({ firmName: cleanFirm, proprietor: cleanProp, phone: cleanPhone, pin: cleanPin });
    } catch (err) {
      setError(err.message || t('auth.registrationFailedPleaseTryAgain'));
    } finally {
      setLoading(false);
    }
  };

  if (isModal && !isOpen) return null;

  const panelClass = 'max-w-xl rounded-xl p-6 sm:p-8 space-y-6 border border-slate-100 text-gray-800';

  const modalBody = (
    <>
      {/* Optional Close Button */}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
          title={t('auth.close')}
        >
          <X className="w-5 h-5" />
        </button>
      )}

      {/* Brand Header */}
      <div className="text-center space-y-1.5">
        {adminLogin ? (
          <>
            <div className="w-11 h-11 rounded-lg bg-slate-800 flex items-center justify-center mx-auto text-white">
              <Lock className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-semibold text-slate-900">{t('auth.adminLoginTitle')}</h2>
            <p className="text-xs text-slate-500 font-medium">{t('auth.adminLoginHelp')}</p>
          </>
        ) : (
          <>
            <div className="w-11 h-11 rounded-lg bg-emerald-800 flex items-center justify-center mx-auto text-white">
              <BookOpen className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-semibold text-slate-900">{t('auth.arhatproMandiErp')}</h2>
            <p className="text-xs text-slate-500 font-medium">
              {t('auth.multiMandiPlatformBananaStores')}
            </p>
          </>
        )}
      </div>

      {/* Error notification */}
      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tab Switcher */}
      {!adminLogin && tab !== 'forgot' && (
      <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-2xl text-xs font-bold gap-1">
        <button
          type="button"
          onClick={() => { setTab('login'); setError(''); }}
          className={`py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            tab === 'login' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-200'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          {t('auth.loginAccount')}
        </button>
        <button
          type="button"
          onClick={() => { setTab('signup'); setError(''); }}
          className={`py-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            tab === 'signup' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-700 hover:bg-slate-200'
          }`}
        >
          <UserPlus className="w-3.5 h-3.5" />
          {t('auth.newStoreMandiRegistration')}
        </button>
      </div>
      )}

      {/* FORGOT PIN: the request goes to the agency owner and ArhatPro support, who set a new PIN */}
      {tab === 'forgot' ? (
        forgotSent ? (
          <div className="space-y-4 text-xs">
            <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl font-semibold flex gap-2">
              <CheckCircle className="w-5 h-5 shrink-0 text-emerald-600" />
              <span>{forgotSent}</span>
            </div>
            <p className="text-slate-600">{t('auth.forgotNextSteps')}</p>
            {supportLink && (
              <a
                href={supportLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" /> {t('auth.forgotWhatsappSupport')}
              </a>
            )}
            <button
              type="button"
              onClick={() => { setTab('login'); setError(''); }}
              className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-sm"
            >
              {t('auth.backToLogin')}
            </button>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit} className="space-y-4 text-xs">
            <div>
              <h3 className="text-base font-bold text-slate-900">{t('auth.forgotTitle')}</h3>
              <p className="text-slate-500 mt-1">{t('auth.forgotHelp')}</p>
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.registeredMobileNumberEmail')}</label>
              <input
                type="text"
                required
                autoFocus
                value={forgotIdentifier}
                onChange={(e) => setForgotIdentifier(e.target.value)}
                placeholder={t('auth.eG9820011223UserMandi')}
                className="w-full p-3 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.forgotNoteLabel')}</label>
              <textarea
                rows={2}
                maxLength={300}
                value={forgotNote}
                onChange={(e) => setForgotNote(e.target.value)}
                placeholder={t('auth.forgotNotePlaceholder')}
                className="w-full p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {loading ? t('auth.forgotSending') : t('auth.forgotSubmit')}
            </button>
            <button
              type="button"
              onClick={() => { setTab('login'); setError(''); }}
              className="w-full py-2 text-slate-600 hover:text-slate-900 font-bold flex items-center justify-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {t('auth.backToLogin')}
            </button>
          </form>
        )
      ) : (tab === 'login' || adminLogin) ? (
        <form onSubmit={handleLoginSubmit} className="space-y-4 text-xs">
          <div>
            <label className="font-bold text-slate-700 block mb-1">
              {t('auth.registeredMobileNumberEmail')}
            </label>
            <input
              type="text"
              required
              value={loginIdentifier}
              onChange={(e) => setLoginIdentifier(e.target.value)}
              placeholder={t('auth.eG9820011223UserMandi')}
              className="w-full p-3 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="font-bold text-slate-700">{t('auth.securityPinPassword')}</label>
              <span className="text-[10px] text-slate-400">{t('auth.n4DigitPinPassword')}</span>
            </div>
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full p-3 border border-slate-300 rounded-xl font-mono text-sm font-bold focus:ring-2 focus:ring-emerald-600 focus:outline-none"
            />
            {!adminLogin && (
              <div className="text-right mt-1.5">
                <button
                  type="button"
                  onClick={openForgot}
                  className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 hover:underline cursor-pointer"
                >
                  {t('auth.forgotLink')}
                </button>
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? t('auth.authenticating') : t('auth.secureLoginMandiWorkspace')}
          </button>
        </form>
      ) : (
        /* Tab 2: SIGN-UP FORM (MULTI-MANDI / MULTI-STORE PROVISIONING) */
        <form onSubmit={handleSignupSubmit} className="space-y-3.5 text-xs">
          <p className="text-slate-500 text-[11px] leading-relaxed">{t('auth.signupShortHelp')}</p>

          <div>
            <label className="font-bold text-slate-700 block mb-1">{t('auth.firmStoreName')}</label>
            <input
              type="text"
              required
              value={signupForm.firmName}
              onChange={(e) => setSignupForm({ ...signupForm, firmName: e.target.value })}
              placeholder={t('auth.firmExampleOther')}
              className="w-full p-2.5 border border-slate-300 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.proprietorName')}</label>
              <input
                type="text"
                required
                value={signupForm.proprietor}
                onChange={(e) => setSignupForm({ ...signupForm, proprietor: e.target.value })}
                placeholder={t('auth.ownerName')}
                className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.mobileNumber')}</label>
              <input
                type="tel"
                required
                value={signupForm.phone}
                onChange={(e) => setSignupForm({ ...signupForm, phone: e.target.value })}
                placeholder={t('auth.n10DigitMobile')}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">{t('auth.set4DigitLoginPin')}</label>
            <input
              type="password"
              required
              maxLength={6}
              value={signupForm.pin}
              onChange={(e) => setSignupForm({ ...signupForm, pin: e.target.value })}
              placeholder={t('common.example', { value: '1234' })}
              className="w-full p-2.5 border border-slate-300 rounded-xl font-mono font-bold focus:ring-2 focus:ring-emerald-600 outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? t('auth.provisioningAgency') : t('auth.registerLaunchStoreMandi')}
          </button>
          <p className="text-[11px] text-slate-500 text-center leading-relaxed">
            {t('auth.agreePrefix')}{' '}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800 hover:underline">{t('legal.termsTitle')}</a>{' '}
            {t('auth.agreeAnd')}{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800 hover:underline">{t('legal.privacyTitle')}</a>
            {t('auth.agreeSuffix')}
          </p>
        </form>
      )}
    </>
  );

  if (isModal) {
    return (
      <Modal onClose={onClose || undefined} ariaLabel={t('auth.arhatproMandiErp')} className={panelClass}>
        {modalBody}
      </Modal>
    );
  }

  return <div className={`relative w-full bg-white shadow-2xl ${panelClass}`}>{modalBody}</div>;
}
