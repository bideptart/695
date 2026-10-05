/* What a stock number is, in words.
 *
 * `GET admin/did/inventory/list` is read two ways, because the back office and
 * the admin API are installed in separate steps:
 *
 *   as it answers on 695 today (helpers/DidStockLifecycle.js)
 *     state  "assigned" | "free" | "expired" | "released"
 *     stage  "live" | "grace" | "archived" | "shelf" | "held" | "ordering" | "failed"
 *     company_uuid, company_name
 *
 *   with the additions in docs/BACK-OFFICE-PLANS.md
 *     state  "free" | "held" | "sold" | "released" | "failed"
 *     sold_to: { company_uuid, company_name } | null
 *     is_fax_line: boolean
 *
 * Both are turned into one of the words the provider uses: on the shelf, held,
 * sold to <company>, released - not for sale, failed. Two more exist on
 * today's server and are said rather than folded into something they are not:
 * a number still being ordered from the carrier, and one that expired.
 *
 * THE OWNER'S RULE: a number that was released or has expired never goes back
 * on sale. `forSale` is false for both and `stockRowActions` offers neither
 * anything that sells, restores or re-lists - there is a test named for it.
 *
 * No figure is typed here, and one the server did not send is not shown as 0.
 * No React and no I/O (tests/stock-test.cjs).
 */

import { answerWith, dayWords, idInPath, knownFlag, knownId, knownNumber, knownText, moneyWords, numberWords } from "../BackOffice/words";

export type StockKind = "shelf" | "held" | "ordering" | "sold" | "released" | "expired" | "failed" | "unknown";

export interface StockDescription {
  kind: StockKind;
  /** "On the shelf", "Sold to Okafor Freight", "Released - not for sale" ... */
  words: string;
  /** A second, smaller line: what is known beyond the word. */
  detail: string | null;
  company: { uuid: string | null; name: string | null } | null;
  /** true / false as the server said; null when it did not say, or could not read it. */
  faxLine: boolean | null;
  /** Whether the row carries the field at all. false: a server from before the update. */
  faxLineSaid: boolean;
  /** Whether this number is one the provider can sell now. */
  forSale: boolean;
}

export const RELEASED_WORDS = "Released — not for sale";
export const EXPIRED_WORDS = "Expired — not for sale";

const lower = (value: unknown): string => (knownText(value) ?? "").toLowerCase();

const companyOf = (row: Record<string, unknown>): StockDescription["company"] => {
  const soldTo = row.sold_to && typeof row.sold_to === "object" ? (row.sold_to as Record<string, unknown>) : null;
  const uuid = knownId(soldTo?.company_uuid) ?? knownId(row.company_uuid);
  const name = knownText(soldTo?.company_name) ?? knownText(row.company_name);
  return uuid || name ? { uuid, name } : null;
};

/** One stock row, said in words. Reads either server's shape. */
export const describeStockRow = (input: unknown): StockDescription => {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const state = lower(row.state);
  const stage = lower(row.stage);
  const status = lower(row.status);
  const company = companyOf(row);
  const faxLineSaid = Object.prototype.hasOwnProperty.call(row, "is_fax_line");
  const faxLine = faxLineSaid ? knownFlag(row.is_fax_line) : null;
  const ended = dayWords(row.ended_at);
  const base = { company, faxLine, faxLineSaid };

  /* Released and expired first: nothing else a row says may put it back on sale. */
  if (state === "released" || status === "released") {
    const parts = [ended ? `released ${ended}` : null, company?.name ? `was ${company.name}'s` : null];
    return { ...base, kind: "released", words: RELEASED_WORDS, detail: parts.filter(Boolean).join(" · ") || null, forSale: false };
  }
  if (state === "failed" || stage === "failed" || status === "failed") {
    return { ...base, kind: "failed", words: "Failed", detail: "the carrier order did not complete — it cannot be sold", forSale: false };
  }
  if (state === "expired" || status === "expired") {
    /* Expired but still in the live table: it is on the company's account yet, switched off or past its renewal. */
    const whose = company?.name ? (stage === "live" ? `still on ${company.name}'s account` : `was ${company.name}'s`) : null;
    const parts = [ended ? `ended ${ended}` : null, whose];
    return { ...base, kind: "expired", words: EXPIRED_WORDS, detail: parts.filter(Boolean).join(" · ") || null, forSale: false };
  }
  if (state === "held" || stage === "held" || status === "held") {
    return { ...base, kind: "held", words: "Held", detail: "in a checkout now", forSale: false };
  }
  if (stage === "ordering" || state === "ordering" || status === "ordering") {
    return { ...base, kind: "ordering", words: "Being ordered", detail: "the carrier has not confirmed it yet", forSale: false };
  }

  const routedNowhere = state === "free" && Boolean(company);
  if (state === "sold" || state === "assigned" || status === "sold" || routedNowhere) {
    return {
      ...base,
      kind: "sold",
      words: company?.name ? `Sold to ${company.name}` : "Sold",
      detail: company?.name
        ? routedNowhere
          ? "not routed to anyone"
          : null
        : "the server did not say to which company",
      forSale: false,
    };
  }
  if (state === "free" || status === "free") {
    return { ...base, kind: "shelf", words: "On the shelf", detail: "ready to sell", forSale: true };
  }

  const said = knownText(row.state) ?? knownText(row.status);
  return {
    ...base,
    kind: "unknown",
    words: said ? `State “${said}”` : "State not sent",
    detail: "this back office does not know that state",
    forSale: false,
  };
};

/* ---- what may be offered on a row ----------------------------------------- */

export interface StockAction {
  key: "open-company";
  label: string;
  /** Where it goes. A link, never a change. */
  to: string;
}

/* Every action key this screen can ever offer. None of them sells, restores,
   re-lists or re-orders a number: the screen is a view. Kept as a list so the
   test for the owner's rule has something to hold on to if one is ever added. */
export const STOCK_ACTION_KEYS: StockAction["key"][] = ["open-company"];
export const ACTIONS_THAT_PUT_ON_SALE: string[] = [];

/** What a row may offer. A released, expired or failed number offers nothing that sells it. */
export const stockRowActions = (input: unknown): StockAction[] => {
  const described = describeStockRow(input);
  if (described.kind === "sold" && described.company?.uuid) {
    return [{ key: "open-company", label: "Open company", to: `/company-info/${idInPath(described.company.uuid)}/plan-details` }];
  }
  return [];
};

/* ---- the row as printed ---------------------------------------------------- */

const TYPE_WORDS: Record<string, string> = { local: "Local", tollfree: "Toll-free", national: "National", mobile: "Mobile", l: "Local", t: "Toll-free", n: "National", m: "Mobile" };

export const typeWords = (value: unknown): string => {
  const said = knownText(value);
  if (!said) return "Not sent";
  return TYPE_WORDS[said.toLowerCase()] ?? said;
};

/** "New York, NY · US"; whatever part of it the server sent. */
export const whereWords = (input: unknown): string => {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const city = knownText(row.city) ?? knownText(row.area_name);
  const region = knownText(row.region) ?? knownText(row.region_name);
  const country = knownText(row.country);
  const place = [city, region && region !== "national" ? region : null].filter(Boolean).join(", ");
  const parts = [place || null, country].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not sent";
};

export interface StockRow {
  key: string;
  number: string;
  type: string;
  where: string;
  /** "$1.15", or the words for a cost the server did not send. */
  monthly: string;
  monthlyKnown: boolean;
  described: StockDescription;
  actions: StockAction[];
}

export const stockRow = (input: unknown, index = 0): StockRow => {
  const row = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const monthly = moneyWords(row.monthly_cost);
  const number = numberWords(row.did_number);
  return {
    key: knownId(row.uuid) ?? `${number ?? "row"}-${index}`,
    number: number ?? "Number not sent",
    type: typeWords(row.did_type),
    where: whereWords(row),
    monthly: monthly ?? "Not set",
    monthlyKnown: monthly !== null,
    described: describeStockRow(row),
    actions: stockRowActions(row),
  };
};

/* ---- the list answer ------------------------------------------------------- */

export interface StockTab {
  /** "" for all; otherwise the server's own word, sent back as the filter. */
  value: string;
  label: string;
  /** null when the server sent no count for it. */
  count: number | null;
}

/* The server's own state words, as tabs. Today's server counts four
   (assigned, free, expired, released); the update may count five. Whatever
   keys it sends become the tabs, in this order, each sent back as it came. */
const TAB_WORDS: Record<string, string> = {
  assigned: "Sold, in use",
  sold: "Sold",
  free: "Not in use",
  held: "Held",
  expired: "Expired",
  released: "Released",
  failed: "Failed",
};
const TAB_ORDER = ["assigned", "sold", "free", "held", "expired", "released", "failed"];

export const stockTabs = (states: unknown): StockTab[] => {
  const counts = states && typeof states === "object" && !Array.isArray(states) ? (states as Record<string, unknown>) : {};
  const keys = Object.keys(counts).sort((a, b) => {
    const ia = TAB_ORDER.indexOf(a);
    const ib = TAB_ORDER.indexOf(b);
    return (ia === -1 ? TAB_ORDER.length : ia) - (ib === -1 ? TAB_ORDER.length : ib) || a.localeCompare(b);
  });
  const tabs: StockTab[] = keys.map((key) => ({
    value: key,
    label: TAB_WORDS[key] ?? key.charAt(0).toUpperCase() + key.slice(1),
    count: knownNumber(counts[key]),
  }));
  const known = tabs.map((tab) => tab.count);
  const all = known.length && known.every((count) => count !== null) ? known.reduce<number>((sum, count) => sum + (count ?? 0), 0) : null;
  return [{ value: "", label: "All", count: all }, ...tabs];
};

export interface StockList {
  rows: StockRow[];
  /** How many numbers match the filters. null: the server did not say. */
  total: number | null;
  page: number | null;
  limit: number | null;
  tabs: StockTab[];
  /** Whether this server says which numbers are fax lines. null: no rows to tell by. */
  saysFaxLines: boolean | null;
}

export const readStockList = (body: unknown): StockList | null => {
  const answer = answerWith(body, ["rows"]);
  if (!answer || !Array.isArray(answer.rows)) return null;
  const raw = answer.rows as unknown[];
  return {
    rows: raw.map(stockRow),
    total: knownNumber(answer.count) ?? knownNumber(answer.total),
    page: knownNumber(answer.page),
    limit: knownNumber(answer.limit),
    tabs: stockTabs(answer.states),
    saysFaxLines: raw.length
      ? raw.some((row) => Boolean(row) && typeof row === "object" && Object.prototype.hasOwnProperty.call(row, "is_fax_line"))
      : null,
  };
};

/* ---- the levels answer ----------------------------------------------------- */

export interface StockLevel {
  key: string;
  /** "NY" / "Toll-free" / "Region not recorded". */
  region: string;
  regionValue: string;
  type: string;
  typeValue: string;
  country: string | null;
  inUse: number | null;
  notInUse: number | null;
  expired: number | null;
  released: number | null;
  /** Part of "not in use": held in a checkout now. */
  held: number | null;
  /** The carrier order did not complete. */
  failed: number | null;
  total: number | null;
}

export interface StockLevels {
  levels: StockLevel[];
  /** Each total is null when no level carried that count - never a made-up 0. */
  totals: { inUse: number | null; notInUse: number | null; expired: number | null; released: number | null; held: number | null; failed: number | null; monthly: number | null };
  /** The region filter's choices: the server's own region values. */
  regions: { value: string; label: string }[];
  /** The type filter's choices: the server's own type words. */
  types: { value: string; label: string }[];
  /** Local regions with nothing left to hand out. */
  runDry: string[];
}

const sumOf = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};

export const readStockLevels = (body: unknown): StockLevels | null => {
  let list: unknown[] | null = null;
  const queue: unknown[] = [body];
  for (let depth = 0; queue.length && depth < 8; depth += 1) {
    const next = queue.shift();
    if (Array.isArray(next)) {
      list = next;
      break;
    }
    if (next && typeof next === "object") {
      const candidate = next as Record<string, unknown>;
      queue.push(candidate.result, candidate.data);
    }
  }
  if (!list) return null;

  const monthly: (number | null)[] = [];
  const levels: StockLevel[] = list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((entry, index) => {
      const regionValue = knownText(entry.region) ?? "";
      const type = typeWords(entry.did_type);
      monthly.push(knownNumber(entry.monthly_cost));
      return {
        key: `${knownText(entry.country) ?? ""}-${knownText(entry.did_type) ?? ""}-${regionValue}-${index}`,
        region: regionValue === "national" ? "National" : regionValue || "Region not recorded",
        regionValue,
        type,
        typeValue: knownText(entry.did_type) ?? "",
        country: knownText(entry.country),
        inUse: knownNumber(entry.assigned) ?? knownNumber(entry.sold),
        notInUse: knownNumber(entry.free),
        expired: knownNumber(entry.expired),
        released: knownNumber(entry.released),
        held: knownNumber(entry.held),
        failed: knownNumber(entry.failed),
        total: knownNumber(entry.total),
      };
    });

  const seen = new Set<string>();
  const regions: { value: string; label: string }[] = [];
  levels.forEach((level) => {
    if (seen.has(level.regionValue)) return;
    seen.add(level.regionValue);
    regions.push({ value: level.regionValue, label: level.region });
  });
  regions.sort((a, b) => a.label.localeCompare(b.label));

  const types: { value: string; label: string }[] = [];
  levels.forEach((level) => {
    if (!level.typeValue || types.some((type) => type.value === level.typeValue)) return;
    types.push({ value: level.typeValue, label: level.type });
  });
  types.sort((a, b) => a.label.localeCompare(b.label));

  return {
    levels,
    totals: {
      inUse: sumOf(levels.map((level) => level.inUse)),
      notInUse: sumOf(levels.map((level) => level.notInUse)),
      expired: sumOf(levels.map((level) => level.expired)),
      released: sumOf(levels.map((level) => level.released)),
      held: sumOf(levels.map((level) => level.held)),
      failed: sumOf(levels.map((level) => level.failed)),
      monthly: sumOf(monthly),
    },
    regions,
    types,
    runDry: levels.filter((level) => level.notInUse === 0 && (level.inUse ?? 0) > 0).map((level) => `${level.region} (${level.type.toLowerCase()})`),
  };
};

/* ---- what the list is asked for --------------------------------------------- */

export interface InventoryListFilters {
  /** The server's own state word, as its `states` counts name it; "" for all. */
  status: string;
  /** null: any region. "" is a real choice: numbers with no region recorded. */
  region: string | null;
  type: string;
  search: string;
  page: number;
  limit: number;
}

/** The query the list is asked with. Empty filters are left out, not sent empty. */
export const inventoryListParams = (filters: InventoryListFilters): Record<string, string | number> => {
  const params: Record<string, string | number> = { page: filters.page, limit: filters.limit };
  if (filters.status) params.status = filters.status;
  if (filters.region !== null) params.region_name = filters.region;
  if (filters.type) params.type = filters.type;
  if (filters.search) params.search = filters.search;
  return params;
};

/* ---- how the list is laid out ------------------------------------------------- */

/* By the width of the table's own box. Seven columns need 950 px; in a box
   narrower than that the last of them - where the number is, what it costs
   and the link to its company - were off the right edge. So below it the same
   things are folded into four columns, two to a cell. */
export type StockLayout = "full" | "folded";

export const STOCK_FULL_FROM = 952;

export const stockLayoutFor = (boxWidth: number | null): StockLayout =>
  boxWidth !== null && Number.isFinite(boxWidth) && boxWidth < STOCK_FULL_FROM ? "folded" : "full";

/** Whether a number is a fax line, in words, for a cell that carries it beside something else. */
export const faxLineWords = (described: Pick<StockDescription, "faxLine" | "faxLineSaid">): string =>
  described.faxLine === true
    ? "fax line"
    : described.faxLine === false
      ? "not a fax line"
      : described.faxLineSaid
        ? "fax line not read"
        : "fax line not said";
