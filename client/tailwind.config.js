import defaultColors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

// Light / dark mode
// ----------------
// Every palette colour is read from a CSS variable, with separate variables for backgrounds,
// text and borders. In light mode they hold Tailwind's normal values (so nothing changes);
// with <html class="dark"> they are swapped: light backgrounds become dark surfaces, dark text
// becomes light text and borders become subtle lines. Solid colour buttons (500-950 backgrounds)
// keep their colour. Screens need no dark: classes, and print always uses light mode.

const FAMILIES = ['slate', 'gray', 'zinc', 'neutral', 'stone', 'red', 'orange', 'amber', 'yellow', 'lime', 'green',
  'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'];
const NEUTRALS = new Set(['slate', 'gray', 'zinc', 'neutral', 'stone']);
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];

const toRgb = (hex) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const triplet = (rgb) => rgb.map(Math.round).join(' ');
const mix = (a, b, w) => { const x = toRgb(a), y = toRgb(b); return x.map((v, i) => v * w + y[i] * (1 - w)); };

// Dark-mode surfaces
const CARD = '#131c2f';   // bg-white
const PAGE = '#0b1220';   // bg-slate-100 / bg-gray-100 (page)
// 700-950: dark buttons / panels of light mode, kept a step lighter than cards so they stand out
const NEUTRAL_BG = { 50: '#172236', 100: PAGE, 200: '#1e2a40', 300: '#2a3851', 700: '#46546e', 800: '#3b4863', 900: '#334058', 950: '#27334a' };
const NEUTRAL_TEXT = { 300: '#94a3b8', 400: '#8291a7', 500: '#94a3b8', 600: '#a8b5c7', 700: '#cbd5e1', 800: '#e2e8f0', 900: '#f1f5f9', 950: '#f8fafc' };
const NEUTRAL_BORDER = { 50: '#182338', 100: '#1c2840', 200: '#26334b', 300: '#334260', 400: '#475569' };

const darkValue = (kind, fam, shade) => {
  const c = defaultColors[fam];
  const s = Number(shade);
  if (NEUTRALS.has(fam)) {
    if (kind === 'bg') return NEUTRAL_BG[s] ? toRgb(NEUTRAL_BG[s]) : toRgb(c[shade]);
    if (kind === 'text') return NEUTRAL_TEXT[s] ? toRgb(NEUTRAL_TEXT[s]) : toRgb(c[shade]);
    return NEUTRAL_BORDER[s] ? toRgb(NEUTRAL_BORDER[s]) : toRgb(c[shade]);
  }
  if (kind === 'bg') {
    if (s === 50) return mix(c['900'], CARD, 0.28);
    if (s === 100) return mix(c['900'], CARD, 0.45);
    if (s === 200) return mix(c['800'], CARD, 0.6);
    if (s === 300) return mix(c['700'], CARD, 0.8);
    return toRgb(c[shade]);
  }
  if (kind === 'text') {
    if (s >= 900) return toRgb(c['100']);
    if (s === 800) return toRgb(c['200']);
    if (s === 700) return toRgb(c['300']);
    if (s >= 400 && s <= 600) return toRgb(c['400']);
    return toRgb(c[shade]);
  }
  if (s <= 100) return mix(c['800'], CARD, 0.45);
  if (s === 200) return mix(c['800'], CARD, 0.7);
  if (s === 300) return toRgb(c['700']);
  if (s === 400) return toRgb(c['600']);
  return toRgb(c[shade]);
};

const KINDS = ['bg', 'text', 'border'];
const varName = (kind, key) => `--c-${kind}-${key}`;

const palette = (kind) => {
  const out = {
    inherit: 'inherit', current: 'currentColor', transparent: 'transparent', black: '#000',
    white: `rgb(var(${varName(kind, 'white')}) / <alpha-value>)`
  };
  for (const fam of FAMILIES) {
    out[fam] = Object.fromEntries(SHADES.map(s => [s, `rgb(var(${varName(kind, `${fam}-${s}`)}) / <alpha-value>)`]));
  }
  // Older brand colour name, kept for any screen still using it
  out.mandi = { 50: out.green[50], 100: out.green[100], 600: out.green[600], 700: out.green[700], 800: out.green[800], 900: out.green[900] };
  return out;
};

const colorVariables = plugin(({ addBase }) => {
  const light = {};
  const dark = {};
  for (const kind of KINDS) {
    light[varName(kind, 'white')] = '255 255 255';
    dark[varName(kind, 'white')] = kind === 'bg' ? triplet(toRgb(CARD)) : kind === 'text' ? '255 255 255' : triplet(toRgb(NEUTRAL_BORDER[200]));
    for (const fam of FAMILIES) {
      for (const s of SHADES) {
        light[varName(kind, `${fam}-${s}`)] = triplet(toRgb(defaultColors[fam][s]));
        dark[varName(kind, `${fam}-${s}`)] = triplet(darkValue(kind, fam, s));
      }
    }
  }
  addBase({
    ':root': light,
    '@media screen': { 'html.dark': { ...dark, colorScheme: 'dark' } }
  });
});

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    backgroundColor: palette('bg'),
    gradientColorStops: palette('bg'),
    textColor: palette('text'),
    placeholderColor: palette('text'),
    borderColor: { ...palette('border'), DEFAULT: `rgb(var(${varName('border', 'gray-200')}) / <alpha-value>)` },
    divideColor: { ...palette('border'), DEFAULT: `rgb(var(${varName('border', 'gray-200')}) / <alpha-value>)` },
    extend: {
      // "font-mono" on amounts and lot numbers uses the body font; digits still line up
      // because the body uses tabular numbers (src/index.css)
      fontFamily: {
        mono: ['inherit']
      },
      colors: {
        mandi: {
          50: '#f0fdf4',
          100: '#dcfce7',
          600: '#16a34a',
          700: '#15803d',
          800: '#166534',
          900: '#14532d'
        }
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' }
        },
        'modal-in': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.98)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' }
        }
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'modal-in': 'modal-in 180ms ease-out'
      }
    },
  },
  plugins: [colorVariables],
}
