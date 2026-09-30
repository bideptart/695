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
  userId?: string;
  isEveryone?: boolean;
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

/** How a mention node is written into the outgoing plain-text content.
 *
 * - "plain" (default): `@Name`, human-readable and inert. What a PUBLIC
 *   reply must use -- the customer receives that text, and per the
 *   mentions spec a public reply must never carry internal mention
 *   markers or trigger internal notifications.
 * - "token": `[@Name](mention://user/<uuid>/<Name>)`, the markdown-link
 *   syntax inbox-api's MentionService already parses
 *   (USER_MENTION_PATTERN = %r{\(mention://user/([^/]+)/.+?\)}) to create
 *   the Mention row and auto-subscribe the mentioned agent as a
 *   conversation participant. Only ever used for PRIVATE notes, matching
 *   that service's own `message.private?` guard -- a token on a public
 *   reply would be parsed as nothing anyway, but would leak raw markup to
 *   the customer.
 *
 * Until this existed the editor's mention nodes were always flattened to
 * plain `@Name`, so no message ever contained a parseable token and the
 * entire backend mention pipeline (Mention rows, participants, the
 * `?mentioned=true` filter) sat dead behind a format nothing emitted.
 */
export type MentionFormat = 'plain' | 'token';

const serializeMention = (node: SlateNode, mentionFormat: MentionFormat): string => {
  const name = node.character ?? '';
  // "@everyone" is a composer-side broadcast affordance, not a real
  // directory user -- MentionService matches uuids against the inbox's
  // assignable_agent_uuids, so a synthetic everyone-uuid would be
  // discarded there regardless. Emitting it as plain text keeps the note
  // readable instead of embedding a token that resolves to nobody.
  if (mentionFormat === 'plain' || node.isEveryone || !node.userId) return `@${name}`;
  return `[@${name}](mention://user/${node.userId}/${name})`;
};

const serializeInline = (nodes: SlateNode[] = [], mentionFormat: MentionFormat): string =>
  nodes
    .map((node) => {
      if (node.type === 'link') {
        const label = serializeInline(node.children, mentionFormat);
        return !label || label === node.url ? node.url || '' : `${label} (${node.url})`;
      }
      if (node.type === 'mention') return serializeMention(node, mentionFormat);
      if (node.children) return serializeInline(node.children, mentionFormat);
      return serializeLeaf(node);
    })
    .join('');

const serializeBlock = (node: SlateNode, mentionFormat: MentionFormat): string => {
  if (node.type === 'bulleted-list' || node.type === 'numbered-list') {
    return (node.children ?? [])
      .map((item, index) => {
        const prefix = node.type === 'numbered-list' ? `${index + 1}. ` : '- ';
        return `${prefix}${serializeInline(item.children, mentionFormat)}`;
      })
      .join('\n');
  }
  return serializeInline(node.children, mentionFormat);
};

/** Returns null when `value` isn't a Slate document, so callers can fall back to plain text. */
export const serializeEditorValueForWhatsapp = (
  value: unknown,
  mentionFormat: MentionFormat = 'plain',
): string | null => {
  if (!Array.isArray(value)) return null;
  return (value as SlateNode[]).map((node) => serializeBlock(node, mentionFormat)).join('\n');
};
