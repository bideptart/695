/* A company's status as the Manage drawers say it - the ONE rule, which lives
 * with the Companies list in companyRow.ts (statusWords, isRegistrationPending)
 * and is re-exported here, plus the two things only a drawer knows:
 *
 *   SUSPENDED   suspending and deactivating are both stored as INACTIVE, so
 *               the list says "Deactivated"; the Manage drawer reads the
 *               company's history, and a stored INACTIVE whose latest status
 *               action was a suspend is "Suspended" there.
 *   OVERDUE     an expired plan whose end date has passed says how many days
 *               overdue ("Expired · 12 days overdue"), as the list says it in
 *               the pill's title.
 *
 * The words themselves - Active, Expired, Suspended, Deactivated,
 * "Registration pending" by the server's own rule (payment_verified,
 * free_did and email_verified all known to be false, SummaryLogsService
 * registration_pending), otherwise "No status" with the stored value in the
 * title - are statusWords', never a bare dash.
 *
 * Pure: no React, no I/O, today passed in (tests/company-status-test.cjs).
 */
import { isRegistrationPending, statusWords, type RowStatus } from "./companyRow";

export { isRegistrationPending, statusWords };

export type CompanyStatusKind = RowStatus["kind"];

export interface CompanyStatus extends RowStatus {
  /** "12 days overdue" when an expired plan's end date has passed; otherwise null. */
  detail: string | null;
  /** What a pill says: the word, and the detail when there is one. */
  text: string;
}

/** The words for each stored status, from the one rule (history details and previews use them). */
export const STATUS_WORDS = {
  ACTIVE: statusWords({ plan_status: "ACTIVE" }).word,
  EXPIRED: statusWords({ plan_status: "EXPIRED" }).word,
  SUSPENDED: statusWords({ plan_status: "SUSPENDED" }).word,
  INACTIVE: statusWords({ plan_status: "INACTIVE" }).word,
} as const;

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
 * The status of one company, as a Manage drawer says it.
 *
 * `row`              a Companies list row (or the drawer's copy of it).
 * `lastStatusAction` the latest status action in the company's history
 *                    ("status:SUSPENDED" ...), when the drawer has read it.
 * `today`            for the days overdue; defaults to now.
 */
export const companyStatus = (row: unknown, options: { lastStatusAction?: string | null; today?: Date } = {}): CompanyStatus => {
  const company = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const said = statusWords(company);
  const status = said.kind === "deactivated" && options.lastStatusAction === "status:SUSPENDED" ? statusWords({ ...company, plan_status: "SUSPENDED" }) : said;

  let detail: string | null = null;
  if (status.kind === "expired") {
    const end = dayOf(company.plan_expiration_date);
    const now = dayOf(options.today ?? new Date());
    if (end !== null && now !== null && end < now) {
      const overdue = Math.round((now - end) / DAY);
      detail = `${overdue} ${overdue === 1 ? "day" : "days"} overdue`;
    }
  }

  return { ...status, title: detail ? `${status.title}, ${detail}` : status.title, detail, text: detail ? `${status.word} · ${detail}` : status.word };
};
