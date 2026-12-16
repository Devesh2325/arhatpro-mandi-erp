#!/usr/bin/env node
/**
 * i18n guard — run with `npm run check:i18n` (client workspace).
 *
 * Fails (exit 1) when:
 *   - en.json and hi.json do not contain exactly the same keys, a value is empty,
 *     or an English value contains Hindi text
 *   - a component calls t('some.key') that does not exist in en.json
 *   - a component uses the old inline form t('English', 'हिन्दी')
 *   - a component switches language by hand (isHindi, language === 'hi', labelHi ...)
 *   - Hindi (Devanagari) text is written anywhere in source code
 *   - English UI text is written directly in a component: JSX text, text attributes
 *     (placeholder, title, alt, aria-label, label), strings rendered from {cond ? 'a' : 'b'},
 *     alert()/confirm() messages, and UI-ish object fields (text, label, title, desc, ...),
 *     also short examples like placeholder="e.g. 10" and placeholder={c ? 'e.g. A' : 'e.g. B'}
 *
 * Literal text that is intentionally not translated (brand name, sample data shown as a
 * placeholder, a code) is allowed on a line ending with  // i18n-ignore  or containing
 * {/* i18n-ignore *\/}.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from '@babel/parser';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const I18N = path.join(ROOT, 'i18n');
const LANGS = ['en', 'hi'];
const DEVANAGARI = /[ऀ-ॿ]/;
const WORDY = /[A-Za-z]{2,}/;
// Text a user reads: a word, or a short example such as "e.g. 10" (no 2-letter word in it)
const isText = s => WORDY.test(s) || /\be\.g\./i.test(s);

const errors = [];
const warnings = [];

// ---------------------------------------------------------------- dictionaries
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

const dicts = Object.fromEntries(LANGS.map(l => [l, flatten(JSON.parse(fs.readFileSync(path.join(I18N, `${l}.json`), 'utf8')))]));
const enKeys = new Set(Object.keys(dicts.en));
const placeholders = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

for (const lang of LANGS) {
  for (const key of Object.keys(dicts[lang])) {
    if (!enKeys.has(key)) errors.push(`${lang}.json: key "${key}" is not in en.json`);
    const v = dicts[lang][key];
    if (typeof v !== 'string' || !v.trim()) errors.push(`${lang}.json: key "${key}" is empty`);
    else if (lang !== 'en' && placeholders(v) !== placeholders(dicts.en[key])) {
      errors.push(`${lang}.json: "${key}" placeholders {${placeholders(v)}} differ from en {${placeholders(dicts.en[key])}}`);
    }
  }
  for (const key of enKeys) if (!(key in dicts[lang])) errors.push(`${lang}.json: missing key "${key}"`);
}
for (const [key, value] of Object.entries(dicts.en)) {
  if (DEVANAGARI.test(value)) errors.push(`en.json: "${key}" contains Hindi text: ${value}`);
}

// ---------------------------------------------------------------- source scan
const walkFiles = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) return walkFiles(p);
  return /\.(jsx|js)$/.test(e.name) ? [p] : [];
});

const TEXT_ATTRS = new Set(['placeholder', 'title', 'alt', 'aria-label', 'label']);
const UI_PROPS = new Set(['text', 'label', 'title', 'desc', 'description', 'message', 'tag', 'labelEn', 'labelHi', 'nameHi', 'hindi', 'businessTitleHi', 'subtitle', 'status', 'hint', 'features']);
const DIALOG_FNS = new Set(['alert', 'confirm', 'prompt', 'setError', 'setSuccess']);
const usedKeys = new Set();
// serverMsg.* is looked up by matching the server's English text (utils/serverText.js), never by key
const dynamicPrefixes = new Set(['serverMsg.']);

function visit(node, parent, fn) {
  if (!node || typeof node.type !== 'string') return;
  fn(node, parent);
  for (const key of Object.keys(node)) {
    if (key === '_parent' || key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'leadingComments' || key === 'trailingComments') continue;
    const child = node[key];
    if (Array.isArray(child)) child.forEach(c => c && typeof c.type === 'string' && (c._parent = node, visit(c, node, fn)));
    else if (child && typeof child.type === 'string') { child._parent = node; visit(child, node, fn); }
  }
}

const insideJsxChild = node => {
  // true when a string is rendered as content (not a className / key / value attr)
  for (let n = node._parent; n; n = n._parent) {
    if (n.type === 'JSXAttribute') return TEXT_ATTRS.has(n.name?.name);
    if (n.type === 'JSXExpressionContainer') {
      // placeholder={cond ? 'a' : 'b'} is shown to the user just like a child is
      if (n._parent?.type === 'JSXAttribute') return TEXT_ATTRS.has(n._parent.name?.name);
      return n._parent?.type === 'JSXElement' || n._parent?.type === 'JSXFragment';
    }
    if (n.type === 'CallExpression' || n.type === 'ObjectExpression' || n.type === 'ArrayExpression' || n.type === 'BinaryExpression' && n.operator !== '+') return false;
    if (/Function|Statement|Declaration/.test(n.type)) return false;
  }
  return false;
};

const stringValue = n => n.type === 'StringLiteral' ? n.value
  : n.type === 'TemplateLiteral' ? n.quasis.map(q => q.value.cooked).join(' ')
  : null;

// Literal text an expression can evaluate to: 'a', 'a' + x, x || 'a', c ? 'a' : 'b'
const textOperands = n => {
  if (!n) return [];
  const s = stringValue(n);
  if (s !== null) return [s];
  if (n.type === 'BinaryExpression' && n.operator === '+') return [...textOperands(n.left), ...textOperands(n.right)];
  if (n.type === 'LogicalExpression') return textOperands(n.right);
  if (n.type === 'ConditionalExpression') return [...textOperands(n.consequent), ...textOperands(n.alternate)];
  return [];
};

for (const file of walkFiles(ROOT)) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel === 'context/LanguageContext.jsx') continue;
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\r?\n/);
  const ignored = line => /i18n-ignore/.test(lines[line - 1] || '');
  const report = (node, msg) => {
    const line = node.loc.start.line;
    if (!ignored(line)) errors.push(`${rel}:${line}: ${msg}`);
  };

  let ast;
  try {
    ast = parse(src, { sourceType: 'module', plugins: ['jsx'], errorRecovery: true });
  } catch (e) {
    errors.push(`${rel}: cannot parse (${e.message})`);
    continue;
  }

  visit(ast.program, null, (node) => {
    // t('key') usage
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 't') {
      const [a, b] = node.arguments;
      if (a?.type === 'StringLiteral') {
        usedKeys.add(a.value);
        if (!enKeys.has(a.value)) report(node, `unknown translation key "${a.value}"`);
      } else if (a?.type === 'TemplateLiteral') {
        dynamicPrefixes.add(a.quasis[0].value.cooked);
      }
      if (b && (b.type === 'StringLiteral' || b.type === 'TemplateLiteral')) report(node, `inline t('English', 'Hindi') — move the text to the dictionaries`);
      return;
    }
    if (node.type === 'Identifier' && (node.name === 'isHindi' || node.name === 'labelHi')) {
      report(node, `manual language switch "${node.name}" — use t() or localize()`);
    }
    if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator)) {
      const sides = [node.left, node.right];
      if (sides.some(s => s.type === 'Identifier' && s.name === 'language') && sides.some(s => s.type === 'StringLiteral' && s.value === 'hi')) {
        report(node, `manual language switch (language === 'hi') — use t() or localize()`);
      }
    }

    const value = stringValue(node);
    if (node.type === 'StringLiteral' && enKeys.has(node.value)) usedKeys.add(node.value); // key held in a lookup map
    if (value !== null && DEVANAGARI.test(value)) {
      report(node, `hardcoded Hindi text: "${value.slice(0, 70)}"`);
      return;
    }

    if (node.type === 'JSXText') {
      const text = node.value.replace(/\s+/g, ' ').trim();
      if (WORDY.test(text)) report(node, `hardcoded JSX text: "${text.slice(0, 70)}"`);
      else if (DEVANAGARI.test(text)) report(node, `hardcoded Hindi JSX text: "${text.slice(0, 70)}"`);
      return;
    }
    if (node.type === 'JSXAttribute' && TEXT_ATTRS.has(node.name?.name) && node.value?.type === 'StringLiteral' && isText(node.value.value)) {
      report(node, `hardcoded ${node.name.name}="${node.value.value.slice(0, 70)}"`);
      return;
    }
    if (value !== null && isText(value) && /\s|[A-Z]/.test(value) && insideJsxChild(node)) {
      report(node, `hardcoded rendered string: "${value.slice(0, 70)}"`);
      return;
    }
    if (node.type === 'CallExpression') {
      const callee = node.callee.type === 'MemberExpression' ? node.callee.property.name : node.callee.name;
      const arg = node.arguments[0];
      const argText = textOperands(arg).find(s => WORDY.test(s));
      if (DIALOG_FNS.has(callee) && argText) report(node, `hardcoded ${callee}() message: "${argText.slice(0, 70)}"`);
    }
    if (node.type === 'ObjectProperty' && UI_PROPS.has(node.key?.name ?? node.key?.value)) {
      const v = node.value;
      const vt = textOperands(v).find(s => WORDY.test(s) && /\s/.test(s.trim()));
      if (vt) report(node, `hardcoded "${node.key.name ?? node.key.value}" text: "${vt.slice(0, 70)}"`);
      if (v.type === 'ArrayExpression') v.elements.forEach(el => { const s = el && stringValue(el); if (s && WORDY.test(s)) report(el, `hardcoded list text: "${s.slice(0, 70)}"`); });
    }
  });
}

for (const key of enKeys) {
  if (!usedKeys.has(key) && ![...dynamicPrefixes].some(p => p && key.startsWith(p))) warnings.push(`unused key "${key}"`);
}

if (warnings.length && process.argv.includes('--verbose')) {
  console.log(`\n${warnings.length} warning(s):`);
  warnings.forEach(w => console.log('  ⚠ ' + w));
}
if (errors.length) {
  console.error(`\n✗ i18n check failed with ${errors.length} problem(s):`);
  errors.forEach(e => console.error('  ' + e));
  process.exit(1);
}
console.log(`✓ i18n check passed — ${enKeys.size} keys in ${LANGS.join(' + ')}${warnings.length ? `, ${warnings.length} unused (see --verbose)` : ''}.`);
