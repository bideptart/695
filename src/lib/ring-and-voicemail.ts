/* Ring time and where the call lands are ONE decision.
 *
 * -----------------------------------------------------------------------------
 * WHY THEY ARE ONE CONTROL GROUP
 *
 * §6.1, rule 1, and §7 of the handover pack say the same sentence twice: "How
 * long a phone rings before the call gives up, and where it lands when it does,
 * must be set on the same screen. Split them and an admin sets half a rule and
 * believes they set all of it."
 *
 * This module is the model behind that control group, at all three levels —
 * company, office and person. It holds no React: what it answers is what the
 * sentence should say, what the bounds are, and when the number an admin is
 * about to save will never be reached.
 *
 * -----------------------------------------------------------------------------
 * THE BOUNDS, AND ONE DELIBERATE DISAGREEMENT INSIDE THIS REPOSITORY
 *
 * C10 specifies 5 to 120 seconds. `company-ring-time.ts` has always used 5 to
 * 60, for a reason written in its own comments: the stricter of the two
 * reference platforms refuses anything above 60, so offering 90 would let an
 * admin save a number one of them would reject.
 *
 * Both are kept. `RING_SECONDS_MAX` is 120, which is the platform bound and what
 * a save is checked against; `ringTimeAdvisory` warns from 61 upwards and says
 * what the risk is. `company-ring-time.ts` is UNCHANGED — its own picker still
 * offers up to 60, and nothing here widens it behind that screen's back.
 *
 * -----------------------------------------------------------------------------
 * WHAT PRE-EMPTS A RING TIME
 *
 * A ring time is a maximum, not a guarantee. Three other timers can end the call
 * first, and when one of them is shorter the voicemail an admin just configured
 * is never reached:
 *
 *   the carrier's own timeout on the inbound leg
 *   a queue's maximum wait
 *   a queue member's ring timeout
 *
 * `preemption` finds the shortest of those that is under the ring time and says
 * so in words. This is the half that makes a combined control honest: without
 * it, "Ring for 60 seconds, then voicemail" is a sentence the system may simply
 * not perform.
 *
 * PURE. No React, no network, no clock of its own. See
 * tests/ring-and-voicemail-test.cjs.
 */

import type { ResolvedSetting } from '@/lib/settings-resolver';
import { MAX_RING_SECONDS, MIN_RING_SECONDS } from '@/lib/company-ring-time';

/* ONE BOUND PER LEVEL. AUDIT D-7.
 *
 * This file used to declare 5..120 while `company-ring-time.ts` declared 5..60
 * and CLAMPED SILENTLY. Two bounds on one value is how a screen saves a number
 * another screen refuses - and worse here, `readCompanyRingTime` clamps on the
 * way IN, so a stored 90 was DISPLAYED as 60 on the very band that claims to
 * say "what they add up to". The 60 is the one the server validates and the
 * one the company editor offers, so 60 is the bound, in one place, imported.
 *
 * Nothing on this platform can store a value above it: the only writer is the
 * company editor, which clamps to the same constant it exports.
 */
export const RING_SECONDS_MIN = MIN_RING_SECONDS;
export const RING_SECONDS_MAX = MAX_RING_SECONDS;

/** Above this a value is advisory. It is now the bound itself, so nothing in
    range is advisory - kept as a name so callers need not change. */
export const RING_SECONDS_ADVISORY_ABOVE = MAX_RING_SECONDS;

/** A phone rings about once every five seconds, which is how people count it. */
export const SECONDS_PER_RING = 5;

/** Where a call goes when the ring time runs out. */
export type AfterRingKind =
  | 'voicemail'
  | 'another_number'
  | 'another_person'
  | 'department'
  | 'contact_centre'
  | 'menu'
  | 'hang_up';

export const AFTER_RING_NOUN: Record<AfterRingKind, string> = {
  voicemail: 'voicemail',
  another_number: 'another number',
  another_person: 'another person',
  department: 'a department',
  contact_centre: 'a contact centre',
  menu: 'a menu',
  hang_up: 'the call ends',
};

export interface AfterRing {
  kind: AfterRingKind;
  /** The extension, number or uuid the call goes to. */
  value?: string | null;
  /** What an administrator sees it called. */
  label?: string | null;
}

export interface RingAndVoicemail {
  seconds: number;
  after: AfterRing;
}

export const clampRingSeconds = (value: unknown): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return 30;
  return Math.min(RING_SECONDS_MAX, Math.max(RING_SECONDS_MIN, Math.round(n)));
};

export const ringCount = (seconds: number): number =>
  Math.max(1, Math.round(clampRingSeconds(seconds) / SECONDS_PER_RING));

/* ---- The sentence the control group reads as ---------------------------- */

/**
 * "Ring for 30 seconds — about 6 rings — then go to voicemail."
 *
 * One sentence because it is one decision. The destination half is never left
 * out, even when it is `hang_up`: "then the call ends" is the answer an admin
 * most needs to see and the one a split screen hides.
 */
export const describeRingAndVoicemail = (rule: RingAndVoicemail): string => {
  const seconds = clampRingSeconds(rule.seconds);
  const where =
    rule.after.kind === 'hang_up'
      ? 'the call ends'
      : `go to ${String(rule.after.label ?? '').trim() || AFTER_RING_NOUN[rule.after.kind]}`;
  return `Ring for ${seconds} seconds — about ${ringCount(seconds)} rings — then ${where}.`;
};

/* ---- Bounds and warnings ------------------------------------------------ */

export interface RingTimeVerdict {
  ok: boolean;
  /** Empty when the value is fine. One plain sentence when it is not. */
  message: string;
}

export const checkRingSeconds = (value: unknown): RingTimeVerdict => {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.round(n) !== n) {
    return { ok: false, message: 'Ring time has to be a whole number of seconds.' };
  }
  if (n < RING_SECONDS_MIN) {
    return { ok: false, message: `Ring time cannot be less than ${RING_SECONDS_MIN} seconds.` };
  }
  if (n > RING_SECONDS_MAX) {
    return { ok: false, message: `Ring time cannot be more than ${RING_SECONDS_MAX} seconds.` };
  }
  return { ok: true, message: '' };
};

/**
 * A value that SAVES but that is worth a word of warning.
 *
 * AUDIT D-7. This warned from 61 upwards while `checkRingSeconds` accepted up
 * to 120 — the two halves of a single disagreement. With one bound, anything a
 * warning would cover is now REFUSED, and a refusal is not an advisory: saying
 * "many callers hang up first" about a number the save will reject tells the
 * person the wrong thing to fix. So a refused value gets no advisory, and
 * `checkRingSeconds` is the one that speaks. It returns "" for everything
 * today, and stays here as the seam for the day a level offers a longer range.
 */
export const ringTimeAdvisory = (value: unknown): string => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  if (n > RING_SECONDS_MAX) return '';
  if (n <= RING_SECONDS_ADVISORY_ABOVE) return '';
  return `Most phone systems stop at ${RING_SECONDS_ADVISORY_ABOVE} seconds. Longer than that, many callers hang up first.`;
};

/* ---- What would cut the ring short -------------------------------------- */

export type PreemptSource = 'carrier' | 'queue_wait' | 'queue_member';

export interface PreemptingTimeout {
  source: PreemptSource;
  seconds: number;
  /** What an administrator sees it called, when the caller knows. */
  label?: string | null;
}

export interface Preemption {
  /** The shortest timeout that fires before the ring time does, or null. */
  by: PreemptingTimeout | null;
  /** One plain sentence, or empty when nothing pre-empts. */
  message: string;
}

const PREEMPT_NOUN: Record<PreemptSource, string> = {
  carrier: 'the phone company',
  queue_wait: 'the longest wait on this queue',
  queue_member: "this queue's ring timeout",
};

/**
 * Whether anything ends the call before the ring time does.
 *
 * The SHORTEST pre-empting timeout is the one reported: naming the second
 * shortest would have an admin fix one number and still not reach voicemail.
 */
export const preemption = (
  seconds: unknown,
  timeouts: PreemptingTimeout[] = [],
): Preemption => {
  const ring = Number(seconds);
  if (!Number.isFinite(ring)) return { by: null, message: '' };

  const shorter = (Array.isArray(timeouts) ? timeouts : [])
    .filter((t) => t && Number.isFinite(Number(t.seconds)) && Number(t.seconds) < ring)
    .sort((a, b) => Number(a.seconds) - Number(b.seconds));

  const by = shorter[0] ?? null;
  if (!by) return { by: null, message: '' };

  const who = String(by.label ?? '').trim() || PREEMPT_NOUN[by.source];
  return {
    by,
    message:
      `${who} gives up after ${by.seconds} seconds, so a call will never ring for the full ${ring}. ` +
      `Set the ring time to ${by.seconds} seconds or less, or the caller may never reach what you chose here.`,
  };
};

/* ---- The whole control group, resolved ---------------------------------- */

export interface RingAndVoicemailGroup {
  rule: RingAndVoicemail;
  /** The resolved ring time, carrying its source and lock. */
  ringTime: ResolvedSetting;
  /** The resolved destination, carrying its source and lock. */
  destination: ResolvedSetting;
  /** True when the two halves were decided at DIFFERENT levels. */
  split: boolean;
  /** Said out loud when they are, because it is the thing a split screen hides. */
  splitNote: string;
}

/**
 * The two halves, and whether they came from the same level.
 *
 * A ring time from the company and a destination from the office is legal, and
 * it is also the single most confusing state this pair can be in. Saying so is
 * cheap; finding out from a missed call is not.
 */
export const ringAndVoicemailGroup = (
  rule: RingAndVoicemail,
  ringTime: ResolvedSetting,
  destination: ResolvedSetting,
  names?: { office?: string | null },
): RingAndVoicemailGroup => {
  const split = ringTime.source !== destination.source;
  const where = (source: ResolvedSetting['source']) =>
    source === 'company'
      ? 'the company'
      : source === 'office'
        ? String(names?.office ?? '').trim() || 'this office'
        : source === 'person'
          ? 'this person'
          : 'nowhere yet';

  return {
    rule,
    ringTime,
    destination,
    split,
    splitNote: split
      ? `How long it rings comes from ${where(ringTime.source)}; where the call goes comes from ${where(destination.source)}.`
      : '',
  };
};
