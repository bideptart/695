/* How the back office writes a figure, a date and a number.
 *
 * One rule runs through all of it (docs/BACK-OFFICE-PLANS.md, "Standing
 * rules"): a figure the server did not send is not a figure of nought. Every
 * function here hands back `null` for "not sent", and the caller says so in
 * words - "Not set", "Could not be asked", "Could not be worked out" - never
 * with a 0 it was not given.
 *
 * No React and no I/O (tests/backoffice-kit-test.cjs).
 */

/* ONE VOCABULARY for what a plan is called to a customer.
 *
 * These are the tenant portal's own words, so that the back office names a
 * product line and a billing cycle as the customer's screens do:
 *
 *   product lines   src/lib/pricing-cards.ts, PRODUCT_NAME (the in-app names:
 *                   CX is the Support ladder, SUPPORT the older Contact
 *                   centre one - two lines, never folded into each other)
 *   1 and 12 months "Monthly", "Annual" - the checkout's and the pricing
 *                   page's words, and the ones lib/planState.ts uses for the
 *                   Plans list and the plan change (Billing's own toggle says
 *                   "Yearly"; one word is used across the back office)
 *   3 and 6 months  the checkout's words (src/lib/get-started-flow.ts,
 *                   CYCLE_LABELS); the tenant has no others for them
 *
 * This constant is the only place the three screens take them from. It is to
 * be pointed at the back office's shared module (lib/planState) when that is
 * on this branch; nothing else then changes.
 */
export const PLAN_WORDS: {
  productLines: Readonly<Record<string, string>>;
  cycles: Readonly<Record<number, string>>;
} = {
  productLines: {
    BUSINESS: "Business phone",
    SELL: "Sell",
    CX: "Support",
    SUPPORT: "Contact centre",
    AI: "AI agents",
  },
  cycles: {
    1: "Monthly",
    3: "Every 3 months",
    6: "Every 6 months",
    12: "Annual",
  },
};

export const NOT_SET = "Not set";
export const NOT_SENT = "Not sent by the server";
export const COULD_NOT_BE_ASKED = "Could not be asked";
export const COULD_NOT_BE_WORKED_OUT = "Could not be worked out";

/** A number the server really sent - a genuine 0 included - or null. */
export const knownNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  /* Only a number or a numeric string. Number(false), Number([]) and
     Number(null) are all 0 and would otherwise print as an amount. */
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** A count: whole, not negative, or null. */
export const knownCount = (value: unknown): number | null => {
  const parsed = knownNumber(value);
  return parsed !== null && parsed >= 0 ? Math.floor(parsed) : null;
};

/** Text the server sent, trimmed, or null. Never an object printed as text. */
export const knownText = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

/**
 * An id the server sent - of a company, a plan, a person, a number, an add-on -
 * exactly as it was sent, or null when there is none.
 *
 * AN ID IS AN OPAQUE KEY. It is not a GUID to this back office, whatever it
 * looks like: three live plans carry ids of GUID shape with letters outside
 * hex. So an id is never validated, parsed, trimmed, case-folded or matched
 * against a pattern here; it is kept as the string it came as, compared only
 * with ===, and sent back as it came.
 */
export const knownId = (value: unknown): string | null => {
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};

/** An id as one segment of an address in this back office. Encoded, never altered. */
export const idInPath = (id: string): string => encodeURIComponent(id);

export const COULD_NOT_BE_READ = "Could not be read";

/**
 * The names in an answer's `unread` list: the parts of it the server could
 * not read, which it sends as null beside this list. A null that is named
 * here is "could not be read"; a null that is not is "there is none". A
 * server that sends no list has named nothing, and every null means what it
 * always meant.
 */
export const unreadParts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((name): name is string => typeof name === "string" && name !== "") : [];

/** true / false as sent ("Y"/"N", 1/0 and "true"/"false" too), or null. */
export const knownFlag = (value: unknown): boolean | null => {
  if (value === true || value === false) return value;
  if (value === 1 || value === 0) return value === 1;
  if (typeof value !== "string") return null;
  const word = value.trim().toLowerCase();
  if (["y", "yes", "true", "1"].includes(word)) return true;
  if (["n", "no", "false", "0"].includes(word)) return false;
  return null;
};

export const countWords = (value: number): string => value.toLocaleString("en-US");

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${countWords(count)} ${count === 1 ? one : many}`;

/** "$1,234.50", or null when there is no amount to print. */
export const moneyWords = (value: unknown, decimals = 2): string | null => {
  const parsed = knownNumber(value);
  if (parsed === null) return null;
  const body = Math.abs(parsed).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${parsed < 0 ? "-" : ""}$${body}`;
};

/* What a fax cost: a page costs well under a cent, so two places would print
   most of these as $0.00. At least two, and up to four where they carry
   something - the same rule as the tenant's Billing (src/lib/fax-billing.ts). */
export const smallMoneyWords = (value: unknown): string | null => {
  const parsed = knownNumber(value);
  if (parsed === null || parsed < 0) return null;
  return `$${parsed.toFixed(4).replace(/0{1,2}$/, "")}`;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const dayParts = (value: unknown): { y: number; m: number; d: number; rest: string } | null => {
  let text: string | null = null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) text = value.toISOString();
  else text = knownText(value);
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(text);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d, rest: match[4] };
};

/**
 * "12 Oct 2026". Read as a calendar date off the front of what the server
 * sent, not as a moment in time, so a plan that ends on the 12th does not
 * print as the 11th for an administrator west of the server.
 */
export const dayWords = (value: unknown): string | null => {
  const parts = dayParts(value);
  return parts ? `${parts.d} ${MONTHS[parts.m - 1]} ${parts.y}` : null;
};

/** "1 Oct 2026, 14:22 UTC" for a moment; the day alone when no time was sent. */
export const momentWords = (value: unknown): string | null => {
  const parts = dayParts(value);
  if (!parts) return null;
  const day = `${parts.d} ${MONTHS[parts.m - 1]} ${parts.y}`;
  const time = /^[T ](\d{2}):(\d{2})/.exec(parts.rest);
  if (!time) return day;
  /* Only called UTC when the server said so; otherwise the time is printed as sent. */
  const utc = /(Z|[+-]00:?00)$/.test(parts.rest);
  return `${day}, ${time[1]}:${time[2]}${utc ? " UTC" : ""}`;
};

/** "+12125550100" from a number sent with or without its plus. */
export const numberWords = (value: unknown): string | null => {
  const text = knownText(value);
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  if (!digits) return text;
  return `+${digits}`;
};

/**
 * The part of an answer that carries the named fields.
 *
 * This API answers in three envelopes - `{ data: { result } }` from
 * sendSuccess, `{ data }` from the company-ops routes, and the bare object -
 * and the portal's axios interceptor has already taken one layer off. Looked
 * for by its fields, so a change of envelope cannot blank a screen.
 */
export const answerWith = (body: unknown, fields: string[]): Record<string, unknown> | null => {
  const seen = new Set<unknown>();
  const queue: unknown[] = [body];
  for (let depth = 0; queue.length && depth < 12; depth += 1) {
    const next = queue.shift();
    if (!next || typeof next !== "object" || Array.isArray(next) || seen.has(next)) continue;
    seen.add(next);
    const candidate = next as Record<string, unknown>;
    if (fields.some((field) => Object.prototype.hasOwnProperty.call(candidate, field))) return candidate;
    queue.push(candidate.result, candidate.data);
  }
  return null;
};

/** The list inside an answer, wherever the envelope put it. */
export const answerList = (body: unknown): unknown[] | null => {
  const seen = new Set<unknown>();
  const queue: unknown[] = [body];
  for (let depth = 0; queue.length && depth < 12; depth += 1) {
    const next = queue.shift();
    if (Array.isArray(next)) return next;
    if (!next || typeof next !== "object" || seen.has(next)) continue;
    seen.add(next);
    const candidate = next as Record<string, unknown>;
    queue.push(candidate.rows, candidate.result, candidate.data);
  }
  return null;
};
