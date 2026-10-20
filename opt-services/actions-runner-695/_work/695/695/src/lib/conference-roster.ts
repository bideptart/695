/**
 * Who each person on a conference is, for the campaign call screen's
 * "N on this call" block (owner, 20 Oct 2026).
 *
 * The call manager sends each member as { uniqueId, name, number, is_owner,
 * joined, left, ... } and nothing about which company they belong to. Its
 * `name` is looked up in the member's OWN company's directory, so an on-net
 * caller from another company came through as "sushil yadav 1000" - their
 * company's ext 1000 and user name - printed beside the agent "hamza user
 * 1000" as if a colleague. A customer is never shown by another company's
 * internal extension or user name.
 *
 * The rule, in order:
 *   - You: the member carrying the signed-in agent's extension / username.
 *     When two do (another company's caller can have the same ext), the one
 *     named like the agent wins, then the conference owner, then the first.
 *   - Colleague: an extension of THIS company's directory, the switch naming
 *     them as the directory does (or not naming them at all), and not a
 *     browser call of ours to an outside number.
 *   - Customer: everybody else - outside numbers, and on-net callers from
 *     another company.
 *
 * A customer's number is the outside number of the browser call they were
 * before the merge, else the member's own number when it is an outside one;
 * never an extension. Their name is left to the screen (lead record, phone
 * book), with `fallbackName` the best this module can say on its own.
 *
 * Pure, so the rule is tested by itself (conference-roster.test.ts).
 */

export type RosterMember = {
  uniqueId?: string | null;
  name?: string | null;
  username?: string | null;
  number?: string | null;
  extension?: string | null;
  is_owner?: boolean | null;
  left?: string | null;
  fsServer?: string | null;
  joined?: string | number | null;
  joined_at?: string | number | null;
  joinedAt?: string | number | null;
  start_time?: string | number | null;
};

/** One of this browser's calls in the conference, as it was dialled / rang. */
export type RosterCall = {
  /** The session id; handed back so the screen can name the caller from it. */
  id: string;
  /** The switch leg ids the call carries (liveCallData). */
  legIds: string[];
  /** The number the call was with (remoteNumber or X-ContactNumber). */
  number: string;
};

export type RosterRole = 'You' | 'Customer' | 'Colleague';

export type RosterRow = {
  key: string;
  member: RosterMember;
  role: RosterRole;
  /** Number to print: an outside number for a customer, the ext for a colleague, '' for you. */
  number: string;
  /** This browser's call this member was before the merge, if one matches. */
  callId: string;
  /** A name this module can vouch for ('' when the screen must work it out). */
  fallbackName: string;
};

export type RosterContext = {
  /** The agent's extension, SIP username and the like. */
  myIdentifiers: unknown[];
  /** The agent's own name, for telling two members on the same ext apart. */
  myName?: string | null;
  /** This company's users directory: ext -> name ('' when nobody has it). */
  directoryName: (extension: string) => string;
  /** The phone book: an outside number -> saved name ('' when none). */
  phoneBookName?: (number: string) => string;
  /** This browser's calls that are part of the conference. */
  calls?: RosterCall[];
};

const PLACEHOLDERS = new Set(['unknown', 'unknown contact', 'unknown caller', 'unknown member', 'unknown user', 'anonymous', 'null', 'undefined']);

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '');
const realName = (value: unknown) => {
  const t = text(value);
  return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : '';
};
const squash = (value: unknown) => text(value).toLowerCase();

/** The user part of a dial target, without sip:, @domain or a leading +. */
const identifier = (value: unknown): string => {
  let t = text(value).toLowerCase();
  if (!t) return '';
  t = t.replace(/^sips?:/, '').split('@')[0].split(';')[0];
  return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '') : t;
};

/** An internal extension (1-6 digits), as opposed to a phone number. */
export const isExtensionNumber = (value: unknown): boolean => /^\d{1,6}$/.test(identifier(value));

/** A phone number from outside (7+ digits), as opposed to an extension or a SIP contact. */
export const isOutsideNumber = (value: unknown): boolean => {
  const t = text(value);
  if (!/^\+?[\d\s().-]+$/.test(t)) return false;
  return t.replace(/\D/g, '').length >= 7;
};

const lastDigits = (value: unknown) => text(value).replace(/\D/g, '').slice(-10);
const sameNumber = (a: unknown, b: unknown) => {
  const x = lastDigits(a);
  return x.length >= 7 && x === lastDigits(b);
};

const memberNumber = (m: RosterMember) => text(m?.number) || text(m?.extension);

export const conferenceRoster = (members: RosterMember[], ctx: RosterContext): RosterRow[] => {
  const present = (Array.isArray(members) ? members : []).filter((m) => m && !m.left);
  const mine = new Set(ctx.myIdentifiers.map(identifier).filter(Boolean));
  const myName = squash(ctx.myName);
  const carriesMine = (m: RosterMember) =>
    [m.extension, m.number, m.username, m.uniqueId].map(identifier).filter(Boolean).some((v) => mine.has(v));

  /* Exactly one You. */
  const mineCandidates = present.filter(carriesMine);
  const me =
    mineCandidates.find((m) => myName && squash(m.name) === myName) ||
    mineCandidates.find((m) => m.is_owner === true) ||
    mineCandidates[0] ||
    null;

  /* This browser's calls by leg id, and those not yet matched to a member. */
  const calls = ctx.calls || [];
  const used = new Set<string>();
  const callOf = (m: RosterMember): RosterCall | null => {
    const id = text(m.uniqueId);
    const byLeg = id ? calls.find((c) => !used.has(c.id) && c.legIds.some((leg) => text(leg) === id)) : undefined;
    if (byLeg) return byLeg;
    const n = memberNumber(m);
    return calls.find((c) => !used.has(c.id) && sameNumber(c.number, n)) || null;
  };

  type Draft = Omit<RosterRow, 'callId' | 'number' | 'fallbackName'> & { call: RosterCall | null };
  const drafts: Draft[] = present.map((m, index) => {
    const key = text(m.uniqueId) || `${memberNumber(m)}-${index}`;
    if (m === me) return { key, member: m, role: 'You', call: null };
    const call = callOf(m);
    if (call) used.add(call.id);
    const raw = memberNumber(m);
    const ext = isExtensionNumber(raw) ? identifier(raw) : '';
    const dirName = ext && !mine.has(ext) ? realName(ctx.directoryName(ext)) : '';
    const switchName = realName(m.name) || realName(m.username);
    const callIsOutside = Boolean(call && isOutsideNumber(call.number));
    const colleague =
      Boolean(dirName) && !callIsOutside && (!switchName || squash(switchName) === squash(dirName));
    return { key, member: m, role: colleague ? 'Colleague' : 'Customer', call };
  });

  /* A customer the leg ids and numbers could not place, with exactly one of
     our conference calls left over: that call is them. */
  const loose = drafts.filter((d) => d.role === 'Customer' && !d.call);
  const spare = calls.filter((c) => !used.has(c.id));
  if (loose.length === 1 && spare.length === 1) loose[0].call = spare[0];

  return drafts.map(({ call, ...d }) => {
    const raw = memberNumber(d.member);
    if (d.role === 'You') return { ...d, number: '', callId: '', fallbackName: 'You' };
    if (d.role === 'Colleague') {
      return { ...d, number: identifier(raw), callId: call?.id || '', fallbackName: realName(ctx.directoryName(identifier(raw))) };
    }
    const number = call && isOutsideNumber(call.number) ? text(call.number) : isOutsideNumber(raw) ? raw : '';
    /* Only an outside number's own labels; another company's user name and
       extension never stand for the customer. */
    const fallbackName =
      (number ? realName(ctx.phoneBookName?.(number)) : '') ||
      (isOutsideNumber(raw) && !(myName && squash(d.member.name) === myName) ? realName(d.member.name) : '');
    return { ...d, number, callId: call?.id || '', fallbackName };
  });
};

/** "Unknown caller" and friends are not initials. */
export const rosterInitials = (name: string): string => {
  const words = realName(name).split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
  if (!words.length) return '?';
  const letters = words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[words.length - 1][0]}`;
  return letters.toUpperCase();
};
