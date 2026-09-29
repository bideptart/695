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

import { REACH_WORDS, reachOf } from '@/lib/campaign-reach';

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
    /* The engine's FAILED bucket is everything it could not place in the
       other five, and over half of it is the phone network refusing to carry
       the call - which never rang the lead and says nothing about them. It
       used to draw as a red "Failed" with the SIP cause after it. The word
       and the sentence now come from campaign-reach; the row is still the
       engine's FAILED, so nothing is counted differently. */
    case 'FAILED': {
      const words = REACH_WORDS[reachOf({ status: cause || outcome, billsec: call?.talkSec })];
      /* Every tone campaign-reach can return for this bucket is one the dial
         log draws; `acc` is only used for in-progress states it never reaches. */
      return {
        label: words.short,
        tone: (words.tone === 'acc' ? 'neu' : words.tone) as DialLogRow['tone'],
        detail: join(words.explain, attempt),
      };
    }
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
         rather than dressing it up as a finished conversation. The cause used
         to be printed raw here - "NO_ROUTE_DESTINATION" - which is a SIP word
         and, in that particular case, a carrier fault rather than anything
         the lead did. campaign-reach reads it where it can and the row falls
         back to a plain sentence where it cannot. */
      if (!outcome && !talk && !call?.bridgedAt) {
        const words = REACH_WORDS[reachOf({ status: cause })];
        return {
          label: 'Ended',
          tone: 'neu',
          detail: join(cause ? words.explain : 'the call ended before it connected', attempt),
        };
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
  /* FAILED is the engine's leftover bucket. The event carries the switch's
     own cause, so the row can say whether the network refused the call rather
     than printing a red "Failed" the same size as a real one. Everything else
     keeps the words it had. */
  const failedWords = REACH_WORDS[reachOf({ status: clean(event?.hangupCause) || clean(event?.cause) })];
  const label =
    {
      CONNECTED: 'Completed',
      ANSWERED: 'Completed',
      ABANDONED: 'Abandoned',
      MACHINE: 'Machine',
      NO_ANSWER: 'No answer',
      BUSY: 'Busy',
      FAILED: failedWords.short,
      CANCEL: 'Cancelled',
    }[outcome] || 'Ended';
  const tone: DialLogRow['tone'] =
    outcome === 'FAILED'
      ? ((failedWords.tone === 'acc' ? 'neu' : failedWords.tone) as DialLogRow['tone'])
      : label === 'Completed'
        ? 'pos'
        : label === 'Abandoned'
          ? 'crit'
          : label === 'Machine'
            ? 'warn'
            : 'neu';
  return {
    key: `evt:${ts}`,
    ts,
    contactName: clean(event?.contactName) || clean(event?.text),
    phone: clean(event?.phone),
    phase: 'done',
    label,
    tone,
    detail: clean(event?.detail) || (outcome === 'FAILED' ? failedWords.explain : ''),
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

/* ── why the log is quiet ─────────────────────────────────────────────── */

/**
 * One contact as the leads list returns it - only the fields the quiet-log
 * reasons need. The whole row type lives in campaign-contact-words.ts.
 */
export type QuietLogContact = {
  _id?: string | null;
  contactName?: string | null;
  contactNumber?: string | null;
  requestStatus?: string | null;
  isDnc?: boolean | null;
  startExecutionDate?: string | Date | null;
  dialerHeldReason?: string | null;
};

export type QuietLogInput = {
  /** The campaign's dialMethod: PREVIEW, PROGRESSIVE, PREDICTIVE ... */
  mode?: string | null;
  /** True while the campaign is PROCESSING. */
  running: boolean;
  /** The engine's lead counts from the live board, if any. */
  leads?: {
    total?: number;
    due?: number;
    future?: number;
    inProgress?: number;
    callbacks?: number;
    dnc?: number;
    completed?: number;
    exhausted?: number;
  } | null;
  /** The engine's agent counts from the live board, if any. */
  agents?: { total?: number; idle?: number; onCall?: number } | null;
  /** A page of the campaign's contacts, so each held one can say why. */
  contacts?: QuietLogContact[] | null;
  /** How many contacts the campaign has in all, when `contacts` is a page. */
  contactsTotal?: number | null;
  /** The names of the campaign's lead lists, for the closing row's Contact cell. */
  listNames?: string[] | null;
  now?: number;
  /** Formats a hold's release time for the Detail column. */
  clock?: (ms: number) => string;
  /** How many per-contact rows to list before folding the rest into one. */
  limit?: number;
};

const QUIET_ROW_LIMIT = 25;

/**
 * The rows the Live dial log shows when nothing has been dialled.
 *
 * An empty log used to be a shrug - "Nothing dialled yet" - which is the
 * same sentence whether the dialer is about to place a call, every lead is
 * parked until the calling window opens, or nobody is on duty. The 14 Sep
 * complaint: the monitor said everything was fine and nothing happened.
 *
 * So the quiet has to be explained, in the same table, one row per reason:
 *
 *   - a contact the calling-hours rule parked ("Held", with the rule's own
 *     sentence and the time it comes free) - the engine writes that sentence
 *     to `dialerHeldReason` and the release time to `startExecutionDate`, and
 *     for a preview campaign nothing else ever surfaces it;
 *   - a contact refused for having no consent on file, or on the do-not-call
 *     list ("Skipped");
 *   - then one closing row that says what the campaign as a whole is waiting
 *     for: not running, nothing due yet, due but no agent free, due and an
 *     agent free (so a call is imminent), or all worked.
 *
 * Pure: counts and rows in, rows out. The caller fetches one page of
 * contacts only while the log is empty, so a busy campaign pays nothing.
 */
export const quietDialLogRows = (input: QuietLogInput): DialLogRow[] => {
  const now = num(input.now) || Date.now();
  const limit = num(input.limit) || QUIET_ROW_LIMIT;
  const clock = input.clock || ((ms: number) => new Date(ms).toISOString().slice(11, 16));
  const mode = clean(input.mode).toUpperCase();
  const preview = mode === 'PREVIEW';
  const rows: DialLogRow[] = [];

  const base = (key: string, c: QuietLogContact): Omit<DialLogRow, 'label' | 'tone' | 'detail' | 'phase'> => ({
    key,
    ts: now,
    contactName: clean(c.contactName),
    phone: clean(c.contactNumber),
    elapsedSec: null,
    done: true,
  });

  /* Per-contact reasons, most useful first: held (comes free at a known
     time) before refused (never dials without somebody acting). */
  let held = 0;
  let refused = 0;
  const contacts = Array.isArray(input.contacts) ? input.contacts : [];
  for (const c of contacts) {
    const id = clean(c._id) || clean(c.contactNumber) || String(rows.length);
    const status = clean(c.requestStatus).toUpperCase();
    if (c.isDnc) {
      refused += 1;
      if (rows.length < limit)
        rows.push({ ...base(`dnc-${id}`, c), phase: 'skipped', label: 'Skipped', tone: 'crit', detail: 'On the do-not-call list - never dialled.' });
      continue;
    }
    if (status === 'NO_CONSENT') {
      refused += 1;
      if (rows.length < limit)
        rows.push({ ...base(`consent-${id}`, c), phase: 'skipped', label: 'Skipped', tone: 'warn', detail: 'No consent on file - not dialled until one is recorded.' });
      continue;
    }
    if (status !== 'SCHEDULED' && status !== 'CALLBACK_SCHEDULED') continue;
    const reason = clean(c.dialerHeldReason);
    const dueMs = c.startExecutionDate ? new Date(c.startExecutionDate).getTime() : NaN;
    const untilMs = Number.isFinite(dueMs) && dueMs > now ? dueMs : null;
    if (!reason && untilMs === null) continue;
    held += 1;
    if (rows.length >= limit) continue;
    const isCallback = status === 'CALLBACK_SCHEDULED';
    const why = reason || (isCallback ? 'Callback booked' : 'Due later');
    const outOfHours = /allows calls|calling hours|outside .*hours/i.test(why);
    rows.push({
      ...base(`held-${id}`, c),
      phase: 'skipped',
      label: isCallback ? 'Callback' : 'Held',
      tone: isCallback ? 'neu' : 'warn',
      detail:
        (outOfHours ? 'Out of calling hours - ' : '') +
        why.replace(/\.?\s*$/, '') +
        (untilMs !== null ? ` · until ${clock(untilMs)}` : ''),
    });
  }
  const folded = held + refused - rows.length;
  if (folded > 0)
    rows.push({ key: 'quiet-more', ts: now, contactName: '', phone: '', phase: 'skipped', label: 'More', tone: 'neu', detail: `${folded} more contact${folded === 1 ? '' : 's'} held or skipped for the same reasons.`, elapsedSec: null, done: true });

  /* The closing row: what the campaign as a whole is waiting for. */
  const leads = input.leads || {};
  const agents = input.agents || {};
  const due = num(leads.due);
  const future = num(leads.future) + num(leads.callbacks);
  const total = num(leads.total) || num(input.contactsTotal) || contacts.length;
  const idle = num(agents.idle);
  const agentsKnown = input.agents != null;
  const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  /* The closing row speaks for the whole campaign, so its Contact cell names
     the lead lists ("New India Leads, Owner test 13 Sep") rather than
     reading "Unknown" as if a person's name were missing (owner, 14 Sep). */
  const listNames = (Array.isArray(input.listNames) ? input.listNames : []).map(clean).filter(Boolean);
  const listLabel = listNames.length ? listNames.join(', ') : 'All lead lists';
  const summary = (label: string, tone: DialLogRow['tone'], detail: string) =>
    rows.push({ key: 'quiet-summary', ts: now, contactName: listLabel, phone: '', phase: 'unknown', label, tone, detail, elapsedSec: null, done: true });

  if (!input.running) summary('Not running', 'neu', 'The campaign is paused or finished, so nothing is dialled.');
  else if (!total) summary('No contacts', 'warn', 'No contacts are loaded on this campaign, so there is nothing to dial.');
  else if (due === 0 && future > 0)
    summary('Waiting', 'neu', `Nothing is due now. ${s(future, 'contact')} held for later - the ${held ? 'rows above say' : 'contacts list says'} when each comes free.`);
  else if (due === 0)
    summary('All worked', 'pos', 'Every contact has been called or closed; nothing is left to dial.');
  else if (preview)
    summary(
      'Waiting',
      agentsKnown && idle === 0 ? 'warn' : 'neu',
      `${s(due, 'contact')} due now. On a preview campaign an agent takes the next one from their own dialer` +
        (agentsKnown && idle === 0 ? ', and no agent is free on this campaign right now.' : '.'),
    );
  else if (agentsKnown && idle === 0)
    summary('Waiting', 'warn', `${s(due, 'contact')} due now but no agent is free, so the dialer places no calls until one is.`);
  else summary('Waiting', 'neu', `${s(due, 'contact')} due now and an agent is free - the next call should appear here within seconds.`);

  return rows;
};
