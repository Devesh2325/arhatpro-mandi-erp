import React from 'react';
import { useAuth } from '../context/AuthContext';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import { 
  LayoutDashboard,
  Zap, 
  Truck, 
  Tag, 
  BookOpen,
  ClipboardCheck,
  FileText,
  Settings, 
  ShieldAlert, 
  LogOut 
} from 'lucide-react';

export default function Sidebar({ activeTab, setActiveTab }) {
  const { user, isImpersonating, logout } = useAuth();
  const { tenants, activeTenant, currentTenant, switchTenant, workspaceConfig, workspaceTitle, setIsOnboardingModalOpen } = useTenant();
  const { t } = useLanguage();
  const tenant = currentTenant || activeTenant;

  // The plan the agency is on now (Free once a trial or a paid plan's grace days are over)
  const subPlan = tenant?.plan_state?.effectivePlan || tenant?.plan || 'Free';
  const subStatus = tenant?.sub_status || 'Active';

  const planStyles = {
    Free: 'bg-slate-100 text-slate-700 border-slate-200',
    Starter: 'bg-blue-100 text-blue-900 border-blue-200',
    Pro: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    Monthly: 'bg-blue-100 text-blue-900 border-blue-200',
    Yearly: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    Enterprise: 'bg-purple-100 text-purple-900 border-purple-200'
  };

  const navItems = [
    { id: 'dashboard', label: t('common.dashboard'), icon: LayoutDashboard, shortcut: 'F1' },
    { id: 'quick-trade', label: t('common.quick_trade'), icon: Zap, shortcut: 'F2' },
    { id: 'arrivals', label: t('common.arrivals'), icon: Truck, shortcut: 'F3' },
    { id: 'sales', label: t('common.sales'), icon: Tag, shortcut: 'F4' },
    { id: 'bahi-khata', label: t('common.bahi_khata'), icon: BookOpen, shortcut: 'F5' },
    { id: 'kisan-patti', label: t('common.kisan_patti'), icon: ClipboardCheck, shortcut: 'F7' },
    { id: 'reports', label: t('common.reports'), icon: FileText, shortcut: 'F6' },
    { id: 'settings', label: t('common.settings'), icon: Settings, shortcut: 'F9' }
  ];

  const userAvatars = {
    super_admin: '👑',
    shop_admin: '🏢',
    munshi: '👤',
    accountant: '💰'
  };

  return (
    <aside className="w-64 bg-white border-r border-slate-200 flex flex-col justify-between sticky top-0 h-screen z-40 select-none no-print shrink-0 overflow-y-auto">
      
      {/* Top Section: Firm Card & Navigation */}
      <div className="p-4 space-y-4">
        
        {/* Agency Identity & Switcher */}
        <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div 
              className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-xl shadow-xs shrink-0 overflow-hidden border border-slate-300/40"
              style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
            >
              {tenant?.logo_url ? (
                <img src={tenant.logo_url} alt={t('sidebar.firmLogo')} className="w-full h-full object-contain p-0.5" />
              ) : (
                <span>{tenant?.logo_icon || '🍎'}</span>
              )}
            </div>
            <div className="min-w-0">
              <h1 className="font-black text-slate-900 text-sm leading-tight truncate">
                {tenant?.firm_name || t('sidebar.loadingFirm')}
              </h1>
              <span className="text-[10px] text-slate-500 font-medium block truncate">
                {tenant?.shop_no} • {tenant?.mandi_name}
              </span>
            </div>
          </div>

          {/* Subscription Badge & Switcher */}
          <div className="pt-2 border-t border-slate-200 flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-[10px]">
              <span className="font-bold text-slate-400 uppercase tracking-wide">{t('common.agency_switcher')}</span>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem('settings_active_subtab', 'PLANS');
                  setActiveTab('settings');
                }}
                className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide border cursor-pointer hover:shadow-xs hover:scale-105 transition-all flex items-center gap-1 ${planStyles[subPlan] || 'bg-slate-100 text-slate-700'}`}
                title={t('sidebar.clickUpgradeSubscription')}
              >
                <span>⭐ {t(`plans.${subPlan.toLowerCase()}`).toUpperCase()}</span>
                <span className="text-[8px] bg-black/10 px-1 rounded uppercase font-mono">{t('sidebar.buyPlan')} ↗</span>
              </button>
            </div>
            
            <select
              value={tenant?.id || ''}
              onChange={(e) => switchTenant(e.target.value)}
              disabled={tenants.length <= 1}
              className="w-full text-xs font-bold bg-white border border-slate-300 text-slate-700 py-1.5 px-2 rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--primary)] cursor-pointer disabled:bg-slate-100 disabled:cursor-not-allowed"
              title={tenants.length <= 1 ? t('common.single_agency') : t('common.agency_switcher')}
            >
              {tenants.map(item => (
                <option key={item.id} value={item.id}>
                  {item.logo_icon || '🏢'} {item.firm_name} ({item.shop_no})
                </option>
              ))}
            </select>

            {/* Business Type Badge */}
            <div className="pt-2 border-t border-slate-200">
              {user?.role === 'super_admin' ? (
                <button
                  type="button"
                  onClick={() => setIsOnboardingModalOpen(true)}
                  className="w-full flex items-center justify-between p-2 rounded-xl bg-emerald-50/80 hover:bg-emerald-100/80 border border-emerald-200 transition text-left cursor-pointer group"
                  title={t('sidebar.superAdminChangeMandiBusiness')}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">{workspaceConfig?.icon || '🏢'}</span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-800 truncate leading-tight">
                        {workspaceTitle}
                      </div>
                      <div className="text-[9px] text-emerald-700 font-semibold truncate">
                        {t('sidebar.workspaceSettings')}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] text-emerald-700 font-bold bg-white px-1.5 py-0.5 rounded border border-emerald-300 shadow-2xs group-hover:scale-105 transition-transform">
                    {t('sidebar.change')} ⚙️
                  </span>
                </button>
              ) : (
                <div
                  className="w-full flex items-center justify-between p-2 rounded-xl bg-slate-50 border border-slate-200 text-left"
                  title={workspaceTitle}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base">{workspaceConfig?.icon || '🏢'}</span>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-800 truncate leading-tight">
                        {workspaceTitle}
                      </div>
                      <div className="text-[9px] text-slate-500 font-medium truncate">
                        {t('sidebar.workspaceSettings')}
                      </div>
                    </div>
                  </div>
                  <span className="text-[9px] text-slate-500 bg-white px-1.5 py-0.5 rounded border border-slate-200 font-medium">
                    ✓ {t('sidebar.active')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Items */}
        <nav className="space-y-1 text-xs">
          <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider px-3 py-1">
            {t('common.operations')}
          </div>

          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                data-tab={item.id}
                onClick={() => setActiveTab(item.id)}
                style={isActive ? {
                  backgroundColor: 'var(--primary, #15803d)',
                  color: '#ffffff',
                  boxShadow: '0 4px 12px -2px rgba(0, 0, 0, 0.2)'
                } : {}}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-bold transition-all text-left cursor-pointer ${
                  isActive 
                    ? 'text-white' 
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                <span className="flex-1">{item.label}</span>
                <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                  isActive ? 'bg-black/25 text-white' : 'opacity-60 bg-slate-200/50 text-slate-600'
                }`}>
                  {item.shortcut}
                </span>
              </button>
            );
          })}

          {/* Super Admin Console Button (Only for Platform Owner) */}
          {user?.role === 'super_admin' && (
            <div className="pt-3">
              <div className="text-[10px] font-black text-purple-400 uppercase tracking-wider px-3 py-1">
                {t('common.super_admin')}
              </div>
              <button
                onClick={() => setActiveTab('super-admin')}
                className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer ${
                  activeTab === 'super-admin'
                    ? 'bg-purple-900 text-white shadow-md'
                    : 'bg-purple-100 text-purple-900 hover:bg-purple-200'
                }`}
              >
                <ShieldAlert className="w-4 h-4 text-purple-600" />
                <span>{t('common.super_admin')}</span>
              </button>
            </div>
          )}
        </nav>
      </div>

      {/* Bottom Section: User Session Profile & Logout */}
      <div className="p-3 border-t border-slate-200 bg-slate-50/70 shrink-0">
        <div className="p-2 bg-white rounded-xl border border-slate-200 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xl shrink-0">
              {isImpersonating ? '👀' : (userAvatars[user?.role] || '👤')}
            </span>
            <div className="min-w-0">
              <span className="font-bold text-slate-800 text-xs block truncate leading-tight">
                {isImpersonating ? t('sidebar.auditing', { name: user?.name }) : user?.name}
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                {isImpersonating ? t('sidebar.viewOnlyAudit') : (user?.roleLabel || user?.role)}
              </span>
            </div>
          </div>
          <button
            onClick={logout}
            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            title={t('common.logout')}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

    </aside>
  );
}
