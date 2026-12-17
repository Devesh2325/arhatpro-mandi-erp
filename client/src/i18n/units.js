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

// The word to put after a count: "50 crates", "12 sacks". Known packings by their name; a
// custom unit without its "(20kg)" part; no unit at all: "units".
// (Hindi words match units saved in Hindi by older versions)
const SHORT_KEYS = [
  [/crate|क्रेट/i, 'units.shortCrate'], // i18n-ignore — matches saved values
  [/box|peti|पेटी/i, 'units.shortBox'], // i18n-ignore — matches saved values
  [/sack|bag|bori|बोरी/i, 'units.shortSack'], // i18n-ignore — matches saved values
  [/quintal|क्विंटल/i, 'units.shortQuintal'], // i18n-ignore — matches saved values
  [/bunch|घहर/i, 'units.shortBunch'], // i18n-ignore — matches saved values
  [/piece|नग/i, 'units.shortPieces'], // i18n-ignore — matches saved values
  [/^\s*(kg|kgs|kilo)\b|किलो/i, 'units.shortKg'] // i18n-ignore — matches saved values
];
export function unitShort(value, t) {
  const text = String(value || '').trim();
  if (!text) return t('units.shortUnits');
  const hit = SHORT_KEYS.find(([re]) => re.test(text));
  return hit ? t(hit[1]) : (text.replace(/\s*\(.*?\)\s*/g, ' ').trim() || t('units.shortUnits'));
}

// One word for a list of rows that may use different units: theirs if they all agree, else "units"
export function commonUnitShort(units, t) {
  const words = new Set(units.filter(Boolean).map(u => unitShort(u, t)));
  return words.size === 1 ? [...words][0] : t('units.shortUnits');
}
