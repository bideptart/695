/* An add-on's grants: the figures it carries (`addon_catalogue.grants`).
 *
 * The column is a JSON object of name -> number. The form used to offer it as
 * one line of raw JSON, and when that line did not parse the Save button did
 * nothing at all and said nothing. The two figures the fax add-on is run by -
 * pages included per line per month, and the most pages in one fax - could be
 * reached no other way.
 *
 * Here the figures the platform READS have a field each, by name, and "not
 * set" is a choice of its own (the key is left out - never written as 0). The
 * raw JSON is still there, under Advanced, for a figure this file has no
 * field for, and what is wrong with it is said in words.
 *
 * One object is the truth: a named field writes its key into it, the raw text
 * is that object written out. Text that does not parse changes nothing in the
 * object and stops the save, saying why.
 *
 * NOT ONE FIGURE IS DECIDED HERE: no default, no ceiling. What "not set"
 * means for each figure is the server's rule, quoted beside the field.
 *
 * No React and no I/O. Proved by tests/addon-grants-test.cjs.
 */

export type Grants = Record<string, number>;

export interface GrantField {
  key: string;
  label: string;
  unit: string;
  /* What the platform does when the key is absent, in words. */
  whenNotSet: string;
  /* Who reads it. */
  readBy: string;
  /* The least it may be when it is set. */
  min: number;
  /* Said beside a value that is allowed and means something particular. */
  noteFor?: (value: number) => string | null;
}

/* The add-on the server sells as a fax licence (`faxLicence.ADDON_KEY`). */
export const FAX_ADDON_KEY = "fax";

/* The figures some code reads, and which code. docs/FAX-LICENCE-MODEL.md,
   "Where every figure lives", for the two fax ones (default-api's
   helpers/faxLicence.licenceConfig); the tenant portal's src/lib/addons.ts
   for the pool. */
export const GRANT_FIELDS: readonly GrantField[] = [
  {
    key: "fax_included_pages",
    label: "Pages included per line, per month",
    unit: "pages",
    whenNotSet: "No page is included: every page of every fax is charged from the plan's fax rate card.",
    readBy: "Read by the server when a fax is sent, and shown to the company as its allowance.",
    min: 0,
    noteFor: (value) => (value === 0 ? "0 is read the same as not set: no page is included." : null),
  },
  {
    key: "fax_max_pages_per_fax",
    label: "Most pages in one fax",
    unit: "pages",
    whenNotSet: "The fax service's own ceiling applies.",
    readBy: "Read by the server when a fax is sent: a longer document is refused.",
    min: 1,
  },
  {
    key: "intl_pool_minutes",
    label: "International minutes in the pool, per seat",
    unit: "minutes",
    whenNotSet: "The company's add-on card does not say how many minutes it brings.",
    readBy: "Shown on the company's add-on card and statement. Nothing on the platform meters calls against it.",
    min: 1,
  },
];

/** The named fields this add-on's form shows: the two fax figures on the fax
    add-on, and any other figure this file knows that the add-on already
    carries. */
export const fieldsFor = (addonKey: unknown, grants: Grants | null): GrantField[] => {
  const key = String(addonKey ?? "").trim().toLowerCase();
  return GRANT_FIELDS.filter((field) => (field.key.startsWith("fax_") && key === FAX_ADDON_KEY) || (grants !== null && field.key in grants));
};

/** The other keys the object carries: the ones only the raw JSON shows. */
export const otherKeys = (addonKey: unknown, grants: Grants | null): string[] => {
  const named = new Set(fieldsFor(addonKey, grants).map((field) => field.key));
  return Object.keys(grants ?? {}).filter((key) => !named.has(key));
};

/* ---- reading what was stored ------------------------------------------------------- */

export type GrantsRead = { ok: true; grants: Grants | null } | { ok: false; error: string };

const describe = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return `the text "${value.length > 20 ? `${value.slice(0, 20)}...` : value}"`;
  if (typeof value === "boolean") return String(value);
  if (typeof value === "object") return "an object";
  return String(value);
};

/** An object of name -> number, checked the way the server's validator checks
    it (AddonValidator: `Joi.object().pattern(Joi.string(), Joi.number())`,
    or null). */
export const checkGrants = (value: unknown): GrantsRead => {
  if (value === null || value === undefined) return { ok: true, grants: null };
  if (Array.isArray(value) || typeof value !== "object") {
    return { ok: false, error: `Grants must be an object of names and numbers, like {"fax_included_pages": 50}. This is ${describe(value)}.` };
  }
  const grants: Grants = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key.trim() === "") return { ok: false, error: "A grant has an empty name. Give it a name, or remove it." };
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      return { ok: false, error: `"${key}" must be a number. It is ${describe(entry)}. To leave it not set, remove the line - do not write null or 0 for it.` };
    }
    grants[key] = entry;
  }
  return { ok: true, grants };
};

/** The grants column as it arrives on an add-on row: parsed, or as text. */
export const readGrants = (stored: unknown): GrantsRead => {
  if (typeof stored !== "string") return checkGrants(stored);
  return parseGrantsText(stored);
};

/* ---- the raw text ------------------------------------------------------------------ */

export const grantsText = (grants: Grants | null): string => (grants && Object.keys(grants).length ? JSON.stringify(grants, null, 2) : "");

/** The Advanced box, read. Empty text is "no grants", which is allowed. */
export function parseGrantsText(text: string): GrantsRead {
  const typed = String(text ?? "").trim();
  if (typed === "") return { ok: true, grants: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(typed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `This is not valid JSON, so it cannot be saved: ${reason}. It should look like {"fax_included_pages": 50}.` };
  }
  return checkGrants(parsed);
}

/* ---- one named field --------------------------------------------------------------- */

/** What a named field shows: the number as text, or "" for not set. */
export const fieldValue = (grants: Grants | null, key: string): string => (grants && key in grants ? String(grants[key]) : "");

export const isSet = (grants: Grants | null, key: string): boolean => grants !== null && key in grants;

/** What is wrong with what was typed into a named field, or null. */
export const fieldProblem = (field: GrantField, typed: string): string | null => {
  const text = String(typed ?? "").trim();
  if (text === "") return `Enter a number of ${field.unit}, or choose Not set.`;
  if (!/^\d{1,9}$/.test(text)) return `${field.label} must be a whole number of ${field.unit}, with no decimals or signs.`;
  if (Number(text) < field.min) return `${field.label} must be at least ${field.min} when it is set. To have none, choose Not set.`;
  return null;
};

/** The object with one key set to a number, or - `value` null - left out. The
    input is not changed; the other keys keep their order. */
export const setGrant = (grants: Grants | null, key: string, value: number | null): Grants | null => {
  const next: Grants = { ...(grants ?? {}) };
  if (value === null) delete next[key];
  else next[key] = value;
  return Object.keys(next).length ? next : null;
};

/** What is sent: the object, or null when it carries nothing. An object that
    was loaded empty and is still empty is sent back as it was. */
export const grantsForPayload = (grants: Grants | null, loaded: unknown): Grants | null => {
  if (grants && Object.keys(grants).length) return grants;
  const wasEmptyObject = loaded !== null && typeof loaded === "object" && !Array.isArray(loaded) && Object.keys(loaded as object).length === 0;
  return wasEmptyObject ? {} : null;
};
