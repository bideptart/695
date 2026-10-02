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

/* What a purchase makes out of date, as the query keys those things are held
 * under - each one is the key its own screen reads with, and a test
 * (tests/addon-purchase-test.cjs) reads the sources to make sure each still
 * is. The dialog used to name two keys nothing is held under
 * (`getMyPlanDetails`, `getBillingList`), so the bill, the plan detail and the
 * company's feature switches were not asked for again after a purchase.
 *
 *   companyAddons        what the company holds (Add-ons, Licences & resources)
 *   faxLicence           a fax licence bought is one more held, and one more spare
 *   useGetMyPlanDetails  the plan detail the billing screens share
 *   billingList          the ledger, as the Summary and the Statement read it
 *   getInvoice           the ledger, as the Invoices table reads it
 *   getUsersDetails      the company's feature tree: an add-on with a switch
 *                        turns it on, and the menus read the tree
 */
export const ADDON_PURCHASE_REFRESHES: string[][] = [
  ['companyAddons'],
  ['faxLicence'],
  ['useGetMyPlanDetails'],
  ['billingList'],
  ['getInvoice'],
  ['getUsersDetails'],
];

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

/* The add-on ids the company's plan includes at no charge, from the server's
   catalogue as `readCatalogue()` read it (`included` on a row is the plan's
   INCLUDED override, set in the back office). Empty when the catalogue has not
   been read: then nothing is claimed to be included. */
export const includedAddonIds = (catalogue: unknown): Set<string> =>
  new Set(
    (Array.isArray(catalogue) ? catalogue : [])
      .filter((row: any) => row?.includedWithPlan === true && typeof row?.id === 'string')
      .map((row: any) => row.id as string),
  );

export const INCLUDED_HELD_DETAIL = 'Included with your plan — not charged while you are on it';

/* Nested licence lines for the Licences page: one per held add-on, monthly
   amount = qty × unit price (the recurring part; the registration fee was a
   one-off on the invoice it was charged on). Cancelled ones say when they
   end; ended ones are not shown.

   An add-on the company's PLAN INCLUDES is not charged for: the renewal
   prices its row at nothing while the plan includes it (helpers/faxLicence:
   renewalRows), whatever price the row itself carries - the row keeps the
   catalogue's, so that it renews at that if the company moves to a plan that
   does not include it. So for an id in `included` the line carries no rate and
   no amount and says why, instead of printing the row's price as a charge. */
export const heldLicenceLines = (
  rows: unknown,
  formatDate: (d: string) => string = (d) => d,
  included: Set<string> = new Set(),
): LicenceLine[] =>
  (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r?.status === 'ACTIVE' || r?.status === 'CANCELLED')
    .map((r: HeldAddon): LicenceLine => {
      const ends = r.status === 'CANCELLED' && r.ends_at ? ` · ends ${formatDate(r.ends_at)}` : '';
      if (included.has(r.addon_id)) {
        return {
          label: r.name,
          detail: `${r.qty} × ${INCLUDED_HELD_DETAIL}${ends}`,
          nested: true,
          qty: knownNumber(r.qty),
          rate: null,
          amount: null,
        };
      }
      const amount = monthly(r);
      const unit = knownNumber(r.unit_price);
      return {
        label: r.name,
        detail: `${r.qty} × ${unit === null ? '?' : `$${unit}`} a ${r.per} a month${ends}`,
        nested: true,
        qty: knownNumber(r.qty),
        rate: unit,
        amount,
      };
    });

/* What the held add-ons come to a month: the sum of the rows that are charged.
   One the plan includes adds nothing. Null when a charged row's price is not
   known - a total with a hole in it is not a total. */
export const heldMonthlyTotal = (rows: unknown, included: Set<string> = new Set()): number | null => {
  const charged = (Array.isArray(rows) ? rows : []).filter(
    (r: any) => (r?.status === 'ACTIVE' || r?.status === 'CANCELLED') && !included.has(r?.addon_id),
  );
  if (!charged.length) return 0;
  const amounts = charged.map((r: any) => monthly(r as HeldAddon));
  if (amounts.some((a) => a === null)) return null;
  return roundMoney(amounts.reduce((t: number, a) => t + (a ?? 0), 0));
};

/* ---- what the Summary says about the add-ons a company holds --------------- */

/* The Summary's "next bill estimate" is the server's figure for the SEATS
 * (`next_billing_amount` = the seat price × the seats billed), and its add-on
 * table lists what the ledger charged this period. Neither says anything about
 * an add-on bought in an earlier period, one the plan includes, or one brought
 * in at no charge - so a company holding fax licences read "No add-ons have
 * been charged on this plan this period" under the heading "Add-ons on the
 * plan", beside an estimate that left them out without saying so.
 *
 * This is the sentence that says it: what is held and continues, by the
 * server's own names and quantities, and that it is billed apart from the
 * seats. It carries no price and no total - the Licences page prints each
 * row's own. Null when nothing held continues. A stopped add-on is paid up to
 * the end of its period and does not renew, so it is not in the sentence. */
export const heldAddonsNote = (rows: unknown): string | null => {
  const totals = new Map<string, number>();
  for (const r of (Array.isArray(rows) ? rows : []) as HeldAddon[]) {
    if (!r || r.status !== 'ACTIVE') continue;
    const name = String(r.name ?? '').trim();
    const qty = knownNumber(r.qty);
    if (!name || qty === null || qty <= 0) continue;
    totals.set(name, (totals.get(name) ?? 0) + qty);
  }
  if (!totals.size) return null;
  const list = [...totals.entries()].map(([name, qty]) => `${qty} × ${name}`).join(', ');
  return `This account holds ${list}. Add-ons are billed apart from the seats when the plan renews, so the next bill estimate above does not include them.`;
};

/* ---- held, and not on the list of add-ons on offer ------------------------ */

export interface HeldNotOffered {
  addon_id: string;
  /* The name on the held rows: the catalogue no longer gives one. */
  name: string;
  rows: HeldAddon[];
}

/* The add-ons a company holds that the server's catalogue does not list.
 *
 * The catalogue lists what is on offer (`addon_catalogue.status = A`). An
 * add-on the provider has switched off in the back office leaves it - "hidden
 * from the billing add-ons screen and cannot be bought; companies who already
 * hold it keep it" - and a held row of it goes on renewing with the plan. With
 * no card there was nothing on the page to stop it with. These are those rows,
 * grouped by add-on, so the page can show them and offer Stop.
 *
 * `offeredIds` are the ids the catalogue listed. Rows that have ended are not
 * held any more and are left out.
 */
export const heldNotOffered = (rows: unknown, offeredIds: Iterable<string>): HeldNotOffered[] => {
  const offered = new Set(offeredIds);
  const groups = new Map<string, HeldNotOffered>();
  for (const r of (Array.isArray(rows) ? rows : []) as HeldAddon[]) {
    if (!r || (r.status !== 'ACTIVE' && r.status !== 'CANCELLED')) continue;
    const id = String(r.addon_id ?? '').trim();
    if (!id || offered.has(id)) continue;
    const group = groups.get(id) ?? { addon_id: id, name: String(r.name ?? '').trim() || id, rows: [] };
    group.rows.push(r);
    groups.set(id, group);
  }
  return [...groups.values()];
};
