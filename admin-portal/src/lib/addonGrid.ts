/* Add-ons by plan: every add-on against every plan, one cell each - and what
 * changing a cell sends.
 *
 * Two screens are this model: the "Add-ons by plan" grid (all plans by all
 * add-ons) and the "This plan's add-ons" section of the plan form (one plan
 * by all add-ons). A cell is how ONE PLAN sells ONE ADD-ON:
 *
 *   Included          the plan has it at no charge
 *   an own price      sold on the plan at that plan's own price
 *   Add-on            a stored setting that says "sold at the add-on's price"
 *   no setting        nothing stored - which also means "sold at the add-on's
 *                     own price", and is not the same row in the database
 *   Not sold          the plan does not sell it
 *
 * WHAT IS STORED COMES FROM THE ADD-ON LIST (`POST admin/addon/list`, each row
 * with its `plan_overrides`), which every server has: a row exists or it does
 * not, so "no setting" is told from "set to Add-on" without any new field.
 *
 * THERE IS NO SERVER CALL FOR ONE CELL. A per-plan setting is saved with the
 * add-on's own upsert (`POST admin/addon/upsert`), which REPLACES the add-on's
 * whole set of per-plan settings with what it is sent. So one changed cell is
 * one request that carries the add-on exactly as it is stored, and its whole
 * set of settings with that one plan's changed (lib/addonPlanTable.toPayload
 * keeps every other setting as it was loaded). One request per changed cell,
 * each built on what the request before it left stored - so a cell the server
 * refuses does not take the others with it.
 *
 * A PLAN'S ID IS AN OPAQUE KEY. It is the exact string the server gave, in
 * every key and every body here: never checked or tidied as a GUID.
 *
 * No figure is decided here: a price shown is the add-on's own or the plan's
 * own, as stored. No React and no I/O. Proved by tests/addon-grid-test.cjs.
 */

import { readGrants } from "./addonGrants";
import { buildTable, isUntouched, problemOf, readStored, rowWarning, setRow, toPayload, type OverrideState, type StoredOverride } from "./addonPlanTable";
import { effectOf, formFromAddon, payloadFromForm, priceOfAddon, saleOf, type AddonEffect, type AddonPayload, type AddonPrice, type AddonSale } from "./addonState";
import { idOf, money } from "./planState";

/* What a cell holds while it is being edited: the choice, and the own-price
   box as typed ("" is no own price). */
export interface CellValue {
  state: OverrideState;
  ownPrice: string;
}

/* The cells somebody has changed and not saved, by cell key. */
export type Edits = Record<string, CellValue>;

/** The key of one cell. The two ids go in untouched, and JSON keeps any
    character either of them may hold from running into the other. */
export const cellKey = (addonUuid: string, planUuid: string): string => JSON.stringify([addonUuid, planUuid]);

export interface GridAddon {
  uuid: string;
  /* The add-on's key (`addon_key`), as the server wrote it. */
  key: string;
  name: string;
  /* The row as the server sent it: what an upsert sends back. */
  row: Record<string, unknown>;
  /* Its stored per-plan settings, as loaded. */
  stored: StoredOverride[];
  /* Stored settings that could not be read (and so cannot be sent back). */
  unreadable: number;
  sale: AddonSale;
  price: AddonPrice;
  effect: AddonEffect;
}

/** Every add-on of the catalogue as a column, in the server's order -
    deactivated ones too: their settings are still stored and still sent. */
export const gridAddons = (rows: readonly unknown[]): GridAddon[] =>
  rows
    .filter((row): row is Record<string, unknown> => row !== null && typeof row === "object" && idOf((row as { uuid?: unknown }).uuid) !== "")
    .map((row) => {
      const { stored, unreadable } = readStored(row.plan_overrides);
      return {
        uuid: idOf(row.uuid),
        key: String(row.addon_key ?? ""),
        name: String(row.name ?? "").trim() || "Unnamed add-on",
        row,
        stored,
        unreadable,
        sale: saleOf(row),
        price: priceOfAddon(row),
        effect: effectOf(row),
      };
    });

const storedFor = (addon: Pick<GridAddon, "stored">, planUuid: string): StoredOverride | null => addon.stored.find((entry) => entry.plan_uuid === planUuid) ?? null;

const valueOfStored = (stored: StoredOverride | null): CellValue =>
  stored ? { state: stored.state, ownPrice: stored.override_price === null ? "" : String(stored.override_price) } : { state: "ADD_ON", ownPrice: "" };

/* One plan's row of an add-on's table, with a value put on it. Everything
   about "is this what was loaded" and "what would be sent" is asked of the
   same table the add-on form uses, so the two cannot disagree. */
const tableWith = (stored: readonly StoredOverride[], planUuid: string, value: CellValue | null) => {
  const table = buildTable([planUuid], stored);
  return value ? setRow(table, planUuid, { state: value.state, ownPrice: value.ownPrice }) : table;
};

/** What the cell holds now: the unsaved change when there is one, else what
    is stored. */
export const cellValue = (addon: GridAddon, planUuid: string, edits: Edits): CellValue => edits[cellKey(addon.uuid, planUuid)] ?? valueOfStored(storedFor(addon, planUuid));

/** Whether the cell differs from what is stored - by what it would store, not
    by how it was typed: "7.50" over a stored 7.5 is not a change. */
export const isCellChanged = (addon: GridAddon, planUuid: string, edits: Edits): boolean => {
  const edit = edits[cellKey(addon.uuid, planUuid)];
  return edit !== undefined && !isUntouched(tableWith(addon.stored, planUuid, edit), planUuid);
};

/** The edits with one cell changed. A cell put back to what is stored stops
    being an edit, so an unchanged grid holds none. */
export const setCell = (addon: GridAddon, planUuid: string, edits: Edits, patch: Partial<CellValue>): Edits => {
  const key = cellKey(addon.uuid, planUuid);
  const current = cellValue(addon, planUuid, edits);
  const table = setRow(tableWith(addon.stored, planUuid, current), planUuid, patch);
  const row = table.rows[planUuid];
  const next: Edits = { ...edits };
  if (isUntouched(table, planUuid)) delete next[key];
  else next[key] = { state: row.state, ownPrice: row.ownPrice };
  return next;
};

export const revertCell = (addon: GridAddon, planUuid: string, edits: Edits): Edits => {
  const next: Edits = { ...edits };
  delete next[cellKey(addon.uuid, planUuid)];
  return next;
};

export interface ChangedCell {
  key: string;
  addonUuid: string;
  planUuid: string;
}

/** The cells that differ from what is stored: add-on by add-on in the
    catalogue's order, plan by plan in the order given. Nothing here means
    there is nothing to send. An edit for a plan that is not in `planUuids`
    (filtered out of view, say) is still a change and is still listed. */
export const changedCells = (addons: readonly GridAddon[], planUuids: readonly string[], edits: Edits): ChangedCell[] => {
  const out: ChangedCell[] = [];
  const position = new Map(planUuids.map((uuid, index) => [uuid, index] as const));
  for (const addon of addons) {
    const mine: ChangedCell[] = [];
    for (const key of Object.keys(edits)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(key);
      } catch {
        continue;
      }
      if (!Array.isArray(parsed) || parsed[0] !== addon.uuid || typeof parsed[1] !== "string") continue;
      if (isCellChanged(addon, parsed[1], edits)) mine.push({ key, addonUuid: addon.uuid, planUuid: parsed[1] });
    }
    mine.sort((a, b) => (position.get(a.planUuid) ?? Number.MAX_SAFE_INTEGER) - (position.get(b.planUuid) ?? Number.MAX_SAFE_INTEGER));
    out.push(...mine);
  }
  return out;
};

/** The edits that still mean something against freshly read add-ons: one
    that now equals what is stored (somebody else saved the same thing, or we
    did) is dropped, as is one for an add-on that is gone. */
export const pruneEdits = (addons: readonly GridAddon[], edits: Edits): Edits => {
  const next: Edits = {};
  for (const cell of changedCells(addons, [], edits)) next[cell.key] = edits[cell.key];
  return next;
};

/** What stops this cell being sent, or null: an own price that is not one. */
export const cellProblem = (addon: GridAddon, planUuid: string, edits: Edits): string | null => {
  const edit = edits[cellKey(addon.uuid, planUuid)];
  return edit ? problemOf(tableWith(addon.stored, planUuid, edit), planUuid) : null;
};

/** What the cell will do that its words do not say (an own price of 0). */
export const cellWarning = (addon: GridAddon, planUuid: string, edits: Edits): string | null => {
  const value = cellValue(addon, planUuid, edits);
  return rowWarning({ planUuid, state: value.state, ownPrice: value.ownPrice });
};

/* ---- what a cell shows ------------------------------------------------------------- */

export type CellKind = "included" | "own-price" | "add-on" | "no-setting" | "not-sold";

export interface CellView {
  kind: CellKind;
  /* The main words: "Included", "Not sold", or the price it is sold at. */
  text: string;
  /* True when the price shown is the add-on's own, standing in because the
     plan has none of its own: drawn in a lighter weight. */
  light: boolean;
  /* What is stored, in words. */
  setting: string;
}

export const NO_SETTING = "No setting";
export const SET_TO_ADDON = "Set to Add-on";
export const CELL_INCLUDED = "Included";
export const CELL_NOT_SOLD = "Not sold";

const viewOf = (addon: GridAddon, value: CellValue, hasStoredRow: boolean): CellView => {
  if (value.state === "INCLUDED") return { kind: "included", text: CELL_INCLUDED, light: false, setting: "Set to Included" };
  if (value.state === "NOT_AVAILABLE") return { kind: "not-sold", text: CELL_NOT_SOLD, light: false, setting: "Set to Not sold" };
  const typed = value.ownPrice.trim();
  if (typed !== "") {
    const own = Number(typed);
    const text = Number.isFinite(own) ? money(own) : typed;
    return { kind: "own-price", text, light: false, setting: "Set to Add-on, at this plan's own price" };
  }
  /* The add-on's own price stands in. A row that says "Add-on" and nothing
     stored at all sell the same; they are still two different things in the
     database, and are named apart. */
  return hasStoredRow
    ? { kind: "add-on", text: addon.price.set ? addon.price.text : "Price not set", light: true, setting: SET_TO_ADDON }
    : { kind: "no-setting", text: addon.price.set ? addon.price.text : "Price not set", light: true, setting: NO_SETTING };
};

/** What the cell shows now (with its unsaved change, when it has one). */
export const cellView = (addon: GridAddon, planUuid: string, edits: Edits): CellView => {
  const stored = storedFor(addon, planUuid);
  const edit = edits[cellKey(addon.uuid, planUuid)];
  if (!edit || !isCellChanged(addon, planUuid, edits)) return viewOf(addon, valueOfStored(stored), stored !== null);
  /* Changed to "Add-on" with no own price: saving it leaves no row. */
  return viewOf(addon, edit, false);
};

/** What is stored for the cell, shown beside a change so it is plain what the
    change is from. */
export const storedView = (addon: GridAddon, planUuid: string): CellView => {
  const stored = storedFor(addon, planUuid);
  return viewOf(addon, valueOfStored(stored), stored !== null);
};

/* ---- what one changed cell sends ----------------------------------------------------- */

export const GRANTS_UNREADABLE =
  "This add-on's stored grants are not an object of names and numbers, so it cannot be sent back as it is. Open the add-on, put its grants right under Advanced, and then set this.";

export type CellSave =
  | {
      ok: true;
      /* The body of `POST admin/addon/upsert`: the add-on as it is stored,
         and its whole set of per-plan settings with this one plan's changed. */
      payload: AddonPayload;
      /* What the server holds for the add-on once it has taken the body: the
         starting point of the next cell of the same add-on. */
      storedAfter: StoredOverride[];
    }
  | { ok: false; reason: string };

/** The request for one changed cell. `storedNow` is what the server holds for
    this add-on at this moment - what was loaded, or what an earlier request
    of the same run left. */
export const cellSave = (addon: GridAddon, planUuid: string, value: CellValue, storedNow: readonly StoredOverride[]): CellSave => {
  const table = tableWith(storedNow, planUuid, value);
  const problem = problemOf(table, planUuid);
  if (problem) return { ok: false, reason: problem };
  const grants = readGrants(addon.row.grants);
  if (!grants.ok) return { ok: false, reason: GRANTS_UNREADABLE };
  const payload = payloadFromForm(formFromAddon(addon.row), table, grants.grants, addon.row);
  return { ok: true, payload, storedAfter: toPayload(table) };
};

/** "Included -> Not sold", for the line that says what was saved. */
export const changeWords = (addon: GridAddon, planUuid: string, edits: Edits): string => {
  const from = storedView(addon, planUuid);
  const to = cellView(addon, planUuid, edits);
  const word = (view: CellView): string => (view.kind === "no-setting" ? `no setting (${view.text})` : view.kind === "add-on" ? `Add-on (${view.text})` : view.kind === "own-price" ? `own price ${view.text}` : view.text);
  return `${word(from)} → ${word(to)}`;
};

/* ---- when a change takes effect -------------------------------------------------------- */

/* Read off the server (default-api, 2 Oct 2026):
     - what a company is offered and charged for a NEW purchase is read from
       `addon_plan_overrides` when it asks (faxLicenceStore.catalogueForCompany,
       quoteForCompany), and so is the plan list the pricing page reads: at
       once;
     - what a company ALREADY HOLDS renews at the price on its own row - the
       price it was bought at - whatever the plan's setting has become, with
       one exception: an add-on its plan INCLUDES is charged nothing for the
       period (faxLicence.renewalRows, called by helpers/AddonRenewal).
   So a change does not reprice what is held; only "Included" reaches it, and
   at the next renewal. "Not sold" stops purchases (the catalogue card and the
   quote refuse it at once) and touches no row a company holds.
   Three short lines, shown at the top of both screens. */
export const WHEN_IT_TAKES_EFFECT: readonly string[] = [
  "A change takes effect at once for the pricing page and for anything bought from now on.",
  "A company that already holds the add-on goes on being charged the price on its own row at each renewal, whatever is set here - except Included, which costs it nothing from its next renewal.",
  "Not sold stops further purchases at once and takes nothing away from what is held.",
];
