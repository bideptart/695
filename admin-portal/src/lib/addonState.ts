/* What the back office says about one add-on, and what its form sends.
 *
 * The list's cells and the form's payload are worked out here, away from the
 * markup, so they can be held to the rules without a browser:
 *
 *   - on sale or not, and why not, in words;
 *   - on how many plans it is included, sold at a plan's own price, sold at
 *     its own price and not sold - counted from the add-on's stored settings
 *     and, when it is known, the whole plan list;
 *   - the warning when it CAN BE BOUGHT AND DOES NOTHING: the server says so
 *     with `does_something: false` (no switch some code reads, and no reader
 *     of what companies hold). A server that does not send the field is not
 *     taken to have said "it does something" - nothing is claimed either way;
 *   - the payload of `POST admin/addon/upsert`, built so that a form nobody
 *     touched sends back what was loaded;
 *   - when Save is allowed at all: not until the plan list AND the add-on's
 *     own stored settings have both arrived, because the server replaces the
 *     add-on's whole set of per-plan settings with what it is sent.
 *
 * Every figure is the row's own. A price of 0 on something sold is not a
 * price: the tenant portal says "Price not set" for it, and so does this.
 *
 * No React and no I/O. Proved by tests/addon-state-test.cjs.
 */

import { FAX_ADDON_KEY, grantsForPayload, type Grants } from "./addonGrants";
import { readStored, toPayload, type OverrideTable, type StoredOverride } from "./addonPlanTable";
import { givenNumber, idOf, money, NOT_SET } from "./planState";

const words = (value: unknown): string => String(value ?? "").trim();

/* ---- the list ---------------------------------------------------------------------- */

export interface AddonSale {
  onSale: boolean;
  label: "On sale" | "Not sold here" | "Deactivated";
  /* Why not, in words; null when it is on sale. */
  why: string | null;
}

export const saleOf = (row: unknown): AddonSale => {
  const source = (row ?? {}) as Record<string, unknown>;
  const status = words(source.status).toUpperCase();
  if (status !== "" && status !== "A") {
    return { onSale: false, label: "Deactivated", why: "Hidden from every company's Add-ons page and cannot be bought. Companies that hold it keep it." };
  }
  const purchasable = source.purchasable === true || Number(source.purchasable) === 1;
  if (!purchasable) return { onSale: false, label: "Not sold here", why: words(source.reason) || "Shown on the Add-ons page, and not sold from it." };
  return { onSale: true, label: "On sale", why: null };
};

export interface AddonPrice {
  /* The monthly price in words: "$10.00 a seat a month", or "not set". */
  text: string;
  set: boolean;
  /* The one-off fee, in words, when one is set. */
  fee: string | null;
}

export const priceOfAddon = (row: unknown): AddonPrice => {
  const source = (row ?? {}) as Record<string, unknown>;
  const price = givenNumber(source.price);
  const per = words(source.per);
  const fee = givenNumber(source.setup_fee);
  const feeText = fee !== null && fee > 0 ? `plus ${money(fee)} once` : null;
  if (price === null || !(price > 0)) return { text: NOT_SET, set: false, fee: feeText };
  return { text: per ? `${money(price)} a ${per} a month` : `${money(price)} a month`, set: true, fee: feeText };
};

export interface AddonPlanCounts {
  included: number;
  ownPrice: number;
  notSold: number;
  /* Plans with no setting, or "Add-on" with no own price. Null when the plan
     list is not known: the stored settings alone cannot say how many plans
     there are. */
  atAddonPrice: number | null;
  text: string;
}

/** How the add-on is sold across the plans. `planUuids` is every plan, or
    null while the plan list has not been read. */
export const planCountsOf = (row: unknown, planUuids: readonly string[] | null): AddonPlanCounts => {
  const { stored } = readStored((row as { plan_overrides?: unknown } | null | undefined)?.plan_overrides);
  const known = planUuids ? new Set(planUuids) : null;
  /* A stored setting for a plan that is no longer in the plan list is not a
     plan it is sold on. */
  const live = stored.filter((entry) => !known || known.has(entry.plan_uuid));
  const included = live.filter((entry) => entry.state === "INCLUDED").length;
  const notSold = live.filter((entry) => entry.state === "NOT_AVAILABLE").length;
  const ownPrice = live.filter((entry) => entry.state === "ADD_ON" && entry.override_price !== null).length;
  const atAddonPrice = known ? known.size - included - notSold - ownPrice : null;
  const parts = [
    included ? `${included} included` : "",
    ownPrice ? `${ownPrice} own price` : "",
    atAddonPrice === null ? "" : atAddonPrice ? `${atAddonPrice} at its own price` : "",
    notSold ? `${notSold} not sold` : "",
  ].filter(Boolean);
  let text = parts.join(", ");
  if (atAddonPrice === null) text = text ? `${text}; every other plan at its own price` : "Every plan, at its own price";
  else if (!text) text = "No plan";
  return { included, ownPrice, notSold, atAddonPrice, text };
};

export const DOES_NOTHING = "Can be bought and does nothing";
export const DOES_NOTHING_WHY =
  "The server reports that nothing reads this add-on: it turns on no switch that any code checks, and nothing reads what companies hold of it. A company that buys it is charged and gets nothing for it.";
export const DOES_NOTHING_DEACTIVATED =
  "The server reports that nothing reads this add-on, and it is set to be bought from the Add-ons page. It is deactivated now; activated as it stands, a company that bought it would be charged and get nothing for it.";
export const DOES_NOTHING_NOT_ON_SALE = "Nothing on the platform reads this add-on. It is not sold from the Add-ons page, so nobody can be charged for it there.";

export interface AddonEffect {
  /* "nothing": the server said `does_something: false`. "something": it said
     true. "unsaid": the row carries no such field. */
  kind: "nothing" | "something" | "unsaid";
  /* Shown as a warning for exactly `does_something === false` AND
     purchasable - whatever the status: a deactivated one is one click from
     being sold. */
  warning: string | null;
  note: string | null;
}

export const effectOf = (row: unknown): AddonEffect => {
  const source = (row ?? {}) as Record<string, unknown>;
  if (source.does_something === true) return { kind: "something", warning: null, note: null };
  if (source.does_something !== false) return { kind: "unsaid", warning: null, note: null };
  const purchasable = source.purchasable === true || Number(source.purchasable) === 1;
  if (!purchasable) return { kind: "nothing", warning: null, note: DOES_NOTHING_NOT_ON_SALE };
  return { kind: "nothing", warning: DOES_NOTHING, note: saleOf(row).onSale ? DOES_NOTHING_WHY : DOES_NOTHING_DEACTIVATED };
};

/* ---- activate and deactivate --------------------------------------------------------- */

export interface AddonStatusNotice {
  title: string;
  confirm: string;
  lines: { about: string; text: string }[];
}

/* What changing an add-on's status does, said before it is done. Read off the
   server (default-api, 2 Oct 2026): the catalogue every company's Add-ons
   page and every purchase reads is the rows with status A, re-read once a
   minute (helpers/AddonCatalogue); a renewal charges what a company HOLDS
   (company_addons), whatever the catalogue says. The server's "delete" is the
   same deactivation - no add-on is ever removed. */
export const addonStatusNotice = (row: unknown, to: "A" | "D"): AddonStatusNotice => {
  const name = words((row as { name?: unknown } | null | undefined)?.name) || "this add-on";
  if (to === "D") {
    return {
      title: `Deactivate "${name}"?`,
      confirm: "Deactivate",
      lines: [
        { about: "Every company's Add-ons page", text: "It disappears from it, and nobody can buy it. The server re-reads its add-on list once a minute, so this can take up to a minute." },
        { about: "Companies that hold it", text: "They keep it, and go on being charged for it at each renewal." },
        { about: "Its settings", text: "Its price and its per-plan settings are kept, and apply again when it is activated." },
      ],
    };
  }
  const sale = saleOf({ ...((row ?? {}) as object), status: "A" });
  return {
    title: `Activate "${name}"?`,
    confirm: "Activate",
    lines: [
      {
        about: "Every company's Add-ons page",
        text: sale.onSale
          ? "It appears on it within a minute, on each plan as its per-plan settings say: included, at a price, or not sold."
          : `It appears on it within a minute, and is not sold from it: ${sale.why}`,
      },
      { about: "Companies that hold it", text: "Nothing changes for them." },
    ],
  };
};

export const isFaxAddon = (addonKey: unknown): boolean => words(addonKey).toLowerCase() === FAX_ADDON_KEY;

/* ---- the form ---------------------------------------------------------------------- */

export interface AddonFormValues {
  addon_key: string;
  name: string;
  /* As typed. */
  price: string;
  setup_fee: string;
  per: string;
  max_qty: string;
  purchasable: boolean;
  reason: string;
  entitlement_key: string;
  sort_order: string;
  is_active: boolean;
}

const asText = (value: unknown): string => (value === null || value === undefined ? "" : String(value));

/* A figure as it goes into its box. The server sends a DECIMAL as text with
   every place the column has ("10.0000"); the box shows the number it is
   ("10"), so a form nobody touched is not refused for decimals nobody typed. */
const figureText = (value: unknown): string => {
  const parsed = givenNumber(value);
  return parsed === null ? asText(value) : String(parsed);
};

/* The one-off fee and the limit are stored as 0 when there is none, and 0 in
   their boxes would read as a figure. They are shown as an empty box that
   says "none" and "no limit", and an empty box is sent back as the same 0. */
const noneWhenZero = (value: unknown): string => (givenNumber(value) === 0 ? "" : figureText(value));

/** The form's values for an add-on row as the server sent it. A new add-on
    starts with nothing typed: no price, no limit and no position is put in
    its boxes for it. */
/** What of the form's own boxes differs from what it was opened with - the
    names of the fields, for the "not saved" question. */
export const changedFields = (opened: AddonFormValues, now: AddonFormValues): (keyof AddonFormValues)[] =>
  (Object.keys(opened) as (keyof AddonFormValues)[]).filter((field) => opened[field] !== now[field]);

/** The question asked before the add-on form is left, or null when nothing in
    it differs from what it was opened with. */
export const addonFormLeaveQuestion = (changed: { fields: number; plans: boolean; grants: boolean }, isNew: boolean): string | null => {
  if (!changed.fields && !changed.plans && !changed.grants) return null;
  const what = [changed.fields ? "its details" : "", changed.plans ? "its per-plan settings" : "", changed.grants ? "what it grants" : ""].filter(Boolean);
  const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0];
  return `${isNew ? "This new add-on is not saved" : `Changes to this add-on are not saved (${list})`}. Leave without saving?`;
};

export const formFromAddon = (row: unknown): AddonFormValues => {
  const source = (row ?? null) as Record<string, unknown> | null;
  if (!source) {
    return { addon_key: "", name: "", price: "", setup_fee: "", per: "", max_qty: "", purchasable: true, reason: "", entitlement_key: "", sort_order: "", is_active: true };
  }
  return {
    addon_key: words(source.addon_key),
    name: asText(source.name),
    price: figureText(source.price),
    setup_fee: noneWhenZero(source.setup_fee),
    per: words(source.per),
    max_qty: noneWhenZero(source.max_qty),
    purchasable: source.purchasable === true || Number(source.purchasable) === 1,
    reason: asText(source.reason),
    entitlement_key: asText(source.entitlement_key),
    sort_order: figureText(source.sort_order),
    is_active: words(source.status).toUpperCase() !== "D",
  };
};

export interface AddonPayload {
  uuid?: string;
  addon_key: string;
  name: string;
  price: number;
  setup_fee: number;
  per: string;
  max_qty: number;
  purchasable: boolean;
  reason: string;
  entitlement_key: string | null;
  grants: Grants | null;
  sort_order: number;
  status: "A" | "D";
  plan_overrides: StoredOverride[];
}

/** What `POST admin/addon/upsert` is sent. The server's validator fills an
    absent one-off fee, limit and position with 0 itself (`default(0)`); an
    empty box here is sent as that same 0, which is what the server would
    store, and is shown again as what it is. */
export const payloadFromForm = (values: AddonFormValues, table: OverrideTable, grants: Grants | null, loaded: unknown): AddonPayload => {
  const source = (loaded ?? null) as Record<string, unknown> | null;
  const uuid = idOf(source?.uuid);
  return {
    ...(uuid ? { uuid } : {}),
    addon_key: values.addon_key.trim().toLowerCase(),
    name: values.name.trim(),
    price: Number(values.price),
    setup_fee: Number(values.setup_fee) || 0,
    per: values.per,
    max_qty: Number(values.max_qty) || 0,
    purchasable: values.purchasable,
    reason: values.reason.trim(),
    entitlement_key: values.entitlement_key.trim() || null,
    grants: grantsForPayload(grants, source?.grants),
    sort_order: Number(values.sort_order) || 0,
    status: values.is_active ? "A" : "D",
    plan_overrides: toPayload(table),
  };
};

/* ---- when the server refuses the save ------------------------------------------------- */

export interface UpsertRefusal {
  /* The server's own sentence. */
  message: string;
  /* The plan the sentence is about, when it names one of the per-plan
     settings that were sent (`"plan_overrides[2].plan_uuid" must be ...`).
     The id is the one that was sent, untouched. */
  planUuid: string | null;
}

/** What the server said when it refused `POST admin/addon/upsert`, and which
    plan's setting it was about. The form shows it and stays open. */
export const upsertRefusal = (error: unknown, sent: Pick<AddonPayload, "plan_overrides"> | null): UpsertRefusal => {
  const data = (error as { response?: { data?: { message?: unknown; data?: { message?: unknown } } } } | null | undefined)?.response?.data;
  const said = data?.data?.message ?? data?.message;
  const message = typeof said === "string" && said.trim() !== "" ? said : "The server refused the save and gave no reason.";
  const at = message.match(/plan_overrides\[(\d+)\]/);
  const row = at && sent ? sent.plan_overrides[Number(at[1])] : undefined;
  return { message, planUuid: row ? row.plan_uuid : null };
};

/* ---- when Save is allowed ----------------------------------------------------------- */

export const WAIT_FOR_PLANS = "The plan list has not loaded yet. Saving now would send this add-on's per-plan settings without knowing every plan, so Save waits for it.";
export const PLANS_NOT_READ = "The plan list could not be read, so the per-plan settings cannot be shown or safely saved. Reload the plans, then save.";
export const WAIT_FOR_ADDON = "This add-on's stored settings have not loaded yet. Save waits for them, because the server replaces every per-plan setting with what it is sent.";
export const ADDON_NOT_READ = "This add-on's stored settings could not be read, so nothing can be saved over them. Reload, then save.";
export const ADDON_GONE = "This add-on is no longer in the server's list. Close this and reload the list.";

export interface SaveGuardInput {
  /* The plan list: read, still loading, or failed. */
  plans: "ready" | "loading" | "failed";
  /* The add-on's own row, read fresh for this form. "new" when one is being
     created: there is nothing stored to wait for. */
  addon: "ready" | "loading" | "failed" | "missing" | "new";
}

/** Whether Save may send anything, and the sentence to show when it may not. */
export const saveGuard = (input: SaveGuardInput): { allowed: boolean; reason: string | null } => {
  if (input.addon === "loading") return { allowed: false, reason: WAIT_FOR_ADDON };
  if (input.addon === "failed") return { allowed: false, reason: ADDON_NOT_READ };
  if (input.addon === "missing") return { allowed: false, reason: ADDON_GONE };
  if (input.plans === "loading") return { allowed: false, reason: WAIT_FOR_PLANS };
  if (input.plans === "failed") return { allowed: false, reason: PLANS_NOT_READ };
  return { allowed: true, reason: null };
};

/* ---- what is wrong with the fields --------------------------------------------------- */

export const PER_UNITS: readonly { value: string; label: string }[] = [
  { value: "seat", label: "Per seat" },
  { value: "number", label: "Per number" },
  { value: "brand", label: "Per brand" },
  { value: "device", label: "Per device" },
  { value: "account", label: "Per account" },
  { value: "GB", label: "Per GB" },
];

const blank = (value: string): boolean => String(value ?? "").trim() === "";
/* The price column holds four decimals, the one-off fee's two. */
const isPrice = (value: string): boolean => /^\d{1,6}(\.\d{1,4})?$/.test(String(value).trim());
const isMoney = (value: string): boolean => /^\d{1,8}(\.\d{1,2})?$/.test(String(value).trim());
const isWhole = (value: string): boolean => /^\d{1,6}$/.test(String(value).trim());

/** The same rules as the server's AddonValidator, said before the round trip.
    A field with nothing wrong has no entry. */
export const formProblems = (values: AddonFormValues): Partial<Record<keyof AddonFormValues, string>> => {
  const problems: Partial<Record<keyof AddonFormValues, string>> = {};
  const key = values.addon_key.trim().toLowerCase();
  if (blank(key)) problems.addon_key = "Key is required.";
  else if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(key)) problems.addon_key = "Lowercase letters, numbers and hyphens only, 3 to 40 characters, not starting or ending with a hyphen.";
  const name = values.name.trim();
  if (blank(name)) problems.name = "Name is required.";
  else if (name.length < 3) problems.name = "Name needs at least 3 characters.";
  else if (name.length > 120) problems.name = "Name can be at most 120 characters.";
  if (blank(values.price)) problems.price = "Price is required. There is no price until one is typed here.";
  else if (!isPrice(values.price)) problems.price = "Price must be a number, 0 or more, with at most four decimals.";
  if (!blank(values.setup_fee) && !isMoney(values.setup_fee)) problems.setup_fee = "The one-off fee must be a number, 0 or more, with at most two decimals.";
  if (!PER_UNITS.some((unit) => unit.value === values.per)) problems.per = "Choose what the price is charged against.";
  if (!blank(values.max_qty) && (!isWhole(values.max_qty) || Number(values.max_qty) > 100000)) problems.max_qty = "The most a company may hold must be a whole number from 0 to 100000. 0, or empty, is no limit.";
  if (!values.purchasable && blank(values.reason)) problems.reason = "Say why it cannot be bought here - the company is shown this sentence in place of a Buy button.";
  else if (values.reason.trim().length > 255) problems.reason = "The reason can be at most 255 characters.";
  if (values.entitlement_key.trim().length > 160) problems.entitlement_key = "The switch can be at most 160 characters.";
  if (!blank(values.sort_order) && (!/^\d{1,3}$/.test(values.sort_order.trim()) || Number(values.sort_order) > 999)) problems.sort_order = "Position must be a whole number from 0 to 999.";
  return problems;
};
