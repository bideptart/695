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

/* ---- What a stored value MEANS, declared per key ------------------------- */

/**
 * Keys whose stored shape is a boolean but whose transport is not.
 *
 * MA-5-b. `editedOwnedKeys` used to call a key "edited" whenever the proposal
 * differed from the loaded record by canonical JSON. A payload builder that
 * rehydrates a form and hands back `true` where the row stored the text
 * `"true"` therefore looked like an edit, so the form's value was laid over the
 * other tab's real change and the person was told nothing — `changedElsewhere`
 * could not report it because the key belongs to this screen.
 *
 * MEASURED, 104.194.8.181, `mycountrymobile_db`, 21 Sep 2026, SELECT only.
 * `SELECT JSON_TYPE(JSON_EXTRACT(settings,'$.transcription')) … GROUP BY 1`:
 *   transcription       BOOLEAN on 50 rows, values false and true
 *   ai_call_monitoring  BOOLEAN on 52 rows, values false and true
 * Both are genuinely boolean in the column TODAY. They are listed here because
 * the bug is not in the column, it is in what a form hands back on its way past.
 */
export const BOOLEAN_KEYS: ReadonlySet<string> = new Set([
  'transcription',
  'ai_call_monitoring',
  'dnd',
  'allowed',
]);

/**
 * Paths whose value is a SET — order carries no meaning and two tabs may each
 * add a different member without either of them being wrong.
 *
 * MA-5-a. `deepEqual` is canonical JSON with object keys sorted and ARRAY ORDER
 * KEPT, so a tab that only reordered a list counted as having edited it, and
 * laying its order over the fresh record dropped whatever the other tab added.
 *
 * MEASURED on the same host and date, and this is where the audit's example and
 * the live data part company — worth stating rather than quietly fixing:
 *
 *   No top-level key of `settings`, `notification_settings`, `call_forwarding`
 *   or `greetings` is a bare array on 181. A JSON_TABLE walk over every
 *   top-level key of all four columns looking for JSON_TYPE = 'ARRAY' returns
 *   NOTHING.
 *   CONTROL 1: the identical walk for 'OBJECT' returns role, group, recording,
 *   voicemail_pin, display_number and operational_hours at 4,169 rows each, so
 *   the walk works and the zero is a real zero.
 *   CONTROL 2: `international_calling.countries` IS an ARRAY, on 11 rows, so
 *   'ARRAY' is a value JSON_TYPE really returns on this data.
 *
 * So `international_calling` is an OBJECT — `{ allowed, countries, updated_at }`
 * — and the set is one level down at `countries`. The audit reproduced MA-5-a
 * with `international_calling = ["GB","US"]`, which is the right fault against
 * a shape the live rows do not have. The mechanism is real either way, so both
 * are handled: a declared dotted path, and a declared bare-array key for the
 * day one appears.
 */
export const SET_PATHS: ReadonlySet<string> = new Set([
  'international_calling.countries',
  /* No bare-array key exists on 181 today. Declared so the day a payload
     builder starts sending one, it is merged rather than overwritten. */
  'group_uuids',
  'site_uuids',
]);

const isPrimitive = (v: unknown): boolean =>
  v === null || ['string', 'number', 'boolean'].includes(typeof v);

const isPrimitiveArray = (v: unknown): v is unknown[] =>
  Array.isArray(v) && v.every(isPrimitive);

/** "true"/"false"/1/0 and their string forms, for a key declared boolean. */
const asBoolean = (value: unknown): unknown => {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    if (t === 'true' || t === '1') return true;
    if (t === 'false' || t === '0') return false;
  }
  return value;
};

/**
 * A value reduced to what it MEANS, so two spellings of one answer compare equal.
 *
 * Deliberately narrow. It does NOT normalise numeric strings in general: a
 * voicemail PIN of "0123" is not the number 123, and a comparison that said so
 * would lose a leading zero somebody typed on purpose. Only keys declared above
 * are touched; everything else is compared exactly as before.
 */
export const normaliseForCompare = (value: unknown, path = ''): unknown => {
  const leaf = path.split('.').pop() || '';
  if (SET_PATHS.has(path) && isPrimitiveArray(value)) {
    return [...value].map((v) => String(v)).sort();
  }
  if (BOOLEAN_KEYS.has(leaf) && !Array.isArray(value) && (value === null || typeof value !== 'object')) {
    return asBoolean(value);
  }
  if (Array.isArray(value)) return value.map((v) => normaliseForCompare(v, path));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object)) {
      out[key] = normaliseForCompare((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key);
    }
    return out;
  }
  return value;
};

/** Deep equality AFTER normalisation. The comparison `editedOwnedKeys` needs. */
export const meaningEqual = (a: unknown, b: unknown, path = ''): boolean =>
  deepEqual(normaliseForCompare(a, path), normaliseForCompare(b, path));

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

/* ---- MA-5-c: never send a field the server has not said it takes --------- */

/**
 * The flag the server sets on `/api/user/info` when it can accept a version.
 *
 * WHY THE VERSION ITSELF IS NOT THE SIGNAL. The obvious feature test is "did
 * the record come back with `updated_at`?" — and it is a trap. The patcher's
 * `version` step adds that attribute to `/api/user/info`, so a version appears
 * the instant the attribute lands, whether or not the validator will accept the
 * key back. `updateUserSettingValidation` is a bare joi object with no
 * `allowUnknown`, and `middlewares/validator.js` on 181 answers **422** for an
 * unknown key, BEFORE any middleware that could handle it. So a browser that
 * inferred capability from the version would break every preferences and
 * notifications save for every user the moment half the patch was applied.
 *
 * This flag is added by the SAME atomic step that teaches the validator the key
 * and mounts the guard. It cannot be present unless all of that is present.
 */
export const VERSION_CAPABILITY_KEY = 'supports_if_updated_at';

/**
 * Has the server said it takes `if_updated_at`?
 *
 * Absent means no, and no means the body is built exactly as it is on
 * origin/main — byte for byte, with no extra key. That is the whole
 * backward-compatibility promise and it is asserted in
 * tests/account-concurrency-test.cjs rather than described here.
 */
export const serverSupportsVersions = (record: unknown): boolean => {
  const top = asObject(record);
  const inner = asObject(top.user_info);
  const raw = top[VERSION_CAPABILITY_KEY] ?? inner[VERSION_CAPABILITY_KEY];
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') return raw.trim().toLowerCase() === 'true';
  return false;
};

/**
 * The version to SEND, which is not the same question as the version to read.
 *
 * `readRecordVersion` answers "is there one here". This answers "may I use it",
 * and on a server that has not advertised the capability the answer is always
 * null however many timestamps the record carries.
 */
export const sendableRecordVersion = (record: unknown): string | null =>
  serverSupportsVersions(record) ? readRecordVersion(record) : null;

const messageOf = (error: any): string => {
  const body = error?.response?.data ?? error?.data ?? {};
  return String(body?.message ?? body?.errors ?? body?.error ?? error?.message ?? '');
};

/**
 * Did the server refuse because it does not know this field?
 *
 * The belt to the capability flag's braces. A server patched in the wrong
 * order, a stale cached `/api/user/info`, or a second API host behind the same
 * name all produce the same thing: a 422 naming the key. Treated as "this
 * server does not do versions", NOT as a conflict — the save has not happened
 * and resending it without the field is exactly right.
 *
 * Narrow on purpose: a 422 that does not mention the field is a real validation
 * failure about the person's actual data and must surface, not be retried.
 */
export const isUnsupportedVersionField = (error: unknown): boolean =>
  statusOf(error) === 422 && /if_updated_at/i.test(messageOf(error));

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

/**
 * Shown when this save deliberately wrote over somebody else's answer.
 *
 * Separate wording from CHANGED_ELSEWHERE_MESSAGE on purpose. That one says
 * "we kept both where we could", which is true when the other change was on a
 * different field. This one is for the case where it was the SAME field and one
 * of them had to lose — and saying "we kept both" there would be a lie.
 */
export const OVERWROTE_MESSAGE = (keys: readonly string[]): string => {
  const named = listInWords(keys.map(labelForKey));
  return named
    ? `Somebody changed ${named} while this page was open, and your save has replaced it. Two changes to the same setting cannot both be kept. If that was not what you wanted, reload the page to see what is there now.`
    : 'Somebody changed the same setting while this page was open, and your save has replaced it. Reload the page to see what is there now.';
};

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
  /**
   * Owned keys where both answers could NOT be kept and this save wins.
   *
   * MA-5-a/b. These are also folded into `changedElsewhere` so one list drives
   * the sentence, but they are reported separately because they are a different
   * fact: `changedElsewhere` is "something moved", this is "something of
   * somebody's was overwritten and we know it".
   */
  overwritten: string[];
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
    .filter((key) => {
      /* A key the builder did not send is not an edit. `in` rather than a
         truthiness test, so a deliberate `null` still counts as sent — that is
         the difference between "clear this" and "I said nothing about it". */
      if (!(key in proposed)) return false;
      return !meaningEqual(before[key], proposed[key], key);
    });
};

/* ---- Three-way merge, for the keys where both answers can survive -------- */

const setOf = (value: unknown): string[] =>
  isPrimitiveArray(value) ? value.map((v) => String(v)) : [];

/**
 * Merge one set-valued path: keep what the other tab added, apply what this tab
 * did, drop what this tab removed.
 *
 *   merged = (fresh ∪ (proposed − loaded)) − (loaded − proposed)
 *
 * Order comes from `fresh` first and then this tab's additions in their own
 * order, so the result is stable rather than sorted into something neither tab
 * would recognise. Sorting is only ever used for COMPARISON, never for storage.
 */
export const mergeSet = (loaded: unknown, fresh: unknown, proposed: unknown): string[] => {
  const before = setOf(loaded);
  const now = setOf(fresh);
  const mine = setOf(proposed);

  const iAdded = mine.filter((v) => !before.includes(v));
  const iRemoved = before.filter((v) => !mine.includes(v));

  const out = now.filter((v) => !iRemoved.includes(v));
  for (const v of iAdded) if (!out.includes(v)) out.push(v);
  return out;
};

/** Walk a dotted path into an object, returning undefined at any gap. */
const at = (obj: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>(
    (acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
    obj,
  );

/** Set a dotted path, creating the objects on the way and copying as it goes. */
const setAt = (obj: Record<string, any>, path: string, value: unknown): void => {
  const parts = path.split('.');
  let node = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const k = parts[i];
    node[k] = node[k] && typeof node[k] === 'object' && !Array.isArray(node[k]) ? { ...node[k] } : {};
    node = node[k];
  }
  node[parts[parts.length - 1]] = value;
};

/** The declared set paths that live under one of this screen's owned keys. */
const setPathsUnder = (key: string): string[] =>
  [...SET_PATHS].filter((p) => p === key || p.startsWith(`${key}.`));

/** Is this leaf path inside a declared set? Those are merged, never clobbered. */
const insideASet = (path: string): boolean =>
  [...SET_PATHS].some((p) => path === p || path.startsWith(`${p}.`));

/**
 * Every dotted path to a leaf under `key`, so divergence can be judged leaf by
 * leaf instead of on the whole object.
 *
 * An array is a leaf: comparing inside one needs to know whether order carries
 * meaning, which is exactly what SET_PATHS declares, and a path that is not a
 * declared set is compared whole.
 */
const leafPaths = (key: string, value: unknown, out: string[] = [], path = key): string[] => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value as object);
    if (keys.length === 0) out.push(path);
    for (const k of keys) leafPaths(key, (value as Record<string, unknown>)[k], out, `${path}.${k}`);
  } else {
    out.push(path);
  }
  return out;
};

/**
 * What to send, and what to say afterwards.
 *
 * The value is built from the FRESH record every time, never from the loaded
 * one — including when nothing moved, so that the safe path and the racing path
 * are the same path and the safe one cannot rot untested.
 *
 * THREE THINGS CHANGED HERE AFTER THE AUDIT (MA-5-a, MA-5-b):
 *
 *  1. "Edited" is decided by MEANING, not by canonical JSON. A form that
 *     rehydrates `"true"` as `true` has not edited anything, and used to
 *     overwrite the other tab's real change while telling the person nothing.
 *
 *  2. A declared set path is MERGED rather than replaced, so a tab that only
 *     reordered a list no longer drops what the other tab added.
 *
 *  3. When neither of those can save both answers — two tabs wrote different
 *     values to the same scalar — the key is now REPORTED in
 *     `changedElsewhere` even though this screen owns it. The old code could
 *     not report an owned key at all, so the one case where somebody's change
 *     was genuinely lost was the one case nobody was told about. That was the
 *     MA-5 bug surviving inside the MA-5 fix.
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

  const loaded = asObject(loadedValue);
  const fresh = asObject(freshValue);

  /* THE MERGE. Every declared set under an owned key the person edited is
     three-way merged into the value about to be sent, so the other tab's
     additions survive this tab's reordering. */
  for (const key of edited) {
    for (const path of setPathsUnder(key)) {
      /* MA-5-d. A declared set path such as `international_calling.countries`
         can find a BARE ARRAY where it expected the object that holds it — the
         older payload shape, where the array IS the list. `setAt` replaces any
         array on its way down with a fresh object, so the person's whole list
         was silently rewritten as `{countries: []}`: not a merge failure, a
         deletion. When the outgoing value holds an array there, the array is
         the set, and it is merged in place. */
      const parent = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
      const target = parent && Array.isArray(at(value, parent)) ? parent : path;
      setAt(
        value,
        target,
        mergeSet(at(loadedValue, target), at(freshValue, target), at(proposedValue, target)),
      );
    }
  }

  /* WHAT COULD NOT BE KEPT. A key is reported when the other tab moved a leaf
     under it AND what this save is about to send moves that same leaf away from
     what the other tab left. Leaves inside a declared set are excluded: they
     were reconciled above by construction, and counting them would warn about
     the one case that did work.

     Leaf-by-leaf rather than whole-key, because a whole-key comparison calls a
     set merge a divergence and warns on every merged save. */
  const overwritten: string[] = [];
  for (const key of edited) {
    if (!meaningEqual(loaded[key], fresh[key], key)) {
      const sentValue = (value as Record<string, any>)[key];
      const lost = leafPaths(key, fresh[key])
        .concat(leafPaths(key, loaded[key]))
        .filter((p) => !insideASet(p))
        .some(
          (p) =>
            !meaningEqual(at(loadedValue, p), at(freshValue, p), p) &&
            !meaningEqual(at({ [key]: sentValue }, p), at(freshValue, p), p),
        );
      if (lost) overwritten.push(key);
    }
  }

  const cannotKeepBoth = Array.from(new Set(overwritten)).sort();
  const allChanged = Array.from(new Set([...changedElsewhere, ...cannotKeepBoth])).sort();

  return {
    value,
    changedElsewhere: allChanged,
    edited,
    /* Named for the question the caller asks: did anything move under us. */
    rebased: allChanged.length > 0,
    noChange: edited.length === 0,
    overwritten: cannotKeepBoth,
  };
};

/* ---- The retry ----------------------------------------------------------- */

/** One retry, then stop. A loop here would hammer a server that is already busy. */
export const CONFLICT_RETRY_LIMIT = 1;

export interface RetryDecision {
  retry: boolean;
  /** The sentence to show when `retry` is false and the save failed. */
  message: string | null;
  /**
   * Send the same body again WITHOUT `if_updated_at`.
   *
   * MA-5-c. Set when the server answered 422 naming the field: it does not do
   * versions, the save never happened, and the right next move is the body this
   * screen would have sent before any of this existed.
   */
  dropVersion: boolean;
  /** Re-read the record before retrying. False for the 422 path: nothing changed. */
  reread: boolean;
}

/**
 * After a refused save: try once more, or give up and say so?
 *
 * Three answers, not two:
 *
 *   409 naming nobody          somebody beat us to it. Re-read, re-base, send
 *                              once more, then stop.
 *   422 naming if_updated_at   this server does not take the field. Resend the
 *                              same body without it, once. No re-read: nothing
 *                              was written, so there is nothing new to read.
 *   anything else              somebody else's problem, handed back untouched.
 *                              The caller's own error handling words those, and
 *                              retrying a 500 just sends the same broken
 *                              request twice.
 */
export const decideRetry = (error: unknown, attemptsSoFar: number): RetryDecision => {
  if (isUnsupportedVersionField(error)) {
    if (attemptsSoFar > CONFLICT_RETRY_LIMIT) {
      return { retry: false, message: null, dropVersion: false, reread: false };
    }
    return { retry: true, message: null, dropVersion: true, reread: false };
  }
  if (!isVersionConflict(error)) {
    return { retry: false, message: null, dropVersion: false, reread: false };
  }
  if (attemptsSoFar > CONFLICT_RETRY_LIMIT) {
    return { retry: false, message: CONFLICT_GAVE_UP_MESSAGE, dropVersion: false, reread: false };
  }
  return { retry: true, message: null, dropVersion: false, reread: true };
};
