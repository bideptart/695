/* The name an unsent chat message is kept under.
 *
 * The Messenger keeps what somebody has typed and not sent, one draft a
 * conversation, in memory and in this tab's session storage. The name used to
 * be the conversation and nothing else (`<chat id>_main`). Session storage
 * belongs to the TAB, not to the person: whoever signs in next on that tab and
 * opens the same conversation - a colleague at a shared desk does have the
 * same conversations - was handed the last person's unsent words.
 *
 * Two things stop that, and this is the second. The first is that the drafts
 * are thrown away when the person is forgotten (sign-out, a session that
 * ends, another tab taking the session). This one makes a draft unreadable by
 * anybody else even if something is left behind: the name carries the person,
 * so another person's draft is simply not the draft for this conversation.
 *
 * With nobody known there is no name, and so no draft: a draft that cannot be
 * tied to a person is not kept.
 *
 * No React and no storage here (tests/chat-drafts-test.cjs).
 */

const clean = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

/**
 * The key for one person's draft in one conversation (and, inside a thread,
 * under one message). '' when the person or the conversation is not known.
 */
export const chatDraftKey = (personUuid: unknown, chatId: unknown, thread: unknown = 'main'): string => {
  const person = clean(personUuid);
  const chat = clean(chatId);
  if (!person || !chat) return '';
  return `${person}:${chat}_${clean(thread) || 'main'}`;
};

/** Whether a stored key is this person's. Anything else in the store is somebody else's, or older than this rule. */
export const isDraftKeyOf = (key: unknown, personUuid: unknown): boolean => {
  const person = clean(personUuid);
  return Boolean(person) && typeof key === 'string' && key.startsWith(`${person}:`);
};
