import React, { useState, useEffect } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTenant, BUSINESS_PRESETS } from '../context/TenantContext';
import { useLanguage } from '../context/LanguageContext';
import SuperAdminUsers from '../components/SuperAdminUsers';
import { ShieldAlert, Users, CreditCard, Calendar, Eye, CheckCircle, AlertTriangle, RefreshCw, Clock, ArrowUpRight, Search, Zap, Lock } from 'lucide-react';

export default function SuperAdmin() {
  const { user } = useAuth();
  const { startImpersonation } = useTenant();
  const { t } = useLanguage();

  const [metrics, setMetrics] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [requests, setRequests] = useState([]);
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [message, setMessage] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [mRes, tRes, rRes, lRes] = await Promise.all([
        api.getAdminMetrics(),
        api.getAdminTenants(),
        api.getAdminRequests(),
        api.getAdminLeads().catch(() => [])
      ]);
      setMetrics(mRes.metrics || {});
      setTenants(tRes.tenants || []);
      setRequests(rRes.requests || []);
      setLeads(lRes);
    } catch (err) {
      console.error('Failed to load super admin data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateBusinessType = async (tenantId, newType) => {
    setActionLoading(true);
    setMessage(null);
    try {
      const preset = BUSINESS_PRESETS.find(p => p.id === newType);
      await api.updateTenant(tenantId, {
        business_type: newType,
        workspace_config: preset ? JSON.stringify(preset.config) : undefined,
        onboarding_completed: 1
      });
      setMessage({ type: 'success', text: t('superAdmin.updatedMandiBusinessType', { value: preset ? t(`business.${preset.id}.name`) : newType }) });
      loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateBusinessType') });
    } finally {
      setActionLoading(false);
    }
  };

  const handleUpdatePlan = async (tenantId, newPlan) => {
    setActionLoading(true);
    setMessage(null);
    try {
      await api.updateTenantSubscription(tenantId, { plan: newPlan });
      setMessage({ type: 'success', text: t('superAdmin.updatedSubscriptionPlan', { newPlan: newPlan.toUpperCase() }) });
      loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updatePlan') });
    } finally {
      setActionLoading(false);
    }
  };

  const handleExtendValidity = async (tenantId, days) => {
    setActionLoading(true);
    setMessage(null);
    try {
      await api.extendSubscription(tenantId, days);
      setMessage({ type: 'success', text: t('superAdmin.extendedSubscriptionValidityDays', { days: days }) });
      loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.extendSubscription') });
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleStatus = async (tenantId, currentStatus) => {
    const newStatus = currentStatus === 'active' ? 'suspended' : 'active';
    setActionLoading(true);
    setMessage(null);
    try {
      await api.toggleTenantStatus(tenantId, newStatus);
      setMessage({ type: 'success', text: t('superAdmin.tenantStatusSet', { newStatus: newStatus.toUpperCase() }) });
      loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateStatus') });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRequestAction = async (requestId, status) => {
    setActionLoading(true);
    setMessage(null);
    try {
      await api.resolveAdminRequest(requestId, status);
      setMessage({ type: 'success', text: t('superAdmin.accessRequest', { status: status }) });
      loadAll();
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.resolveRequest') });
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeadStatus = async (leadId, status) => {
    setMessage(null);
    try {
      await api.updateLeadStatus(leadId, status);
      setLeads(prev => prev.map(l => (l.id === leadId ? { ...l, status } : l)));
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.updateLead') });
    }
  };

  const handleAuditImpersonate = async (tenant) => {
    try {
      await startImpersonation(tenant.id);
      setMessage({ type: 'success', text: t('superAdmin.enteredViewOnlyAuditImpersonation', { name: tenant.name }) });
    } catch (err) {
      setMessage({ type: 'error', text: err.message || t('errors.impersonate') });
    }
  };

  const filteredTenants = tenants.filter(tn => 
    tn.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    tn.apmc_license?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    tn.subdomain?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center md:justify-between gap-4 border border-indigo-900/50">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-semibold uppercase tracking-wider mb-2">
            <ShieldAlert className="w-3.5 h-3.5 text-indigo-400" /> {t('superAdmin.platformOwnerHq')}
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white flex items-center gap-2">
            {t('superAdmin.superAdminControlCenter')}
          </h1>
          <p className="text-xs text-indigo-200 mt-1 max-w-xl">
            {t('superAdmin.logged')} <span className="font-bold text-white underline">{user?.email}</span>{t('superAdmin.manageSaasSubscriptionTiersMonthly')}
          </p>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-all shadow-md"
        >
          <RefreshCw className="w-4 h-4" /> {t('superAdmin.refreshTelemetry')}
        </button>
      </div>

      {message && (
        <div className={`p-4 rounded-lg flex items-center gap-3 text-sm font-medium ${
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
        }`}>
          {message.type === 'success' ? <CheckCircle className="w-5 h-5 flex-shrink-0" /> : <AlertTriangle className="w-5 h-5 flex-shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('superAdmin.totalAgencies')}</span>
            <Users className="w-5 h-5 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 mt-2">{metrics?.total_tenants || tenants.length}</div>
          <div className="text-xs text-indigo-600 font-semibold mt-1">{t('superAdmin.multiTenantIsolated')}</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('superAdmin.activeSubscriptions')}</span>
            <CreditCard className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-600 mt-2">
            {metrics?.stateCounts
              ? (metrics.stateCounts.active || 0) + (metrics.stateCounts.grace || 0)
              : tenants.filter(tn => tn.status === 'active').length}
          </div>
          <div className="text-xs text-gray-400 mt-1">{t('superAdmin.monthlyYearlyEnterprise')}</div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('superAdmin.estimatedArr')}</span>
            <ArrowUpRight className="w-5 h-5 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 mt-2">
            ₹{Math.round((Number(metrics?.estimatedMrr) || 0) * 12).toLocaleString('en-IN')}
          </div>
          <div className="text-xs text-emerald-600 font-semibold mt-1">{t('superAdmin.basedOnCurrentPlans')}</div>
          {metrics && (
            <div className="text-[11px] text-gray-500 mt-1">
              {t('superAdmin.planMix', {
                trial: metrics.trialCount || 0,
                grace: metrics.expiringCount || 0,
                free: metrics.planCounts?.Free || 0
              })}
            </div>
          )}
        </div>

        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">{t('superAdmin.pendingRequests')}</span>
            <Clock className="w-5 h-5 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-600 mt-2">{requests.length}</div>
          <div className="text-xs text-amber-700 font-semibold mt-1">{t('superAdmin.awaitingApmcVerification')}</div>
        </div>
      </div>

      {/* Users & passwords: forgot-PIN requests and PIN reset for any login */}
      <SuperAdminUsers />

      {/* Tenant Subscriptions Management Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden space-y-4">
        <div className="p-5 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gray-50">
          <div>
            <h2 className="text-base font-bold text-gray-900">{t('superAdmin.tenantAgenciesSubscriptionTiers')}</h2>
            <p className="text-xs text-gray-500">{t('superAdmin.configureTierAccessExtendLicensing')}</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('superAdmin.searchAgencyNameLicense')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-600">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
              <tr>
                <th className="py-3 px-4">{t('superAdmin.agencyFirmName')}</th>
                <th className="py-3 px-4">{t('superAdmin.apmcLicense')}</th>
                <th className="py-3 px-4">{t('superAdmin.mandiBusinessModel')}</th>
                <th className="py-3 px-4">{t('superAdmin.subscriptionPlan')}</th>
                <th className="py-3 px-4">{t('superAdmin.validityExpiry')}</th>
                <th className="py-3 px-4 text-center">{t('common.status')}</th>
                <th className="py-3 px-4 text-right">{t('superAdmin.adminActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan="7" className="text-center py-8 text-gray-400">{t('superAdmin.loadingTenants')}</td></tr>
              ) : filteredTenants.length === 0 ? (
                <tr><td colSpan="7" className="text-center py-8 text-gray-400">{t('superAdmin.noTenantsFound')}</td></tr>
              ) : (
                filteredTenants.map((tenant) => {
                  const isActive = tenant.status === 'active';
                  const expiryDate = tenant.valid_until ? new Date(tenant.valid_until).toLocaleDateString('en-IN') : t('superAdmin.lifetime');

                  return (
                    <tr key={tenant.id} className="hover:bg-gray-50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-gray-900">{tenant.name || tenant.firm_name}</div>
                        <div className="text-xs text-gray-400">{t('superAdmin.id')} {tenant.id} {t('superAdmin.subdomain')} {tenant.subdomain}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">{tenant.apmc_license || tenant.apmc_license_no || '—'}</td>
                      <td className="py-3 px-4">
                        <select
                          value={tenant.business_type || 'fruit_vegetable'}
                          onChange={(e) => handleUpdateBusinessType(tenant.id, e.target.value)}
                          disabled={actionLoading}
                          className="px-2 py-1 text-xs font-bold rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-950 outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                          title={t('superAdmin.superAdminChangeMandiBusiness')}
                        >
                          {BUSINESS_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.icon} {t(`business.${p.id}.name`)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={tenant.plan_state?.plan || 'Free'}
                          onChange={(e) => handleUpdatePlan(tenant.id, e.target.value)}
                          disabled={actionLoading}
                          className="px-2 py-1 text-xs font-bold rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-900 outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          {['Free', 'Starter', 'Pro', 'Enterprise'].map(p => (
                            <option key={p} value={p}>{t(`plans.${p.toLowerCase()}`)}</option>
                          ))}
                        </select>
                        {tenant.plan_state && !['active', 'free'].includes(tenant.plan_state.state) && (
                          <div className={`mt-1 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            tenant.plan_state.state === 'trial' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                          }`}>
                            {t(`planState.${tenant.plan_state.state}`)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-gray-800">{expiryDate}</div>
                        <div className="flex gap-1 mt-1">
                          <button
                            onClick={() => handleExtendValidity(tenant.id, 30)}
                            disabled={actionLoading}
                            className="px-1.5 py-0.5 bg-gray-100 hover:bg-indigo-50 hover:text-indigo-600 text-gray-600 rounded text-[10px] font-bold transition-colors"
                            title={t('superAdmin.add30Days')}
                          >
                            {t('superAdmin.plus30Days')}
                          </button>
                          <button
                            onClick={() => handleExtendValidity(tenant.id, 365)}
                            disabled={actionLoading}
                            className="px-1.5 py-0.5 bg-gray-100 hover:bg-emerald-50 hover:text-emerald-600 text-gray-600 rounded text-[10px] font-bold transition-colors"
                            title={t('superAdmin.add1Year')}
                          >
                            {t('superAdmin.plus1Year')}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleToggleStatus(tenant.id, tenant.status)}
                          disabled={actionLoading}
                          className={`px-2 py-0.5 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-rose-100 hover:text-rose-800'
                              : 'bg-rose-100 text-rose-800 hover:bg-emerald-100 hover:text-emerald-800'
                          }`}
                          title={t('superAdmin.clickToggleActiveSuspend')}
                        >
                          {isActive ? t('common.active') : t('superAdmin.suspended')}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          data-testid="audit-tenant-btn"
                          onClick={() => handleAuditImpersonate(tenant)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer"
                          title={t('superAdmin.auditImpersonateViewOnlyMode')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t('superAdmin.auditView')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Access Requests */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">{t('superAdmin.pendingAgencyRegistrationRequests')}</h2>
            <p className="text-xs text-gray-500">{t('superAdmin.selfServeCommissionAgentOnboarding')}</p>
          </div>
          <span className="px-2 py-1 bg-amber-100 text-amber-800 rounded-full text-xs font-bold">
            {requests.length} {t('superAdmin.requests')}
          </span>
        </div>

        <table className="w-full text-left text-sm text-gray-600">
          <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
            <tr>
              <th className="py-3 px-4">{t('superAdmin.applicantName')}</th>
              <th className="py-3 px-4">{t('superAdmin.firmAgency')}</th>
              <th className="py-3 px-4">{t('superAdmin.apmcLicense')}</th>
              <th className="py-3 px-4">{t('superAdmin.tier')}</th>
              <th className="py-3 px-4 text-right">{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {requests.length === 0 ? (
              <tr><td colSpan="5" className="text-center py-6 text-gray-400">{t('superAdmin.noPendingAccessRequests')}</td></tr>
            ) : (
              requests.map(r => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="py-3 px-4">
                    <div className="font-bold text-gray-900">{r.full_name}</div>
                    <div className="text-xs text-gray-400">{r.email} • {r.phone}</div>
                  </td>
                  <td className="py-3 px-4 font-semibold">{r.firm_name}</td>
                  <td className="py-3 px-4 font-mono text-xs">{r.license_number || t('superAdmin.underProcess')}</td>
                  <td className="py-3 px-4">
                    <span className="capitalize px-2 py-0.5 rounded text-xs font-bold bg-indigo-50 text-indigo-700">
                      {t(`plans.${String(r.requested_plan || 'monthly').toLowerCase()}`)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      onClick={() => handleRequestAction(r.id, 'approved')}
                      disabled={actionLoading}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold"
                    >
                      {t('superAdmin.approve')}
                    </button>
                    <button
                      onClick={() => handleRequestAction(r.id, 'rejected')}
                      disabled={actionLoading}
                      className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold"
                    >
                      {t('superAdmin.reject')}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Demo requests from the landing page */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">{t('superAdmin.demoRequests')}</h2>
            <p className="text-xs text-gray-500">{t('superAdmin.demoRequestsDesc')}</p>
          </div>
          <span className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded-full text-xs font-bold">
            {leads.filter(l => l.status === 'New').length} {t('superAdmin.leadStatus_New')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-600">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-700 uppercase tracking-wider border-b border-gray-200">
              <tr>
                <th className="py-3 px-4">{t('superAdmin.leadName')}</th>
                <th className="py-3 px-4">{t('superAdmin.leadMandi')}</th>
                <th className="py-3 px-4">{t('superAdmin.leadBusiness')}</th>
                <th className="py-3 px-4">{t('superAdmin.leadMessage')}</th>
                <th className="py-3 px-4">{t('superAdmin.leadReceived')}</th>
                <th className="py-3 px-4 text-right">{t('common.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {leads.length === 0 ? (
                <tr><td colSpan="6" className="text-center py-6 text-gray-400">{t('superAdmin.noDemoRequests')}</td></tr>
              ) : (
                leads.map(lead => (
                  <tr key={lead.id} className="hover:bg-gray-50 align-top">
                    <td className="py-3 px-4">
                      <div className="font-bold text-gray-900">{lead.name}</div>
                      <a href={`tel:${lead.phone}`} className="text-xs text-indigo-600 hover:underline">{lead.phone}</a>
                    </td>
                    <td className="py-3 px-4 text-xs">{lead.mandi_name || '—'}</td>
                    <td className="py-3 px-4 text-xs">{lead.business_type ? t(`business.${lead.business_type}.name`) : '—'}</td>
                    <td className="py-3 px-4 text-xs max-w-xs whitespace-pre-wrap break-words">{lead.message || '—'}</td>
                    <td className="py-3 px-4 text-xs">{lead.created_at ? new Date(lead.created_at).toLocaleString('en-IN') : '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <select
                        value={lead.status || 'New'}
                        onChange={(e) => handleLeadStatus(lead.id, e.target.value)}
                        className="px-2 py-1 text-xs font-bold rounded-lg border border-gray-300 bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {['New', 'Contacted', 'Closed'].map(s => (
                          <option key={s} value={s}>{t(`superAdmin.leadStatus_${s}`)}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
