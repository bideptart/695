/* Did the call get through to the person, or did it never leave the network?
 *
 * WHY THIS FILE EXISTS. Between 11 and 15 Sep 2026, half of every outbound
 * campaign leg this platform placed was refused by the carrier with SIP
 * 500 Service Unavailable - FreeSWITCH `hangup_cause=NORMAL_TEMPORARY_FAILURE`,
 * `sip_hangup_disposition=recv_refuse`, `billsec=0` on every single one.
 * Measured on 104 (read-only), campaign_call_logs since 11 Sep: 374 of 779
 * legs to India, 48%. All time, all tenants: 414 NORMAL_TEMPORARY_FAILURE out
 * of 1,662 rows, next to 44 MANDATORY_IE_MISSING and 16
 * INCOMPATIBLE_DESTINATION - all three the same thing, the network would not
 * carry the call.
 *
 * campaign-api writes those as outcome FAILED. Every screen then drew them in
 * red beside the contact's name, next to real outcomes, and counted them in
 * the denominator of the answer rate. So a campaign whose leads were never
 * rung read as a campaign whose leads would not pick up, and the owner has
 * been reading test campaigns that way for days.
 *
 * THE DISTINCTION THIS FILE DRAWS, and the only one that matters:
 *
 *     we reached the person and this happened   <- a lead outcome
 *     we never reached the network at all       <- a carrier fault
 *
 * A carrier fault says NOTHING about the lead. Nobody's phone lit up, nobody
 * declined, and no campaign setting - hours, attempts, caller ID, pacing -
 * changes it. So it must never be worded as the lead's doing and must never
 * sit inside the denominator of an answer rate.
 *
 * HOW IT RELATES TO THE OTHER TWO VOCABULARY FILES. campaign-outcome-words.ts
 * mirrors campaign-api's own five buckets (answered / abandoned / machine /
 * busy / noAnswer, everything else "failed") and must keep mirroring them, or
 * the tiles and the Attempts list would count one call twice. This file is a
 * SECOND, FINER reading of the same status word: it splits that "failed"
 * residual into the part that is the network's fault and the part that is
 * still unknown, and it corrects two words the server's own lists miss.
 * Nothing here changes what campaign-outcome-words says; screens use both.
 *
 * Deliberately pure: a status word in, a verdict and a sentence out. No
 * React, no clock, no network. Tested in campaign-reach.test.ts.
 */

/** The verdict on one dial attempt. */
export type Reach =
  /** A person picked up and there was talk time. */
  | 'reached'
  /** It rang at the far end and nobody picked up. */
  | 'no_answer'
  /** It rang and the line was engaged, or the person declined. */
  | 'busy'
  /** A machine picked up. */
  | 'machine'
  /** The person answered and WE dropped it - no agent was free. */
  | 'abandoned'
  /** The phone network refused to carry the call. The lead was never rung. */
  | 'network_refused'
  /** The network says there is no such number. About the data, not the person. */
  | 'bad_number'
  /** We never placed a call at all: do-not-call, no consent, held. */
  | 'not_dialled'
  /** The record does not say what happened. Never dress this up. */
  | 'unclear';

/* ── the status words, from the live log ──────────────────────────────────
 *
 * Every word below was read out of campaign_call_logs / campaign_numbers on
 * 104 on 15 Sep 2026, or is the FreeSWITCH cause for the same condition and
 * is listed so the screens stay right the next time the carrier misbehaves
 * differently. Counts in the comments are all-time, all tenants.
 */

/** A person picked up. campaign-api's ANSWERED_STATUSES, word for word. */
const ANSWERED = ['ANSWERED', 'ANSWER', 'SUCCESS', 'COMPLETED', 'COMPLETE'];

/** We dropped it because no agent was free. */
const ABANDONED = ['ABANDONED', 'AGENT_ABANDONED'];

/** A machine picked up. */
const MACHINE = ['ANSWERING_MACHINE', 'VOICEMAIL_LEFT', 'MACHINE'];

/**
 * It rang and the far end said no.
 *
 * `USER BUSY` - with a space - is in the live log 24 times and is in NEITHER
 * campaign-api's BUSY list nor campaign-outcome-words', so those 24 calls are
 * counted as failures today. It is the same thing as USER_BUSY; the writer
 * simply spelled it with the space FreeSWITCH prints. Written up for lane
 * `carrier` as a server-side fix; handled here either way.
 */
const BUSY = [
  'USER_BUSY',
  'USER BUSY',
  'BUSY',
  'CALL_REJECTED',
  'NORMAL_CIRCUIT_CONGESTION',
];

/** It rang and nobody picked up, or we gave up first. */
const NO_ANSWER = [
  'NO_ANSWER',
  'NO ANSWER',
  'NO_USER_RESPONSE',
  'ORIGINATOR_CANCEL',
  'ALLOTTED_TIMEOUT',
  'CANCEL',
  'PROGRESS_TIMEOUT',
  'NORMAL_CLEARING',
];

/**
 * The network would not carry the call. The lead was never rung.
 *
 * NORMAL_TEMPORARY_FAILURE (414 rows) is the carrier answering our INVITE
 * with SIP 500 Service Unavailable. MANDATORY_IE_MISSING (44) is the carrier
 * rejecting the INVITE itself - the 10 Sep outbound outage. INCOMPATIBLE_
 * DESTINATION (16) is the media leg refused. NO_ROUTE_DESTINATION (1) is no
 * route to the country at all. The rest are the standard FreeSWITCH causes
 * for the same condition, listed so a new carrier fault reads correctly the
 * first time rather than after somebody notices.
 *
 * RECOVERY_ON_TIMER_EXPIRE is here deliberately: it is a SIP 408, meaning the
 * far network never replied to our INVITE. That is not "the person did not
 * answer" - there was nothing to answer.
 */
const NETWORK_REFUSED = [
  'NORMAL_TEMPORARY_FAILURE',
  'MANDATORY_IE_MISSING',
  'INCOMPATIBLE_DESTINATION',
  'NO_ROUTE_DESTINATION',
  'NETWORK_OUT_OF_ORDER',
  'SERVICE_UNAVAILABLE',
  'SERVICE_NOT_IMPLEMENTED',
  'DESTINATION_OUT_OF_ORDER',
  'GATEWAY_DOWN',
  'SWITCH_CONGESTION',
  'CALL_REJECTED_BY_CARRIER',
  'RECOVERY_ON_TIMER_EXPIRE',
  'CHAN_NOT_IMPLEMENTED',
];

/**
 * There is no such number.
 *
 * Today this is filed under "no answer", which tells a supervisor to try
 * again on a number that will never work. It is a real finding about the
 * lead - the data is wrong - so it counts as an attempt, unlike a carrier
 * refusal, but it is not a person declining to pick up.
 */
const BAD_NUMBER = ['UNALLOCATED_NUMBER', 'INVALID_NUMBER_FORMAT', 'NO_ROUTE_TRANSIT_NET'];

/** Never placed. The dialer records these against the lead, not as a call. */
const NOT_DIALLED = ['DNC', 'SKIPPED', 'NOT_DIALLED', 'NOT_DIALED', 'NO_CONSENT'];

/**
 * Words that say nothing.
 *
 * FAILURE is campaign-api's own generic word (2 rows) - it does not say which
 * side failed. OFFERED is an in-flight state that reached the log once. Both
 * are honestly unclear, and saying so beats guessing.
 */
const UNCLEAR = ['FAILURE', 'FAILED', 'OFFERED', 'RINGING', 'IN_PROGRESS'];

export const normalizeReachWord = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

/** One dial attempt, in the shape any of the three writers stores it. */
export type ReachInput = {
  /** campaign_call_logs.status / campaign_numbers.systemDisposition. */
  status?: unknown;
  /** The switch's own cause, when the row carries it separately. */
  hangupCause?: unknown;
  /** Talk time in seconds. Zero means nobody spoke, whatever the word says. */
  billsec?: unknown;
  /** True when what picked up left a voicemail. */
  isVoicemail?: unknown;
  /** FreeSWITCH sip_hangup_disposition, when a caller has it. */
  sipDisposition?: unknown;
};

const seconds = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Does this record actually state a talk time?
 *
 * "billsec: 0" is a fact - nobody spoke. "billsec missing" is an absence, and
 * an absence must not be read as a fact: a caller that hands over only a
 * status word would otherwise have every answered call demoted to "not
 * known". Every row of campaign_call_logs carries the field, so in practice
 * this only protects callers that do not.
 */
const statesTalkTime = (value: unknown): boolean =>
  value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

/**
 * The verdict on one attempt.
 *
 * Order matters. Talk time is checked first because it is the one fact no
 * writer disagrees about: if a person talked, the call reached them, and the
 * word beside it cannot say otherwise. Then the carrier's own refusal, which
 * outranks everything after it because it happened before any of the rest
 * could. `sip_hangup_disposition: recv_refuse` is the carrier's refusal in
 * FreeSWITCH's own words and is trusted when a caller can supply it.
 */
export const reachOf = (input?: ReachInput | null): Reach => {
  const word = normalizeReachWord(input?.status) || normalizeReachWord(input?.hangupCause);
  const talk = seconds(input?.billsec);
  const voicemail = input?.isVoicemail === true;
  const refusedBySip = normalizeReachWord(input?.sipDisposition) === 'RECV_REFUSE';

  /* Somebody spoke. Machines talk too, so a machine verdict still wins. */
  if (talk > 0 && (MACHINE.includes(word) || voicemail)) return 'machine';
  if (talk > 0 && ANSWERED.includes(word)) return 'reached';

  if (refusedBySip && !talk) return 'network_refused';
  if (NETWORK_REFUSED.includes(word)) return 'network_refused';
  if (BAD_NUMBER.includes(word)) return 'bad_number';
  if (ABANDONED.includes(word)) return 'abandoned';
  if (MACHINE.includes(word) || voicemail) return 'machine';
  if (BUSY.includes(word)) return 'busy';
  if (NO_ANSWER.includes(word)) return 'no_answer';
  if (NOT_DIALLED.includes(word)) return 'not_dialled';

  /* An "answered" word whose record states a talk time of zero. The
     early-media case: the carrier sent 183 with audio and the switch read it
     as an answer, so the log says SUCCESS and the call never happened. 26 of
     these in the 5-day window on the busiest tenant. It is not a reach, and
     it is not provably the carrier's doing either, so it stays honestly
     unclear. A record that simply does not mention talk time is taken at its
     word instead. */
  if (ANSWERED.includes(word)) return statesTalkTime(input?.billsec) ? 'unclear' : 'reached';
  if (UNCLEAR.includes(word)) return 'unclear';
  if (!word) return 'unclear';
  return 'unclear';
};

/** The same verdict when all a caller has is the word. */
export const reachOfStatus = (status: unknown): Reach => reachOf({ status });

/* ── the words on the screen ──────────────────────────────────────────── */

export type ReachWords = {
  /** The full sentence a row shows. */
  label: string;
  /** The same thing in a tile or a badge, where there is no room. */
  short: string;
  /** Why, in one sentence, with no jargon and no blame on the lead. */
  explain: string;
  tone: 'pos' | 'neu' | 'warn' | 'crit' | 'acc';
};

/**
 * Plain English. Rules the wording keeps:
 *
 *   - a carrier fault never reads as something the contact did;
 *   - no SIP word, no cause name, no "FAILED" in anything a supervisor sees;
 *   - a carrier fault is amber, not red. Red beside a person's name reads as
 *     "this lead is a dead end", which is the misreading this whole file
 *     exists to stop.
 */
export const REACH_WORDS: Record<Reach, ReachWords> = {
  reached: {
    label: 'Answered',
    short: 'Answered',
    explain: 'The person picked up and spoke to us.',
    tone: 'pos',
  },
  no_answer: {
    label: 'No answer',
    short: 'No answer',
    explain: 'It rang at their end and nobody picked up.',
    tone: 'neu',
  },
  busy: {
    label: 'Busy',
    short: 'Busy',
    explain: 'It rang and the line was engaged, or the call was declined.',
    tone: 'neu',
  },
  machine: {
    label: 'Answering machine',
    short: 'Machine',
    explain: 'A machine picked up instead of a person.',
    tone: 'warn',
  },
  abandoned: {
    label: 'Dropped by us — nobody was free',
    short: 'Dropped by us',
    explain: 'The person picked up and no agent was free in time, so we dropped the call.',
    tone: 'crit',
  },
  network_refused: {
    label: 'Not dialled — the phone network refused the call',
    short: 'Network refused',
    explain:
      'The phone network would not carry this call, so it never got through. Nobody’s phone rang and the contact did nothing — this is the network, not the lead, and no campaign setting changes it.',
    tone: 'warn',
  },
  bad_number: {
    label: 'Wrong number — the network says it does not exist',
    short: 'Wrong number',
    explain: 'The network says there is no such number, so this one will never connect as it stands.',
    tone: 'warn',
  },
  not_dialled: {
    label: 'Not dialled',
    short: 'Not dialled',
    explain: 'No call was placed to this contact.',
    tone: 'neu',
  },
  unclear: {
    label: 'Not known',
    short: 'Not known',
    explain: 'The call record does not say what happened, so nothing is claimed here.',
    tone: 'neu',
  },
};

export const reachWords = (input?: ReachInput | null): ReachWords => REACH_WORDS[reachOf(input)];

/**
 * Did we actually get through to this person?
 *
 * The one question every tile, rate and chip should be asking before it
 * counts a call. False means the attempt says nothing about the lead.
 */
export const gotThroughToThePerson = (reach: Reach): boolean =>
  reach === 'reached' ||
  reach === 'no_answer' ||
  reach === 'busy' ||
  reach === 'machine' ||
  reach === 'abandoned';

/**
 * May this attempt be counted as a result for the lead?
 *
 * A wrong number is a real finding about the lead even though nobody rang, so
 * it counts. A carrier refusal, an unplaced call and an unreadable record do
 * not.
 */
export const countsAsLeadOutcome = (reach: Reach): boolean =>
  gotThroughToThePerson(reach) || reach === 'bad_number';

/* ── counting a set of attempts ───────────────────────────────────────── */

export type ReachCounts = Record<Reach, number> & { placed: number };

export const emptyReachCounts = (): ReachCounts => ({
  placed: 0,
  reached: 0,
  no_answer: 0,
  busy: 0,
  machine: 0,
  abandoned: 0,
  network_refused: 0,
  bad_number: 0,
  not_dialled: 0,
  unclear: 0,
});

/** Count a page of attempts by verdict. Exact: every row is read. */
export const countReach = (rows: Array<ReachInput | null | undefined>): ReachCounts => {
  const counts = emptyReachCounts();
  for (const row of rows || []) {
    const reach = reachOf(row);
    counts[reach] += 1;
    counts.placed += 1;
  }
  return counts;
};

/* ── the honest denominator ───────────────────────────────────────────── */

/**
 * A rate and the denominator it was taken over.
 *
 * Same three fields as `storedAnswerRate` below, deliberately: a screen
 * should be able to swap the live counters for the stored report without
 * learning a second shape.
 */
export type ReachRates = {
  /** Calls that actually got through to a phone. The denominator. */
  gotThrough: number;
  /** Answered over calls that got through, to one decimal. Null when none did. */
  pct: number | null;
  /** The sentence that says what the percentage is out of. Always shown. */
  note: string;
};

const oneDecimal = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

/**
 * The answer rate, with carrier refusals out of the bottom of the fraction.
 *
 * "12% answered" over a denominator that is half calls the network refused is
 * not an answer rate, it is two different problems averaged together. The
 * note is not optional: a percentage whose denominator is not on the screen
 * is the thing that misled everybody in the first place.
 */
export const reachRates = (counts: {
  placed?: number;
  reached?: number;
  network_refused?: number;
  unclear?: number;
  not_dialled?: number;
}): ReachRates => {
  const placed = Math.max(0, Number(counts?.placed) || 0);
  const refused = Math.max(0, Number(counts?.network_refused) || 0);
  const notDialled = Math.max(0, Number(counts?.not_dialled) || 0);
  const gotThrough = Math.max(0, placed - refused - notDialled);
  const reached = Math.max(0, Number(counts?.reached) || 0);
  return {
    gotThrough,
    pct: oneDecimal(reached, gotThrough),
    note: refused
      ? `out of ${gotThrough} call${gotThrough === 1 ? '' : 's'} that got through — ${refused} the phone network refused ${refused === 1 ? 'is' : 'are'} left out`
      : `out of ${gotThrough} call${gotThrough === 1 ? '' : 's'} that got through`,
  };
};

/* ── what the stored report can and cannot tell us ────────────────────── */

/**
 * The totals campaign-api's compliance report returns, and nothing more.
 *
 * It has no carrier bucket. It counts every row of the call log as `calls`
 * and then reports five buckets that do not add up to it, because everything
 * it does not recognise is silently dropped from the breakdown.
 */
export type StoredTotals = {
  calls?: number | null;
  answered?: number | null;
  abandoned?: number | null;
  machine?: number | null;
  busy?: number | null;
  noAnswer?: number | null;
} | null | undefined;

export type NeverGotThrough = {
  /** How many calls the report accounts for in none of its five buckets. */
  count: number;
  /** Calls minus that: the honest denominator for a rate. */
  gotThrough: number;
  /**
   * False, always, today. The server returns no carrier bucket, so this count
   * is a subtraction, not a measurement, and every screen that shows it says
   * so. It becomes true the day lane `carrier` adds the bucket.
   */
  exact: boolean;
  /** The sentence that goes under the number. */
  note: string;
};

/**
 * How many of a campaign's calls never got through, from the stored report.
 *
 * WHAT THIS IS AND IS NOT, because the screens repeat it and it must be true.
 * campaign-api's compliance report returns calls, answered, abandoned,
 * machine, busy and noAnswer. Those five buckets are built from fixed lists
 * of status words; anything not in a list - NORMAL_TEMPORARY_FAILURE most of
 * all - is counted in `calls` and in none of the five. So the leftover is
 * exactly "the calls the report will not place", and on this platform that
 * leftover is overwhelmingly the carrier: on the busiest tenant over the five
 * days to 15 Sep it was 393 calls, of which 367 were NORMAL_TEMPORARY_FAILURE
 * (93%), 23 an "answered" word with no talk time, 2 a generic FAILURE and 1 a
 * spelling the server's own busy list misses.
 *
 * It is therefore NOT a carrier-refusal count and no screen may call it one.
 * It is a "never got through" count that is nearly all carrier refusals, and
 * the screens say that in those words. The exact split needs one server
 * change, written up for lane `carrier`.
 */
export const neverGotThrough = (totals: StoredTotals): NeverGotThrough => {
  const n = (value: unknown) => Math.max(0, Number(value) || 0);
  const calls = n(totals?.calls);
  const placed =
    n(totals?.answered) +
    n(totals?.abandoned) +
    n(totals?.machine) +
    n(totals?.busy) +
    n(totals?.noAnswer);
  const count = Math.max(0, calls - placed);
  const gotThrough = Math.max(0, calls - count);
  return {
    count,
    gotThrough,
    exact: false,
    note: count
      ? 'Calls that never got through to a phone. Nearly all of these are the phone network refusing the call before it could ring — not the leads, and not anything the campaign settings can change. The call log does not yet break them down, so this is every call the report places in none of its buckets.'
      : 'Every call in this window got through to a phone.',
  };
};

/**
 * The answer rate a stored report can honestly show, and its denominator.
 *
 * Same fraction the screens used to draw, with the calls that never got
 * through taken out of the bottom, and the sentence that says so.
 */
export const storedAnswerRate = (
  totals: StoredTotals,
): { pct: number | null; note: string; gotThrough: number; neverGotThrough: number } => {
  const miss = neverGotThrough(totals);
  const answered = Math.max(0, Number(totals?.answered) || 0);
  return {
    pct: oneDecimal(answered, miss.gotThrough),
    gotThrough: miss.gotThrough,
    neverGotThrough: miss.count,
    note: miss.count
      ? `of the ${miss.gotThrough} call${miss.gotThrough === 1 ? '' : 's'} that got through · ${miss.count} that never got through ${miss.count === 1 ? 'is' : 'are'} left out`
      : `of all ${miss.gotThrough} call${miss.gotThrough === 1 ? '' : 's'} placed`,
  };
};

/**
 * The one-line explanation that goes beside a "never got through" figure.
 *
 * Kept here so the four screens that show the figure cannot drift apart on
 * what they claim it means.
 */
export const NEVER_GOT_THROUGH_LABEL = 'Never got through';
export const NEVER_GOT_THROUGH_ONE_LINER =
  'the phone network refused the call — not the leads, and no campaign setting changes it';
