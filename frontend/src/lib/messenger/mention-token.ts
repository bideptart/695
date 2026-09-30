/**
 * The wire format for an @mention inside a private note's stored content.
 *
 * Written by the composer (see chat/editor/serialize-whatsapp.ts's
 * `MentionFormat`) and parsed server-side by inbox-api's MentionService
 * (USER_MENTION_PATTERN = %r{\(mention://user/([^/]+)/.+?\)}) to create the
 * Mention row and auto-subscribe the mentioned agent as a conversation
 * participant.
 *
 * Shape: `[@Display Name](mention://user/<uuid>/<Display Name>)` -- markdown
 * link syntax, so the same string still degrades to something readable
 * anywhere that has no mention-aware renderer.
 *
 * These helpers are the read side of that contract: the stored content is
 * what every surface renders from, so without them a note shows its raw
 * markup (`[@Alice](mention://user/abc/Alice)`) instead of "@Alice".
 */

/** Capturing groups: 1 = display name, 2 = user uuid. Global: callers using
 * `.split()`/`.replace()` need every occurrence, not just the first. */
export const MENTION_TOKEN_PATTERN = /\[@([^\]]+)\]\(mention:\/\/user\/([^/)]+)\/[^)]*\)/g;

/** Same pattern, non-global -- for `.match()`-style single checks, which a
 * shared global regex would corrupt via its stateful `lastIndex`. */
export const MENTION_TOKEN_PATTERN_SINGLE = /\[@([^\]]+)\]\(mention:\/\/user\/([^/)]+)\/[^)]*\)/;

export interface ParsedMention {
  name: string;
  userId: string;
}

/**
 * Collapses every mention token down to plain `@Name`.
 *
 * For surfaces that render message text as a bare string and have no way to
 * mount a pill: the conversation-list row preview, the reply-quote preview,
 * notification/summary text, and any channel serializer. Leaves text with no
 * tokens untouched.
 */
export const stripMentionTokens = (text: string): string => {
  if (!text || !text.includes('mention://user/')) return text;
  return text.replace(MENTION_TOKEN_PATTERN, (_match, name: string) => `@${name}`);
};

/**
 * Splits content into alternating plain-text and mention segments, in order,
 * so a renderer can emit a real element per mention while leaving the
 * surrounding text to whatever inline formatter it already uses.
 *
 * Returns a single text segment when there are no mentions, so callers can
 * use this unconditionally.
 */
export const splitMentionSegments = (
  text: string,
): Array<{ type: 'text'; value: string } | { type: 'mention'; value: ParsedMention }> => {
  if (!text) return [];
  if (!text.includes('mention://user/')) return [{ type: 'text', value: text }];

  const segments: Array<{ type: 'text'; value: string } | { type: 'mention'; value: ParsedMention }> = [];
  // Fresh regex per call: MENTION_TOKEN_PATTERN is global, and sharing one
  // across calls would carry `lastIndex` between them and skip matches.
  const pattern = new RegExp(MENTION_TOKEN_PATTERN.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    segments.push({ type: 'mention', value: { name: match[1], userId: match[2] } });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
};
