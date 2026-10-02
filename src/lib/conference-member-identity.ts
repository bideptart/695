/**
 * Who a conference member is, for the roster on the phone console.
 *
 * The call manager names members from the switch. For anyone it cannot place
 * it sends the literal "Unknown Contact" - which the roster printed, so a
 * saved contact or a colleague read as "Unknown Contact" (2 Oct 2026). And a
 * colleague on a browser phone came through with the random contact their
 * browser registered with ("e4pl6y6b0g") instead of their extension, which no
 * lookup can turn into a name.
 *
 * So, in order:
 *   1. the console's own lookup for the member's number - the users directory
 *      for an extension, the saved contacts for an outside number;
 *   2. the browser call this member was before the merge (matched by leg
 *      uuid), which still knows who it was dialled as;
 *   3. a real name the switch sent;
 *   4. the number itself.
 *
 * Pure, so the rule is tested on its own; the roster passes in the lookups.
 */

export type ConferenceMemberLike = {
  name?: string | null;
  username?: string | null;
  number?: string | null;
  extension?: string | null;
  uniqueId?: string | null;
};

export type ConferenceMemberIdentity = { name: string; number: string };

export type ConferenceMemberLookups = {
  /** Directory / contact-book name for a number or extension, or ''. */
  resolveName: (number: string) => string;
  /** '' for placeholders such as "Unknown Contact", otherwise the text. */
  realName: (value: unknown) => string;
  /** The pre-merge browser call for this leg uuid, if one matches. */
  callForLeg?: (uniqueId: string) => { name?: string | null; number?: string | null } | null;
};

const text = (value: unknown) => String(value ?? '').trim();

/** A phone number or an extension, as opposed to a SIP contact or a name. */
export const isDialableMemberNumber = (value: unknown) => /^\+?[0-9*#][0-9*#\s().-]*$/.test(text(value));

const isNumberLike = (value: string) => /^[+\d][\d\s()+-]*$/.test(value);

export const conferenceMemberIdentity = (
  member: ConferenceMemberLike,
  { resolveName, realName, callForLeg }: ConferenceMemberLookups,
): ConferenceMemberIdentity => {
  const raw = text(member?.number) || text(member?.extension);
  const call = callForLeg?.(text(member?.uniqueId)) || null;
  const callNumber = text(call?.number);
  /* A browser contact id is nobody's number; the call it came from knows the
     extension or number it was dialled as. */
  const number = isDialableMemberNumber(raw) || !callNumber ? raw : callNumber;

  const lookup = (value: string) => (value ? realName(resolveName(value)) : '');
  const callName = realName(call?.name);
  const name =
    lookup(number) ||
    (raw !== number ? lookup(raw) : '') ||
    (callName && !isNumberLike(callName) ? callName : '') ||
    realName(member?.name) ||
    realName(member?.username) ||
    number ||
    'Unknown';

  return { name, number };
};
