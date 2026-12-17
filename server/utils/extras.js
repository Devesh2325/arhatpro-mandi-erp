// The four optional parts of the app ("extras"): crates, chambers / cold storage, the driver's
// freight account and the agent (dalal). Each shows only when
//   1. the owner switched it on (tenants.workspace_config, Settings > My work), and
//   2. the agency may use it: its plan includes 'extras' (Pro, Enterprise, the Pro trial),
//      or the super admin set it 'on' for this agency (tenants.feature_overrides).
// The super admin can also set one 'off', which hides it whatever the plan.
const { hasFeature } = require('./plans');

const EXTRAS = ['showCrates', 'showChambers', 'showDriverFreight', 'showAgent'];
const OVERRIDE_VALUES = ['on', 'off'];

// { showCrates: 'on', showAgent: 'off' } from the stored JSON; anything else is left out
function parseOverrides(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { value = null; }
  }
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of EXTRAS) if (OVERRIDE_VALUES.includes(value[key])) out[key] = value[key];
  return out;
}

// Which extras the agency may use: { showCrates: true, ... }
function extrasAllowed(row, effectivePlan) {
  const overrides = parseOverrides(row?.feature_overrides);
  const byPlan = hasFeature(effectivePlan, 'extras');
  const out = {};
  for (const key of EXTRAS) out[key] = overrides[key] === 'on' || (overrides[key] !== 'off' && byPlan);
  return out;
}

module.exports = { EXTRAS, OVERRIDE_VALUES, parseOverrides, extrasAllowed };
