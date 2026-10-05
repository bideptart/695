/* Saving one section of a person's record must not erase another section.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS IS, AND WHAT IT IS NOT
 *
 * `src/lib/account-record-save.ts` already stops a screen saving from a load
 * that FAILED. This is the other half, and it bites when the load SUCCEEDED:
 *
 *   `POST /api/update-user-setting` replaces a whole JSON column.
 *   `POST /api/user/update` replaces the whole row.
 *
 * So a screen that owns two keys of `settings` and sends only those two keys has
 * deleted the other twelve, from a record that loaded perfectly. The codebase has
 * already paid this bill once: presence updates erased people's voicemail
 * greetings because `greetings` was missing from a full-record echo.
 *
 * This module does not build payloads. `person-profile-fields.ts`,
 * `preferences-payload.ts` and `personal-greetings-payload.ts` build payloads,
 * each correctly, and rewriting live ones that work is how a small change takes
 * down voicemail. This module is the INDEPENDENT CHECK on what they produced:
 * given the record as loaded, the value about to be sent, and the list of keys
 * this screen is entitled to touch, it says whether anything else went missing.
 *
 * -----------------------------------------------------------------------------
 * THE BLAST RADIUS, MEASURED
 *
 * 104.194.8.181, schema `mycountrymobile_db`, 20 September 2026, 4,185 user rows.
 * Top-level keys of the `settings` column, by how many rows carry each:
 *
 *   role 4165 · group 4165 · recording 4165 · voicemail_pin 4165 ·
 *   display_number 4165 · operational_hours 4165 ·
 *   ai_call_monitoring 50 · transcription 45 · international_calling 11 ·
 *   away 1 · ringtone 1 · vm_setting 1 · profile_fields 1 · scim_external_id 1
 *
 * FOURTEEN keys, not six. The six that are on every row are the ones anybody
 * writing a screen would think of; the eight rare ones are exactly what an
 * allowlist built from memory destroys, and they include `international_calling`
 * — the one per-person key the switch itself reads — and `scim_external_id`,
 * which is how a provisioned person is matched to their directory entry.
 *
 * That is why nothing here is allowlisted. The check is: whatever was on the
 * record and is not this screen's business must come back unchanged, whatever
 * it was called. A key invented next month is protected the day it is invented.
 *
 * Also measured, same host and date: 42 columns on `users`; `call_forwarding`
 * holds 6 keys (`dnd` on 4,152 rows and `status` on 32 belong to no account
 * screen); `greetings` holds 6; `notification_settings` is still nested on
 * 4,175 rows and flat on 10.
 *
 * -----------------------------------------------------------------------------
 * No React and no I/O. See tests/account-section-isolation-test.cjs.
 */

/* ---- Reading a stored value ---------------------------------------------- */

/** A stored column that may arrive as an object or as encoded text. */
export const asObject = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (Array.isArray(value)) return {};
  try {
    const parsed = JSON.parse(String(value) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Whether a value carries anything a person would miss.
 *
 * `false` and `0` do. An empty object, an empty array, an empty string and null
 * do not — a screen that writes `{}` over somebody's holiday schedule has erased
 * it just as thoroughly as one that omits the key.
 */
export const hasContent = (value: unknown): boolean => {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  return true;
};

/**
 * Deep value equality, by canonical JSON with object keys sorted.
 *
 * Key order is not meaning here: a payload builder that spreads a stored object
 * and re-adds one key changes the order and nothing else, and calling that an
 * alteration would make every report noise.
 */
const canonical = (value: unknown): string => {
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.keys(v)
        .sort()
        .reduce<Record<string, any>>((acc, k) => {
          acc[k] = walk(v[k]);
          return acc;
        }, {});
    }
    return v;
  };
  try {
    return JSON.stringify(walk(value)) ?? 'undefined';
  } catch {
    /* A cycle cannot survive being sent as JSON anyway; treat it as unequal to
       everything so the report says so rather than throwing inside a save. */
    return `__uncomparable__${Math.random()}`;
  }
};

export const deepEqual = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/* ---- The check ----------------------------------------------------------- */

export interface IsolationReport {
  /** True when no key outside this screen's own was erased. */
  ok: boolean;
  /**
   * Keys that held something and now hold nothing. Always a defect: no account
   * screen has any business emptying a section it does not own.
   */
  erased: string[];
  /**
   * Keys that still hold something, but something different. Reported and NOT
   * treated as a failure, because a payload builder may legitimately normalise a
   * stored shape on its way past. Every page's test asserts this list is empty,
   * so the day one starts rewriting a neighbour's data, a test says so.
   */
  altered: string[];
  /** Keys this save introduced that the screen does not own. Reported only. */
  added: string[];
  /** The refusal sentence, or null when it passed. */
  reason: string | null;
}

export const ERASED_REASON = (keys: string[]): string =>
  `This save would have deleted settings this screen does not control (${keys.join(', ')}). Nothing was sent and nothing on the account was altered. Reload the page and try again.`;

export interface SectionIsolationInput {
  /** The column (or record) as it was loaded. Object or JSON text. */
  stored: unknown;
  /** The value about to be sent in its place. */
  next: unknown;
  /** The top-level keys this screen is entitled to change. */
  owns: readonly string[];
}

/**
 * Did this save keep its hands to itself?
 *
 * Only top-level keys are compared. Going deeper would mean knowing which nested
 * key belongs to which screen, which nothing knows and nothing should have to:
 * a screen owns a whole top-level section or it does not touch it.
 */
export const checkSectionIsolation = ({
  stored,
  next,
  owns,
}: SectionIsolationInput): IsolationReport => {
  const before = asObject(stored);
  const after = asObject(next);
  const mine = new Set(owns.map(String));

  const erased: string[] = [];
  const altered: string[] = [];

  for (const key of Object.keys(before)) {
    if (mine.has(key)) continue;
    const had = hasContent(before[key]);
    const has = hasContent(after[key]);
    if (had && !has) erased.push(key);
    else if (had && has && !deepEqual(before[key], after[key])) altered.push(key);
  }

  const added = Object.keys(after).filter((key) => !mine.has(key) && !(key in before));

  return {
    ok: erased.length === 0,
    erased,
    altered,
    added,
    reason: erased.length === 0 ? null : ERASED_REASON(erased),
  };
};

/* ---- The whole row, for /api/user/update --------------------------------- */

/**
 * The columns of `users` that hold data a careless full-record write clears.
 *
 * Measured on 181, 20 Sep 2026, out of 4,185 rows: `site_uuid` set on 4,182,
 * `greetings` 4,185, `notification_settings` 4,185, `call_forwarding` 4,167,
 * `settings` 4,166, `caller_id` 39, `profile` 5.
 *
 * `caller_id` and `profile` are on this list despite being rare precisely
 * because they are rare: a bug that clears 39 people's caller ID is invisible
 * in aggregate and total for those 39.
 */
export const ERASABLE_RECORD_COLUMNS = [
  'site_uuid',
  'caller_id',
  'profile',
  'settings',
  'greetings',
  'call_forwarding',
] as const;

export type ErasableRecordColumn = (typeof ERASABLE_RECORD_COLUMNS)[number];

export interface RecordIsolationInput {
  /** The record as loaded, as `/api/user/info` returns it. */
  loaded: any;
  /** The body about to be sent to `/api/user/update`. */
  payload: any;
  /** Columns this screen is entitled to change. */
  owns: readonly string[];
  /** Override the column list. For tests. */
  columns?: readonly string[];
}

/**
 * Whether a full-record write carries back every column it does not own.
 *
 * A column is read from the record's top level or from `user_info`, because the
 * API returns some in each place and a screen that reads only one of them clears
 * the other. Omitting a column it does not own is the erasure — `/api/user/update`
 * has no partial mode, so "left out" and "sent empty" are the same thing.
 */
export const checkRecordIsolation = ({
  loaded,
  payload,
  owns,
  columns = ERASABLE_RECORD_COLUMNS,
}: RecordIsolationInput): IsolationReport => {
  const record = loaded || {};
  const inner = record?.user_info || {};
  const body = payload || {};
  const mine = new Set(owns.map(String));

  const erased: string[] = [];
  const altered: string[] = [];

  for (const column of columns) {
    if (mine.has(column)) continue;
    const before = record?.[column] ?? inner?.[column];
    if (!hasContent(before)) continue;

    const after = body?.[column];
    if (!hasContent(after)) {
      erased.push(column);
      continue;
    }
    /* Compared through asObject for the JSON columns so a record that stored
       text and a payload that sends the parsed object are not called different.
       Scalars fall through asObject as {} on both sides, so they are compared
       directly. */
    const bothObjectish =
      typeof before === 'object' || typeof after === 'object' || String(before).trim().startsWith('{');
    const same = bothObjectish
      ? deepEqual(asObject(before), asObject(after))
      : deepEqual(before, after);
    if (!same) altered.push(column);
  }

  return {
    ok: erased.length === 0,
    erased,
    altered,
    added: [],
    reason: erased.length === 0 ? null : ERASED_REASON(erased),
  };
};

/* ---- Stale and concurrent saves ------------------------------------------ */

/**
 * Lay this screen's own keys onto a freshly re-read record.
 *
 * THE PROBLEM THIS SOLVES. A person opens Preferences. While it sits there, they
 * set a voicemail PIN on their phone, or an admin turns on their international
 * calling, or a second tab saves something. Every payload builder on these
 * screens starts from `{ ...storedSettings }` — the record as it was MINUTES
 * AGO — so pressing Save writes the stale copy of every key back over the new
 * one. Nothing is deleted, so no check above catches it, and the person's change
 * has silently vanished.
 *
 * The company record already solves this: `saveCompanyDefaults` takes an `only`
 * list, re-reads the record and replaces just those keys. A person's record has
 * no equivalent, because `POST /api/update-user-setting` takes a whole column
 * and nothing else. So the re-read has to happen on this side, and this is the
 * function that uses it: everything comes from the FRESH record, except the keys
 * this screen owns, which come from what the person just edited.
 *
 * Pure. The caller does the re-reading; this decides what to do with it.
 */
export const rebaseOwnedKeys = (
  fresh: unknown,
  proposed: unknown,
  owns: readonly string[],
): Record<string, any> => {
  const base = { ...asObject(fresh) };
  const mineValues = asObject(proposed);

  for (const key of owns.map(String)) {
    if (key in mineValues) base[key] = mineValues[key];
    /* A key the screen owns and did not send is deliberately left as the fresh
       record has it, rather than deleted. "I own this and said nothing about it"
       is not "delete it" — that distinction is the whole bug. */
  }

  return base;
};

export const STALE_UNCHECKED_REASON =
  'Your settings could not be re-checked before saving, so this was not sent. Nothing on your account was altered. Reload the page and try again.';

export interface StaleCheckInput {
  /** The column as it was when the screen hydrated. */
  loadedValue: unknown;
  /** The same column re-read immediately before sending, or undefined if not. */
  freshValue: unknown;
  /** The keys this screen owns. */
  owns: readonly string[];
}

export interface StaleReport {
  /** Keys OUTSIDE this screen's own that changed since the screen loaded. */
  changedElsewhere: string[];
  /** True when something changed under the screen while it was open. */
  stale: boolean;
}

/**
 * What moved while this screen was open, ignoring the screen's own keys.
 *
 * A change to a key the screen owns is the person's own edit racing itself and
 * is not reported; a change to any other key is somebody or something else, and
 * is what `rebaseOwnedKeys` must carry forward.
 */
export const staleKeys = ({ loadedValue, freshValue, owns }: StaleCheckInput): StaleReport => {
  const before = asObject(loadedValue);
  const now = asObject(freshValue);
  const mine = new Set(owns.map(String));

  const names = new Set([...Object.keys(before), ...Object.keys(now)]);
  const changedElsewhere: string[] = [];

  for (const key of names) {
    if (mine.has(key)) continue;
    if (!deepEqual(before[key], now[key])) changedElsewhere.push(key);
  }

  changedElsewhere.sort();
  return { changedElsewhere, stale: changedElsewhere.length > 0 };
};

/* ---- The seven account pages (eight save contracts) ----------------------- */

export type AccountPageId =
  | 'profile'
  | 'preferences'
  | 'phone'
  | 'notifications'
  | 'notificationsVoicemailEmail'
  | 'greetings'
  | 'security'
  | 'authentication';

export interface AccountPageContract {
  url: string;
  /** What a save from this page replaces. `null` when it writes nothing. */
  writes: 'record' | 'column' | 'company-template' | null;
  /** The column it replaces, where it replaces one. */
  column: string | null;
  /** The top-level keys inside that column it is entitled to change. */
  owns: readonly string[];
}

/**
 * Who owns what, read off the screens rather than decided here.
 *
 * Each `owns` list was taken from the page's own form: Preferences from its
 * eight `setValue('settings.…')` calls, My Phone from the keys its request
 * object builds, Greetings from the slots its payload writes. A list that drifts
 * from its screen is caught by that page's test, which runs the screen's REAL
 * payload builder through `checkSectionIsolation` with this list.
 */
export const ACCOUNT_PAGES: Record<AccountPageId, AccountPageContract> = {
  profile: {
    url: '/account/profile',
    writes: 'record',
    column: null,
    /* Plus first_name, last_name and job_title, which are not on the erasable
       list because the form always carries them. */
    owns: ['profile'],
  },
  preferences: {
    url: '/account/preferences',
    writes: 'column',
    column: 'settings',
    owns: [
      'ai_call_monitoring',
      'display_number',
      'group',
      'operational_hours',
      'recording',
      'role',
      'transcription',
      'voicemail_pin',
    ],
  },
  phone: {
    url: '/account/phone',
    writes: 'column',
    column: 'call_forwarding',
    /* `dnd` IS owned: the screen carries the Do Not Disturb switch and writes
       `dnd: callRules?.doNotDisturb === true` in its own request object, so a
       save from here is entitled to set it. `status` — the person's presence, on
       32 rows — is NOT, and is the key this screen must carry through untouched.
       Posting it was a real bug once: it moved the person's queue rows to On
       Break whenever the stored status was not "online", so saving a ring time
       could log an agent out of their queues.
       `dnd_schedule` and `priority_callers` (round 2, 5 Oct 2026) are owned
       too: the Do Not Disturb schedule and the priority-callers card, built in
       its request object by `buildDndExtrasPayload` (lib/phone-dnd-extras.ts).
       Stored, not yet read by the switch. */
    owns: [
      'forward_calls',
      'incoming_calls',
      'outgoing_calls',
      'busy_action',
      'dnd',
      'dnd_schedule',
      'priority_callers',
    ],
  },
  notifications: {
    url: '/account/notifications',
    writes: 'column',
    column: 'notification_settings',
    owns: ['voicemail', 'missed', 'sms', 'forgot_password'],
  },
  notificationsVoicemailEmail: {
    url: '/account/notifications',
    /* The Notifications screen's second save (round 2, 5 Oct 2026): the
       "Email me my voicemails" card. It cannot go in `notification_settings`
       - the server flattens that column and keeps only its four events x four
       channels - so it is the person-level `voicemail_notify` key of
       `settings`, the home settings-features.ts already names for it. It owns
       that one key and nothing else: every other `settings` key belongs to
       Preferences or to no screen, and the rebase carries them through
       untouched. Preferences does NOT own it either, so a Preferences save
       carries it through in turn. */
    writes: 'column',
    column: 'settings',
    owns: ['voicemail_notify'],
  },
  greetings: {
    url: '/account/greetings',
    writes: 'column',
    column: 'greetings',
    owns: ['ring_tone', 'voicemail', 'hold', 'welcome', 'on_hold_music', 'welcome_greeting'],
  },
  security: {
    url: '/account/security',
    /* Writes NOTHING to the person's record. Its two actions are signing other
       sessions out and revoking a trusted device, both of which are their own
       endpoints on their own tables. Nothing it can do can erase a setting. */
    writes: null,
    column: null,
    owns: [],
  },
  authentication: {
    url: '/admin-settings/authentication',
    /* Not the person's record at all — the company default template, saved
       through `saveCompanyDefaults` with `only: ['company_security']`. That
       path re-reads the record and replaces just that key
       (`saveViaTemplate` in lib/company-defaults.ts), which is the fresh-read
       rebase a person's record has nowhere to do. It is the worked example for
       `rebaseOwnedKeys` above, not a second implementation of it. */
    writes: 'company-template',
    column: 'settings',
    owns: ['company_security'],
  },
};
