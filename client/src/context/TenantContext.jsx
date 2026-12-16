import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { API } from '../api';
import { useAuth } from './AuthContext';

const TenantContext = createContext(null);

// Display names live in i18n under themes.<id>.
export const THEME_PRESETS = [
  { id: 'emerald', value: '#15803d', dark: '#14532d', light: '#dcfce7' },
  { id: 'navy', value: '#1e3a8a', dark: '#172554', light: '#dbeafe' },
  { id: 'maroon', value: '#881337', dark: '#4c0519', light: '#ffe4e6' },
  { id: 'purple', value: '#6b21a8', dark: '#3b0764', light: '#f3e8ff' },
  { id: 'amber', value: '#b45309', dark: '#78350f', light: '#fef3c7' },
  { id: 'slate', value: '#334155', dark: '#0f172a', light: '#f1f5f9' }
];

// Screens of agencies made before the short sign-up form, by their saved business_type
// (only used when such an agency has no workspace_config). New agencies answer a few
// questions instead (components/FirstSetup.jsx). Display text lives in i18n under business.<id>.
export const BUSINESS_PRESETS = [
  {
    id: 'banana_store',
    icon: '🍌',
    config: {
      businessCategory: 'banana_store',
      icon: '🍌',
      showCrates: true,
      showChambers: true,
      showDriverFreight: true,
      showAgent: true,
      primaryFlow: 'quick-trade',
      defaultUnit: 'Banana Crate (15kg)'
    }
  },
  {
    id: 'cold_storage',
    icon: '❄️',
    config: {
      businessCategory: 'cold_storage',
      icon: '❄️',
      showCrates: true,
      showChambers: true,
      showDriverFreight: true,
      showAgent: false,
      primaryFlow: 'arrivals',
      defaultUnit: 'Sack (50kg)'
    }
  },
  {
    id: 'grain_mandi',
    icon: '🌾',
    config: {
      businessCategory: 'grain_mandi',
      icon: '🌾',
      showCrates: false,
      showChambers: false,
      showDriverFreight: true,
      showAgent: true,
      primaryFlow: 'quick-trade',
      defaultUnit: 'Quintal (100kg)'
    }
  },
  {
    id: 'fruit_vegetable',
    icon: '🍎',
    config: {
      businessCategory: 'fruit_vegetable',
      icon: '🍎',
      showCrates: true,
      showChambers: false,
      showDriverFreight: true,
      showAgent: true,
      primaryFlow: 'quick-trade',
      defaultUnit: 'Box (20kg)'
    }
  },
  {
    id: 'general_wholesale',
    icon: '📦',
    config: {
      businessCategory: 'general_wholesale',
      icon: '📦',
      showCrates: false,
      showChambers: false,
      showDriverFreight: false,
      showAgent: false,
      primaryFlow: 'quick-trade',
      defaultUnit: 'Pieces/Kg'
    }
  }
];

export function TenantProvider({ children }) {
  const { user, isImpersonating, startImpersonation: authStartImpersonation } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [activeTenant, setActiveTenant] = useState(null);
  const [loadingTenants, setLoadingTenants] = useState(false);

  const [currentTheme, setCurrentTheme] = useState(() => THEME_PRESETS[0]);

  const applyTheme = (themeKeyOrColor) => {
    const preset = THEME_PRESETS.find(p => p.id === themeKeyOrColor || p.value === themeKeyOrColor) || THEME_PRESETS[0];
    setCurrentTheme(preset);
    document.documentElement.style.setProperty('--primary', preset.value);
    document.documentElement.style.setProperty('--primary-dark', preset.dark);
    document.documentElement.style.setProperty('--primary-light', preset.light);
    document.documentElement.style.setProperty('--theme-primary', preset.value);
    document.documentElement.style.setProperty('--theme-active-bg', preset.value);
    document.documentElement.style.setProperty('--theme-accent', preset.value);
    document.documentElement.style.setProperty('--theme-light', preset.light);
    document.documentElement.style.setProperty('--theme-dark', preset.dark);
  };

  const loadTenants = async () => {
    if (!user) {
      setTenants([]);
      setActiveTenant(null);
      localStorage.removeItem('mandi_active_tenant_id');
      return;
    }

    try {
      setLoadingTenants(true);
      const res = await API.getTenants();
      const list = Array.isArray(res) ? res : (res?.tenants || []);
      setTenants(list);
      
      // Default to user's selected/assigned tenant, or first accessible tenant
      if (list.length > 0) {
        const savedTenantId = !isImpersonating ? localStorage.getItem('mandi_active_tenant_id') : null;
        const matched =
          (savedTenantId && list.find(t => t.id === savedTenantId)) ||
          list.find(t => t.id === user.tenantId) ||
          list[0];
        setActiveTenant(matched);
        if (!isImpersonating) {
          localStorage.setItem('mandi_active_tenant_id', matched.id);
        } else {
          localStorage.removeItem('mandi_active_tenant_id');
        }
        applyTheme(matched.theme_color || 'emerald');

      } else {
        setActiveTenant(null);
        localStorage.removeItem('mandi_active_tenant_id');
      }
    } catch (err) {
      console.error('Could not load tenants:', err);
    } finally {
      setLoadingTenants(false);
    }
  };

  useEffect(() => {
    loadTenants();
  }, [user, isImpersonating]);

  // Derived workspace config based on tenant settings
  const workspaceConfig = useMemo(() => {
    const defaultConfig = BUSINESS_PRESETS[3].config; // default Fruit & Veg
    if (!activeTenant) return defaultConfig;

    if (activeTenant.workspace_config) {
      try {
        const parsed = typeof activeTenant.workspace_config === 'string'
          ? JSON.parse(activeTenant.workspace_config)
          : activeTenant.workspace_config;
        return { ...defaultConfig, ...parsed };
      } catch (e) {
        console.warn('Failed to parse workspace_config:', e);
      }
    }

    // Fallback based on business_type (also alias 'general' -> 'general_wholesale')
    const normalizedType = activeTenant.business_type === 'general' ? 'general_wholesale' : activeTenant.business_type;
    const matchingPreset = BUSINESS_PRESETS.find(p => p.id === normalizedType);
    if (matchingPreset) return matchingPreset.config;

    return defaultConfig;
  }, [activeTenant]);

  const switchTenant = (tenantId) => {
    const target = tenants.find(t => t.id === tenantId);
    if (target) {
      localStorage.setItem('mandi_active_tenant_id', target.id);
      setActiveTenant(target);
      applyTheme(target.theme_color || 'emerald');
    }
  };

  const refreshTenant = async () => {
    if (!activeTenant) return;
    try {
      const updated = await API.getTenant(activeTenant.id);
      if (updated) {
        setActiveTenant(updated);
        applyTheme(updated.theme_color || 'emerald');
      }
    } catch (e) {
      console.error('Failed to refresh tenant:', e);
    }
  };

  // Put an agency the server just sent back (after setup / "My work") in place, without a reload
  const replaceTenant = (updated) => {
    if (!updated?.id) return;
    setTenants(prev => prev.map(item => (item.id === updated.id ? { ...item, ...updated } : item)));
    setActiveTenant(prev => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
  };

  const startImpersonation = async (targetTenantId) => {
    if (authStartImpersonation) {
      const res = await authStartImpersonation(targetTenantId);
      await loadTenants();
      return res;
    }
  };

  return (
    <TenantContext.Provider value={{
      tenants,
      activeTenant,
      currentTenant: activeTenant,
      workspaceConfig,
      loadingTenants,
      switchTenant,
      refreshTenant,
      replaceTenant,
      applyTheme,
      currentTheme,
      themeColors: THEME_PRESETS,
      businessPresets: BUSINESS_PRESETS,
      startImpersonation,
      loadTenants
    }}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) {
    return {
      tenants: [],
      activeTenant: null,
      currentTenant: null,
      workspaceConfig: BUSINESS_PRESETS[3].config,
      loadingTenants: false,
      switchTenant: () => {},
      refreshTenant: () => {},
      replaceTenant: () => {},
      applyTheme: () => {},
      currentTheme: THEME_PRESETS[0],
      themeColors: THEME_PRESETS,
      businessPresets: BUSINESS_PRESETS,
      startImpersonation: async () => {},
      loadTenants: async () => {}
    };
  }
  return context;
}
