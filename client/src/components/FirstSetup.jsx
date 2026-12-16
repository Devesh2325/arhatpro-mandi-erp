import React, { useState } from 'react';
import { API } from '../api';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import Modal from './Modal';
import { Check, Plus, X, AlertTriangle } from 'lucide-react';

/*
 * First-time setup, shown once to the owner of an agency that signed up with the short form
 * (onboarding_completed = 0). Instead of a "business category" it asks what actually changes
 * the screens: which produce comes in, and four yes/no questions. The answers can be changed
 * later in Settings > My work (WorkQuestions below is shared with that tab).
 */

// Keys match server/utils/crops.js; names come from i18n setup.crop_<key>
const CROPS = [
  ['banana', '🍌'], ['apple', '🍎'], ['mango', '🥭'], ['pomegranate', '🔴'],
  ['grapes', '🍇'], ['orange', '🍊'], ['potato', '🥔'], ['onion', '🧅'],
  ['tomato', '🍅'], ['wheat', '🌾'], ['paddy', '🍚'], ['pulses', '🫘']
];

// The four switches; the question and its help come from i18n setup.q_<key> / setup.h_<key>
export const WORK_QUESTIONS = [
  { key: 'showCrates', icon: '🧺' },
  { key: 'showChambers', icon: '❄️' },
  { key: 'showDriverFreight', icon: '🚚' },
  { key: 'showAgent', icon: '🤝' }
];

// Starting answers for a new agency (the same as the old fruit & vegetable screens)
export const DEFAULT_ANSWERS = { showCrates: true, showChambers: false, showDriverFreight: true, showAgent: true };

export function answersFrom(config) {
  return Object.fromEntries(WORK_QUESTIONS.map(({ key }) => [
    key,
    typeof config?.[key] === 'boolean' ? config[key] : DEFAULT_ANSWERS[key]
  ]));
}

export function WorkQuestions({ value, onChange, disabled = false }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-2">
      {WORK_QUESTIONS.map(({ key, icon }) => (
        <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-white">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="text-xl leading-none mt-0.5" aria-hidden="true">{icon}</span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900">{t(`setup.q_${key}`)}</div>
              <div className="text-[11px] text-slate-500">{t(`setup.h_${key}`)}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl shrink-0 text-xs font-bold" role="radiogroup" aria-label={t(`setup.q_${key}`)}>
            {[true, false].map(option => {
              const selected = value[key] === option;
              return (
                <button
                  key={String(option)}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onChange({ ...value, [key]: option })}
                  className={`px-4 py-1.5 rounded-lg transition-all cursor-pointer disabled:cursor-not-allowed ${
                    selected
                      ? (option ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-700 text-white shadow-xs')
                      : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {option ? t('setup.yes') : t('setup.no')}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function FirstSetupModal({ tenant }) {
  const { replaceTenant } = useTenant();
  const { t } = useLanguage();

  const [crops, setCrops] = useState([]);
  const [others, setOthers] = useState([]);
  const [otherText, setOtherText] = useState('');
  const [answers, setAnswers] = useState(() => answersFrom(null));
  const [mandiName, setMandiName] = useState(tenant?.mandi_name || '');
  const [shopNo, setShopNo] = useState(tenant?.shop_no || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleCrop = (key) => setCrops(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));

  const addOther = () => {
    const name = otherText.trim().slice(0, 60);
    if (!name) return;
    if (!others.some(o => o.toLowerCase() === name.toLowerCase())) setOthers(prev => [...prev, name]);
    setOtherText('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    // A name typed but not added with the button still counts
    const typed = otherText.trim().slice(0, 60);
    const otherCrops = typed && !others.some(o => o.toLowerCase() === typed.toLowerCase()) ? [...others, typed] : others;
    if (crops.length === 0 && otherCrops.length === 0) {
      setError(t('setup.pickOneCrop'));
      return;
    }
    setSaving(true);
    try {
      const res = await API.setupTenant(tenant.id, { ...answers, crops, otherCrops, mandiName, shopNo });
      if (res?.tenant) replaceTenant(res.tenant);
    } catch (err) {
      setError(err.message || t('setup.saveFailed'));
      setSaving(false);
    }
  };

  return (
    <Modal className="max-w-2xl rounded-3xl overflow-hidden" ariaLabel={t('setup.title')} closeOnEsc={false}>
      <form onSubmit={handleSubmit}>
        <div className="bg-gradient-to-r from-emerald-800 to-teal-700 text-white p-6">
          <h2 className="text-xl font-black">{t('setup.title', { firm: tenant?.firm_name || '' })}</h2>
          <p className="text-emerald-100 text-xs mt-1">{t('setup.subtitle')}</p>
        </div>

        <div className="p-5 sm:p-6 space-y-6 bg-slate-50/60 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 font-bold rounded-xl flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Produce */}
          <section className="space-y-2.5">
            <div>
              <h3 className="text-sm font-black text-slate-900">{t('setup.cropsTitle')}</h3>
              <p className="text-slate-500">{t('setup.cropsHelp')}</p>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {CROPS.map(([key, icon]) => {
                const selected = crops.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCrop(key)}
                    className={`relative p-2.5 rounded-xl border text-left font-bold transition-all cursor-pointer flex items-center gap-2 ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-lg leading-none" aria-hidden="true">{icon}</span>
                    <span className="truncate">{t(`setup.crop_${key}`)}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-emerald-700 absolute top-1.5 right-1.5" />}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={otherText}
                maxLength={60}
                onChange={(e) => setOtherText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } }}
                placeholder={t('setup.otherCropPlaceholder')}
                className="flex-1 p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
              />
              <button
                type="button"
                onClick={addOther}
                className="px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {t('setup.add')}
              </button>
            </div>
            {others.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {others.map(name => (
                  <span key={name} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-900 font-bold">
                    {name}
                    <button
                      type="button"
                      onClick={() => setOthers(prev => prev.filter(o => o !== name))}
                      className="p-0.5 rounded hover:bg-emerald-100 cursor-pointer"
                      aria-label={t('setup.removeCrop', { name })}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* 2. Four yes/no questions */}
          <section className="space-y-2.5">
            <div>
              <h3 className="text-sm font-black text-slate-900">{t('setup.workTitle')}</h3>
              <p className="text-slate-500">{t('setup.workHelp')}</p>
            </div>
            <WorkQuestions value={answers} onChange={setAnswers} disabled={saving} />
          </section>

          {/* 3. Printed on bills (optional) */}
          <section className="space-y-2.5">
            <div>
              <h3 className="text-sm font-black text-slate-900">{t('setup.billTitle')}</h3>
              <p className="text-slate-500">{t('setup.billHelp')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-slate-700 block mb-1" htmlFor="setup-mandi">{t('setup.mandiName')}</label>
                <input
                  id="setup-mandi"
                  type="text"
                  maxLength={150}
                  value={mandiName}
                  onChange={(e) => setMandiName(e.target.value)}
                  placeholder={t('setup.mandiNamePlaceholder')}
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1" htmlFor="setup-shop">{t('setup.shopNo')}</label>
                <input
                  id="setup-shop"
                  type="text"
                  maxLength={100}
                  value={shopNo}
                  onChange={(e) => setShopNo(e.target.value)}
                  placeholder={t('auth.shopExampleOther')}
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-emerald-600 outline-none"
                />
              </div>
            </div>
          </section>
        </div>

        <div className="p-4 px-6 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">{t('setup.changeLater')}</span>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            {saving ? t('common.saving') : t('setup.start')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
