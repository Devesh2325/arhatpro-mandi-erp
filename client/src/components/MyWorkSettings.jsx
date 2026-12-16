import React, { useEffect, useState } from 'react';
import { API } from '../api';
import { useTenant } from '../context/TenantContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { WorkQuestions, answersFrom } from './FirstSetup';
import { CheckCircle, AlertCircle, Save } from 'lucide-react';

// Settings > My work: the same four yes/no questions as the first-time setup. They decide
// which fields the entry screens show (crates, chambers, driver freight, agent).
export default function MyWorkSettings() {
  const { activeTenant, workspaceConfig, replaceTenant } = useTenant();
  const { user, isImpersonating } = useAuth();
  const { t } = useLanguage();
  const canEdit = user?.role === 'shop_admin' && !isImpersonating;

  const [answers, setAnswers] = useState(() => answersFrom(workspaceConfig));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  useEffect(() => { setAnswers(answersFrom(workspaceConfig)); }, [workspaceConfig]);

  const saved = answersFrom(workspaceConfig);
  const changed = Object.keys(answers).some(key => answers[key] !== saved[key]);

  const handleSave = async () => {
    if (!activeTenant) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await API.setupTenant(activeTenant.id, answers);
      if (res?.tenant) replaceTenant(res.tenant);
      setNotice({ type: 'success', text: t('setup.savedSettings') });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || t('setup.saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5 text-xs">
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

      <WorkQuestions value={answers} onChange={setAnswers} disabled={!canEdit || saving} />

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
