import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { API } from '../api';
import { useAuth } from './AuthContext';

const TenantContext = createContext(null);

// The optional parts of the app (server/utils/extras.js): crates, chambers, driver freight, agent
export const EXTRA_KEYS = ['showCrates', 'showChambers', 'showDriverFreight', 'showAgent'];

// Screens of agencies made before the short sign-up form, by their saved business_type
// (only used when such an agency has no workspace_config). New agencies start with every extra
// off and switch them in Settings > My work. Display text lives in i18n under business.<id>.
export const BUSINESS_PRESETS = [
  {
    id: 'banana_store',
    config: {
      businessCategory: 'banana_store',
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
    config: {
      businessCategory: 'cold_storage',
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
    config: {
      businessCategory: 'grain_mandi',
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
    config: {
      businessCategory: 'fruit_vegetable',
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
    config: {
      businessCategory: 'general_wholesale',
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

  // One brand colour (green, index.css :root) for every agency; light / dark mode is per device
  // (utils/colorMode.js). The old per-agency theme_color is no longer used.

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

  // The owner's switches (Settings > My work), before the plan is applied
  const ownerConfig = useMemo(() => {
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

  // Which extras the agency may use (its plan, or the super admin's switch), from the server
  const extrasAllowed = activeTenant?.extras_allowed || null;

  // What the screens show: an extra is on only when the owner switched it on AND it is allowed
  const workspaceConfig = useMemo(() => {
    if (!extrasAllowed) return ownerConfig;
    const config = { ...ownerConfig };
    for (const key of EXTRA_KEYS) config[key] = ownerConfig[key] !== false && extrasAllowed[key] === true;
    return config;
  }, [ownerConfig, extrasAllowed]);

  const switchTenant = (tenantId) => {
    const target = tenants.find(t => t.id === tenantId);
    if (target) {
      localStorage.setItem('mandi_active_tenant_id', target.id);
      setActiveTenant(target);
    }
  };

  const refreshTenant = async () => {
    if (!activeTenant) return;
    try {
      const updated = await API.getTenant(activeTenant.id);
      if (updated) {
        setActiveTenant(updated);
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
      ownerConfig,
      extrasAllowed,
      loadingTenants,
      switchTenant,
      refreshTenant,
      replaceTenant,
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
      ownerConfig: BUSINESS_PRESETS[3].config,
      extrasAllowed: null,
      loadingTenants: false,
      switchTenant: () => {},
      refreshTenant: () => {},
      replaceTenant: () => {},
      businessPresets: BUSINESS_PRESETS,
      startImpersonation: async () => {},
      loadTenants: async () => {}
    };
  }
  return context;
}
