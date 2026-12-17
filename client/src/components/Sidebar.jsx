import React from 'react';
import { useAuth } from '../context/AuthContext';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import FirmLogo from './FirmLogo';
import {
  LayoutDashboard,
  Zap,
  Wallet,
  Tag,
  BookOpen,
  ClipboardCheck,
  FileText,
  Settings,
  LogOut,
  Crown,
  ChevronRight,
  ChevronsUpDown,
  Eye,
  Search
} from 'lucide-react';

// The menu follows the day's work: what came in, what was sold, whom to pay, who owes, cash.
// `also` lists other screen ids that belong to the same menu item. App.jsx uses the labels as page titles.
export const MENU_GROUPS = [
  {
    id: 'daily',
    labelKey: 'sidebar.groupDaily',
    items: [
      { id: 'dashboard', labelKey: 'menu.today', icon: LayoutDashboard, shortcut: 'F1' },
      { id: 'quick-trade', also: ['arrivals'], labelKey: 'menu.newEntry', icon: Zap, shortcut: 'F2' },
      { id: 'sales', labelKey: 'menu.salesStock', icon: Tag, shortcut: 'F4' }
    ]
  },
  {
    id: 'accounts',
    labelKey: 'sidebar.groupAccounts',
    items: [
      { id: 'kisan-patti', labelKey: 'menu.kisanHisaab', icon: ClipboardCheck, shortcut: 'F7' },
      { id: 'bahi-khata', labelKey: 'menu.udhaar', icon: BookOpen, shortcut: 'F5' },
      { id: 'rokad', labelKey: 'menu.rokad', icon: Wallet, shortcut: 'F8' },
      { id: 'reports', labelKey: 'menu.reports', icon: FileText, shortcut: 'F6' }
    ]
  }
];
const SETTINGS_ITEM = { id: 'settings', labelKey: 'common.settings', icon: Settings, shortcut: 'F9' };

// Menu item for a screen id (also screens that share an item, e.g. arrivals → New Entry)
export const menuItemFor = (tab) =>
  [...MENU_GROUPS.flatMap(g => g.items), SETTINGS_ITEM].find(i => i.id === tab || (i.also || []).includes(tab)) || null;

// "Ramesh Kumar" → "RK"
const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
  .map(w => Array.from(w)[0]).join('').toUpperCase() || '?';

function NavItem({ item, active, onSelect, t }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      data-tab={item.id}
      onClick={() => onSelect(item.id)}
      aria-current={active ? 'page' : undefined}
      className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-semibold text-left transition-colors cursor-pointer ${
        active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      {active && <span className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-emerald-600" aria-hidden="true" />}
      <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-emerald-700' : 'text-slate-400 group-hover:text-slate-600'}`} />
      <span className="flex-1 truncate">{t(item.labelKey)}</span>
      <kbd className={`hidden md:inline text-[10px] font-mono font-medium leading-4 px-1 rounded border ${
        active ? 'border-emerald-200 text-emerald-700' : 'border-slate-200 text-slate-400'
      }`}>
        {item.shortcut}
      </kbd>
    </button>
  );
}

export default function Sidebar({ activeTab, setActiveTab, onSearch }) {
  const { user, isImpersonating, logout } = useAuth();
  const { tenants, activeTenant, currentTenant, switchTenant } = useTenant();
  const { t } = useLanguage();
  const tenant = currentTenant || activeTenant;

  const isActive = (item) => activeTab === item.id || (item.also || []).includes(activeTab);

  // Plan: name and one line about where it stands
  const st = tenant?.plan_state || null;
  const plan = st?.effectivePlan || tenant?.plan || 'Free';
  const planName = t(`plans.${plan.toLowerCase()}`) + (st?.state === 'trial' ? ` · ${t('plans.trial')}` : '');
  let planLine = t('sidebar.planActive');
  let planWarn = false;
  if (st?.state === 'trial' || (st?.state === 'active' && st.daysLeft != null && st.daysLeft <= 15)) {
    planLine = st.daysLeft > 0 ? t('sidebar.planDaysLeft', { days: st.daysLeft }) : t('sidebar.planLastDay');
    planWarn = st.daysLeft <= 3;
  } else if (st?.state === 'grace') {
    planLine = t('sidebar.planGrace', { days: st.graceDaysLeft ?? 0 });
    planWarn = true;
  } else if (st?.state === 'trial_ended' || st?.state === 'expired') {
    planLine = t('sidebar.planEnded');
    planWarn = true;
  } else if (plan === 'Free') {
    planLine = t('sidebar.planFreeHint');
  }

  const openPlans = () => {
    sessionStorage.setItem('settings_active_subtab', 'PLANS');
    window.dispatchEvent(new CustomEvent('settings:subtab', { detail: 'PLANS' }));
    setActiveTab('settings');
  };

  return (
    <aside className="w-64 h-screen bg-white border-r border-slate-200 flex flex-col z-40 select-none no-print shrink-0">

      {/* Firm */}
      <div className="px-4 pt-4 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 overflow-hidden ring-1 ring-black/5"
            style={{ backgroundColor: 'var(--primary-dark, #0f172a)', color: '#ffffff' }}
          >
            <FirmLogo src={tenant?.logo_url} icon={tenant?.logo_icon} alt={t('sidebar.firmLogo')} className="w-full h-full object-contain p-0.5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 text-sm leading-tight truncate" title={tenant?.firm_name || ''}>
              {tenant?.firm_name || t('sidebar.loadingFirm')}
            </div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5">
              {[tenant?.shop_no, tenant?.mandi_name].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>

        {/* Agency switcher: only when the user has more than one agency */}
        {tenants.length > 1 && (
          <label className="mt-3 relative block">
            <span className="sr-only">{t('sidebar.switchAgency')}</span>
            <select
              data-agency-switcher
              value={tenant?.id || ''}
              onChange={(e) => switchTenant(e.target.value)}
              className="w-full appearance-none text-xs font-semibold bg-slate-50 border border-slate-200 text-slate-700 py-2 pl-3 pr-8 rounded-lg hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
              title={t('sidebar.switchAgency')}
            >
              {tenants.map(item => (
                <option key={item.id} value={item.id}>
                  {item.firm_name}{item.shop_no ? ` (${item.shop_no})` : ''}
                </option>
              ))}
            </select>
            <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </label>
        )}

        {/* Phones: quick search lives here (no room in the top bar) */}
        {onSearch && (
          <button
            type="button"
            data-sidebar-search
            onClick={onSearch}
            className="sm:hidden mt-3 w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500 cursor-pointer"
          >
            <Search className="w-4 h-4 shrink-0" />
            <span>{t('search.placeholder')}</span>
          </button>
        )}
      </div>

      {/* Menu */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5" aria-label={t('sidebar.mainMenu')}>
        {MENU_GROUPS.map(group => (
          <div key={group.id}>
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t(group.labelKey)}
            </div>
            <div className="space-y-0.5">
              {group.items.map(item => (
                <NavItem key={item.id} item={item} active={isActive(item)} onSelect={setActiveTab} t={t} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Settings, plan and the signed-in user */}
      <div className="px-3 pt-2 pb-3 border-t border-slate-100 space-y-2 shrink-0">
        <NavItem item={SETTINGS_ITEM} active={isActive(SETTINGS_ITEM)} onSelect={setActiveTab} t={t} />

        {tenant && (
          <button
            type="button"
            data-sidebar-plan
            onClick={openPlans}
            title={t('sidebar.viewPlans')}
            className="w-full flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/60 transition-colors text-left cursor-pointer"
          >
            <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${planWarn ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
              <Crown className="w-4 h-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-slate-800 truncate">{planName}</span>
              <span className={`block text-[11px] truncate ${planWarn ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>{planLine}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}

        <div className="flex items-center gap-2.5 px-1 pt-1">
          <span className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
            isImpersonating ? 'bg-amber-100 text-amber-800' : 'bg-slate-800 text-white'
          }`}>
            {isImpersonating ? <Eye className="w-4 h-4" /> : initials(user?.name)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-800 truncate leading-tight">
              {isImpersonating ? t('sidebar.auditing', { name: user?.name }) : user?.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {isImpersonating ? t('sidebar.viewOnlyAudit') : t(`common.role_${user?.role || 'munshi'}`)}
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            title={t('common.logout')}
            aria-label={t('common.logout')}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
