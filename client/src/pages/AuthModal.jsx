import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { sanitizeText, isValidPhone } from '../utils/sanitize';
import { KeyRound, Rocket, AlertTriangle, Building2, Sparkles, CheckCircle2, ChevronRight, X } from 'lucide-react';

export default function AuthModal({
  initialTab = 'login',
  initialBusinessType = 'banana_store',
  isOpen = true,
  onClose = null,
  isModal = false
}) {
  const { login, signup } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState(initialTab);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Signup form state
  const [signupForm, setSignupForm] = useState({
    firmName: '',
    proprietor: '',
    phone: '',
    pin: '',
    shopNo: '',
    mandiName: 'Kela Mandi, Azadpur & Jalgaon Terminal',
    businessType: initialBusinessType || 'banana_store',
    apmcLicenseNo: '',
    theme: 'amber',
    logoIcon: '🍌'
  });

  useEffect(() => {
    if (initialBusinessType) {
      handleBusinessTypeChange(initialBusinessType);
    }
  }, [initialBusinessType]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!loginIdentifier.trim() || !loginPassword.trim()) {
      setError(t('auth.pleaseEnterMobileNumberEmail'));
      return;
    }

    setLoading(true);
    try {
      await login(loginIdentifier.trim(), loginPassword.trim());
    } catch (err) {
      setError(err.message || t('auth.loginFailedPleaseVerifyCredentials'));
    } finally {
      setLoading(false);
    }
  };

  const handleBusinessTypeChange = (type) => {
    const defaults = {
      banana_store: {
        mandiName: 'Kela Mandi & Banana Terminal',
        theme: 'amber',
        logoIcon: '🍌'
      },
      cold_storage: {
        mandiName: 'Potato Cold Storage Complex, UP',
        theme: 'slate',
        logoIcon: '🥔'
      },
      fruit_vegetable: {
        mandiName: 'Azadpur Mandi, Delhi',
        theme: 'emerald',
        logoIcon: '🍎'
      },
      grain_mandi: {
        mandiName: 'Grain Market Yard, Punjab / Haryana',
        theme: 'amber',
        logoIcon: '🌾'
      },
      general_wholesale: {
        mandiName: 'Wholesale APMC Market Yard',
        theme: 'emerald',
        logoIcon: '🏢'
      }
    };

    const d = defaults[type] || defaults.fruit_vegetable;
    setSignupForm(prev => ({
      ...prev,
      businessType: type,
      mandiName: d.mandiName,
      theme: d.theme,
      logoIcon: d.logoIcon
    }));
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
      await signup({
        ...signupForm,
        firmName: cleanFirm,
        proprietor: cleanProp,
        phone: cleanPhone,
        pin: cleanPin,
        shopNo: sanitizeText(signupForm.shopNo, 100),
        mandiName: sanitizeText(signupForm.mandiName, 150),
        apmcLicenseNo: sanitizeText(signupForm.apmcLicenseNo, 100)
      });
    } catch (err) {
      setError(err.message || t('auth.registrationFailedPleaseTryAgain'));
    } finally {
      setLoading(false);
    }
  };

  if (isModal && !isOpen) return null;

  const modalBody = (
    <div className="w-full max-w-xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 border border-slate-100 text-gray-800 max-h-[92vh] overflow-y-auto relative my-auto">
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
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-700 to-slate-900 flex items-center justify-center text-3xl mx-auto shadow-md text-white">
          🌾
        </div>
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">{t('auth.arhatproMandiErp')}</h2>
        <p className="text-xs text-slate-500 font-medium">
          {t('auth.multiMandiPlatformBananaStores')}
        </p>
      </div>

      {/* Error notification */}
      {error && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tab Switcher */}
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
          <Rocket className="w-3.5 h-3.5" />
          {t('auth.newStoreMandiRegistration')}
        </button>
      </div>

      {/* Tab 1: LOGIN FORM */}
      {tab === 'login' ? (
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
          <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-emerald-900 text-[11px] leading-relaxed">
            <strong>{t('auth.multiMandiProvisioning')}</strong> {t('auth.selectBusinessTypeBananaStore')}
          </div>

          {/* Business / Mandi Type Selector */}
          <div>
            <label className="font-bold text-slate-700 block mb-1">
              {t('auth.selectBusinessStoreCategory')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {['banana_store', 'cold_storage', 'fruit_vegetable', 'grain_mandi', 'general_wholesale'].map(id => ({ id })).map(b => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => handleBusinessTypeChange(b.id)}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer text-[11px] font-bold ${
                    signupForm.businessType === b.id 
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20' 
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="font-black">{t(`business.${b.id}.short`)}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-bold text-slate-700 block mb-1">{t('auth.firmStoreName')}</label>
            <input
              type="text"
              required
              value={signupForm.firmName}
              onChange={(e) => setSignupForm({ ...signupForm, firmName: e.target.value })}
              placeholder={signupForm.businessType === 'banana_store' ? 'e.g. Golden Banana Ripening Store' : 'e.g. Kisan Kripa Fruit Trading Co.'}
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

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.set4DigitLoginPin')}</label>
              <input
                type="password"
                required
                maxLength={6}
                value={signupForm.pin}
                onChange={(e) => setSignupForm({ ...signupForm, pin: e.target.value })}
                placeholder="e.g. 1234"
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono font-bold tracking-widest focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.shopChamberShedNo')}</label>
              <input
                type="text"
                value={signupForm.shopNo}
                onChange={(e) => setSignupForm({ ...signupForm, shopNo: e.target.value })}
                placeholder={signupForm.businessType === 'banana_store' ? 'e.g. Chamber 4 & 5' : 'e.g. Shop C-42'}
                className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.mandiMarketLocation')}</label>
              <input
                type="text"
                value={signupForm.mandiName}
                onChange={(e) => setSignupForm({ ...signupForm, mandiName: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-600 outline-none"
              />
            </div>
            <div>
              <label className="font-bold text-slate-700 block mb-1">{t('auth.brandTheme')}</label>
              <select
                value={signupForm.theme}
                onChange={(e) => setSignupForm({ ...signupForm, theme: e.target.value })}
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
              >
                <option value="amber">{t('auth.goldenAmberBananaOnion')}</option>
                <option value="emerald">{t('auth.emeraldGreenAzadpur')}</option>
                <option value="slate">{t('auth.corporateSlateColdStorage')}</option>
                <option value="navy">{t('auth.royalNavyBlueVashi')}</option>
                <option value="purple">{t('auth.imperialPurpleKolar')}</option>
                <option value="maroon">{t('auth.kashmiriMaroonApple')}</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? t('auth.provisioningAgency') : t('auth.registerLaunchStoreMandi')}
          </button>
        </form>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-fade-in">
        {modalBody}
      </div>
    );
  }

  return modalBody;
}
