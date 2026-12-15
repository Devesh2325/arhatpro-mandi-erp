import React, { useState, useEffect, useCallback } from 'react';
import { KeyRound, Search, RefreshCw, Bell, X } from 'lucide-react';
import { api } from '../api';
import { useLanguage } from '../context/LanguageContext';
import ResetPinModal from './ResetPinModal';

// Super Admin: "Users & passwords". Forgot-PIN requests from the login screen, and every login on the
// platform with a button to set / reset its PIN. PINs are never listed: a new one is shown once on reset.
export default function SuperAdminUsers() {
  const { t } = useLanguage();
  const [users, setUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [target, setTarget] = useState(null);

  const load = useCallback(async (q = '') => {
    setLoading(true);
    setError('');
    try {
      const [userList, requestList] = await Promise.all([api.getAdminUsers(q), api.getResetRequests()]);
      setUsers(Array.isArray(userList) ? userList : []);
      setRequests(Array.isArray(requestList) ? requestList : []);
    } catch (err) {
      setError(err.message || t('superAdminUsers.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  // First load, then search on the server a moment after typing stops
  useEffect(() => {
    const timer = setTimeout(() => load(search.trim()), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [search, load]);

  const dismiss = async (id) => {
    try {
      await api.dismissResetRequest(id);
      setRequests(prev => prev.filter(r => r.id !== id));
    } catch (err) {
      setError(err.message || t('superAdminUsers.loadFailed'));
    }
  };

  const openReset = (row) => setTarget({
    id: row.user_id || row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    role: row.role,
    firm_name: row.firm_name
  });

  const roleLabel = (role) => t(`common.role_${role || 'munshi'}`);

  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gray-50">
        <div>
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600" /> {t('superAdminUsers.title')}
          </h2>
          <p className="text-xs text-gray-500">{t('superAdminUsers.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('superAdminUsers.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => load(search.trim())}
            className="p-2 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 text-gray-600"
            title={t('superAdminUsers.refresh')}
            aria-label={t('superAdminUsers.refresh')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <div className="m-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">{error}</div>}

      {/* Forgot-PIN requests */}
      {requests.length > 0 && (
        <div className="p-4 border-b border-amber-200 bg-amber-50/60 space-y-2">
          <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5" /> {t('superAdminUsers.requestsTitle', { count: requests.length })}
          </h3>
          {requests.map(r => (
            <div key={r.id} className="bg-white border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-gray-900">
                  {r.name} <span className="font-normal text-gray-500">· {roleLabel(r.role)}{r.firm_name ? ` · ${r.firm_name}` : ''}</span>
                </div>
                <div className="text-gray-500 font-mono">{[r.phone, r.email].filter(Boolean).join(' · ')}</div>
                {r.note && <div className="text-gray-700 mt-1 italic break-words">“{r.note}”</div>}
                <div className="text-[10px] text-gray-400 mt-0.5">{String(r.created_at || '').slice(0, 16).replace('T', ' ')}</div>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openReset(r)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1"
                >
                  <KeyRound className="w-3.5 h-3.5" /> {t('superAdminUsers.resetPin')}
                </button>
                <button
                  type="button"
                  onClick={() => dismiss(r.id)}
                  className="px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> {t('superAdminUsers.dismiss')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* All logins */}
      <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 text-gray-500 uppercase tracking-wider text-[10px] sticky top-0">
            <tr>
              <th className="text-left px-4 py-2">{t('superAdminUsers.colUser')}</th>
              <th className="text-left px-4 py-2">{t('superAdminUsers.colLogin')}</th>
              <th className="text-left px-4 py-2">{t('superAdminUsers.colAgency')}</th>
              <th className="text-left px-4 py-2">{t('superAdminUsers.colStatus')}</th>
              <th className="text-right px-4 py-2">{t('superAdminUsers.colAction')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users.map(u => (
              <tr key={u.id} className="hover:bg-gray-50">
                <td className="px-4 py-2.5">
                  <div className="font-bold text-gray-900">{u.name}</div>
                  <div className="text-[10px] text-gray-500">{roleLabel(u.role)}</div>
                </td>
                <td className="px-4 py-2.5 font-mono text-gray-700">
                  <div>{u.phone}</div>
                  <div className="text-[10px] text-gray-500">{u.email}</div>
                </td>
                <td className="px-4 py-2.5 text-gray-700">{u.firm_name || '—'}</td>
                <td className="px-4 py-2.5 space-x-1">
                  {u.pending_requests > 0 && (
                    <span className="inline-block px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">{t('superAdminUsers.badgeRequested')}</span>
                  )}
                  {u.must_change_pin === 1 && (
                    <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[10px]">{t('superAdminUsers.badgeTempPin')}</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => openReset(u)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-indigo-300 hover:bg-indigo-50 text-indigo-700 font-bold inline-flex items-center gap-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> {t('superAdminUsers.setPin')}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && users.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-400">{t('superAdminUsers.noUsers')}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {target && (
        <ResetPinModal
          target={target}
          onReset={(data) => api.adminResetPassword(target.id, data)}
          onClose={() => setTarget(null)}
          onDone={() => load(search.trim())}
        />
      )}
    </div>
  );
}
