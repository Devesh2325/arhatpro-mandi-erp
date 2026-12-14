import React, { useState, useEffect } from 'react';
import { useTenant } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import { Check, Sparkles, Sliders, ArrowRight, ShieldCheck, HelpCircle } from 'lucide-react';

export default function OnboardingModal({ isOpen, onClose }) {
  const { workspaceConfig, updateWorkspaceConfig, businessPresets, activeTenant } = useTenant();
  const { t } = useLanguage();
  
  const [selectedCategory, setSelectedCategory] = useState('fruit_vegetable');
  const [customConfig, setCustomConfig] = useState({
    businessCategory: 'fruit_vegetable',
    icon: '🍎',
    showCrates: true,
    showChambers: false,
    showDriverFreight: true,
    showAgent: true,
    primaryFlow: 'quick-trade',
    defaultUnit: 'Box (20kg)'
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (workspaceConfig) {
      setSelectedCategory(workspaceConfig.businessCategory || 'fruit_vegetable');
      setCustomConfig(workspaceConfig);
    }
  }, [workspaceConfig, isOpen]);

  if (!isOpen) return null;

  const handleSelectPreset = (preset) => {
    setSelectedCategory(preset.id);
    setCustomConfig({
      ...preset.config
    });
  };

  const handleToggle = (key) => {
    setCustomConfig(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      await updateWorkspaceConfig(customConfig, selectedCategory);
      if (onClose) onClose();
    } catch (err) {
      alert(t('onboarding.errorSavingConfig', { error: err.message }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden my-auto">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-800 text-white p-6 relative">
          <div className="flex items-center gap-3">
            <span className="p-2.5 bg-white/10 rounded-xl text-2xl backdrop-blur-md">
              <Sparkles className="w-7 h-7 text-amber-300 animate-pulse" />
            </span>
            <div>
              <h2 className="text-xl md:text-2xl font-bold tracking-tight">
                {t('onboarding.selectMandiBusinessType')}
              </h2>
              <p className="text-emerald-100 text-xs md:text-sm mt-0.5">
                {t('onboarding.screensFieldsWillPersonalizedBusiness')}
              </p>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="absolute top-5 right-5 text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10 text-xl font-bold cursor-pointer"
              title={t('common.close')}
            >
              ✕
            </button>
          )}
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50/50">
          
          {/* Step 1: Business Cards */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-5 h-5 bg-emerald-600 text-white rounded-full flex items-center justify-center text-[10px]">1</span>
                {t('onboarding.choosePrimaryBusinessModel')}
              </label>
              <span className="text-xs text-slate-500 font-medium">{t('onboarding.clickSelectPreset')}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {businessPresets.map(preset => {
                const isSelected = selectedCategory === preset.id;
                return (
                  <div
                    key={preset.id}
                    onClick={() => handleSelectPreset(preset)}
                    className={`cursor-pointer rounded-xl p-4 transition-all duration-200 border relative flex flex-col justify-between ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-500/20 shadow-md'
                        : 'border-slate-200 bg-white hover:border-emerald-300 hover:shadow-sm'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute top-3 right-3 bg-emerald-600 text-white rounded-full p-1 shadow-sm">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}

                    <div>
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <span className="text-2xl">{preset.icon}</span>
                        <div>
                          <h4 className="font-bold text-slate-800 text-sm leading-tight">{t(`business.${preset.id}.name`)}</h4>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 mt-2 line-clamp-2">
                        {t(`business.${preset.id}.desc`)}
                      </p>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap gap-1">
                      {preset.config.showCrates && (
                        <span className="text-[10px] px-2 py-0.5 bg-amber-100 text-amber-800 rounded font-medium">
                          {t('onboarding.crates')}
                        </span>
                      )}
                      {preset.config.showChambers && (
                        <span className="text-[10px] px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-medium">
                          {t('onboarding.chambers')}
                        </span>
                      )}
                      {preset.config.showDriverFreight && (
                        <span className="text-[10px] px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded font-medium">
                          {t('onboarding.freight')}
                        </span>
                      )}
                      {!preset.config.showCrates && !preset.config.showChambers && (
                        <span className="text-[10px] px-2 py-0.5 bg-slate-100 text-slate-700 rounded font-medium">
                          {t('onboarding.cleanFast')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: What you get preview & Fine tuning */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 bg-emerald-600 text-white rounded-full flex items-center justify-center text-[10px] font-bold">2</span>
                <h3 className="font-bold text-slate-800 text-sm">
                  {t('onboarding.activeFeaturesScreenSimplificationPreview')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="text-xs text-emerald-700 font-bold hover:text-emerald-800 flex items-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5" />
                {showAdvanced ? t('onboarding.hideCustomizer') : t('onboarding.customizeOptions')}
              </button>
            </div>

            {/* Live screen badges */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className={`p-3 rounded-lg border ${customConfig.showCrates ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-bold flex items-center gap-1.5">
                  <span>📦</span> {t('onboarding.crateLedger')}
                </div>
                <div className="text-[11px] mt-0.5 font-medium">
                  {customConfig.showCrates ? t('onboarding.visibleInwardBahikhata') : t('onboarding.hiddenAvoidConfusion')}
                </div>
              </div>

              <div className={`p-3 rounded-lg border ${customConfig.showChambers ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-bold flex items-center gap-1.5">
                  <span>❄️</span> {t('onboarding.ripeningChambers')}
                </div>
                <div className="text-[11px] mt-0.5 font-medium">
                  {customConfig.showChambers ? t('onboarding.chamberStorageActive') : t('onboarding.hiddenDirectTradeOnly')}
                </div>
              </div>

              <div className={`p-3 rounded-lg border ${customConfig.showDriverFreight ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-bold flex items-center gap-1.5">
                  <span>🚚</span> {t('onboarding.driverFreightHead')}
                </div>
                <div className="text-[11px] mt-0.5 font-medium">
                  {customConfig.showDriverFreight ? t('onboarding.driverAdvanceLedger') : t('onboarding.hiddenEntryForms')}
                </div>
              </div>

              <div className={`p-3 rounded-lg border ${customConfig.showAgent ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'}`}>
                <div className="font-bold flex items-center gap-1.5">
                  <span>🤝</span> {t('onboarding.brokerAgent')}
                </div>
                <div className="text-[11px] mt-0.5 font-medium">
                  {customConfig.showAgent ? t('onboarding.agentCommissionActive') : t('onboarding.hiddenDirectFarmer')}
                </div>
              </div>
            </div>

            {/* Advanced toggle switches if opened */}
            {showAdvanced && (
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4 animate-fade-in">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{t('onboarding.fieldToggles')}</h4>
                  
                  <label className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={customConfig.showCrates}
                      onChange={() => handleToggle('showCrates')}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-slate-800">{t('onboarding.trackPlasticCrates')}</span>
                      <p className="text-slate-500 text-[11px]">{t('onboarding.enablesCrateOutBuyerFarmer')}</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={customConfig.showChambers}
                      onChange={() => handleToggle('showChambers')}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-slate-800">{t('onboarding.ripeningChamberColdStorage')}</span>
                      <p className="text-slate-500 text-[11px]">{t('onboarding.enablesStockStorageChambersBefore')}</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={customConfig.showDriverFreight}
                      onChange={() => handleToggle('showDriverFreight')}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-slate-800">{t('onboarding.driverTransporterFreight')}</span>
                      <p className="text-slate-500 text-[11px]">{t('onboarding.enablesVehicleFreightAdvanceDriver')}</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-2 bg-slate-50 rounded-lg cursor-pointer hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={customConfig.showAgent}
                      onChange={() => handleToggle('showAgent')}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-slate-800">{t('onboarding.agentBrokerSelection')}</span>
                      <p className="text-slate-500 text-[11px]">{t('onboarding.allowsAssigningThirdPartyCommission')}</p>
                    </div>
                  </label>
                </div>

                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{t('onboarding.defaultsUnits')}</h4>
                  
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('onboarding.defaultUnit')}
                    </label>
                    <select
                      value={customConfig.defaultUnit || 'Box (20kg)'}
                      onChange={(e) => setCustomConfig(prev => ({ ...prev, defaultUnit: e.target.value }))}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="Banana Crate (15kg)">{t('onboarding.bananaCrate15kg')}</option>
                      <option value="Sack (50kg)">{t('onboarding.sackBora50kg')}</option>
                      <option value="Quintal (100kg)">{t('onboarding.quintal100kg')}</option>
                      <option value="Box (20kg)">{t('onboarding.box20kg')}</option>
                      <option value="Kg">{t('onboarding.kilogramKg')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t('onboarding.primaryEntryFlow')}
                    </label>
                    <select
                      value={customConfig.primaryFlow || 'quick-trade'}
                      onChange={(e) => setCustomConfig(prev => ({ ...prev, primaryFlow: e.target.value }))}
                      className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="quick-trade">{t('onboarding.quickTradeOnePageFast')}</option>
                      <option value="arrivals">{t('onboarding.inwardConsignmentsStorageChamberInward')}</option>
                      <option value="dashboard">{t('onboarding.dashboardBusinessOverviewFirst')}</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 px-6 bg-white border-t border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>{t('onboarding.youCanChangeFineTune')} <b>{t('common.settings')}</b>.</span>
          </div>

          <div className="flex items-center gap-3">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 transition cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            )}

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-700/20 transition-all disabled:opacity-50"
            >
              {saving ? t('common.saving') : (
                <>
                  <span>{t('onboarding.applyPersonalizeMyScreens')}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}