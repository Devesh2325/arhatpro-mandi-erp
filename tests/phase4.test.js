/**
 * Phase 4 — subscriptions: Pro trial at signup, plan state (trial / grace / ended → Free),
 * plan limits (gaadi a month, user logins, Pro-only books), super admin plan changes and
 * revenue figures, and the one-time move of old Monthly / Yearly plans.
 *
 * Run with:  node tests/phase4.test.js
 * Prereq:    Server running on http://localhost:5000 with SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD
 *            set (TEST_SUPER_EMAIL / TEST_SUPER_PASSWORD override the defaults below).
 *            Makes about 70 API calls: set API_RATE_LIMIT_MAX on the server when running all suites.
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { computePlanState, monthlyValue } = require('../server/utils/plans.js');

const BASE = 'http://localhost:5000/api';
const SUPER_EMAIL = process.env.TEST_SUPER_EMAIL || 'test-super@example.com';
const SUPER_PASSWORD = process.env.TEST_SUPER_PASSWORD || 'TestSuper#12345';
let passed = 0, failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`\x1b[32m✓ ${name}\x1b[0m`);
    passed++;
  } catch (err) {
    console.log(`\x1b[31m✗ ${name}\x1b[0m\n   └─ ${err.message}`);
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }

async function api(method, path, body, token, extraHeaders = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 120) }; }
  return { status: r.status, body: json };
}

const istDate = (offsetDays = 0) => new Date(Date.now() + 330 * 60000 + offsetDays * 86400000).toISOString().slice(0, 10);
const today = istDate();

const phone = `7${String(Date.now()).slice(-9)}`;
let token, tenantId, superToken;
const usage = async () => (await api('GET', `/tenants/${tenantId}/usage`, null, token)).body;
const setPlan = (plan, billingCycle) => api('PUT', `/admin/subscriptions/${tenantId}`, { plan, billingCycle }, superToken);
const newArrival = (n) => api('POST', '/trade/arrivals', { truckNo: `HR55P${1000 + n}`, farmerName: `Plan Kisan ${n}`, commodity: 'Potato', quantity: 10 }, token);
const addStaff = (n) => api('POST', `/tenants/${tenantId}/team`, {
  name: `Plan Munshi ${n}`, role: 'Munshi (Data Entry)', phone: `6${String(Date.now() + n).slice(-9)}`, pin: '5555'
}, token);

// ───────────────────────── Plan rules (no server) ─────────────────────────
console.log('\n══ Plan rules ══');
await test('Trial, grace days and fall back to Free follow the end date', async () => {
  const st = (sub) => computePlanState(sub, '2026-12-16');
  assert(st(null).state === 'free' && st(null).effectivePlan === 'Free', 'no subscription = Free');
  const trial = st({ plan: 'Pro', valid_until: '2026-12-20', billing_cycle: 'trial' });
  assert(trial.state === 'trial' && trial.effectivePlan === 'Pro' && trial.daysLeft === 4, `trial ${JSON.stringify(trial)}`);
  assert(st({ plan: 'Pro', valid_until: '2026-12-16', billing_cycle: 'trial' }).state === 'trial', 'last trial day still on trial');
  const trialEnded = st({ plan: 'Pro', valid_until: '2026-12-15', billing_cycle: 'trial' });
  assert(trialEnded.state === 'trial_ended' && trialEnded.effectivePlan === 'Free', 'trial ended -> Free (no grace)');
  const grace = st({ plan: 'Starter', valid_until: '2026-12-10', billing_cycle: 'monthly' });
  assert(grace.state === 'grace' && grace.effectivePlan === 'Starter' && grace.graceDaysLeft === 1, `grace ${JSON.stringify(grace)}`);
  const expired = st({ plan: 'Starter', valid_until: '2026-12-08', billing_cycle: 'monthly' });
  assert(expired.state === 'expired' && expired.effectivePlan === 'Free' && expired.limits.consignmentsPerMonth === 50, 'expired -> Free limits');
  assert(st({ plan: 'Yearly', valid_until: '2027-01-01' }).plan === 'Pro', 'old Yearly reads as Pro');
});

await test('Revenue counts paid plans in use only (annual / 12, no trials)', async () => {
  const d = '2026-12-16';
  assert(monthlyValue({ plan: 'Pro', valid_until: '2027-01-10', billing_cycle: 'monthly' }, d) === 2499, 'Pro monthly');
  assert(Math.round(monthlyValue({ plan: 'Pro', valid_until: '2027-10-10', billing_cycle: 'annual' }, d)) === 2083, 'Pro annual / 12');
  assert(monthlyValue({ plan: 'Pro', valid_until: '2026-12-20', billing_cycle: 'trial' }, d) === 0, 'trial earns nothing');
  assert(monthlyValue({ plan: 'Starter', valid_until: '2026-11-01', billing_cycle: 'monthly' }, d) === 0, 'expired earns nothing');
});

// ───────────────────────── Setup ─────────────────────────
console.log('\n══ Setup ══');
await test('Sign up a fresh agency; super admin logs in', async () => {
  const { status, body } = await api('POST', '/auth/signup', {
    firmName: 'Plan Test Traders', proprietor: 'Plan Tester', phone, pin: '4321', businessType: 'fruit_vegetable'
  });
  assert(status === 201, `signup ${status}: ${body.error || ''}`);
  token = body.token;
  tenantId = body.tenantId;
  const sup = await api('POST', '/auth/login', { identifier: SUPER_EMAIL, pinOrPassword: SUPER_PASSWORD, adminLogin: true }, null,
    { 'x-forwarded-host': process.env.TEST_ADMIN_HOST || 'admin.test.local' });
  assert(sup.status === 200 && sup.body.token, `super admin login ${sup.status}: ${sup.body.error || ''}`);
  superToken = sup.body.token;
});

// ───────────────────────── Trial ─────────────────────────
console.log('\n══ Pro trial at signup ══');
await test('A new agency starts on a 14-day Pro trial', async () => {
  const t = (await api('GET', `/tenants/${tenantId}`, null, token)).body;
  assert(t.plan === 'Pro', `plan ${t.plan}`);
  assert(t.plan_state?.state === 'trial' && t.plan_state.effectivePlan === 'Pro', `state ${JSON.stringify(t.plan_state)}`);
  assert(t.plan_state.daysLeft === 14, `days left ${t.plan_state.daysLeft}`);
  const me = (await api('GET', '/auth/me', null, token)).body;
  assert(me.tenant?.plan_state?.state === 'trial', 'plan state on /auth/me');
});

await test('Usage meter: Pro limits, owner counted as 1 user', async () => {
  const u = await usage();
  assert(u.effectivePlan === 'Pro', `plan ${u.effectivePlan}`);
  assert(u.limits.users === 5 && u.limits.consignmentsPerMonth === null, `limits ${JSON.stringify(u.limits)}`);
  assert(u.usage.users === 1 && u.usage.consignmentsThisMonth === 0, `usage ${JSON.stringify(u.usage)}`);
});

await test('Trial includes the Pro books (Trial Balance, Balance Sheet)', async () => {
  assert((await api('GET', '/ledger/trial-balance', null, token)).status === 200, 'trial balance');
  assert((await api('GET', '/ledger/balance-sheet', null, token)).status === 200, 'balance sheet');
});

// ───────────────────────── Free plan limits ─────────────────────────
console.log('\n══ Free plan limits ══');
await test('Super admin moves the agency to Free', async () => {
  const r = await setPlan('Free');
  assert(r.status === 200 && r.body.plan === 'Free', `set Free ${r.status}: ${r.body.error || ''}`);
  const u = await usage();
  assert(u.state === 'free' && u.limits.users === 1 && u.limits.consignmentsPerMonth === 50, `free ${JSON.stringify(u)}`);
});

await test('Free: a second user login is refused (402 PLAN_LIMIT_USERS)', async () => {
  const r = await addStaff(1);
  assert(r.status === 402 && r.body.code === 'PLAN_LIMIT_USERS', `${r.status} ${r.body.code}: ${r.body.error || ''}`);
});

await test('Free: Trial Balance and Balance Sheet are refused (402 PLAN_FEATURE)', async () => {
  const tb = await api('GET', '/ledger/trial-balance', null, token);
  assert(tb.status === 402 && tb.body.code === 'PLAN_FEATURE', `tb ${tb.status} ${tb.body.code}`);
  const bs = await api('GET', '/ledger/balance-sheet', null, token);
  assert(bs.status === 402 && bs.body.code === 'PLAN_FEATURE', `bs ${bs.status} ${bs.body.code}`);
});

await test('Free: everyday books still open (Bahi-Khata accounts, cash book)', async () => {
  assert((await api('GET', '/ledger/accounts', null, token)).status === 200, 'accounts');
  assert((await api('GET', '/ledger/cashbook', null, token)).status === 200, 'cashbook');
});

let firstArrivalId = null;
await test('Free: 50 gaadi a month save, the 51st is refused (402 PLAN_LIMIT_CONSIGNMENTS)', async () => {
  for (let i = 1; i <= 50; i++) {
    const r = await newArrival(i);
    assert(r.status === 201, `arrival ${i}: ${r.status} ${r.body.error || ''}`);
    if (i === 1) firstArrivalId = r.body.id || r.body.arrivalId || r.body.arrival?.id;
  }
  const over = await newArrival(51);
  assert(over.status === 402 && over.body.code === 'PLAN_LIMIT_CONSIGNMENTS', `51st ${over.status} ${over.body.code}`);
  assert(over.body.limit === 50 && over.body.used === 50, `limit/used ${over.body.limit}/${over.body.used}`);
  const u = await usage();
  assert(u.usage.consignmentsThisMonth === 50, `count ${u.usage.consignmentsThisMonth}`);
});

await test('Free: Quick Trade is held to the same gaadi limit', async () => {
  const r = await api('POST', '/trade/quick-trade', {
    truckNo: 'HR55Q9999', farmerName: 'Quick Kisan', commodity: 'Potato',
    lots: [{ quantity: 10 }], splitSales: [{ buyerName: 'Quick Buyer', quantity: 10, rate: 100, paymentMode: 'Cash' }]
  }, token);
  assert(r.status === 402 && r.body.code === 'PLAN_LIMIT_CONSIGNMENTS', `${r.status} ${r.body.code}: ${r.body.error || ''}`);
});

await test('Free: a cancelled gaadi does not count, so one more can be saved', async () => {
  assert(firstArrivalId, 'first arrival id');
  const c = await api('POST', `/trade/arrivals/${firstArrivalId}/cancel`, { reason: 'Wrong truck' }, token);
  assert(c.status === 200, `cancel ${c.status}: ${c.body.error || ''}`);
  const again = await newArrival(52);
  assert(again.status === 201, `after cancel ${again.status}: ${again.body.error || ''}`);
  const over = await newArrival(53);
  assert(over.status === 402, `limit again ${over.status}`);
});

await test('Agency owner can pick Free but a paid plan needs payment', async () => {
  const free = await api('POST', `/tenants/${tenantId}/subscribe`, { plan: 'Free' }, token);
  assert(free.status === 200, `free ${free.status}: ${free.body.error || ''}`);
  const pro = await api('POST', `/tenants/${tenantId}/subscribe`, { plan: 'Pro' }, token);
  assert(pro.status === 402 && pro.body.code === 'PAYMENT_REQUIRED', `pro ${pro.status} ${pro.body.code}`);
});

// ───────────────────────── Back on Pro ─────────────────────────
console.log('\n══ Super admin plan change ══');
await test('Super admin sets Pro monthly: a full month from today, limits lifted', async () => {
  const r = await setPlan('Pro', 'monthly');
  assert(r.status === 200 && r.body.plan === 'Pro' && r.body.billingCycle === 'monthly', `set Pro ${r.status}: ${r.body.error || ''}`);
  assert(r.body.validUntil === istDate(30), `valid till ${r.body.validUntil}, expected ${istDate(30)}`);
  const u = await usage();
  assert(u.state === 'active' && u.effectivePlan === 'Pro', `state ${u.state}`);
  assert((await newArrival(54)).status === 201, 'gaadi saves again');
  const staff = await addStaff(2);
  assert(staff.status === 201, `staff ${staff.status}: ${staff.body.error || ''}`);
  assert((await api('GET', '/ledger/trial-balance', null, token)).status === 200, 'trial balance back');
});

await test('Changing plan again keeps the running paid period', async () => {
  const r = await setPlan('Enterprise', 'monthly');
  assert(r.status === 200 && r.body.validUntil === istDate(30), `valid till ${r.body.validUntil}`);
  const bad = await setPlan('Platinum');
  assert(bad.status === 400, `unknown plan ${bad.status}`);
});

await test('Super admin metrics: revenue and plan mix from the real plans', async () => {
  const m = (await api('GET', '/admin/metrics', null, superToken)).body;
  assert(typeof m.estimatedMrr === 'number' && m.estimatedMrr >= 4999, `mrr ${m.estimatedMrr}`);
  assert(m.planCounts && typeof m.planCounts.Enterprise === 'number' && m.planCounts.Enterprise >= 1, `plan counts ${JSON.stringify(m.planCounts)}`);
  assert(m.stateCounts && typeof m.trialCount === 'number', 'state counts');
});

await test('Agency list for the super admin carries each plan state', async () => {
  const list = (await api('GET', '/admin/tenants', null, superToken)).body;
  const mine = list.find(t => t.id === tenantId);
  assert(mine?.plan_state?.plan === 'Enterprise', `plan state ${JSON.stringify(mine?.plan_state)}`);
});

// ───────────────────────── One-time move of old plans ─────────────────────────
console.log('\n══ Old plans moved ══');
await test('No agency is left on an old plan name; old ones got at least 30 days', async () => {
  const list = (await api('GET', '/admin/tenants', null, superToken)).body;
  const old = list.filter(t => ['monthly', 'yearly', 'trial'].includes(String(t.plan || '').toLowerCase()));
  assert(old.length === 0, `still on old plans: ${old.map(t => `${t.id}:${t.plan}`).join(', ')}`);
  const sgfc = list.find(t => t.id === 'tenant-sgfc');
  if (sgfc) {
    assert(sgfc.plan === 'Pro', `sgfc plan ${sgfc.plan}`);
    assert(String(sgfc.valid_until).slice(0, 10) >= istDate(29), `sgfc valid till ${sgfc.valid_until}`);
    assert(sgfc.plan_state.state === 'active', `sgfc state ${sgfc.plan_state.state}`);
  }
});

console.log(`\n Passed: ${passed}   Failed: ${failed}   Total: ${passed + failed}`);
process.exit(failed ? 1 : 0);
