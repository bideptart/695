/* Two tabs, two edits, and both of them surviving.
 *
 * -----------------------------------------------------------------------------
 * THE FAULT
 *
 * Every "My Account" screen hydrates from one cached copy of `/api/user/info`
 * and then saves by replacing a whole JSON column. The payload builders all
 * start from `{ ...storedColumn }` — the column as it was when the screen
 * loaded, which may be many minutes ago. Nothing is deleted, so
 * `checkSectionIsolation` sees a clean save and passes it; the person's other
 * change has simply been written back to its old value and is gone.
 *
 * `rebaseOwnedKeys` in `account-section-isolation.ts` is the answer and was
 * already written and tested. It was never called, because calling it needs two
 * things nothing here had: a re-read immediately before sending, and a decision
 * about what to do when the re-read shows somebody else moved first.
 *
 * This module is that decision. `hooks/use-rebased-save.ts` does the I/O.
 *
 * -----------------------------------------------------------------------------
 * TWO GUARDS, NOT ONE, AND THEY ARRIVE SEPARATELY
 *
 *   The re-read rebase works TODAY, against the live API, with no server
 *   change at all: read the column again, lay this screen's own keys onto it,
 *   send that. It closes the window from "screen loaded" down to "request sent".
 *
 *   Optimistic concurrency closes the last sliver — two requests in flight at
 *   once — and it needs the server. `/api/user/info` on 104.194.8.181 does not
 *   return `users.updated_at` today (read from the running
 *   `dist/controllers/UserController.js`, 21 Sep 2026: the `attributes` list on
 *   the `User.findOne` in `info` names 22 columns and `updated_at` is not one
 *   of them), so there is no version for a screen to send back. When a build
 *   that returns it is deployed, `readRecordVersion` starts finding one, the
 *   hook starts sending it, and the 409 path below comes alive. Until then it
 *   is dormant and the rebase carries the whole load.
 *
 * That split is deliberate: the half that needs no deploy is not held hostage
 * by the half that does.
 *
 * No React and no I/O. See tests/account-concurrency-test.cjs.
 */

import { asObject, deepEqual, rebaseOwnedKeys, staleKeys } from '@/lib/account-section-isolation';

/* ---- The version, wherever the server decides to put it ------------------ */

/**
 * Where a record's version may be found, in the order they are trusted.
 *
 * `updated_at` is the row's own timestamp and is what the backend patch in
 * `backend-patches/account-people-truth/` (step `version`) returns.
 * `profile_version` is a bigint
 * already on `users` (the identity projection writes it) and is read as a
 * second choice, because a counter beats a timestamp whenever both exist.
 * Neither is returned by the live build, which is the point of looking in more
 * than one place rather than hard-coding one.
 */
export const RECORD_VERSION_KEYS = ['profile_version', 'updated_at'] as const;

/**
 * The record's version, or null when the server did not send one.
 *
 * Read from the record's top level or from `user_info`, because `/api/user/info`
 * splits the row across both and a reader that knows only one of them would
 * report "no version" on a build that sends one.
 */
export const readRecordVersion = (record: unknown): string | null => {
  const top = asObject(record);
  const inner = asObject(top.user_info);
  for (const key of RECORD_VERSION_KEYS) {
    const value = top[key] ?? inner[key];
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text !== '') return text;
  }
  return null;
};

/* ---- Recognising the server's refusal ------------------------------------ */

/** The status of a failed request, from axios or from a plain fetch Response. */
const statusOf = (error: any): number | null => {
  const raw = error?.response?.status ?? error?.status;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/**
 * Did the server refuse this save because somebody else got there first?
 *
 * 409 and nothing else. A 400 or a 500 is a different problem with a different
 * answer, and retrying either of them just sends the same broken request twice.
 */
export const isVersionConflict = (error: unknown): boolean => statusOf(error) === 409;

/** The server's current version, handed back with its 409 so the retry can use it. */
export const conflictVersionFrom = (error: any): string | null => {
  const body = error?.response?.data ?? error?.data ?? {};
  const result = body?.data?.result ?? body?.result ?? body;
  return readRecordVersion(result) ?? null;
};

/* ---- What the person is told --------------------------------------------- */

/**
 * Plain English for a stored key.
 *
 * Only the keys a person could plausibly have changed in another tab are named.
 * Anything not on this list is shown under its own stored name rather than
 * hidden: an unexplained word in the list is a smaller failure than a silently
 * shortened list, and it tells whoever reads the report that a key is missing
 * a label.
 */
export const FIELD_LABELS: Record<string, string> = {
  ai_call_monitoring: 'AI call monitoring',
  away: 'your away setting',
  busy_action: 'what happens when you are busy',
  call_forwarding: 'call handling',
  display_number: 'the number you show',
  dnd: 'do not disturb',
  forgot_password: 'password reset alerts',
  forward_calls: 'call forwarding',
  greetings: 'your greetings',
  group: 'your groups',
  hold: 'hold music',
  incoming_calls: 'incoming calls',
  international_calling: 'international calling',
  missed: 'missed-call alerts',
  notification_settings: 'your notifications',
  on_hold_music: 'hold music',
  operational_hours: 'your hours',
  outgoing_calls: 'outgoing calls',
  profile: 'your picture',
  profile_fields: 'extra details',
  pronouns: 'your pronouns',
  recording: 'call recording',
  ring_tone: 'your ringtone',
  /* The older spelling of the same thing, on one live row. Both are labelled
     because the sentence that names a field must never fall back to a raw
     column name for a key that genuinely exists on 181. */
  ringtone: 'your ringtone',
  role: 'your role',
  scim_external_id: 'your directory link',
  settings: 'your preferences',
  sms: 'text alerts',
  status: 'your availability',
  transcription: 'transcription',
  vm_setting: 'your voicemail delivery',
  voicemail: 'voicemail alerts',
  voicemail_pin: 'your voicemail PIN',
  welcome: 'your welcome greeting',
  welcome_greeting: 'your welcome greeting',
};

export const labelForKey = (key: string): string => FIELD_LABELS[key] || key;

/** "a, b and c" — the list read the way somebody would say it aloud. */
export const listInWords = (items: readonly string[]): string => {
  const parts = items.filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};

/**
 * What the person sees when their save landed on top of somebody else's.
 *
 * It says "we kept both where we could" rather than "both were kept", because
 * that is the truth: two edits to the SAME field cannot both survive, and this
 * sentence appears in exactly the case where we do not know which kind it was.
 * The field list is what makes it actionable — without it the sentence is an
 * apology rather than information.
 */
export const CHANGED_ELSEWHERE_MESSAGE = (keys: readonly string[]): string => {
  const named = listInWords(keys.map(labelForKey));
  return named
    ? `This was changed elsewhere — we kept both where we could. What moved while this page was open: ${named}. Your change was saved on top of it.`
    : 'This was changed elsewhere — we kept both where we could. Your change was saved on top of it.';
};

/** Shown after a retry that was refused again. Nothing was sent the second time. */
export const CONFLICT_GAVE_UP_MESSAGE =
  'This was changed elsewhere while we were saving, twice over. Nothing was sent the second time, so your account still holds the other change. Reload the page and make your edit again.';

/* ---- The plan ------------------------------------------------------------ */

export interface ColumnSavePlanInput {
  /** The column as it was when the screen hydrated. */
  loadedValue: unknown;
  /** The same column, re-read immediately before sending. */
  freshValue: unknown;
  /** The value this screen's own payload builder produced. */
  proposedValue: unknown;
  /** The top-level keys this screen is entitled to change. */
  owns: readonly string[];
}

export interface ColumnSavePlan {
  /** The value to send: the fresh column with this screen's edits laid on. */
  value: Record<string, any>;
  /** Keys outside this screen's own that moved while it was open. */
  changedElsewhere: string[];
  /** Owned keys the person actually edited. Only these are sent from the form. */
  edited: string[];
  /** True when anything moved, so the caller knows to say so. */
  rebased: boolean;
  /** True when nothing this screen owns was actually edited. */
  noChange: boolean;
}

/**
 * Which of this screen's own keys did the person actually change?
 *
 * OWNING A KEY IS NOT THE SAME AS HAVING EDITED IT, and the difference is the
 * whole bug. Every payload builder on these screens starts by spreading the
 * column as it was loaded — `{ ...storedSettings, ...whatTheFormHolds }` — so a
 * proposal carries a value for all eight keys Preferences owns whether the
 * person touched them or not.
 *
 * Rebasing only the keys the screen does not own is therefore not enough. Both
 * tabs in the acceptance test ("two tabs edit different fields of one person")
 * are the SAME screen: tab B sets a voicemail PIN, tab A turns transcription
 * off, and both keys belong to Preferences. Laying all eight of tab A's keys
 * onto the fresh record puts tab B's PIN straight back to what it was when tab
 * A loaded, and the isolation check sees nothing wrong because nothing was
 * deleted.
 *
 * So the form's value is taken ONLY for keys that differ from the record this
 * screen hydrated from. Everything else — owned or not, touched by somebody
 * else or not — comes from the fresh read.
 *
 * The one case this cannot separate is two tabs editing the SAME key. Nothing
 * can: one of them has to win, the last writer does, and `changedElsewhere`
 * cannot report it because it is this screen's own key. That is the honest
 * limit, and it is why the sentence says "we kept both where we could".
 */
export const editedOwnedKeys = (
  loadedValue: unknown,
  proposedValue: unknown,
  owns: readonly string[],
): string[] => {
  const before = asObject(loadedValue);
  const proposed = asObject(proposedValue);
  return owns
    .map(String)
    .filter((key) => key in proposed && !deepEqual(before[key], proposed[key]));
};

/**
 * What to send, and what to say afterwards.
 *
 * The value is built from the FRESH record every time, never from the loaded
 * one — including when nothing moved, so that the safe path and the racing path
 * are the same path and the safe one cannot rot untested.
 *
 * `noChange` is reported, not acted on. A save that would write exactly what is
 * already stored is harmless, and refusing it here would mean a person who
 * pressed Save saw nothing happen with no explanation.
 */
export const planColumnSave = ({
  loadedValue,
  freshValue,
  proposedValue,
  owns,
}: ColumnSavePlanInput): ColumnSavePlan => {
  const { changedElsewhere } = staleKeys({ loadedValue, freshValue, owns });
  const edited = editedOwnedKeys(loadedValue, proposedValue, owns);
  const value = rebaseOwnedKeys(freshValue, proposedValue, edited);

  return {
    value,
    changedElsewhere,
    edited,
    rebased: changedElsewhere.length > 0,
    noChange: edited.length === 0,
  };
};

/* ---- The retry ----------------------------------------------------------- */

/** One retry, then stop. A loop here would hammer a server that is already busy. */
export const CONFLICT_RETRY_LIMIT = 1;

export interface RetryDecision {
  retry: boolean;
  /** The sentence to show when `retry` is false and the save failed. */
  message: string | null;
}

/**
 * After a refused save: try once more, or give up and say so?
 *
 * Anything that is not a 409 is somebody else's problem and is handed back
 * untouched — the caller's own error handling already words those.
 */
export const decideRetry = (error: unknown, attemptsSoFar: number): RetryDecision => {
  if (!isVersionConflict(error)) return { retry: false, message: null };
  if (attemptsSoFar > CONFLICT_RETRY_LIMIT) {
    return { retry: false, message: CONFLICT_GAVE_UP_MESSAGE };
  }
  return { retry: true, message: null };
};
