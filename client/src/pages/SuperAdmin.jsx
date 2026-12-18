import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTenant, EXTRA_KEYS } from '../context/TenantContext';
import { useLanguage, SUPPORTED_LANGUAGES } from '../context/LanguageContext';
import ColorModeToggle from '../components/ColorModeToggle';
import SuperAdminUsers from '../components/SuperAdminUsers';
import SuperAdminEnquiries, { formatDateTime } from '../components/SuperAdminEnquiries';
import {
  ShieldAlert, Users, CreditCard, Eye, CheckCircle, AlertTriangle, RefreshCw, Clock, ArrowUpRight, Search,
  LayoutDashboard, Building2, UserPlus, Mail, KeyRound, LogOut, Menu, X, Languages, ChevronRight, Globe,
  BellRing, Newspaper, ExternalLink, Landmark
} from 'lucide-react';
import SuperAdminWebsite, { publicSiteUrl } from '../components/SuperAdminWebsite';
import SuperAdminBlog from '../components/SuperAdminBlog';
import SuperAdminFollowups from '../components/SuperAdminFollowups';
import SuperAdminBusiness from '../components/SuperAdminBusiness';

const SECTIONS = [
  { id: 'overview', icon: LayoutDashboard, label: 'superConsole.navOverview' },
  { id: 'agencies', icon: Building2, label: 'superConsole.navAgencies' },
  { id: 'followups', icon: BellRing, label: 'superConsole.navFollowups', badge: 'followupCount' },
  { id: 'requests', icon: UserPlus, label: 'superConsole.navRequests', badge: 'pendingCount' },
  { id: 'enquiries', icon: Mail, label: 'superConsole.navEnquiries', badge: 'newLeadsCount' },
  { id: 'business', icon: Landmark, label: 'superConsole.navBusiness' },
  { id: 'website', icon: Globe, label: 'superConsole.navWebsite' },
  { id: 'blog', icon: Newspaper, label: 'superConsole.navBlog' },
  { id: 'users', icon: KeyRound, label: 'superConsole.navUsers', badge: 'pinRequestCount' }
];
const SECTION_KEY = 'super_admin_section';

// An agency's extras set over its plan: { showCrates: 'on' | 'off' } (server/utils/extras.js)
function parseExtras(raw) {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

// The platform owner's console: only platform work (agencies, plans, sign-up requests, website
// enquiries, logins). The agency screens (entries, sales, books...) are not shown here; "Audit view"
// opens an agency's screens read-only.
export default function SuperAdmin({ onChangePin }) {
  const { user, logout } = useAuth();
  const { t, language, setLanguage } = useLanguage();
  const [section, setSectionState] = useState(() => {
    const saved = sessionStorage.getItem(SECTION_KEY);
    return SECTIONS.some(s => s.id === saved) ? saved : 'overview';
  });
  const [menuOpen, setMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [requests, setRequests] = useState([]);
  const [recentLeads, setRecentLeads] = useState([]);
  const [loading, setLoading] = useState(true);

  const setSection = (id) => {
    setSectionState(id);
    sessionStorage.setItem(SECTION_KEY, id);
    setMenuOpen(false);
  };

  const loadMetrics = useCallback(async () => {
    try {
      const mRes = await api.getAdminMetrics();
      setMetrics(mRes.metrics || {});
    } catch (err) {
      console.error('Failed to load metrics:', err);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, tRes, rRes, lRes] = await Promise.all([
        api.getAdminMetrics(),
        api.getAdminTenants(),
        api.getAdminRequests(),
        api.getAdminLeads().catch(() => [])
      ]);
      setMetrics(mRes.metrics || {});
      setTenants(tRes.tenants || []);
      setRequests(rRes.requests || []);
      setRecentLeads(lRes.slice(0, 5));
    } catch (err) {
      console.error('Failed to load super admin data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const current = SECTIONS.find(s => s.id === section) || SECTIONS[0];

  const renderSection = () => {
    switch (section) {
      case 'agencies':
        return <AgenciesSection tenants={tenants} loading={loading} reload={loadAll} />;
      case 'requests':
        return <RequestsSection requests={requests} reload={loadAll} />;
      case 'enquiries':
        return <SuperAdminEnquiries onChanged={loadMetrics} />;
      case 'users':
        return <SuperAdminUsers />;
      case 'website':
        return <SuperAdminWebsite />;
      case 'business':
        return <SuperAdminBusiness />;
      case 'blog':
        return <SuperAdminBlog />;
      case 'followups':
        return <SuperAdminFollowups onChanged={() => { loadMetrics(); }} />;
      default:
        return (
          <OverviewSection
            metrics={metrics}
            tenants={tenants}
            requests={requests}
            recentLeads={recentLeads}
            goTo={setSection}
          />
        );
    }
  };

  const NavList = () => (
    <nav className="space-y-1">
      {SECTIONS.map(s => {
        const Icon = s.icon;
        const active = s.id === section;
        const count = s.badge ? Number(metrics?.[s.badge]) || 0 : 0;
        return (
          <button
            key={s.id}
            type="button"
            data-section={s.id}
            onClick={() => setSection(s.id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-bold transition-colors text-left ${
              active ? 'bg-emerald-700 text-white shadow-md' : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="flex-1">{t(s.label)}</span>
            {count > 0 && (
              <span className={`min-w-[20px] text-center px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                active ? 'bg-white text-blue-700' : 'bg-amber-400 text-slate-950'
              }`}>
                {count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  const sidebar = (
    <aside className="w-64 h-full bg-slate-950 text-white flex flex-col">
      <div className="p-5 border-b border-white/10 flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-emerald-700 flex items-center justify-center">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-sm leading-tight">{t('superConsole.brand')}</div>
          <div className="text-[10px] text-blue-300 font-semibold">{t('superConsole.brandSub')}</div>
        </div>
        <button type="button" onClick={() => setMenuOpen(false)} className="ml-auto md:hidden p-1.5 rounded-lg hover:bg-white/10" aria-label={t('superConsole.closeMenu')}>
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-3 flex-1 overflow-y-auto">
        <NavList />
        {/* The public site and blog (on www, not this admin address) */}
        <div className="mt-4 pt-3 border-t border-white/10 space-y-1">
          {[['', 'superConsole.openWebsite'], ['blog', 'superConsole.openBlog']].map(([path, label]) => (
            <a
              key={label}
              href={`${publicSiteUrl()}${path}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1">{t(label)}</span>
            </a>
          ))}
        </div>
      </div>
      <div className="p-3 border-t border-white/10 space-y-2">
        <div className="px-2">
          <div className="text-xs font-bold truncate">{user?.name}</div>
          <div className="text-[10px] text-slate-400 truncate">{user?.email}</div>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={onChangePin}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-bold text-slate-200"
          >
            <KeyRound className="w-3.5 h-3.5" /> {t('superConsole.changePassword')}
          </button>
          <button
            type="button"
            onClick={logout}
            className="px-3 py-2 rounded-lg bg-white/5 hover:bg-rose-600 text-slate-200 hover:text-white"
            title={t('superConsole.logout')}
            aria-label={t('superConsole.logout')}
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-slate-100 flex antialiased">
      {/* Sidebar: fixed on desktop, drawer on mobile */}
      <div className={`fixed inset-y-0 left-0 z-40 md:sticky md:top-0 md:h-screen transition-transform duration-200 ${
        menuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
      }`}>
        {sidebar}
      </div>
      {menuOpen && <div className="fixed inset-0 z-30 bg-black/60 md:hidden" onClick={() => setMenuOpen(false)} />}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 flex items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <button type="button" onClick={() => setMenuOpen(true)} className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100" aria-label={t('superConsole.openMenu')}>
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-bold text-slate-900 text-base sm:text-lg truncate">{t(current.label)}</h1>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-100 px-2 py-1.5 rounded-xl border border-slate-200">
              <Languages className="w-3.5 h-3.5 text-slate-500 mr-1" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
                aria-label={t('app.selectLanguage')}
              >
                {SUPPORTED_LANGUAGES.map(lang => (
                  <option key={lang.code} value={lang.code}>{lang.nativeName}</option>
                ))}
              </select>
            </div>
            <ColorModeToggle />
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-blue-500 text-white rounded-xl text-xs font-bold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t('superConsole.refresh')}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {renderSection()}
        </main>
      </div>
    </div>
  );
}

function Notice({ message }) {
  if (!message) return null;
  return (
    <div className={`p-4 rounded-lg flex items-center gap-3 text-sm font-medium ${
      message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
    }`}>
      {message.type === 'success' ? <CheckCircle className="w-5 h-5 flex-shrink-0" /> : <AlertTriangle className="w-5 h-5 flex-shrink-0" />}
      <span>{message.text}</span>
    </div>
  );
}

function KpiCard({ label, value, note, icon: Icon, tone = 'text-slate-900', onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left bg-white p-5 rounded-xl border border-slate-200 shadow-sm ${onClick ? 'hover:border-blue-300 hover:shadow-md transition-all' : ''}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-500">{label}</span>
        <Icon className="w-5 h-5 text-blue-600" />
      </div>
      <div className={`text-2xl font-bold mt-2 ${tone}`}>{value}</div>
      {note && <div className="text-xs text-slate-500 mt-1">{note}</div>}
    </Tag>
  );
}

function OverviewSection({ metrics, tenants, requests, recentLeads, goTo }) {
  const { t } = useLanguage();
  const activeSubs = metrics?.stateCounts
    ? (metrics.stateCounts.active || 0) + (metrics.stateCounts.grace || 0)
    : tenants.filter(tn => tn.status === 'active').length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard label={t('superAdmin.totalAgencies')} value={metrics?.totalAgencies ?? tenants.length} icon={Users} onClick={() => goTo('agencies')} />
        <KpiCard label={t('superAdmin.activeSubscriptions')} value={activeSubs} icon={CreditCard} tone="text-emerald-600" note={t('superConsole.paidPlansNote')} />
        <KpiCard
          label={t('superAdmin.estimatedArr')}
          value={`₹${Math.round((Number(metrics?.estimatedMrr) || 0) * 12).toLocaleString('en-IN')}`}
          icon={ArrowUpRight}
          note={metrics ? t('superAdmin.planMix', {
            trial: metrics.trialCount || 0,
            grace: metrics.expiringCount || 0,
            free: metrics.planCounts?.Free || 0
          }) : null}
        />
        <KpiCard label={t('superAdmin.pendingRequests')} value={metrics?.pendingCount ?? requests.length} icon={Clock} tone="text-amber-600" onClick={() => goTo('requests')} />
        <KpiCard label={t('superConsole.newEnquiries')} value={metrics?.newLeadsCount ?? 0} icon={Mail} tone="text-sky-600" onClick={() => goTo('enquiries')} />
        <KpiCard label={t('superConsole.pinRequests')} value={metrics?.pinRequestCount ?? 0} icon={KeyRound} tone="text-rose-600" onClick={() => goTo('users')} />
        <KpiCard
          label={t('superConsole.followupsDue')}
          value={metrics?.followupCount ?? 0}
          icon={BellRing}
          tone="text-amber-600"
          note={t('superConsole.followupsNote', { total: metrics?.followupTotal ?? 0 })}
          onClick={() => goTo('followups')}
        />
      </div>

      {metrics?.planCounts && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <h2 className="text-sm font-bold text-slate-900 mb-3">{t('superConsole.agenciesByPlan')}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {['Free', 'Starter', 'Pro', 'Enterprise'].map(p => (
              <div key={p} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-bold text-slate-500">{t(`plans.${p.toLowerCase()}`)}</div>
                <div className="text-xl font-bold text-slate-900">{metrics.planCounts[p] || 0}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">{t('superConsole.latestEnquiries')}</h2>
          <button type="button" onClick={() => goTo('enquiries')} className="text-xs font-bold text-blue-600 hover:underline inline-flex items-center gap-0.5">
            {t('superConsole.viewAll')} <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {recentLeads.length === 0 ? (
          <div className="p-6 text-center text-slate-400 text-sm">{t('enquiries.empty')}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentLeads.map(l => (
              <button key={l.id} type="button" onClick={() => goTo('enquiries')} className="w-full text-left px-5 py-3 hover:bg-slate-50 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">{l.name}</div>
                  <div className="text-xs text-slate-500 truncate">{l.message || l.mandi_name || l.phone}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] font-bold text-slate-600">{t(`enquiries.status_${l.status || 'New'}`)}</div>
                  <div className="text-[10px] text-slate-400">{formatDateTime(l.created_at)}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AgenciesSection({ tenants, loading, reload }) {
  const { t } = useLanguage();
  const { startImpersonation } = useTenant();
  const [searchTerm, setSearchTerm] = useState('');
  const [message, setMessage] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const act = async (fn, successText, errorKey) => {
    setActionLoading(true);
    setMessage(null);
    try {
      await fn();
      setMessage({ type: 'success', text: successText });
      reload();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t(errorKey) });
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdatePlan = (tenantId, newPlan) => act(
    () => api.updateTenantSubscription(tenantId, { plan: newPlan }),
    t('superAdmin.updatedSubscriptionPlan', { newPlan: newPlan.toUpperCase() }),
    'errors.updatePlan'
  );

  const handleExtendValidity = (tenantId, days) => act(
    () => api.extendSubscription(tenantId, days),
    t('superAdmin.extendedSubscriptionValidityDays', { days }),
    'errors.extendSubscription'
  );

  const handleToggleStatus = (tenantId, currentStatus) => {
    const newStatus = currentStatus === 'active' ? 'suspended' : 'active';
    return act(
      () => api.toggleTenantStatus(tenantId, newStatus),
      t('superAdmin.tenantStatusSet', { newStatus: newStatus.toUpperCase() }),
      'errors.updateStatus'
    );
  };

  // Extras over the plan, for one agency: 'plan' | 'on' | 'off'
  const [extrasOpen, setExtrasOpen] = useState(null);
  const handleSetExtra = (tenant, key, value) => act(
    () => api.setTenantExtras(tenant.id, { [key]: value }),
    t('superAdmin.extrasSaved', { firm: tenant.name || tenant.firm_name }),
    'errors.saveExtras'
  );

  const handleAuditImpersonate = async (tenant) => {
    try {
      await startImpersonation(tenant.id);
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.impersonate') });
    }
  };

  const term = searchTerm.toLowerCase();
  const filteredTenants = tenants.filter(tn =>
    tn.name?.toLowerCase().includes(term) ||
    tn.apmc_license?.toLowerCase().includes(term) ||
    tn.subdomain?.toLowerCase().includes(term)
  );

  return (
    <div className="space-y-4">
      <Notice message={message} />
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50">
          <div>
            <h2 className="text-base font-bold text-slate-900">{t('superAdmin.tenantAgenciesSubscriptionTiers')}</h2>
            <p className="text-xs text-slate-500">{t('superAdmin.configureTierAccessExtendLicensing')}</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('superAdmin.searchAgencyNameLicense')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">{t('superAdmin.agencyFirmName')}</th>
                <th className="py-3 px-4">{t('superAdmin.apmcLicense')}</th>
                <th className="py-3 px-4">{t('superAdmin.subscriptionPlan')}</th>
                <th className="py-3 px-4">{t('superAdmin.validityExpiry')}</th>
                <th className="py-3 px-4">{t('superAdmin.extrasCol')}</th>
                <th className="py-3 px-4 text-center">{t('common.status')}</th>
                <th className="py-3 px-4 text-right">{t('superAdmin.adminActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="7" className="text-center py-8 text-slate-400">{t('superAdmin.loadingTenants')}</td></tr>
              ) : filteredTenants.length === 0 ? (
                <tr><td colSpan="7" className="text-center py-8 text-slate-400">{t('superAdmin.noTenantsFound')}</td></tr>
              ) : (
                filteredTenants.map((tenant) => {
                  const isActive = tenant.status === 'active';
                  const expiryDate = tenant.valid_until ? new Date(tenant.valid_until).toLocaleDateString('en-IN') : t('superAdmin.lifetime');
                  const overrides = parseExtras(tenant.feature_overrides);
                  const allowedCount = EXTRA_KEYS.filter(key => tenant.extras_allowed?.[key]).length;
                  const showExtras = extrasOpen === tenant.id;
                  return (
                    <React.Fragment key={tenant.id}>
                    <tr className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{tenant.name || tenant.firm_name}</div>
                        <div className="text-xs text-slate-400">{t('superAdmin.id')} {tenant.id}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{tenant.apmc_license || tenant.apmc_license_no || '—'}</td>
                      <td className="py-3 px-4">
                        <select
                          value={tenant.plan_state?.plan || 'Free'}
                          onChange={(e) => handleUpdatePlan(tenant.id, e.target.value)}
                          disabled={actionLoading}
                          className="px-2 py-1 text-xs font-bold rounded-lg border border-blue-200 bg-blue-50 text-blue-900 outline-none focus:ring-2 focus:ring-emerald-500"
                        >
                          {['Free', 'Starter', 'Pro', 'Enterprise'].map(p => (
                            <option key={p} value={p}>{t(`plans.${p.toLowerCase()}`)}</option>
                          ))}
                        </select>
                        {tenant.plan_state && !['active', 'free'].includes(tenant.plan_state.state) && (
                          <div className={`mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            tenant.plan_state.state === 'trial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {t(`planState.${tenant.plan_state.state}`)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-800">{expiryDate}</div>
                        <div className="flex gap-1 mt-1">
                          <button
                            onClick={() => handleExtendValidity(tenant.id, 30)}
                            disabled={actionLoading}
                            className="px-1.5 py-0.5 bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded text-[10px] font-bold transition-colors"
                            title={t('superAdmin.add30Days')}
                          >
                            {t('superAdmin.plus30Days')}
                          </button>
                          <button
                            onClick={() => handleExtendValidity(tenant.id, 365)}
                            disabled={actionLoading}
                            className="px-1.5 py-0.5 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-600 text-slate-600 rounded text-[10px] font-bold transition-colors"
                            title={t('superAdmin.add1Year')}
                          >
                            {t('superAdmin.plus1Year')}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs text-slate-800">{t('superAdmin.extrasAllowedCount', { n: allowedCount, total: EXTRA_KEYS.length })}</div>
                        <button
                          type="button"
                          onClick={() => setExtrasOpen(showExtras ? null : tenant.id)}
                          aria-expanded={showExtras}
                          className="mt-1 px-1.5 py-0.5 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 rounded text-[10px] font-bold transition-colors cursor-pointer"
                        >
                          {showExtras ? t('common.close') : t('superAdmin.extrasChange')}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleToggleStatus(tenant.id, tenant.status)}
                          disabled={actionLoading}
                          className={`px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-rose-100 hover:text-rose-800'
                              : 'bg-rose-100 text-rose-800 hover:bg-emerald-100 hover:text-emerald-800'
                          }`}
                          title={t('superAdmin.clickToggleActiveSuspend')}
                        >
                          {isActive ? t('common.active') : t('superAdmin.suspended')}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          data-testid="audit-tenant-btn"
                          onClick={() => handleAuditImpersonate(tenant)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer"
                          title={t('superAdmin.auditImpersonateViewOnlyMode')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t('superAdmin.auditView')}</span>
                        </button>
                      </td>
                    </tr>
                    {showExtras && (
                      <tr className="bg-slate-50">
                        <td colSpan="7" className="px-4 py-3">
                          <p className="text-[11px] text-slate-500 mb-2">{t('superAdmin.extrasHelp')}</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                            {EXTRA_KEYS.map(key => (
                              <label key={key} className="block text-xs">
                                <span className="font-semibold text-slate-700 block mb-1">
                                  {t(`superAdmin.extra_${key}`)}
                                  <span className={`ml-1.5 font-normal ${tenant.extras_allowed?.[key] ? 'text-emerald-700' : 'text-slate-400'}`}>
                                    {tenant.extras_allowed?.[key] ? t('superAdmin.extraAllowed') : t('superAdmin.extraLocked')}
                                  </span>
                                </span>
                                <select
                                  value={overrides[key] || 'plan'}
                                  onChange={(e) => handleSetExtra(tenant, key, e.target.value)}
                                  disabled={actionLoading}
                                  className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                                >
                                  <option value="plan">{t('superAdmin.extrasPlan')}</option>
                                  <option value="on">{t('superAdmin.extrasOn')}</option>
                                  <option value="off">{t('superAdmin.extrasOff')}</option>
                                </select>
                              </label>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function RequestsSection({ requests, reload }) {
  const { t } = useLanguage();
  const [message, setMessage] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const handleRequestAction = async (requestId, status) => {
    setActionLoading(true);
    setMessage(null);
    try {
      const res = await api.resolveAdminRequest(requestId, status);
      // Approval returns the new agency's temporary PIN: show it once
      setMessage({ type: 'success', text: res?.message || t('superAdmin.accessRequest', { status }) });
      reload();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.resolveRequest') });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <Notice message={message} />
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">{t('superAdmin.pendingAgencyRegistrationRequests')}</h2>
            <p className="text-xs text-slate-500">{t('superAdmin.selfServeCommissionAgentOnboarding')}</p>
          </div>
          <span className="px-2 py-1 bg-amber-100 text-amber-800 rounded-full text-xs font-bold">
            {requests.length} {t('superAdmin.requests')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-700 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">{t('superAdmin.applicantName')}</th>
                <th className="py-3 px-4">{t('superAdmin.firmAgency')}</th>
                <th className="py-3 px-4">{t('superAdmin.apmcLicense')}</th>
                <th className="py-3 px-4">{t('superAdmin.tier')}</th>
                <th className="py-3 px-4 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <tr><td colSpan="5" className="text-center py-6 text-slate-400">{t('superAdmin.noPendingAccessRequests')}</td></tr>
              ) : (
                requests.map(r => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{r.full_name || r.proprietor}</div>
                      <div className="text-xs text-slate-400">{[r.email, r.phone].filter(Boolean).join(' • ')}</div>
                    </td>
                    <td className="py-3 px-4 font-semibold">{r.firm_name}</td>
                    <td className="py-3 px-4 font-mono text-xs">{r.license_number || r.apmc_license_no || t('superAdmin.underProcess')}</td>
                    <td className="py-3 px-4">
                      <span className="capitalize px-2 py-0.5 rounded text-xs font-bold bg-blue-50 text-blue-700">
                        {t(`plans.${String(r.requested_plan || 'monthly').toLowerCase()}`)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        onClick={() => handleRequestAction(r.id, 'approved')}
                        disabled={actionLoading}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold"
                      >
                        {t('superAdmin.approve')}
                      </button>
                      <button
                        onClick={() => handleRequestAction(r.id, 'rejected')}
                        disabled={actionLoading}
                        className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold"
                      >
                        {t('superAdmin.reject')}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
