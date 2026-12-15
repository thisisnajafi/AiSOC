'use client';

/**
 * Formatter for Copilot assistant replies.
 *
 * The model emits a tight Markdown dialect (headings, lists, bold, code,
 * tables, blockquotes). We render that as React elements — never HTML —
 * and keep mixed Persian/English readable under `dir=rtl` by isolating
 * technical tokens and ``label: value`` rows.
 */

import { Fragment, type ReactElement, type ReactNode } from 'react';
import { clsx } from 'clsx';

type MdBlock =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'code'; text: string; language?: string }
  | { type: 'list'; items: string[] }
  | { type: 'numbered'; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'hr' }
  | { type: 'table'; headers: string[]; rows: string[][] };

const INLINE_RE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;

/** Bare technical tokens the model often leaves unquoted. */
const BARE_TECH_RE =
  /\b((?:entity_risk|alert|case|host|user|ledger)[:/][A-Za-z0-9_.:/-]+|T\d{4}(?:\.\d{3})?|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|WIN-[A-Z0-9-]+)\b/gi;

function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const tokens: Array<{ type: 'text' | 'code' | 'bold' | 'link'; value: string; href?: string }> =
    [];
  let last = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(INLINE_RE.source, 'g');
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      tokens.push({ type: 'text', value: text.slice(last, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (link) tokens.push({ type: 'link', value: link[1], href: link[2] });
      else tokens.push({ type: 'text', value: raw });
    }
    last = match.index + raw.length;
  }
  if (last < text.length) tokens.push({ type: 'text', value: text.slice(last) });

  return tokens.flatMap((token, idx): ReactElement[] => {
    const key = `${keyPrefix}${idx}`;
    if (token.type === 'code') {
      return [
        <code
          key={key}
          dir="ltr"
          className="mx-0.5 inline rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[12px] text-emerald-700 [[data-theme=dark]_&]:text-emerald-300 ltr-isolate"
        >
          {token.value}
        </code>,
      ];
    }
    if (token.type === 'bold') {
      return [
        <strong key={key} className="font-semibold text-fg-primary">
          {token.value}
        </strong>,
      ];
    }
    if (token.type === 'link' && token.href) {
      return [
        <a
          key={key}
          href={token.href}
          dir="ltr"
          className="text-brand-600 underline-offset-2 hover:underline [[data-theme=dark]_&]:text-brand-300 ltr-isolate"
          target="_blank"
          rel="noreferrer"
        >
          {token.value}
        </a>,
      ];
    }
    return wrapBareTech(token.value, key);
  });
}

function wrapBareTech(text: string, keyPrefix: string): ReactElement[] {
  const out: ReactElement[] = [];
  let last = 0;
  const re = new RegExp(BARE_TECH_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      out.push(<Fragment key={`${keyPrefix}t${last}`}>{text.slice(last, m.index)}</Fragment>);
    }
    out.push(
      <code
        key={`${keyPrefix}c${m.index}`}
        dir="ltr"
        className="mx-0.5 inline rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[12px] text-emerald-700 [[data-theme=dark]_&]:text-emerald-300 ltr-isolate"
      >
        {m[1]}
      </code>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    out.push(<Fragment key={`${keyPrefix}t${last}`}>{text.slice(last)}</Fragment>);
  }
  return out.length > 0 ? out : [<Fragment key={`${keyPrefix}all`}>{text}</Fragment>];
}

/** ``عنوان: value`` / ``Label: value`` — keep the colon attached to the value in RTL. */
function renderLabeledLine(text: string, keyPrefix: string): ReactNode {
  const m = /^([^:\n]{1,48}):\s+(.+)$/.exec(text.trim());
  if (!m) return <>{renderInline(text, keyPrefix)}</>;
  const [, label, value] = m;
  const valueLooksLatin = /^[\sA-Za-z0-9_.:/-]/.test(value) && !/[\u0600-\u06FF]/.test(value);
  return (
    <>
      {/* Label stays in the parent direction (RTL) even when it starts with Latin. */}
      <span className="font-medium text-fg-primary">{renderInline(label, `${keyPrefix}l`)}</span>
      <span
        dir={valueLooksLatin ? 'ltr' : undefined}
        className={clsx('ms-1 text-fg-secondary', valueLooksLatin && 'ltr-isolate')}
      >
        : {renderInline(value, `${keyPrefix}v`)}
      </span>
    </>
  );
}

function parseMarkdownBlocks(text: string): MdBlock[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('```')) {
      const language = line.slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push({ type: 'code', text: codeLines.join('\n'), language });
      continue;
    }

    if (/^\s*---+\s*$/.test(line)) {
      out.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (line.includes('|') && lines[i + 1]?.match(/^\s*\|?\s*-{2,}/)) {
      const headers = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|')) {
        rows.push(
          lines[i]
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean),
        );
        i += 1;
      }
      out.push({ type: 'table', headers, rows });
      continue;
    }

    if (line.startsWith('# ')) {
      out.push({ type: 'h1', text: line.slice(2).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      out.push({ type: 'h2', text: line.slice(3).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith('### ')) {
      out.push({ type: 'h3', text: line.slice(4).trim() });
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      out.push({ type: 'quote', text: quote.join(' ') });
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      out.push({ type: 'list', items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      out.push({ type: 'numbered', items });
      continue;
    }

    if (line.trim()) {
      const para: string[] = [line];
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].startsWith('#') &&
        !lines[i].startsWith('```') &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*---+\s*$/.test(lines[i]) &&
        !(lines[i].includes('|') && lines[i + 1]?.match(/^\s*\|?\s*-{2,}/))
      ) {
        para.push(lines[i]);
        i += 1;
      }
      out.push({ type: 'p', text: para.join('\n') });
      continue;
    }

    i += 1;
  }

  return out;
}

export function CopilotMarkdown({
  text,
  className,
  dir = 'auto',
}: {
  text: string;
  className?: string;
  /** Force reading direction so English notices outside this tree cannot flip lists. */
  dir?: 'rtl' | 'ltr' | 'auto';
}) {
  const blocks = parseMarkdownBlocks(text);

  return (
    <div
      dir={dir}
      className={clsx(
        'overflow-visible space-y-3 pb-1 text-sm leading-relaxed text-fg-secondary text-start',
        className,
      )}
    >
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'h1':
            return (
              <h2
                key={idx}
                className="mt-1 text-base font-semibold text-fg-primary text-start"
              >
                {renderInline(block.text, `h1${idx}`)}
              </h2>
            );
          case 'h2':
            return (
              <h3
                key={idx}
                className="mt-1 text-[15px] font-semibold text-fg-primary text-start"
              >
                {renderInline(block.text, `h2${idx}`)}
              </h3>
            );
          case 'h3':
            return (
              <h4
                key={idx}
                className="text-sm font-semibold text-fg-primary text-start"
              >
                {renderInline(block.text, `h3${idx}`)}
              </h4>
            );
          case 'code':
            return (
              <pre
                key={idx}
                dir="ltr"
                className="overflow-x-auto rounded-lg border border-surface-border bg-surface-subtle p-3 font-mono text-xs leading-relaxed text-fg-secondary ltr-isolate"
              >
                <code>{block.text}</code>
              </pre>
            );
          case 'quote':
            return (
              <blockquote
                key={idx}
                className="border-s-2 border-surface-border ps-3 text-sm italic text-fg-muted text-start"
              >
                {renderInline(block.text, `q${idx}`)}
              </blockquote>
            );
          case 'hr':
            return <hr key={idx} className="border-surface-border" />;
          case 'list':
            return (
              <ul
                key={idx}
                className="my-1 list-disc list-outside space-y-1.5 ps-5 pe-1 text-sm text-fg-secondary"
              >
                {block.items.map((item, i) => (
                  <li key={i} className="text-start break-words">
                    {renderLabeledLine(item, `ul${idx}-${i}`)}
                  </li>
                ))}
              </ul>
            );
          case 'numbered':
            return (
              <ol
                key={idx}
                className="my-1 list-decimal list-outside space-y-1.5 ps-5 pe-1 text-sm text-fg-secondary"
              >
                {block.items.map((item, i) => (
                  <li key={i} className="text-start break-words">
                    {renderLabeledLine(item, `ol${idx}-${i}`)}
                  </li>
                ))}
              </ol>
            );
          case 'table':
            return (
              <div key={idx} className="overflow-x-auto rounded-lg border border-surface-border">
                <table className="w-full min-w-[16rem] text-sm">
                  <thead className="bg-surface-subtle">
                    <tr className="border-b border-surface-border">
                      {block.headers.map((h, hi) => (
                        <th
                          key={hi}
                          className="px-3 py-2 text-start font-medium text-fg-primary"
                        >
                          {renderInline(h, `th${idx}-${hi}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b border-surface-border last:border-0"
                      >
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-2 text-fg-secondary align-top">
                            {renderInline(cell, `td${idx}-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'p':
          default: {
            const lines = block.text.split('\n');
            return (
              <div key={idx} className="space-y-1">
                {lines.map((line, li) => (
                  <p key={li} className="text-sm text-fg-secondary text-start break-words">
                    {renderLabeledLine(line, `p${idx}-${li}`)}
                  </p>
                ))}
              </div>
            );
          }
        }
      })}
    </div>
  );
}

export default CopilotMarkdown;
