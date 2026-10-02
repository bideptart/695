/* What every screen of the back office says about one plan.
 *
 * The Plans list, the Pricing page view, the plan picker (in the Add-ons form
 * and in a company's plan change) and the plan form all describe a plan with
 * the same words, because they all get them from here: Active or Deactivated,
 * on the pricing page or not and why not, the product line in words, what it
 * costs by the month and by the year, whether it has a fax rate card, how many
 * companies are on it and how it sells each add-on.
 *
 * Three rules, and they are the provider's standing ones:
 *
 *   NOT ONE FIGURE IS DECIDED HERE. A price, a seat ceiling, a count is the
 *   row's own, as the server sent it. This file holds no price, no allowance
 *   and no limit, and it never fills one in.
 *
 *   "NOT SET" IS SAID IN WORDS, never as 0. A plan with no monthly price reads
 *   "not set"; a plan whose price really is 0 reads "Free". A figure the
 *   server did not send is told apart from one it sent as null: the first is
 *   an older server (the screen leaves the column out), the second is the
 *   server saying it could not work it out ("not known").
 *
 *   WHAT IS SAID HERE IS WHAT THE TENANT WILL SEE. The price printed is the
 *   one the till takes (`discount_enabled ? discount_price : original_price`,
 *   the same rule as the public page's priceView), the product lines carry the
 *   portal's own names, and an add-on's cell is worded the way the portal's
 *   plan comparison words it.
 *
 * Fields the admin API adds (docs/BACK-OFFICE-PLANS.md) are used when a row
 * carries them and their absence is reported, not papered over:
 *   on_pricing_page { shown, reason }   else derived from status and
 *                                       show_on_pricing, and marked as derived
 *   companies_count, companies_active_count
 *   addons [{ id, name, per, state, price, setup_fee, purchasable, reason,
 *             override, override_price }]
 *
 * No React and no I/O. Proved by tests/plan-state-test.cjs.
 */

/* ---- small readers ---------------------------------------------------------- */

const words = (value: unknown): string => String(value ?? "").trim();

/** An id, exactly as the server gave it. A PLAN ID IS AN OPAQUE KEY, not a
    GUID: live plans carry seeded ids that are GUID-shaped with letters outside
    hex. So an id is never validated, parsed, trimmed or re-cased here - it is
    kept and compared as the very string that arrived, and sent back as that. */
export const idOf = (value: unknown): string => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));

/** A number that was really given: not null, not "", not a boolean, finite. */
export const givenNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** A TINYINT, a boolean or a string, depending on the driver and the path. */
export const isOn = (value: unknown): boolean =>
  value === true || value === 1 || ["1", "Y", "YES", "TRUE"].includes(words(value).toUpperCase());

const isExplicitlyOff = (value: unknown): boolean =>
  value === false || value === 0 || ["0", "N", "NO", "FALSE"].includes(words(value).toUpperCase());

/** "$1,234.50" - always at least two decimals: an administrator is reading a
    price list. Up to four are printed when the figure has them (the price
    columns hold four), so a price is never shown rounded to something it is
    not. */
export const money = (amount: number): string =>
  `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

export const NOT_SET = "not set";
export const NOT_KNOWN = "not known";

/* ---- product lines ---------------------------------------------------------- */

export type ProductLineKey = "BUSINESS" | "SELL" | "CX" | "SUPPORT" | "AI";

export interface ProductLine {
  key: ProductLineKey;
  /* The tenant portal's own name for the line (src/lib/pricing-cards.ts). */
  label: string;
  /* What the PUBLIC portal does with this line whatever the back office sets.
     It is the portal's own decision, said here in words; it is not a field of
     the plan and not the server's `on_pricing_page`. */
  publicNote: string | null;
}

/* The five values of `plans.product_line`, in the order the tenant portal
   walks them. CX is the Support ladder; SUPPORT is the older Contact centre
   ladder, which companies are still on and still renew on. They are two lines,
   and a plan must never move from one to the other by being opened and saved. */
export const PRODUCT_LINES: readonly ProductLine[] = [
  { key: "BUSINESS", label: "Business phone", publicNote: null },
  { key: "SELL", label: "Sell", publicNote: null },
  { key: "CX", label: "Support", publicNote: null },
  {
    key: "SUPPORT",
    label: "Contact centre",
    publicNote: "The public portal has no tab for the Contact centre line, so it never shows a plan on this line - whatever is set here.",
  },
  {
    key: "AI",
    label: "AI agents",
    publicNote: "The public portal never prints a price on the AI agents line: its cards say the plan is priced on a quote.",
  },
];

const LINE_BY_KEY: Record<string, ProductLine> = Object.fromEntries(PRODUCT_LINES.map((line) => [line.key, line]));

export const isProductLineKey = (value: unknown): value is ProductLineKey => words(value).toUpperCase() in LINE_BY_KEY;

export interface PlanLine {
  /* The row's own value, upper-cased; BUSINESS when the row has none (the
     column's default, and what every plan older than the column is). */
  key: string;
  label: string;
  /* False when the row carries a value this file does not know. It is shown
     as it came, never renamed to a line it is not. */
  known: boolean;
  publicNote: string | null;
}

export const lineOf = (row: unknown): PlanLine => {
  const raw = words((row as { product_line?: unknown } | null | undefined)?.product_line).toUpperCase();
  if (!raw) return { key: "BUSINESS", label: LINE_BY_KEY.BUSINESS.label, known: true, publicNote: null };
  const line = LINE_BY_KEY[raw];
  if (line) return { key: line.key, label: line.label, known: true, publicNote: line.publicNote };
  return { key: raw, label: `Unknown line (${raw})`, known: false, publicNote: null };
};

export const lineLabel = (value: unknown): string => lineOf({ product_line: value }).label;

/** A product line in words, for a screen that shows one field of a record:
    the tenant portal's name for it; the value as it was sent when this file
    has no name for it; null when there is no value at all. (`lineOf` is the
    same vocabulary for a whole plan row, where a row with no line is on the
    column's default.) */
export const productLineWords = (value: unknown): string | null => {
  const raw = words(value);
  if (!raw) return null;
  return LINE_BY_KEY[raw.toUpperCase()]?.label ?? raw;
};

/* ---- how it is charged ------------------------------------------------------- */

export type BillingModel = "PER_SEAT" | "POOL" | "QUOTE";

export const billingModelOf = (row: unknown): BillingModel => {
  const raw = words((row as { billing_model?: unknown } | null | undefined)?.billing_model).toUpperCase();
  return raw === "POOL" || raw === "QUOTE" ? raw : "PER_SEAT";
};

export const BILLING_MODEL_WORDS: Record<BillingModel, string> = {
  PER_SEAT: "Per seat",
  POOL: "Conversation pool",
  QUOTE: "Quoted",
};

/* ---- prices ------------------------------------------------------------------ */

export type PriceFigure =
  /* `amount` is what is charged; `list` the undiscounted price when a
     discount is switched on, else null. */
  | { kind: "price"; amount: number; list: number | null; text: string }
  | { kind: "free"; text: string }
  /* A quoted plan publishes no price, whatever its cost rows still hold. */
  | { kind: "quote"; text: string }
  | { kind: "not-set"; text: string }
  /* A conversation pool is bought a month at a time. */
  | { kind: "not-offered"; text: string };

interface CostRow {
  type?: unknown;
  original_price?: unknown;
  discount_price?: unknown;
  discount_enabled?: unknown;
}

const costRows = (row: unknown): CostRow[] => {
  let cost = (row as { cost?: unknown } | null | undefined)?.cost;
  /* The column is JSON and arrives parsed or as text, depending on the path. */
  if (typeof cost === "string") {
    try {
      cost = JSON.parse(cost);
    } catch {
      return [];
    }
  }
  return Array.isArray(cost) ? (cost as CostRow[]).filter((entry) => entry && typeof entry === "object") : [];
};

/* What one cycle's row charges: the discounted price when a discount is
   switched on and is above zero, else the list price - the rule the server's
   getPlanCost applies to every row, and the public page's priceView with it. */
const charged = (rows: CostRow[], type: string): { amount: number | null; list: number | null } => {
  const row = rows.find((entry) => words(entry.type).toUpperCase() === type);
  if (!row) return { amount: null, list: null };
  const list = givenNumber(row.original_price);
  const discounted = row.discount_enabled === true || isOn(row.discount_enabled) ? givenNumber(row.discount_price) : null;
  if (discounted !== null && discounted > 0) return { amount: discounted, list: list !== null && list > discounted ? list : null };
  return { amount: list, list: null };
};

export const priceOf = (row: unknown, cycle: "MONTHLY" | "YEARLY"): PriceFigure => {
  const model = billingModelOf(row);
  if (model === "QUOTE") return { kind: "quote", text: "Quoted" };
  if (model === "POOL" && cycle === "YEARLY") return { kind: "not-offered", text: "Monthly only" };
  const rows = costRows(row);
  const month = charged(rows, "MONTHLY");
  const figure = cycle === "MONTHLY" ? month : charged(rows, "YEARLY");
  if (figure.amount === null || figure.amount < 0) return { kind: "not-set", text: NOT_SET };
  if (figure.amount === 0) {
    /* $0 by the month is a free plan (the form says so beside the field). A
       year at $0 beside a paid month is a year nobody priced. */
    if (cycle === "MONTHLY" || month.amount === 0) return { kind: "free", text: "Free" };
    return { kind: "not-set", text: NOT_SET };
  }
  return { kind: "price", amount: figure.amount, list: figure.list, text: money(figure.amount) };
};

/* The billing cycles a company can be on, by their length in months - the
   server's own table (getPlanLabel, and the renewal job's DURATION_TYPE).

   ONE VOCABULARY, AND IT IS THE TENANT PORTAL'S. These labels are the ones
   the portal shows a customer (its CYCLE_LABELS in src/lib/get-started-flow,
   and the Monthly / Annual switch on the pricing page): Monthly, Every 3
   months, Every 6 months, Annual - not "Yearly", "Quarterly" or
   "Six-monthly", which this back office used to say in different places.
   Every screen of the back office words a cycle through `cycleWords` (or
   `cycleOf`), as it words a product line through `PRODUCT_LINES`. */
export const CYCLES: readonly { months: number; type: string; label: string; per: string }[] = [
  { months: 1, type: "MONTHLY", label: "Monthly", per: "a month" },
  { months: 3, type: "QUARTERLY", label: "Every 3 months", per: "3 months" },
  { months: 6, type: "SIX_MONTH", label: "Every 6 months", per: "6 months" },
  { months: 12, type: "YEARLY", label: "Annual", per: "a year" },
];

/** A billing cycle in words, from its length in months: "Monthly", "Every 3
    months", "Every 6 months", "Annual"; another whole number of months as
    "Every N months"; null when there is no length to word. */
export const cycleWords = (months: unknown): string | null => {
  const length = givenNumber(months);
  if (length === null || length <= 0 || !Number.isInteger(length)) return null;
  return CYCLES.find((cycle) => cycle.months === length)?.label ?? `Every ${length} months`;
};

export const cycleOf = (months: unknown): { months: number; type: string; label: string; per: string } | null =>
  CYCLES.find((cycle) => cycle.months === givenNumber(months)) ?? null;

/** What a plan charges for one whole cycle of the given length - the row the
    server snapshots when the back office moves a company onto the plan
    (CommonHelper.planPricing). "not set" when the plan has no such row. */
export const priceForCycle = (row: unknown, months: unknown): PriceFigure => {
  if (billingModelOf(row) === "QUOTE") return { kind: "quote", text: "Quoted" };
  const cycle = cycleOf(months);
  if (!cycle) return { kind: "not-set", text: NOT_SET };
  const figure = charged(costRows(row), cycle.type);
  if (figure.amount === null || figure.amount < 0) return { kind: "not-set", text: NOT_SET };
  if (figure.amount === 0) return charged(costRows(row), "MONTHLY").amount === 0 ? { kind: "free", text: "Free" } : { kind: "not-set", text: NOT_SET };
  return { kind: "price", amount: figure.amount, list: figure.list, text: money(figure.amount) };
};

export interface CyclePrices {
  label: string;
  /* The undiscounted price of the cycle, or null when it has none: no row, an
     empty row, or a row that holds 0 - which is a cycle nobody priced (or a
     free plan), never a list price of $0.00. */
  list: number | null;
  /* The list price as it is printed: a figure, "Free", or "not set". */
  listText: string;
  /* The discounted price, when a discount is switched on and above zero. */
  discounted: number | null;
  /* What a company is charged for the cycle. */
  charged: PriceFigure;
}

/** Every billing cycle's prices, for the dialog that shows them all. */
export const cyclePricesOf = (row: unknown): CyclePrices[] => {
  const rows = costRows(row);
  return CYCLES.map((cycle) => {
    const entry = rows.find((candidate) => words(candidate.type).toUpperCase() === cycle.type);
    const stored = entry ? givenNumber(entry.original_price) : null;
    const list = stored !== null && stored > 0 ? stored : null;
    const discount = entry && (entry.discount_enabled === true || isOn(entry.discount_enabled)) ? givenNumber(entry.discount_price) : null;
    const figure = priceForCycle(row, cycle.months);
    return { label: cycle.label, list, listText: list !== null ? money(list) : figure.kind === "free" ? "Free" : NOT_SET, discounted: discount !== null && discount > 0 ? discount : null, charged: figure };
  });
};

/** What the price is charged against, in words, for a price that is one. */
export const priceUnit = (row: unknown, cycle: "MONTHLY" | "YEARLY"): string => {
  const per = cycle === "MONTHLY" ? "a month" : "a year";
  return billingModelOf(row) === "POOL" ? `for the pool, ${per}` : `a seat, ${per}`;
};

/* ---- the pricing page -------------------------------------------------------- */

export type PricingReason = "deactivated" | "hidden" | "no price";

export const PRICING_REASON_WORDS: Record<PricingReason, string> = {
  deactivated: "the plan is deactivated",
  hidden: '"Show on the pricing page" is off',
  "no price": "it has no price the page could print",
};

/* The server can say a plan IS shown and has no price: the public page then
   prints "Let's talk" on its card in place of a figure. */
export const SHOWN_WITHOUT_A_PRICE = "It has no price the page can print, so its card says \"Let's talk\" in place of a figure.";
export const ON_PRICING_PAGE = "On the pricing page";
export const NOT_ON_PRICING_PAGE = "Not shown";
export const PRICING_DERIVED_NOTE =
  "Worked out here from the plan's own status and its \"Show on the pricing page\" setting - the server did not say. A plan with no price is not caught this way.";

export interface PricingPageState {
  shown: boolean;
  label: string;
  /* Why it is not shown - or, beside `shown: true`, "no price": it is on the
     page and its card carries no figure. Null when nothing is the matter, or
     when it is not shown and nobody said why. */
  reason: PricingReason | null;
  /* The reason in words, for a plan that is not shown. A reason this file
     does not know is given as the server wrote it. Null when there is none. */
  why: string | null;
  /* For a plan that IS shown: what is nevertheless worth saying about it. */
  shownNote: string | null;
  /* "server": the row's own `on_pricing_page`. "derived": worked out here. */
  source: "server" | "derived";
  note: string | null;
}

const activeOf = (row: unknown): boolean => {
  const status = words((row as { status?: unknown } | null | undefined)?.status).toUpperCase();
  /* A row with no status at all is not a deactivated one: the server reads a
     blank as 'A' (CompanyOpsController), and so does the plan form. */
  return status === "" || status === "A";
};

export const pricingPageOf = (row: unknown): PricingPageState => {
  const said = (row as { on_pricing_page?: unknown } | null | undefined)?.on_pricing_page;
  if (said && typeof said === "object" && typeof (said as { shown?: unknown }).shown === "boolean") {
    const shown = (said as { shown: boolean }).shown;
    const raw = words((said as { reason?: unknown }).reason);
    const reason = (["deactivated", "hidden", "no price"] as PricingReason[]).find((known) => known === raw.toLowerCase()) ?? null;
    const shownWithoutPrice = shown && reason === "no price";
    return {
      shown,
      label: shown ? ON_PRICING_PAGE : NOT_ON_PRICING_PAGE,
      reason: shown ? (shownWithoutPrice ? "no price" : null) : reason,
      why: shown ? null : reason ? PRICING_REASON_WORDS[reason] : raw || null,
      shownNote: shownWithoutPrice ? SHOWN_WITHOUT_A_PRICE : null,
      source: "server",
      note: null,
    };
  }
  let reason: PricingReason | null = null;
  if (!activeOf(row)) reason = "deactivated";
  else if (isExplicitlyOff((row as { show_on_pricing?: unknown } | null | undefined)?.show_on_pricing)) reason = "hidden";
  return {
    shown: reason === null,
    label: reason === null ? ON_PRICING_PAGE : NOT_ON_PRICING_PAGE,
    reason,
    why: reason ? PRICING_REASON_WORDS[reason] : null,
    shownNote: null,
    source: "derived",
    note: PRICING_DERIVED_NOTE,
  };
};

/* ---- seats, companies, fax ---------------------------------------------------- */

/* The records store "unlimited" as 0 (the form's tick) or a very large number. */
const UNLIMITED_FROM = 999999;

export const seatsOf = (row: unknown): { text: string; cap: number | null; set: boolean } => {
  const model = billingModelOf(row);
  if (model !== "PER_SEAT") return { text: "Not counted", cap: null, set: true };
  const seats = givenNumber((row as { licenses?: unknown } | null | undefined)?.licenses);
  if (seats === null) return { text: NOT_SET, cap: null, set: false };
  const least = givenNumber((row as { min_seats?: unknown } | null | undefined)?.min_seats);
  const from = least !== null && least > 1 ? `, at least ${least.toLocaleString("en-US")}` : "";
  if (seats <= 0 || seats >= UNLIMITED_FROM) return { text: `Unlimited${from}`, cap: null, set: true };
  return { text: `Up to ${seats.toLocaleString("en-US")}${from}`, cap: seats, set: true };
};

export interface CompaniesOnPlan {
  /* False: the row has no `companies_count` at all - a server without the
     addition. The screens then leave the figure out rather than print one. */
  sent: boolean;
  total: number | null;
  active: number | null;
  text: string;
}

export const companiesOf = (row: unknown): CompaniesOnPlan => {
  const source = (row ?? {}) as { companies_count?: unknown; companies_active_count?: unknown };
  if (!("companies_count" in source)) return { sent: false, total: null, active: null, text: "" };
  const count = (value: unknown): number | null => {
    const parsed = givenNumber(value);
    return parsed !== null && parsed >= 0 && Number.isInteger(parsed) ? parsed : null;
  };
  const total = count(source.companies_count);
  const active = count(source.companies_active_count);
  if (total === null) return { sent: true, total: null, active, text: NOT_KNOWN };
  if (total === 0) return { sent: true, total, active, text: "No company" };
  const noun = total === 1 ? "company" : "companies";
  return { sent: true, total, active, text: active === null ? `${total} ${noun}` : `${total} ${noun}, ${active} active` };
};

export const HAS_FAX_RATES = "Fax rate card";
export const NO_FAX_RATES = "No fax rate card";
/* On the fax add-on's own rows. A plan with no fax rate card has nothing to
   price a page by: the server refuses a send from it and sells it no licence. */
export const CANNOT_SEND_FAX = "Cannot send fax";
export const CANNOT_SEND_FAX_WHY =
  "This plan has no fax rate card, so there is nothing to price a page by: a company on it is sold no fax licence and cannot send a fax, whatever is chosen here.";

/* ---- how the plan sells each add-on -------------------------------------------- */

export type AddonState = "INCLUDED" | "ADD_ON" | "NOT_AVAILABLE";
const ADDON_STATES: AddonState[] = ["INCLUDED", "ADD_ON", "NOT_AVAILABLE"];

export interface PlanAddon {
  id: string;
  name: string;
  per: string;
  state: AddonState;
  /* On this plan, per unit per month. Null: not set. */
  price: number | null;
  setupFee: number | null;
  purchasable: boolean;
  reason: string | null;
  /* The stored setting for this plan, or null when there is none - which is
     "sold at the add-on's own price" by default, not "set to Add-on". Left
     undefined when the row does not say (the public list's cell has no such
     field). */
  override: AddonState | null | undefined;
  overridePrice: number | null;
}

/** The add-ons a plan row carries: a list, null when the server sent `null`
    (it could not read its add-on tables), undefined when the row has no
    `addons` at all (a server without the addition). */
export const readPlanAddons = (row: unknown): PlanAddon[] | null | undefined => {
  const source = (row ?? {}) as { addons?: unknown };
  if (!("addons" in source) || source.addons === undefined) return undefined;
  if (!Array.isArray(source.addons)) return null;
  const seen = new Set<string>();
  const out: PlanAddon[] = [];
  for (const raw of source.addons as Record<string, unknown>[]) {
    const id = words(raw?.id ?? raw?.addon_key).toLowerCase();
    const name = words(raw?.name);
    const state = words(raw?.state).toUpperCase() as AddonState;
    if (!id || !name || !ADDON_STATES.includes(state) || seen.has(id)) continue;
    seen.add(id);
    const figure = (value: unknown): number | null => {
      const parsed = givenNumber(value);
      return parsed !== null && parsed >= 0 ? parsed : null;
    };
    const stored = words(raw?.override).toUpperCase() as AddonState;
    out.push({
      id,
      name,
      per: words(raw?.per),
      state,
      price: figure(raw?.price),
      setupFee: figure(raw?.setup_fee),
      purchasable: !(raw?.purchasable === false || raw?.purchasable === 0 || raw?.purchasable === "0"),
      reason: words(raw?.reason) || null,
      override: !("override" in (raw ?? {})) ? undefined : ADDON_STATES.includes(stored) ? stored : null,
      overridePrice: figure(raw?.override_price),
    });
  }
  return out;
};

/* The words of one add-on's cell: the tenant portal's own (src/lib/
   plan-addons.ts), so the administrator reads what the company will read. */
export const ADDON_INCLUDED = "Included";
export const ADDON_PRICE_NOT_SET = "Price not set";
export const ADDON_SOLD_SEPARATELY = "Sold separately";
export const ADDON_NOT_SOLD = "Not sold on this plan";

export interface PlanAddonCell {
  id: string;
  name: string;
  kind: "included" | "price" | "not-set" | "sold-separately" | "not-sold";
  text: string;
  /* The one-off fee, in words, when one is set. */
  fee: string | null;
  /* What is stored for this plan, in words; null when the row does not say. */
  setting: string | null;
  reason: string | null;
}

const addonSetting = (addon: PlanAddon): string | null => {
  if (addon.override === undefined) return null;
  if (addon.override === null) return "No setting for this plan: sold at the add-on's own price.";
  if (addon.override === "INCLUDED") return "Set to Included.";
  if (addon.override === "NOT_AVAILABLE") return "Set to Not sold.";
  return addon.overridePrice !== null ? `Set to Add-on, at this plan's own price of ${money(addon.overridePrice)}.` : "Set to Add-on, at the add-on's own price.";
};

export const planAddonCell = (addon: PlanAddon): PlanAddonCell => {
  const base = { id: addon.id, name: addon.name, setting: addonSetting(addon), reason: addon.reason };
  /* The state is asked first: a NOT_AVAILABLE entry still carries the
     catalogue's price, and that is not a price on this plan. */
  if (addon.state === "NOT_AVAILABLE") return { ...base, kind: "not-sold", text: ADDON_NOT_SOLD, fee: null };
  if (addon.state === "INCLUDED") return { ...base, kind: "included", text: ADDON_INCLUDED, fee: null };
  if (!addon.purchasable) return { ...base, kind: "sold-separately", text: ADDON_SOLD_SEPARATELY, fee: null };
  /* A price of 0 on something sold is an unset price, not a free one: free is
     said with Included. */
  if (addon.price === null || !(addon.price > 0)) return { ...base, kind: "not-set", text: ADDON_PRICE_NOT_SET, fee: null };
  return {
    ...base,
    kind: "price",
    text: addon.per ? `${money(addon.price)} a ${addon.per} a month` : `${money(addon.price)} a month`,
    fee: addon.setupFee !== null && addon.setupFee > 0 ? `plus ${money(addon.setupFee)} once` : null,
  };
};

export interface PlanAddonsSummary {
  /* "sent": a list. "unread": the server sent null. "absent": no field. */
  status: "sent" | "unread" | "absent";
  included: number;
  ownPrice: number;
  cataloguePrice: number;
  notSold: number;
  /* One line: "2 included, 1 own price, 1 not sold". Empty when absent. */
  text: string;
  /* Shorter, for a row of a list: "2 included · 1 sold · 1 not sold" - sold
     at whichever price; `text` says which. */
  short: string;
  cells: PlanAddonCell[];
}

export const ADDONS_UNREAD = "The server could not read this plan's add-ons.";
export const ADDONS_NONE = "No add-on is on sale";
/* The same, for a row of a list that has one line to say it in. */
export const ADDONS_UNREAD_SHORT = "Add-ons could not be read";

export const addonsOf = (row: unknown): PlanAddonsSummary => {
  const list = readPlanAddons(row);
  const empty = { included: 0, ownPrice: 0, cataloguePrice: 0, notSold: 0, cells: [] as PlanAddonCell[] };
  if (list === undefined) return { status: "absent", ...empty, text: "", short: "" };
  if (list === null) return { status: "unread", ...empty, text: ADDONS_UNREAD, short: ADDONS_UNREAD_SHORT };
  let included = 0;
  let ownPrice = 0;
  let cataloguePrice = 0;
  let notSold = 0;
  for (const addon of list) {
    if (addon.state === "INCLUDED") included += 1;
    else if (addon.state === "NOT_AVAILABLE") notSold += 1;
    else if (addon.override === "ADD_ON" && addon.overridePrice !== null) ownPrice += 1;
    else cataloguePrice += 1;
  }
  const parts = [
    included ? `${included} included` : "",
    ownPrice ? `${ownPrice} own price` : "",
    cataloguePrice ? `${cataloguePrice} at the add-on's price` : "",
    notSold ? `${notSold} not sold` : "",
  ].filter(Boolean);
  return {
    status: "sent",
    included,
    ownPrice,
    cataloguePrice,
    notSold,
    text: parts.length ? parts.join(", ") : ADDONS_NONE,
    short: parts.length ? [included ? `${included} included` : "", ownPrice + cataloguePrice ? `${ownPrice + cataloguePrice} sold` : "", notSold ? `${notSold} not sold` : ""].filter(Boolean).join(" · ") : ADDONS_NONE,
    cells: list.map(planAddonCell),
  };
};

/* ---- the whole of it ----------------------------------------------------------- */

export interface PlanState {
  uuid: string;
  name: string;
  tier: string;
  /* Name and rung in one line, without saying the same word twice. */
  title: string;
  active: boolean;
  statusLabel: "Active" | "Deactivated";
  line: PlanLine;
  pricing: PricingPageState;
  model: BillingModel;
  modelLabel: string;
  monthly: PriceFigure;
  annual: PriceFigure;
  seats: { text: string; cap: number | null; set: boolean };
  companies: CompaniesOnPlan;
  hasFaxRates: boolean;
  faxLabel: string;
  addons: PlanAddonsSummary;
  trialDays: number | null;
  salesLed: boolean;
  popular: boolean;
  /* A plan the platform ships with: the list offers neither Edit nor Delete. */
  isDefault: boolean;
  tierRank: number;
  sortOrder: number;
  /* The row itself, for the screens that open it. */
  row: Record<string, unknown>;
}

export const planState = (input: unknown): PlanState => {
  const row = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const name = words(row.plan_name);
  const tier = words(row.tier);
  const active = activeOf(row);
  const model = billingModelOf(row);
  const hasFaxRates = words(row.fax_rate_card_uuid) !== "";
  const trialPeriod = givenNumber(row.trial_period);
  const trialDays = trialPeriod !== null && trialPeriod > 0 ? trialPeriod : null;
  const rank = givenNumber(row.tier_rank);
  const order = givenNumber(row.sort_order);
  const lowerName = name.toLowerCase();
  const lowerTier = tier.toLowerCase();
  return {
    uuid: idOf(row.uuid),
    name: name || "Unnamed plan",
    tier,
    title: !tier || lowerName === lowerTier || lowerName.endsWith(` ${lowerTier}`) ? name || "Unnamed plan" : `${name || "Unnamed plan"} · ${tier}`,
    active,
    statusLabel: active ? "Active" : "Deactivated",
    line: lineOf(row),
    pricing: pricingPageOf(row),
    model,
    modelLabel: BILLING_MODEL_WORDS[model],
    monthly: priceOf(row, "MONTHLY"),
    annual: priceOf(row, "YEARLY"),
    seats: seatsOf(row),
    companies: companiesOf(row),
    hasFaxRates,
    faxLabel: hasFaxRates ? HAS_FAX_RATES : NO_FAX_RATES,
    addons: addonsOf(row),
    trialDays,
    salesLed: isOn(row.sales_led),
    popular: isOn(row.is_popular),
    isDefault: isOn(row.is_default),
    tierRank: rank !== null ? rank : 0,
    sortOrder: order !== null && order > 0 ? order : 0,
    row,
  };
};

/* ---- finding plans ------------------------------------------------------------- */

export interface PlanFilters {
  search: string;
  status: "all" | "active" | "deactivated";
  pricing: "all" | "shown" | "not-shown";
  /* A product line's key, or "all". */
  line: string;
  fax: "all" | "with" | "without";
}

export const NO_FILTERS: PlanFilters = { search: "", status: "all", pricing: "all", line: "all", fax: "all" };

export const matchesSearch = (plan: PlanState, search: string): boolean => {
  const asked = words(search).toLowerCase();
  if (!asked) return true;
  return [plan.name, plan.tier, plan.line.label].some((text) => text.toLowerCase().includes(asked));
};

export const matchesFilters = (plan: PlanState, filters: PlanFilters): boolean => {
  if (!matchesSearch(plan, filters.search)) return false;
  if (filters.status === "active" && !plan.active) return false;
  if (filters.status === "deactivated" && plan.active) return false;
  if (filters.pricing === "shown" && !plan.pricing.shown) return false;
  if (filters.pricing === "not-shown" && plan.pricing.shown) return false;
  if (filters.line !== "all" && plan.line.key !== filters.line) return false;
  if (filters.fax === "with" && !plan.hasFaxRates) return false;
  if (filters.fax === "without" && plan.hasFaxRates) return false;
  return true;
};

export const filtersAreSet = (filters: PlanFilters): boolean =>
  words(filters.search) !== "" || filters.status !== "all" || filters.pricing !== "all" || filters.line !== "all" || filters.fax !== "all";

export interface PlanTotals {
  all: number;
  active: number;
  deactivated: number;
  shown: number;
}

export const totalsOf = (plans: PlanState[]): PlanTotals => ({
  all: plans.length,
  active: plans.filter((plan) => plan.active).length,
  deactivated: plans.filter((plan) => !plan.active).length,
  shown: plans.filter((plan) => plan.pricing.shown).length,
});

/* ---- order ---------------------------------------------------------------------- */

const lineIndex = (key: string): number => {
  const index = PRODUCT_LINES.findIndex((line) => line.key === key);
  return index === -1 ? PRODUCT_LINES.length : index;
};

const priceKey = (plan: PlanState): number => {
  if (plan.monthly.kind === "free") return 0;
  if (plan.monthly.kind === "price") return plan.monthly.amount;
  return Number.POSITIVE_INFINITY;
};

/* The public page's own order (orderPlans in the portal's pricing-cards.ts):
   the product line, then the rung inside it, then the provider's position - a
   plan with no position (0) after the positioned ones - then the price, a plan
   with no usable price last. The name settles what is left, so the order never
   depends on the order the server happened to answer in. */
export const byPricingOrder = (a: PlanState, b: PlanState): number => {
  const la = lineIndex(a.line.key);
  const lb = lineIndex(b.line.key);
  if (la !== lb) return la - lb;
  if (a.tierRank !== b.tierRank) return a.tierRank - b.tierRank;
  if (a.sortOrder !== b.sortOrder) {
    if (a.sortOrder === 0) return 1;
    if (b.sortOrder === 0) return -1;
    return a.sortOrder - b.sortOrder;
  }
  const pa = priceKey(a);
  const pb = priceKey(b);
  if (pa !== pb) return pa < pb ? -1 : 1;
  return a.name.localeCompare(b.name);
};

export interface LineGroup {
  line: PlanLine;
  plans: PlanState[];
}

/** Plans grouped by product line, lines in the portal's order (a line this
    file does not know comes last), plans in the pricing page's order. */
export const groupByLine = (plans: PlanState[]): LineGroup[] => {
  const groups = new Map<string, LineGroup>();
  for (const plan of [...plans].sort(byPricingOrder)) {
    const group = groups.get(plan.line.key) ?? { line: plan.line, plans: [] };
    group.plans.push(plan);
    groups.set(plan.line.key, group);
  }
  return [...groups.values()].sort((a, b) => lineIndex(a.line.key) - lineIndex(b.line.key) || a.line.key.localeCompare(b.line.key));
};

export interface PricingPageLine {
  line: PlanLine;
  /* In the order the public page lays its cards out. */
  shown: PlanState[];
  /* Hidden, deactivated or without a price: listed underneath, as such. */
  notShown: PlanState[];
  /* Two shown plans on the same rung of this line sit on top of each other on
     the page. One sentence per rung that has more than one. */
  clashes: string[];
}

export const pricingPageLayout = (plans: PlanState[]): PricingPageLine[] =>
  groupByLine(plans).map(({ line, plans: inLine }) => {
    const shown = inLine.filter((plan) => plan.pricing.shown);
    const byRung = new Map<number, PlanState[]>();
    for (const plan of shown) byRung.set(plan.tierRank, [...(byRung.get(plan.tierRank) ?? []), plan]);
    const clashes = [...byRung.entries()]
      .filter(([, sharing]) => sharing.length > 1)
      .map(([rank, sharing]) => `${sharing.map((plan) => `"${plan.name}"`).join(" and ")} are both at position ${rank} in the ladder: the page puts one on top of the other. Give one of them a different position.`);
    return {
      line,
      shown,
      notShown: inLine.filter((plan) => !plan.pricing.shown).sort((a, b) => a.name.localeCompare(b.name)),
      clashes,
    };
  });

/* ---- activate and deactivate ----------------------------------------------------- */

export interface StatusChangeNotice {
  title: string;
  confirm: string;
  /* What it does, a sentence per thing it touches. */
  lines: { about: string; text: string }[];
}

/* What changing a plan's status does, said before it is done. Each sentence
   was read off the server (default-api, 2 Oct 2026):
     - the signed-out plan list answers only `status = 'A' AND show_on_pricing
       = 1`, so the pricing page changes at once (PlanController);
     - the renewal job finds a company's plan by its id alone and charges the
       price the company bought at, so a company on a deactivated plan keeps it
       and keeps renewing on it (CronController.renewPlanCron);
     - the back office's own plan move refuses a plan that is not active
       (Admin/CompanyOpsController.plan). */
export const statusChangeNotice = (plan: PlanState, to: "A" | "D"): StatusChangeNotice => {
  const companies = plan.companies.sent && plan.companies.total !== null ? plan.companies.total : null;
  /* How many, when the server said; otherwise the sentence is about whoever
     is on it, without a number nobody counted. */
  const who = companies === null ? "Companies already on this plan" : companies === 1 ? "The 1 company on this plan" : `The ${companies} companies on this plan`;
  if (to === "D") {
    return {
      title: `Deactivate "${plan.name}"?`,
      confirm: "Deactivate",
      lines: [
        {
          about: "Pricing page",
          text: plan.pricing.shown
            ? "It comes off the public pricing page at once, and its buy and trial links stop offering it."
            : "It is not on the pricing page now, so nothing changes there. Its buy and trial links stop offering it at once.",
        },
        {
          about: "Companies on it",
          text:
            companies === 0
              ? "No company is on this plan, so nothing changes for anybody."
              : `${who} ${companies === 1 ? "keeps" : "keep"} it. Nothing changes for them now, and at each renewal they renew on it at the price they bought at.`,
        },
        { about: "New sales", text: "Nobody new can buy it, and the back office cannot move a company onto it, until it is activated again." },
      ],
    };
  }
  const hidden = isExplicitlyOff(plan.row.show_on_pricing);
  return {
    title: `Activate "${plan.name}"?`,
    confirm: "Activate",
    lines: [
      {
        about: "Pricing page",
        text: hidden
          ? 'It stays off the public pricing page, because "Show on the pricing page" is off for it. It can be bought by its link at once.'
          : plan.line.publicNote
            ? "It joins the public plan list at once and can be bought by its link."
            : "It goes onto the public pricing page at once, in its place on its product line, and can be bought.",
      },
      ...(plan.line.publicNote ? [{ about: "This line", text: plan.line.publicNote }] : []),
      {
        about: "Companies on it",
        text:
          companies === 0
            ? "No company is on this plan, so nothing changes for anybody."
            : `${who}: nothing changes. They stayed on it, and went on renewing on it, while it was deactivated.`,
      },
    ],
  };
};

/** The actions a plan's row offers. As data, so it can be checked without a
    browser: a default plan is neither edited nor deleted from the list, and
    only the status change that applies is offered. */
/* Deleting a plan. The server's delete (Admin/PlansController.remove) removes
   the plan without asking whether a company is on it, and the renewal job
   looks a company's plan up by its id: a company left on a deleted plan has
   no plan to renew on. So when the server has said companies are on the plan
   the screen does not offer the delete at all, and when it has not said, it
   says what is at stake first. Deactivating is the way to retire a plan. */
export interface DeleteNotice {
  allowed: boolean;
  title: string;
  lines: string[];
}

export const deleteNotice = (plan: PlanState): DeleteNotice => {
  const total = plan.companies.sent ? plan.companies.total : null;
  if (total !== null && total > 0) {
    return {
      allowed: false,
      title: `"${plan.name}" cannot be deleted`,
      lines: [
        `${total === 1 ? "1 company is" : `${total} companies are`} on this plan. Deleting it would leave ${total === 1 ? "it" : "them"} with no plan to renew on.`,
        "Deactivate it instead: it leaves the pricing page and cannot be bought, and the companies on it keep it.",
      ],
    };
  }
  return {
    allowed: true,
    title: `Delete "${plan.name}"?`,
    lines:
      total === 0
        ? ["No company is on this plan.", "It is removed from every list, the pricing page and its buy links. This cannot be undone here."]
        : [
            "The server did not say whether any company is on this plan, and it does not check when it deletes one.",
            "A company left on a deleted plan has no plan to renew on. Unless you are sure nobody is on it, deactivate it instead.",
            "It is removed from every list, the pricing page and its buy links. This cannot be undone here.",
          ],
  };
};

export type PlanRowAction = "edit" | "prices" | "delete" | "activate" | "deactivate" | "features" | "roles";

export const rowActionsFor = (plan: PlanState): { kind: PlanRowAction; name: string }[] => [
  ...(plan.isDefault ? [] : [{ kind: "edit" as const, name: "Edit" }]),
  { kind: "prices" as const, name: "View prices" },
  { kind: "features" as const, name: "View features" },
  { kind: "roles" as const, name: "Role access" },
  plan.active ? { kind: "deactivate" as const, name: "Deactivate" } : { kind: "activate" as const, name: "Activate" },
  ...(plan.isDefault ? [] : [{ kind: "delete" as const, name: "Delete" }]),
];
