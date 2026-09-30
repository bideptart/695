import type { ReactNode } from 'react';

type Token =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; url: string }
  | { type: 'mark'; mark: '**' | '*' };

const LINK_AT_START = /^\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\n\s]+)\)/i;

/**
 * Renders the inline Markdown subset used by the assistant Description
 * (**bold**, *italic*, `code`, [label](url)) as React nodes.
 *
 * Bold and italic are tracked as on/off state while scanning rather than
 * matched by one regex each, so they nest and overlap the way the editor
 * writes them (`*helpful **info***`), which a per-style regex cannot parse and
 * leaves stray asterisks behind. A marker with no partner is shown literally.
 */
export const renderInlineMarkdown = (text: string): ReactNode[] | null => {
  if (!text) return null;

  const tokens: Token[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) tokens.push({ type: 'text', value: buffer });
    buffer = '';
  };

  for (let i = 0; i < text.length; ) {
    const ch = text[i];
    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      const inner = end > i + 1 ? text.slice(i + 1, end) : '';
      if (inner && !inner.includes('\n')) {
        flush();
        tokens.push({ type: 'code', value: inner });
        i = end + 1;
        continue;
      }
    } else if (ch === '[') {
      const m = LINK_AT_START.exec(text.slice(i));
      if (m) {
        flush();
        tokens.push({ type: 'link', label: m[1], url: m[2] });
        i += m[0].length;
        continue;
      }
    } else if (ch === '*') {
      flush();
      const mark = text[i + 1] === '*' ? '**' : '*';
      tokens.push({ type: 'mark', mark });
      i += mark.length;
      continue;
    }
    buffer += ch;
    i += 1;
  }
  flush();

  // A marker without a partner is plain text, not an unterminated style.
  (['**', '*'] as const).forEach((mark) => {
    const idx = tokens.reduce<number[]>((acc, t, n) => (t.type === 'mark' && t.mark === mark ? [...acc, n] : acc), []);
    if (idx.length % 2 === 1) tokens[idx[idx.length - 1]] = { type: 'text', value: mark };
  });

  let bold = false;
  let italic = false;
  const out: ReactNode[] = [];
  tokens.forEach((t, n) => {
    if (t.type === 'mark') {
      if (t.mark === '**') bold = !bold;
      else italic = !italic;
      return;
    }
    let node: ReactNode;
    if (t.type === 'code') {
      node = (
        <code className="rounded bg-gray-100 px-1 py-0.5 text-[0.85em] dark:bg-gray-800">{t.value}</code>
      );
    } else if (t.type === 'link') {
      node = (
        <a href={t.url} target="_blank" rel="noreferrer" className="text-primary underline">
          {t.label}
        </a>
      );
    } else {
      node = t.value;
    }
    if (italic) node = <em>{node}</em>;
    if (bold) node = <strong>{node}</strong>;
    out.push(<span key={n}>{node}</span>);
  });
  return out;
};
