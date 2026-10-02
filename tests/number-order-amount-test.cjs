/* Proves the amount shown for a call number is the server's, and that the
 * purchase does not depend on the server accepting the browser's figure.
 *
 * docs/FAX-ROUND-3.md, A3 and A5. The order used to charge whatever the
 * browser sent. The server now works the charge out itself and may refuse a
 * different amount - with the right one. The checkout has to survive both a
 * server that ignores what it is sent and one that refuses it:
 *
 *   no quote is NOT a price of 0 - "Pay $0 due today" for an amount nobody
 *   could read was a button that sent an order for nothing;
 *
 *   a refusal that carries the right amount is read, wherever in the body the
 *   server put it, and what the browser itself sent is not mistaken for it.
 *
 * Run by `npm run test:core`, which compiles the source fresh. To run it alone:
 *   npx esbuild src/lib/number-order-amount.ts --bundle --platform=node --format=cjs --outfile=tests/number-order-amount.build.cjs
 *   node tests/number-order-amount-test.cjs
 */

const {
  dueTodayFor,
  amountText,
  payButtonText,
  refusedAmountOf,
  amountCorrectedText,
  orderPlacedText,
  NO_QUOTE_TEXT,
} = require('./number-order-amount.build.cjs');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

/* --- the quote --- */

const QUOTE = { original_price: 4, prorated_cost: 2.13, remaining_days: 16, plan_expiration_date: '2026-10-18', package_type: 'local', package_uuid: 'pkg-1' };
check('one number: its share of the period', dueTodayFor(QUOTE, 1), 2.13);
check('three numbers: three shares, to the cent', dueTodayFor(QUOTE, 3), 6.39);
check('a one-off charge is added once, not per number', dueTodayFor({ ...QUOTE, setup_cost: 1.5 }, 3), 7.89);
check('figures sent as text are read as figures', dueTodayFor({ prorated_cost: '2.13' }, '2'), 4.26);
check('a number the plan includes is quoted at nothing, and that is a quote', dueTodayFor({ prorated_cost: 0 }, 1), 0);
check('no quote is no amount, not 0', [dueTodayFor(undefined, 1), dueTodayFor(null, 2), dueTodayFor({}, 1), dueTodayFor({ prorated_cost: null }, 1), dueTodayFor({ prorated_cost: '' }, 1), dueTodayFor({ prorated_cost: 'NaN' }, 1)], [null, null, null, null, null, null]);
check('nothing chosen is no amount', [dueTodayFor(QUOTE, 0), dueTodayFor(QUOTE, undefined)], [null, null]);
check('a negative quote is not a quote', dueTodayFor({ prorated_cost: -1 }, 1), null);
check('ten cents a day does not drift', dueTodayFor({ prorated_cost: 0.1 }, 3), 0.3);

check('money, to the cent', [amountText(2.13), amountText(6), amountText(0)], ['$2.13', '$6.00', '$0.00']);
check('no amount is no text', [amountText(null), amountText(undefined), amountText(NaN)], [null, null, null]);
check('the button says the amount', payButtonText(6.39), 'Pay $6.39 due today');
check('and never "Pay $0" for an amount nobody could read', payButtonText(null), 'Pay');
check('with no quote the order cannot be paid for, and that is said', /cannot be paid for yet/.test(NO_QUOTE_TEXT), true);

/* --- a refusal that carries the right amount --- */

const refusal = (body, status = 422) => ({ response: { status, data: body } });
check('the amount in the refusal\'s data', refusedAmountOf(refusal({ success: false, message: 'The amount is not the price of this order.', data: { amount: 6.39 } })), 6.39);
check('under expected_amount', refusedAmountOf(refusal({ success: false, message: 'x', data: { expected_amount: 6.39, received_amount: 0.01 } })), 6.39);
check('what the browser sent is never read as the answer', refusedAmountOf(refusal({ success: false, message: 'x', data: { received: 0.01, received_amount: 0.01 } })), null);
check('under data.result', refusedAmountOf(refusal({ success: false, data: { message: 'x', result: { amount: 6.39 } } })), 6.39);
check('under error, as the fax endpoints write a refusal', refusedAmountOf(refusal({ success: false, error: { message: 'x', expected_amount: '6.39' } })), 6.39);
check('at the top of the body, by an unambiguous name', refusedAmountOf(refusal({ success: false, message: 'x', expected_amount: 6.39 })), 6.39);
check('a bare amount at the top is not trusted - it may be what was sent', refusedAmountOf(refusal({ success: false, message: 'x', amount: 0.01 })), null);
check('in the sentence, as the server\'s own disabled check words it', refusedAmountOf(refusal({ success: false, message: 'Amount mismatch. Expected: 6.39, Received: 0.01' })), 6.39);
check('with a dollar sign', refusedAmountOf(refusal({ success: false, message: 'Amount mismatch. Expected $6.39.' })), 6.39);
check('rounded to the cent', refusedAmountOf(refusal({ success: false, message: 'x', data: { amount: 6.3900001 } })), 6.39);
check('a refusal about something else carries none', refusedAmountOf(refusal({ success: false, message: 'Number already exists: +12135550100' })), null);
check('an amount of 0 is a real answer', refusedAmountOf(refusal({ success: false, message: 'x', data: { amount: 0 } })), 0);
check('only a 422 is read', [refusedAmountOf(refusal({ data: { amount: 6.39 } }, 500)), refusedAmountOf(refusal({ data: { amount: 6.39 } }, 200))], [null, null]);
check('no answer at all carries none', [refusedAmountOf(new Error('Network Error')), refusedAmountOf(undefined), refusedAmountOf(refusal('<html>'))], [null, null, null]);

check('what the checkout then says', amountCorrectedText(0.01, 6.39), 'This order costs $6.39 today, not $0.01. Nothing has been charged. The amount below is now the right one - pay again to go ahead.');
check('with nothing shown before, only the right amount is said', amountCorrectedText(null, 6.39), 'This order costs $6.39 today. Nothing has been charged. Pay again to go ahead.');
check('the same amount is not said to be different', amountCorrectedText(6.39, 6.39), 'This order costs $6.39 today. Nothing has been charged. Pay again to go ahead.');

/* --- as the server half was built --- */

const SERVER_SAYS = 'The amount due for this number is $2.17, not $0.50. Nothing was charged - please refresh the page and try again.';
check('the server\'s own sentence: the figure after "is", not the one after "not"', refusedAmountOf(refusal({ success: false, message: SERVER_SAYS })), 2.17);
check('for several numbers', refusedAmountOf(refusal({ success: false, message: 'The amount due for these 3 numbers is $6.51, not $2.17. Nothing was charged - please refresh the page and try again.' })), 6.51);
check('when what was sent was not a number at all', refusedAmountOf(refusal({ success: false, message: 'The amount due for this number is $2.17, not the amount that was sent. Nothing was charged - please refresh the page and try again.' })), 2.17);
check('thousands are read', refusedAmountOf(refusal({ success: false, message: 'The amount due for these 2 numbers is $1,204.50, not $3.00.' })), 1204.5);
check('a field wins over the sentence when the server sends one', refusedAmountOf(refusal({ success: false, message: SERVER_SAYS, data: { amount: 2.18 } })), 2.18);
check('its other refusals carry no amount', [
  refusedAmountOf(refusal({ success: false, message: "This number's price is not set, so it cannot be bought here." })),
  refusedAmountOf(refusal({ success: false, message: 'There are no days left in this billing period to charge a number for. Renew the plan, then buy the number.' })),
], [null, null]);

/* The server rounds one number's share to the cent and then multiplies. */
check('the sum is the server\'s: each to the cent, then times how many', [dueTodayFor({ prorated_cost: 2.165 }, 3), dueTodayFor({ prorated_cost: 2.174 }, 3), dueTodayFor({ prorated_cost: 0.005 }, 2)], [6.51, 6.51, 0.02]);

const placed = (result, message = 'Order Created Successfully') => ({ data: { success: true, data: { message, result } } });
check('the order\'s answer says what was charged', orderPlacedText(placed({ requires_action: false, amount: 2.17, monthly_price: 4, numbers: 1 })),
  'Order Created Successfully. $2.17 was charged today. From the next period it is $4.00 a month.');
check('for two numbers, the monthly price is each number\'s', orderPlacedText(placed({ amount: 4.34, monthly_price: 4, numbers: 2 })),
  'Order Created Successfully. $4.34 was charged today. From the next period each number is $4.00 a month.');
check('a server that says nothing about the charge: nothing is said about one', orderPlacedText(placed({ requires_action: false })), 'Order Created Successfully');
check('the browser\'s own sum is never put in its place', /\$/.test(orderPlacedText(placed({ requires_action: false }))), false);
check('no sentence from the server: the usual one', orderPlacedText({ data: { success: true, data: { result: { amount: 1 } } } }), 'Order Created Successfully. $1.00 was charged today.');

console.log(`number-order-amount: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
