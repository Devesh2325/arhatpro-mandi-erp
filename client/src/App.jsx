import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { TenantProvider, useTenant } from './context/TenantContext';
import { LanguageProvider, useLanguage, SUPPORTED_LANGUAGES } from './context/LanguageContext';
import { SiteProvider } from './context/SiteContext';
import Sidebar, { menuItemFor } from './components/Sidebar';
import ImpersonationBanner from './components/ImpersonationBanner';
import AuthModal from './pages/AuthModal';
// Screens of the signed-in app load when first opened, so the website and sign-in stay light
// on slow mobile networks (each becomes its own file in the build)
const Dashboard = lazy(() => import('./pages/Dashboard'));
const NewEntry = lazy(() => import('./pages/NewEntry'));
const Sales = lazy(() => import('./pages/Sales'));
const BahiKhata = lazy(() => import('./pages/BahiKhata'));
const KisanPatti = lazy(() => import('./pages/KisanPatti'));
const ReportsHub = lazy(() => import('./pages/ReportsHub'));
const Settings = lazy(() => import('./pages/Settings'));
const SuperAdmin = lazy(() => import('./pages/SuperAdmin'));

// Shown while a screen's file is loading (usually a moment, once)
function PageLoading() {
  return (
    <div className="py-24 flex justify-center" role="status" aria-busy="true">
      <div className="w-8 h-8 border-[3px] border-emerald-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
import FirstSetupModal from './components/FirstSetup';
import ColorModeToggle from './components/ColorModeToggle';
import { setColorModeEnabled } from './utils/colorMode';
import LandingPage from './pages/LandingPage';
import BlogPage, { isBlogPath } from './pages/BlogPage';
import ChangePinModal from './components/ChangePinModal';
import QuickSearch from './components/QuickSearch';
import PlanBanner from './components/PlanBanner';
import { Menu, Sparkles, Languages, Crown, Zap, LogOut, KeyRound, Search } from 'lucide-react';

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
  const { currentTenant, activeTenant } = useTenant();
  const { language, setLanguage, t } = useLanguage();
  const tenant = currentTenant || activeTenant;

  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [changePinOpen, setChangePinOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Ctrl+K / Cmd+K opens quick search, also while typing in a field
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthenticated]);

  // The app always opens on "Today", which has the New Entry button on top
  useEffect(() => {
    setActiveTab('dashboard');
  }, [user, isImpersonating]);

  // Light / dark mode is for the signed-in app; the website, blog and sign-in pages keep their own look
  useEffect(() => {
    setColorModeEnabled(isAuthenticated && !(isBlogPath() && !isAdminPath()));
  });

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
        F5: 'bahi-khata',
        F6: 'reports',
        F7: 'kisan-patti',
        F8: 'rokad',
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
        <Suspense fallback={<div className="min-h-screen bg-slate-950"><PageLoading /></div>}>
          <SuperAdmin onChangePin={() => setChangePinOpen(true)} />
        </Suspense>
        {(mustChangePin || changePinOpen) && (
          <ChangePinModal forced={mustChangePin} onClose={() => setChangePinOpen(false)} />
        )}
      </>
    );
  }

  // A new agency's owner has not answered the first-time questions yet (the PIN comes first)
  const needsSetup = !!tenant && Number(tenant.onboarding_completed) === 0
    && user?.role === 'shop_admin' && !isImpersonating && !mustChangePin;

  // The plan the agency is on now (Free once a trial or a paid plan's grace days are over)
  const currentPlan = tenant?.plan_state?.effectivePlan || tenant?.plan || 'Free';
  const pageTitleKey = menuItemFor(activeTab)?.labelKey || null;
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
      case 'arrivals':
        return <NewEntry activeTab={activeTab} setActiveTab={setActiveTab} />;
      case 'sales':
        return <Sales />;
      case 'bahi-khata':
        return <BahiKhata key="khata" view="khata" />;
      case 'rokad':
        return <BahiKhata key="rokad" view="rokad" />;
      case 'kisan-patti':
        return <KisanPatti />;
      case 'reports':
        return <ReportsHub />;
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
            onSearch={() => {
              setMobileMenuOpen(false);
              setSearchOpen(true);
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

              {/* Desktop: the open screen's name (the sidebar shows the firm) */}
              {pageTitleKey && (
                <h1 data-page-title className="hidden md:block text-base font-bold text-slate-900 truncate">
                  {t(pageTitleKey)}
                  {isImpersonating && <span className="ml-2 text-xs text-amber-600 font-bold">{t('app.auditMode')}</span>}
                </h1>
              )}

              {/* Tablet: firm logo + name + mandi details (the sidebar is a hidden drawer there; phones
                  have no room next to the buttons, and the drawer and Today screen show the firm) */}
              <div className="hidden sm:flex md:hidden items-center gap-2 min-w-0">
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

              {/* Quick search (Ctrl+K); on phones it is in the menu drawer */}
              <button
                type="button"
                data-quick-search-button
                onClick={() => setSearchOpen(true)}
                title={t('search.title')}
                aria-label={t('search.title')}
                className="hidden sm:flex items-center gap-2 p-2 lg:pl-3 lg:pr-2 lg:py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline text-xs">{t('search.button')}</span>
                <kbd className="hidden lg:inline text-[10px] font-mono border border-slate-200 bg-white rounded px-1 leading-4">{t('search.shortcut')}</kbd>
              </button>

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

              {/* Light / dark mode (this device) */}
              <ColorModeToggle />

              {/* Buy Plan / Upgrade Button — mobile only; on larger screens the sidebar shows the plan */}
              {user?.role !== 'super_admin' && (
                <button
                  onClick={openPlans}
                  className={`md:hidden flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-black transition-all hover:shadow-sm cursor-pointer ${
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
                title={t('menu.newEntryF2')}
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('menu.newEntry')}</span>
              </button>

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
            <Suspense fallback={<PageLoading />}>
              {renderActivePage()}
            </Suspense>
          </main>
        </div>

      </div>

      {/* New agency (short sign-up): its owner answers what they handle, once */}
      {needsSetup && <FirstSetupModal tenant={tenant} />}

      {/* Ctrl+K: find a buyer, farmer, lot or screen */}
      <QuickSearch open={searchOpen} onClose={() => setSearchOpen(false)} setActiveTab={setActiveTab} />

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
