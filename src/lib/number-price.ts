/* What a number costs, said plainly on the screen where it is bought.
 *
 * The buy-a-number table lists prefix groups; the price of every number in a
 * group is the package price the company is actually charged for that country
 * and number type (`/api/did/billing-details` → `original_price`), billed pro
 * rata for the first period (`prorated_cost`). Those two figures are what the
 * checkout uses, so the table quotes the same source rather than a second
 * price that could drift.
 *
 * A price that is not known yet is said so — never rendered as $0, because a
 * zero reads as "free" and a customer will hold us to it. */

export interface NumberBilling {
  original_price?: unknown;
  prorated_cost?: unknown;
  remaining_days?: unknown;
}

const money = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export const NOT_AVAILABLE = 'Not available yet';

/** "$4.00 a month" for one number, or "Not available yet". */
export const monthlyPriceLabel = (billing: NumberBilling | null | undefined): string => {
  const price = money(billing?.original_price);
  return price === null ? NOT_AVAILABLE : `$${price.toFixed(2)} a month`;
};

/** The sentence under the table: what each number costs, and what the first
 *  (pro-rated) period will actually charge for it. */
export const priceNote = (billing: NumberBilling | null | undefined): string => {
  const price = money(billing?.original_price);
  if (price === null) return '';
  const first = money(billing?.prorated_cost);
  const days = money(billing?.remaining_days);
  if (first === null || first === price || days === null) {
    return `Each number costs $${price.toFixed(2)} a month.`;
  }
  return `Each number costs $${price.toFixed(2)} a month. For the ${Math.round(days)} days left in this billing period you pay $${first.toFixed(2)} per number, then the full monthly price.`;
};

/** "3 numbers × $4.00 = $12.00 a month" for the selection, or "" when
 *  nothing is selected or the price is unknown. */
export const selectionTotalLabel = (count: number, billing: NumberBilling | null | undefined): string => {
  const price = money(billing?.original_price);
  if (price === null || !Number.isFinite(count) || count <= 0) return '';
  const n = Math.floor(count);
  return `${n} number${n === 1 ? '' : 's'} × $${price.toFixed(2)} = $${(n * price).toFixed(2)} a month`;
};
