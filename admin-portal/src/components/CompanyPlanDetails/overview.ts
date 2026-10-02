/* What a company is on, holds and will be billed next - read, and put in words.
 *
 *   POST admin/company-ops/overview   { company_uuid }
 *     -> { company: { uuid, name, status, is_trial, plan_status,
 *                     plan_expiration_date, plan_duration, seats },
 *          plan: { uuid, name, product_line, status, cost_bought_at },
 *          next_bill: { plan_amount, addons: [{ addon_id, name, qty, unit_price,
 *                       amount, included }], addons_amount, total },
 *          addons: [{ uuid, addon_id, name, qty, unit_price, per, status,
 *                     starts_at, ends_at, included }],
 *          pending_request: { type, plan_uuid, plan_name, effective_on } | null,
 *          history: [{ at, admin, action, detail }] }
 *
 * (docs/BACK-OFFICE-PLANS.md, "What the admin API adds".) `next_bill` is the
 * same object the tenant's own Billing reads (src/lib/next-bill.ts in the
 * customer portal), and it is worded the same way here.
 *
 * THIS FILE ADDS NOTHING UP AND SUPPLIES NO FIGURE. Every amount printed is
 * one the server sent. A part it could not work out is `null` and is said in
 * words - "Could not be worked out" - never as $0.00, which on a bill is a
 * promise. A setting that is not set says "Not set".
 *
 * "COULD NOT BE READ" IS NOT "NONE". The answer may carry `unread: string[]`
 * beside its parts, naming the ones the server could not read and sent as
 * null: "pending_request", "addons", "history", "next_bill.addons". A null
 * that is named there is said as "could not be read"; one that is not means
 * there is none. A server that sends no `unread` is read exactly as before.
 *
 * A server that does not have the overview yet still has the company record
 * (`GET admin/company/info/:uuid`) and the administrator actions
 * (`GET admin/company-ops/history/:uuid`). `overviewFromCompanyRecord` and
 * `historyFromOpsRows` read those, and the screen says once what is missing.
 *
 * No React and no I/O (tests/company-overview-test.cjs).
 */

import {
  COULD_NOT_BE_WORKED_OUT,
  NOT_SET,
  PLAN_WORDS,
  answerList,
  answerWith,
  countWords,
  dayWords,
  knownCount,
  knownFlag,
  knownId,
  knownNumber,
  knownText,
  momentWords,
  moneyWords,
  plural,
  unreadParts,
} from "../BackOffice/words";

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/* ---- reading ------------------------------------------------------------------ */

export interface OverviewAddon {
  key: string;
  addonId: string | null;
  name: string;
  qty: number | null;
  unitPrice: number | null;
  per: string | null;
  status: string | null;
  startsAt: string | null;
  endsAt: string | null;
  included: boolean;
}

export interface NextBillAddon {
  id: string | null;
  name: string;
  qty: number | null;
  unitPrice: number | null;
  amount: number | null;
  included: boolean;
}

export interface NextBill {
  planAmount: number | null;
  addons: NextBillAddon[];
  /** The server said it could not read the add-on lines: the empty list above is not "no add-ons". */
  addonsUnread: boolean;
  addonsAmount: number | null;
  total: number | null;
}

export interface PendingRequest {
  type: string | null;
  planUuid: string | null;
  planName: string | null;
  effectiveOn: string | null;
}

export interface OverviewHistoryEntry {
  at: string | null;
  admin: string | null;
  action: string | null;
  detail: string | null;
}

export interface CompanyOverview {
  /** "overview": the server's own answer. "record": pieced from the company record on a server without it. */
  source: "overview" | "record";
  company: {
    uuid: string | null;
    name: string | null;
    status: string | null;
    isTrial: boolean | null;
    planStatus: string | null;
    planExpirationDate: string | null;
    planDuration: number | null;
    seats: number | null;
  };
  plan: {
    uuid: string | null;
    name: string | null;
    productLine: string | null;
    status: string | null;
    costBoughtAt: number | null;
  };
  /** null: the answer carried no next bill at all. */
  nextBill: NextBill | null;
  /** null: the answer did not say what the company holds (not "holds nothing"). */
  addons: OverviewAddon[] | null;
  /** undefined: not said. null: said, and nothing is waiting - unless `pendingUnread`. */
  pending: PendingRequest | null | undefined;
  /** The server said it could not read whether something is waiting: the null above is not "nothing". */
  pendingUnread: boolean;
  /** null: the answer carried no history. */
  history: OverviewHistoryEntry[] | null;
  /**
   * The parts the server named as unreadable (`unread`), each sent as null
   * beside this list: "pending_request", "addons", "history",
   * "next_bill.addons". Empty on a server that sends no such list - then
   * every null means what it always meant.
   */
  unread: string[];
}

/* An amount the server sent, or null. A negative amount is not a charge. */
const amount = (value: unknown): number | null => {
  const parsed = knownNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
};

const readNextBill = (value: unknown, unread: string[] = []): NextBill | null => {
  const raw = record(value);
  if (!raw) return null;
  const addons: NextBillAddon[] = [];
  for (const entry of Array.isArray(raw.addons) ? raw.addons : []) {
    const row = record(entry);
    if (!row) continue;
    const id = knownId(row.addon_id) ?? knownId(row.id);
    const name = knownText(row.name) ?? id;
    /* An entry with neither a name nor a key cannot be put on a line; nothing else is dropped. */
    if (!name) continue;
    addons.push({
      id,
      name,
      qty: knownCount(row.qty),
      unitPrice: amount(row.unit_price),
      amount: amount(row.amount),
      included: row.included === true,
    });
  }
  return {
    planAmount: amount(raw.plan_amount),
    addons,
    addonsUnread: !Array.isArray(raw.addons) && unread.includes("next_bill.addons"),
    addonsAmount: amount(raw.addons_amount),
    total: amount(raw.total),
  };
};

const readAddons = (value: unknown): OverviewAddon[] | null => {
  if (!Array.isArray(value)) return null;
  const held: OverviewAddon[] = [];
  value.forEach((entry, index) => {
    const row = record(entry);
    if (!row) return;
    const addonId = knownId(row.addon_id);
    const name = knownText(row.name) ?? addonId;
    if (!name) return;
    held.push({
      key: knownId(row.uuid) ?? `${addonId ?? name}-${index}`,
      addonId,
      name,
      qty: knownCount(row.qty),
      unitPrice: amount(row.unit_price),
      per: knownText(row.per),
      status: knownText(row.status),
      startsAt: knownText(row.starts_at),
      endsAt: knownText(row.ends_at),
      included: row.included === true,
    });
  });
  return held;
};

const readPending = (answer: Record<string, unknown>): PendingRequest | null | undefined => {
  if (!Object.prototype.hasOwnProperty.call(answer, "pending_request")) return undefined;
  const raw = record(answer.pending_request);
  if (!raw) return null;
  return {
    type: knownText(raw.type),
    planUuid: knownId(raw.plan_uuid),
    planName: knownText(raw.plan_name),
    effectiveOn: knownText(raw.effective_on),
  };
};

const readHistory = (value: unknown): OverviewHistoryEntry[] | null => {
  if (!Array.isArray(value)) return null;
  return value
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({
      at: knownText(row.at),
      admin: knownText(row.admin),
      action: knownText(row.action),
      /* Text only. A detail sent as an object is not printed as "[object Object]". */
      detail: knownText(row.detail),
    }));
};

/** The overview answer, or null when there is none to read. */
export const readOverview = (body: unknown): CompanyOverview | null => {
  const answer = answerWith(body, ["company", "plan", "next_bill", "addons"]);
  if (!answer) return null;
  const company = record(answer.company) ?? {};
  const plan = record(answer.plan) ?? {};
  const unread = unreadParts(answer.unread);
  const pending = readPending(answer);
  return {
    source: "overview",
    company: {
      uuid: knownId(company.uuid),
      name: knownText(company.name),
      status: knownText(company.status),
      isTrial: knownFlag(company.is_trial),
      planStatus: knownText(company.plan_status),
      planExpirationDate: knownText(company.plan_expiration_date),
      planDuration: knownCount(company.plan_duration),
      seats: knownCount(company.seats),
    },
    plan: {
      uuid: knownId(plan.uuid),
      name: knownText(plan.name),
      productLine: knownText(plan.product_line),
      status: knownText(plan.status),
      costBoughtAt: amount(plan.cost_bought_at),
    },
    nextBill: readNextBill(answer.next_bill, unread),
    addons: readAddons(answer.addons),
    pending,
    pendingUnread: pending === null && unread.includes("pending_request"),
    history: readHistory(answer.history),
    unread,
  };
};

/**
 * What a server without the overview can still say, from the company record
 * the company's pages already load (`GET admin/company/info/:uuid`). The plan's
 * line and the price it was bought at, what the company holds, its next bill
 * and a waiting plan change are not in that record: they stay unknown here,
 * and are not guessed.
 */
export const overviewFromCompanyRecord = (companyInfo: unknown): CompanyOverview | null => {
  const company = record(companyInfo);
  if (!company) return null;
  const plan = record(company.plan) ?? {};
  return {
    source: "record",
    company: {
      uuid: knownId(company.uuid),
      name: knownText(company.name),
      status: null,
      isTrial: knownFlag(company.is_trial),
      planStatus: knownText(company.plan_status),
      planExpirationDate: knownText(company.plan_expiration_date),
      planDuration: knownCount(company.plan_duration),
      seats: knownCount(company.licenses),
    },
    plan: {
      uuid: knownId(plan.uuid) ?? knownId(company.plan_uuid),
      name: knownText(plan.plan_name),
      productLine: null,
      status: null,
      costBoughtAt: null,
    },
    nextBill: null,
    addons: null,
    pending: undefined,
    pendingUnread: false,
    history: null,
    unread: [],
  };
};

/* ---- the plan and its terms ---------------------------------------------------- */

export interface Term {
  key: string;
  label: string;
  value: string;
  /** A second, smaller line. */
  detail: string | null;
  /** True when `value` is words standing in for something not set or not sent. */
  inWords: boolean;
  tone: "plain" | "good" | "warn" | "bad";
}

/* A line this back office has no name for is printed as it was sent. It is
   never called "Business phone" for want of a name - that is how a Support
   plan came to be saved as a Business phone one. */
export const productLineWords = (value: string | null): string | null => {
  if (!value) return null;
  /* The line's key is one of five words in capitals, not an id: it is matched as written by the server. */
  const key = value.toUpperCase();
  return Object.prototype.hasOwnProperty.call(PLAN_WORDS.productLines, key) ? PLAN_WORDS.productLines[key] : value;
};

export const cycleWords = (months: number | null): string | null => {
  if (months === null || months <= 0) return null;
  return Object.prototype.hasOwnProperty.call(PLAN_WORDS.cycles, months) ? PLAN_WORDS.cycles[months] : `Every ${countWords(months)} months`;
};

const STATUS_WORDS: Record<string, { words: string; tone: Term["tone"] }> = {
  ACTIVE: { words: "Active", tone: "good" },
  EXPIRED: { words: "Expired", tone: "bad" },
  SUSPENDED: { words: "Suspended", tone: "warn" },
  /* Suspended and deactivated are both stored as INACTIVE; which one it was is in the administrator actions. */
  INACTIVE: { words: "Deactivated", tone: "warn" },
};

export const statusWords = (value: string | null): { words: string; tone: Term["tone"] } | null => {
  if (!value) return null;
  return STATUS_WORDS[value.toUpperCase()] ?? { words: value, tone: "plain" };
};

const isCancellation = (pending: PendingRequest | null | undefined): boolean =>
  Boolean(pending && /cancel/i.test(pending.type ?? ""));

/** The plan and its terms, one row each, in the order the specification lists them. */
export const planTerms = (overview: CompanyOverview): Term[] => {
  const { company, plan } = overview;
  const full = overview.source === "overview";
  const terms: Term[] = [];
  const add = (key: string, label: string, value: string | null, missing: string, detail: string | null = null, tone: Term["tone"] = "plain") =>
    terms.push({ key, label, value: value ?? missing, detail, inWords: value === null, tone: value === null ? "plain" : tone });

  add(
    "plan",
    "Plan",
    plan.name,
    "No plan",
    plan.status && plan.status.toUpperCase() === "D" ? "Deactivated in the plan list" : null,
  );
  /* The line and the price it bought at are only in the overview. On a server
     without it they are left out; the screen says once what is missing. */
  if (full) add("line", "Product line", productLineWords(plan.productLine), NOT_SET);
  add("cycle", "Billing cycle", cycleWords(company.planDuration), NOT_SET);
  if (full) add("price", "Price it bought at", moneyWords(plan.costBoughtAt), NOT_SET);

  const status = statusWords(company.status ?? company.planStatus);
  const stored = company.status && company.planStatus && company.status.toUpperCase() !== company.planStatus.toUpperCase() ? statusWords(company.planStatus) : null;
  const upper = (company.planStatus ?? "").toUpperCase();
  const dateLabel =
    upper === "EXPIRED"
      ? "Expired on"
      : isCancellation(overview.pending)
        ? "Ends on"
        : company.isTrial === true
          ? "Trial ends on"
          : upper === "ACTIVE" && !overview.pendingUnread
            ? "Renews on"
            : /* not active, or a cancellation may be waiting and could not be read: no promise of a renewal */
              "Period ends on";
  add("renews", dateLabel, dayWords(company.planExpirationDate), NOT_SET);
  add("status", "Status", status?.words ?? null, "Not sent", stored ? `stored as ${stored.words.toLowerCase()}` : null, status?.tone ?? "plain");
  add("trial", "Trial", company.isTrial === null ? null : company.isTrial ? "On a trial" : "Not a trial", "Not sent");
  add("seats", "Seats", company.seats === null ? null : countWords(company.seats), NOT_SET);
  return terms;
};

/* ---- what the company holds ----------------------------------------------------- */

export const INCLUDED_TEXT = "Included with the plan";
export const NO_CHARGE_TEXT = "No charge";

export interface HeldAddonRow {
  key: string;
  name: string;
  quantity: string;
  /** "$12.00 per line" / "Included with the plan" / "Not set". */
  price: string;
  priceInWords: boolean;
  status: string;
  tone: "good" | "warn" | "plain";
  /** "12 Oct 2026" / "No end date" / "Not sent". */
  endsOn: string;
  included: boolean;
}

const ADDON_STATUS: Record<string, { words: string; tone: HeldAddonRow["tone"] }> = {
  ACTIVE: { words: "Active", tone: "good" },
  CANCELLED: { words: "Cancelled", tone: "warn" },
  ENDED: { words: "Ended", tone: "plain" },
};

export const heldAddonRows = (addons: OverviewAddon[]): HeldAddonRow[] =>
  addons.map((addon) => {
    const raw = (addon.status ?? "").toUpperCase();
    const status = ADDON_STATUS[raw] ?? { words: addon.status ?? "Status not sent", tone: "plain" as const };
    const each = moneyWords(addon.unitPrice);
    const ends = dayWords(addon.endsAt);
    return {
      key: addon.key,
      name: addon.name,
      quantity: addon.qty === null ? "Not sent" : countWords(addon.qty),
      /* One the plan includes says so and shows no price - not "$0.00", and not the price its row carries. */
      price: addon.included ? INCLUDED_TEXT : each === null ? NOT_SET : addon.per ? `${each} per ${addon.per}` : each,
      priceInWords: addon.included || each === null,
      status: status.words,
      tone: status.tone,
      endsOn: ends ?? (raw === "ACTIVE" ? "No end date" : "Not sent"),
      included: addon.included,
    };
  });

/* ---- the next bill ---------------------------------------------------------------- */

export const BEFORE_TAX = "before tax";
export const ADDON_LINES_NOT_READ = "The add-on lines could not be read";
export const CANCELLING_TEXT = "A cancellation is waiting, so nothing will be charged when this period ends.";

export interface NextBillLine {
  key: string;
  kind: "plan" | "addon" | "total";
  label: string;
  detail: string | null;
  /** The amount as printed: money, or the words that stand in for it. */
  value: string;
  inWords: boolean;
}

const money = (value: number | null): { value: string; inWords: boolean } => {
  const formatted = moneyWords(value);
  return formatted === null ? { value: COULD_NOT_BE_WORKED_OUT, inWords: true } : { value: formatted, inWords: false };
};

/**
 * The bill, line by line: the plan, each add-on held, and the total before tax.
 *
 * Nothing is multiplied or summed here. An add-on the plan includes says so
 * and shows no charge. One held at an amount of 0 without being included says
 * "No charge" and is not called included. An amount the server could not work
 * out says so, on its own line and on the total.
 */
export const nextBillLines = (bill: NextBill, options: { planName?: string | null; seats?: number | null } = {}): NextBillLine[] => {
  const seats = typeof options.seats === "number" && Number.isFinite(options.seats) && options.seats >= 0 ? options.seats : null;
  const lines: NextBillLine[] = [
    {
      key: "plan",
      kind: "plan",
      label: knownText(options.planName) ?? "Plan",
      detail: seats === null ? null : plural(seats, "seat"),
      ...money(bill.planAmount),
    },
  ];

  bill.addons.forEach((addon, index) => {
    const key = `addon-${addon.id ?? "x"}-${index}`;
    const label = addon.qty !== null ? `${countWords(addon.qty)} × ${addon.name}` : addon.name;
    if (addon.included) {
      lines.push({ key, kind: "addon", label, detail: INCLUDED_TEXT, value: NO_CHARGE_TEXT, inWords: true });
      return;
    }
    if (addon.amount === 0) {
      lines.push({ key, kind: "addon", label, detail: null, value: NO_CHARGE_TEXT, inWords: true });
      return;
    }
    const each = moneyWords(addon.unitPrice);
    lines.push({ key, kind: "addon", label, detail: each ? `${each} each` : null, ...money(addon.amount) });
  });

  if (bill.addonsUnread) {
    /* Not an empty list: the server could not read them, and says so. */
    lines.push({ key: "addons-unread", kind: "addon", label: "Add-ons", detail: null, value: ADDON_LINES_NOT_READ, inWords: true });
  }

  lines.push({ key: "total", kind: "total", label: `Total, ${BEFORE_TAX}`, detail: null, ...money(bill.total) });
  return lines;
};

/* ---- a plan change or cancellation that is waiting --------------------------------- */

export interface PendingWords {
  waiting: boolean;
  headline: string;
  detail: string | null;
  cancellation: boolean;
  /** The server could not read whether anything is waiting. */
  unread: boolean;
}

export const NOTHING_WAITING = "No plan change or cancellation is waiting.";
export const WAITING_NOT_READ = "Could not be read";
export const WAITING_NOT_READ_DETAIL =
  "The server could not read whether a plan change or cancellation is waiting. That is not the same as nothing waiting.";

/** `unread`: the server named the pending request as unreadable; its null is then not "nothing waiting". */
export const pendingWords = (pending: PendingRequest | null, unread = false): PendingWords => {
  if (!pending && unread) return { waiting: false, headline: WAITING_NOT_READ, detail: WAITING_NOT_READ_DETAIL, cancellation: false, unread: true };
  if (!pending) return { waiting: false, headline: NOTHING_WAITING, detail: null, cancellation: false, unread: false };
  const type = (pending.type ?? "").toUpperCase();
  const on = dayWords(pending.effectiveOn);
  const when = on ? `Takes effect on ${on}.` : "The date it takes effect was not sent.";
  if (/CANCEL/.test(type)) {
    return { waiting: true, headline: "A cancellation is waiting", detail: `${when} Until then the company keeps its plan.`, cancellation: true, unread: false };
  }
  const direction = type === "UPGRADE" ? " (an upgrade)" : type === "DOWNGRADE" ? " (a downgrade)" : "";
  const to = pending.planName ?? "a plan the server did not name";
  return {
    waiting: true,
    headline: `A plan change is waiting: to ${to}${direction}`,
    detail: `${when} Until then the company keeps its plan.`,
    cancellation: false,
    unread: false,
  };
};

/* ---- recent administrator actions --------------------------------------------------- */

export interface HistoryRow {
  key: string;
  when: string;
  who: string;
  action: string;
  detail: string | null;
}

const ACTION_WORDS: Record<string, string> = {
  "status:ACTIVE": "Activated",
  "status:SUSPENDED": "Suspended",
  "status:INACTIVE": "Deactivated",
  plan: "Plan changed",
  validity: "Validity changed",
  "funds:add": "Funds added",
  "funds:deduct": "Funds deducted",
};

export const actionWords = (action: string | null): string => {
  if (!action) return "Action not recorded";
  return ACTION_WORDS[action] ?? action;
};

const ADMIN_NOT_RECORDED = "Administrator not recorded";

export const historyRows = (history: OverviewHistoryEntry[]): HistoryRow[] =>
  history.map((entry, index) => ({
    key: `${entry.at ?? "t"}-${entry.action ?? "a"}-${index}`,
    when: momentWords(entry.at) ?? "Time not sent",
    who: entry.admin ?? ADMIN_NOT_RECORDED,
    action: actionWords(entry.action),
    detail: entry.detail,
  }));

const dayOnly = (value: unknown): string => dayWords(value) ?? "not set";

const opsDetail = (row: Record<string, unknown>): string | null => {
  const action = knownText(row.action) ?? "";
  const before = record(row.before_state) ?? {};
  const after = record(row.after_state) ?? {};
  if (action === "validity") return `${dayOnly(before.plan_expiration_date)} → ${dayOnly(after.plan_expiration_date)}`;
  if (action.startsWith("funds")) {
    /* A balance the row does not carry is said as not recorded, not as $0.00. */
    return `${moneyWords(before.amount) ?? "not recorded"} → ${moneyWords(after.amount) ?? "not recorded"}`;
  }
  if (action === "plan") {
    const seats = knownCount(after.licenses);
    return [knownText(after.plan_name) ?? "New plan", seats === null ? null : plural(seats, "seat")].filter(Boolean).join(" · ");
  }
  if (action.startsWith("status")) {
    const target = action.split(":")[1] ?? null;
    const from = statusWords(knownText(before.plan_status))?.words ?? "not recorded";
    const to = statusWords(target ?? knownText(after.plan_status))?.words ?? "not recorded";
    return `${from} → ${to}`;
  }
  return null;
};

/**
 * The same rows from `GET admin/company-ops/history/:uuid`, which a server
 * without the overview already has: `{ id, action, admin_email, reason,
 * before_state, after_state, created_at }`.
 */
export const historyFromOpsRows = (body: unknown): HistoryRow[] | null => {
  const list = answerList(body);
  if (!list) return null;
  return list
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row, index) => {
      const reason = knownText(row.reason);
      const detail = [opsDetail(row), reason].filter(Boolean).join(" — ");
      return {
        key: `${knownId(row.id) ?? index}`,
        when: momentWords(row.created_at) ?? "Time not sent",
        who: knownText(row.admin_email) ?? ADMIN_NOT_RECORDED,
        action: actionWords(knownText(row.action)),
        detail: detail || null,
      };
    });
};

/** What a server without the overview cannot say, as one sentence. */
export const MISSING_WITHOUT_OVERVIEW =
  "the plan’s product line and the price it was bought at, what the company holds, its next bill, and a plan change or cancellation that is waiting";
