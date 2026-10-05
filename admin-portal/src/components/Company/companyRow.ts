/* One company on the Companies list, said as the list says it - the same on
 * a table row (1024 px and up) and on a card (below).
 *
 * Everything comes from the list row (POST admin/company/list) and nothing
 * else: no figure is made up, and what the row does not carry is null and is
 * said in words.
 *
 * No React and no I/O (tests/company-row-test.cjs).
 */
import { dayWords, knownCount, knownFlag, knownNumber, knownText } from "../BackOffice/words";
import { CYCLES } from "../../lib/planState";
import type { PillTone } from "../BackOffice/Pill";
import { companyStatus, type CompanyStatusTone } from "./companyStatus";

const DAY = 24 * 60 * 60 * 1000;

/** A day as a whole UTC day, read off the front of what the server sent. */
const utcDay = (value: unknown): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(knownText(value) ?? "");
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};
const todayUtc = (now: Date): number => Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

/* ---- status ---------------------------------------------------------------------- */

export interface RowStatus {
  word: string;
  tone: PillTone;
  /** Why the word, for the tooltip - with the stored value when it is none of the four. */
  title: string;
}

const STATUS_TONE: Record<CompanyStatusTone, PillTone> = { good: "green", bad: "red", warn: "amber", off: "slate", pending: "amber", unknown: "slate" };

/* The back office's one status rule (companyStatus), the same words as the
   Manage drawers. The list row carries `plan_status` only: whether an
   INACTIVE company was suspended or deactivated is in its history, which the
   list does not read - so it is "Inactive" here (the Manage drawer, which
   reads the history, says which). A status that is none of the four is
   "Registration pending" by the server's own rule, or "No status". An active
   company on a trial is "Trial" on the list. */
export const statusOf = (row: Record<string, unknown>): RowStatus => {
  const status = companyStatus(row);
  if (status.key === "ACTIVE" && knownFlag(row.is_trial) === true) return { word: "Trial", tone: "blue", title: "Active, on a trial: its users can sign in." };
  return { word: status.word, tone: STATUS_TONE[status.tone], title: status.title };
};

/* ---- the plan period -------------------------------------------------------------- */

export type PeriodTone = "ok" | "soon" | "over" | "none";

export interface Period {
  /** "Ends 23 Oct 2026"; null with no end date. */
  ends: string | null;
  /** "18 days left", "Ends tomorrow", "Ends today", "Overdue 4 days". */
  left: string | null;
  tone: PeriodTone;
  /** "Started 23 Sep 2026", for the tooltip. */
  started: string | null;
  /** Days to the end: negative when past. */
  days: number | null;
}

const daysWord = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "day" : "days"}`;

export const periodOf = (row: Record<string, unknown>, now: Date = new Date()): Period => {
  const end = utcDay(row.plan_expiration_date);
  const startDay = dayWords(row.plan_start_date);
  const started = startDay ? `Started ${startDay}` : null;
  if (end === null) return { ends: null, left: null, tone: "none", started, days: null };
  const days = Math.round((end - todayUtc(now)) / DAY);
  const ends = `Ends ${dayWords(row.plan_expiration_date)}`;
  if (days < 0) return { ends, left: `Overdue ${daysWord(-days)}`, tone: "over", started, days };
  if (days === 0) return { ends, left: "Ends today", tone: "soon", started, days };
  if (days === 1) return { ends, left: "Ends tomorrow", tone: "soon", started, days };
  return { ends, left: `${daysWord(days)} left`, tone: days <= 7 ? "soon" : "ok", started, days };
};

/* ---- the plan --------------------------------------------------------------------- */

/* The row's plan carries a monthly and a yearly price (Company/constant
   DURATION_COST_FIELD_MAP). Another cycle has no price of its own here, and
   none is shown - not the monthly one under another cycle's name. */
const COST_FIELD: Record<number, string> = { 1: "monthly_cost", 12: "yearly_cost" };

export interface RowPlan {
  name: string | null;
  /** "Monthly", "Annual"... or "Trial"; null when the cycle is not one the back office knows. */
  cycle: string | null;
  /** "$27.40" a cycle; null when the plan sent no price for the company's cycle, or on a trial. */
  price: string | null;
}

export const planOf = (row: Record<string, unknown>): RowPlan => {
  const plan = row.plan && typeof row.plan === "object" ? (row.plan as Record<string, unknown>) : null;
  const months = knownNumber(row.plan_duration);
  const trial = knownFlag(row.is_trial) === true;
  const cycle = trial ? "Trial" : (CYCLES.find((entry) => entry.months === months)?.label ?? null);
  const field = months !== null ? COST_FIELD[months] : undefined;
  const cost = !trial && plan && field ? knownNumber(plan[field]) : null;
  return {
    name: plan ? knownText(plan.plan_name) : null,
    cycle,
    price: cost === null ? null : `$${cost.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  };
};

/* ---- seats ------------------------------------------------------------------------- */

export interface Seats {
  total: number | null;
  /** Seats less the revoked ones - what the list has always called "used". */
  used: number | null;
  revoked: number | null;
  /** 0..100, for the bar; null with no total. */
  share: number | null;
}

export const seatsOf = (row: Record<string, unknown>): Seats => {
  const total = knownCount(row.licenses);
  const revoked = knownCount(row.revoked_license_count);
  const used = total === null ? null : Math.max(0, total - (revoked ?? 0));
  return { total, used, revoked, share: total ? Math.min(100, Math.round(((used ?? 0) / total) * 100)) : null };
};

export const moneyOf = (value: unknown): string | null => {
  const amount = knownNumber(value);
  if (amount === null) return null;
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/* ---- the header's figures ----------------------------------------------------------- */

export interface HeadlineChip {
  /** The summary key the list is narrowed by (the Summary panel's own). Null: the whole list. */
  key: string | null;
  label: string;
  count: number;
  tone: PillTone;
}

/* The `logs` keys of the list (SummaryLogsService.companySummaryLogs), and an
   older server's two. Only the ones sent are shown. */
const HEADLINES: { label: string; keys: string[]; tone: PillTone; narrows: boolean }[] = [
  { label: "Total", keys: ["total", "total_companies"], tone: "slate", narrows: false },
  { label: "Active", keys: ["active_plan", "active_companies"], tone: "green", narrows: true },
  { label: "Trial", keys: ["trial_plan"], tone: "blue", narrows: true },
  { label: "Expired", keys: ["expired_plan"], tone: "red", narrows: true },
  { label: "Inactive", keys: ["inactive_plan"], tone: "slate", narrows: true },
  { label: "Registration pending", keys: ["registration_pending"], tone: "amber", narrows: true },
];

export const headlineChips = (logs: unknown): HeadlineChip[] => {
  if (!Array.isArray(logs)) return [];
  const byKey = new Map<string, number | null>();
  for (const entry of logs) {
    if (!entry || typeof entry !== "object") continue;
    const key = knownText((entry as Record<string, unknown>).key);
    if (key) byKey.set(key, knownCount((entry as Record<string, unknown>).count));
  }
  const chips: HeadlineChip[] = [];
  for (const headline of HEADLINES) {
    const key = headline.keys.find((candidate) => byKey.has(candidate));
    if (!key) continue;
    const count = byKey.get(key);
    if (count === null || count === undefined) continue;
    /* "Total" is the whole list: choosing it clears the narrowing. The older
       server's keys are not summary keys the list can be narrowed by. */
    const narrows = headline.narrows && !key.endsWith("_companies");
    chips.push({ key: narrows ? key : null, label: headline.label, count, tone: headline.tone });
  }
  return chips;
};

/** The day the list row was made, said as a day. */
export const createdOf = (row: Record<string, unknown>): string | null => dayWords(row.created_at);
