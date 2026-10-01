/* The key that makes "send this fax" safe to say twice.

   A fax costs money and cannot be taken back, and there are two ordinary ways
   of asking for the same one twice: pressing Send again because nothing seemed
   to happen, and pressing it again after the connection dropped - when nobody
   on this side can know whether the first request arrived.

   So every composed fax carries one key (docs/FAX-V2-CONTRACT.md, section 1).
   The server sends a fax once per key: a second request with the same key gets
   the first fax back, marked `duplicate`, and no second charge.

   The rule for the key, which is all this file is:

     - the same key for as long as from, to and the document stay the same,
       so a second press or a retry is recognised as the same fax;
     - a new key once a send has succeeded, or when from, to or the document
       changes, because that is a different fax and must not be swallowed;
     - "Send again" on a failed fax always asks for a new one.

   No React and no browser-only API in here, so the rule can be tested on its
   own (tests/fax-idempotency-test.cjs). */

/* What the server accepts: 16-64 characters of [A-Za-z0-9_-]. Anything else is
   a 422 there. Sixty-four symbols, so six bits of each random byte pick one
   without favouring any. */
const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const KEY_LENGTH = 32;
const KEY_SHAPE = /^[A-Za-z0-9_-]{16,64}$/;

export const isFaxIdempotencyKey = (value: unknown): value is string =>
  typeof value === 'string' && KEY_SHAPE.test(value);

type RandomBytes = (length: number) => ArrayLike<number>;

const secureBytes: RandomBytes = (length) => {
  const bytes = new Uint8Array(length);
  const source = (globalThis as any).crypto;
  if (typeof source?.getRandomValues === 'function') return source.getRandomValues(bytes);
  /* A browser with no crypto at all. The key only has to be different from
     this company's other keys of the last day, which this still is. */
  for (let index = 0; index < length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return bytes;
};

/** A fresh key. The argument is there so a test can make it predictable. */
export const newFaxIdempotencyKey = (randomBytes: RandomBytes = secureBytes): string => {
  const bytes = randomBytes(KEY_LENGTH);
  let key = '';
  for (let index = 0; index < KEY_LENGTH; index += 1) {
    key += KEY_ALPHABET[Number(bytes[index] ?? 0) & 63];
  }
  return key;
};

/** The three things that make a fax the fax it is. */
export interface FaxDraft {
  from: string;
  to: string;
  /** Which document - see `faxDocumentIdentity`. */
  document: string;
}

/** A key, and the draft it was made for. */
export interface FaxKeyHolder {
  key: string;
  draft: string;
}

/* Numbers are compared by their digits: "+1 212 555 0100" and "12125550100"
   are the same line, and retyping a number the same way is not a new fax. */
const digitsOf = (value: unknown) => String(value ?? '').replace(/\D/g, '');

const describeDraft = (draft: FaxDraft) =>
  JSON.stringify([digitsOf(draft.from), digitsOf(draft.to), String(draft.document ?? '')]);

/* Which document a picked file is, without reading it. Taking the PDF off and
   attaching the same one again is still the same fax; a different file with
   the same name is not, and its size or its date gives it away. */
export const faxDocumentIdentity = (
  file?: { name?: string; size?: number; lastModified?: number } | null,
): string => (file ? JSON.stringify([file.name ?? '', file.size ?? 0, file.lastModified ?? 0]) : '');

/**
 * The key to send this draft with.
 *
 * Pass back what this returned last time (or null: nothing held, which is also
 * how "the last send succeeded" is said). The same holder comes back while the
 * draft is unchanged; otherwise a new one with a new key.
 */
export const keyForFaxDraft = (
  held: FaxKeyHolder | null | undefined,
  draft: FaxDraft,
  makeKey: () => string = newFaxIdempotencyKey,
): FaxKeyHolder => {
  const described = describeDraft(draft);
  if (held && held.draft === described && isFaxIdempotencyKey(held.key)) return held;
  return { key: makeKey(), draft: described };
};

/* The server found this key already used and sent nothing: the answer is the
   earlier fax. That is a success - the fax the person wanted is on its way or
   has arrived - and it is said differently so nobody thinks they paid twice. */
export const wasFaxAlreadySent = (response: any): boolean =>
  response?.data?.data?.fax_details?.duplicate === true;

export const FAX_ALREADY_SENT_TEXT = 'Already sent - not sent again.';
export const FAX_SENT_TEXT = 'Fax sent successfully';

/* The request left and no answer came back, so the fax may or may not have
   gone. Before the key existed the only honest advice was "check before you
   retry". Now a retry cannot send it twice, and the message can say so. */
export const FAX_NO_ANSWER_TEXT =
  'No answer from the server, so this fax may not have been sent. Press Send again - it will not be sent twice.';
