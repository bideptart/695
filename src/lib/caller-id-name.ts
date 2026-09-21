/* The name a business shows when it calls out, and who decides it.
 *
 * THE CASCADE, AND WHAT IS ALREADY THERE
 *
 * Verified on 181 (live, read-only, 21 Sep 2026):
 *   - `sites.caller_id_name` VARCHAR(15) EXISTS, beside `sites.caller_id_type`
 *     (CUSTOM | MAIN | BLANK), and the switch already reads it:
 *     /opt/fs-xml-api-1.2.5/dialplan_service.py, site_caller_id_rule() and
 *     site_caller_id_actions(). That is a LOCATION rule and it works.
 *   - `companies` has NO caller-ID name column.
 *   - `did_numbers` has NO caller-ID name column.
 * So C12 adds the two ends the location rule sits between: a company default,
 * and a per-number override.
 *
 * PRECEDENCE
 *   the number's own name  →  the company default  →  today's behaviour
 * The location rule is left exactly where it is. Where a location says CUSTOM
 * or BLANK, its instruction is explicit and specific and it wins; the new names
 * fill the case where a location says nothing, which is every location today.
 * `resolveCallerIdName` returns null for "change nothing", and null must keep
 * meaning that: a company whose outbound calls went silent because a name
 * lookup failed would be a far worse failure than a missing name.
 *
 * WHAT WE CAN AND CANNOT PROMISE
 *
 * We send a name. Whether the person being called SEES it is not ours to
 * decide. In most of Europe and Asia the receiving carrier passes the name
 * through or ignores it as it pleases. In the United States and Canada the name
 * does not travel with the call at all: the receiving carrier looks it up in a
 * CNAM database, and appearing there is a separate registration with a separate
 * fee. The screen says exactly that. A screen that implies otherwise generates
 * a support ticket for every customer who tries it.
 *
 * No React, no I/O. tests/caller-id-name-test.cjs proves it.
 */

/** `sites.caller_id_name` is VARCHAR(15); the two new columns match it. */
export const CALLER_ID_NAME_MAX = 15;

/* The company_settings section the screen writes.
 *
 * NOT the same store the switch reads, and that is stated on the screen rather
 * than hidden. The switch reads `companies.caller_id_name` in the central
 * database; this section lives in the company's own tenant database, which is
 * the only company-wide store the product can write today. The endpoint that
 * copies one to the other is the service half, and it is not built — see
 * backend-patches/default-api/c12-structure-setups/README.md. Until it is, this
 * screen saves a decision, not a behaviour, and says so. */
export const CALLER_ID_NAME_SECTION = 'company_caller_id_name';

export interface CallerIdNameSettings {
  schema_version: number;
  name: string;
}

/** What a stored section means, whatever shape it arrives in. */
export const readCallerIdNameSettings = (settings: unknown): CallerIdNameSettings => {
  const source = (settings && typeof settings === 'object' ? settings : {}) as Record<string, any>;
  return {
    schema_version: 1,
    name: normaliseCallerIdName(source.name),
  };
};

/* Letters, digits, space, and the punctuation a business name really uses.
   `&` is deliberately NOT in the set, and that is not an oversight. The name
   ends up inside a dialplan XML attribute that is not escaped, so the switch
   strips < > & " on its way past — _caller_id_text() in dialplan_service.py on
   181. Allowing a character the switch then removes would show "Acme & Sons"
   saved on screen and send "Acme  Sons" down the wire. Better to refuse it and
   say so than to silently send something else. */
const ALLOWED = /^[A-Za-z0-9 .,'()+-]+$/;
const STRIPPED = /[^A-Za-z0-9 .,'()+-]/g;

export interface CallerIdNameCheck {
  ok: boolean;
  code?: 'TOO_LONG' | 'CHARACTERS' | 'DIGITS_ONLY' | 'EMPTY';
  message?: string;
}

/** Trim, collapse runs of spaces. An empty name means "not set". */
export const normaliseCallerIdName = (value: unknown): string =>
  String(value ?? '').replace(/\s+/g, ' ').trim();

/** The characters that would break the dialplan XML, removed. */
export const stripUnsafe = (value: unknown): string =>
  normaliseCallerIdName(String(value ?? '').replace(STRIPPED, ' '));

/**
 * Is this a name we are willing to send?
 *
 * A name that is only digits is refused because a handset shows it where a
 * number belongs, and the person called then sees two numbers and no name.
 */
export const checkCallerIdName = (value: unknown, required = false): CallerIdNameCheck => {
  const name = normaliseCallerIdName(value);

  if (!name) {
    return required
      ? { ok: false, code: 'EMPTY', message: 'Enter the name to show on outbound calls.' }
      : { ok: true };
  }

  if (name.length > CALLER_ID_NAME_MAX) {
    return {
      ok: false,
      code: 'TOO_LONG',
      message: `Caller ID names are at most ${CALLER_ID_NAME_MAX} characters. This one is ${name.length}.`,
    };
  }

  if (!ALLOWED.test(name)) {
    return {
      ok: false,
      code: 'CHARACTERS',
      message: 'Use letters, numbers, spaces and . , \' ( ) + - only. An \u0026 cannot be sent.',
    };
  }

  if (/^[0-9]+$/.test(name)) {
    return {
      ok: false,
      code: 'DIGITS_ONLY',
      message: 'A caller ID name cannot be only digits — the handset already shows the number.',
    };
  }

  return { ok: true };
};

export interface CallerIdNameSources {
  /** `did_numbers.caller_id_name` for the number the call goes out on. */
  number_name?: string | null;
  /** `companies.caller_id_name`. */
  company_name?: string | null;
}

export interface CallerIdNameResolution {
  name: string | null;
  source: 'number' | 'company' | 'none';
}

/**
 * Which name this call carries. `name: null, source: 'none'` means leave the
 * call exactly as it goes out today.
 *
 * Anything that fails validation is treated as not set rather than sent as-is.
 * A name saved before the rule existed, or written straight into the database,
 * must not be able to put a stray character into the dialplan.
 */
export const resolveCallerIdName = (sources: CallerIdNameSources): CallerIdNameResolution => {
  const usable = (value: unknown): string | null => {
    const name = normaliseCallerIdName(value);
    if (!name) return null;
    return checkCallerIdName(name).ok ? name : null;
  };

  const fromNumber = usable(sources.number_name);
  if (fromNumber) return { name: fromNumber, source: 'number' };

  const fromCompany = usable(sources.company_name);
  if (fromCompany) return { name: fromCompany, source: 'company' };

  return { name: null, source: 'none' };
};

/** One line for the screen, saying where the name in force comes from. */
export const callerIdNameOrigin = (resolution: CallerIdNameResolution): string => {
  if (resolution.source === 'number') return 'This number has its own name, which overrides the company default.';
  if (resolution.source === 'company') return 'Using the company default.';
  return 'No name is sent. Calls go out exactly as they do today.';
};

/**
 * WHICH SETTING WINS, said once, for every screen that can set a name.
 *
 * The spec has two answers in it. SPEC:191 calls the company caller-ID name
 * Global and "always locked, nothing below may set it"; SPEC:946 and PACK:521
 * require a number to override it, and the owner's own acceptance test for C12
 * is the override working. The override is what is built, so this is the
 * sentence that stops three screens each describing the order differently.
 *
 * The real order, top down, as the switch resolves it:
 *   1. the OFFICE (location) caller-ID rule, when it is set to CUSTOM or to
 *      withhold. C12 adds nothing when that rule has already decided
 *      (c12_caller_id_name.py returns [] in both cases)
 *   2. the NUMBER's own name
 *   3. the COMPANY name
 *   4. nothing - the call goes out exactly as it does today
 */
export const CALLER_ID_NAME_PRECEDENCE =
  'If the office this call comes from has its own caller-ID rule, that rule wins '
  + 'and nothing here changes the call. Otherwise the number\'s own name wins over '
  + 'the company name, and the company name is used when the number has none.';

/**
 * The sentence the screen must carry. Kept here so the office, company and
 * number screens cannot each write a softer version of it.
 */
export const CALLER_ID_DISPLAY_CAVEAT =
  'This is the name we send with the call. Whether the person you are calling '
  + 'sees it is decided by their phone company, not by us. In the United States '
  + 'and Canada the name is not carried with the call at all: it is looked up in '
  + 'the carrier\'s own CNAM directory, and being listed there is a separate '
  + 'registration we do not do for you.';
