import React, { useRef, useState } from 'react';
import {
  Bold, Italic, Heading2, Heading3, List, ListOrdered, Quote, Link2, Image as ImageIcon, Minus,
  PenLine, Columns2, Eye
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import Markdown from '../utils/markdown';

// Line prefixes the toolbar adds or removes (one kind at a time)
const ANY_PREFIX = /^(#{1,3}\s+|[-*]\s+|\d+[.)]\s+|>\s?)/;
const SAFE_URL = /^(https?:\/\/[^\s)]+|\/[^\s)]*)$/i;

const countWords = (text) => (String(text || '').trim().match(/\S+/g) || []).length;

/**
 * Post body editor: a formatting toolbar on top of a plain text box (simple Markdown, the same the
 * blog shows), with write / side-by-side / preview views, word count and keyboard shortcuts.
 * Toolbar changes go through the browser's own typing, so Ctrl+Z undoes them too.
 */
export default function MarkdownEditor({ value, onChange, onSave, placeholder, rows = 22 }) {
  const { t } = useLanguage();
  const ref = useRef(null);
  const [view, setView] = useState('write'); // write | split | preview

  // Replace value[from..to] with text, then select selStart..selEnd
  const replace = (from, to, text, selStart, selEnd) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(from, to);
    let done = false;
    try {
      done = document.execCommand('insertText', false, text);
    } catch {
      done = false;
    }
    if (!done || el.value !== value.slice(0, from) + text + value.slice(to)) {
      onChange(value.slice(0, from) + text + value.slice(to));
    }
    requestAnimationFrame(() => {
      if (ref.current) {
        ref.current.focus();
        ref.current.setSelectionRange(selStart, selEnd);
      }
    });
  };

  const selection = () => {
    const el = ref.current;
    return el ? [el.selectionStart, el.selectionEnd] : [value.length, value.length];
  };

  // **bold**, *italic*: wraps the selection (or a sample word), or unwraps it if already wrapped
  const wrap = (mark, sampleKey) => {
    const [s, e] = selection();
    const selected = value.slice(s, e);
    const m = mark.length;
    if (value.slice(s - m, s) === mark && value.slice(e, e + m) === mark && !(mark === '*' && value.slice(s - 2, s) === '**')) {
      replace(s - m, e + m, selected, s - m, e - m);
      return;
    }
    const text = selected || t(sampleKey);
    replace(s, e, `${mark}${text}${mark}`, s + m, s + m + text.length);
  };

  // Headings, lists, quotes: on every selected line; again removes it
  const prefixLines = (kind) => {
    const [s, e0] = selection();
    const e = e0 > s && value[e0 - 1] === '\n' ? e0 - 1 : e0;
    const start = value.lastIndexOf('\n', s - 1) + 1;
    const endIdx = value.indexOf('\n', e);
    const end = endIdx === -1 ? value.length : endIdx;
    const lines = value.slice(start, end).split('\n');
    const prefixFor = (i) => (kind === 'ol' ? `${i + 1}. ` : kind);
    const has = (line) => (kind === 'ol' ? /^\d+[.)]\s+/.test(line) : line.startsWith(kind));
    const filled = lines.filter(l => l.trim());
    const allHave = filled.length > 0 && filled.every(has);
    let n = 0;
    const next = lines.map((line) => {
      if (!line.trim()) return line;
      const bare = line.replace(ANY_PREFIX, '');
      return allHave ? bare : `${prefixFor(n++)}${bare}`;
    }).join('\n');
    replace(start, end, next, start, start + next.length);
  };

  const askUrl = (promptKey) => {
    const url = window.prompt(t(promptKey), 'https://');
    if (url === null) return null;
    const clean = url.trim();
    if (!SAFE_URL.test(clean) || clean === 'https://') {
      window.alert(t('blogAdmin.badLink'));
      return null;
    }
    return clean;
  };

  const link = () => {
    const [s, e] = selection();
    const url = askUrl('blogAdmin.linkPrompt');
    if (!url) return;
    const label = value.slice(s, e) || t('blogAdmin.linkText');
    const text = `[${label}](${url})`;
    replace(s, e, text, s + 1, s + 1 + label.length);
  };

  // Blocks (picture, divider) go on their own line, with an empty line around them
  const insertBlock = (block) => {
    const [s, e] = selection();
    const before = value.slice(0, s);
    const after = value.slice(e);
    const lead = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trail = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const text = `${lead}${block}${trail}`;
    const caret = s + text.length;
    replace(s, e, text, caret, caret);
  };

  const image = () => {
    const [s, e] = selection();
    const url = askUrl('blogAdmin.imagePrompt');
    if (!url) return;
    const alt = value.slice(s, e).replace(/[[\]\n]/g, ' ').trim();
    insertBlock(`![${alt}](${url})`);
  };

  const onKeyDown = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'b') { e.preventDefault(); wrap('**', 'blogAdmin.boldText'); }
    else if (key === 'i') { e.preventDefault(); wrap('*', 'blogAdmin.italicText'); }
    else if (key === 'k') { e.preventDefault(); link(); }
    else if (key === 's' && onSave) { e.preventDefault(); onSave(); }
  };

  const tools = [
    { key: 'b', icon: Bold, label: 'blogAdmin.tbBold', run: () => wrap('**', 'blogAdmin.boldText') },
    { key: 'i', icon: Italic, label: 'blogAdmin.tbItalic', run: () => wrap('*', 'blogAdmin.italicText') },
    { key: 'sep1' },
    { key: 'h2', icon: Heading2, label: 'blogAdmin.tbH2', run: () => prefixLines('## ') },
    { key: 'h3', icon: Heading3, label: 'blogAdmin.tbH3', run: () => prefixLines('### ') },
    { key: 'ul', icon: List, label: 'blogAdmin.tbBullet', run: () => prefixLines('- ') },
    { key: 'ol', icon: ListOrdered, label: 'blogAdmin.tbNumbered', run: () => prefixLines('ol') },
    { key: 'q', icon: Quote, label: 'blogAdmin.tbQuote', run: () => prefixLines('> ') },
    { key: 'sep2' },
    { key: 'link', icon: Link2, label: 'blogAdmin.tbLink', run: link },
    { key: 'img', icon: ImageIcon, label: 'blogAdmin.tbImage', run: image },
    { key: 'hr', icon: Minus, label: 'blogAdmin.tbDivider', run: () => insertBlock('---') }
  ];
  const views = [
    { id: 'write', icon: PenLine, label: 'blogAdmin.write' },
    { id: 'split', icon: Columns2, label: 'blogAdmin.split' },
    { id: 'preview', icon: Eye, label: 'blogAdmin.preview' }
  ];

  const words = countWords(value);
  const textArea = (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      rows={rows}
      placeholder={placeholder}
      spellCheck
      className="w-full h-full min-h-[24rem] px-4 py-3 text-[14px] leading-relaxed font-mono text-slate-800 outline-none resize-y bg-white"
    />
  );
  const preview = (
    <div className="h-full min-h-[24rem] max-h-[70vh] overflow-y-auto px-5 py-4 bg-slate-50">
      {value.trim()
        ? <Markdown source={value} />
        : <div className="text-sm text-slate-400">{t('blogAdmin.previewEmpty')}</div>}
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-300 overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 border-b border-slate-200 bg-slate-50">
        <div className="flex flex-wrap items-center gap-0.5">
          {tools.map(tool => (tool.icon ? (
            <button
              key={tool.key}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { if (view === 'preview') setView('write'); tool.run(); }}
              title={t(tool.label)}
              aria-label={t(tool.label)}
              className="p-1.5 rounded-md text-slate-600 hover:bg-white hover:text-indigo-700 hover:shadow-xs"
            >
              <tool.icon className="w-4 h-4" />
            </button>
          ) : <span key={tool.key} className="w-px h-5 bg-slate-300 mx-1" aria-hidden="true" />))}
        </div>
        <div className="flex items-center gap-0.5 bg-white border border-slate-200 rounded-lg p-0.5">
          {views.map(v => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold ${
                view === v.id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <v.icon className="w-3.5 h-3.5" /> <span className="hidden sm:inline">{t(v.label)}</span>
            </button>
          ))}
        </div>
      </div>

      {view === 'write' && textArea}
      {view === 'preview' && preview}
      {view === 'split' && (
        <div className="grid lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {textArea}
          {preview}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-200 bg-slate-50 text-[10px] text-slate-500">
        <span>{t('blogAdmin.words', { words, minutes: Math.max(1, Math.round(words / 200)) })}</span>
        <span>{t('blogAdmin.shortcutHelp')}</span>
      </div>
    </div>
  );
}
