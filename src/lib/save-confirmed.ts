/* Read-after-write, as a primitive rather than as one screen's good habit.
 *
 * WHY THIS EXISTS
 *
 * `saveConfirmedDnd` proved the pattern: read the record, write the one field,
 * read it back, and refuse to tell the user "saved" until a fresh read agrees.
 * On 20 Sep 2026 it was the ONLY place in 247 modules under src/lib that did
 * this, and it was imported by exactly one screen
 * (src/pages/settings/phone/index.tsx). Sheet row 57 calls that "DND save
 * regression now in the build gate; platform-wide guarantee still open", and
 * that is exactly right: one screen is a habit, not a guarantee.
 *
 * This is the same logic with the DND-shaped parts taken out, so the next
 * screen that must not lie about a save gets it for free and gets it tested.
 *
 * THE FOUR RULES, AND WHY EACH ONE IS HERE
 *
 * 1. A save that cannot read the current record does not write at all. A blind
 *    write turns "I could not see your settings" into "I replaced your
 *    settings", which is how unrelated fields get lost.
 * 2. A failed write never reports success. Obvious, and still worth a test.
 * 3. A write whose read-back disagrees never reports success. This is the whole
 *    point: the API returning 200 is the API's opinion, not evidence.
 * 4. The read-back may be retried, because some readers behind a cache are
 *    right a moment later. Retrying is opt-in per caller and the waiting is
 *    injected, so this module stays pure and the tests stay instant.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * It does not retry the WRITE. A write that failed may have half-applied; only
 * the caller knows whether repeating it is safe. It re-reads, it never re-writes.
 */

/** Both halves of the sentence we say to a person, kept apart because they are
 *  different nouns: we could not read their *call handling*, but it is *Do Not
 *  Disturb* that could not be confirmed. */
export type SaveSubject = {
  /** The thing being changed, as it appears in "X could not be confirmed". */
  subject: string;
  /** The record being read, as it appears in "Unable to read current Y." */
  record: string;
};

export type ConfirmedSaveSpec<TRecord, TValue> = {
  what: SaveSubject;
  /** Fetch the current record. Returning null/undefined means "could not read". */
  read: () => Promise<TRecord | null | undefined>;
  /** Send the change. Rejecting means the save failed. */
  write: (payload: unknown) => Promise<unknown>;
  /** Build the write payload from the record we just read. */
  build: (current: TRecord) => unknown;
  /** Pull the value we are asserting out of a record. */
  observe: (record: TRecord) => TValue;
  /** What `observe` must return before we call this saved. */
  expected: TValue;
  /** How to compare. Defaults to identity, then to a structural compare. */
  same?: (a: TValue, b: TValue) => boolean;
  /** How many read-backs to allow. Default 1 — no retry. */
  attempts?: number;
  /** Called between read-backs, with the 1-based attempt just finished. */
  wait?: (attempt: number) => Promise<void>;
};

export const UNREADABLE = 'unreadable';
export const UNCONFIRMED = 'unconfirmed';

export class SaveNotConfirmedError extends Error {
  readonly code: string;
  readonly what: string;
  constructor(code: string, what: string, message: string) {
    super(message);
    this.name = 'SaveNotConfirmedError';
    this.code = code;
    this.what = what;
  }
}

/** Identity first (cheap, and correct for the primitives most settings are),
 *  then a structural compare so an object-valued setting still works. */
const structurallySame = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/**
 * Save something, then prove it. Resolves with `expected` only when a fresh
 * read agrees; throws in every other case.
 */
export async function saveConfirmed<TRecord, TValue>(
  spec: ConfirmedSaveSpec<TRecord, TValue>,
): Promise<TValue> {
  const same = spec.same ?? structurallySame;
  const attempts = Math.max(1, Math.floor(spec.attempts ?? 1));

  const current = await spec.read();
  if (current === null || current === undefined) {
    throw new SaveNotConfirmedError(
      UNREADABLE,
      spec.what.subject,
      `Unable to read current ${spec.what.record}.`,
    );
  }

  await spec.write(spec.build(current));

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const confirmed = await spec.read();
    if (confirmed !== null && confirmed !== undefined) {
      if (same(spec.observe(confirmed), spec.expected)) return spec.expected;
    }
    if (attempt < attempts && spec.wait) await spec.wait(attempt);
  }

  throw new SaveNotConfirmedError(
    UNCONFIRMED,
    spec.what.subject,
    `${spec.what.subject} could not be confirmed. Please try again.`,
  );
}
