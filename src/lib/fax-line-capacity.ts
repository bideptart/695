/* How many fax lines this company may still add.
 *
 * Fax is sold as a per-number add-on (docs/FAX-BILLING-MODEL.md). Buying the
 * add-on buys CAPACITY - a licence - and adding a fax line to a person spends
 * one. That split is what lets an admin buy ten up front and hand them out over
 * a month without returning to Billing each time.
 *
 * Capacity is therefore two numbers that come from two different places and
 * must be read together:
 *
 *   held      the `fax` add-on rows on the company (what was paid for)
 *   consumed  the fax-enabled numbers that exist (what was spent)
 *
 * NOTHING HERE INVENTS A ZERO. Every function returns `null` when the data it
 * needs has not arrived, and the dialog renders `null` as "checking…" rather
 * than as "none left". The failure this avoids is specific and expensive: a
 * list that has not loaded looks exactly like a list with nothing in it, so an
 * admin who already owns five spare licences would be told to buy an eleventh.
 */

import { heldQty } from './addon-purchase';

/** The catalogue key. Same string in the client catalogue and the server's
    `addon_catalogue.addon_key`, which is what lets a held row be matched. */
export const FAX_ADDON_KEY = 'fax';

export type CapacityState =
  | 'unknown' /* still loading, or the request failed - never say "none" */
  | 'spare' /* at least one licence free */
  | 'none' /* licences held, all of them spent */
  | 'unlicensed'; /* none ever bought */

export interface FaxCapacity {
  state: CapacityState;
  held: number | null;
  consumed: number | null;
  spare: number | null;
}

const countFaxNumbers = (numbers: unknown): number | null => {
  if (!Array.isArray(numbers)) return null;
  return numbers.filter((row: any) => Boolean(row?.is_fax_enabled)).length;
};

/* `heldAddons` is the company's add-on rows, `numbers` the company's DIDs.
   Either being absent makes the whole answer unknown - a half-answer here is
   worse than none, because it would be acted on. */
export const faxCapacity = (
  heldAddons: unknown,
  numbers: unknown,
): FaxCapacity => {
  const consumed = countFaxNumbers(numbers);
  const held = Array.isArray(heldAddons) ? heldQty(heldAddons, FAX_ADDON_KEY) : null;

  if (held === null || consumed === null) {
    return { state: 'unknown', held, consumed, spare: null };
  }

  const spare = Math.max(0, held - consumed);

  /* "Never bought one" and "bought some, spent them all" are different
     sentences to a customer, and conflating them produces the wrong offer:
     one needs explaining, the other just needs a button. */
  if (held === 0) return { state: 'unlicensed', held, consumed, spare: 0 };
  return { state: spare > 0 ? 'spare' : 'none', held, consumed, spare };
};

/* What the dialog says about capacity, before it says anything about price.
   Deliberately returns the sentence rather than a code, so the wording lives
   next to the arithmetic that justifies it and the two cannot drift. */
export const capacityNote = (capacity: FaxCapacity): string => {
  switch (capacity.state) {
    case 'unknown':
      return 'Checking your fax licences…';
    case 'spare':
      return capacity.spare === 1
        ? '1 fax licence spare. This uses it — nothing extra to buy.'
        : `${capacity.spare} fax licences spare. This uses one — nothing extra to buy.`;
    case 'none':
      return 'All your fax licences are in use. Adding this line buys another.';
    case 'unlicensed':
    default:
      return 'Adding this line buys your first fax licence.';
  }
};

/* Whether adding a line costs money today, on top of the number itself.
   `null` while capacity is unknown, so the dialog can withhold a figure it
   cannot yet stand behind rather than printing an optimistic one. */
export const addingSpendsNewLicence = (capacity: FaxCapacity): boolean | null =>
  capacity.state === 'unknown' ? null : capacity.state !== 'spare';
