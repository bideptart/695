/* Proves what each add-on card is allowed to claim, and what the User licences
 * view is allowed to add up.
 *
 * The case that matters most is the one that looks like a detail: "we could not
 * read your plan" and "your plan does not include this" are different answers,
 * and showing the first as the second invites somebody to buy a thing they
 * already have.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/addons.ts --bundle --platform=node --format=cjs --outfile=tests/addons.build.cjs
 */

const {
  ADD_ONS,
  GROUP_ORDER,
  addOnState,
  addOnsInGroup,
  STATE_LABEL,
  countByState,
  priceText,
  canPurchaseHere,
  estimateMonthlyCost,
  pricedAddOns,
  findAgentPlan,
  includedLines,
  userLicenceView,
  priceLine,
  PRICED_ELSEWHERE,
  faxLineCount,
  faxLineCountText,
} = require('./addons.build.cjs');
const { CATALOGUE_ADD_ONS } = require('./product-plans.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
    failed += 1;
    console.log(`FAIL  ${name}\n        expected ${b}\n        got      ${a}`);
  }
};

const addOn = (id, list = ADD_ONS) => list.find((a) => a.id === id);

/* The live ladder of 15 Sep, the fields these screens read. */
const cost = (m) => [{ type: 'MONTHLY', original_price: m }, { type: 'YEARLY', original_price: m * 12 }];
const rows = [
  { uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', billing_model: 'PER_SEAT', free_sms: 100, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 0, free_storage: '5.00', cost: cost(20) },
  { uuid: 'ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', free_sms: 500, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 1000, free_storage: '10.00', cost: cost(125) },
  { uuid: 'aiv', plan_name: 'AI voice agent', product_line: 'AI', tier: 'AI voice agent', billing_model: 'PER_SEAT', ai_call_free_minutes: 100, ai_call_rate: '0.25', cost: cost(45) },
  { uuid: 'aic', plan_name: 'AI chat agent', product_line: 'AI', tier: 'AI chat agent', billing_model: 'PER_SEAT', ai_message_free_reply: 1000, ai_message_rate: '0.02', cost: cost(25) },
  { uuid: 'ent', plan_name: 'Business phone Enterprise', product_line: 'BUSINESS', tier: 'Enterprise', billing_model: 'QUOTE', cost: cost(0) },
];

/* ---- the catalogue itself --------------------------------------------- */

is('there are add-ons to show', ADD_ONS.length > 0, true);
/* A nameless card means a catalogue id that found nothing. */
is('every one found its name', ADD_ONS.every((a) => a.name.trim().length > 0), true);
is('every one says what it replaces', ADD_ONS.every((a) => a.replaces.trim().length > 0), true);
is('every one says how it is charged', ADD_ONS.every((a) => a.billing.trim().length > 0), true);
is('any feature key given is non-empty', ADD_ONS.every((a) => a.featureKey === undefined || a.featureKey.trim().length > 0), true);
is('ids are unique', new Set(ADD_ONS.map((a) => a.id)).size, ADD_ONS.length);
is('every one belongs to a group', ADD_ONS.every((a) => GROUP_ORDER.includes(a.group)), true);
is('the groups between them hold every card', GROUP_ORDER.reduce((n, g) => n + addOnsInGroup(ADD_ONS, g).length, 0), ADD_ONS.length);

/* ---- prices come from the catalogue, not from here -------------------- */

is('toll-free is the catalogue price', addOn('toll-free').monthlyPrice, 12);
is('and charged per number', addOn('toll-free').per, 'number a month');
is('an extra number is the catalogue price', addOn('extra-number').monthlyPrice, 3);
is('international minutes are the catalogue price', addOn('international').monthlyPrice, 20);
is('storage is the catalogue price', addOn('storage').monthlyPrice, 0.5);
is('AI copilot is the catalogue price', addOn('ai-copilot').monthlyPrice, 10);
is('screen capture is the catalogue price', addOn('screen-capture').monthlyPrice, 6);
is('spam monitoring is the catalogue price', addOn('spam-watch').monthlyPrice, 15);
is('room device is the catalogue price', addOn('room-device').monthlyPrice, 8);
is('large meeting is the catalogue price', addOn('large-meeting').monthlyPrice, 25);
/* The catalogue's own wording travels with the price, so the card and the
   pricing page cannot describe the same thing two ways. */
is('the name is the catalogue name', addOn('ai-copilot').name, 'AI copilot');

/* Not orderable from this list: no price here. Porting because it is designed
   and not built; fax because it is bought with a number on another screen. */
is('fax is not available', addOn('fax').available, false);
is('and carries no price', addOn('fax').monthlyPrice, undefined);
is('porting is not available', addOn('porting').available, false);
is('and carries no price', addOn('porting').monthlyPrice, undefined);

/* ---- the AI agents are priced from the plan record -------------------- */

is('the voice agent row is found by product line and tier', findAgentPlan(rows, 'AI voice agent').uuid, 'aiv');
is('the chat agent row likewise', findAgentPlan(rows, 'AI chat agent').uuid, 'aic');
is('a business plan with the same tier text is not an AI agent', findAgentPlan([{ product_line: 'BUSINESS', tier: 'AI voice agent' }], 'AI voice agent'), null);
is('the name is accepted when the tier column is missing', findAgentPlan([{ product_line: 'AI', plan_name: 'AI voice agent' }], 'AI voice agent').plan_name, 'AI voice agent');
is('nothing is found in an empty list', findAgentPlan([], 'AI voice agent'), null);
is('or in rubbish', findAgentPlan('rows', 'AI voice agent'), null);

const priced = pricedAddOns(rows);
const voice = addOn('ai_voice', priced);
const chat = addOn('ai_chat', priced);
is('AI voice is priced from the record', voice.monthlyPrice, 45);
is('with the record\'s allowance', voice.included, 100);
is('in minutes', voice.includedUnit, 'minutes');
is('and the record\'s rate past it', voice.overageRate, 0.25);
is('and is available once its record is there', voice.available, true);
is('AI chat is priced from the record', chat.monthlyPrice, 25);
is('with its replies', chat.included, 1000);
is('and its rate', chat.overageRate, 0.02);
is('pricing does not touch the catalogue cards', addOn('toll-free', priced).monthlyPrice, 12);
is('and does not change the length', priced.length, ADD_ONS.length);

/* Before the plan list arrives, or if the record is gone, nothing is invented. */
const unpriced = pricedAddOns([]);
is('with no rows the voice agent has no price', addOn('ai_voice', unpriced).monthlyPrice, undefined);
is('and is not available', addOn('ai_voice', unpriced).available, false);
is('the static list itself carries no agent price', addOn('ai_voice').monthlyPrice, undefined);

/* A quoted record, or one without a month, is refused the same way the pricing
   page refuses it. */
const quoted = pricedAddOns([{ product_line: 'AI', tier: 'AI voice agent', billing_model: 'QUOTE', cost: cost(45) }]);
is('a quoted agent plan prints no price', addOn('ai_voice', quoted).monthlyPrice, undefined);
is('but is available, so the card says quote rather than not built', addOn('ai_voice', quoted).available, true);

/* ---- reading whether a company already has it -------------------------- */

const ai = addOn('ai-copilot');

is('a feature reported as an object with IS_SHOW true is included', addOnState({ ai: { IS_SHOW: true } }, ai), 'included');
is('IS_SHOW false is not included', addOnState({ ai: { IS_SHOW: false } }, ai), 'not-included');
/* Some features are reported as a bare object with no flag - the platform's way
   of saying "you have this". */
is('an object with no flag counts as included', addOnState({ ai: { action: {} } }, ai), 'included');
is('a plain true is included', addOnState({ ai: true }, ai), 'included');
is('a plain false is not included', addOnState({ ai: false }, ai), 'not-included');
is('a feature simply absent is not included', addOnState({ video: true }, ai), 'not-included');
/* AI voice is bought separately and has no flag, so it must never claim to be
   included just because AI copilot is. */
is('an add-on with no flag is unknown even on a full plan', addOnState({ ai: { IS_SHOW: true } }, voice), 'unknown');
/* An unbuilt add-on is neither on nor off any plan. */
is('an unbuilt add-on is unavailable whatever the plan says', addOnState({ messages: true }, addOn('porting')), 'unavailable');
/* Fax is built and on sale - with the number, on another screen. Calling it
   "Not available yet" told customers they could not have something their
   colleagues were already using. */
is('an add-on bought on another screen is not "unavailable"', addOnState({ messages: true }, addOn('fax')), 'sold-elsewhere');
is('nor does an unreadable plan change that', addOnState(null, addOn('fax')), 'sold-elsewhere');
is('and the agent card is unavailable until its record is read', addOnState({ ai: true }, addOn('ai_voice')), 'unavailable');

/* The distinction this module exists for. */
is('no plan data at all is unknown, not "no"', addOnState(null, ai), 'unknown');
is('undefined is unknown', addOnState(undefined, ai), 'unknown');
is('a non-object is unknown', addOnState('yes', ai), 'unknown');

/* ---- the wording ------------------------------------------------------ */

is('included reads plainly', STATE_LABEL.included, 'On your plan');
is('not included reads plainly', STATE_LABEL['not-included'], 'Not on your plan');
/* Never "no" when the truth is "we do not know" - and never the phrase reserved
   for things nobody can buy. */
is('unknown does not claim absence', STATE_LABEL.unknown, 'Cannot tell from your plan');
is('unavailable says not yet', STATE_LABEL.unavailable, 'Not available yet');
is('the two are different sentences', STATE_LABEL.unknown === STATE_LABEL.unavailable, false);
is('bought elsewhere says how it is bought', STATE_LABEL['sold-elsewhere'], 'Bought with the number');

/* ---- counting --------------------------------------------------------- */

const someOn = countByState({ ai: { IS_SHOW: true }, virtual_numbers: true, calling_rates: { IS_SHOW: false } }, priced);
const elsewhere = priced.filter((a) => a.soldAt).length;
const unbuilt = priced.filter((a) => !a.available && !a.soldAt).length;
const keyless = priced.filter((a) => a.available && !a.featureKey).length;
is('included are counted', someOn.included, 2);
is('switched-off ones are counted as not included', someOn.notIncluded, 1);
is('add-ons with no flag stay unknown', someOn.unknown, keyless);
is('unbuilt ones are counted apart', someOn.unavailable, unbuilt);
is('at least one add-on has no flag of its own', keyless > 0, true);
is('ones bought on another screen are counted apart, not as unbuilt', someOn.soldElsewhere, elsewhere);
is('fax is one of them', elsewhere >= 1, true);
is('the five counts cover every card', someOn.included + someOn.notIncluded + someOn.unknown + someOn.unavailable + someOn.soldElsewhere, priced.length);

const noPlan = countByState(null, priced);
is('an unreadable plan makes every built one unknown', noPlan.unknown, priced.length - unbuilt - elsewhere);
is('and claims none are included', noPlan.included, 0);
is('and claims none are excluded either', noPlan.notIncluded, 0);

/* ---- price and purchase ------------------------------------------------ */

is('a missing price is said plainly', priceText(), 'Not available yet');
/* There is no self-serve add-on purchase in this UI: the licence endpoint buys
   plan seats and takes no add-on id. */
is('nothing can be bought from this screen', canPurchaseHere(), false);

/* ---- what an add-on costs this month ---------------------------------- */

/* A made-up bundle, so the arithmetic is tested on its own and not on whatever
   the catalogue happens to say this week. */
const bundle = { id: 'x', monthlyPrice: 20, included: 8000, overageRate: 0.02 };

is('well under the allowance costs the base price', estimateMonthlyCost(bundle, 3000).total, 20);
is('exactly at the allowance is still the base price', estimateMonthlyCost(bundle, 8000).total, 20);
is('and nothing is counted as overage there', estimateMonthlyCost(bundle, 8000).overUnits, 0);

/* One minute past, and only that minute is charged - not the whole month. */
const oneOver = estimateMonthlyCost(bundle, 8001);
is('one minute over charges for one minute', oneOver.overUnits, 1);
is('at two cents', oneOver.overage, 0.02);
is('so the total is the base plus two cents', oneOver.total, 20.02);
is('a hundred minutes over', estimateMonthlyCost(bundle, 8100).overage, 2);

/* The AI voice agent, priced from the record. */
is('AI voice past its hundred minutes', estimateMonthlyCost(voice, 110).overage, 2.5);
is('and its total', estimateMonthlyCost(voice, 110).total, 47.5);
is('inside the allowance it is just the monthly price', estimateMonthlyCost(voice, 60).total, 45);

/* Rounding is done once at the end. Rounding every minute first drifts by whole
   cents across thousands of them, and a bill that misses a quote by cents is
   still a bill somebody queries. */
is('an awkward number still lands on a clean cent', estimateMonthlyCost(bundle, 8333).overage, 6.66);

/* Usage we do not know is not usage of zero - the honest answer is the base
   price, never a total implying nothing was used. */
is('no usage figure gives the base price', estimateMonthlyCost(bundle).total, 20);
is('rubbish usage does not become a charge', estimateMonthlyCost(bundle, NaN).total, 20);
is('negative usage is not a credit', estimateMonthlyCost(bundle, -500).total, 20);

/* An add-on with no price cannot have a cost worked out for it. */
is('an unpriced add-on returns nothing rather than zero', estimateMonthlyCost(addOn('fax'), 10), null);

/* ---- the User licences view ------------------------------------------- */

const std = rows[0];
const view = userLicenceView({ planRecord: std, planDetail: { plan_duration: 1 }, seats: 5 });
is('the plan is named from the record', view.planName, 'Business phone Standard');
is('seats are read', view.seats, 5);
is('the rate is the MONTHLY cost row', view.rate, 20);
is('and there is nothing to explain', view.rateNote, null);
is('seats × rate', view.monthly, 100);
is('a monthly plan is not billed yearly', view.billedYearly, false);
is('the first line is the licence', view.lines[0].label, 'Business phone Standard — 5 seats');
is('with its quantity and rate', [view.lines[0].qty, view.lines[0].rate, view.lines[0].amount], [5, 20, 100]);
is('the rest are nested', view.lines.slice(1).every((l) => l.nested === true), true);
is('and unpriced, because they are included', view.lines.slice(1).every((l) => l.amount === null), true);

/* What a seat includes, from the record's own columns, never printing the
   unlimited sentinel. */
const inc = includedLines(std);
is('each present column becomes a line', inc.map((l) => l.label), ['Domestic calling', 'Text messages', 'International landline minutes, pooled', 'AI replies', 'Recording storage']);
is('unlimited is a word, not a number', inc[0].detail, 'Unlimited minutes with each seat, each month.');
is('texts are per seat', inc[1].detail, '100 texts with each seat, each month.');
is('storage is on the account, not per seat', inc[4].detail, '5 GB on the account, each month.');
is('zero is still a figure, not "not available"', inc[3].detail, '0 replies with each seat, each month.');
is('a column the record lacks is left out', includedLines({ free_sms: 10 }).length, 1);
is('no record means no lines', includedLines(null), []);

/* One seat reads as a seat. */
is('one seat is singular', userLicenceView({ planRecord: std, seats: 1 }).lines[0].label, 'Business phone Standard — 1 seat');

/* Yearly billing: the monthly list rate is still shown, and flagged. */
const yearly = userLicenceView({ planRecord: std, planDetail: { plan_duration: 12 }, seats: 2 });
is('a yearly account is flagged', yearly.billedYearly, true);
is('and the licence line says so', yearly.lines[0].detail.includes('billed yearly'), true);

/* The refusals: no record, a quoted plan, unknown seats. */
const noRecord = userLicenceView({ planRecord: null, planDetail: { plan_name: 'Something Custom' }, seats: 3 });
is('with no record the name falls back to the plan detail', noRecord.planName, 'Something Custom');
is('and the rate is not invented', noRecord.rate, null);
is('and the reason is given', typeof noRecord.rateNote, 'string');
is('so there is no total', noRecord.monthly, null);
is('and nothing is listed as included', noRecord.lines.length, 1);

const quote = userLicenceView({ planRecord: rows[4], seats: 40 });
is('a quoted plan has no list rate', quote.rate, null);
is('and says why', quote.rateNote, 'This plan is priced on a quote, so there is no list price per seat.');
is('but the licence line still shows the seats', quote.lines[0].qty, 40);

const noSeats = userLicenceView({ planRecord: std, seats: null });
is('unknown seats are null, not zero', noSeats.seats, null);
is('so there is no total', noSeats.monthly, null);
is('and the label carries no count', noSeats.lines[0].label, 'Business phone Standard');

/* The bug this file did not catch, and now cannot miss again.
   A catalogue-backed card's `id` is the only identifier the server knows:
   /company-addon/catalogue returns rows keyed `addon_key`, held rows carry
   `addon_id`, and a purchase posts `addon_id`. The card used to be built with
   the editorial id instead, and for seven of twelve cards the two differ - so
   `sellable?.[addOn.id]` missed and five add-ons the server sells could not be
   bought from the screen at all. Assert the identity the server correlates on,
   not merely that ids are unique. */
const catalogueKeys = new Set(CATALOGUE_ADD_ONS.map((e) => e.id));
const catalogueCards = ADD_ONS.filter((a) => a.source && a.source.kind === 'catalogue');
is('every catalogue-backed card exists in the catalogue', catalogueCards.length > 0, true);
for (const card of catalogueCards) {
  is(`card id "${card.id}" is a real catalogue key`, catalogueKeys.has(card.id), true);
  is(`card id "${card.id}" matches its own source id`, card.id, card.source.id);
}
is('the seven renamed cards are addressable by catalogue key',
  ['ai-copilot', 'screen-capture', 'toll-free', 'extra-number', 'spam-watch', 'room-device', 'large-meeting']
    .every((k) => ADD_ONS.some((a) => a.id === k)), true);

/* ---- a price of zero is not a price ------------------------------------ */

/* Reported 1 Oct 2026: Internet fax beside a price of nought. The server's
   catalogue row for fax is { price: 0, per: "number", purchasable: false } -
   0 there is an unset column, not a free product. Whatever reaches the card,
   the price cell must answer in words. */
const fax = addOn('fax');
is('fax has somewhere it is bought', typeof fax.soldAt?.to, 'string');
is('and that is the people screen, where a line is added for a person', fax.soldAt.to, '/admin-settings/people');
is('the button says what it does', fax.soldAt.label, 'Add a fax line');
is('fax: the price cell is words', priceLine(fax), { kind: 'words', text: PRICED_ELSEWHERE });
is('fax: the words say where the price is, not what it is', PRICED_ELSEWHERE, 'Priced with the number');
is('fax: the words carry no figure', /[$\d]/.test(PRICED_ELSEWHERE), false);
is('fax: how it is charged says per number', /per fax number/i.test(fax.soldElsewhere), true);
is('fax: and no longer says it is not on sale', /not on sale/i.test(fax.soldElsewhere), false);
is('fax: and names no figure of its own', /\$\s?\d/.test(fax.soldElsewhere), false);

/* The server's 0 forced onto the card, every way it could arrive. */
for (const zero of [0, '0', 0.0, -1, NaN, null]) {
  is(`fax with a catalogue price of ${String(zero)} still prints no figure`,
    priceLine({ ...fax, available: true, monthlyPrice: zero }).kind, 'words');
}
/* And the guard is not special to fax: any card whose price is unset. */
const tollFree = addOn('toll-free');
is('a real price is printed as money', priceLine(tollFree), { kind: 'money', amount: 12, per: 'number a month' });
is('the same card with a price of 0 is not', priceLine({ ...tollFree, monthlyPrice: 0 }), { kind: 'words', text: 'Not available yet' });
is('nor with no price at all', priceLine({ ...tollFree, monthlyPrice: undefined }), { kind: 'words', text: 'Not available yet' });
is('an unbuilt card prints no figure whatever it carries', priceLine({ ...addOn('porting'), monthlyPrice: 9 }), { kind: 'words', text: 'Not available yet' });
is('a plan-priced card whose record is still loading says so', priceLine(addOn('ai_voice', pricedAddOns(rows).map((a) => (a.id === 'ai_voice' ? { ...a, monthlyPrice: undefined } : a))), true).text, 'Loading price…');

/* ---- how many fax lines the company has -------------------------------- */

const numbers = [
  { did_number: '+16146359495', is_fax_enabled: 1 },
  { did_number: '+12135103420', is_fax_enabled: 0 },
  { did_number: '+13105550144', is_fax_enabled: true },
  { did_number: '+15551234567', is_fax_enabled: false },
  { did_number: '+15551234568' },
];
is('fax lines are counted off the numbers list', faxLineCount(numbers), 2);
is('a list with none is nought', faxLineCount([{ is_fax_enabled: 0 }]), 0);
is('"0" from a loose serialiser is not a fax line', faxLineCount([{ is_fax_enabled: '0' }]), 0);
is('"1" is', faxLineCount([{ is_fax_enabled: '1' }]), 1);
/* A list that has not arrived is not an empty list. */
is('no list is unknown, not nought', faxLineCount(undefined), null);
is('rubbish is unknown, not nought', faxLineCount('rows'), null);

is('one reads as one', faxLineCountText(1), '1 fax line');
is('several read as several', faxLineCountText(3), '3 fax lines');
is('none reads as none', faxLineCountText(0), 'None yet');
is('still loading says so', faxLineCountText(null, true), 'Counting…');
is('a failed count never reads as none', faxLineCountText(null), 'Could not be counted just now');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
