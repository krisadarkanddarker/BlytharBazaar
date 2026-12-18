// Renders Discord message formatting as site markup.
// Supported: **bold**, *italic*, _italic_, __underline__, ~~strike~~,
// ||spoiler||, `inline code`, ```code blocks```, #/##/### headers,
// - or * bullet lists, 1. numbered lists, > quotes, [label](url) links,
// bare URLs, custom emoji <:name:id>/<a:name:id>, and mentions
// <@id>/<@&id>/<#id> (rendered as styled @user/@role/#channel text).

import React from 'react';

// Order matters: longer/specific markers must precede their shorter
// counterparts (__ before _, ** before *, || before *).
const INLINE_RE = /(\|\|[\s\S]+?\|\||\*\*[\s\S]+?\*\*|__[\s\S]+?__|~~[\s\S]+?~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]|<a?:\w{2,32}:\d+>|<@!?\d+>|<@&\d+>|<#\d+>|\*[^*\n]+?\*|_[^_\n]+?_)/g;

const linkCls = 'text-[#8f9cf5] underline underline-offset-2 hover:text-[#b9c2ff]';
const mentionCls = 'text-[#b9c2ff] bg-[#8f9cf5]/15 rounded px-0.5';
const codeCls = 'bg-black/40 text-[#e8e0c8] rounded px-1 py-0.5 text-[0.85em] font-mono';

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  const parts = text.split(INLINE_RE);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    if (!t) continue;
    const k = `${keyBase}-${i}`;
    if (t.startsWith('||') && t.endsWith('||')) {
      out.push(<span key={k} className="bg-white/20 hover:bg-transparent text-transparent hover:text-inherit rounded px-1 transition-colors cursor-pointer" title="Spoiler">{renderInline(t.slice(2, -2), k)}</span>);
    } else if (t.startsWith('**') && t.endsWith('**')) {
      out.push(<strong key={k} className="font-bold text-[#f3ecd0]">{renderInline(t.slice(2, -2), k)}</strong>);
    } else if (t.startsWith('__') && t.endsWith('__')) {
      out.push(<u key={k} className="underline">{renderInline(t.slice(2, -2), k)}</u>);
    } else if (t.startsWith('~~') && t.endsWith('~~')) {
      out.push(<s key={k} className="opacity-60">{renderInline(t.slice(2, -2), k)}</s>);
    } else if (t.startsWith('`') && t.endsWith('`')) {
      out.push(<code key={k} className={codeCls}>{t.slice(1, -1)}</code>);
    } else if (t.startsWith('[') && t.includes('](')) {
      const m = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      out.push(m && /^https?:\/\//.test(m[2]) ? <a key={k} href={m[2]} target="_blank" rel="noopener noreferrer" className={linkCls} onClick={e => e.stopPropagation()}>{renderInline(m[1], k)}</a> : t);
    } else if (/^https?:\/\//.test(t)) {
      out.push(<a key={k} href={t} target="_blank" rel="noopener noreferrer" className={linkCls} onClick={e => e.stopPropagation()}>{t}</a>);
    } else if (/^<a?:/.test(t)) {
      const m = t.match(/^<(a?):(\w+):(\d+)>$/);
      out.push(m
        // eslint-disable-next-line @next/next/no-img-element
        ? <img key={k} src={`https://cdn.discordapp.com/emojis/${m[3]}.${m[1] === 'a' ? 'gif' : 'png'}?size=48`} alt={`:${m[2]}:`} className="inline-block h-5 w-5 align-[-0.25em] object-contain" />
        : t);
    } else if (t.startsWith('<@&')) {
      out.push(<span key={k} className={mentionCls}>@role</span>);
    } else if (t.startsWith('<@')) {
      out.push(<span key={k} className={mentionCls}>@user</span>);
    } else if (t.startsWith('<#')) {
      out.push(<span key={k} className={mentionCls}>#channel</span>);
    } else if (t.startsWith('*') && t.endsWith('*') && t.length > 2) {
      out.push(<em key={k}>{renderInline(t.slice(1, -1), k)}</em>);
    } else if (t.startsWith('_') && t.endsWith('_') && t.length > 2) {
      out.push(<em key={k}>{renderInline(t.slice(1, -1), k)}</em>);
    } else {
      out.push(t);
    }
  }
  return out;
}

export function renderDiscordMd(text: string): React.ReactNode[] {
  const lines = String(text || '').split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let n = 0;
  const key = () => `b${n++}`;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (/^```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++; // closing fence
      blocks.push(
        <pre key={key()} className="bg-black/40 rounded-lg p-3 my-2 text-xs leading-relaxed overflow-x-auto font-mono text-[#e8e0c8] whitespace-pre-wrap">{buf.join('\n')}</pre>
      );
      continue;
    }

    // Headers
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      const cls = lvl === 1 ? 'text-xl font-bold text-[#f3ecd0] mt-3 mb-1' : lvl === 2 ? 'text-lg font-bold text-[#f3ecd0] mt-2 mb-1' : 'text-base font-bold text-[#f3dc8a] mt-2 mb-0.5';
      blocks.push(<div key={key()} className={cls}>{renderInline(h[2], String(n))}</div>);
      i++;
      continue;
    }

    // Quotes
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      blocks.push(
        <div key={key()} className="border-l-2 border-[#e6c65a]/40 pl-3 my-1.5 italic text-white/60">{buf.map((b, bi) => <React.Fragment key={bi}>{bi > 0 && <br />}{renderInline(b, `q${n}-${bi}`)}</React.Fragment>)}</div>
      );
      continue;
    }

    // Lists
    if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const numbered = /^\d+\.\s+/.test(line);
      const re = numbered ? /^\d+\.\s+/ : /^[-*]\s+/;
      const items: string[] = [];
      while (i < lines.length && re.test(lines[i])) { items.push(lines[i].replace(re, '')); i++; }
      const listCls = 'my-1.5 pl-5 space-y-0.5 text-sm';
      blocks.push(numbered
        ? <ol key={key()} className={listCls + ' list-decimal'}>{items.map((it, ii) => <li key={ii}>{renderInline(it, `o${n}-${ii}`)}</li>)}</ol>
        : <ul key={key()} className={listCls + ' list-disc'}>{items.map((it, ii) => <li key={ii}>{renderInline(it, `u${n}-${ii}`)}</li>)}</ul>);
      continue;
    }

    // Blank line
    if (!line.trim()) { i++; continue; }

    // Paragraph: consecutive non-empty, non-block lines
    const para: string[] = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,3}\s|>\s?|[-*]\s|\d+\.\s)/.test(lines[i])) { para.push(lines[i]); i++; }
    blocks.push(
      <p key={key()} className="leading-relaxed my-0.5 whitespace-pre-wrap break-words">{para.map((pl, pi) => <React.Fragment key={pi}>{pi > 0 && <br />}{renderInline(pl, `p${n}-${pi}`)}</React.Fragment>)}</p>
    );
  }
  return blocks;
}
