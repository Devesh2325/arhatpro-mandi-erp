import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { API } from '../api';

const AuthContext = createContext(null);

// Checking the saved sign-in: tries, and the waits between them (a cold server can take a while)
const RESTORE_ATTEMPTS = 4;
const RESTORE_DELAYS_MS = [1500, 3000, 5000];
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isImpersonating, setIsImpersonating] = useState(false);
  const [auditedFirmName, setAuditedFirmName] = useState('');

  // 'offline': a saved sign-in could not be checked (server busy / no internet). The sign-in is kept.
  const [sessionError, setSessionError] = useState(false);

  // Checks the saved sign-in on start (and on "Try again"). Only a clear "not signed in" answer
  // (401 / 403) signs out; a busy server or a network error is retried, then shown with a retry button.
  const restoreSession = useCallback(async () => {
    const token = localStorage.getItem('mandi_jwt_token');
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setSessionError(false);
    for (let attempt = 0; attempt < RESTORE_ATTEMPTS; attempt++) {
      try {
        const data = await API.getMe();
        if (data && data.user) {
          setUser(data.user);
          setIsImpersonating(data.isImpersonating || false);
          if (data.tenant) setAuditedFirmName(data.tenant.firm_name);
        } else {
          logout();
        }
        setLoading(false);
        return;
      } catch (err) {
        if (err && (err.status === 401 || err.status === 403)) {
          logout();
          setLoading(false);
          return;
        }
        if (attempt < RESTORE_ATTEMPTS - 1) await wait(RESTORE_DELAYS_MS[attempt] || 4000);
      }
    }
    setSessionError(true);
    setLoading(false);
  }, []);

  useEffect(() => { restoreSession(); }, [restoreSession]);

  const login = async (identifier, pinOrPassword, adminLogin = false) => {
    const data = await API.login(identifier, pinOrPassword, adminLogin);
    localStorage.setItem('mandi_jwt_token', data.token);
    setUser(data.user);
    setIsImpersonating(false);
    setAuditedFirmName('');
    return data;
  };

  const signup = async (formData) => {
    const data = await API.signup(formData);
    localStorage.setItem('mandi_jwt_token', data.token);
    setUser(data.user);
    setIsImpersonating(false);
    setAuditedFirmName('');
    return data;
  };

  // Merge changes into the signed-in user (e.g. mustChangePin cleared after a new PIN)
  const updateUser = (patch) => setUser(prev => (prev ? { ...prev, ...patch } : prev));

  const logout = () => {
    localStorage.removeItem('mandi_jwt_token');
    setSessionError(false);
    setUser(null);
    setIsImpersonating(false);
    setAuditedFirmName('');
  };

  const startImpersonation = async (targetTenantId) => {
    const res = await API.startImpersonation(targetTenantId);
    localStorage.setItem('mandi_jwt_token', res.token);
    setIsImpersonating(true);
    setAuditedFirmName(res.targetTenant?.firm_name || '');
    return res;
  };

  const stopImpersonation = async () => {
    const res = await API.stopImpersonation();
    localStorage.setItem('mandi_jwt_token', res.token);
    setIsImpersonating(false);
    setAuditedFirmName('');
    return res;
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user,
      loading,
      sessionError,
      retrySession: restoreSession,
      isImpersonating,
      auditedFirmName,
      login,
      signup,
      logout,
      updateUser,
      startImpersonation,
      stopImpersonation
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    return {
      user: null,
      isAuthenticated: false,
      loading: false,
      sessionError: false,
      retrySession: async () => {},
      isImpersonating: false,
      auditedFirmName: '',
      login: async () => {},
      signup: async () => {},
      logout: () => {},
      updateUser: () => {},
      startImpersonation: async () => {},
      stopImpersonation: async () => {}
    };
  }
  return context;
}
