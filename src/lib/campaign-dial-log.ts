/**
 * One row per call attempt, updated in place, for the campaign page's live
 * dial log.
 *
 * What it replaced: an append-only event feed. The engine records "Dialling
 * X", then "Ringing X", then "Offering X to an agent", then "X - Abandoned"
 * as four separate entries, newest first, so on 13 Sep the owner's log showed
 * a row still saying "Ringing" three minutes after that call was over, and
 * there was no way to see what became of any one contact without reading the
 * feed backwards.
 *
 * Where the lifecycle actually lives: `live.calls.rows` - the engine's own
 * `LiveCall` objects, each keyed and each carrying the whole story (dialedAt,
 * ringingAt, answeredAt, bridgedAt, endedAt, status, outcome, hangupCause,
 * talkSec, attempt). The `events` feed carries no call id at all, so it cannot
 * be grouped; it is used only for the two things calls do not cover: skipped
 * leads, and calls that finished before this browser was looking.
 *
 * Why rows are carried forward: the engine drops an ended call from the board
 * about twenty seconds after it ends (ENDED_RETENTION_MS). Without keeping the
 * finished row here, a call would reach its conclusion and then vanish. So each
 * merge is given the previous rows and keeps the finished ones.
 *
 * Honesty rules, in order of importance:
 *   - a row whose call has ended never keeps an in-progress label;
 *   - a row still in progress shows elapsed time, so "live" is obviously live;
 *   - when the live feed is lost, an unfinished row stops claiming a state and
 *     says the outcome is not known here - the page then shows what is stored.
 */

export type DialLogPhase =
  | 'dialing'
  | 'ringing'
  | 'answered'
  | 'offering'
  | 'talking'
  | 'done'
  | 'skipped'
  | 'unknown';

export type DialLogRow = {
  /** The engine's own call key, or a synthetic one for skips and recovered ends. */
  key: string;
  /** When the attempt started, for ordering. */
  ts: number;
  contactName: string;
  phone: string;
  phase: DialLogPhase;
  /** The words in the Outcome column. */
  label: string;
  tone: 'pos' | 'warn' | 'crit' | 'neu';
  /** The reason and the duration, in plain words. */
  detail: string;
  /** Seconds this row has been in its current in-progress state, or null. */
  elapsedSec: number | null;
  /** True once the attempt has reached a conclusion. */
  done: boolean;
};

const clean = (value: unknown): string => String(value ?? '').trim();
const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const mmss = (seconds: number): string =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, Math.round(seconds)) % 60).padStart(2, '0')}`;

const digits = (value: unknown): string => clean(value).replace(/\D/g, '');

const attemptText = (call: any): string => {
  const attempt = num(call?.attempt);
  const max = num(call?.maxAttempts);
  if (!attempt) return '';
  return max ? `attempt ${attempt}/${max}` : `attempt ${attempt}`;
};

const join = (...parts: Array<string | null | undefined>): string =>
  parts.map((part) => clean(part)).filter(Boolean).join(' · ');

const agentOf = (call: any): string =>
  clean(call?.agentName) || clean(call?.agentExtension) || '';

/** The final word on a call the engine has ended: what happened, why, how long. */
const finishedRow = (call: any): Pick<DialLogRow, 'label' | 'tone' | 'detail'> => {
  const outcome = clean(call?.outcome).toUpperCase();
  const cause = clean(call?.hangupCause).toUpperCase();
  const attempt = attemptText(call);
  const rang = call?.ringingAt && call?.endedAt
    ? Math.max(0, Math.round((num(call.endedAt) - num(call.ringingAt)) / 1000))
    : 0;

  switch (outcome) {
    case 'ABANDONED':
      return {
        label: 'Abandoned',
        tone: 'crit',
        detail: join('answered, no agent was free in time', attempt),
      };
    case 'MACHINE':
      return {
        label: 'Machine',
        tone: 'warn',
        detail: join(
          cause === 'VOICEMAIL_LEFT' ? 'message left' : 'answering machine, no message left',
          attempt,
        ),
      };
    case 'NO_ANSWER':
      return {
        label: 'No answer',
        tone: 'neu',
        detail: join(rang ? `rang ${rang} s` : '', attempt),
      };
    case 'BUSY':
      return { label: 'Busy', tone: 'neu', detail: join('the line was busy', attempt) };
    case 'FAILED':
      return {
        label: 'Failed',
        tone: 'crit',
        detail: join(cause ? `the carrier refused — ${cause}` : 'the call could not be placed', attempt),
      };
    case 'CANCEL':
      return {
        label: 'Cancelled',
        tone: 'neu',
        detail: join(cause || 'given up before it connected', attempt),
      };
    case 'ANSWERED':
    case 'CONNECTED':
    default: {
      const talk = num(call?.talkSec);
      const agent = agentOf(call);
      /* An "ended" call with no outcome at all is not a completed one; say so
         rather than dressing it up as a finished conversation. */
      if (!outcome && !talk && !call?.bridgedAt) {
        return { label: 'Ended', tone: 'neu', detail: join(cause, attempt) };
      }
      return {
        label: 'Completed',
        tone: 'pos',
        detail: join(agent ? `with ${agent}` : '', `talk ${mmss(talk)}`),
      };
    }
  }
};

/** Where a call that is still up has got to, and how long it has been there. */
const inFlightRow = (
  call: any,
  now: number,
): Pick<DialLogRow, 'phase' | 'label' | 'tone' | 'detail' | 'elapsedSec'> => {
  const status = clean(call?.status);
  const since = (at: unknown) => Math.max(0, Math.round((now - num(at || call?.dialedAt)) / 1000));
  const attempt = attemptText(call);
  const agent = agentOf(call);

  switch (status) {
    case 'ringing':
      return {
        phase: 'ringing',
        label: 'Ringing',
        tone: 'warn',
        detail: join(attempt),
        elapsedSec: since(call?.ringingAt),
      };
    case 'answered':
      return {
        phase: 'answered',
        label: 'Answered',
        tone: 'warn',
        detail: join('waiting for a free agent', attempt),
        elapsedSec: since(call?.answeredAt),
      };
    case 'offering':
      return {
        phase: 'offering',
        label: 'Offering',
        tone: 'warn',
        detail: join(agent ? `ringing ${agent}` : 'ringing an agent', attempt),
        elapsedSec: since(call?.answeredAt),
      };
    case 'talking':
      return {
        phase: 'talking',
        label: 'Connected',
        tone: 'pos',
        detail: join(agent ? `with ${agent}` : 'with an agent'),
        elapsedSec: since(call?.bridgedAt),
      };
    default:
      return {
        phase: 'dialing',
        label: 'Calling',
        tone: 'neu',
        detail: join(attempt),
        elapsedSec: since(call?.dialedAt),
      };
  }
};

const rowFromCall = (call: any, now: number): DialLogRow => {
  const key = clean(call?.key) || clean(call?.sipCallId) || clean(call?.callUuid);
  const base = {
    key,
    ts: num(call?.dialedAt) || now,
    contactName: clean(call?.contactName),
    phone: clean(call?.phone),
  };
  if (clean(call?.status) === 'ended') {
    return { ...base, ...finishedRow(call), phase: 'done', elapsedSec: null, done: true };
  }
  return { ...base, ...inFlightRow(call, now), done: false };
};

/* Events that finish a call, for the case where this browser arrived after the
   engine had already dropped the call from the board. */
const TERMINAL_EVENT_KINDS = new Set(['end', 'abandon']);

const rowFromEvent = (event: any): DialLogRow | null => {
  const kind = clean(event?.kind);
  const ts = num(event?.ts);
  if (!ts) return null;

  if (kind === 'skip') {
    return {
      key: `skip:${ts}`,
      ts,
      contactName: clean(event?.contactName) || clean(event?.text),
      phone: clean(event?.phone),
      phase: 'skipped',
      label: 'Skipped',
      tone: 'warn',
      detail: clean(event?.detail) || clean(event?.text),
      elapsedSec: null,
      done: true,
    };
  }

  if (!TERMINAL_EVENT_KINDS.has(kind)) return null;
  const outcome = clean(event?.outcome).toUpperCase();
  const label =
    {
      CONNECTED: 'Completed',
      ANSWERED: 'Completed',
      ABANDONED: 'Abandoned',
      MACHINE: 'Machine',
      NO_ANSWER: 'No answer',
      BUSY: 'Busy',
      FAILED: 'Failed',
      CANCEL: 'Cancelled',
    }[outcome] || 'Ended';
  const tone: DialLogRow['tone'] =
    label === 'Completed' ? 'pos' : ['Abandoned', 'Failed'].includes(label) ? 'crit' : label === 'Machine' ? 'warn' : 'neu';
  return {
    key: `evt:${ts}`,
    ts,
    contactName: clean(event?.contactName) || clean(event?.text),
    phone: clean(event?.phone),
    phase: 'done',
    label,
    tone,
    detail: clean(event?.detail),
    elapsedSec: null,
    done: true,
  };
};

/** An unfinished row the live feed no longer backs must stop claiming a state. */
const toUnknown = (row: DialLogRow): DialLogRow => ({
  ...row,
  phase: 'unknown',
  label: 'Not known here',
  tone: 'neu',
  detail: 'The live feed stopped before this call finished — see the stored outcome below.',
  elapsedSec: null,
});

export const DIAL_LOG_ROW_LIMIT = 60;

/**
 * Merge the engine's board and event feed onto the rows already on screen.
 *
 * `previous` is what this function returned last time; pass it back so a call
 * the engine has since dropped keeps the conclusion it reached.
 */
export const mergeDialLogRows = (input: {
  calls?: any[];
  events?: any[];
  previous?: DialLogRow[];
  now?: number;
  /** False when the board is stale or gone. */
  liveFresh?: boolean;
  limit?: number;
}): DialLogRow[] => {
  const now = num(input.now) || Date.now();
  const limit = num(input.limit) || DIAL_LOG_ROW_LIMIT;
  const liveFresh = input.liveFresh !== false;

  const byKey = new Map<string, DialLogRow>();
  for (const row of input.previous || []) {
    if (row?.key) byKey.set(row.key, row);
  }

  for (const call of input.calls || []) {
    const row = rowFromCall(call, now);
    if (!row.key) continue;
    const existing = byKey.get(row.key);
    /* A finished row is never walked back to an in-progress one by a late or
       repeated board. */
    if (existing?.done && !row.done) continue;
    byKey.set(row.key, row);
  }

  /* Terminal events only fill gaps: if a call row already covers that contact
     at about that time, the call row is the better record. */
  const endedByPhone = new Map<string, number[]>();
  for (const row of byKey.values()) {
    if (!row.done) continue;
    const key = digits(row.phone);
    if (!key) continue;
    endedByPhone.set(key, [...(endedByPhone.get(key) || []), row.ts]);
  }

  for (const event of input.events || []) {
    const row = rowFromEvent(event);
    if (!row) continue;
    if (byKey.has(row.key)) continue;
    if (row.phase === 'done') {
      const phoneKey = digits(row.phone);
      const near = (endedByPhone.get(phoneKey) || []).some(
        (ts) => Math.abs(ts - row.ts) < 10 * 60 * 1000,
      );
      if (phoneKey && near) continue;
    }
    byKey.set(row.key, row);
  }

  const rows = Array.from(byKey.values()).map((row) =>
    !liveFresh && !row.done ? toUnknown(row) : row,
  );

  return rows.sort((a, b) => b.ts - a.ts).slice(0, limit);
};
