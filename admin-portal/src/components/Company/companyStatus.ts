/* A company's status in words - never a bare dash.
 *
 *   ACTIVE      "Active"
 *   EXPIRED     "Expired", and how many days overdue once the end date has passed
 *   SUSPENDED   "Suspended"
 *   INACTIVE    "Deactivated" - or, where the company's history was not read,
 *               "Inactive": suspending and deactivating are both stored as
 *               INACTIVE, and only the latest status action in the history
 *               says which (the Manage drawer reads it; the Companies list
 *               does not, and says "Inactive")
 *   anything else, or nothing:
 *               "Registration pending" when the server's own rule says so,
 *               otherwise "No status" - with the stored value in the title.
 *
 * THE REGISTRATION-PENDING RULE is the server's, word for word: the Companies
 * summary counts a company as `registration_pending` when
 *
 *     payment_verified = false AND free_did = false AND email_verified = false
 *
 * (default-api services/SummaryLogsService.js, companySummaryLogs). All three
 * are NOT NULL booleans on the companies table and all three are on the
 * Companies list row (admin company list, attributes). A flag the row did not
 * carry, or carried as something that is not a yes or a no, is not taken to be
 * false: the rule is then not known to hold, and the company is "No status",
 * with the missing field named in the title.
 *
 * Pure: no React, no I/O, today passed in (tests/company-status-test.cjs).
 * The one rule for the back office: the Companies list's status pill
 * (companyRow.statusOf) and the Manage drawers all say it from here.
 */
import { knownFlag } from "../BackOffice/words";

export type CompanyStatusKey = "ACTIVE" | "EXPIRED" | "SUSPENDED" | "INACTIVE" | "REGISTRATION_PENDING" | "NONE";

/** How a pill is coloured: the drawer and the list map these to the same tokens. */
export type CompanyStatusTone = "good" | "bad" | "warn" | "off" | "pending" | "unknown";

export interface CompanyStatus {
  key: CompanyStatusKey;
  /** "Active", "Expired", "Suspended", "Deactivated", "Registration pending" or "No status". */
  word: string;
  /** "12 days overdue" when an expired plan's end date has passed; otherwise null. */
  detail: string | null;
  /** What a pill says: the word, and the detail when there is one. */
  text: string;
  /** A sentence for the tooltip: why this word. Carries the stored value when it is none of the four. */
  title: string;
  /** The stored plan_status as it came, trimmed ("" when there was none). */
  raw: string;
  tone: CompanyStatusTone;
}

export const STATUS_WORDS = { ACTIVE: "Active", EXPIRED: "Expired", SUSPENDED: "Suspended", INACTIVE: "Deactivated" } as const;

/** The server's registration_pending condition: each of these is false. */
export const REGISTRATION_PENDING_FIELDS = ["payment_verified", "free_did", "email_verified"] as const;

const FIELD_WORDS: Record<(typeof REGISTRATION_PENDING_FIELDS)[number], string> = {
  payment_verified: "payment verified",
  free_did: "free number",
  email_verified: "e-mail verified",
};

const TONE: Record<CompanyStatusKey, CompanyStatusTone> = {
  ACTIVE: "good",
  EXPIRED: "bad",
  SUSPENDED: "warn",
  INACTIVE: "off",
  REGISTRATION_PENDING: "pending",
  NONE: "unknown",
};

const DAY = 24 * 60 * 60 * 1000;

/* A whole day in UTC, as the backend stores plan dates. */
const dayOf = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  const text = String(value);
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const parsed = new Date(text);
  return isNaN(parsed.getTime()) ? null : Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
};

/**
 * Does the server's registration-pending rule hold for this row?
 * true: all three flags are known and false. false: one of them is known and
 * true. null: none is true, but at least one was not sent (or not a yes/no).
 */
export const registrationPending = (row: unknown): { holds: boolean | null; missing: string[] } => {
  const company = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const flags = REGISTRATION_PENDING_FIELDS.map((field) => ({ field, value: knownFlag(company[field]) }));
  if (flags.some((flag) => flag.value === true)) return { holds: false, missing: [] };
  const missing = flags.filter((flag) => flag.value === null).map((flag) => flag.field);
  return { holds: missing.length ? null : true, missing };
};

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/**
 * The status of one company, in words.
 *
 * `row`              a Companies list row (or the drawer's copy of it).
 * `lastStatusAction` the latest status action in the company's history
 *                    ("status:SUSPENDED" ...), or null when it has none. A
 *                    stored INACTIVE whose latest action was a suspend is
 *                    "Suspended", otherwise "Deactivated". Left out (the
 *                    history was not read): "Inactive".
 * `today`            for the days overdue; defaults to now.
 */
export const companyStatus = (row: unknown, options: { lastStatusAction?: string | null; today?: Date } = {}): CompanyStatus => {
  const company = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const rawValue = company.plan_status;
  const raw = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
  const stored = raw.toUpperCase();

  const historyRead = options.lastStatusAction !== undefined;
  let key: CompanyStatusKey;
  if (stored === "INACTIVE" && options.lastStatusAction === "status:SUSPENDED") key = "SUSPENDED";
  else if (stored === "ACTIVE" || stored === "EXPIRED" || stored === "SUSPENDED" || stored === "INACTIVE") key = stored;
  else key = registrationPending(company).holds === true ? "REGISTRATION_PENDING" : "NONE";

  let word: string;
  let detail: string | null = null;
  let title: string;

  switch (key) {
    case "ACTIVE":
      word = STATUS_WORDS.ACTIVE;
      title = "Active: its users can sign in.";
      break;
    case "SUSPENDED":
      word = STATUS_WORDS.SUSPENDED;
      title = "Suspended: switched off by an administrator; its users cannot sign in.";
      break;
    case "INACTIVE":
      word = historyRead ? STATUS_WORDS.INACTIVE : "Inactive";
      title = historyRead
        ? "Deactivated: switched off; its users cannot sign in."
        : "Inactive: switched off - suspended or deactivated, which the company's history says (Manage); its users cannot sign in.";
      break;
    case "EXPIRED": {
      word = STATUS_WORDS.EXPIRED;
      const end = dayOf(company.plan_expiration_date);
      const now = dayOf(options.today ?? new Date());
      if (end !== null && now !== null && end < now) {
        const overdue = Math.round((now - end) / DAY);
        detail = `${plural(overdue, "day")} overdue`;
      }
      title = detail ? `Expired: the plan ended ${detail.replace(" overdue", " ago")} and has not been renewed.` : "Expired: the plan has not been renewed.";
      break;
    }
    case "REGISTRATION_PENDING":
      word = "Registration pending";
      title = `Registration pending: e-mail not verified, payment not verified and no free number taken - the server's own rule for a sign-up not finished. Stored status: ${raw ? `"${raw}"` : "none"}.`;
      break;
    default: {
      word = "No status";
      const { holds, missing } = registrationPending(company);
      const why =
        holds === null
          ? ` Registration pending cannot be told: the list did not say ${missing.map((field) => FIELD_WORDS[field as keyof typeof FIELD_WORDS]).join(", ")}.`
          : "";
      title = `No status: the stored status is ${raw ? `"${raw}"` : "empty"}, which is none of Active, Expired, Suspended or Deactivated.${why}`;
    }
  }

  return { key, word, detail, text: detail ? `${word} · ${detail}` : word, title, raw, tone: TONE[key] };
};
