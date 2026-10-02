/* Buying an add-on, as data.
 *
 * The server (/api/company-addon) decides every price: it quotes an add-on
 * prorated to the end of the paid period with Stripe's tax on top, and the
 * purchase sends back only the id, the quantity, the card and the quote's tax
 * id. This module shapes the quote for the dialog, builds that payload, and
 * turns the add-ons a company holds into the nested licence lines the
 * Licences page and the bill print. It never invents a figure; a missing one
 * stays null and the screen says "Not available yet".
 */

import { knownNumber, roundMoney } from './billing-money';
import type { LicenceLine } from './addons';

export interface AddonQuote {
  addon_id: string;
  name: string;
  per: string;
  qty: number;
  monthly_price: number;
  setup_fee: number;
  prorated_unit: number;
  actual_cost: number;
  sub_total: number;
  monthly_total: number;
  plan_days: number;
  remaining_days: number;
  tax_calculation_id: string | null;
  tax_amount: number;
  tax_percentage: number;
  total_amount: number;
  /* Set when Stripe could not price the tax (no billing address yet); the
     purchase then goes through untaxed, and the dialog says so. */
  tax_note: string | null;
  period_end: string | null;
  /* True when the company's plan includes this add-on at no charge. The totals
     are then 0, there is no tax, and the purchase takes no card. */
  free?: boolean;
}

/* A quote that costs nothing because the plan includes the add-on. Read off
   the server's own flag, never off a total that happens to be 0. */
export const isFreeQuote = (quote: AddonQuote | null | undefined): boolean => quote?.free === true;

export const FREE_QUOTE_TEXT =
  'Included with your plan. Nothing is charged today, and nothing is added to your bill.';

/* What is sent to take an add-on the plan includes: the id and the quantity,
   and no card, because nothing is charged. */
export const freeBuyPayloadOf = (quote: AddonQuote) => ({ addon_id: quote.addon_id, qty: quote.qty });

export interface HeldAddon {
  uuid: string;
  addon_id: string;
  name: string;
  qty: number;
  unit_price: number;
  setup_fee: number;
  per: string;
  status: 'ACTIVE' | 'CANCELLED' | 'ENDED';
  starts_at: string | null;
  ends_at: string | null;
}

/* The card the payment component hands back: a new card carries its Stripe
   payment-method id, a saved card its own uuid. Same two shapes the seat
   purchase sends. */
export interface CardChoice {
  paymentType: 'NEW_CARD' | 'SAVED_CARD';
  id?: string;
  uuid?: string;
}

export interface CardTypes {
  NEW_CARD: string;
  SAVED_CARD: string;
}

export const buyPayloadOf = (quote: AddonQuote, card: CardChoice, types: CardTypes) => {
  const fresh = card.paymentType === 'NEW_CARD';
  return {
    addon_id: quote.addon_id,
    qty: quote.qty,
    payment: {
      tax_calculation_id: quote.tax_calculation_id,
      type: fresh ? types.NEW_CARD : types.SAVED_CARD,
      /* Informational only; the server recomputes and refuses a mismatch. */
      charge_amount: quote.total_amount,
      ...(fresh ? { payment_method_id: card.id } : { card_id: card.uuid }),
    },
  };
};

export interface QuoteLine {
  label: string;
  amount: number | null;
  note?: string;
}

const unitWord = (per: string, qty: number): string => {
  const p = per === 'GB' ? 'GB' : per;
  return qty === 1 ? p : `${p}s`;
};

/* What the dialog prints under the quantity: the rest of this period for N
   units, the one-off registration where there is one, the tax, the total
   taken today and what it adds to the monthly bill from next period. */
export const quoteLines = (quote: AddonQuote | null | undefined): QuoteLine[] => {
  if (!quote) return [];
  const lines: QuoteLine[] = [];
  const days = knownNumber(quote.remaining_days);
  lines.push({
    label: `${quote.qty} × ${quote.name}, rest of this period`,
    amount: roundMoney(quote.prorated_unit * quote.qty),
    note: days !== null ? `${days} day${days === 1 ? '' : 's'} left of ${quote.plan_days}, at ${quote.monthly_price} a ${quote.per} a month` : undefined,
  });
  if (quote.setup_fee > 0) {
    lines.push({
      label: `Registration, ${quote.qty} ${unitWord(quote.per, quote.qty)}`,
      amount: roundMoney(quote.setup_fee * quote.qty),
      note: 'One-off, charged in full',
    });
  }
  lines.push({
    /* The rate is printed when the server sent one. A rate it did not send is
       not "0.00%": the tax amount beside it is still the server's, and a
       percentage of nought next to it would say no tax was charged. */
    label: quote.tax_calculation_id && knownNumber(quote.tax_percentage) !== null ? `Tax (${Number(quote.tax_percentage).toFixed(2)}%)` : 'Tax',
    amount: quote.tax_calculation_id ? roundMoney(quote.tax_amount) : null,
    note: quote.tax_note ?? undefined,
  });
  lines.push({ label: 'Total today', amount: roundMoney(quote.total_amount) });
  lines.push({
    label: 'Then, each month',
    amount: roundMoney(quote.monthly_total),
    note: 'Added to the plan bill from the next period, before tax',
  });
  return lines;
};

/* How many of one add-on the company holds, counting the ones already
   cancelled but still paid for until the period ends. */
export const heldQty = (rows: unknown, addonId: string): number =>
  (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r?.addon_id === addonId && (r?.status === 'ACTIVE' || r?.status === 'CANCELLED'))
    .reduce((n: number, r: any) => n + (knownNumber(r?.qty) ?? 0), 0);

const monthly = (r: HeldAddon): number | null => {
  const unit = knownNumber(r.unit_price);
  const qty = knownNumber(r.qty);
  return unit === null || qty === null ? null : roundMoney(unit * qty);
};

/* Nested licence lines for the Licences page: one per held add-on, monthly
   amount = qty × unit price (the recurring part; the registration fee was a
   one-off on the invoice it was charged on). Cancelled ones say when they
   end; ended ones are not shown. */
export const heldLicenceLines = (rows: unknown, formatDate: (d: string) => string = (d) => d): LicenceLine[] =>
  (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r?.status === 'ACTIVE' || r?.status === 'CANCELLED')
    .map((r: HeldAddon): LicenceLine => {
      const amount = monthly(r);
      const unit = knownNumber(r.unit_price);
      const ends = r.status === 'CANCELLED' && r.ends_at ? ` · ends ${formatDate(r.ends_at)}` : '';
      return {
        label: r.name,
        detail: `${r.qty} × ${unit === null ? '?' : `$${unit}`} a ${r.per} a month${ends}`,
        nested: true,
        qty: knownNumber(r.qty),
        rate: unit,
        amount,
      };
    });

export const heldMonthlyTotal = (rows: unknown): number | null => {
  const lines = heldLicenceLines(rows);
  if (!lines.length) return 0;
  if (lines.some((l) => l.amount === null)) return null;
  return roundMoney(lines.reduce((t, l) => t + (l.amount ?? 0), 0));
};
