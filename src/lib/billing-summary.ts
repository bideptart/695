/* Billing ▸ Summary, as data.
 *
 * The summary screen has two tabs — "Current billing" (what am I paying, and
 * when) and "Invoice history" (what have I paid) — and this module shapes both
 * from things that already exist: a `Statement` (real or example, from
 * lib/statement.ts), the raw billing ledger, the licence counts and the saved
 * cards. Nothing here fetches, formats money or invents a figure; the screen
 * prints what comes back and `moneyOrUnavailable` says "Not available yet" for
 * anything that is null.
 *
 * Two sources, never mixed: when the statement is the example, every figure on
 * the summary is derived from that example alone — the licence counts, the
 * next-bill estimate and the payment method included — and the real plan
 * detail and cards are not consulted at all. A sample bill sitting next to a
 * real card number would be exactly the mix the honesty rules forbid.
 */

import { knownNumber, roundMoney } from './billing-money';
import type { NextBill } from './next-bill';
import { amountOf, statusOf, type BillLine, type LineStatus, type Money, type Statement } from './statement';

/* ------------------------------------------------------------ invoice list */

/* The three words the reference prints against an invoice. `Owing` covers a
   charge raised but not yet taken — processing or pending — because that is
   money the customer still has to expect to leave the account. */
export type InvoiceWord = 'Paid' | 'Owing' | 'Failed';

export const invoiceWord = (status: LineStatus | undefined): InvoiceWord | null =>
  status === 'settled' ? 'Paid' : status === 'pending' ? 'Owing' : status === 'failed' ? 'Failed' : null;

export interface InvoiceRow {
  id: string;
  date: string | null;
  amount: Money;
  /* null when the ledger row carries a status this module does not know; the
     screen prints a dash rather than guessing "Paid". */
  status: InvoiceWord | null;
  description: string;
  reference: string | null;
}

const newestFirst = (a: InvoiceRow, b: InvoiceRow): number =>
  Date.parse(String(b.date ?? '')) - Date.parse(String(a.date ?? ''));

/* One row per ledger row from /api/billing/list, every page, every period.
   The statement filters to the current period; the history does not, because
   "what have I paid" reaches back to the first invoice. */
export const invoiceRowsOf = (transactions: any[]): InvoiceRow[] =>
  (transactions ?? [])
    .map(
      (txn, i): InvoiceRow => ({
        id: String(txn?.uuid ?? txn?.bill_no ?? `row-${i}`),
        date: txn?.created_at ?? null,
        amount: amountOf(txn),
        status: invoiceWord(statusOf(txn?.status)),
        /* The free-text description where there is one, else the ledger type —
           "Plan Renew" tells a customer more than a blank cell. */
        description: String(txn?.desc || txn?.type || 'Charge'),
        reference: txn?.bill_no ? String(txn.bill_no) : null,
      }),
    )
    .sort(newestFirst);

/* The example's history is the example's own lines, flattened: every charge,
   nested add-on and payment on the sample bill becomes a row, so the tab has
   something to review. Built only from the statement passed in. */
export const invoiceRowsFromStatement = (statement: Statement): InvoiceRow[] => {
  const rows: InvoiceRow[] = [];
  let i = 0;
  const push = (line: BillLine) => {
    /* A line that only says something - it is neither a charge nor a payment,
       so it is not a row of the invoice history. */
    if (line.kind === 'info') return;
    rows.push({
      id: `${line.ref ?? 'line'}-${i++}`,
      date: line.date ?? null,
      amount: line.amount,
      status: invoiceWord(line.status),
      description: line.detail ? `${line.label} — ${line.detail}` : line.label,
      reference: line.ref ?? null,
    });
  };
  for (const section of statement.sections) {
    for (const line of section.lines) {
      push(line);
      for (const child of line.children ?? []) push(child);
    }
  }
  return rows.sort(newestFirst);
};

/* ----------------------------------------------------------- payment method */

export interface PaymentMethod {
  /* "VISA ending 4242" — brand and last four, nothing more. */
  summary: string;
  /* "09/2027", or null when the card record does not carry an expiry. */
  expiry: string | null;
  /* How many other cards are saved besides the one that gets charged. */
  others: number;
}

/* The card that will actually be charged: the primary one, else the first.
   Showing "a card is saved" when three are saved and the wrong one is primary
   would be worse than showing none. */
export const paymentMethodOf = (cards: unknown): PaymentMethod | null => {
  const list = Array.isArray(cards) ? cards : [];
  if (!list.length) return null;
  const card = list.find((c: any) => c?.is_primary === 'Y' || c?.is_primary === true) ?? list[0];
  const brand = String(card?.brand ?? 'Card').toUpperCase();
  const last4 = card?.last4 ? String(card.last4) : '••••';
  const m = knownNumber(card?.exp_month);
  const y = knownNumber(card?.exp_year);
  return {
    summary: `${brand} ending ${last4}`,
    expiry: m !== null && y !== null ? `${String(m).padStart(2, '0')}/${y}` : null,
    others: list.length - 1,
  };
};

/* The example bill was paid by card; the settled card payment's detail line
   ("Visa ending 4242") is the only payment method the example knows, and the
   only one it may show. */
export const examplePaymentMethodOf = (statement: Statement): PaymentMethod | null => {
  const payments = statement.sections.find((s) => s.id === 'payments');
  const paid = payments?.lines.find((l) => l.kind === 'credit' && l.status === 'settled' && /ending/i.test(String(l.detail ?? '')));
  return paid?.detail ? { summary: paid.detail, expiry: null, others: 0 } : null;
};

/* --------------------------------------------------------- current billing */

export interface LicenceCounts {
  purchased: number | null;
  assigned: number | null;
  spare: number | null;
  /* Seats actually charged for; can differ from purchased when some are free. */
  billed: number | null;
}

export interface CurrentBilling {
  example: boolean;
  plan: Statement['plan'];
  period: Statement['period'];
  nextBillDate: string | null;
  /* What the next bill is expected to be. Real: the server's `next_bill.total`
     - plan and held add-ons, before tax - where the plan detail carries
     `next_bill`; on a server that does not send it, `next_billing_amount`,
     which is the seats alone. Example: the recurring charges on the sample
     bill. */
  nextBillEstimate: Money;
  /* The server's next bill, part by part (lib/next-bill.ts), or null where the
     plan detail carries none - and always null on the example. */
  nextBill: NextBill | null;
  /* The per-seat price behind the estimate (`original_price` on the plan
     detail is per seat, not a total); null when it did not come back. */
  nextBillPerSeat: Money;
  licences: LicenceCounts;
  /* Add-ons hanging off the plan: the lines nested under each licence, plus
     the "other services" not tied to a licence. Charges only. */
  addOns: BillLine[];
  wallet: Money;
  totalDue: Money;
  pending: Money;
  failed: Money;
}

export const addOnsOf = (statement: Statement): BillLine[] => {
  const licences = statement.sections.find((s) => s.id === 'licences');
  const other = statement.sections.find((s) => s.id === 'other');
  const nested = (licences?.lines ?? []).flatMap((l) => l.children ?? []);
  const loose = (other?.lines ?? []).filter((l) => l.kind === 'charge');
  return [...nested, ...loose];
};

export interface RealExtras {
  /* next_billing_details from /api/user/current-plan-detail */
  nextBilling?: any;
  /* license_detail from the same call */
  licenceDetail?: any;
  /* `next_bill` from the same call, as readNextBill() read it; null or absent
     when the server sends none. */
  nextBill?: NextBill | null;
}

const exampleLicences = (statement: Statement): LicenceCounts => {
  const seats = statement.plan.seats ?? 0;
  /* Seats added mid-cycle on the sample bill are bought but not yet assigned. */
  const changes = statement.sections.find((s) => s.id === 'changes');
  const added = (changes?.lines ?? []).reduce((n, l) => n + (knownNumber(l.qty) ?? 0), 0);
  return { purchased: seats + added, assigned: seats, spare: added, billed: seats + added };
};

const realLicences = (detail: any): LicenceCounts => ({
  purchased: knownNumber(detail?.total_licenses),
  assigned: knownNumber(detail?.used_licenses),
  spare: knownNumber(detail?.free_licenses),
  billed: knownNumber(detail?.payable_licenses),
});

export const summaryOf = (statement: Statement, extras: RealExtras = {}): CurrentBilling => {
  const base = {
    example: statement.example,
    plan: statement.plan,
    period: statement.period,
    nextBillDate: statement.summary.dueDate,
    addOns: addOnsOf(statement),
    wallet: statement.summary.wallet,
    totalDue: statement.summary.totalDue,
    pending: statement.summary.pending,
    failed: statement.summary.failed,
  };

  if (statement.example) {
    /* The recurring part of the sample bill: licences with their add-ons, and
       the other services. Usage and one-off changes are not next month's bill. */
    const recurring = statement.sections
      .filter((s) => s.id === 'licences' || s.id === 'other')
      .reduce((total, s) => total + (s.subtotal ?? 0), 0);
    return { ...base, nextBillEstimate: roundMoney(recurring), nextBill: null, nextBillPerSeat: null, licences: exampleLicences(statement) };
  }

  const nb = extras.nextBilling ?? {};
  const estimate = knownNumber(nb?.next_billing_amount);
  const list = knownNumber(nb?.original_price);
  const bill = extras.nextBill ?? null;
  return {
    ...base,
    /* The server's own total where it sends one - null there is "could not be
       worked out", and stays null rather than falling back to the seats. */
    nextBillEstimate: bill ? bill.total : estimate,
    nextBill: bill,
    /* `original_price` on next_billing_details is the PER-SEAT price (the Plan
       screen prints it as "price × licences = next amount"), not a list total,
       so it is shown as the unit price behind the estimate - never compared to
       the estimate as if it were a discount. */
    nextBillPerSeat: list,
    licences: realLicences(extras.licenceDetail),
  };
};
