/* The dashboard, read from what the server sent.
 *
 * Five answers feed the screen, each asked once:
 *
 *   POST admin/dashboard        six yearly series, month by month, for the
 *                               current year: companies, users, billing,
 *                               numbers, meetings and calls
 *   POST admin/company/list     asked for one row: its `logs` are the
 *                               platform's companies counted by state
 *   POST admin/plan/list        every plan, with how many companies are on it
 *   GET  admin/did/inventory/levels   number stock (read by DIDInventory/stock)
 *   POST admin/fax/lines        asked for live lines, one row: its `total`
 *
 * THE RULE: a figure the server did not send is not a figure of nought. Every
 * reader here hands back null for "not sent", and the screen says so in words.
 * Nothing is typed in as a figure, and no trend or percentage is invented: the
 * only arithmetic is adding up what the server sent and comparing it with
 * itself.
 *
 * Months after the current one are the future. The server sends them as 0;
 * they are read here as "not yet" (null), so a chart does not draw a fall to
 * nothing in November.
 *
 * No React and no I/O (tests/dashboard-test.cjs).
 */
import { answerList, answerWith, knownCount, knownNumber, knownText, knownId } from "../BackOffice/words";
import { companiesOf, lineLabel, pricingPageOf } from "../../lib/planState";

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/* ---- the six yearly series ---------------------------------------------------- */

export type SeriesKey = "companies" | "users" | "billing" | "numbers" | "meetings" | "calls";

/** Where each series sits in the dashboard answer, and the fields of one month. */
export const SERIES_SOURCES: Record<SeriesKey, { field: string; fields: string[] }> = {
  companies: { field: "companyGraph", fields: ["total", "active", "expired"] },
  users: { field: "userGraph", fields: ["total", "active", "inactive", "new", "expired"] },
  billing: {
    field: "billingGraph",
    fields: [
      "total",
      "plan_purchase",
      "plan_renew",
      "monthly_charges",
      "license",
      "did",
      "did_renew",
      "topup",
      "account_refill",
      "storage_purchase",
      "failed_payment",
    ],
  },
  numbers: { field: "didNumberGraph", fields: ["total", "purchase", "buy_count", "release"] },
  meetings: { field: "meetingGraph", fields: ["total", "instants", "scheduled"] },
  calls: { field: "callGraph", fields: ["total", "inbound", "outbound"] },
};

/**
 * ready         months as sent
 * not-sent      no months at all - the source failed or the server is older
 * stand-in      calls only: the server's own stand-in of noughts, which it
 *               sends when it cannot read call history. Not a count.
 */
export type SeriesState = "ready" | "not-sent" | "stand-in";

export interface SeriesMonth {
  label: (typeof MONTHS)[number];
  /** false for a month after the current one: nothing has happened in it yet. */
  happened: boolean;
  /** Each field as sent; null when not sent, and for a month that has not happened. */
  values: Record<string, number | null>;
}

export interface Series {
  key: SeriesKey;
  state: SeriesState;
  /** The year the server named in its title, else the current one. */
  year: number;
  months: SeriesMonth[];
}

export const SERIES_NOT_SENT = "The server sent no figures for this.";
export const CALLS_STAND_IN =
  "Not available: the server could not read call history for the whole platform and sent a stand-in of noughts. These are not call counts.";

const yearOf = (title: unknown, fallback: number): number => {
  const match = /(\d{4})/.exec(knownText(title) ?? "");
  return match ? Number(match[1]) : fallback;
};

const monthIndex = (label: unknown, position: number): number => {
  const said = (knownText(label) ?? "").slice(0, 3).toLowerCase();
  const found = MONTHS.findIndex((month) => month.toLowerCase() === said);
  return found >= 0 ? found : position;
};

/* The fallback DashboardController.getDefaultCallGraph sends: twelve months of
   exactly { label, total, inbound, outbound }, every figure 0. */
const isCallStandIn = (data: unknown[]): boolean =>
  data.length === 12 &&
  data.every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const keys = Object.keys(entry).sort().join(",");
    const row = entry as Record<string, unknown>;
    return keys === "inbound,label,outbound,total" && row.total === 0 && row.inbound === 0 && row.outbound === 0;
  });

export const readSeries = (key: SeriesKey, source: unknown, now: Date): Series => {
  const thisYear = now.getFullYear();
  const blank = (): SeriesMonth[] =>
    MONTHS.map((label) => ({ label, happened: false, values: Object.fromEntries(SERIES_SOURCES[key].fields.map((field) => [field, null])) }));

  const holder = source && typeof source === "object" && !Array.isArray(source) ? (source as Record<string, unknown>) : null;
  const data = holder && Array.isArray(holder.data) ? holder.data : Array.isArray(source) ? source : null;
  if (!data || data.length === 0) return { key, state: "not-sent", year: thisYear, months: blank() };

  const year = yearOf(holder?.title, thisYear);
  if (key === "calls" && isCallStandIn(data)) return { key, state: "stand-in", year, months: blank() };

  /* Up to which month has anything happened: all of a past year, none of a future one. */
  const lastHappened = year < thisYear ? 11 : year > thisYear ? -1 : now.getMonth();
  const months = blank();
  data.forEach((entry, position) => {
    if (!entry || typeof entry !== "object") return;
    const row = entry as Record<string, unknown>;
    const index = monthIndex(row.label, position);
    if (index < 0 || index > 11) return;
    const happened = index <= lastHappened;
    months[index] = {
      label: MONTHS[index],
      happened,
      values: Object.fromEntries(SERIES_SOURCES[key].fields.map((field) => [field, happened ? knownNumber(row[field]) : null])),
    };
  });
  months.forEach((month, index) => {
    month.happened = index <= lastHappened;
  });
  return { key, state: "ready", year, months };
};

export type DashboardSeries = Record<SeriesKey, Series>;

export const readDashboardSeries = (body: unknown, now: Date): DashboardSeries | null => {
  const result = answerWith(body, Object.values(SERIES_SOURCES).map((source) => source.field));
  if (!result) return null;
  return Object.fromEntries(
    (Object.keys(SERIES_SOURCES) as SeriesKey[]).map((key) => [key, readSeries(key, result[SERIES_SOURCES[key].field], now)]),
  ) as DashboardSeries;
};

/** One field across the months, null where not sent or not yet happened. */
export const fieldOf = (series: Series, field: string): (number | null)[] => series.months.map((month) => month.values[field] ?? null);

/** The sum of what was sent, or null when nothing was. */
export const sumOf = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};

/** The current month's figure of a field: null when not sent. */
export const thisMonthOf = (series: Series, field: string, now: Date): number | null => {
  if (series.state !== "ready" || series.year !== now.getFullYear()) return null;
  return series.months[now.getMonth()]?.values[field] ?? null;
};

/** The year so far: null when the series is not there or carries nothing. */
export const yearSoFarOf = (series: Series, field: string): number | null => (series.state === "ready" ? sumOf(fieldOf(series, field)) : null);

/* ---- billing, grouped --------------------------------------------------------- */

/* The billing series carries one amount per billing type. They are grouped as
   an operator thinks of them; what no group holds is "Other" - the total
   minus the groups - so the bars always add up to the server's own total. */
export const BILLING_GROUPS: { key: string; name: string; fields: string[] }[] = [
  { key: "plans", name: "Plans", fields: ["plan_purchase", "plan_renew", "monthly_charges", "license"] },
  { key: "numbers", name: "Numbers", fields: ["did", "did_renew"] },
  { key: "topups", name: "Top-ups", fields: ["topup", "account_refill"] },
  { key: "storage", name: "Storage", fields: ["storage_purchase"] },
];

const cents = (value: number): number => Math.round(value * 100) / 100;

export const billingGroups = (series: Series): { key: string; name: string; values: (number | null)[] }[] => {
  const groups = BILLING_GROUPS.map((group) => ({
    key: group.key,
    name: group.name,
    values: series.months.map((month) => {
      const parts = group.fields.map((field) => month.values[field] ?? null);
      const sum = sumOf(parts);
      return sum === null ? null : cents(sum);
    }),
  }));
  const other = series.months.map((month, index) => {
    const total = month.values.total ?? null;
    if (total === null) return null;
    const grouped = sumOf(groups.map((group) => group.values[index]));
    const rest = cents(total - (grouped ?? 0));
    return rest > 0 ? rest : 0;
  });
  return [...groups, { key: "other", name: "Other", values: other }];
};

/* ---- companies by state --------------------------------------------------------- */

export interface CompanyCounts {
  total: number | null;
  active: number | null;
  inactive: number | null;
  expired: number | null;
  trial: number | null;
  monthly: number | null;
  yearly: number | null;
  /** Signed up and stopped: no e-mail check, no payment, no number. */
  pending: number | null;
  todayNew: number | null;
  todayExpired: number | null;
  todayTrial: number | null;
  /** Active plans that end on `renewOn` - the day after tomorrow, as the server counts it. */
  renewSoon: number | null;
  renewOn: string | null;
}

/* The `logs` keys of admin/company/list (SummaryLogsService.companySummaryLogs). */
const COMPANY_KEYS: Record<Exclude<keyof CompanyCounts, "renewOn">, string[]> = {
  total: ["total", "total_companies"],
  active: ["active_plan", "active_companies"],
  inactive: ["inactive_plan"],
  expired: ["expired_plan", "expired_companies"],
  trial: ["trial_plan"],
  monthly: ["monthly_plan"],
  yearly: ["yearly_plan"],
  pending: ["registration_pending"],
  todayNew: ["today_new_companies"],
  todayExpired: ["today_expired_companies"],
  todayTrial: ["today_trial_plan"],
  renewSoon: ["upcoming_renew_plan"],
};

export const readCompanyCounts = (body: unknown): CompanyCounts | null => {
  const holder = answerWith(body, ["logs"]);
  const logs = holder && Array.isArray(holder.logs) ? holder.logs : null;
  if (!logs) return null;
  const byKey = new Map<string, { count: number | null; date: string | null }>();
  for (const entry of logs) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const key = knownText(row.key);
    if (key) byKey.set(key, { count: knownCount(row.count), date: knownText(row.date) });
  }
  const pick = (keys: string[]) => {
    for (const key of keys) if (byKey.has(key)) return byKey.get(key)!.count;
    return null;
  };
  const counts = Object.fromEntries(
    (Object.keys(COMPANY_KEYS) as (keyof typeof COMPANY_KEYS)[]).map((name) => [name, pick(COMPANY_KEYS[name])]),
  ) as Omit<CompanyCounts, "renewOn">;
  return { ...counts, renewOn: byKey.get("upcoming_renew_plan")?.date ?? null };
};

/* ---- plan mix ---------------------------------------------------------------------- */

export interface PlanMixRow {
  id: string;
  name: string;
  line: string;
  active: boolean;
  onPricingPage: boolean;
  companies: number | null;
  activeCompanies: number | null;
}

export interface PlanMix {
  rows: PlanMixRow[];
  /** Whether the server counts companies per plan at all (the back-office API addition). */
  countsSent: boolean;
  plansActive: number;
  plansDeactivated: number;
  plansOnPricingPage: number;
  /** Companies on any plan; null when no plan carried a count. */
  companiesOnPlans: number | null;
  /** The plan with the most companies, when one leads. */
  leader: PlanMixRow | null;
}

export const readPlanMix = (body: unknown): PlanMix | null => {
  const list = answerList(body);
  if (!list) return null;
  const rows: PlanMixRow[] = list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((row, index) => {
      const status = (knownText(row.status) ?? "A").toUpperCase();
      const companies = companiesOf(row);
      return {
        id: knownId(row.uuid) ?? `plan-${index}`,
        name: knownText(row.plan_name) ?? "Plan with no name",
        line: lineLabel(row.product_line),
        active: status === "A",
        onPricingPage: pricingPageOf(row).shown,
        companies: companies.total,
        activeCompanies: companies.active,
      };
    });
  const countsSent = list.some((entry) => Boolean(entry) && typeof entry === "object" && "companies_count" in (entry as object));
  rows.sort((a, b) => (b.companies ?? -1) - (a.companies ?? -1) || Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const companiesOnPlans = sumOf(rows.map((row) => row.companies));
  const top = rows[0];
  return {
    rows,
    countsSent,
    plansActive: rows.filter((row) => row.active).length,
    plansDeactivated: rows.filter((row) => !row.active).length,
    plansOnPricingPage: rows.filter((row) => row.onPricingPage).length,
    companiesOnPlans,
    leader: top && top.companies !== null && top.companies > 0 && (rows[1]?.companies ?? -1) < top.companies ? top : null,
  };
};

/* ---- fax lines ------------------------------------------------------------------------ */

/** How many lines the fax answer says there are, or null. */
export const readFaxTotal = (body: unknown): number | null => {
  const holder = answerWith(body, ["total"]);
  return holder ? knownCount(holder.total) : null;
};

/* ---- what needs attention -------------------------------------------------------------- */

export type AttentionTone = "red" | "amber" | "slate";

export interface AttentionItem {
  key: string;
  tone: AttentionTone;
  title: string;
  detail: string;
  to: string;
  link: string;
}

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

const dayWords = (iso: string | null): string | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]}` : null;
};

export interface AttentionInput {
  companies: CompanyCounts | null;
  /** Regions with nothing left to hand out (StockLevels.runDry). */
  runDry: string[] | null;
  billing: Series | null;
  now: Date;
  money: (value: number) => string;
}

const TONE_ORDER: Record<AttentionTone, number> = { red: 0, amber: 1, slate: 2 };

/** Only what the answers really say, most pressing first. Nothing is guessed. */
export const attentionItems = ({ companies, runDry, billing, now, money }: AttentionInput): AttentionItem[] => {
  const items: AttentionItem[] = [];
  if (billing) {
    const failed = thisMonthOf(billing, "failed_payment", now);
    if (failed !== null && failed > 0) {
      items.push({
        key: "failed-payments",
        tone: "red",
        title: `${money(failed)} in failed payments in ${MONTH_NAMES[now.getMonth()]}`,
        detail: "Billing records this month that the payment provider marked Failed.",
        to: "/billing",
        link: "Open Payments",
      });
    }
  }
  if (companies) {
    if (companies.expired !== null && companies.expired > 0) {
      items.push({
        key: "expired",
        tone: "red",
        title: `${plural(companies.expired, "company has", "companies have")} an expired plan`,
        detail: "The plan ended and was not renewed.",
        to: "/companies",
        link: "Open Companies",
      });
    }
    if (companies.renewSoon !== null && companies.renewSoon > 0) {
      const day = dayWords(companies.renewOn);
      items.push({
        key: "renewals",
        tone: "amber",
        title: `${plural(companies.renewSoon, "plan renews", "plans renew")}${day ? ` on ${day}` : " in two days"}`,
        detail: "Active plans whose period ends then. Their payment is taken at renewal.",
        to: "/companies",
        link: "Open Companies",
      });
    }
    if (companies.pending !== null && companies.pending > 0) {
      items.push({
        key: "pending",
        tone: "amber",
        title: `${plural(companies.pending, "sign-up has", "sign-ups have")} not finished registering`,
        detail: "No e-mail check, no payment and no number yet.",
        to: "/companies",
        link: "Open Companies",
      });
    }
    if (companies.inactive !== null && companies.inactive > 0) {
      items.push({
        key: "inactive",
        tone: "slate",
        title: `${plural(companies.inactive, "company is", "companies are")} inactive`,
        detail: "Switched off by an administrator or by the billing rules.",
        to: "/companies",
        link: "Open Companies",
      });
    }
  }
  if (runDry && runDry.length) {
    const named = runDry.slice(0, 3).join(", ");
    items.push({
      key: "stock-dry",
      tone: "amber",
      title: `Number stock has run out in ${plural(runDry.length, "region", "regions")}`,
      detail: `${named}${runDry.length > 3 ? ` and ${runDry.length - 3} more` : ""}: nothing left to hand out where numbers are in use.`,
      to: "/did-inventory",
      link: "Open Number stock",
    });
  }
  return items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
};

/* ---- figures as words ----------------------------------------------------------------------- */

export const NOT_AVAILABLE = "Not available";

/** "$1,234.50"; "$12.4k" / "$1.2M" with `short` from ten thousand up. Negative amounts keep their sign. */
export const moneyText = (value: number, short = false): string => {
  const sign = value < 0 ? "-" : "";
  const amount = Math.abs(value);
  if (short && amount >= 10_000) {
    const [divisor, unit] = amount >= 1_000_000 ? [1_000_000, "M"] : [1_000, "k"];
    const scaled = amount / divisor;
    return `${sign}$${scaled.toLocaleString("en-US", { maximumFractionDigits: scaled >= 100 ? 0 : 1 })}${unit}`;
  }
  return `${sign}$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** "1,240"; "12.4k" with `short` from ten thousand up. */
export const countText = (value: number, short = false): string => {
  if (short && Math.abs(value) >= 10_000) {
    const scaled = value / 1_000;
    return `${scaled.toLocaleString("en-US", { maximumFractionDigits: Math.abs(scaled) >= 100 ? 0 : 1 })}k`;
  }
  return value.toLocaleString("en-US");
};

/* ---- chart scale ------------------------------------------------------------------------------ */

/** Round steps for an axis from 0 to at least `max`: [0, step, 2*step, ...]. */
export const niceTicks = (max: number, count = 4): number[] => {
  if (!(max > 0)) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough) ?? 10 * power;
  /* A count cannot have half a company in its steps. */
  const whole = step < 1 ? 1 : step;
  const ticks: number[] = [];
  for (let value = 0; value < max + whole * 0.0001; value += whole) ticks.push(Math.round(value * 100) / 100);
  if (ticks[ticks.length - 1] < max) ticks.push(Math.round((ticks[ticks.length - 1] + whole) * 100) / 100);
  return ticks;
};
