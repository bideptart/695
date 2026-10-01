/* What a fax add-on costs, and on which axis it is measured.
 *
 * Fax is sold as a per-number ADD-ON, on every plan. Not bundled into a tier,
 * not gated behind a sales call. Two reasons, and they pull in opposite
 * directions on purpose:
 *
 *   Bundling it would make the large majority who never send a fax subsidise
 *   the few who do, and push the headline plan price up for everyone.
 *
 *   Gating it behind an enterprise tier would lose precisely the customer who
 *   needs it. Fax survives in small regulated businesses - medical, legal,
 *   insurance, freight - not in large ones. Putting it behind "contact sales"
 *   aims it away from its own market.
 *
 * NO PRICE IS TYPED IN THIS FILE. Every figure arrives as data from the
 * catalogue the product owner maintains, for the same reason `lib/addons.ts`
 * refuses to hold one: a number invented here would be budgeted against, and a
 * rate is far harder to lower later than to set correctly once. This module
 * holds the ARITHMETIC and the RULES; the catalogue holds the money.
 */

import { proratedFaxCost } from './fax-pricing';

/* ---- the metering axis ------------------------------------------------- */

export type MeteringAxis = 'page' | 'minute';

/* Measure on the axis where the cost actually varies.
 *
 * A local fax costs us nothing per minute - local line usage is already
 * bundled - so the only thing that varies with the size of a fax is how many
 * pages crossed the wire. Pages are the honest unit.
 *
 * A toll-free or international fax carries a real per-minute carrier cost,
 * identical to a call to the same destination. So it is billed per minute, at
 * the rate that already exists for calling there. Inventing a separate "fax
 * rate" for a destination we already publish a call rate for would mean two
 * numbers to keep in step, and they would drift.
 */
export const meteringAxisFor = (numberType: string | null | undefined): MeteringAxis =>
  String(numberType || '').trim().toLowerCase() === 'local' ? 'page' : 'minute';

/* ---- allowance and overage --------------------------------------------- */

export interface Allowance {
  /** Pages included each period, per LINE. */
  includedPages: number;
  /** Charged per page once the allowance is spent. */
  overagePerPage: number | null;
}

export interface AllowanceState {
  used: number;
  included: number;
  remaining: number;
  /** 0-1. Null when there is no allowance to be a fraction of. */
  fraction: number | null;
  /** True past the warning line, so somebody hears before the invoice does. */
  shouldWarn: boolean;
  exceededBy: number;
}

/* Warned at four fifths, not at the moment of overage. A meter that only speaks
   once it has started charging is a bill, not a warning. */
export const ALLOWANCE_WARN_AT = 0.8;

/* The allowance is per line per month, deliberately. Pooling it across an
   account sounds generous and behaves badly: one busy number silently eats the
   allowance of every other, and the bill arrives with no way to see which. */
export const allowanceState = (used: number, includedPages: number): AllowanceState => {
  const spent = Math.max(0, Number(used) || 0);
  const included = Math.max(0, Number(includedPages) || 0);
  const remaining = Math.max(0, included - spent);
  const exceededBy = Math.max(0, spent - included);

  return {
    used: spent,
    included,
    remaining,
    fraction: included > 0 ? spent / included : null,
    shouldWarn: included > 0 && spent / included >= ALLOWANCE_WARN_AT,
    exceededBy,
  };
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

/* What this period's usage adds to the bill, on top of the add-on's monthly
 * price. Returns null - never 0 - when a rate we need is missing, because
 * "free" and "we do not know" are different answers and only one of them is
 * safe to print on an invoice.
 */
export const usageCharge = ({
  axis,
  pages = 0,
  minutes = 0,
  allowance,
  ratePerMinute,
}: {
  axis: MeteringAxis;
  pages?: number;
  minutes?: number;
  allowance?: Allowance | null;
  ratePerMinute?: number | null;
}): number | null => {
  if (axis === 'page') {
    if (!allowance) return null;
    const { exceededBy } = allowanceState(pages, allowance.includedPages);
    if (exceededBy === 0) return 0;
    if (allowance.overagePerPage === null || !Number.isFinite(allowance.overagePerPage)) {
      return null;
    }
    return round2(exceededBy * allowance.overagePerPage);
  }

  /* Minute-metered destinations have no included allowance: the carrier charges
     us from the first second, so bundling minutes here would be giving away
     something with a hard cost. */
  if (ratePerMinute === null || ratePerMinute === undefined || !Number.isFinite(ratePerMinute)) {
    return null;
  }
  return round2(Math.max(0, Number(minutes) || 0) * ratePerMinute);
};

/* ---- what the customer is charged when they add fax to a number --------- */

export interface FaxAddOnQuote {
  /** Recurring, from the catalogue. Null when the catalogue has no price. */
  monthlyPrice: number | null;
  /** Charged today, prorated over what is left of the billing period. */
  dueToday: number | null;
  /** One-off, where the carrier charges one. */
  setupFee: number;
}

/* One charge, not two.
 *
 * The add-on carries its number. A customer who buys "fax on a number" is
 * buying one thing and should see one line on the bill - splitting it into a
 * number licence plus a fax licence bills a single decision twice, and every
 * support conversation that follows is about the second line.
 */
export const quoteFaxAddOn = ({
  monthlyPrice,
  setupFee = 0,
  planDays,
  remainingDays,
}: {
  monthlyPrice: number | null;
  setupFee?: number;
  planDays: number;
  remainingDays: number;
}): FaxAddOnQuote => {
  const prorated = proratedFaxCost(monthlyPrice, planDays, remainingDays);
  const fee = Math.max(0, Number(setupFee) || 0);

  return {
    monthlyPrice: monthlyPrice === null ? null : round2(monthlyPrice),
    dueToday: prorated === null ? null : round2(prorated + fee),
    setupFee: fee,
  };
};

/* ---- the rule that protects the invoice -------------------------------- */

export type ProvisioningState = 'provisioning' | 'active' | 'failed';

/* A number that does not exist is never billed.
 *
 * The purchase call only AUTHORIZES a card; the number is ordered afterwards and
 * may never arrive. Billing must follow the number, not the payment - otherwise
 * a customer pays a monthly fee for something they never received, which is the
 * worst failure this product can have and the hardest to notice, because the
 * charge looks exactly like a correct one.
 *
 * Written as a rule with a test rather than left as an implementation detail,
 * so a later change to the provisioning flow cannot quietly lose it.
 */
export const isBillable = (state: ProvisioningState): boolean => state === 'active';
