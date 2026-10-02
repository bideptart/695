/* What buying a call number costs today, and what to do when the server says
 * the amount is something else.
 *
 * docs/FAX-ROUND-3.md, A3 and A5. The purchase (`POST /api/didw/create-order`)
 * used to charge whatever amount the browser sent. The server now works the
 * charge out itself, and either ignores the browser's figure or refuses a
 * different one. So on this side:
 *
 *   - the amount shown is the server's quote (`POST /api/did/billing-details`:
 *     what one number costs for what is left of the billing period), for the
 *     numbers chosen. No price is kept here, and with no quote there is no
 *     amount - the order cannot be paid for blind, and "$0" is never shown in
 *     its place;
 *   - the amount is still sent while a server that needs it may be running,
 *     but nothing depends on it being accepted: a refusal that carries the
 *     right amount is shown, the order is quoted again, and paying again sends
 *     the server's own figure.
 *
 * As the server half was built: an amount more than a cent away from its own
 * is answered 422 "The amount due for this number is $2.17, not $0.50. Nothing
 * was charged - please refresh the page and try again."; no amount at all is
 * accepted; and the order's answer says what was charged (`amount`), the
 * monthly price each number keeps (`monthly_price`) and how many (`numbers`).
 *
 * No React and no I/O (tests/number-order-amount-test.cjs).
 */

/* A figure the server sent, or null. '' and undefined are "not sent"; a real
   0 stays 0 - a number the plan includes is quoted at nothing, and that is a
   quote. */
const figure = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const cents = (value: number): number => Math.round(value * 100) / 100;

/**
 * What is due today for `count` numbers, by the server's quote, or null when
 * there is no quote to go by.
 *
 * `prorated_cost` is one number's share of the current billing period;
 * `setup_cost`, where a package has one, is charged once on the order.
 *
 * Summed the way the server sums it - one number's share to the cent, then
 * times how many - so that the figure shown is the figure charged and not one
 * a cent away from it.
 */
export const dueTodayFor = (billingDetails: unknown, count: unknown): number | null => {
  const quote = billingDetails as any;
  const each = figure(quote?.prorated_cost);
  const numbers = figure(count);
  if (each === null || numbers === null || numbers < 1) return null;
  return cents((Math.round(each * 100) * Math.floor(numbers)) / 100 + (figure(quote?.setup_cost) ?? 0));
};

/** "$4.50", or null when there is no amount. */
export const amountText = (amount: number | null | undefined): string | null =>
  typeof amount === 'number' && Number.isFinite(amount) && amount >= 0 ? `$${amount.toFixed(2)}` : null;

/** The checkout button. Never "Pay $0" for an amount nobody could read. */
export const payButtonText = (amount: number | null | undefined): string => {
  const text = amountText(amount);
  return text ? `Pay ${text} due today` : 'Pay';
};

export const NO_QUOTE_TEXT =
  'The price of this order could not be read just now, so it cannot be paid for yet. Go back and choose the number again, or try again in a moment.';

/* ---- a refusal that carries the right amount -------------------------------- */

/* The names the right amount may arrive under. The contract says a refusal
   carries it and does not say where, so the usual places are all looked in.
   What the browser sent is often echoed back too ("received"), and is never
   read as the answer. */
const AMOUNT_FIELDS = [
  'expected_amount',
  'expected',
  'correct_amount',
  'server_amount',
  'amount_due',
  'due_today',
  'payable_amount',
  'total_amount',
  'amount',
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const amountIn = (candidate: unknown): number | null => {
  if (!isObject(candidate)) return null;
  for (const field of AMOUNT_FIELDS) {
    const found = figure(candidate[field]);
    if (found !== null) return cents(found);
  }
  return null;
};

/* The right amount, out of the server's sentence. Its own wording is "The
   amount due for this number is $2.17, not $0.50." - the figure after "is" is
   the answer and the one after "not" is what the browser sent. An older form,
   "Expected: 4.5", is read as well. */
const amountInSentence = (said: string): number | null => {
  const due = /amount due\b[^$]*?\bis\s*\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(said);
  const expected = due ?? /expected:?\s*\$?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i.exec(said);
  if (!expected) return null;
  const parsed = Number(expected[1].replace(/,/g, ''));
  return Number.isFinite(parsed) ? cents(parsed) : null;
};

/**
 * The amount the server says this order costs, read from its refusal, or null
 * when the refusal is about something else.
 *
 * Only a 422 is read: that is what default-api answers a request it will not
 * carry out with. The server puts the amount in its sentence; a field is read
 * first all the same - in the body's `data`, then `data.result`, `error` and
 * the body itself - so that a server which sends one is not second-guessed
 * from its wording.
 */
export const refusedAmountOf = (error: unknown): number | null => {
  const response = (error as any)?.response;
  if (!response || Number(response.status) !== 422) return null;
  const body = response.data;
  if (!isObject(body)) return null;

  const data = body.data;
  const places = [data, isObject(data) ? data.result : null, body.error, isObject(body.error) ? (body.error as any).data : null];
  for (const place of places) {
    const found = amountIn(place);
    if (found !== null) return found;
  }
  /* The body itself last, and only by the unambiguous names: a bare `amount`
     at the top of a refusal is as likely to be what was sent. */
  for (const field of AMOUNT_FIELDS.filter((name) => name !== 'amount')) {
    const found = figure(body[field]);
    if (found !== null) return cents(found);
  }

  return amountInSentence(String(body.message ?? (isObject(body.error) ? (body.error as any).message : '') ?? ''));
};

/* ---- what the order's answer says ---------------------------------------------- */

/**
 * What to say once the order is taken: the server's sentence, and what it
 * charged when it says so. The figure is the server's (`amount` in the
 * order's answer) and is never this side's own sum - with none sent, nothing
 * is said about a charge.
 */
export const orderPlacedText = (response: unknown, fallback = 'Order Created Successfully'): string => {
  const body = (response as any)?.data?.data ?? (response as any)?.data ?? response;
  const message = String((isObject(body) && body.message) || '').trim() || fallback;
  const result = isObject(body) ? body.result : null;
  const charged = amountText(figure(isObject(result) ? result.amount : null) ?? figure(isObject(body) ? body.amount : null));
  if (!charged) return message;
  const monthly = amountText(figure(isObject(result) ? result.monthly_price : null));
  const numbers = figure(isObject(result) ? result.numbers : null);
  const each = monthly ? ` From the next period ${numbers !== null && numbers > 1 ? 'each number' : 'it'} is ${monthly} a month.` : '';
  return `${message.replace(/[.!]$/, '')}. ${charged} was charged today.${each}`;
};

/** What the checkout says once the server has put the amount right. */
export const amountCorrectedText = (shown: number | null | undefined, right: number): string => {
  const was = amountText(shown);
  const is = amountText(right) ?? '';
  return was && was !== is
    ? `This order costs ${is} today, not ${was}. Nothing has been charged. The amount below is now the right one - pay again to go ahead.`
    : `This order costs ${is} today. Nothing has been charged. Pay again to go ahead.`;
};
