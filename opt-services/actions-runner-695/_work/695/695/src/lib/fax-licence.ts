/* The fax licence, as the server reports it, and what "Add a fax line" does
 * about it.
 *
 * docs/FAX-LICENCE-MODEL.md is the specification. In short: fax is sold as a
 * licence per line, an add-on like any other. A licence is used when a fax
 * number is given to somebody and is spare again when that number is released.
 * Adding a line always uses a spare licence and is never itself a payment;
 * when none is spare the same dialog sells one first, through the add-on's own
 * purchase, and adds the line once the licence has arrived.
 *
 * EVERY FIGURE HERE IS THE SERVER'S. `POST /api/fax/licence` answers with the
 * price, the one-off fee, the pages included, the most pages in one fax, the
 * most lines a company may hold, and what one licence costs today. This file
 * reads that answer, decides which of five things the dialog should do, and
 * words what happened afterwards. It holds no price, no allowance and no
 * limit, and when the server sends none it says "not set" - a missing figure
 * is `null` here and is never turned into 0.
 *
 * No React and no I/O, so each rule has a test (tests/fax-licence-test.cjs).
 */

import { FAX_ADDON_KEY, capacityNote, capacitySummary, faxCapacity } from './fax-line-capacity';

export { FAX_ADDON_KEY };

export interface FaxLicence {
  /** False when no new licence or line may be had. Lines that exist keep working. */
  onSale: boolean;
  /** The server's sentence for why not, or for why a licence cannot be bought. */
  reason: string | null;
  /** Per line, per month. Null: not set. */
  price: number | null;
  /** Charged once when a licence is bought. Null: not set. */
  setupFee: number | null;
  /** Pages each line may send a month at no charge. Null: no allowance. */
  includedPages: number | null;
  /** The most pages one fax may carry. Null: the server sent no limit. */
  maxPagesPerFax: number | null;
  /** The most licences a company may hold. Null: no limit. */
  maxLines: number | null;
  held: number | null;
  consumed: number | null;
  spare: number | null;
  /** Whether this person may buy one more licence now. */
  canBuy: boolean;
  planDays: number | null;
  remainingDays: number | null;
  /** What buying one licence costs today, as the server works it out. */
  dueTodayForOne: number | null;
}

/* A figure the server sent, or null when it sent none. '' and undefined are
   "not sent"; so is anything that is not a number. A real 0 stays 0. */
const figure = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const count = (value: unknown): number | null => {
  const parsed = figure(value);
  return parsed === null || parsed < 0 ? null : Math.floor(parsed);
};

/* A count where the catalogue's 0 means "none" in one sense or the other:
   0 included pages is "no allowance", 0 lines at most is "no limit". Both are
   the absence of a figure, so both become null and are said in words. */
const positiveCount = (value: unknown): number | null => {
  const parsed = count(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};

const sentence = (value: unknown): string | null => {
  const text = String(value ?? '').trim();
  return text ? text : null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * The object a fax endpoint answered with, wherever the envelope put it.
 *
 * default-api's own helper wraps a success as `{ success, data: { message,
 * result } }`, which the HTTP client then holds under `.data`; FaxController
 * writes some answers straight into `data`. Rather than assume one, the first
 * level that carries any of the fields being looked for is taken.
 */
export const faxAnswerOf = (response: unknown, fields: string[]): Record<string, unknown> | null => {
  const r = response as any;
  const candidates = [r?.data?.data?.result, r?.data?.result, r?.data?.data, r?.result, r?.data, r];
  for (const candidate of candidates) {
    if (isObject(candidate) && fields.some((field) => field in candidate)) return candidate;
  }
  return null;
};

/** The licence answer, or null when there is no answer to read. */
export const readFaxLicence = (response: unknown): FaxLicence | null => {
  const raw = faxAnswerOf(response, ['on_sale', 'held', 'spare', 'can_buy']);
  if (!raw) return null;

  const held = count(raw.held);
  const consumed = count(raw.consumed);
  /* The server sends `spare`; if it ever does not, it is what the other two
     say and nothing else. */
  const spare = count(raw.spare) ?? (held !== null && consumed !== null ? Math.max(0, held - consumed) : null);

  return {
    onSale: raw.on_sale === true,
    reason: sentence(raw.reason),
    price: figure(raw.price),
    setupFee: figure(raw.setup_fee),
    includedPages: positiveCount(raw.included_pages),
    maxPagesPerFax: positiveCount(raw.max_pages_per_fax),
    maxLines: positiveCount(raw.max_lines),
    held,
    consumed,
    spare,
    canBuy: raw.can_buy === true,
    planDays: count(raw.plan_days),
    remainingDays: count(raw.remaining_days),
    dueTodayForOne: figure(raw.due_today_for_one),
  };
};

/* How many more licences this company may buy: `max_lines - held`. Null when
   there is no limit, or when what is held is not known - an unknown is not a
   ceiling of nought, and the server refuses a purchase that goes too far. */
export const licencesStillAllowed = (licence: FaxLicence | null | undefined): number | null => {
  if (!licence || licence.maxLines === null || licence.held === null) return null;
  return Math.max(0, licence.maxLines - licence.held);
};

/* ---- what the fax card and the Billing page say -------------------------- */

export interface FaxFact {
  label: string;
  value: string;
}

export const NO_ALLOWANCE_SET = 'No allowance set — every page is charged per page';

const thousands = (value: number): string => value.toLocaleString('en-US');

/**
 * The licence in a few labelled lines: how many are held, in use and spare;
 * the pages each line includes a month; the most pages one fax may carry; the
 * most licences an account may hold.
 *
 * Each figure is the server's. The allowance is always said - "no allowance
 * set" is a fact about the line, in words. The two limits are said only when
 * the server sent one: there is nothing true to print in place of a limit
 * that was not set.
 */
export const faxLicenceFacts = (licence: FaxLicence | null | undefined, loading = false): FaxFact[] => {
  const facts: FaxFact[] = [
    { label: 'Fax licences', value: capacitySummary(faxCapacity(licence), loading) },
  ];
  if (!licence) return facts;

  facts.push({
    label: 'Pages included',
    value:
      licence.includedPages !== null
        ? `${thousands(licence.includedPages)} a line, each month`
        : NO_ALLOWANCE_SET,
  });
  if (licence.maxPagesPerFax !== null) {
    facts.push({ label: 'Most pages in one fax', value: thousands(licence.maxPagesPerFax) });
  }
  if (licence.maxLines !== null) {
    facts.push({ label: 'Most licences an account may hold', value: thousands(licence.maxLines) });
  }
  return facts;
};

/* ---- what the dialog does ------------------------------------------------ */

export type FaxLineStep =
  /* No answer yet, or the request failed. Nothing is offered on a guess. */
  | { kind: 'checking' }
  /* No new line may be had: the server's reason, and no number search. */
  | { kind: 'not-on-sale'; reason: string }
  /* A licence is spare: pick a number, add the line. No payment, no card. */
  | { kind: 'spare'; note: string }
  /* None spare and one may be bought: the server's figures, then the add-on
     purchase for a quantity of one, then the line. */
  | { kind: 'buy'; note: string; price: number | null; setupFee: number | null; dueToday: number | null }
  /* The company already holds as many licences as it may: no purchase. */
  | { kind: 'at-limit'; reason: string; maxLines: number }
  /* None spare, and this person or account cannot buy one. */
  | { kind: 'cannot-buy'; reason: string };

export const NOT_ON_SALE_TEXT = 'Fax lines are not on sale on this account.';
export const CANNOT_BUY_TEXT =
  'No fax licence is spare, and one cannot be bought from this account just now.';

export const atLimitText = (maxLines: number): string =>
  `Every fax licence is in use, and this account already holds the most it may: ${maxLines}. ` +
  'Release a fax line to free a licence.';

/**
 * Which of the five things "Add a fax line" should do for this answer.
 *
 * The order matters. "Not on sale" comes first because it stops new lines even
 * when a licence happens to be spare. A spare licence comes before any talk of
 * buying, so nobody who owns one is asked for a card. The ceiling comes before
 * the purchase so that a purchase which must fail is never started.
 */
export const faxLineStep = (licence: FaxLicence | null | undefined): FaxLineStep => {
  if (!licence) return { kind: 'checking' };
  if (!licence.onSale) return { kind: 'not-on-sale', reason: licence.reason ?? NOT_ON_SALE_TEXT };

  const capacity = faxCapacity(licence);
  if (capacity.state === 'unknown') return { kind: 'checking' };
  if (capacity.state === 'spare') return { kind: 'spare', note: capacityNote(capacity) };

  if (licence.maxLines !== null && (licence.held ?? 0) >= licence.maxLines) {
    return { kind: 'at-limit', reason: atLimitText(licence.maxLines), maxLines: licence.maxLines };
  }

  if (!licence.canBuy) return { kind: 'cannot-buy', reason: licence.reason ?? CANNOT_BUY_TEXT };

  return {
    kind: 'buy',
    note: capacityNote(capacity),
    price: licence.price,
    setupFee: licence.setupFee,
    dueToday: licence.dueTodayForOne,
  };
};

/* ---- waiting for a licence that was just paid for ------------------------ */

export type LicenceWait =
  | { outcome: 'arrived'; licence: FaxLicence }
  /* Not "failed". The purchase completes by a payment webhook this browser
     cannot see, so all it knows is that the licence is not there yet. */
  | { outcome: 'late'; licence: FaxLicence | null };

/**
 * Ask for the licence until `held` is more than it was, or time runs out.
 *
 * Bounded and quiet about failure: a poll that fails is not a purchase that
 * failed, so it is tried again until the deadline. The last answer is handed
 * back either way, so what is shown afterwards is what the server last said.
 */
export const waitForFaxLicence = async ({
  heldBefore,
  fetchLicence,
  intervalMs = 3000,
  timeoutMs = 60000,
  now = () => Date.now(),
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  heldBefore: number;
  fetchLicence: () => Promise<unknown>;
  intervalMs?: number;
  timeoutMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<unknown>;
}): Promise<LicenceWait> => {
  const deadline = now() + timeoutMs;
  let last: FaxLicence | null = null;

  for (;;) {
    try {
      const licence = readFaxLicence(await fetchLicence());
      if (licence) {
        last = licence;
        if (licence.held !== null && licence.held > heldBefore) return { outcome: 'arrived', licence };
      }
    } catch {
      /* Tried again below. */
    }

    if (now() >= deadline) return { outcome: 'late', licence: last };
    await wait(intervalMs);
  }
};

/* ---- what is said afterwards --------------------------------------------- */

/** A fax endpoint's own sentence for a refusal, wherever it put it. */
export const faxRefusalOf = (error: unknown): string => {
  const e = error as any;
  return String(
    e?.response?.data?.message ?? e?.response?.data?.error?.message ?? e?.response?.data?.data?.message ?? '',
  ).trim();
};

/**
 * What the dialog says when a licence could not be bought because this person
 * may not buy one, or null when the refusal is about something else.
 *
 * Adding a fax line and buying a licence are different permissions on the
 * server: somebody who may add lines can use a spare licence, and is answered
 * 403 when the dialog tries to buy one for them. The licence answer's
 * `can_buy` does not know that - it says whether a licence is on sale to the
 * company - so the dialog only finds out at the purchase. The server's own
 * sentence is given first; then what was and was not done, and who can do it.
 */
export const licencePurchaseNotAllowed = (error: unknown): string | null => {
  if (Number((error as any)?.response?.status) !== 403) return null;
  const said = faxRefusalOf(error) || 'You do not have permission to buy a fax licence.';
  return (
    `${/[.!?]$/.test(said) ? said : `${said}.`} Nothing was charged and no fax line was added. ` +
    'A fax licence has to be bought by somebody who may change what the company pays for, on Billing \u203a Add-ons. ' +
    'Once a licence is spare you can add this line with it.'
  );
};

export const lineAddedText = (didNumber: string, personName?: string | null): string =>
  personName ? `${didNumber} is now ${personName}'s fax line.` : `${didNumber} is now a fax line on this account.`;

/* The licence was bought and has not shown up within the wait.
 *
 * What is true depends on what the purchase was told. `paymentConfirmed` is
 * the server having said the card payment succeeded (or the card challenge
 * having been cleared); without it the payment was started and nothing more
 * is known, and the sentence does not claim more. Either way: no number was
 * ordered, nothing else was charged, and the line is added from the same
 * place, with nothing more to pay, once the licence shows as spare.
 */
export const licenceLateText = (didNumber: string, paymentConfirmed: boolean): string =>
  (paymentConfirmed
    ? 'The fax licence has been paid for, but it has not appeared on the account yet. '
    : 'The payment for one fax licence was started and has not been confirmed yet, so the licence is not on the account. ') +
  `${didNumber} has not been added and no fax number was ordered. Nothing else has been charged. ` +
  'Once the licence shows here as spare, add the line - there will be nothing more to pay.';

const withStop = (detail: string): string => (detail && !/[.!?]$/.test(detail) ? `${detail}.` : detail);

/* The licence arrived, and the number could not be had. The licence is spare;
   the money bought something the company can see and use.

   One refusal is different: 409, "No fax licence is spare." Then the licence
   that was just bought has been used by another line in the meantime, and
   calling it spare would be untrue. */
export const lineNotAddedAfterPurchaseText = (
  didNumber: string,
  serverMessage?: unknown,
  status?: number,
): string => {
  const detail = withStop(String(serverMessage ?? '').trim());
  if (status === 409) {
    return (
      `The fax licence was paid for, but it is no longer spare - another line has used it. ${didNumber} was not added. ` +
      'Nothing else was charged.'
    );
  }
  return (
    `The fax licence is paid for and is spare. ${didNumber} could not be added${detail ? `: ${detail}` : '.'} ` +
    'Nothing else was charged. Choose another number - it uses the spare licence, with nothing more to pay.'
  );
};

/* The number supplier refused the order for want of credit on OUR account
   with them ("Not enough credit for the order. Credit available: 1.12 Total
   cost of Order: 2.0"). That is the platform's balance at the carrier, not the
   company's wallet, so its figures are never shown here; and every number
   would be refused the same way, so "choose another number" would be untrue.
   It lasts until the supplier account is topped up. */
export const isSupplierOutOfCredit = (serverMessage?: unknown): boolean =>
  /not enough credit|insufficient (credit|balance|funds)|credit available|balance is too low/i.test(
    String(serverMessage ?? ''),
  );

export const supplierOutOfCreditText = (afterPurchase: boolean): string =>
  'Fax numbers cannot be ordered right now: our number supplier did not complete the order. ' +
  'This is on our side, not your account balance. ' +
  (afterPurchase
    ? 'Your fax licence is paid for and stays spare, so adding a line later costs nothing more. '
    : 'Nothing was charged and your spare fax licence is untouched. ') +
  'Please try again later, or contact support if this keeps happening.';

/* A line that was to use a licence the company already had, and could not be
   added. Adding a line is never a payment, so nothing was charged whatever the
   reason; what the licences now stand at is read again rather than asserted. */
export const lineNotAddedText = (didNumber: string, serverMessage?: unknown): string => {
  const detail = withStop(String(serverMessage ?? '').trim());
  return `${didNumber} was not added${detail ? `: ${detail}` : '.'} Nothing was charged.`;
};

/* The number could not be held for the few moments the rest takes. */
export const numberNotHeldText = (didNumber: string, serverMessage?: unknown): string => {
  const detail = withStop(String(serverMessage ?? '').trim());
  return `${didNumber} could not be held${detail ? `: ${detail}` : '.'} Nothing was charged. Choose another number.`;
};

/* What the buy step prints for each of the server's three figures. A figure
   the server did not send is said in words; a real 0 is said as what it is. */
export const licencePriceWords = (price: number | null): string | null =>
  price === null ? 'Price not set' : price === 0 ? 'No charge on your plan' : null;

export const setupFeeWords = (fee: number | null): string | null =>
  fee === null ? 'Not set' : fee === 0 ? 'None' : null;

export const DUE_TODAY_UNKNOWN = 'Shown before you pay';
