/* What the pricing page and the plan comparison say about add-ons.
 *
 * docs/FAX-ROUND-3.md, section E. Both screens used to print an add-on list
 * with prices that was typed into the portal (`CATALOGUE_ADD_ONS` in
 * product-plans.ts, and before that `PLAN_ADD_ONS` in plan-catalogue.ts). A
 * price changed in the back office went on being shown at the old figure until
 * somebody shipped the portal again - on the two screens somebody reads before
 * deciding what to buy.
 *
 * The list is the server's now: `GET /api/company-addon/catalogue`, the same
 * rows the Add-ons page sells from, already narrowed to what this company's
 * plan may have and priced as its plan prices them. This file turns those rows
 * into what the two screens print.
 *
 * THERE IS NO FIGURE IN IT, and it never supplies one. Where the server sent a
 * list, every name, price, unit and one-off fee is that row's. Where nobody is
 * signed in, or the list did not arrive, the screens are given a sentence - in
 * words, with no price, no allowance and no limit in it - instead of a list.
 *
 * No React and no I/O (tests/addon-offer-test.cjs).
 */

import { cardFromCatalogue, priceLine, type CatalogueRow } from './addons';
import { formatMoney } from './billing-money';

export interface AddOnOfferRow {
  id: string;
  /* The server's name for it. */
  name: string;
  /* What it is for. Wording kept in the portal; it carries no figure. */
  summary: string;
  /* "$12.00" when the server set a price; null when it did not. */
  price: string | null;
  /* What the price is charged against - "a number a month" - or, with no
     price, the words that stand in for one ("Price not set", "Included with
     your plan"). */
  priceWords: string;
  /* "plus $25.00 once", when the server set a one-off fee. */
  oneOff: string | null;
  /* The server's sentence for why it cannot be bought here, when it cannot. */
  unavailable: string | null;
}

export type AddOnOffer =
  | { kind: 'rows'; rows: AddOnOfferRow[] }
  | { kind: 'words'; text: string };

/* The sentences that stand in for a list. None of them carries a figure, and
   the test reads them to make sure none ever does. */
export const ADD_ONS_SIGN_IN_TEXT =
  'Add-ons and their prices are set for each account. Sign in to see what can be added to your plan and what each one costs.';
export const ADD_ONS_LOADING_TEXT = 'Reading the add-ons for this account…';
export const ADD_ONS_NOT_SENT_TEXT =
  'The add-ons for this account could not be read just now, so none are listed and no price is shown. Nothing about your plan has changed.';
export const ADD_ONS_NONE_TEXT = 'No add-ons are on offer for this account.';

/**
 * The add-ons to show, or the sentence to show instead.
 *
 * `catalogue` is `readCatalogue()`'s answer: the rows, an empty list when the
 * server offers none, and null or undefined when there is no answer. `pending`
 * is true while the request is on its way. `signedIn` is false on a screen
 * nobody has signed in to, where the catalogue cannot be asked for at all.
 */
export const addOnOffer = ({
  catalogue,
  signedIn = true,
  pending = false,
}: {
  catalogue: CatalogueRow[] | null | undefined;
  signedIn?: boolean;
  pending?: boolean;
}): AddOnOffer => {
  if (!signedIn) return { kind: 'words', text: ADD_ONS_SIGN_IN_TEXT };
  if (!catalogue) return { kind: 'words', text: pending ? ADD_ONS_LOADING_TEXT : ADD_ONS_NOT_SENT_TEXT };
  if (!catalogue.length) return { kind: 'words', text: ADD_ONS_NONE_TEXT };

  return {
    kind: 'rows',
    rows: catalogue.map((row) => {
      const card = cardFromCatalogue(row);
      const line = priceLine(card);
      const fee = card.setupFee !== undefined ? formatMoney(card.setupFee) : null;
      return {
        id: card.id,
        name: card.name,
        summary: card.summary,
        price: line.kind === 'money' ? formatMoney(line.amount) : null,
        priceWords: line.kind === 'money' ? `a ${line.per}` : line.text,
        oneOff: fee ? `plus ${fee} once` : null,
        unavailable: card.purchasable || card.includedWithPlan ? null : card.reason ?? 'Not sold from this account.',
      };
    }),
  };
};
