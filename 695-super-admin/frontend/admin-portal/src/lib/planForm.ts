/* The parts of the plan form that decide what is sent, kept away from the
 * markup so they can be held to the rules without opening the drawer.
 *
 * THE PRODUCT LINE A PLAN HAS IS THE ONE IT KEEPS. `plans.product_line` has
 * five values. The form offered four - BUSINESS, SUPPORT, SELL, AI - and fell
 * back to the first whenever it did not recognise the one a plan had. So a
 * plan on the Support ladder (CX) opened as "Business phone", and the next
 * Save wrote BUSINESS over it: the plan left its tab on the pricing page and
 * every company on it changed product. All five are offered now, a plan opens
 * on the line it has, and nothing is chosen for a new plan - whoever makes it
 * says which line it is on.
 *
 * WHAT A PLAN INCLUDES HAS A FIELD. Calling minutes, texts and MMS a month
 * (`free_calls`, `free_sms`, `free_outbound_mms`) are stored on the plan and
 * printed by the pricing page and the plan comparison, and could not be set
 * here. Each is a whole number or NOT SET - an empty box is sent as null, not
 * as 0, and a stored 0 is shown as the 0 it is.
 *
 * No figure is decided in this file.
 *
 * No React and no I/O. Proved by tests/plan-form-test.cjs.
 */

import { CYCLES, givenNumber, isOn, isProductLineKey, money, NOT_SET, PRODUCT_LINES } from "./planState";

export interface Option {
  label: string;
  value: string;
}

/** Every product line a plan can be on, in the tenant portal's order and with
    its names. */
export const productLineOptions = (): Option[] => PRODUCT_LINES.map((line) => ({ label: line.label, value: line.key }));

/** The option a plan opens on: its own line. Null for a new plan (nothing is
    chosen for it) - and for a stored value this form does not know, which is
    then asked for rather than replaced by a guess. */
export const productLineOption = (row: unknown): Option | null => {
  const raw = String((row as { product_line?: unknown } | null | undefined)?.product_line ?? "").trim().toUpperCase();
  if (!isProductLineKey(raw)) return null;
  return productLineOptions().find((option) => option.value === raw) ?? null;
};

/** What is sent as `product_line`: the option's own value, or undefined - the
    field is then left out and the server keeps what the plan has. It is never
    replaced by a default. */
export const productLineForPayload = (option: unknown): string | undefined => {
  const value = String((option as { value?: unknown } | null | undefined)?.value ?? "").trim().toUpperCase();
  return isProductLineKey(value) ? value : undefined;
};

/* ---- what the plan includes each month -------------------------------------------- */

export interface AllowanceField {
  /* The column on `plans`, and the form field of the same name. */
  field: "free_calls" | "free_sms" | "free_outbound_mms";
  label: string;
  unit: string;
  hint: string;
}

export const PLAN_ALLOWANCES: readonly AllowanceField[] = [
  {
    field: "free_calls",
    label: "Calling minutes included",
    unit: "minutes / mo",
    hint: "Printed on the pricing page card and in the plan comparison.",
  },
  {
    field: "free_sms",
    label: "Texts included",
    unit: "texts / mo",
    hint: "Printed on the pricing page card and in the plan comparison.",
  },
  {
    field: "free_outbound_mms",
    label: "MMS included",
    unit: "MMS / mo",
    hint: "Outbound picture messages a month.",
  },
];

/** The box's text for a stored allowance: the number, or "" when it is not
    set. A stored 0 is "0": it is what the plan says. */
export const allowanceText = (stored: unknown): string => {
  if (stored === null || stored === undefined || stored === "") return "";
  const parsed = Number(stored);
  return Number.isFinite(parsed) ? String(parsed) : "";
};

/** What is sent for an allowance: the whole number typed, or null for an
    empty box. Never a 0 nobody typed. */
export const allowanceForPayload = (typed: unknown): number | null => {
  const text = String(typed ?? "").trim();
  return /^\d{1,9}$/.test(text) ? Number(text) : null;
};

/** What is wrong with what was typed, or null. Empty is allowed: not set. */
export const allowanceProblem = (label: string, typed: unknown): string | null => {
  const text = String(typed ?? "").trim();
  if (text === "") return null;
  return /^\d{1,9}$/.test(text) ? null : `${label} must be a whole number, 0 or more - or left empty for not set.`;
};

/** In words, for the read-only places: "500", or "not set". */
export const allowanceWords = (stored: unknown): string => allowanceText(stored) || "not set";

/* ---- sold by sales only ------------------------------------------------------------ */

export const SALES_LED_LABEL = "Sold by sales only";
export const SALES_LED_ON = "The pricing page still prints the price, and the card's button reads Talk to sales in place of Buy now and Start free trial.";
export const SALES_LED_OFF = "The card offers Buy now, and Start free trial when the plan has a trial.";

export const salesLedFromRow = (row: unknown): boolean => isOn((row as { sales_led?: unknown } | null | undefined)?.sales_led);

/* ---- the price preview --------------------------------------------------------
 *
 * "What the customer will see", under the price fields: each cycle's price as
 * it follows from the monthly price typed above it. With no monthly price
 * typed there is no price to preview, and it says "not set" - it used to say
 * $0.00 four times over, which is the price of a free plan. A monthly price of
 * 0 IS a free plan and reads "Free". */

export interface PreviewTerm {
  months: number;
  label: string;
  /* What a company pays for the cycle: a figure, "Free", or "not set". */
  pays: string;
  /* The undiscounted price struck through beside it, when a discount applies. */
  struck: string | null;
  /* The line under the figure: "per month", "$15.00 / mo". */
  per: string | null;
  set: boolean;
}

const typedPrice = (typed: unknown): number | null => {
  const parsed = givenNumber(typed);
  return parsed === null || parsed < 0 ? null : parsed;
};

export const pricePreview = (input: {
  monthly: unknown;
  monthlyDiscountOn: boolean;
  monthlyDiscountPrice: unknown;
  annualDiscountOn: boolean;
  annualDiscountPrice: unknown;
  pool: boolean;
}): PreviewTerm[] => {
  const monthly = typedPrice(input.monthly);
  /* A pool is bought a month at a time: the longer cycles would be prices
     nobody is offered. */
  const cycles = input.pool ? CYCLES.filter((cycle) => cycle.months === 1) : CYCLES;
  return cycles.map((cycle) => {
    if (monthly === null) return { months: cycle.months, label: cycle.label, pays: NOT_SET, struck: null, per: null, set: false };
    if (monthly === 0) return { months: cycle.months, label: cycle.label, pays: "Free", struck: null, per: null, set: true };
    const full = monthly * cycle.months;
    const discountOn = cycle.months === 1 ? input.monthlyDiscountOn : cycle.months === 12 ? input.annualDiscountOn : false;
    const discounted = discountOn ? typedPrice(cycle.months === 1 ? input.monthlyDiscountPrice : input.annualDiscountPrice) : null;
    const pays = discounted !== null && discounted > 0 && discounted < full ? discounted : full;
    return {
      months: cycle.months,
      label: cycle.label,
      pays: money(pays),
      struck: pays < full ? money(full) : null,
      per: cycle.months === 1 ? (input.pool ? "for the whole pool" : "per month") : `$${(pays / cycle.months).toFixed(2)} / mo`,
      set: true,
    };
  });
};

/** Under "Discount the annual price": what a full year comes to. */
export const fullYearWords = (monthlyTyped: unknown): string => {
  const monthly = typedPrice(monthlyTyped);
  if (monthly === null) return "Follows the monthly price, which is not set";
  if (monthly === 0) return "The plan is free";
  return `Full year is ${money(monthly * 12)}`;
};

/* ---- leaving the form with the plan changed ------------------------------------ */

/** The question asked before the plan form is left, or null when nothing in
    it differs from what it opened with. */
export const planFormLeaveQuestion = (changed: boolean, isNew: boolean): string | null =>
  !changed ? null : isNew ? "This new plan is not saved. Leave without saving it?" : "Changes to this plan are not saved. Leave without saving them?";
