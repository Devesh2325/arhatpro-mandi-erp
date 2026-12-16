import React from 'react';

// A small, safe Markdown renderer for blog posts. It builds React elements (never raw HTML), and
// links / images are kept only for http(s), mailto and same-site addresses.
//
// Blocks:  # / ## / ### headings, paragraphs (blank line between), - or * lists, 1. lists,
//          > quotes, --- divider, ![alt](https://...) picture on its own line
// Inline:  **bold**, *italic*, `code`, [text](https://...)

const SAFE_LINK = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;
const SAFE_IMAGE = /^(https:\/\/|\/(?!\/)|data:image\/(png|jpe?g|webp|gif);base64,)/i;

function renderInline(text, keyBase) {
  const out = [];
  const re = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\))/g;
  let last = 0;
  let m;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith('**')) {
      out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('`')) {
      out.push(<code key={key} className="px-1 py-0.5 rounded bg-slate-100 text-[0.9em] font-mono">{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('[')) {
      const label = tok.slice(1, tok.indexOf(']('));
      const href = tok.slice(tok.indexOf('](') + 2, -1);
      if (SAFE_LINK.test(href)) {
        const external = /^https?:\/\//i.test(href);
        out.push(
          <a key={key} href={href} className="text-emerald-700 font-semibold underline underline-offset-2 hover:text-emerald-900"
            {...(external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}>
            {label}
          </a>
        );
      } else {
        out.push(label);
      }
    } else {
      out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// Lines of one paragraph, with single line breaks kept
function renderLines(lines, keyBase) {
  const out = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push(<br key={`${keyBase}-br${i}`} />);
    out.push(...renderInline(line, `${keyBase}-l${i}`));
  });
  return out;
}

export function renderMarkdown(source) {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    const key = `b${k++}`;

    if (!trimmed) { i++; continue; }

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const cls = level === 1 ? 'text-2xl sm:text-3xl font-black mt-8 mb-3' : level === 2 ? 'text-xl sm:text-2xl font-black mt-8 mb-3' : 'text-lg font-bold mt-6 mb-2';
      const Tag = level === 1 ? 'h2' : level === 2 ? 'h3' : 'h4';
      blocks.push(<Tag key={key} className={`${cls} text-slate-900`}>{renderInline(heading[2], key)}</Tag>);
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(<hr key={key} className="my-8 border-slate-200" />);
      i++;
      continue;
    }

    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (image) {
      if (SAFE_IMAGE.test(image[2])) {
        blocks.push(
          <figure key={key} className="my-6">
            <img src={image[2]} alt={image[1]} loading="lazy" className="w-full rounded-2xl border border-slate-200" />
            {image[1] && <figcaption className="text-xs text-slate-500 text-center mt-2">{image[1]}</figcaption>}
          </figure>
        );
      }
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
      const ordered = /^\d+[.)]\s+/.test(trimmed);
      const itemRe = ordered ? /^\d+[.)]\s+(.*)$/ : /^[-*]\s+(.*)$/;
      const items = [];
      while (i < lines.length && itemRe.test(lines[i].trim())) {
        items.push(itemRe.exec(lines[i].trim())[1]);
        i++;
      }
      const ListTag = ordered ? 'ol' : 'ul';
      blocks.push(
        <ListTag key={key} className={`my-4 pl-6 space-y-1.5 ${ordered ? 'list-decimal' : 'list-disc'} marker:text-emerald-600`}>
          {items.map((it, j) => <li key={j}>{renderInline(it, `${key}-${j}`)}</li>)}
        </ListTag>
      );
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quote = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote key={key} className="my-5 pl-4 border-l-4 border-emerald-500 text-slate-700 italic">
          {renderLines(quote, key)}
        </blockquote>
      );
      continue;
    }

    // Paragraph: up to the next blank line or block
    const para = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (!t || /^(#{1,3})\s+/.test(t) || /^[-*]\s+/.test(t) || /^\d+[.)]\s+/.test(t) || t.startsWith('>') || /^(-{3,}|\*{3,})$/.test(t) || /^!\[[^\]]*\]\([^)\s]+\)$/.test(t)) break;
      para.push(t);
      i++;
    }
    if (!para.length) { para.push(trimmed); i++; } // never stall on an unexpected line
    blocks.push(<p key={key} className="my-4 leading-relaxed">{renderLines(para, key)}</p>);
  }

  return blocks;
}

export default function Markdown({ source, className = '' }) {
  return <div className={`text-slate-800 text-[15px] ${className}`}>{renderMarkdown(source)}</div>;
}
