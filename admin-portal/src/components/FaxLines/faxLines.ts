/* A fax line as the back office says it.
 *
 *   POST admin/fax/lines   { company_uuid?, state?, search?, page?, limit? }
 *     -> { total, page, limit, included_pages, rows: [{
 *            uuid, did_number, company_uuid, company_name, user_uuid, user_name,
 *            state: "live" | "released" | "gone",
 *            added_on, released_at, release_on, days_left,
 *            licence: { status, unit_price, ends_at } | null,
 *            used, remaining, faxes, charged_pages, cost,
 *            carrier_id_known }] }
 *
 *   POST admin/fax/lines/carrier   { uuid }
 *     -> { listed, status, application }
 *
 * (docs/BACK-OFFICE-PLANS.md, "What the admin API adds".)
 *
 * WHAT IS NEVER HERE. A fax document, its file name and its content do not
 * appear in the back office. This file reads the fields above and nothing
 * else: a field it is not written to read is not passed on to the screen, so
 * an answer that one day carried more could not put it in front of anybody.
 * It is the same metadata the tenant's own Billing shows.
 *
 * NO FIGURE IS TYPED HERE. Pages included, pages used, what was charged and
 * the days a released line has left are the server's. `used: null` means the
 * SMS service could not be asked, and is said as "Could not be asked" - not
 * drawn as an empty meter, which would read as "nothing used".
 *
 * The one constant is when the meter starts to warn: four fifths, the same as
 * the tenant's Billing (src/lib/fax-billing.ts, ALLOWANCE_WARN_AT). It is not
 * a price, an allowance or a limit.
 *
 * No React and no I/O (tests/fax-lines-test.cjs).
 */

import {
  COULD_NOT_BE_ASKED,
  answerWith,
  countWords,
  dayWords,
  knownCount,
  knownFlag,
  knownId,
  knownNumber,
  knownText,
  moneyWords,
  numberWords,
  plural,
  smallMoneyWords,
} from "../BackOffice/words";

export const ALLOWANCE_WARN_AT = 0.8;

export const FAX_LINE_STATES = [
  { value: "", label: "Any state" },
  { value: "live", label: "Live" },
  { value: "released", label: "Released, waiting" },
  { value: "gone", label: "Gone" },
] as const;

/* ---- pages used of pages included ------------------------------------------ */

export type MeterTone = "ok" | "warn" | "full" | "none" | "unknown";

export interface UsageMeterState {
  tone: MeterTone;
  /** "850 of 1,000 included pages used", or the words for what is not known. */
  text: string;
  /** 0-100 for the bar; null when there is nothing to draw a share of. */
  percent: number | null;
  /** Said from four fifths; null below it. The tenant's own sentences. */
  warning: string | null;
  /** "12 faxes · 40 pages beyond the allowance · $0.28" - what else the server counted. */
  detail: string | null;
}

export const NO_ALLOWANCE_TEXT = "No allowance set — every page is charged per page.";
export const USAGE_NOT_ASKED_DETAIL = "The usage service did not answer for this line. This is not a count of nought.";

const allowanceOf = (value: unknown): number | null => {
  const parsed = knownCount(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};

const detailOf = (faxes: number | null, chargedPages: number | null, cost: unknown, hasAllowance: boolean): string | null => {
  const parts: string[] = [];
  if (faxes !== null) parts.push(plural(faxes, "fax", "faxes"));
  if (chargedPages !== null && chargedPages > 0) {
    /* A cost the server did not send is said to be missing; left off, it would read as "charged nothing". */
    const charged = smallMoneyWords(cost) ?? "cost not sent";
    parts.push(`${plural(chargedPages, "page")} ${hasAllowance ? "beyond the allowance" : "charged"} · ${charged}`);
  }
  return parts.length ? parts.join(" · ") : null;
};

/**
 * Where a line stands against its monthly allowance.
 *
 * `remaining` is the server's when it sends one - it is the count the charge
 * is decided on - and otherwise what `included - used` leaves.
 */
export const usageMeter = (line: unknown, includedPages: unknown): UsageMeterState => {
  const row = line && typeof line === "object" ? (line as Record<string, unknown>) : {};
  const used = knownCount(row.used);
  const faxes = knownCount(row.faxes);
  const chargedPages = knownCount(row.charged_pages);
  const included = allowanceOf(row.included_pages ?? includedPages);

  if (used === null) {
    return { tone: "unknown", text: COULD_NOT_BE_ASKED, percent: null, warning: null, detail: USAGE_NOT_ASKED_DETAIL };
  }
  if (included === null) {
    return {
      tone: "none",
      text: NO_ALLOWANCE_TEXT,
      percent: null,
      warning: null,
      detail: detailOf(faxes, chargedPages, row.cost, false),
    };
  }

  const spent = Math.min(used, included);
  const remaining = Math.min(knownCount(row.remaining) ?? Math.max(0, included - spent), included);
  const fraction = spent / included;
  const exhausted = remaining === 0;
  const shouldWarn = fraction >= ALLOWANCE_WARN_AT || exhausted;

  return {
    tone: exhausted ? "full" : shouldWarn ? "warn" : "ok",
    text: `${countWords(spent)} of ${countWords(included)} included pages used`,
    percent: Math.min(100, Math.round(fraction * 100)),
    warning: exhausted
      ? "All included pages are used. Further pages this month are charged per page."
      : shouldWarn
        ? `${plural(remaining, "page")} left this month before pages are charged.`
        : null,
    detail: detailOf(faxes, chargedPages, row.cost, true),
  };
};

/* ---- live, released and waiting, gone --------------------------------------- */

export type LineStateKind = "live" | "released" | "gone" | "unknown";

export interface LineStateWords {
  kind: LineStateKind;
  words: string;
  detail: string | null;
  /** A released line on its last day: the nightly job gives it back tonight. */
  dueTonight: boolean;
}

/**
 * What a line's state is, in words. A released line is kept for a time and
 * can be brought back by its company, then given back to the carrier; how long
 * it has left is the server's `days_left`, never worked out here.
 */
export const lineStateWords = (line: unknown): LineStateWords => {
  const row = line && typeof line === "object" ? (line as Record<string, unknown>) : {};
  const state = (knownText(row.state) ?? "").toLowerCase();
  const releasedAt = dayWords(row.released_at);
  const releaseOn = dayWords(row.release_on);
  const daysLeft = knownCount(row.days_left);

  if (state === "live") return { kind: "live", words: "Live", detail: null, dueTonight: false };

  if (state === "released") {
    /* No days left is not "0 days left", as if that were a count like any
       other: the line is due to go back to the carrier tonight. */
    if (daysLeft === 0) {
      const parts = [releasedAt ? `released ${releasedAt}` : null, "the nightly job gives it back to the carrier tonight"];
      return { kind: "released", words: "Released — due to go tonight", detail: parts.filter(Boolean).join(" · "), dueTonight: true };
    }
    const left = daysLeft === null ? "days left not sent" : `${plural(daysLeft, "day")} left`;
    const parts = [
      releasedAt ? `released ${releasedAt}` : null,
      releaseOn ? `given back to the carrier on ${releaseOn}` : "can still be brought back by the company",
    ];
    return { kind: "released", words: `Released, waiting — ${left}`, detail: parts.filter(Boolean).join(" · "), dueTonight: false };
  }

  if (state === "gone") {
    const parts = [
      releasedAt ? `released ${releasedAt}` : null,
      releaseOn ? `given back to the carrier ${releaseOn}` : "given back to the carrier",
    ];
    return { kind: "gone", words: "Gone", detail: parts.filter(Boolean).join(" · "), dueTonight: false };
  }

  const said = knownText(row.state);
  return {
    kind: "unknown",
    words: said ? `State “${said}”` : "State not sent",
    detail: "this back office does not know that state",
    dueTonight: false,
  };
};

/* ---- the licence behind a line ----------------------------------------------- */

export interface LicenceWords {
  /** "$12.00 · Active" / "No licence". */
  words: string;
  detail: string | null;
  tone: "ok" | "ending" | "none";
}

const LICENCE_STATUS: Record<string, string> = { ACTIVE: "Active", CANCELLED: "Cancelled", ENDED: "Ended" };

/**
 * The licence behind a line. The server names one for a LIVE line only: a
 * line that has been released or is gone has none behind it, and that is not
 * the same as a live line the company holds no licence for.
 */
export const licenceWords = (licence: unknown, lineState?: unknown): LicenceWords => {
  if (!licence || typeof licence !== "object") {
    const state = (knownText(lineState) ?? "").toLowerCase();
    if (state === "released" || state === "gone") {
      return { words: "None now", detail: "a licence stands behind a live line only", tone: "none" };
    }
    return { words: "No licence", detail: "the company holds no fax licence for this line", tone: "none" };
  }
  const row = licence as Record<string, unknown>;
  const raw = (knownText(row.status) ?? "").toUpperCase();
  const status = LICENCE_STATUS[raw] ?? knownText(row.status) ?? "Status not sent";
  const price = moneyWords(row.unit_price) ?? "Price not set";
  const ends = dayWords(row.ends_at);
  const detail =
    raw === "ENDED"
      ? ends
        ? `ended ${ends}`
        : null
      : ends
        ? `ends on ${ends}`
        : raw === "CANCELLED"
          ? "end date not sent"
          : null;
  return { words: `${price} · ${status}`, detail, tone: raw === "ACTIVE" && !ends ? "ok" : "ending" };
};

/* ---- one row ------------------------------------------------------------------ */

export interface FaxLineRow {
  uuid: string;
  key: string;
  number: string;
  company: { uuid: string | null; name: string };
  /** Whose line it is, or "Nobody". */
  person: string;
  assigned: boolean;
  addedOn: string;
  state: LineStateWords;
  licence: LicenceWords;
  usage: UsageMeterState;
  /** false: the platform holds no carrier id for it, so the carrier cannot be asked. null: not said. */
  carrierIdKnown: boolean | null;
}

export const faxLineRow = (input: unknown, includedPages: unknown, index = 0): FaxLineRow => {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const uuid = knownId(row.uuid) ?? "";
  const number = numberWords(row.did_number);
  const person = knownText(row.user_name);
  return {
    uuid,
    key: uuid || `${number ?? "line"}-${index}`,
    number: number ?? "Number not sent",
    company: { uuid: knownId(row.company_uuid), name: knownText(row.company_name) ?? "Company not sent" },
    person: person ?? "Nobody",
    assigned: Boolean(person || knownId(row.user_uuid)),
    addedOn: dayWords(row.added_on) ?? "Not sent",
    state: lineStateWords(row),
    licence: licenceWords(row.licence, row.state),
    usage: usageMeter(row, includedPages),
    carrierIdKnown: Object.prototype.hasOwnProperty.call(row, "carrier_id_known") ? knownFlag(row.carrier_id_known) : null,
  };
};

/* ---- the list answer ----------------------------------------------------------- */

export interface FaxLineList {
  rows: FaxLineRow[];
  total: number | null;
  page: number | null;
  limit: number | null;
  /** Per line, per month. null: no allowance - every page is charged. */
  includedPages: number | null;
}

export const readFaxLines = (body: unknown): FaxLineList | null => {
  const answer = answerWith(body, ["rows"]);
  if (!answer || !Array.isArray(answer.rows)) return null;
  const included = allowanceOf(answer.included_pages);
  return {
    rows: (answer.rows as unknown[]).map((row, index) => faxLineRow(row, included, index)),
    total: knownNumber(answer.total),
    page: knownNumber(answer.page),
    limit: knownNumber(answer.limit),
    includedPages: included,
  };
};

/** What the list is asked for. Empty filters are left out, not sent as "". */
export const faxLinesRequest = (filters: {
  companyUuid?: string | null;
  state?: string | null;
  search?: string | null;
  page: number;
  limit: number;
}): Record<string, string | number> => {
  const request: Record<string, string | number> = { page: filters.page, limit: filters.limit };
  /* The company's id goes back exactly as it came: an id is an opaque key. */
  const company = knownId(filters.companyUuid);
  const state = knownText(filters.state);
  const search = knownText(filters.search);
  if (company) request.company_uuid = company;
  if (state) request.state = state;
  if (search) request.search = search;
  return request;
};

/* ---- what the carrier says ----------------------------------------------------- */

export interface CarrierWords {
  listed: boolean | null;
  headline: string;
  lines: string[];
}

/** The carrier's answer about one line, in words. */
export const carrierWords = (body: unknown): CarrierWords | null => {
  const answer = answerWith(body, ["listed", "status", "application"]);
  if (!answer) return null;
  const listed = knownFlag(answer.listed);
  const status = knownText(answer.status);
  const application = knownText(answer.application);
  if (listed === false) {
    return { listed, headline: "The carrier does not list this number", lines: status ? [`Status: ${status}`] : [] };
  }
  return {
    listed,
    headline: listed === true ? "The carrier lists this number" : "The carrier answered, without saying whether it lists the number",
    lines: [`Status: ${status ?? "not given"}`, `Application: ${application ?? "none named"}`],
  };
};

export const CARRIER_ID_NOT_KNOWN = "No carrier id on record — the carrier cannot be asked";

/* ---- the company filter's choices ------------------------------------------------ */

/** `{ uuid, name }` for each company in the company list's answer, by name. */
export const companyChoices = (body: unknown): { value: string; label: string }[] => {
  const answer = answerWith(body, ["rows"]);
  const rows = answer && Array.isArray(answer.rows) ? (answer.rows as unknown[]) : [];
  const choices: { value: string; label: string }[] = [];
  rows.forEach((entry) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const value = knownId(row.uuid);
    if (!value) return;
    choices.push({ value, label: knownText(row.name) ?? value });
  });
  return choices.sort((a, b) => a.label.localeCompare(b.label));
};
