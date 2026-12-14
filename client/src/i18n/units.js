// Packing units are stored as plain strings (tenant workspace_config, commodity default_unit).
// Known values map to a dictionary key so they display in the active language;
// anything else is a custom unit typed by the user and is shown as entered.
const UNIT_KEYS = {
  'Banana Crate (15kg)': 'units.bananaCrate15',
  'Sack (50kg)': 'units.sack50',
  'Quintal (100kg)': 'units.quintal100',
  'Quintal (क्विंटल)': 'units.quintal100', // i18n-ignore — legacy saved value
  'Box (20kg)': 'units.box20',
  'Kg': 'units.kg',
  'Pieces/Kg': 'units.piecesKg'
};

export function unitLabel(value, t) {
  const key = UNIT_KEYS[value];
  return key ? t(key) : (value || '');
}
