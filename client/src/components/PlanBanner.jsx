import React, { useState } from 'react';
import { Crown, AlertTriangle, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { PLAN_LIMITS, usersText } from '../constants/plans';

// 'YYYY-MM-DD' -> 'DD-MM-YYYY'
const formatDateIN = (s) => String(s || '').slice(0, 10).split('-').reverse().join('-');

// Strip under the header about the agency's plan: trial days left, a plan about to end,
// the grace days after it ended, or the fall back to Free. Nothing is shown on a plan in good standing.
//   planState  tenant.plan_state from the server ({ state, plan, validUntil, daysLeft, graceDaysLeft })
//   canBuy     the agency owner (only they can pay)
//   onViewPlans opens Settings › Subscription
const SOON_DAYS = 7;

export default function PlanBanner({ planState, canBuy, onViewPlans }) {
  const { t } = useLanguage();
  const st = planState;
  const key = st ? `plan_banner_hidden:${st.state}:${st.validUntil || ''}` : '';
  const [hidden, setHidden] = useState(() => (key ? sessionStorage.getItem(key) === '1' : false));

  if (!st || hidden) return null;

  const plan = t(`plans.${String(st.plan || 'free').toLowerCase()}`);
  const date = st.validUntil ? formatDateIN(st.validUntil) : '';
  // What the Free plan allows now (from the server's answer, else the limits in use)
  const free = st.limits && st.effectivePlan === 'Free' ? st.limits : PLAN_LIMITS.Free;
  const limits = free.consignmentsPerMonth == null
    ? t('planBanner.freeLimitsUnlimited', { users: usersText(t, free) })
    : t('planBanner.freeLimits', { entries: Number(free.consignmentsPerMonth).toLocaleString('en-IN'), users: usersText(t, free) });
  let text = '';
  let urgent = false;

  if (st.state === 'trial') {
    text = st.daysLeft > 0 ? t('planBanner.trial', { plan, days: st.daysLeft }) : t('planBanner.trialLastDay', { plan });
  } else if (st.state === 'active' && st.daysLeft != null && st.daysLeft <= SOON_DAYS) {
    text = st.daysLeft > 0 ? t('planBanner.endingSoon', { plan, days: st.daysLeft, date }) : t('planBanner.endsToday', { plan });
  } else if (st.state === 'grace') {
    text = t('planBanner.grace', { plan, date, days: st.graceDaysLeft });
    urgent = true;
  } else if (st.state === 'trial_ended') {
    text = t('planBanner.trialEnded', { plan, limits });
    urgent = true;
  } else if (st.state === 'expired') {
    text = t('planBanner.expired', { plan, date, limits });
    urgent = true;
  }
  if (!text) return null;

  const hide = () => {
    sessionStorage.setItem(key, '1');
    setHidden(true);
  };

  return (
    <div
      role="status"
      className={`px-4 py-2 text-xs font-semibold flex items-center gap-2 border-b ${
        urgent ? 'bg-rose-50 text-rose-900 border-rose-200' : 'bg-amber-50 text-amber-900 border-amber-200'
      }`}
    >
      {urgent ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Crown className="w-4 h-4 shrink-0" />}
      <span className="flex-1">
        {text} {!canBuy && <span className="font-normal">{t('planBanner.askOwner')}</span>}
      </span>
      {canBuy && (
        <button
          type="button"
          onClick={onViewPlans}
          className={`px-3 py-1 rounded-lg font-bold text-white shrink-0 ${urgent ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'}`}
        >
          {t('planBanner.viewPlans')}
        </button>
      )}
      <button type="button" onClick={hide} className="p-1 rounded hover:bg-black/5 shrink-0" title={t('common.close')} aria-label={t('common.close')}>
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
