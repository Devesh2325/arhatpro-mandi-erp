import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { TenantProvider, useTenant } from './context/TenantContext';
import { LanguageProvider, useLanguage, SUPPORTED_LANGUAGES } from './context/LanguageContext';
import { SiteProvider } from './context/SiteContext';
import Sidebar from './components/Sidebar';
import ImpersonationBanner from './components/ImpersonationBanner';
import AuthModal from './pages/AuthModal';
import Dashboard from './pages/Dashboard';
import QuickTrade from './pages/QuickTrade';
import Arrivals from './pages/Arrivals';
import Sales from './pages/Sales';
import BahiKhata from './pages/BahiKhata';
import KisanPatti from './pages/KisanPatti';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import SuperAdmin from './pages/SuperAdmin';
import OnboardingModal from './components/OnboardingModal';
import LandingPage from './pages/LandingPage';
import BlogPage, { isBlogPath } from './pages/BlogPage';
import ChangePinModal from './components/ChangePinModal';
import PlanBanner from './components/PlanBanner';
import { Menu, Sparkles, Languages, Crown, Zap, LogOut, KeyRound } from 'lucide-react';

// The separate admin sign-in page is shown only on:
//   - an admin.* domain (e.g. admin.arhatpro.in), at any path
//   - the secret path in VITE_ADMIN_PATH, if set (e.g. /hq-7f3k9)
//   - /admin on this computer (localhost), for development
// Everywhere else /admin is just the public site. The server also refuses the super admin on any
// other sign-in (and outside ADMIN_HOSTS), so hiding the page is not the only protection.
const isAdminPath = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (host.startsWith('admin.')) return true;
  const secretPath = String(import.meta.env.VITE_ADMIN_PATH || '').trim().replace(/\/+$/, '').toLowerCase();
  if (secretPath && path === (secretPath.startsWith('/') ? secretPath : `/${secretPath}`)) return true;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  return isLocal && path === '/admin';
};

const PLAN_STYLES = {
  Free:       { badge: 'bg-slate-100 text-slate-700 border-slate-300', dot: 'bg-slate-400' },
  Starter:    { badge: 'bg-blue-100 text-blue-800 border-blue-300', dot: 'bg-blue-500' },
  Monthly:    { badge: 'bg-blue-100 text-blue-800 border-blue-300', dot: 'bg-blue-500' },
  Pro:        { badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: 'bg-emerald-500' },
  Yearly:     { badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: 'bg-emerald-500' },
  Enterprise: { badge: 'bg-purple-100 text-purple-800 border-purple-300', dot: 'bg-purple-500' },
};

function MandiApp() {
  const { user, isAuthenticated, loading, logout, isImpersonating, sessionError, retrySession } = useAuth();
  const { currentTenant, activeTenant, workspaceConfig, workspaceTitle, isOnboardingModalOpen, setIsOnboardingModalOpen } = useTenant();
  const { language, setLanguage, t } = useLanguage();
  const tenant = currentTenant || activeTenant;

  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [changePinOpen, setChangePinOpen] = useState(false);

  useEffect(() => {
    if (isImpersonating) {
      setActiveTab('dashboard');
    } else if (workspaceConfig?.primaryFlow) {
      setActiveTab(workspaceConfig.primaryFlow);
    } else {
      setActiveTab('dashboard');
    }
  }, [user, isImpersonating, workspaceConfig?.primaryFlow]);

  // Global F1-F9 keyboard navigation (when focus is outside form inputs)
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      const keyMap = {
        F1: 'dashboard',
        F2: 'quick-trade',
        F3: 'arrivals',
        F4: 'sales',
        F6: 'reports',
        F7: 'kisan-patti',
        F9: 'settings'
      };
      if (keyMap[e.key]) {
        e.preventDefault();
        setActiveTab(keyMap[e.key]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAuthenticated]);

  // The public blog (/blog, /blog/<post>) is open to everyone, signed in or not; not on the admin domain
  if (isBlogPath() && !isAdminPath()) {
    return <BlogPage />;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white">
        <div className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-4" />
        <div className="text-base font-bold tracking-wider uppercase">{t('app.loadingArhatproMandiErp')}</div>
        <div className="text-xs text-emerald-400 mt-1">{t('app.connectingRelationalSqlDatabaseExpress')}</div>
      </div>
    );
  }

  // Signed in before, but the server could not be reached to check it: keep the sign-in and offer a retry
  if (!isAuthenticated && sessionError) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-white">
        <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
          <div className="text-base font-black">{t('app.sessionCheckFailed')}</div>
          <p className="text-sm text-slate-400">{t('app.sessionCheckHelp')}</p>
          <div className="flex gap-2 justify-center">
            <button
              type="button"
              onClick={retrySession}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-black cursor-pointer"
            >
              {t('app.tryAgain')}
            </button>
            <button
              type="button"
              onClick={logout}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-bold cursor-pointer"
            >
              {t('app.logout')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // If not logged in, show modern public Mandi ERP Landing Page with CTAs & Onboarding.
  // /admin (or /super-admin) opens the platform owner's sign-in page directly.
  if (!isAuthenticated) {
    if (isAdminPath()) {
      return (
        <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
          <AuthModal isModal={false} adminLogin />
        </div>
      );
    }
    return <LandingPage />;
  }

  const mustChangePin = !!user?.mustChangePin && !isImpersonating;

  // The platform owner gets their own console (no agency screens). "Audit view" of an agency
  // switches to the normal screens, read-only, with a banner to exit.
  if (user?.role === 'super_admin' && !isImpersonating) {
    return (
      <>
        <SuperAdmin onChangePin={() => setChangePinOpen(true)} />
        {(mustChangePin || changePinOpen) && (
          <ChangePinModal forced={mustChangePin} onClose={() => setChangePinOpen(false)} />
        )}
      </>
    );
  }

  // The plan the agency is on now (Free once a trial or a paid plan's grace days are over)
  const currentPlan = tenant?.plan_state?.effectivePlan || tenant?.plan || 'Free';
  const openPlans = () => {
    sessionStorage.setItem('settings_active_subtab', 'PLANS');
    window.dispatchEvent(new CustomEvent('settings:subtab', { detail: 'PLANS' }));
    setActiveTab('settings');
  };

  const renderActivePage = () => {
    switch (activeTab) {
      case 'dashboard':
        return <Dashboard setActiveTab={setActiveTab} />;
      case 'quick-trade':
        return <QuickTrade />;
      case 'arrivals':
        return <Arrivals />;
      case 'sales':
        return <Sales />;
      case 'bahi-khata':
        return <BahiKhata />;
      case 'kisan-patti':
        return <KisanPatti />;
      case 'reports':
        return <Reports />;
      case 'settings':
        return <Settings />;
      default:
        return <Dashboard setActiveTab={setActiveTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col antialiased">
      {/* Impersonation Banner if active */}
      <ImpersonationBanner />

      {/* Main Layout: Sticky Sidebar on Left, Scrolling Main on Right */}
      <div className="flex flex-1 relative min-h-screen">
        
        {/* Responsive Sidebar (Sticky on md/lg, drawer on mobile) */}
        <div className={`fixed inset-y-0 left-0 z-40 md:sticky md:top-0 md:h-screen transform ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } transition-transform duration-200 ease-in-out shrink-0`}>
          <Sidebar
            activeTab={activeTab}
            setActiveTab={(tab) => {
              setActiveTab(tab);
              setMobileMenuOpen(false);
            }}
          />
        </div>

        {/* Mobile backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          />
        )}

        {/* Main Scrolling Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          
          {/* Top Bar — Firm Identity, Buy Plan, Quick Actions */}
          <header className="sticky top-0 z-20 bg-white border-b border-slate-200 h-16 flex items-center justify-between px-3 sm:px-6 shadow-xs gap-2">

            {/* LEFT: Mobile hamburger + Firm identity */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
                aria-label={t('app.openMenu')}
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Firm logo + name + mandi details */}
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-base font-black shadow-xs shrink-0 border border-slate-200"
                  style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#fff' }}
                >
                  {tenant?.logo_icon || '🍎'}
                </div>
                <div className="min-w-0">
                  <div className="font-black text-slate-900 text-sm leading-tight truncate max-w-[140px] sm:max-w-xs">
                    {tenant?.firm_name || t('app.arhatproMandi')}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate hidden sm:block">
                    {tenant?.shop_no && <span>{tenant.shop_no} • </span>}
                    {tenant?.mandi_name}
                    {isImpersonating && <span className="ml-1 text-amber-500 font-bold">{t('app.auditMode')}</span>}
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT: Actions */}
            <div className="flex items-center gap-1.5 shrink-0">

              {/* Language Selector */}
              <div className="flex items-center bg-slate-100 hover:bg-slate-200 transition-colors px-2 py-1.5 rounded-xl border border-slate-200">
                <Languages className="w-3.5 h-3.5 text-slate-500 mr-1 shrink-0" />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-700 focus:outline-none cursor-pointer pr-0.5"
                  aria-label={t('app.selectLanguage')}
                  title={t('app.switchLanguage')}
                >
                  {SUPPORTED_LANGUAGES.map(lang => (
                    <option key={lang.code} value={lang.code} className="text-slate-900 bg-white">
                      {lang.flag} {lang.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              {/* Business Mode Pill / Switcher */}
              {user?.role === 'super_admin' && !isImpersonating ? (
                <button
                  type="button"
                  onClick={() => setIsOnboardingModalOpen(true)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 hover:bg-emerald-50 hover:border-emerald-300 text-slate-800 rounded-xl text-xs font-bold border border-slate-200 transition-all cursor-pointer"
                  title={t('app.superAdminChangeMandiBusiness')}
                >
                  <span>{workspaceConfig?.icon || '🏢'}</span>
                  <span className="hidden lg:inline text-slate-700">
                    {workspaceTitle}
                  </span>
                  <span className="text-[10px] text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded font-bold">
                    ⚡ {t('app.mode')}
                  </span>
                </button>
              ) : (
                <div
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold border border-slate-200"
                  title={workspaceTitle}
                >
                  <span>{workspaceConfig?.icon || '🏢'}</span>
                  <span className="hidden lg:inline text-slate-700">{workspaceTitle}</span>
                </div>
              )}

              {/* Buy Plan / Upgrade Button — shows current plan, click to upgrade */}
              {user?.role !== 'super_admin' && (
                <button
                  onClick={openPlans}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-black transition-all hover:shadow-sm cursor-pointer ${
                    (PLAN_STYLES[currentPlan] || PLAN_STYLES.Free).badge
                  }`}
                  title={t('app.upgradeBuyPlan')}
                >
                  <Crown className="w-3 h-3 shrink-0" />
                  <span className="hidden xs:inline">
                    {t(`plans.${currentPlan.toLowerCase()}`)}
                    {tenant?.plan_state?.state === 'trial' ? ` · ${t('plans.trial')}` : ''}
                  </span>
                  <span className="hidden sm:inline text-[9px] opacity-70">{t('app.upgrade')}</span>
                </button>
              )}

              {/* Quick Trade shortcut */}
              <button
                onClick={() => setActiveTab('quick-trade')}
                className="flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer"
                title={t('app.quickTradeF2')}
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('common.quick_trade')}</span>
              </button>

              {/* User name + role chip */}
              <div className="hidden md:flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                <span className="text-sm">
                  {isImpersonating ? '👀' : (user?.role === 'super_admin' ? '👑' : user?.role === 'accountant' ? '💰' : user?.role === 'munshi' ? '📝' : '🏢')}
                </span>
                <div>
                  <div className="text-xs font-bold text-slate-800 leading-tight truncate max-w-[90px]">{user?.name}</div>
                  <div className="text-[9px] text-slate-400 truncate">{t(`common.role_${user?.role || 'munshi'}`)}</div>
                </div>
              </div>

              {/* Change own PIN / password */}
              {!isImpersonating && (
                <button
                  onClick={() => setChangePinOpen(true)}
                  className="p-2 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-xl transition-colors cursor-pointer"
                  title={t('changePin.title')}
                  aria-label={t('changePin.title')}
                >
                  <KeyRound className="w-4 h-4" />
                </button>
              )}

              {/* Logout */}
              <button
                onClick={logout}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                title={t('app.logout')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Trial days left, plan ending or ended (agency users; not the super admin's own console) */}
          {tenant && (user?.role !== 'super_admin' || isImpersonating) && (
            <PlanBanner
              planState={tenant.plan_state}
              canBuy={user?.role === 'shop_admin' && !isImpersonating}
              onViewPlans={openPlans}
            />
          )}

          {/* Page Content Container (Scrolls smoothly while sidebar remains sticky; key forces clean reload on agency switch) */}
          <main key={activeTenant?.id || 'global'} className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            {renderActivePage()}
          </main>
        </div>

      </div>

      {/* Workspace Personalization & Business Onboarding Modal */}
      <OnboardingModal
        isOpen={isOnboardingModalOpen}
        onClose={() => setIsOnboardingModalOpen(false)}
      />

      {/* An admin gave this user a temporary PIN: they must pick their own before using the app */}
      {(mustChangePin || changePinOpen) && (
        <ChangePinModal forced={mustChangePin} onClose={() => setChangePinOpen(false)} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <SiteProvider>
        <AuthProvider>
          <TenantProvider>
            <MandiApp />
          </TenantProvider>
        </AuthProvider>
      </SiteProvider>
    </LanguageProvider>
  );
}
