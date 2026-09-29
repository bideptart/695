// Slate editor value -> WhatsApp-native text formatting.
//
// getMessagePreviewText() only extracts plain text, so Bold/Italic/Code/List
// toolbar state never reached the sent message. WhatsApp's own syntax:
//   *bold*  _italic_  ~strike~  `code`  "- item"  "1. item"
// WhatsApp has no underline formatting, so the underline mark is emulated with the
// Unicode "combining low line" (U+0332) after each visible character. It is plain text,
// so it survives Twilio / Cloud / Infobip unchanged and renders as an underline in
// most WhatsApp clients (glyph support varies slightly by device font).

type SlateNode = {
  text?: string;
  type?: string;
  url?: string;
  character?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  code?: boolean;
  children?: SlateNode[];
};

// Keep whitespace outside the markers ("* bold*" isn't formatted by WhatsApp).
const wrap = (text: string, marker: string): string => {
  const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match || !match[2]) return text;
  return `${match[1]}${marker}${match[2]}${marker}${match[3]}`;
};

const COMBINING_LOW_LINE = '\u0332';

const underlineText = (text: string): string => text.replace(/(\S)/gu, `$1${COMBINING_LOW_LINE}`);

const serializeLeaf = (node: SlateNode): string => {
  let out = node.text ?? '';
  if (!out) return out;
  if (node.underline) out = underlineText(out);
  if (node.code) out = wrap(out, '`');
  if (node.italic) out = wrap(out, '_');
  if (node.bold) out = wrap(out, '*');
  return out;
};

const serializeInline = (nodes: SlateNode[] = []): string =>
  nodes
    .map((node) => {
      if (node.type === 'link') {
        const label = serializeInline(node.children);
        return !label || label === node.url ? node.url || '' : `${label} (${node.url})`;
      }
      if (node.type === 'mention') return `@${node.character ?? ''}`;
      if (node.children) return serializeInline(node.children);
      return serializeLeaf(node);
    })
    .join('');

const serializeBlock = (node: SlateNode): string => {
  if (node.type === 'bulleted-list' || node.type === 'numbered-list') {
    return (node.children ?? [])
      .map((item, index) => {
        const prefix = node.type === 'numbered-list' ? `${index + 1}. ` : '- ';
        return `${prefix}${serializeInline(item.children)}`;
      })
      .join('\n');
  }
  return serializeInline(node.children);
};

/** Returns null when `value` isn't a Slate document, so callers can fall back to plain text. */
export const serializeEditorValueForWhatsapp = (value: unknown): string | null => {
  if (!Array.isArray(value)) return null;
  return (value as SlateNode[]).map(serializeBlock).join('\n');
};
