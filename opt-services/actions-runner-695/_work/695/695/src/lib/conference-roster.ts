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
 * never an extension. When neither leg ids nor numbers place an on-net
 * caller, a call of ours that ended into this conference (the pre-merge
 * call now in wrap-up, `recentCalls`) still gives their number.
 *
 * Their name: the lead record (the screen, from the call), then a saved
 * phone-book contact whose number IS theirs - compared as E.164, never by a
 * shared tail of digits - then nobody ("Unknown caller"). The switch's own
 * member name is not used for a customer: with no caller-ID name it is just
 * the number again ('919004583988'), and for an on-net caller it is the
 * other company's user. (Owner, 20 Oct 2026 12:09 UTC: +919004583988 read
 * "Umar Ansari" here while the header said "Unknown caller" - a tail-of-
 * digits phone-book match named a different saved number.)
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
  /** This company's saved contacts; matched only on the full E.164 number. */
  phoneBook?: { name: string; phones: string[] }[];
  /** This browser's calls that are part of the conference. */
  calls?: RosterCall[];
  /** This browser's other calls that could have ended into the conference
      (the pre-merge call now in wrap-up), most likely first. Used only for a
      customer nothing else places, and only when one such customer is left. */
  recentCalls?: RosterCall[];
};

const PLACEHOLDERS = new Set(['unknown', 'unknown contact', 'unknown caller', 'unknown member', 'unknown user', 'anonymous', 'null', 'undefined']);

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : '');
const realName = (value: unknown) => {
  const t = text(value);
  return t && !PLACEHOLDERS.has(t.toLowerCase()) ? t : '';
};
const squash = (value: unknown) => text(value).toLowerCase();
/* The switch names a member with no caller-ID name by their number
   ('1000', '919004583988'): that is not a name. */
const switchNameOf = (value: unknown) => {
  const t = realName(value);
  return /^\+?[\d\s().-]+$/.test(t) ? '' : t;
};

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

/**
 * A number as E.164 digits (no '+'), or '' when it is not a phone number.
 * '+' or '00' in front: the digits are the full number. A bare 10-digit
 * number is a North American one (+1). Anything else bare is taken as
 * already carrying its country code - the switch sends '919004583988'.
 */
export const e164Digits = (value: unknown): string => {
  const t = text(value);
  if (!isOutsideNumber(t)) return '';
  let digits = t.replace(/\D/g, '');
  const international = t.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!international && digits.length === 10) digits = `1${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
};

/** The same phone number: equal as E.164, never a shared tail of digits. */
export const sameNumber = (a: unknown, b: unknown): boolean => {
  const x = e164Digits(a);
  return Boolean(x) && x === e164Digits(b);
};

/** The saved contact name for exactly this number ('' when none, or when two
    different names claim it). */
export const phoneBookNameFor = (book: RosterContext['phoneBook'], number: unknown): string => {
  if (!e164Digits(number)) return '';
  const names = new Set(
    (book || [])
      .filter((c) => (c?.phones || []).some((p) => sameNumber(p, number)))
      .map((c) => realName(c?.name))
      .filter(Boolean),
  );
  return names.size === 1 ? [...names][0] : '';
};

/** '919004583988' -> '+919004583988', so the row reads like the header. */
const plus = (value: string) => {
  const digits = e164Digits(value);
  return digits && !text(value).startsWith('+') && /^\d+$/.test(text(value)) ? `+${digits}` : text(value);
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
    const switchName = switchNameOf(m.name) || switchNameOf(m.username);
    const callIsOutside = Boolean(call && isOutsideNumber(call.number));
    const colleague =
      Boolean(dirName) && !callIsOutside && (!switchName || squash(switchName) === squash(dirName));
    return { key, member: m, role: colleague ? 'Colleague' : 'Customer', call };
  });

  /* Two members on one extension of ours (20 Oct 2026 12:49 UTC: the
     colleague on ext 1000 and an on-net caller from another company whose
     own ext is also 1000, both sent as '1000'): only one can be the
     colleague. The one our own call to that extension holds by leg id, else
     the first to join; the other is a customer. */
  const byExt = new Map<string, Draft[]>();
  drafts.forEach((d) => {
    if (d.role !== 'Colleague') return;
    const ext = identifier(memberNumber(d.member));
    byExt.set(ext, [...(byExt.get(ext) || []), d]);
  });
  byExt.forEach((group, ext) => {
    if (group.length < 2) return;
    const joinedAt = (d: Draft) => Number(d.member.joined ?? d.member.joined_at ?? d.member.joinedAt ?? Infinity) || Infinity;
    const keep =
      group.find((d) => d.call && identifier(d.call.number) === ext) ||
      [...group].sort((x, y) => joinedAt(x) - joinedAt(y))[0];
    if (!keep.call) {
      const own = calls.find((c) => !used.has(c.id) && identifier(c.number) === ext);
      if (own) {
        keep.call = own;
        used.add(own.id);
      }
    }
    group.forEach((d) => {
      if (d === keep) return;
      d.role = 'Customer';
      if (d.call) {
        used.delete(d.call.id);
        d.call = null;
      }
    });
  });

  /* A customer the leg ids and numbers could not place, with exactly one of
     our conference calls left over: that call is them. */
  const loose = drafts.filter((d) => d.role === 'Customer' && !d.call);
  /* Never a call with one of our own extensions (a colleague's call): that
     is the colleague, not this customer (20 Oct 2026 13:3x UTC, the USA
     Number caller read "hamza user" off Neel's call with hamza). */
  const spare = calls.filter((c) => !used.has(c.id) && !isExtensionNumber(c.number));
  if (loose.length === 1 && spare.length === 1) loose[0].call = spare[0];

  /* Still nobody for them: a call of ours that ended into the conference -
     by its leg id first, else, with one such customer left, the likeliest
     whose number nobody on the call already has. */
  const recent = (ctx.recentCalls || []).filter((c) => !calls.some((k) => k.id === c.id));
  const stillLoose = drafts.filter((d) => d.role === 'Customer' && !d.call);
  stillLoose.forEach((d) => {
    const id = text(d.member.uniqueId);
    const byLeg = id ? recent.find((c) => !used.has(c.id) && c.legIds.some((leg) => text(leg) === id)) : undefined;
    if (byLeg) {
      d.call = byLeg;
      used.add(byLeg.id);
    }
  });
  const lastLoose = drafts.filter((d) => d.role === 'Customer' && !d.call);
  if (lastLoose.length === 1) {
    const shown = drafts
      .filter((d) => d !== lastLoose[0])
      .map((d) => (d.call && isOutsideNumber(d.call.number) ? d.call.number : memberNumber(d.member)));
    const pick = recent.find(
      (c) => !used.has(c.id) && isOutsideNumber(c.number) && !shown.some((n) => sameNumber(n, c.number)),
    );
    if (pick) {
      lastLoose[0].call = pick;
      used.add(pick.id);
    }
  }

  return drafts.map(({ call, ...d }) => {
    const raw = memberNumber(d.member);
    if (d.role === 'You') return { ...d, number: '', callId: '', fallbackName: 'You' };
    if (d.role === 'Colleague') {
      return { ...d, number: identifier(raw), callId: call?.id || '', fallbackName: realName(ctx.directoryName(identifier(raw))) };
    }
    const number = call && isOutsideNumber(call.number) ? text(call.number) : isOutsideNumber(raw) ? plus(raw) : '';
    /* A saved contact whose number is exactly theirs; nothing else this
       module knows names a customer. */
    const fallbackName = number ? phoneBookNameFor(ctx.phoneBook, number) : '';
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
