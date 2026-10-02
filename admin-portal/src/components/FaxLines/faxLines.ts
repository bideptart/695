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
  COULD_NOT_BE_READ,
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
  unreadParts,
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
  /**
   * The first line where there is only one line for it (the folded table):
   * `text`, or - when pages were charged beyond the allowance - the same count
   * with what was charged beside it, "120 of 120 pages · 11 charged · $0.66".
   */
  line: string;
  /**
   * For a line with no bar (the allowance not set, or not read): the pages
   * used and what was charged, "37 pages used · 11 charged · $0.66". They
   * have no meter to be read from, so they are printed. null with a bar, and
   * when the usage itself is not known.
   */
  figures: string | null;
}

export const NO_ALLOWANCE_TEXT = "No allowance set — every page is charged per page.";
export const USAGE_NOT_ASKED_DETAIL = "The usage service did not answer for this line. This is not a count of nought.";
export const USAGE_NOT_READ_DETAIL = "The server could not read this line’s usage. This is not a count of nought.";
export const ALLOWANCE_NOT_READ_TEXT = "Allowance could not be read";
/* In the folded table one cell carries the pages and the licence, and either may be what could not be read: the line names which. */
export const PAGES_NOT_READ = "Pages could not be read";
export const PAGES_NOT_ASKED = "Pages could not be asked";
/* A line that has been released sends no more faxes: what the server reports
   for it is this month's use up to the day it was released. */
export const UP_TO_RELEASE = "up to its release";

const allowanceOf = (value: unknown): number | null => {
  const parsed = knownCount(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};

/* "11 charged · $0.66", or nothing when no page was charged. A cost the server did not send is said to be missing. */
const chargedOf = (chargedPages: number | null, cost: unknown): string[] =>
  chargedPages !== null && chargedPages > 0 ? [`${countWords(chargedPages)} charged`, smallMoneyWords(cost) ?? "cost not sent"] : [];

const detailOf = (faxes: number | null, chargedPages: number | null, cost: unknown, hasAllowance: boolean): string[] => {
  const parts: string[] = [];
  if (faxes !== null) parts.push(plural(faxes, "fax", "faxes"));
  if (chargedPages !== null && chargedPages > 0) {
    /* A cost the server did not send is said to be missing; left off, it would read as "charged nothing". */
    const charged = smallMoneyWords(cost) ?? "cost not sent";
    parts.push(`${plural(chargedPages, "page")} ${hasAllowance ? "beyond the allowance" : "charged"} · ${charged}`);
  }
  return parts;
};

export interface UsageContext {
  /** The list's `included_pages`: per line, per month. */
  includedPages: unknown;
  /** The list said it could not read `included_pages`: its null is not "no allowance". */
  includedUnread?: boolean;
}

/**
 * Where a line stands against its monthly allowance.
 *
 * `remaining` is the server's when it sends one - it is the count the charge
 * is decided on - and otherwise what `included - used` leaves.
 *
 * Three different nothings are kept apart: usage the server could not ask for
 * or read (said in words, never 0), an allowance it could not read (not "no
 * allowance set"), and no allowance at all.
 */
export const usageMeter = (line: unknown, context: unknown): UsageMeterState => {
  const row = line && typeof line === "object" ? (line as Record<string, unknown>) : {};
  /* Called with the included pages alone, or with what the list said about them. */
  const given: UsageContext =
    context !== null && typeof context === "object" ? (context as UsageContext) : { includedPages: context };
  const used = knownCount(row.used);
  const faxes = knownCount(row.faxes);
  const chargedPages = knownCount(row.charged_pages);
  const ownAllowance = Object.prototype.hasOwnProperty.call(row, "included_pages") && row.included_pages !== null && row.included_pages !== undefined;
  const included = allowanceOf(ownAllowance ? row.included_pages : given.includedPages);
  const state = (knownText(row.state) ?? "").toLowerCase();
  const released = state === "released" || state === "gone";
  const lead = released ? [UP_TO_RELEASE] : [];
  const join = (parts: string[]): string | null => (parts.length ? parts.join(" · ") : null);

  if (used === null) {
    const unread = unreadParts(row.unread).includes("usage");
    return unread
      ? { tone: "unknown", text: COULD_NOT_BE_READ, percent: null, warning: null, detail: USAGE_NOT_READ_DETAIL, line: PAGES_NOT_READ, figures: null }
      : { tone: "unknown", text: COULD_NOT_BE_ASKED, percent: null, warning: null, detail: USAGE_NOT_ASKED_DETAIL, line: PAGES_NOT_ASKED, figures: null };
  }
  if (included === null) {
    /* No bar to read the pages from, so they are said: used, and what of them was charged. */
    const pagesUsed = `${plural(used, "page")} used`;
    const figures = [pagesUsed, ...chargedOf(chargedPages, row.cost)].join(" · ");
    const detail = join([...lead, pagesUsed, ...detailOf(faxes, chargedPages, row.cost, false)]);
    if (given.includedUnread && !ownAllowance) {
      /* The pages used are known; what they are a share of is not. No bar, and not "no allowance set". */
      return { tone: "unknown", text: ALLOWANCE_NOT_READ_TEXT, percent: null, warning: null, detail, line: ALLOWANCE_NOT_READ_TEXT, figures };
    }
    return { tone: "none", text: NO_ALLOWANCE_TEXT, percent: null, warning: null, detail, line: NO_ALLOWANCE_TEXT, figures };
  }

  const spent = Math.min(used, included);
  const remaining = Math.min(knownCount(row.remaining) ?? Math.max(0, included - spent), included);
  const fraction = spent / included;
  const exhausted = remaining === 0;
  const shouldWarn = fraction >= ALLOWANCE_WARN_AT || exhausted;

  const text = `${countWords(spent)} of ${countWords(included)} included pages used`;
  const charged = chargedOf(chargedPages, row.cost);
  return {
    tone: exhausted ? "full" : shouldWarn ? "warn" : "ok",
    text,
    line: charged.length ? [`${countWords(spent)} of ${countWords(included)} pages`, ...charged].join(" · ") : text,
    figures: null,
    percent: Math.min(100, Math.round(fraction * 100)),
    /* The warning is about pages still to be sent this month; a released line sends none. */
    warning: released
      ? null
      : exhausted
        ? "All included pages are used. Further pages this month are charged per page."
        : shouldWarn
          ? `${plural(remaining, "page")} left this month before pages are charged.`
          : null,
    detail: join([...lead, ...detailOf(faxes, chargedPages, row.cost, true)]),
  };
};

/* ---- live, released and waiting, gone --------------------------------------- */

export type LineStateKind = "live" | "released" | "gone" | "unknown";

export interface LineStateWords {
  kind: LineStateKind;
  words: string;
  /** The same in fewer words, for a narrow column: "Released · 19 days left". The whole of it is in `words`. */
  brief: string;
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

  if (state === "live") return { kind: "live", words: "Live", brief: "Live", detail: null, dueTonight: false };

  if (state === "released") {
    /* No days left is not "0 days left", as if that were a count like any
       other: the line is due to go back to the carrier tonight. */
    if (daysLeft === 0) {
      const parts = [releasedAt ? `released ${releasedAt}` : null, "the nightly job gives it back to the carrier tonight"];
      return {
        kind: "released",
        words: "Released — due to go tonight",
        brief: "Released · due tonight",
        detail: parts.filter(Boolean).join(" · "),
        dueTonight: true,
      };
    }
    const left = daysLeft === null ? "days left not sent" : `${plural(daysLeft, "day")} left`;
    const parts = [
      releasedAt ? `released ${releasedAt}` : null,
      releaseOn ? `given back to the carrier on ${releaseOn}` : "can still be brought back by the company",
    ];
    return {
      kind: "released",
      words: `Released, waiting — ${left}`,
      brief: `Released · ${left}`,
      detail: parts.filter(Boolean).join(" · "),
      dueTonight: false,
    };
  }

  if (state === "gone") {
    const parts = [
      releasedAt ? `released ${releasedAt}` : null,
      releaseOn ? `given back to the carrier ${releaseOn}` : "given back to the carrier",
    ];
    return { kind: "gone", words: "Gone", brief: "Gone", detail: parts.filter(Boolean).join(" · "), dueTonight: false };
  }

  const said = knownText(row.state);
  return {
    kind: "unknown",
    words: said ? `State “${said}”` : "State not sent",
    brief: said ? `State “${said}”` : "State not sent",
    detail: "this back office does not know that state",
    dueTonight: false,
  };
};

/* ---- the licence behind a line ----------------------------------------------- */

export interface LicenceWords {
  /** "$12.00 · Active" / "Included with the plan — no charge" / "No licence" / "Could not be read". */
  words: string;
  detail: string | null;
  /** "ending": cancelled, or with a day it ends on. "ended": over. Both are what an operator must not miss. */
  tone: "ok" | "ending" | "ended" | "none" | "unread";
  /**
   * What must not be missed about it, in a few words: "Cancelled, ends
   * 20 Oct 2026", "Ends 20 Oct 2026", "Ended 20 Oct 2026". null for a licence
   * that is simply running, and where there is none.
   */
  alert: string | null;
  /**
   * The licence on one short line, for the folded table: the alert first -
   * so that it is what stays when the line is cut - then what the licence is:
   * "Cancelled, ends 20 Oct 2026 · included", "$7.25 · Active".
   */
  brief: string;
}

const LICENCE_STATUS: Record<string, string> = { ACTIVE: "Active", CANCELLED: "Cancelled", ENDED: "Ended" };

export const LICENCE_INCLUDED_TEXT = "Included with the plan — no charge";

/**
 * The licence behind a line. The server names one for a LIVE line only: a
 * line that has been released or is gone has none behind it, and that is not
 * the same as a live line the company holds no licence for - nor as a licence
 * the server could not read (`unread`), which is said as that.
 *
 * `included: true` is a licence the company's plan includes: its row keeps
 * the list price and the renewal charges nothing for it. Then "no charge" is
 * what is said, and the stored price is a note beside it - never printed as
 * the price charged.
 */
export const licenceWords = (licence: unknown, lineState?: unknown, unread = false): LicenceWords => {
  if (!licence || typeof licence !== "object") {
    if (unread) {
      return {
        words: COULD_NOT_BE_READ,
        detail: "the server could not read this line’s licence — that is not the same as none",
        tone: "unread",
        alert: null,
        brief: "Licence could not be read",
      };
    }
    const state = (knownText(lineState) ?? "").toLowerCase();
    if (state === "released" || state === "gone") {
      return { words: "None now", detail: "a licence stands behind a live line only", tone: "none", alert: null, brief: "No licence now" };
    }
    return { words: "No licence", detail: "the company holds no fax licence for this line", tone: "none", alert: null, brief: "No licence" };
  }
  const row = licence as Record<string, unknown>;
  const raw = (knownText(row.status) ?? "").toUpperCase();
  const status = LICENCE_STATUS[raw] ?? knownText(row.status) ?? "Status not sent";
  const price = moneyWords(row.unit_price);
  const ends = dayWords(row.ends_at);
  const when =
    raw === "ENDED"
      ? ends
        ? `ended ${ends}`
        : null
      : ends
        ? `ends on ${ends}`
        : raw === "CANCELLED"
          ? "end date not sent"
          : null;
  const tone = raw === "ENDED" ? "ended" : raw === "ACTIVE" && !ends ? "ok" : "ending";
  /* Cancelled, ending or ended: said first and in few words, so that it is never the part that is cut off. */
  const alert =
    raw === "ENDED"
      ? ends
        ? `Ended ${ends}`
        : "Ended"
      : raw === "CANCELLED"
        ? ends
          ? `Cancelled, ends ${ends}`
          : "Cancelled, end date not sent"
        : ends
          ? `Ends ${ends}`
          : null;
  if (row.included === true) {
    const parts = [status, when, price ? `list price ${price}, not charged` : null];
    return {
      words: LICENCE_INCLUDED_TEXT,
      detail: parts.filter(Boolean).join(" · "),
      tone,
      alert,
      brief: alert ? `${alert} · included` : LICENCE_INCLUDED_TEXT,
    };
  }
  const words = `${price ?? "Price not set"} · ${status}`;
  return { words, detail: when, tone, alert, brief: alert ? `${alert} · ${price ?? "price not set"}` : words };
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
  /**
   * false: the platform holds no carrier id for the line. The carrier can
   * still be asked - the server looks the line up at the carrier by its
   * NUMBER - and these are the lines most worth asking about. null: not said.
   */
  carrierIdKnown: boolean | null;
}

/** One row. `context` is the list's included pages, or `{ includedPages, includedUnread }`. */
export const faxLineRow = (input: unknown, context: unknown, index = 0): FaxLineRow => {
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
    licence: licenceWords(row.licence, row.state, unreadParts(row.unread).includes("licence")),
    usage: usageMeter(row, context),
    carrierIdKnown: Object.prototype.hasOwnProperty.call(row, "carrier_id_known") ? knownFlag(row.carrier_id_known) : null,
  };
};

/* ---- the list answer ----------------------------------------------------------- */

export interface FaxLineList {
  rows: FaxLineRow[];
  total: number | null;
  page: number | null;
  limit: number | null;
  /** Per line, per month. null: no allowance - every page is charged - unless `includedUnread`. */
  includedPages: number | null;
  /** The server said it could not read what a line includes: the null above is not "no allowance". */
  includedUnread: boolean;
}

export const readFaxLines = (body: unknown): FaxLineList | null => {
  const answer = answerWith(body, ["rows"]);
  if (!answer || !Array.isArray(answer.rows)) return null;
  const included = allowanceOf(answer.included_pages);
  const includedUnread = included === null && unreadParts(answer.unread).includes("included_pages");
  const context: UsageContext = { includedPages: included, includedUnread };
  return {
    rows: (answer.rows as unknown[]).map((row, index) => faxLineRow(row, context, index)),
    total: knownNumber(answer.total),
    page: knownNumber(answer.page),
    limit: knownNumber(answer.limit),
    includedPages: included,
    includedUnread,
  };
};

export const INCLUDED_NOT_READ_TEXT =
  "What each line includes a month could not be read. That is not the same as no allowance: the pages used are shown without a share.";

/** The sentence under the table about what a line includes. */
export const includedPagesWords = (list: Pick<FaxLineList, "includedPages" | "includedUnread">): string => {
  if (list.includedPages !== null) {
    return `Each line includes ${countWords(list.includedPages)} pages a month. The allowance is per line and is not shared; pages beyond it are charged per page.`;
  }
  return list.includedUnread ? INCLUDED_NOT_READ_TEXT : NO_ALLOWANCE_TEXT;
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
  /** The headline in a word or two, for a narrow column: "Listed", "Not listed". */
  brief: string;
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
    return { listed, headline: "The carrier does not list this number", brief: "Not listed", lines: status ? [`Status: ${status}`] : [] };
  }
  return {
    listed,
    headline: listed === true ? "The carrier lists this number" : "The carrier answered, without saying whether it lists the number",
    brief: listed === true ? "Listed" : "Answered",
    lines: [`Status: ${status ?? "not given"}`, `Application: ${application ?? "none named"}`],
  };
};

/* A note beside the button, not a reason to hide it: the server asks the
   carrier about the line by its number, whatever id the row holds. */
export const CARRIER_ID_NOT_KNOWN = "No carrier id on record";

/* ---- one company's lines ----------------------------------------------------------- */

/* The company filter is made from the list's own rows: a row names its
   company, and choosing it asks the list again for that company's id. The
   company list (admin/company/list) is never asked from this screen - it
   answers with far more than names for every company on the platform. */
export interface CompanyPin {
  uuid: string;
  name: string;
}

/** The company a row can be narrowed to, or null when the row does not carry its id. */
export const companyPinOf = (row: Pick<FaxLineRow, "company">): CompanyPin | null =>
  row.company.uuid ? { uuid: row.company.uuid, name: row.company.name } : null;

/* ---- how the list is laid out ------------------------------------------------------- */

/* The list is laid out by the width of its own box, not of the window: the
 * same panel sits on the Fax lines screen, inside a company's page, and
 * beside a navigation that can be folded away.
 *
 *   full    eight columns, one thing each. Needs the width for all eight.
 *   folded  five columns, two things in a cell: number and added, company and
 *           whose it is, pages and licence, the state, the carrier. Nothing is
 *           out of sight sideways - the state and the Ask the carrier button
 *           are what the screen is opened for.
 *   cards   a card for each line, two abreast when there is room.
 *
 * The widths are the least each table layout can be drawn at without cutting
 * a column off: the sum of its columns' widths, and the box's two borders.
 */
export type FaxLayout = "full" | "folded" | "cards";

export const FAX_FULL_FROM = 1584;
export const FAX_FOLDED_FROM = 944;

/** The layout for a box of this width. Before the box has been measured: folded. */
export const faxLayoutFor = (boxWidth: number | null): FaxLayout => {
  if (boxWidth === null || !Number.isFinite(boxWidth)) return "folded";
  if (boxWidth >= FAX_FULL_FROM) return "full";
  if (boxWidth >= FAX_FOLDED_FROM) return "folded";
  return "cards";
};

/**
 * What the folded table prints under a line's meter: the licence, and what
 * else its usage counted.
 *
 *   licence   the licence in a few words. With `alert` set it is drawn as a
 *             coloured pill: a cancelled or ending licence is the thing an
 *             operator must not miss.
 *   rest      what else was counted ("22 faxes"), after the licence when
 *             there is room. null where the pages are already on the line.
 *   title     all of it, whole, for the tooltip: nothing on the line is said
 *             in fewer words without the full sentence being a hover away.
 */
export interface UnderTheMeter {
  licence: string;
  alert: "ending" | "ended" | null;
  rest: string | null;
  title: string;
}

export const underTheMeter = (row: Pick<FaxLineRow, "licence" | "usage">): UnderTheMeter => ({
  licence: row.licence.brief,
  alert: row.licence.alert && (row.licence.tone === "ending" || row.licence.tone === "ended") ? row.licence.tone : null,
  /* With no bar the pages are printed on their own line (usage.figures); with one, what else was counted follows the licence. */
  rest: row.usage.percent === null ? null : row.usage.detail,
  title: `Licence: ${[row.licence.words, row.licence.detail].filter(Boolean).join(" — ")}`,
});
