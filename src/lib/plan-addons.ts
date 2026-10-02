/* What each PLAN sells as an add-on, for a comparison with one column per plan.
 *
 * The provider sets, per plan, whether an add-on is included, sold (at the
 * catalogue's price or at that plan's own) or not available
 * (`addon_plan_overrides`, the back office's Add-ons screen). The plan list
 * the pricing page and Billing already read carries that for every plan:
 * each row of it has
 *
 *     addons: [{ id, name, per, state, price, setup_fee, purchasable, reason }]
 *
 * one entry per add-on on sale, in the provider's order, as THAT plan is sold
 * it. `state` is INCLUDED, ADD_ON or NOT_AVAILABLE; `price` is that plan's own
 * price or the catalogue's, null when none is set, 0 when included. (`addons`
 * is null when the server could not read its add-on tables; that is read like
 * a row that carries none.)
 *
 * Three things about those rows that the cells have to respect:
 *
 *   - a NOT_AVAILABLE entry still carries the catalogue's price. It is not a
 *     price on that plan, and is not printed;
 *   - `purchasable: false` on an entry that is not NOT_AVAILABLE means it is
 *     not sold from the Add-ons screen - a number is bought where the number
 *     is chosen, storage has a purchase of its own. Its price is not a price
 *     to buy it at here, so none is printed: the cell says it is sold
 *     separately;
 *   - `reason` is a sentence written for the signed-in company about ITS plan
 *     ("...not available on your plan..."). In a column for some other plan,
 *     and to somebody signed out, that is the wrong plan's sentence - so a
 *     cell is worded by the plan it stands under, and the server's sentence is
 *     kept for hover and focus, for somebody signed in.
 *
 * The comparisons used to decide these cells themselves: from a list of
 * add-ons typed into the portal (`addon: 'fax'` on a row of plan-parity.ts,
 * printed as the word "Add-on" on every plan), or from a feature flag on the
 * plan. Neither could say what the provider had set for a plan - an add-on
 * taken off one plan, included in another, priced differently on a third all
 * read the same.
 *
 * THERE IS NO ADD-ON AND NO FIGURE IN THIS FILE. Which add-ons there are, what
 * each is called, its price, unit and one-off fee, and whether a plan has it,
 * are the server's rows. An add-on the server does not list has no row here.
 * Where a plan row carries no `addons` at all - a server that does not send
 * them yet - there is a sentence, in words, and no list standing in for it
 * (tests/plan-addons-test.cjs reads this file to keep it that way).
 *
 * No React and no I/O.
 */

import { knownNumber } from './billing-money';

export type PlanAddonState = 'INCLUDED' | 'ADD_ON' | 'NOT_AVAILABLE';

export interface PlanAddon {
  /* The server's key (`addon_catalogue.addon_key`). */
  id: string;
  name: string;
  /* What the price is charged against, in the server's word ("number"). */
  per: string;
  state: PlanAddonState;
  /* Per unit, per month, on this plan. Null: not set. */
  price: number | null;
  /* Charged once when one is bought. Null: not set. */
  setupFee: number | null;
  /* False when it is not sold from the Add-ons screen on this plan. */
  purchasable: boolean;
  /* The server's sentence for why not, written for the signed-in company. */
  reason: string | null;
}

const words = (value: unknown): string => String(value ?? '').trim();

const STATES: PlanAddonState[] = ['INCLUDED', 'ADD_ON', 'NOT_AVAILABLE'];

/* A figure the server sent, or null. A negative one is not a price. */
const figure = (value: unknown): number | null => {
  const parsed = knownNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
};

/**
 * The add-ons one plan row carries, or null when it carries none to read -
 * the row has no `addons` list at all. Null and an empty list are different:
 * an empty list is the server saying nothing is on sale, null is this page
 * not having been told.
 *
 * An entry with no key, no name or a state this file does not know is left
 * out: it cannot be put in a cell without guessing what it means.
 */
export const readPlanAddons = (plan: unknown): PlanAddon[] | null => {
  const list = (plan as { addons?: unknown } | null | undefined)?.addons;
  if (!Array.isArray(list)) return null;

  const seen = new Set<string>();
  const out: PlanAddon[] = [];
  for (const raw of list as Record<string, unknown>[]) {
    const id = words(raw?.id ?? raw?.addon_key).toLowerCase();
    const name = words(raw?.name);
    const state = words(raw?.state).toUpperCase() as PlanAddonState;
    if (!id || !name || !STATES.includes(state) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      per: words(raw?.per),
      state,
      price: figure(raw?.price),
      setupFee: figure(raw?.setup_fee),
      /* Only an explicit "no" is a no. */
      purchasable: !(raw?.purchasable === false || raw?.purchasable === 0 || raw?.purchasable === '0'),
      reason: words(raw?.reason) || null,
    });
  }
  return out;
};

/* ---- one cell ------------------------------------------------------------- */

export type PlanAddonCell =
  /* The plan includes it: nothing is charged for it. */
  | { kind: 'included' }
  /* Sold on this plan from the Add-ons screen, at this price. `fee` is the
     one-off fee, when one is set. */
  | { kind: 'price'; text: string; fee: string | null }
  /* Sold on this plan, and no price has been set for it. */
  | { kind: 'not-set' }
  /* On this plan, and not sold from the Add-ons screen: bought elsewhere.
     `reason` is the server's sentence, when it sent one. */
  | { kind: 'sold-separately'; reason: string | null }
  /* Not available on this plan. `reason` is the server's sentence, when it
     sent one. */
  | { kind: 'not-available'; reason: string | null }
  /* This plan's row lists its add-ons, and this one is not among them. */
  | { kind: 'not-listed' }
  /* This plan's row carries no add-on list at all. */
  | { kind: 'unknown' };

/* The wording. None of it carries a figure, and each sentence is about the
   plan a cell stands under - "this plan" - not about the reader's own. */
export const PLAN_ADDON_INCLUDED_TEXT = 'Included';
export const PLAN_ADDON_PRICE_NOT_SET_TEXT = 'Price not set';
export const PLAN_ADDON_SOLD_SEPARATELY_TEXT = 'Sold separately';
export const PLAN_ADDON_SOLD_SEPARATELY_HINT = 'On this plan it is not bought from the Add-ons page; it is sold separately.';
export const PLAN_ADDON_NOT_AVAILABLE_TEXT = 'Not available on this plan.';
/* What the server answers when the signed-in company's plan does not sell an add-on. */
const SERVER_NOT_ON_PLAN_TEXT = 'Not available on your plan.';
export const PLAN_ADDON_NOT_LISTED_TEXT = 'Not offered on this plan.';
export const PLAN_ADDON_UNKNOWN_TEXT = 'Not said for this plan.';
/* In place of the rows, when no plan row carries an add-on list. */
export const PLAN_ADDONS_ELSEWHERE_TEXT =
  'What can be added to a plan, and what it costs, is shown on the Add-ons page in Billing once you are signed in.';
/* The same, said inside Billing, where the reader is signed in and the list
   for their own plan is one page away. */
export const PLAN_ADDONS_ELSEWHERE_IN_APP_TEXT =
  'What can be added to each plan is not listed plan by plan here. The add-ons for your own plan, and what each one costs, are on the Add-ons page.';
/* In place of the rows, when the plans carry lists and nothing is on them. */
export const PLAN_ADDONS_NONE_TEXT = 'No add-ons are on sale with these plans.';

/* "$10 a number a month": the price in the page's own money format, the unit
   in the server's word. With no unit sent, nothing is said about one. */
const priceText = (amount: string, per: string): string => (per ? `${amount} a ${per} a month` : `${amount} a month`);

/**
 * What one plan's column says about one add-on.
 *
 * `addon` is that plan's entry for it, or undefined when its list has none.
 * `listed` is false when the plan row carried no list at all. `money` formats
 * an amount the way the page it is printed on formats money.
 *
 * The state is asked first, so a NOT_AVAILABLE entry never prints the
 * catalogue price it carries. Then whether it is sold from the Add-ons screen
 * at all: one that is not has no price to buy it at here. A price of 0 on
 * something sold is an unset price, not a free one - free is said with
 * INCLUDED - so it is said in words and never printed as "$0".
 */
export const planAddonCell = (
  addon: PlanAddon | undefined,
  listed: boolean,
  money: (amount: number) => string,
): PlanAddonCell => {
  if (!listed) return { kind: 'unknown' };
  if (!addon) return { kind: 'not-listed' };
  if (addon.state === 'NOT_AVAILABLE') return { kind: 'not-available', reason: addon.reason };
  if (addon.state === 'INCLUDED') return { kind: 'included' };
  if (!addon.purchasable) return { kind: 'sold-separately', reason: addon.reason };
  if (addon.price === null || !(addon.price > 0)) return { kind: 'not-set' };
  return {
    kind: 'price',
    text: priceText(money(addon.price), addon.per),
    fee: addon.setupFee !== null && addon.setupFee > 0 ? `plus ${money(addon.setupFee)} once` : null,
  };
};

/* ---- the rows --------------------------------------------------------------- */

export interface PlanAddonRow {
  id: string;
  /* The server's name for it. */
  name: string;
  /* One cell per plan, in the order the plans were given. */
  cells: PlanAddonCell[];
}

export type PlanAddonTable =
  | { kind: 'rows'; rows: PlanAddonRow[] }
  | { kind: 'words'; text: string };

/**
 * One row per add-on any of these plans lists, one cell per plan - or the
 * sentence to show instead.
 *
 * The rows are in the provider's order: the order of the first plan that lists
 * each add-on. The name is the server's. No plan row carrying a list at all is
 * the old server, and is said in words; lists with nothing on them are a
 * server saying nothing is on sale, which is a different sentence.
 */
export const planAddonTable = (plans: unknown[], money: (amount: number) => string): PlanAddonTable => {
  const lists = (plans ?? []).map(readPlanAddons);
  if (!lists.some((list) => list !== null)) return { kind: 'words', text: PLAN_ADDONS_ELSEWHERE_TEXT };

  const order: { id: string; name: string }[] = [];
  const known = new Set<string>();
  for (const list of lists) {
    for (const addon of list ?? []) {
      if (known.has(addon.id)) continue;
      known.add(addon.id);
      order.push({ id: addon.id, name: addon.name });
    }
  }
  if (!order.length) return { kind: 'words', text: PLAN_ADDONS_NONE_TEXT };

  return {
    kind: 'rows',
    rows: order.map(({ id, name }) => ({
      id,
      name,
      cells: lists.map((list) => planAddonCell(list?.find((addon) => addon.id === id), list !== null, money)),
    })),
  };
};

/**
 * The sentence behind a cell, for hover and for keyboard focus (and for a
 * screen reader, which is given it in the markup). Null when the cell says
 * everything itself.
 *
 * Worded by the plan first: "Not available on this plan." The server's own
 * sentence is about the signed-in company's plan, so it is added only where
 * somebody is signed in (`signedIn`) - after the plan's wording, never instead
 * of it - and is not shown signed out at all.
 */
export const planAddonCellHint = (cell: PlanAddonCell, signedIn = false): string | null => {
  switch (cell.kind) {
    case 'not-available':
      /* The server's plain "Not available on your plan." says the same thing
         again; only a reason that adds something is put after the plan's wording. */
      return signedIn && cell.reason && cell.reason !== PLAN_ADDON_NOT_AVAILABLE_TEXT && cell.reason !== SERVER_NOT_ON_PLAN_TEXT
        ? `${PLAN_ADDON_NOT_AVAILABLE_TEXT} ${cell.reason}`
        : PLAN_ADDON_NOT_AVAILABLE_TEXT;
    case 'sold-separately':
      return signedIn && cell.reason ? cell.reason : PLAN_ADDON_SOLD_SEPARATELY_HINT;
    case 'not-listed':
      return PLAN_ADDON_NOT_LISTED_TEXT;
    case 'unknown':
      return PLAN_ADDON_UNKNOWN_TEXT;
    default:
      return null;
  }
};
