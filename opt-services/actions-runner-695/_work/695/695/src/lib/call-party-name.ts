/**
 * The name to print for the person on the other end of a call.
 *
 * Two things went wrong on the owner's 20 Oct 2026 screens, both about whose
 * name was on a row:
 *
 *  - The switch and the live-call feed both use placeholder words for "no
 *    name" ("Unknown", "Unknown Contact"), and those were printed as if they
 *    were names - the same caller read "Unknown" in one place and "Unknown
 *    Contact" in another. One label now: "Unknown caller", with the number
 *    beside it.
 *  - The live-call row of an inbound leg can carry the AGENT's own name in
 *    `contact_name` (the leg was rung to them): the work list called the
 *    agent's own call "sushil yadav" - ext 1000's user name - while the lead
 *    card beside it said "USA Number". A name that is the signed-in person's
 *    own is never the caller's.
 */

export const UNKNOWN_CALLER = 'Unknown caller';

const PLACEHOLDERS = new Set([
  'unknown',
  'unknown contact',
  'unknown caller',
  'unknown number',
  'anonymous',
  'null',
  'undefined',
]);

const squash = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();

/** The text when it is a real name; '' for blanks and placeholder words. */
export const realName = (value: unknown): string => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!text) return '';
  return PLACEHOLDERS.has(text.toLowerCase()) ? '' : text;
};

/** The first real name in the list that is not the signed-in person's own. */
export const firstCallerName = (candidates: unknown[], myName?: string | null): string => {
  const mine = squash(String(myName || ''));
  for (const candidate of candidates) {
    const name = realName(candidate);
    if (!name) continue;
    if (mine && squash(name) === mine) continue;
    return name;
  }
  return '';
};

/** The signed-in person's own name off the user context ('' when unknown). */
export const ownNameOf = (user: any): string =>
  [user?.user_info?.first_name || user?.first_name, user?.user_info?.last_name || user?.last_name]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' ') ||
  String(user?.name || '').trim();
