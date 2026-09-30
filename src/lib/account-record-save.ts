/* Saving one column of YOUR OWN user record, safely.
 *
 * The five "My Account" screens — Profile, Preferences, My Phone, Notifications
 * and Greetings — all hydrate from one request (`/api/user/info`, shared through
 * `hooks/use-user-details`) and all save by replacing a whole JSON column on the
 * person's row.
 *
 * -----------------------------------------------------------------------------
 * THE FAILURE THIS EXISTS TO STOP
 *
 * Every one of those five screens reads that query as `const { data } = ...` and
 * never looks at `isError`. When the read fails, `data` is `undefined`, the form
 * keeps its built-in defaults — `settingsInitialState`, `greetingsInitialState`,
 * `NOTIFICATION_SETTINGS_INITIAL`, `{ callRules: { doNotDisturb: false } }` — and
 * the Save button stays live. One click then writes those defaults over the
 * person's real values.
 *
 * It is not a near miss. Measured against the live API on 104.194.8.181:
 *
 *   - `POST /api/update-user-setting` REPLACES the named column outright
 *     (AuthController.updateUserSetting: `User.update({ [key]: value })`).
 *   - Preferences builds its body with `buildPreferencesPayload(stored, form)`.
 *     That function protects the stored voicemail PIN by falling back to
 *     `storedVoicemail.value` — but on a failed load the stored record IS empty,
 *     so the fallback is `''` and the save CLEARS the person's voicemail PIN.
 *     The PIN guard cannot fix this; only refusing to save can.
 *   - `settings` also carries `international_calling`, the one per-person key the
 *     switch reads (dialplan_service.py `international_refusal`).
 *   - My Phone merges onto the loaded record with `mergeCallForwarding(stored, …)`.
 *     `mergeCallForwarding(undefined, written)` is `{ ...{}, ...written }`, so a
 *     failed load turns the merge that protects the person's presence and
 *     after-hours rule into a straight overwrite.
 *
 * So: a failed load is not a state these screens may save from. The decision is
 * `companySaveGate` in `lib/company-settings-save.ts` — already written, already
 * tested, and deliberately NOT re-implemented here. This module adds only the two
 * things that are specific to the person's own record: how to tell a failed load
 * from a slow one, and which columns the server will actually accept.
 *
 * -----------------------------------------------------------------------------
 * No React and no I/O. The decision only, so the five screens cannot drift apart
 * and so it can be tested without a browser. See tests/account-record-save-test.cjs.
 */

import {
  companySaveGate,
  LOAD_FAILED_REASON,
  type SaveGate,
  type CompanyLoadState,
} from '@/lib/company-settings-save';

export {
  companySaveGate,
  LOAD_FAILED_REASON,
  STILL_LOADING_REASON,
} from '@/lib/company-settings-save';
export type { SaveGate, CompanyLoadState };

/* ---- Is the record we loaded actually the person's record? --------------- */

/**
 * The columns `POST /api/update-user-setting` accepts.
 *
 * Verbatim from the running validator on 104.194.8.181,
 * `dist/validators/AuthValidator.js:206-216` (`updateUserSettingValidation`),
 * read 20 September 2026. Anything else is refused by the server with
 * "Key must be one of: settings, notification_settings, greetings or
 * call_forwarding" — a 400 the screens do not explain to anybody. Naming the
 * list here means a mistyped column is caught before a request is sent, and it
 * means this file fails a review the day the server's list changes.
 */
export const ACCOUNT_COLUMNS = [
  'settings',
  'notification_settings',
  'greetings',
  'call_forwarding',
] as const;

export type AccountColumn = (typeof ACCOUNT_COLUMNS)[number];

export const isAccountColumn = (value: unknown): value is AccountColumn =>
  (ACCOUNT_COLUMNS as readonly string[]).includes(String(value));

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Whether what came back is a person's record rather than nothing.
 *
 * `useUserDetails` selects `data.data.data.result`, so a 200 whose body is not
 * the shape this app expects arrives as `undefined` with no error beside it.
 * That is indistinguishable, at the form, from a request that failed — and it
 * has the same consequence, so it is treated the same way.
 *
 * The test is deliberately weak: any one of the three identity fields the five
 * screens read is enough. A record that genuinely holds no settings yet — a
 * person on their first day — is a real, saveable state and must not be
 * mistaken for a failure.
 */
export const accountRecordIsUsable = (record: unknown): boolean => {
  if (!isPlainObject(record)) return false;
  if (record.uuid) return true;
  if (isPlainObject(record.user_info) && Object.keys(record.user_info).length > 0) return true;
  return false;
};

/* ---- Turning the query into the gate's four words ------------------------ */

/**
 * The parts of a react-query result this reads. Typed structurally so the
 * module needs no dependency on react-query, and so a test can hand it a
 * literal.
 */
export interface AccountQuery {
  data?: unknown;
  isError?: boolean;
  isPending?: boolean;
  isLoading?: boolean;
  isFetched?: boolean;
}

export interface AccountLoadState {
  loading: boolean;
  loadFailed: boolean;
}

/**
 * Still loading, or loaded onto nothing?
 *
 * An in-flight read is `loading`, never `loadFailed`: a screen that called a
 * slow request a failure would refuse to save for the second before the answer
 * arrives and tell the person to reload a page that is working. A read that
 * errored, or that settled with no usable record, is `loadFailed`.
 */
export const accountLoadState = (query: AccountQuery | null | undefined): AccountLoadState => {
  const q = query || {};
  if (q.isError === true) return { loading: false, loadFailed: true };

  const inFlight = q.isPending === true || q.isLoading === true;
  if (inFlight) return { loading: true, loadFailed: false };

  /* Settled. `isFetched` is the honest signal where it exists; without it, a
     query object that reports neither pending nor fetched has not run at all,
     and "not run" is loading, not failed. */
  if (q.isFetched === false) return { loading: true, loadFailed: false };
  if (q.isFetched === undefined && q.data === undefined) return { loading: true, loadFailed: false };

  return { loading: false, loadFailed: !accountRecordIsUsable(q.data) };
};

/** The gate for one of these screens, from its query and its own two flags. */
export const accountSaveGate = (
  query: AccountQuery | null | undefined,
  extra: { saving?: boolean; dirty?: boolean } = {},
): SaveGate => {
  const { loading, loadFailed } = accountLoadState(query);
  return companySaveGate({ loading, loadFailed, saving: extra.saving, dirty: extra.dirty });
};

/* ---- The body ------------------------------------------------------------ */

export const NOT_A_COLUMN_REASON = (column: string): string =>
  `This screen tried to save "${column}", which the server does not accept as part of your account. Nothing was sent and nothing on your account was altered.`;

export interface AccountColumnSaveInput {
  /** The record the screen was hydrated from, as `useUserDetails` hands it back. */
  loaded: unknown;
  /** True when that read failed. Pass `accountLoadState(query).loadFailed`. */
  loadFailed: boolean;
  /** Which column this screen owns. */
  column: string;
  /** The column's new value, built by the screen's own payload function. */
  value: unknown;
}

export type AccountColumnSave =
  | { ok: true; payload: { key: AccountColumn; value: unknown } }
  | { ok: false; reason: string };

/**
 * The body for `POST /api/update-user-setting`, or a refusal with a sentence.
 *
 * It refuses rather than guesses, for the same reason `buildCompanySectionSave`
 * does: a payload that exists will eventually be sent by somebody. The order
 * matters — the failed load is checked first, because it is the only one of the
 * three that is about losing data the person already had.
 */
export const buildAccountColumnSave = ({
  loaded,
  loadFailed,
  column,
  value,
}: AccountColumnSaveInput): AccountColumnSave => {
  /* The same sentence the greyed-out button carries, so the refusal after a
     click and the reason before one never word it differently. */
  if (loadFailed) return { ok: false, reason: LOAD_FAILED_REASON };
  if (!accountRecordIsUsable(loaded)) return { ok: false, reason: LOAD_FAILED_REASON };
  if (!isAccountColumn(column)) return { ok: false, reason: NOT_A_COLUMN_REASON(String(column)) };

  return { ok: true, payload: { key: column, value } };
};
