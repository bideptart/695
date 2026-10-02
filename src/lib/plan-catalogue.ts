/* How a plan's allowances are read and said. NO PLAN, PRICE, ALLOWANCE OR RATE
 * IS LISTED IN THIS FILE.
 *
 * It used to open with `PLANS`: four plans - Basic, Starter, Professional,
 * Ultimate - with a monthly price, the minutes and texts each included and
 * what a minute or a text cost past them, typed in beside each, and
 * `planByName` / `ratesForPlan` / `yearlySavingPercent` to read them. No screen
 * read any of it any more; the screens take plans from the plan records
 * (`GET /api/plan/list`) and the company's own plan detail. A price list that
 * nobody keeps up is how a screen ends up quoting a figure the bill does not
 * charge, so it is gone rather than left for the next screen to find.
 * (tests/no-typed-plan-prices-test.cjs fails if a plan list or a plan price is
 * typed into this file again.)
 *
 * What is left is how an allowance is told apart from "unlimited" and from
 * "nothing was sent", which every billing screen needs and none should redo.
 *
 * UNLIMITED IS NOT A BIG NUMBER
 *
 * The trap this file exists to avoid. The obvious ways to store an unlimited
 * allowance are all wrong in the same direction:
 *
 *   0 means every minute is charged from the first one
 *   null or undefined becomes NaN in arithmetic, and NaN comparisons are false,
 *     so "used > included" is false and it silently looks free - until some
 *     other sum turns NaN into a charge
 *   999999 works until somebody genuinely passes it
 *
 * So unlimited is its own value, `UNLIMITED`, and every function that reads an
 * allowance has to decide what to do with it rather than doing arithmetic on it
 * by accident. Getting this wrong bills an unlimited customer for calls they
 * were promised free, which is the worst billing bug there is: it looks correct
 * to us and outrageous to them.
 */

export const UNLIMITED = 'unlimited' as const;
export type Allowance = number | typeof UNLIMITED;

export const isUnlimited = (allowance: Allowance | undefined | null): boolean =>
  allowance === UNLIMITED;

/* How many units remain. Unlimited always has more, and says so honestly rather
   than returning a number somebody might print on a screen. */
export const allowanceLeft = (allowance: Allowance, used: number): Allowance => {
  if (isUnlimited(allowance)) return UNLIMITED;
  const total = Number(allowance) || 0;
  const spent = Number(used) || 0;
  return Math.max(0, total - spent);
};

export const describeAllowance = (allowance: Allowance, unit: string): string =>
  isUnlimited(allowance) ? `Unlimited ${unit}` : `${Number(allowance).toLocaleString()} ${unit}`;

/* The same thing, but for what a PLAN INCLUDES rather than what is left.
 *
 * Zero means two completely different things in those two places. Left over,
 * zero means the allowance is spent. Included, zero means the plan never had
 * one - you pay per unit from the first one. Printing "0 minutes" on a pricing
 * table for a plan that works perfectly well reads as a mistake, so this says
 * what is actually true. */
export const describeIncludedAllowance = (allowance: Allowance, unit: string): string => {
  if (isUnlimited(allowance)) return `Unlimited ${unit}`;
  return Number(allowance) === 0 ? 'Pay as you go' : `${Number(allowance).toLocaleString()} ${unit}`;
};

/* Unlimited, as it has to be stored.
 *
 * The plan record keeps allowances as whole numbers, so unlimited needs a
 * number. Every candidate is wrong in some direction, and only one is wrong
 * SAFELY:
 *
 *   0     charges from the first minute - the opposite of unlimited
 *   NULL  becomes NaN, and NaN comparisons are false, so it looks free until
 *         some other sum quietly turns it into a charge
 *   -1    makes "used > included" true at once, so every minute bills
 *
 * A very large number is the only one that fails towards not charging: any
 * comparison against it says "still inside the allowance". So that is what is
 * stored, and this threshold is what turns it back into a word on screen.
 * Anything at or above it is unlimited - written down rather than left as a
 * magic number somebody later trims a zero from.
 */
export const UNLIMITED_STORED_THRESHOLD = 999_999_999;

export const storedAllowanceIsUnlimited = (value: unknown): boolean => {
  const n = Number(value);
  return Number.isFinite(n) && n >= UNLIMITED_STORED_THRESHOLD;
};

/* An allowance straight off the plan record, ready to show. Never prints the
   sentinel - a screen reading "999,999,999 minutes" tells a customer we do not
   know what we are doing. */
export const describeStoredAllowance = (value: unknown, unit: string): string => {
  /* Nothing at all is NOT zero. Number(null) is 0, so letting null through here
     would tell a customer their plan includes no minutes when the truth is that
     nobody told us. Checked before any conversion, because the conversion is
     what loses the difference. */
  if (value === null || value === undefined || value === '') return 'Not available yet';
  if (storedAllowanceIsUnlimited(value)) return `Unlimited ${unit}`;
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString()} ${unit}` : 'Not available yet';
};

/* How often the plan bills, from what the record stores. `plan_duration` is a
   count of months — 1 or 12 everywhere else in the product — so printing it
   bare ("Billed every 1") told a customer nothing. Null when the record does
   not carry it, so the caller can say so rather than guess "monthly". */
export const describeBillingPeriod = (planDuration: unknown): string | null => {
  if (planDuration === null || planDuration === undefined || planDuration === '') return null;
  const months = Number(planDuration);
  if (!Number.isFinite(months) || months <= 0) return null;
  if (months === 1) return 'month';
  if (months === 12) return 'year';
  return `${months} months`;
};

export const describeBillingInterval = (planDuration: unknown): string | null => {
  const period = describeBillingPeriod(planDuration);
  if (period === null) return null;
  if (period === 'month') return 'Billed monthly';
  if (period === 'year') return 'Billed yearly';
  return `Billed every ${period}`;
};
