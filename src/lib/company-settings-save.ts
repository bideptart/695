/* Saving one section of the company record, safely.
 *
 * Ten screens share one company record. Each edits a different top-level key of
 * it — holidays, security, policies, messaging, desk phones — and every one of
 * them saves through `saveCompanyDefaults` in src/lib/company-defaults.ts.
 *
 * -----------------------------------------------------------------------------
 * THE TWO WAYS THAT GOES WRONG, AND WHY THIS MODULE EXISTS
 *
 * FIRST: a save that does not say which section it is. `saveCompanyDefaults`
 * takes an `only` list naming the keys the calling screen edits. Given one, it
 * re-reads the record and replaces just those keys. Given nothing, it writes
 * back the whole blob the screen loaded — possibly minutes ago, on a record ten
 * other screens also write to. An admin with Security open in one tab and
 * Holidays in another then has each save silently undo the other. Two screens
 * were doing exactly that. This module makes `only` impossible to forget,
 * because the payload cannot be built without it.
 *
 * SECOND, and worse: a save built on a load that failed. When the read of the
 * company record errors, a screen's form falls back to its built-in defaults —
 * an empty holiday list, an empty cost-centre list, an unset role. Nine screens
 * showed a warning banner saying so and left the Save button live anyway. One
 * click then writes those defaults over the real values, and because `only`
 * names the screen's own section, the merge protects every OTHER section and
 * does nothing at all for the one being erased. This codebase has already lost
 * people's voicemail greetings to a save that carried a key it did not know the
 * value of; see src/lib/person-profile-fields.ts, whose tests exist for that.
 *
 * So: a failed load is not a state a screen may save from, and this module says
 * so once, in a form both the button and the payload builder read.
 *
 * -----------------------------------------------------------------------------
 * There is no React in here and it does no I/O. It is the decision only, so it
 * can be tested without a browser and cannot drift between the nine screens that
 * now share it. See tests/company-settings-save-test.cjs.
 */

/* ---- Whether this screen may save at all --------------------------------- */

export interface CompanyLoadState {
  /** The read of the company record is still in flight. */
  loading: boolean;
  /** The read of the company record failed. What is on screen is defaults. */
  loadFailed: boolean;
  /** A save is already running. */
  saving?: boolean;
  /**
   * Whether anything has been edited. Leave it out on a screen that has no
   * dirty flag — `undefined` means "this screen does not track that", which is
   * not the same as "nothing has changed" and must not block the button.
   */
  dirty?: boolean;
}

export interface SaveGate {
  /** True when a save may be sent. */
  canSave: boolean;
  /** The inverse, ready for a button's `disabled` prop. */
  disabled: boolean;
  /**
   * Why not, in a sentence an admin can act on, or null when it may save.
   * Written for the person looking at the greyed-out button, so it says what
   * to do rather than what state the screen is in.
   */
  reason: string | null;
}

export const LOAD_FAILED_REASON =
  'Your saved settings could not be loaded, so what is on screen are the built-in defaults, not your values. Saving now would replace your settings with these. Reload the page first.';

export const STILL_LOADING_REASON = 'Still loading your saved settings.';

export const ALREADY_SAVING_REASON = 'A save is already running.';

export const NOTHING_CHANGED_REASON = 'Nothing has been changed yet.';

/**
 * Whether this screen may save, and what to tell somebody when it may not.
 *
 * The order is deliberate. A failed load is checked first because it is the only
 * one of the four that is about losing data — the other three are about timing,
 * and a screen that is both loading and failed has failed.
 */
export const companySaveGate = ({
  loading,
  loadFailed,
  saving,
  dirty,
}: CompanyLoadState): SaveGate => {
  const refuse = (reason: string): SaveGate => ({ canSave: false, disabled: true, reason });

  if (loadFailed) return refuse(LOAD_FAILED_REASON);
  if (loading) return refuse(STILL_LOADING_REASON);
  if (saving) return refuse(ALREADY_SAVING_REASON);
  if (dirty === false) return refuse(NOTHING_CHANGED_REASON);

  return { canSave: true, disabled: false, reason: null };
};

/* ---- The payload -------------------------------------------------------- */

/** The company record as `fetchCompanyDefaults` hands it back. */
export interface LoadedCompanyRecord {
  uuid?: string;
  settings?: Record<string, any> | null;
  greetings?: any;
}

/** The word `only` uses for the greetings blob, which is not a settings key. */
export const GREETINGS_KEY = 'greetings';

export interface CompanySectionSaveInput {
  /** The record the screen was hydrated from. Null when nothing is saved yet. */
  loaded: LoadedCompanyRecord | null | undefined;
  /** True when the read of that record failed. */
  loadFailed: boolean;
  /**
   * The top-level settings keys this screen edits, and/or 'greetings'. Never
   * empty: a save that names no section is the whole-blob write this exists to
   * prevent.
   */
  only: string[];
  /**
   * The edited value for each key in `only`. A key whose value is `undefined`
   * is how a screen clears its own section — `saveCompanyDefaults` reads that
   * as "remove this key" on the old store and as an empty section on the new
   * one. Greetings are passed separately, in `greetings`.
   */
  values: Record<string, any>;
  /** The edited greetings blob. Only read when 'greetings' is in `only`. */
  greetings?: any;
}

/** Exactly the shape `saveCompanyDefaults` takes. */
export interface CompanySectionPayload {
  uuid?: string;
  settings: Record<string, any>;
  greetings: any;
  only: string[];
}

export type CompanySectionSave =
  | { ok: true; payload: CompanySectionPayload }
  | { ok: false; reason: string };

export const EMPTY_ONLY_REASON =
  'This screen tried to save without naming which section it edits, which would replace the whole company record. Nothing was sent.';

export const undeclaredKeyReason = (key: string): string =>
  `This screen tried to save "${key}" without declaring it, so the change was not sent. Nothing on your company record was altered.`;

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * The body for saving one screen's sections of the company record.
 *
 * It refuses rather than guesses. A failed load, an empty `only`, or a value for
 * a key the screen did not declare all come back as `{ ok: false }` with a
 * sentence to show, and no payload at all — because a payload that exists will
 * eventually be sent by somebody.
 *
 * When it does build one:
 *
 *   - `settings` is the record as loaded with only the declared keys replaced.
 *     Everything else travels back exactly as it arrived. The merge matters
 *     even though `saveCompanyDefaults` re-reads the record: on the old template
 *     store a key missing here is a key deleted, and this is the last place that
 *     can be true or false.
 *   - `greetings` is the loaded greetings unless the screen declared them, so a
 *     screen that has nothing to do with greetings cannot clear them. This is
 *     the exact failure that erased greetings once already.
 *   - `only` is what the screen declared, never inferred from what changed. A
 *     screen that edits a section and happens to leave it at its loaded value
 *     still means to save it.
 */
export const buildCompanySectionSave = ({
  loaded,
  loadFailed,
  only,
  values,
  greetings,
}: CompanySectionSaveInput): CompanySectionSave => {
  if (loadFailed) return { ok: false, reason: LOAD_FAILED_REASON };
  if (!Array.isArray(only) || only.length === 0) return { ok: false, reason: EMPTY_ONLY_REASON };

  const declared = new Set(only);
  for (const key of Object.keys(values || {})) {
    if (!declared.has(key)) return { ok: false, reason: undeclaredKeyReason(key) };
  }

  const loadedSettings = isPlainObject(loaded?.settings) ? loaded!.settings! : {};
  const settings: Record<string, any> = { ...loadedSettings };

  for (const key of only) {
    if (key === GREETINGS_KEY) continue;
    /* Present-but-undefined, not absent: `saveCompanyDefaults` distinguishes
       the two, and a screen clearing its own section says so with undefined. */
    settings[key] = values ? values[key] : undefined;
  }

  return {
    ok: true,
    payload: {
      ...(loaded?.uuid ? { uuid: loaded.uuid } : {}),
      settings,
      /* Untouched unless declared. `|| {}` rather than a rebuild: an empty
         object is read by saveCompanyDefaults as "nothing to say about
         greetings", never as "wipe them". */
      greetings: declared.has(GREETINGS_KEY) ? greetings : loaded?.greetings || {},
      only: [...only],
    },
  };
};
