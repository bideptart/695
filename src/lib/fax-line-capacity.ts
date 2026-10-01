/* How many fax lines this company may still add.
 *
 * Fax is sold as a licence per line (docs/FAX-LICENCE-MODEL.md). Buying the
 * add-on buys CAPACITY - a licence - and adding a fax line to a person uses
 * one. That split is what lets an admin buy ten up front and hand them out over
 * a month without returning to Billing each time.
 *
 * Capacity is three numbers, and the SERVER counts all three:
 *
 *   held      the licences on the company's `fax` add-on rows (what was paid for)
 *   consumed  its fax numbers that are not released (what is in use)
 *   spare     held - consumed, never below 0
 *
 * This file used to work them out itself, from the add-on rows and the numbers
 * list. `POST /api/fax/licence` answers with them now, so the two requests and
 * the subtraction are gone and what is left is what was always the point: the
 * state those numbers put the company in, and the sentence that says it.
 *
 * NOTHING HERE INVENTS A ZERO. A number the server did not send is `null`, and
 * the dialog renders that as "checking…" rather than as "none left". The
 * failure this avoids is specific and expensive: an answer that has not
 * arrived looks exactly like an answer of nothing, so an admin who already
 * owns five spare licences would be told to buy an eleventh.
 */

/** The catalogue key. Same string as the server's `addon_catalogue.addon_key`,
    which is what the add-on quote and purchase are asked for. */
export const FAX_ADDON_KEY = 'fax';

export type CapacityState =
  | 'unknown' /* still loading, or the request failed - never say "none" */
  | 'spare' /* at least one licence free */
  | 'none' /* licences held, all of them in use */
  | 'unlicensed'; /* none held */

export interface FaxCapacity {
  state: CapacityState;
  held: number | null;
  consumed: number | null;
  spare: number | null;
}

const known = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

/* `licence` is the server's answer as lib/fax-licence.ts reads it, or anything
   else carrying the three counts. A missing answer, or a missing count, makes
   the whole thing unknown - a half-answer here is worse than none, because it
   would be acted on. */
export const faxCapacity = (
  licence: { held?: number | null; consumed?: number | null; spare?: number | null } | null | undefined,
): FaxCapacity => {
  const held = known(licence?.held);
  const consumed = known(licence?.consumed);
  const spare = known(licence?.spare);

  if (held === null || spare === null) return { state: 'unknown', held, consumed, spare: null };

  /* "Never bought one" and "bought some, all in use" are different sentences
     to a customer, and conflating them produces the wrong offer: one needs
     explaining, the other just needs a button. */
  if (spare > 0) return { state: 'spare', held, consumed, spare };
  if (held === 0) return { state: 'unlicensed', held, consumed, spare: 0 };
  return { state: 'none', held, consumed, spare: 0 };
};

/* What the dialog says about capacity, before it says anything about price.
   Deliberately returns the sentence rather than a code, so the wording lives
   next to the state that justifies it and the two cannot drift. */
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

/* The three counts in one line, for the Add-ons card and the Billing page:
   "3 held · 2 in use · 1 spare". `consumed` can be missing on its own; then
   only what is known is said. Unknown is said as unknown. */
export const capacitySummary = (capacity: FaxCapacity, loading = false): string => {
  if (capacity.state === 'unknown') return loading ? 'Checking…' : 'Could not be read just now';
  const parts = [`${capacity.held} held`];
  if (capacity.consumed !== null) parts.push(`${capacity.consumed} in use`);
  parts.push(`${capacity.spare} spare`);
  return parts.join(' · ');
};
