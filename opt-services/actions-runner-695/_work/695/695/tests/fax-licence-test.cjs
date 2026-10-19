/* Proves what "Add a fax line" does for each answer the server can give, and
 * that nothing in between invents a figure.
 *
 * docs/FAX-LICENCE-MODEL.md: a line needs a licence. `POST /api/fax/licence`
 * says where the company stands, and the dialog does one of five things:
 *
 *   not on sale        the server's reason, no number search
 *   a licence is spare pick a number, add the line - no payment
 *   none spare         the server's price, fee and amount due; buy ONE licence
 *                      through the add-on purchase; then add the line
 *   at the limit       said, nothing sold
 *   cannot buy         said, nothing sold
 *
 * The cases that matter most are the ones where the honest answer is "not
 * known" or "not set": they must never come out as 0, as a spare licence, or
 * as an offer to buy.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-licence.ts --bundle --platform=node --format=cjs --outfile=tests/fax-licence.build.cjs
 */

const {
  readFaxLicence,
  faxLineStep,
  licencesStillAllowed,
  faxLicenceFacts,
  waitForFaxLicence,
  faxAnswerOf,
  faxRefusalOf,
  licencePurchaseNotAllowed,
  lineAddedText,
  licenceLateText,
  lineNotAddedAfterPurchaseText,
  lineNotAddedText,
  numberNotHeldText,
  isSupplierOutOfCredit,
  supplierOutOfCreditText,
  licencePriceWords,
  setupFeeWords,
  NOT_ON_SALE_TEXT,
  CANNOT_BUY_TEXT,
  NO_ALLOWANCE_SET,
} = require('./fax-licence.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

/* The answer as default-api sends it, inside what the HTTP client holds. */
const answer = (result) => ({ data: { success: true, data: { message: 'Success', result } } });
const BASE = {
  on_sale: true, reason: null, price: 9.5, setup_fee: 2, included_pages: 700, max_pages_per_fax: 60,
  max_lines: 10, held: 2, consumed: 1, spare: 1, can_buy: true,
  plan_days: 30, remaining_days: 15, due_today_for_one: 6.75,
};
const licence = (over = {}) => readFaxLicence(answer({ ...BASE, ...over }));

/* --- reading the answer --- */
check('every figure is read as the server sent it', licence(), {
  onSale: true, reason: null, price: 9.5, setupFee: 2, includedPages: 700, maxPagesPerFax: 60,
  maxLines: 10, held: 2, consumed: 1, spare: 1, canBuy: true,
  planDays: 30, remainingDays: 15, dueTodayForOne: 6.75,
});
check('no answer is no licence, not an empty one', readFaxLicence(undefined), null);
check('nor is an answer of the wrong shape', readFaxLicence({ data: { data: { result: { rows: [] } } } }), null);
check('the answer is found without the result wrapper too', readFaxLicence({ data: { data: BASE } }).held, 2);
check('and when handed over bare', readFaxLicence(BASE).spare, 1);
check('faxAnswerOf takes the first level that has the fields', faxAnswerOf({ data: { data: { result: { lines: [] } } } }, ['lines']), { lines: [] });

/* "Not set" is null - never 0, and never a figure of ours. */
const unset = licence({ price: null, setup_fee: null, included_pages: null, max_pages_per_fax: null, max_lines: null, due_today_for_one: null });
check('a price not set is null', unset.price, null);
check('a fee not set is null', unset.setupFee, null);
check('no allowance is null', unset.includedPages, null);
check('no page limit is null', unset.maxPagesPerFax, null);
check('no limit on lines is null', unset.maxLines, null);
check('nothing due worked out is null', unset.dueTodayForOne, null);
check('fields simply missing are null too', readFaxLicence(answer({ on_sale: true, held: 0, consumed: 0, spare: 0 })).price, null);
check('an empty string is not a price', licence({ price: '' }).price, null);
/* A real nought stays a nought: a licence that costs nothing on this plan. */
check('a price of 0 is kept as 0, not turned into "not set"', licence({ price: 0 }).price, 0);
check('0 included pages is no allowance', licence({ included_pages: 0 }).includedPages, null);
check('0 lines at most is no limit, as the catalogue writes it', licence({ max_lines: 0 }).maxLines, null);
check('on sale only when the server says true', [licence({ on_sale: 1 }).onSale, licence({ on_sale: 'true' }).onSale, licence({ on_sale: undefined }).onSale], [false, false, false]);
check('may buy only when the server says true', licence({ can_buy: undefined }).canBuy, false);
check('spare is the server\'s; when it is missing it is what held and in use leave', readFaxLicence(answer({ ...BASE, spare: undefined, held: 5, consumed: 2 })).spare, 3);

/* --- what the dialog does --- */
check('no answer yet: checking, and nothing offered', faxLineStep(null), { kind: 'checking' });
check('an answer with no counts: still checking', faxLineStep(licence({ held: undefined, spare: undefined, consumed: undefined })), { kind: 'checking' });

check('not on sale: the server\'s reason',
  faxLineStep(licence({ on_sale: false, reason: 'Fax licences have no price yet.', price: null, can_buy: false })),
  { kind: 'not-on-sale', reason: 'Fax licences have no price yet.' });
check('not on sale with no reason sent still says so', faxLineStep(licence({ on_sale: false })).reason, NOT_ON_SALE_TEXT);
/* Not on sale stops new lines even when a licence happens to be spare. */
check('not on sale wins over a spare licence', faxLineStep(licence({ on_sale: false, spare: 3, held: 3, consumed: 0 })).kind, 'not-on-sale');

check('a spare licence: use it, no payment',
  faxLineStep(licence()), { kind: 'spare', note: '1 fax licence spare. This uses it — nothing extra to buy.' });
/* Somebody who owns a spare licence is never asked to buy, even if they could. */
check('spare wins over being able to buy', faxLineStep(licence({ spare: 2, held: 3, can_buy: true })).kind, 'spare');
check('spare wins over the limit', faxLineStep(licence({ held: 10, consumed: 9, spare: 1, max_lines: 10 })).kind, 'spare');

check('none spare and may buy: the server\'s price, fee and amount due',
  faxLineStep(licence({ held: 1, consumed: 1, spare: 0 })),
  { kind: 'buy', note: 'All your fax licences are in use. Adding this line buys another.', price: 9.5, setupFee: 2, dueToday: 6.75 });
check('none ever held: it buys the first',
  faxLineStep(licence({ held: 0, consumed: 0, spare: 0 })).note, 'Adding this line buys your first fax licence.');
check('figures the server did not send stay unset in the offer',
  faxLineStep(licence({ held: 0, consumed: 0, spare: 0, price: null, setup_fee: null, due_today_for_one: null })),
  { kind: 'buy', note: 'Adding this line buys your first fax licence.', price: null, setupFee: null, dueToday: null });

const full = faxLineStep(licence({ held: 10, consumed: 10, spare: 0, max_lines: 10, can_buy: false }));
check('the limit reached: said, and no purchase', [full.kind, full.maxLines], ['at-limit', 10]);
check('and it names the limit the server sent', full.reason.includes('10'), true);
check('the limit is checked before buying, so a purchase that must fail is not started',
  faxLineStep(licence({ held: 10, consumed: 10, spare: 0, max_lines: 10, can_buy: true })).kind, 'at-limit');
check('no limit set is not a limit', faxLineStep(licence({ held: 50, consumed: 50, spare: 0, max_lines: null })).kind, 'buy');

check('none spare and may not buy: the server\'s reason',
  faxLineStep(licence({ held: 1, consumed: 1, spare: 0, can_buy: false, reason: 'Add-ons can be bought once the trial has been upgraded to a paid plan.' })),
  { kind: 'cannot-buy', reason: 'Add-ons can be bought once the trial has been upgraded to a paid plan.' });
check('with no reason sent it still says so', faxLineStep(licence({ held: 1, consumed: 1, spare: 0, can_buy: false })).reason, CANNOT_BUY_TEXT);

/* --- how many more may be bought --- */
check('the limit less what is held', licencesStillAllowed(licence({ held: 7, max_lines: 10 })), 3);
check('never below nought', licencesStillAllowed(licence({ held: 12, max_lines: 10 })), 0);
check('no limit is no ceiling', licencesStillAllowed(licence({ max_lines: null })), null);
check('nor is the catalogue\'s 0', licencesStillAllowed(licence({ max_lines: 0 })), null);
check('not knowing what is held is not a ceiling of nought', licencesStillAllowed(licence({ held: undefined })), null);
check('no licence answer is no ceiling', licencesStillAllowed(null), null);

/* --- what the card and the Billing page say --- */
check('the licence in lines, in the server\'s figures', faxLicenceFacts(licence()), [
  { label: 'Fax licences', value: '2 held · 1 in use · 1 spare' },
  { label: 'Pages included', value: '700 a line, each month' },
  { label: 'Most pages in one fax', value: '60' },
  { label: 'Most licences an account may hold', value: '10' },
]);
check('no allowance is said in words, and limits not set are not printed', faxLicenceFacts(unset), [
  { label: 'Fax licences', value: '2 held · 1 in use · 1 spare' },
  { label: 'Pages included', value: NO_ALLOWANCE_SET },
]);
check('the words for no allowance carry no figure', /\d/.test(NO_ALLOWANCE_SET), false);
check('no answer says so, and nothing else', faxLicenceFacts(null), [{ label: 'Fax licences', value: 'Could not be read just now' }]);
check('thousands are grouped', faxLicenceFacts(licence({ included_pages: 1000 }))[1].value, '1,000 a line, each month');

/* --- the buy step prints the server's figures, or says they are not set --- */
check('a price is printed as money, so there are no words for it', licencePriceWords(9.5), null);
check('no price is said', licencePriceWords(null), 'Price not set');
check('a real nought is said as what it is', licencePriceWords(0), 'No charge on your plan');
check('a fee is printed as money', setupFeeWords(2), null);
check('no fee set is said', setupFeeWords(null), 'Not set');
check('a fee of nought is none', setupFeeWords(0), 'None');

/* --- waiting for a licence that was just paid for --- */
const clock = () => { let t = 0; return { now: () => t, wait: async (ms) => { t += ms; } }; };

(async () => {
  /* Arrives on the third look. */
  {
    const c = clock(); let looks = 0;
    const out = await waitForFaxLicence({
      heldBefore: 1,
      fetchLicence: async () => { looks += 1; return answer({ ...BASE, held: looks >= 3 ? 2 : 1 }); },
      intervalMs: 1000, timeoutMs: 10000, now: c.now, wait: c.wait,
    });
    check('it waits until held rises', [out.outcome, out.licence.held, looks], ['arrived', 2, 3]);
  }
  /* Already there on the first look: the purchase wrote it before answering. */
  {
    const c = clock(); let looks = 0;
    const out = await waitForFaxLicence({
      heldBefore: 1, fetchLicence: async () => { looks += 1; return answer({ ...BASE, held: 2 }); },
      intervalMs: 1000, timeoutMs: 10000, now: c.now, wait: c.wait,
    });
    check('a licence already there is found at once, with no waiting', [out.outcome, looks, c.now()], ['arrived', 1, 0]);
  }
  /* Never arrives: bounded, and reported as late - not as failed. */
  {
    const c = clock(); let looks = 0;
    const out = await waitForFaxLicence({
      heldBefore: 1, fetchLicence: async () => { looks += 1; return answer({ ...BASE, held: 1 }); },
      intervalMs: 1000, timeoutMs: 5000, now: c.now, wait: c.wait,
    });
    check('it gives up when the time is out', out.outcome, 'late');
    check('having looked a bounded number of times', looks, 6);
    check('and hands back what the server last said', out.licence.held, 1);
  }
  /* The same count is not an arrival, and neither is fewer. */
  {
    const c = clock();
    const out = await waitForFaxLicence({
      heldBefore: 3, fetchLicence: async () => answer({ ...BASE, held: 2 }),
      intervalMs: 1000, timeoutMs: 2000, now: c.now, wait: c.wait,
    });
    check('held must be MORE than it was', out.outcome, 'late');
  }
  /* A look that fails is not a purchase that failed. */
  {
    const c = clock(); let looks = 0;
    const out = await waitForFaxLicence({
      heldBefore: 0,
      fetchLicence: async () => { looks += 1; if (looks < 3) throw new Error('network'); return answer({ ...BASE, held: 1 }); },
      intervalMs: 1000, timeoutMs: 10000, now: c.now, wait: c.wait,
    });
    check('failed looks are tried again', [out.outcome, looks], ['arrived', 3]);
  }
  {
    const c = clock();
    const out = await waitForFaxLicence({
      heldBefore: 0, fetchLicence: async () => { throw new Error('network'); },
      intervalMs: 1000, timeoutMs: 3000, now: c.now, wait: c.wait,
    });
    check('and if every look fails it is late, with nothing to report', [out.outcome, out.licence], ['late', null]);
  }

  /* --- what is said afterwards --- */
  check('success names the number and the person', lineAddedText('+12125550100', 'Grace Hopper'), "+12125550100 is now Grace Hopper's fax line.");
  check('or just the number', lineAddedText('+12125550100'), '+12125550100 is now a fax line on this account.');

  const late = licenceLateText('+12125550100', true);
  check('late, payment confirmed: says it was paid for', late.includes('The fax licence has been paid for'), true);
  check('says the number was not added', late.includes('+12125550100 has not been added'), true);
  check('says nothing else was charged', late.includes('Nothing else has been charged'), true);
  check('says where the line is added once it shows, at no further cost', late.includes('Once the licence shows here as spare, add the line - there will be nothing more to pay.'), true);
  check('does not say the purchase failed', /fail/i.test(late), false);
  check('and does not call anything a success', /success|added to|is now/i.test(late), false);
  const unconfirmed = licenceLateText('+12125550100', false);
  check('late, payment not confirmed: does not claim it was paid', unconfirmed.includes('has been paid for'), false);
  check('says the payment was started and is not confirmed', unconfirmed.includes('was started and has not been confirmed yet'), true);
  check('and still that nothing else was charged', unconfirmed.includes('Nothing else has been charged'), true);

  const lost = lineNotAddedAfterPurchaseText('+12125550100', 'That number is no longer available');
  check('number gone after buying: the licence is paid for and spare', lost.startsWith('The fax licence is paid for and is spare.'), true);
  check('with the server\'s reason', lost.includes('+12125550100 could not be added: That number is no longer available.'), true);
  check('nothing else was charged, and another number uses the licence', lost.endsWith('Nothing else was charged. Choose another number - it uses the spare licence, with nothing more to pay.'), true);
  check('with no reason sent the sentence still reads', lineNotAddedAfterPurchaseText('+12125550100').includes('+12125550100 could not be added. Nothing else'), true);
  /* "No fax licence is spare." after buying one: another line took it. Calling
     it spare then would be untrue. */
  const taken = lineNotAddedAfterPurchaseText('+12125550100', 'No fax licence is spare.', 409);
  check('if the new licence has been used meanwhile it is not called spare', [/is spare/.test(taken), taken.includes('no longer spare')], [false, true]);
  check('and still nothing else was charged', taken.includes('Nothing else was charged.'), true);

  check('a spare-licence line that was refused', lineNotAddedText('+12125550100', 'Fax numbers are sold as United States local numbers only.'),
    '+12125550100 was not added: Fax numbers are sold as United States local numbers only. Nothing was charged.');
  check('it does not assert what the licences now stand at', /spare/.test(lineNotAddedText('+12125550100', 'No fax licence is spare.').replace('No fax licence is spare.', '')), false);
  check('a number that could not be held', numberNotHeldText('+12125550100', 'Reservation failed'),
    '+12125550100 could not be held: Reservation failed. Nothing was charged. Choose another number.');

  /* A refusal's sentence, wherever the server put it. */
  check('at the top, as sendError writes it', faxRefusalOf({ response: { data: { success: false, message: 'No fax licence is spare.' } } }), 'No fax licence is spare.');
  check('under error, as FaxController writes it', faxRefusalOf({ response: { data: { success: false, error: { message: 'That is not a fax number' } } } }), 'That is not a fax number');

  /* Adding a line and buying a licence are different permissions. Somebody who
     may add lines is refused at the purchase, with a 403, and the dialog has
     to say what that means - not "something went wrong". */
  const forbidden = { response: { status: 403, data: { success: false, message: 'You do not have permission to change the plan', permission: 'billing.action.change_plan' } } };
  const told = licencePurchaseNotAllowed(forbidden);
  check('the server\'s sentence comes first', told.startsWith('You do not have permission to change the plan. '), true);
  check('then that nothing was charged and no line was added', told.includes('Nothing was charged and no fax line was added.'), true);
  check('who can buy one, and where', told.includes('somebody who may change what the company pays for, on Billing \u203a Add-ons'), true);
  check('and what this person can still do', told.endsWith('Once a licence is spare you can add this line with it.'), true);
  check('a 403 with no sentence still says what it means', licencePurchaseNotAllowed({ response: { status: 403, data: {} } }).startsWith('You do not have permission to buy a fax licence. '), true);
  check('any other refusal is not this one', [licencePurchaseNotAllowed({ response: { status: 422, data: { message: 'A payment method is required.' } } }), licencePurchaseNotAllowed(new Error('Network Error')), licencePurchaseNotAllowed(undefined)], [null, null, null]);
  check('no answer at all is no sentence, not the transport\'s', faxRefusalOf(new Error('Network Error')), '');

  /* The supplier refused for want of credit on the platform's own account.
     Seen live 19 Oct 2026. Its figures are not the company's and every number
     would fail the same way. */
  const carrier = 'The carrier could not supply that number: Not enough credit for the order. Credit available: 1.12 Total cost of Order: 2.0 Your fax licence is still spare - pick another number.';
  check('the supplier\'s credit refusal is recognised', isSupplierOutOfCredit(carrier), true);
  check('an ordinary refusal is not', [isSupplierOutOfCredit('That number is no longer available'), isSupplierOutOfCredit(''), isSupplierOutOfCredit(undefined)], [false, false, false]);
  const afterBuy = supplierOutOfCreditText(true);
  check('the supplier\'s figures are never repeated', [/1\.12|2\.0|credit available/i.test(afterBuy), /1\.12|2\.0/.test(supplierOutOfCreditText(false))], [false, false]);
  check('it does not send them to another number', /another number/i.test(afterBuy), false);
  check('after buying, the licence stays spare', afterBuy.includes('stays spare'), true);
  check('without buying, nothing was charged', supplierOutOfCreditText(false).includes('Nothing was charged'), true);

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
