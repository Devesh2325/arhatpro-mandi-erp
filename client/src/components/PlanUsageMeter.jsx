import React from 'react';
import { Truck, Users, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

// "142 / 250 gaadi this month · 2 / 2 users" for Settings › Subscription.
//   usage  GET /tenants/:id/usage → { effectivePlan, state, validUntil, limits, usage: { consignmentsThisMonth, users } }
// Turns amber at 80% of a limit and red when it is reached.
function Meter({ icon: Icon, label, used, limit, t }) {
  const unlimited = limit == null;
  const pct = unlimited ? 0 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  const level = unlimited ? 'ok' : pct >= 100 ? 'full' : pct >= 80 ? 'near' : 'ok';
  const bar = level === 'full' ? 'bg-rose-500' : level === 'near' ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-700 flex items-center gap-1.5">
          <Icon className="w-4 h-4 text-slate-500" /> {label}
        </span>
        <span className="font-mono font-black text-slate-900">
          {unlimited ? t('planUsage.usedUnlimited', { used }) : t('planUsage.usedOf', { used, limit })}
        </span>
      </div>
      {!unlimited && (
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
        </div>
      )}
      {level !== 'ok' && (
        <p className={`flex items-center gap-1 font-semibold ${level === 'full' ? 'text-rose-700' : 'text-amber-700'}`}>
          <AlertTriangle className="w-3.5 h-3.5" /> {level === 'full' ? t('planUsage.atLimit') : t('planUsage.nearLimit')}
        </p>
      )}
    </div>
  );
}

export default function PlanUsageMeter({ usage }) {
  const { t } = useLanguage();
  if (!usage?.limits || !usage?.usage) return null;
  const plan = t(`plans.${String(usage.effectivePlan || 'free').toLowerCase()}`);

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 text-xs space-y-4">
      <h3 className="font-black text-slate-900 text-sm">{t('planUsage.title', { plan })}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Meter icon={Truck} label={t('planUsage.gaadiThisMonth')} used={usage.usage.consignmentsThisMonth} limit={usage.limits.consignmentsPerMonth} t={t} />
        <Meter icon={Users} label={t('planUsage.userLogins')} used={usage.usage.users} limit={usage.limits.users} t={t} />
      </div>
      <p className="text-[11px] text-slate-500">{t('planUsage.note')}</p>
    </div>
  );
}
