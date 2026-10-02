/* An add-on's per-plan settings, as a table of every plan.
 *
 * What is stored (`addon_plan_overrides`) is a row per plan that is an
 * EXCEPTION: Included, Not sold, or Add-on at that plan's own price. A plan
 * with no row sells the add-on at the add-on's own price.
 *
 * The server's upsert REPLACES the whole set with what it is sent
 * (Admin/AdminAddonController.upsert: destroy, then bulkCreate). So what is
 * sent has to be the whole truth, every time. The old form built its rows by
 * looking each stored setting up in the plan list - and when the plan list had
 * not arrived yet, found none, showed an empty section, and a Save then
 * deleted every setting the add-on had.
 *
 * So here the table starts from what was LOADED, not from what could be
 * matched:
 *
 *   - every stored setting has a row, whether or not its plan is in the plan
 *     list (one that is not is kept, shown as such, and can be removed);
 *   - a row nobody touched is sent back exactly as it was loaded - including a
 *     stored "Add-on, no own price" row, which means the same as no row at all
 *     and is still not ours to drop;
 *   - so an untouched table saves unchanged (tests/addon-plan-table-test.cjs
 *     holds the payload to what was loaded).
 *
 * No React and no I/O.
 */

export type OverrideState = "ADD_ON" | "INCLUDED" | "NOT_AVAILABLE";

export const OVERRIDE_STATES: readonly { value: OverrideState; label: string; hint: string }[] = [
  { value: "ADD_ON", label: "Add-on", hint: "Sold on this plan, at the add-on's own price unless this plan is given its own." },
  { value: "INCLUDED", label: "Included", hint: "Companies on this plan have it at no charge." },
  { value: "NOT_AVAILABLE", label: "Not sold", hint: "Companies on this plan cannot buy it." },
];

export const stateLabel = (state: OverrideState): string => OVERRIDE_STATES.find((option) => option.value === state)?.label ?? state;

/* One stored setting, as the server sends it and takes it back. */
export interface StoredOverride {
  plan_uuid: string;
  state: OverrideState;
  /* Null: none. Only meaningful beside ADD_ON. */
  override_price: number | null;
}

export interface TableRow {
  planUuid: string;
  state: OverrideState;
  /* The own-price box, as typed. "" is no own price. */
  ownPrice: string;
}

export interface OverrideTable {
  /* The stored settings as they were loaded, in the order they came. */
  loaded: StoredOverride[];
  /* A row per plan of the plan list and per stored setting, by plan uuid. */
  rows: Record<string, TableRow>;
  /* Every plan uuid with a row: the plan list's, in its order, then the
     stored settings whose plan the list does not have. */
  order: string[];
  /* Stored settings whose plan is not in the plan list. */
  orphans: string[];
  /* Stored rows that could not be read (no plan, or a state that is not one
     of the three). They cannot be sent back, and the form says so. */
  unreadable: number;
}

const words = (value: unknown): string => String(value ?? "").trim();

/* A plan's id is an opaque key: kept, compared and sent back as the exact
   string the server gave. It is not a GUID to this file - it is never
   validated, trimmed or re-cased (lib/planState.idOf says why). */
const idOf = (value: unknown): string => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));

const priceOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** The stored settings of an add-on row, read without guessing. */
export const readStored = (overrides: unknown): { stored: StoredOverride[]; unreadable: number } => {
  const stored: StoredOverride[] = [];
  let unreadable = 0;
  const seen = new Set<string>();
  for (const raw of Array.isArray(overrides) ? (overrides as Record<string, unknown>[]) : []) {
    const plan = idOf(raw?.plan_uuid);
    const state = words(raw?.state).toUpperCase() as OverrideState;
    if (!plan || !OVERRIDE_STATES.some((option) => option.value === state) || seen.has(plan)) {
      unreadable += 1;
      continue;
    }
    seen.add(plan);
    stored.push({ plan_uuid: plan, state, override_price: priceOrNull(raw?.override_price) });
  }
  return { stored, unreadable };
};

const rowFrom = (stored: StoredOverride): TableRow => ({
  planUuid: stored.plan_uuid,
  state: stored.state,
  ownPrice: stored.override_price === null ? "" : String(stored.override_price),
});

const defaultRow = (planUuid: string): TableRow => ({ planUuid, state: "ADD_ON", ownPrice: "" });

/** The table for one add-on: `planUuids` is the plan list (every plan, in the
    order it is shown), `overrides` the add-on's stored settings. */
export const buildTable = (planUuids: readonly string[], overrides: unknown): OverrideTable => {
  const { stored, unreadable } = readStored(overrides);
  const rows: Record<string, TableRow> = {};
  const order: string[] = [];
  for (const uuid of planUuids) {
    const key = idOf(uuid);
    if (!key || rows[key]) continue;
    rows[key] = defaultRow(key);
    order.push(key);
  }
  const orphans: string[] = [];
  for (const entry of stored) {
    if (!rows[entry.plan_uuid]) {
      orphans.push(entry.plan_uuid);
      order.push(entry.plan_uuid);
    }
    rows[entry.plan_uuid] = rowFrom(entry);
  }
  return { loaded: stored, rows, order, orphans, unreadable };
};

/** The same table once the plan list is known (or has changed): what was
    typed is kept, plans that were not there get a row. */
export const withPlans = (table: OverrideTable, planUuids: readonly string[]): OverrideTable => {
  const next = buildTable(planUuids, table.loaded);
  for (const uuid of Object.keys(table.rows)) {
    if (next.rows[uuid]) next.rows[uuid] = table.rows[uuid];
  }
  return { ...next, unreadable: table.unreadable };
};

export const setRow = (table: OverrideTable, planUuid: string, patch: Partial<Pick<TableRow, "state" | "ownPrice">>): OverrideTable => {
  const current = table.rows[planUuid];
  if (!current) return table;
  const next: TableRow = { ...current, ...patch };
  /* An own price belongs to "Add-on" only. Moving a plan to another choice
     and back does not bring an old price with it. */
  if (patch.state && patch.state !== current.state && patch.ownPrice === undefined) next.ownPrice = "";
  return { ...table, rows: { ...table.rows, [planUuid]: next } };
};

/** One choice for many plans at once: a whole product line, or the whole
    table. A plan already on that choice keeps what it has (its own price). */
export const setMany = (table: OverrideTable, planUuids: readonly string[], state: OverrideState): OverrideTable => {
  let next = table;
  for (const uuid of planUuids) {
    if (next.rows[uuid] && next.rows[uuid].state !== state) next = setRow(next, uuid, { state });
  }
  return next;
};

/* ---- what is wrong with a row ----------------------------------------------------- */

export const OWN_PRICE_NOT_A_PRICE = "The own price must be a number, 0 or more, with at most four decimals - or left empty for the add-on's own price.";
export const OWN_PRICE_ZERO =
  "An own price of 0 is not a free add-on: the tenant portal reads it as \"Price not set\" and does not sell it. Choose Included to give it at no charge, or leave the box empty for the add-on's own price.";

/* The column holds four decimals (`addon_plan_overrides.override_price`). */
const validPrice = (text: string): boolean => /^\d{1,6}(\.\d{1,4})?$/.test(text.trim());

/** What stops this row being saved, or null. */
export const rowProblem = (row: TableRow): string | null => {
  if (row.state !== "ADD_ON" || row.ownPrice.trim() === "") return null;
  return validPrice(row.ownPrice) ? null : OWN_PRICE_NOT_A_PRICE;
};

/** What the row will do that its words do not say, or null. Not a refusal. */
export const rowWarning = (row: TableRow): string | null =>
  row.state === "ADD_ON" && row.ownPrice.trim() !== "" && validPrice(row.ownPrice) && Number(row.ownPrice) === 0 ? OWN_PRICE_ZERO : null;

const sameAsLoaded = (row: TableRow, stored: StoredOverride): boolean => {
  if (row.state !== stored.state) return false;
  const typed = row.ownPrice.trim();
  if (stored.override_price === null) return typed === "";
  return typed !== "" && Number(typed) === stored.override_price;
};

const loadedFor = (table: OverrideTable, planUuid: string): StoredOverride | undefined => table.loaded.find((entry) => entry.plan_uuid === planUuid);

/** Whether this plan's row is exactly what was loaded for it (or, for a plan
    with nothing stored, still the default). */
export const isUntouched = (table: OverrideTable, planUuid: string): boolean => {
  const row = table.rows[planUuid];
  if (!row) return true;
  const stored = loadedFor(table, planUuid);
  return stored ? sameAsLoaded(row, stored) : row.state === "ADD_ON" && row.ownPrice.trim() === "";
};

/** What stops this plan's row being saved, or null. A row that is still what
    was loaded is never refused here: it is sent back as it came. */
export const problemOf = (table: OverrideTable, planUuid: string): string | null =>
  !table.rows[planUuid] || isUntouched(table, planUuid) ? null : rowProblem(table.rows[planUuid]);

export const tableProblems = (table: OverrideTable): { planUuid: string; message: string }[] =>
  table.order
    .map((uuid) => ({ planUuid: uuid, message: problemOf(table, uuid) }))
    .filter((entry): entry is { planUuid: string; message: string } => entry.message !== null);

/* ---- what is sent ------------------------------------------------------------------ */

/* A row that is not what was loaded, as it should now be stored - or null
   when it needs no row: "Add-on" with no own price is the default. */
const asStored = (row: TableRow): StoredOverride | null => {
  if (row.state !== "ADD_ON") return { plan_uuid: row.planUuid, state: row.state, override_price: null };
  const typed = row.ownPrice.trim();
  if (typed === "") return null;
  return { plan_uuid: row.planUuid, state: "ADD_ON", override_price: Number(typed) };
};

/** `plan_overrides` for the upsert: the complete set, because the server
    replaces the whole set with it. A setting nobody touched is sent exactly
    as it was loaded, in the order it was loaded. */
export const toPayload = (table: OverrideTable): StoredOverride[] => {
  const out: StoredOverride[] = [];
  const done = new Set<string>();
  for (const stored of table.loaded) {
    done.add(stored.plan_uuid);
    const row = table.rows[stored.plan_uuid];
    /* No row for a loaded setting cannot happen through this file; if it ever
       did, the setting is kept rather than dropped. */
    if (!row || sameAsLoaded(row, stored)) {
      out.push({ ...stored });
      continue;
    }
    const changed = asStored(row);
    if (changed) out.push(changed);
  }
  for (const uuid of table.order) {
    if (done.has(uuid)) continue;
    const changed = asStored(table.rows[uuid]);
    if (changed) out.push(changed);
  }
  return out;
};

const sameSet = (a: StoredOverride[], b: StoredOverride[]): boolean =>
  a.length === b.length && a.every((entry, index) => entry.plan_uuid === b[index].plan_uuid && entry.state === b[index].state && entry.override_price === b[index].override_price);

/** Whether saving would change what is stored. */
export const isChanged = (table: OverrideTable): boolean => !sameSet(toPayload(table), table.loaded);

/* ---- counting ---------------------------------------------------------------------- */

export interface StateCounts {
  included: number;
  ownPrice: number;
  /* Sold at the add-on's own price: no setting, or "Add-on" with no price. */
  atAddonPrice: number;
  notSold: number;
}

/** How the table, as it stands, sells the add-on across these plans. */
export const countRows = (table: OverrideTable, planUuids: readonly string[]): StateCounts => {
  const counts: StateCounts = { included: 0, ownPrice: 0, atAddonPrice: 0, notSold: 0 };
  for (const uuid of planUuids) {
    const row = table.rows[uuid];
    if (!row) continue;
    if (row.state === "INCLUDED") counts.included += 1;
    else if (row.state === "NOT_AVAILABLE") counts.notSold += 1;
    else if (row.ownPrice.trim() !== "") counts.ownPrice += 1;
    else counts.atAddonPrice += 1;
  }
  return counts;
};

/** "2 included, 1 own price, 5 at the add-on's price, 1 not sold". */
export const countsText = (counts: StateCounts): string =>
  [
    counts.included ? `${counts.included} included` : "",
    counts.ownPrice ? `${counts.ownPrice} own price` : "",
    counts.atAddonPrice ? `${counts.atAddonPrice} at the add-on's price` : "",
    counts.notSold ? `${counts.notSold} not sold` : "",
  ]
    .filter(Boolean)
    .join(", ");
