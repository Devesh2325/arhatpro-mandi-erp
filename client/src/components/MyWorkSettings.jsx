import React, { useEffect, useMemo, useState } from 'react';
import { API } from '../api';
import { useTenant, EXTRA_KEYS } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { CheckCircle, AlertCircle, Save, Lock } from 'lucide-react';

/*
 * Settings > My work: the extras (crates, chamber / cold storage, driver freight, agent).
 * Each is off for a new agency. The owner switches one on here when the agency may use it:
 * its plan includes it (Pro, Enterprise, the Pro trial), or the super admin switched it on.
 * A locked one shows an Unlock button that opens the plans. The question and its help
 * come from i18n setup.q_<key> / setup.h_<key>.
 */

// The super admin's per-agency setting: { showCrates: 'on' | 'off' }
function parseOverrides(raw) {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

const switchesFrom = (config) => Object.fromEntries(EXTRA_KEYS.map(key => [key, config?.[key] === true]));

const openPlans = () => {
  sessionStorage.setItem('settings_active_subtab', 'PLANS');
  window.dispatchEvent(new CustomEvent('settings:subtab', { detail: 'PLANS' }));
};

export default function MyWorkSettings() {
  const { activeTenant, workspaceConfig, extrasAllowed, replaceTenant } = useTenant();
  const { user, isImpersonating } = useAuth();
  const { t } = useLanguage();
  const canEdit = user?.role === 'shop_admin' && !isImpersonating;

  // What the screens show now (already limited to what is allowed)
  const saved = useMemo(() => switchesFrom(workspaceConfig), [workspaceConfig]);
  const [answers, setAnswers] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => { setAnswers(saved); }, [saved]);

  const overrides = parseOverrides(activeTenant?.feature_overrides);
  // An older server sends no extras_allowed: everything is allowed then
  const isAllowed = (key) => !extrasAllowed || extrasAllowed[key] === true;
  const changed = EXTRA_KEYS.some(key => isAllowed(key) && answers[key] !== saved[key]);

  const handleSave = async () => {
    if (!activeTenant) return;
    setSaving(true);
    setNotice(null);
    try {
      // Only the extras this agency may use; the others stay as they are
      const body = Object.fromEntries(EXTRA_KEYS.filter(isAllowed).map(key => [key, answers[key]]));
      const res = await API.setupTenant(activeTenant.id, body);
      if (res?.tenant) replaceTenant(res.tenant);
      setNotice({ type: 'success', text: t('setup.savedSettings') });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || t('setup.saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5 text-xs">
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-bold text-slate-900">{t('setup.myWorkTitle')}</h3>
        <p className="text-slate-500 text-[11px] mt-0.5">{t('setup.myWorkHelp')}</p>
      </div>

      {notice && (
        <div className={`p-3 rounded-xl border font-bold flex items-center gap-2 ${
          notice.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
        }`}>
          {notice.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
        {EXTRA_KEYS.map(key => {
          const allowed = isAllowed(key);
          const turnedOff = !allowed && overrides[key] === 'off';
          return (
            <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3" data-extra={key}>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">{t(`setup.q_${key}`)}</div>
                <div className="text-[11px] text-slate-500">{t(`setup.h_${key}`)}</div>
              </div>

              {allowed ? (
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg shrink-0 text-xs font-bold" role="radiogroup" aria-label={t(`setup.q_${key}`)}>
                  {[true, false].map(option => {
                    const selected = answers[key] === option;
                    return (
                      <button
                        key={String(option)}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={!canEdit || saving}
                        onClick={() => setAnswers(prev => ({ ...prev, [key]: option }))}
                        className={`px-4 py-1.5 rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed ${
                          selected
                            ? (option ? 'bg-emerald-700 text-white' : 'bg-slate-700 text-white')
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        {option ? t('setup.yes') : t('setup.no')}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    {turnedOff ? t('setup.turnedOff') : t('setup.inProPlan')}
                  </span>
                  {canEdit && !turnedOff && (
                    <button
                      type="button"
                      onClick={openPlans}
                      className="px-3 py-1.5 rounded-lg border border-emerald-700 text-emerald-800 hover:bg-emerald-50 font-bold cursor-pointer"
                    >
                      {t('setup.unlock')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {canEdit ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !changed}
            className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      ) : (
        <p className="text-slate-500">{t('setup.ownerOnly')}</p>
      )}
    </div>
  );
}
