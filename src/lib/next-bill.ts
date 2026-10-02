/* The next bill, as the server says it will be charged.
 *
 * `POST /api/user/current-plan-detail` answers, beside everything it always
 * has, with
 *
 *     next_bill: {
 *       plan_amount,
 *       addons: [{ addon_id, name, qty, unit_price, amount, included }],
 *       addons_amount,
 *       total,
 *     }
 *
 * amounts before tax, in dollars; `null` for anything the server could not
 * work out. It is the charge the renewal will make: the plan at the price the
 * company's own terms hold (a discount included), and each add-on the company
 * holds - one its plan includes at no charge, and one it holds at a price of
 * nothing (`amount: 0, included: false`) at no charge either, which is not the
 * same thing as included. A company whose cancellation is pending is sent
 * zeros: nothing will be charged.
 *
 * Billing used to work a "next bill" out of two older fields: the list price
 * of a seat times the seats. That left a discount out, and every add-on.
 *
 * THIS FILE ADDS NOTHING UP AND SUPPLIES NO FIGURE. Each amount printed is one
 * the server sent. A part it could not work out is said in words - never as 0,
 * which on a bill is a promise. Where the answer carries no `next_bill` at all
 * (a server that does not send it yet) `readNextBill` returns null and the
 * screens keep what they showed before.
 *
 * No React and no I/O (tests/next-bill-test.cjs).
 */

import { UNAVAILABLE, formatMoney, knownNumber } from './billing-money';

export interface NextBillAddon {
  id: string;
  name: string;
  /* How many are held. Null: not sent. */
  qty: number | null;
  /* Per unit, for the period. Null: not sent. */
  unitPrice: number | null;
  /* What this add-on adds to the bill. Null: not worked out. */
  amount: number | null;
  /* The company's plan includes it: it is on the bill at no charge. */
  included: boolean;
}

export interface NextBill {
  /* The plan's seats, for the period. Null: not worked out. */
  planAmount: number | null;
  addons: NextBillAddon[];
  /* Every charged add-on together. Null: not worked out. */
  addonsAmount: number | null;
  /* Plan and add-ons, before tax. Null: not worked out. */
  total: number | null;
}

const words = (value: unknown): string => String(value ?? '').trim();

/* An amount the server sent, or null. A negative amount is not a charge. */
const amount = (value: unknown): number | null => {
  const parsed = knownNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * The next bill out of the plan detail (`result` of current-plan-detail), or
 * null when the answer carries none - the old server, or no answer yet.
 *
 * An add-on entry with neither a name nor a key cannot be put on a line and is
 * left out; nothing else is dropped, and nothing is filled in.
 */
export const readNextBill = (planDetail: unknown): NextBill | null => {
  const raw = (planDetail as { next_bill?: unknown } | null | undefined)?.next_bill;
  if (!isObject(raw)) return null;

  const addons: NextBillAddon[] = [];
  for (const entry of Array.isArray(raw.addons) ? (raw.addons as unknown[]) : []) {
    if (!isObject(entry)) continue;
    const id = words(entry.addon_id ?? entry.id);
    const name = words(entry.name) || id;
    if (!name) continue;
    addons.push({
      id,
      name,
      qty: amount(entry.qty),
      unitPrice: amount(entry.unit_price),
      amount: amount(entry.amount),
      included: entry.included === true,
    });
  }

  return {
    planAmount: amount(raw.plan_amount),
    addons,
    addonsAmount: amount(raw.addons_amount),
    total: amount(raw.total),
  };
};

/* ---- what the screens print ------------------------------------------------ */

export const NEXT_BILL_BEFORE_TAX = 'before tax';
export const NEXT_BILL_INCLUDED_TEXT = 'Included with your plan';
export const NEXT_BILL_NO_CHARGE_TEXT = 'No charge';
/* Where the screen knows a cancellation is pending. The server then sends a
   bill of zeros, and a bare "$0.00" would read as a price; this says what the
   zeros mean. */
export const NEXT_BILL_CANCELLING_SHORT = 'No further bill';
export const NEXT_BILL_CANCELLING_TEXT =
  'A cancellation is pending, so nothing will be charged when this period ends.';

export interface NextBillLine {
  key: string;
  kind: 'plan' | 'addon' | 'total';
  label: string;
  /* A second, smaller line: what the amount is made of. */
  detail: string | null;
  /* The amount as printed: money, or the words that stand in for it. */
  value: string;
  /* True when `value` is words - nothing was charged, or nothing is known. */
  inWords: boolean;
}

const money = (value: number | null): { value: string; inWords: boolean } => {
  const formatted = value === null ? null : formatMoney(value);
  return formatted === null ? { value: UNAVAILABLE, inWords: true } : { value: formatted, inWords: false };
};

/**
 * The bill, line by line: the plan, each add-on held, and the total.
 *
 * `seats` is how many seats the plan amount is for, when the screen knows it
 * (`license_detail.payable_licenses`); it is said beside the plan line and is
 * not multiplied by anything. `planName` names the plan line.
 *
 * An add-on the plan includes says so and shows no charge - not "$0.00", and
 * not the price its row carries. One that is held and charged nothing without
 * being included (an amount of 0) says "No charge" too, and is not called
 * included. An amount the server could not work out says "Not available yet",
 * on its own line and on the total.
 */
export const nextBillLines = (
  bill: NextBill,
  options: { planName?: string | null; seats?: number | null } = {},
): NextBillLine[] => {
  const seats = typeof options.seats === 'number' && Number.isFinite(options.seats) && options.seats >= 0 ? options.seats : null;
  const planName = words(options.planName) || 'Plan';
  const lines: NextBillLine[] = [
    {
      key: 'plan',
      kind: 'plan',
      label: planName,
      detail: seats === null ? null : `${seats} ${seats === 1 ? 'seat' : 'seats'}`,
      ...money(bill.planAmount),
    },
  ];

  bill.addons.forEach((addon, i) => {
    const label = addon.qty !== null ? `${addon.qty} × ${addon.name}` : addon.name;
    if (addon.included) {
      lines.push({
        key: `addon-${addon.id || i}-${i}`,
        kind: 'addon',
        label,
        detail: NEXT_BILL_INCLUDED_TEXT,
        value: NEXT_BILL_NO_CHARGE_TEXT,
        inWords: true,
      });
      return;
    }
    if (addon.amount === 0) {
      /* Held, and charged nothing. Not "included": the plan does not include
         it, the company simply holds it at no charge. */
      lines.push({
        key: `addon-${addon.id || i}-${i}`,
        kind: 'addon',
        label,
        detail: null,
        value: NEXT_BILL_NO_CHARGE_TEXT,
        inWords: true,
      });
      return;
    }
    const each = addon.unitPrice === null ? null : formatMoney(addon.unitPrice);
    lines.push({
      key: `addon-${addon.id || i}-${i}`,
      kind: 'addon',
      label,
      detail: each ? `${each} each` : null,
      ...money(addon.amount),
    });
  });

  lines.push({
    key: 'total',
    kind: 'total',
    label: `Total, ${NEXT_BILL_BEFORE_TAX}`,
    detail: null,
    ...money(bill.total),
  });
  return lines;
};

/**
 * One sentence for under a headline figure: what the total is made of.
 * "Plan $240.00 · add-ons $19.00 · before tax". A part that is not known is
 * said as not known.
 */
export const nextBillBreakdown = (bill: NextBill): string => {
  const parts = [`Plan ${money(bill.planAmount).value.replace(UNAVAILABLE, 'not available yet')}`];
  if (bill.addons.length) {
    parts.push(`add-ons ${money(bill.addonsAmount).value.replace(UNAVAILABLE, 'not available yet')}`);
  }
  parts.push(NEXT_BILL_BEFORE_TAX);
  return parts.join(' · ');
};
