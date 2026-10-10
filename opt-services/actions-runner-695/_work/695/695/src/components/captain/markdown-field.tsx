import { useCallback, useEffect, useRef, useState } from 'react';
import { Bold, Italic, Code, Link2, List, ListOrdered, Undo2, Redo2 } from 'lucide-react';

/**
 * WYSIWYG field that stores Markdown.
 *
 * The Assistant "Description" used to be a plain <textarea> whose toolbar only
 * inserted literal `**` / `*` characters, so Bold/Italic never *looked* like
 * anything and Undo/Redo ran on a hand-rolled history. This is a contentEditable
 * box instead -- formatting is visible as you apply it and Undo/Redo are the
 * browser's own -- but the value in and out is still the same inline Markdown
 * subset (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`, `- ` and `1. `
 * lists), so stored descriptions and the Assistants list card keep working.
 */

type Props = {
  value: string;
  onChange: (markdown: string) => void;
  maxLength?: number;
  placeholder?: string;
  minHeight?: number;
};

// ── Markdown -> HTML (seeding the editor) ─────────────────────────────────────

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Built from code points so no invisible character lives in the source.
const NBSP_RE = new RegExp(String.fromCharCode(0xa0), 'g');
const ZWSP_RE = new RegExp(String.fromCharCode(0x200b), 'g');

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

const inlineToHtml = (raw: string): string => {
  // Code spans first, held out as placeholders so **/* inside them stay literal.
  const NUL = String.fromCharCode(0);
  const spans: string[] = [];
  let s = escapeHtml(raw).replace(/`([^`\n]+)`/g, (_, code) => {
    spans.push(code);
    return `${NUL}${spans.length - 1}${NUL}`;
  });
  s = s.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (m, label, url) =>
    SAFE_URL.test(url) ? `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>` : m,
  );
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s.replace(new RegExp(`${NUL}(\\d+)${NUL}`, 'g'), (_, i) => `<code>${spans[Number(i)]}</code>`);
};

const markdownToHtml = (md: string): string => {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const line of (md || '').replace(/\r\n?/g, '\n').split('\n')) {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+\.\s+(.*)$/);
    const kind = bullet ? 'ul' : numbered ? 'ol' : null;
    if (kind) {
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inlineToHtml((bullet || numbered)![1])}</li>`);
    } else {
      closeList();
      out.push(`<div>${line ? inlineToHtml(line) : '<br>'}</div>`);
    }
  }
  closeList();
  return out.join('');
};

// ── HTML -> Markdown (what the editor emits) ──────────────────────────────────

// Keep the marker hugging the text: `** x **` is not bold in Markdown.
const wrap = (marker: string, inner: string) => {
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : inner;
};

const inlineToMarkdown = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || '').replace(NBSP_RE, ' ');
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const inner = Array.from(el.childNodes).map(inlineToMarkdown).join('');
  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return wrap('**', inner);
    case 'EM':
    case 'I':
      return wrap('*', inner);
    case 'CODE':
      return wrap('`', inner);
    case 'A': {
      const href = el.getAttribute('href') || '';
      return SAFE_URL.test(href) && inner ? `[${inner}](${href})` : inner;
    }
    case 'BR':
      return '\n';
    default:
      return inner;
  }
};

const collectLines = (container: Node, lines: string[]) => {
  let run: Node[] = [];
  const endRun = () => {
    // A run of inline siblings directly under the container is one line.
    const text = run.map(inlineToMarkdown).join('');
    if (text.trim()) lines.push(...text.split('\n'));
    run = [];
  };
  container.childNodes.forEach((node) => {
    const el = node as HTMLElement;
    const tag = node.nodeType === Node.ELEMENT_NODE ? el.tagName : '';
    if (tag === 'UL' || tag === 'OL') {
      endRun();
      Array.from(el.children).forEach((li, i) => {
        const text = inlineToMarkdown(li).replace(/\n+/g, ' ').trim();
        lines.push(`${tag === 'UL' ? '-' : `${i + 1}.`} ${text}`);
      });
    } else if (tag === 'DIV' || tag === 'P') {
      endRun();
      // Chrome can build a list inside a line's <div>; flattening that div as
      // inline text would drop the list markers.
      if (el.querySelector('ul, ol')) {
        collectLines(el, lines);
      } else {
        // A block's trailing <br> only keeps an empty line visible; counting it
        // as a newline would add a blank line on every open-and-save.
        const text = inlineToMarkdown(el).replace(/\n$/, '');
        lines.push(...(text ? text.split('\n') : ['']));
      }
    } else {
      run.push(node);
    }
  });
  endRun();
};

const htmlToMarkdown = (root: HTMLElement): string => {
  const lines: string[] = [];
  collectLines(root, lines);
  return lines.join('\n').replace(/^\n+|\n+$/g, '');
};

// ── Component ─────────────────────────────────────────────────────────────────

const exec = (cmd: string, arg?: string) => {
  try {
    document.execCommand(cmd, false, arg);
  } catch {
    /* execCommand is deprecated but is the only thing that gives native, undoable formatting */
  }
};

const MarkdownField = ({ value, onChange, maxLength = 200, placeholder, minHeight = 84 }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef<string | null>(null);
  const [count, setCount] = useState(0);
  // Tracked from the content, not CSS :empty: after deleting everything the
  // browser leaves a <br> behind, so :empty never matches again.
  const [isEmpty, setIsEmpty] = useState(true);
  const [state, setState] = useState({ bold: false, italic: false, code: false, undo: false, redo: false });

  const textLength = () => (ref.current?.textContent || '').replace(ZWSP_RE, '').length;
  const syncLength = () => {
    const length = textLength();
    setCount(length);
    setIsEmpty(length === 0 && !ref.current?.querySelector('li'));
  };

  const refreshToolbar = useCallback(() => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.anchorNode || !el.contains(sel.anchorNode)) return;
    let node: Node | null = sel.anchorNode;
    let inCode = false;
    while (node && node !== el) {
      if ((node as HTMLElement).tagName === 'CODE') inCode = true;
      node = node.parentNode;
    }
    setState({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      code: inCode,
      undo: document.queryCommandEnabled('undo'),
      redo: document.queryCommandEnabled('redo'),
    });
  }, []);

  const emit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const md = htmlToMarkdown(el);
    syncLength();
    if (md !== lastEmitted.current) {
      lastEmitted.current = md;
      onChange(md);
    }
    refreshToolbar();
  }, [onChange, refreshToolbar]);

  // Seed from `value` on mount and whenever it changes to something the editor
  // didn't itself produce (opening another assistant, "new assistant", reset).
  // Resetting innerHTML while the user types would wipe the browser's undo
  // stack, so the editor's own emissions are skipped.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if ((value || '') !== lastEmitted.current) {
      el.innerHTML = markdownToHtml(value || '');
      lastEmitted.current = value || '';
      syncLength();
    }
  }, [value]);

  useEffect(() => {
    document.addEventListener('selectionchange', refreshToolbar);
    return () => document.removeEventListener('selectionchange', refreshToolbar);
  }, [refreshToolbar]);

  // Enforce the character cap on what the user can *see* (not on the Markdown
  // markers), without flattening formatting the way overwriting textContent would.
  const selectedLength = () => window.getSelection()?.toString().length || 0;
  const room = () => maxLength - (textLength() - selectedLength());

  const onBeforeInput = (e: React.FormEvent<HTMLDivElement>) => {
    const ev = e.nativeEvent as InputEvent;
    if (ev.inputType.startsWith('insert') && ev.inputType !== 'insertFromPaste' && ev.inputType !== 'insertLineBreak' && ev.inputType !== 'insertParagraph') {
      if ((ev.data || '').length > room()) e.preventDefault();
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault(); // plain text only: no foreign HTML/styles into the description
    const text = e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' ').slice(0, Math.max(room(), 0));
    if (text) exec('insertText', text);
    emit();
  };

  const run = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault(); // keep focus and selection in the editor
    ref.current?.focus();
    fn();
    emit();
  };

  const toggleCode = () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    let node: Node | null = sel.anchorNode;
    while (node && node !== ref.current && (node as HTMLElement).tagName !== 'CODE') node = node.parentNode;
    if ((node as HTMLElement | null)?.tagName === 'CODE') {
      // Already code: replace the whole span with its plain text (undoable).
      const range = document.createRange();
      range.selectNode(node as Node);
      sel.removeAllRanges();
      sel.addRange(range);
      exec('insertText', node!.textContent || '');
    } else if (!sel.isCollapsed) {
      exec('insertHTML', `<code>${escapeHtml(sel.toString())}</code>`);
    }
  };

  const addLink = () => {
    const sel = window.getSelection();
    const saved = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    let url = (window.prompt('Link URL', 'https://') || '').trim();
    if (!url) return;
    if (!SAFE_URL.test(url)) url = `https://${url}`;
    if (saved && sel) {
      sel.removeAllRanges();
      sel.addRange(saved);
    }
    if (sel && !sel.isCollapsed) exec('createLink', url);
    else exec('insertHTML', `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(url)}</a>`);
  };

  const btn = (title: string, Icon: any, onMouseDown: (e: React.MouseEvent) => void, active = false, disabled = false) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={disabled ? (e) => e.preventDefault() : onMouseDown}
      className={`rounded p-1 text-xs transition-colors cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${
        active ? 'bg-gray-200 text-gray-900 dark:bg-gray-800 dark:text-white' : ''
      }`}
    >
      <Icon className="size-3.5" />
    </button>
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white overflow-hidden shadow-2xs focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/10 dark:border-gray-700 dark:bg-[#1a1a1e] dark:focus-within:border-blue-500">
      <div className="flex items-center gap-0.5 border-b border-gray-100 bg-gray-50/50 px-3 py-2 text-gray-500 dark:border-gray-700/60 dark:bg-[#1a1a1e] dark:text-gray-400">
        {btn('Bold', Bold, run(() => exec('bold')), state.bold)}
        {btn('Italic', Italic, run(() => exec('italic')), state.italic)}
        {btn('Code', Code, run(toggleCode), state.code)}
        {btn('Link', Link2, run(addLink))}
        <div className="mx-1 h-3.5 w-px bg-gray-200 dark:bg-gray-800" />
        {btn('Bullet list', List, run(() => exec('insertUnorderedList')))}
        {btn('Numbered list', ListOrdered, run(() => exec('insertOrderedList')))}
        <div className="mx-1 h-3.5 w-px bg-gray-200 dark:bg-gray-800" />
        {btn('Undo', Undo2, run(() => exec('undo')), false, !state.undo)}
        {btn('Redo', Redo2, run(() => exec('redo')), false, !state.redo)}
      </div>
      <div className="relative">
        {isEmpty && placeholder && (
          <div aria-hidden="true" className="pointer-events-none absolute left-0 top-0 p-3.5 text-sm text-gray-400">
            {placeholder}
          </div>
        )}
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Description"
          aria-placeholder={placeholder}
          onInput={emit}
          onBlur={emit}
          onBeforeInput={onBeforeInput}
          onPaste={onPaste}
          style={{ minHeight }}
          className="w-full p-3.5 text-sm text-gray-900 outline-none dark:text-gray-100 break-words [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em] dark:[&_code]:bg-gray-800 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
        />
      </div>
      <div className="flex justify-end px-3 py-1.5 text-xs text-gray-400 font-mono">
        {count} / {maxLength}
      </div>
    </div>
  );
};

export default MarkdownField;
