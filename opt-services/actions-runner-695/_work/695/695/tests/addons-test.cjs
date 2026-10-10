/* Proves what each add-on card is allowed to claim, and what the User licences
 * view is allowed to add up.
 *
 * The rule that matters most: every figure on a card is the server's. A card
 * exists because `GET /api/company-addon/catalogue` listed it, its name, price,
 * unit and one-off fee are that row's, and a figure the server did not send is
 * said in words - never as 0, and never as a number kept in the portal.
 *
 * The other one looks like a detail: "we could not read your plan" and "your
 * plan does not include this" are different answers, and showing the first as
 * the second invites somebody to buy a thing they already have.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/addons.ts --bundle --platform=node --format=cjs --outfile=tests/addons.build.cjs
 */

const fs = require('fs');
const path = require('path');

const {
  GROUP_ORDER,
  addOnCards,
  addOnState,
  addOnsInGroup,
  cardFromCatalogue,
  readCatalogue,
  grantLines,
  STATE_LABEL,
  countByState,
  switchAt,
  estimateMonthlyCost,
  findAgentPlan,
  includedLines,
  userLicenceView,
  priceLine,
  quantityCeiling,
  PRICE_NOT_SET,
  INCLUDED_WITH_PLAN,
} = require('./addons.build.cjs');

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

/* The live ladder of 15 Sep, the fields these screens read. */
const cost = (m) => [{ type: 'MONTHLY', original_price: m }, { type: 'YEARLY', original_price: m * 12 }];
const rows = [
  { uuid: 'std', plan_name: 'Business phone Standard', product_line: 'BUSINESS', tier: 'Standard', billing_model: 'PER_SEAT', free_sms: 100, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 0, free_storage: '5.00', cost: cost(20) },
  { uuid: 'ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', free_sms: 500, free_calls: 999999999, intl_pool_minutes: 2000, ai_message_free_reply: 1000, free_storage: '10.00', cost: cost(125) },
  { uuid: 'aiv', plan_name: 'AI voice agent', product_line: 'AI', tier: 'AI voice agent', billing_model: 'PER_SEAT', ai_call_free_minutes: 100, ai_call_rate: '0.25', cost: cost(45) },
  { uuid: 'aic', plan_name: 'AI chat agent', product_line: 'AI', tier: 'AI chat agent', billing_model: 'PER_SEAT', ai_message_free_reply: 1000, ai_message_rate: '0.02', cost: cost(25) },
  { uuid: 'ent', plan_name: 'Business phone Enterprise', product_line: 'BUSINESS', tier: 'Enterprise', billing_model: 'QUOTE', cost: cost(0) },
];

/* What GET /api/company-addon/catalogue answers, inside the client's
   envelope. Figures chosen so that none of them is one the portal ever held. */
const answer = (addons) => ({ data: { data: { result: { addons } } } });
const SERVER_ROWS = [
  { id: 'international', name: 'International calling pool', price: 23, setup_fee: 0, per: 'seat', max_qty: 500, purchasable: true, reason: null, entitlement_key: null, grants: { intl_pool_minutes: 1500 } },
  { id: 'ai-copilot', name: 'AI Copilot', price: 11, setup_fee: 0, per: 'seat', max_qty: 500, purchasable: true, reason: null, entitlement_key: 'advance_call_management.access.TRANSCRIPTION', grants: null },
  { id: 'compliance', name: 'Messaging compliance pack', price: 10, setup_fee: 25, per: 'brand', max_qty: 20, purchasable: true, reason: null, grants: null },
  { id: 'large-meeting', name: 'Large meetings', price: 25, setup_fee: 0, per: 'account', max_qty: 1, purchasable: true, reason: null, grants: null },
  { id: 'toll-free', name: 'Toll-free number', price: 12, setup_fee: 0, per: 'number', max_qty: 0, purchasable: false, reason: 'Bought on the Numbers page, where the number itself is chosen.', grants: null },
  { id: 'fax', name: 'Fax line', price: 9.5, setup_fee: 2, per: 'number', max_qty: 10, purchasable: true, reason: null, entitlement_key: 'messages.action.send_fax', grants: { fax_included_pages: 700, fax_max_pages_per_fax: 60 } },
];
const catalogue = readCatalogue(answer(SERVER_ROWS));
const cards = addOnCards(catalogue, rows);
const card = (id, list = cards) => list.find((a) => a.id === id);

/* ---- the catalogue is the server's ------------------------------------- */

is('one card for every row the server listed, and one for each AI agent on the plan list', cards.length, SERVER_ROWS.length + 2);
is('in the server\'s order', cards.slice(0, SERVER_ROWS.length).map((a) => a.id), SERVER_ROWS.map((r) => r.id));
is('ids are unique', new Set(cards.map((a) => a.id)).size, cards.length);
is('every one belongs to a group', cards.every((a) => GROUP_ORDER.includes(a.group)), true);
is('the groups between them hold every card', GROUP_ORDER.reduce((n, g) => n + addOnsInGroup(cards, g).length, 0), cards.length);

is('the name is the server\'s', card('ai-copilot').name, 'AI Copilot');
is('the price is the server\'s', card('ai-copilot').monthlyPrice, 11);
is('and the unit', card('ai-copilot').per, 'seat');
is('how it is charged is said from that unit', card('compliance').billing, 'Charged per brand, each month.');
is('the one-off fee is the server\'s', card('compliance').setupFee, 25);
is('no fee is no fee line, not a fee of nought', card('ai-copilot').setupFee, undefined);
is('whether it can be bought is the server\'s', [card('ai-copilot').purchasable, card('toll-free').purchasable], [true, false]);
is('and why not, in its words', card('toll-free').reason, 'Bought on the Numbers page, where the number itself is chosen.');
is('the most that may be held is the server\'s', card('compliance').maxQty, 20);
is('and its 0 is "no limit", not "none"', card('toll-free').maxQty, null);

/* Change the figure on the server and the card changes with it. */
const dearer = addOnCards(readCatalogue(answer(SERVER_ROWS.map((r) => (r.id === 'ai-copilot' ? { ...r, price: 14.25, name: 'Copilot' } : r)))), rows);
is('a price changed on the server is the price on the card', card('ai-copilot', dearer).monthlyPrice, 14.25);
is('and a name changed on the server is the name on the card', card('ai-copilot', dearer).name, 'Copilot');

/* What the server does not list is not offered. */
const withoutFax = addOnCards(readCatalogue(answer(SERVER_ROWS.filter((r) => r.id !== 'fax'))), rows);
is('an add-on the server does not list has no card', card('fax', withoutFax), undefined);
is('nothing listed, nothing offered', addOnCards(readCatalogue(answer([])), []).length, 0);
is('no catalogue at all, no catalogue cards', addOnCards(null, []).length, 0);
is('an answer that is not a catalogue is "not known", not "empty"', readCatalogue({ data: { data: { result: {} } } }), null);
is('nor is no answer', readCatalogue(undefined), null);
is('while an empty list is a real answer', readCatalogue(answer([])), []);

/* An add-on this file has no words for still gets its card, from the server's
   row alone. */
const unknown = cardFromCatalogue(readCatalogue(answer([{ id: 'call-whisper', name: 'Call whisper', price: 4, setup_fee: 0, per: 'seat', max_qty: 0, purchasable: true, reason: null }]))[0]);
is('an add-on with no wording here is still a card', [unknown.name, unknown.monthlyPrice, unknown.group], ['Call whisper', 4, 'seat']);
is('with no description invented for it', [unknown.summary, unknown.replaces], ['', '']);
is('a row with no key is not a card', readCatalogue(answer([{ name: 'Nameless', price: 3 }])).length, 0);
is('nor a row with no name', readCatalogue(answer([{ id: 'x', price: 3 }])).length, 0);
is('the same key twice is one card', readCatalogue(answer([SERVER_ROWS[0], SERVER_ROWS[0]])).length, 1);

/* Grouping follows the unit when the wording does not place the card. */
is('per seat sits under the user licence', card('ai-copilot').group, 'seat');
is('per number sits with the numbers', [card('toll-free').group, card('fax').group], ['number', 'number']);
is('anything else is for the account', [card('compliance').group, card('large-meeting').group], ['account', 'account']);

/* What each one brings is the server's number. */
is('the minutes an international pool adds are the server\'s', card('international').grants[0].text.startsWith('1,500 international landline minutes'), true);
is('a grant this file cannot word is left out, not printed raw', grantLines({ something_new: 5 }), []);
is('grants that arrive as text are read', grantLines(readCatalogue(answer([{ ...SERVER_ROWS[0], grants: '{"intl_pool_minutes":900}' }]))[0].grants)[0].text.startsWith('900 '), true);
is('the fax card\'s own figures come from the fax licence, not from here', card('fax').grants, []);

/* ---- the portal holds no figure ---------------------------------------- */

/* The wording kept in the portal is not allowed to carry a price, an
   allowance or a limit. Read off the cards a catalogue with no figures
   produces: whatever digits are left came from this file. */
const bare = addOnCards(readCatalogue(answer(SERVER_ROWS.map((r) => ({ id: r.id, name: 'X', per: '', purchasable: false })))), []);
const wording = bare.map((a) => [a.summary, a.replaces, a.billing, ...(a.detail ?? [])].join(' ')).join(' ');
is('no digit and no dollar sign in the wording kept here', /[$\d]/.test(wording), false);
is('a row with no figures produces no price', bare.every((a) => a.monthlyPrice === undefined && a.setupFee === undefined), true);
is('and the card says so in words', bare.every((a) => priceLine(a).kind === 'words'), true);
/* And the price list the portal used to read is not read any more. */
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'addons.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
is('the add-ons library does not import the portal\'s own price list', /CATALOGUE_ADD_ONS|product-plans/.test(source), false);

/* ---- the AI agents are priced from the plan record -------------------- */

is('the voice agent row is found by product line and tier', findAgentPlan(rows, 'AI voice agent').uuid, 'aiv');
is('the chat agent row likewise', findAgentPlan(rows, 'AI chat agent').uuid, 'aic');
is('a business plan with the same tier text is not an AI agent', findAgentPlan([{ product_line: 'BUSINESS', tier: 'AI voice agent' }], 'AI voice agent'), null);
is('the name is accepted when the tier column is missing', findAgentPlan([{ product_line: 'AI', plan_name: 'AI voice agent' }], 'AI voice agent').plan_name, 'AI voice agent');
is('nothing is found in an empty list', findAgentPlan([], 'AI voice agent'), null);
is('or in rubbish', findAgentPlan('rows', 'AI voice agent'), null);

const voice = card('ai_voice');
const chat = card('ai_chat');
is('AI voice is priced from the record', voice.monthlyPrice, 45);
is('with the record\'s allowance', voice.included, 100);
is('in minutes', voice.includedUnit, 'minutes');
is('and the record\'s rate past it', voice.overageRate, 0.25);
is('AI chat is priced from the record', chat.monthlyPrice, 25);
is('with its replies', chat.included, 1000);
is('and its rate', chat.overageRate, 0.02);
is('a plan is not bought through the add-on purchase', [voice.purchasable, voice.source.kind], [false, 'plan']);

/* Before the plan list arrives, or if the record is gone, there is no card. */
is('with no plan rows there is no agent card', card('ai_voice', addOnCards(catalogue, [])), undefined);

/* A quoted record, or one without a month, is refused the same way the pricing
   page refuses it. */
const quoted = addOnCards(catalogue, [{ product_line: 'AI', tier: 'AI voice agent', billing_model: 'QUOTE', cost: cost(45) }]);
is('a quoted agent plan prints no price', card('ai_voice', quoted).monthlyPrice, undefined);
is('but has its card, so it can say so', Boolean(card('ai_voice', quoted)), true);

/* ---- reading whether a company already has it -------------------------- */

/* THE SWITCH IS THE SERVER'S. Which path in the company's feature tree an
   add-on turns on is the catalogue row's `entitlement_key`, set in the back
   office. The portal used to keep a path of its own for three add-ons -
   `calling_rates` for the international pool, `ai` for the copilot,
   `virtual_numbers` for an extra number - and so said "On your plan" of an
   add-on nobody had bought, because the MODULE that path belongs to was on. */
const ai = card('ai-copilot');
const intl = card('international');
const transcription = (on) => ({ advance_call_management: { IS_SHOW: true, access: { TRANSCRIPTION: on } } });

is('the switch a card reads is the row\'s entitlement_key', ai.entitlementKey, 'advance_call_management.access.TRANSCRIPTION');
is('a row with no entitlement_key has no switch', [intl.entitlementKey, card('compliance').entitlementKey], [undefined, undefined]);
is('a key changed in the back office is the key the card reads',
  cardFromCatalogue(readCatalogue(answer([{ ...SERVER_ROWS[1], entitlement_key: 'video.access.TRANSCRIPTION' }]))[0]).entitlementKey,
  'video.access.TRANSCRIPTION');
is('a blank key is no key', cardFromCatalogue(readCatalogue(answer([{ ...SERVER_ROWS[1], entitlement_key: '  ' }]))[0]).entitlementKey, undefined);

is('the switch on in the company\'s tree is included', addOnState(transcription(true), ai), 'included');
is('the switch off is not included', addOnState(transcription(false), ai), 'not-included');
is('a tree that does not reach the switch is not included', addOnState({ video: { IS_SHOW: true } }, ai), 'not-included');
/* What the portal used to read for this card: the whole AI module. */
is('the AI module being on does not put the copilot on the plan', addOnState({ ai: { IS_SHOW: true }, ...transcription(false) }, ai), 'not-included');
/* And for the international pool: the calling-rates module, which every plan
   with a price list has. No switch, none held: it is not on the plan. */
is('the calling-rates module being on does not put the international pool on the plan',
  addOnState({ calling_rates: { IS_SHOW: true } }, intl, 0), 'not-included');
is('nor does it when what is held is not known - then nothing is claimed', addOnState({ calling_rates: { IS_SHOW: true } }, intl, null), 'unknown');
is('nor an extra number, because the numbers module is on',
  addOnState({ virtual_numbers: { IS_SHOW: true } }, cardFromCatalogue(readCatalogue(answer([{ id: 'extra-number', name: 'Extra local number', price: 3, per: 'number', purchasable: false, reason: 'Bought on the Numbers page.' }]))[0]), 0),
  'unknown');
/* The agents are plan records, not catalogue rows, and have no switch. */
is('an add-on with no switch is unknown even on a full plan', addOnState({ ai: { IS_SHOW: true } }, voice), 'unknown');

/* The path is read the way the server reads it. */
is('a path is walked to its boolean', switchAt({ a: { b: { C: true } } }, 'a.b.C'), true);
is('false is false, not missing', switchAt({ a: { b: { C: false } } }, 'a.b.C'), false);
is('1 / 0 and "true" / "false" are booleans, as the server reads them', [switchAt({ a: 1 }, 'a'), switchAt({ a: 0 }, 'a'), switchAt({ a: 'true' }, 'a'), switchAt({ a: 'false' }, 'a')], [true, false, true, false]);
is('a path that stops short is undefined', [switchAt({ a: { b: {} } }, 'a.b.C'), switchAt({ a: true }, 'a.b'), switchAt({}, 'a')], [undefined, undefined, undefined]);
is('a module is not a switch', switchAt({ a: { IS_SHOW: true } }, 'a'), undefined);
is('no tree, or no key, is undefined', [switchAt(null, 'a'), switchAt({ a: true }, ''), switchAt({ a: true }, null)], [undefined, undefined, undefined]);
is('the path is case-sensitive', switchAt({ a: { transcription: true } }, 'a.TRANSCRIPTION'), undefined);

/* The distinction this module exists for. */
is('no plan data at all is unknown, not "no"', addOnState(null, ai), 'unknown');
is('undefined is unknown', addOnState(undefined, ai), 'unknown');
is('a non-object is unknown', addOnState('yes', ai), 'unknown');

/* What the company holds settles it, whatever the plan says. */
const fax = card('fax');
is('holding one is having it', addOnState(null, fax, 2), 'included');
is('holding one beats a switch that says no', addOnState(transcription(false), ai, 1), 'included');
is('holding none of something only bought here is not having it', addOnState(null, fax, 0), 'not-included');
is('not knowing what is held is not knowing', addOnState(null, fax, null), 'unknown');
is('holding none of something NOT sold here proves nothing', addOnState(null, card('toll-free'), 0), 'unknown');
const includedFax = cardFromCatalogue(readCatalogue(answer([{ ...SERVER_ROWS[5], price: 0, included: true }]))[0]);
is('an add-on the plan includes is on the plan', addOnState(null, includedFax, 0), 'included');

/* FAX IS COUNTED, NOT SWITCHED. Its row names a switch too
   (`messages.action.send_fax`), and a plan written before fax was a licence
   still carries that switch on. A company on such a plan with no licence does
   not have fax: the licence is what is sold, and what is held is what counts. */
const faxSwitchOn = { messages: { IS_SHOW: true, access: { FAX: true }, action: { send_fax: true } } };
is('the fax row does name a switch', fax.entitlementKey, 'messages.action.send_fax');
is('that switch on, and no licence held, is not fax on the plan', addOnState(faxSwitchOn, fax, 0), 'not-included');
is('nor is it "on the plan" while the licences are still being read', addOnState(faxSwitchOn, fax, null), 'unknown');
is('a licence held is fax on the plan, whatever the switch says', addOnState({ messages: { action: { send_fax: false } } }, fax, 1), 'included');

/* ---- the wording ------------------------------------------------------ */

is('included reads plainly', STATE_LABEL.included, 'On your plan');
is('not included reads plainly', STATE_LABEL['not-included'], 'Not on your plan');
/* Never "no" when the truth is "we do not know". */
is('unknown does not claim absence', STATE_LABEL.unknown, 'Cannot tell from your plan');

/* ---- counting --------------------------------------------------------- */

const heldOf = (id) => (id === 'fax' ? 3 : id === 'compliance' ? 0 : id === 'international' ? 0 : null);
const someOn = countByState({ ...transcription(true), calling_rates: { IS_SHOW: true } }, cards, heldOf);
is('included are counted: one by its switch, one by what is held', someOn.included, 2);
is('not included: two by holding none - a module being on counts for nothing', someOn.notIncluded, 2);
is('the three counts cover every card', someOn.included + someOn.notIncluded + someOn.unknown, cards.length);

const noPlan = countByState(null, cards);
is('an unreadable plan and unread holdings make every card unknown', noPlan.unknown, cards.length);
is('and claim none are included', noPlan.included, 0);
is('and claim none are excluded either', noPlan.notIncluded, 0);

/* ---- how many may be bought ------------------------------------------- */

/* The catalogue writes "no limit" as 0. The dialog used to read that as a
   ceiling of one, so an add-on sold without limit could only be bought one at
   a time. */
is('a ceiling of 0 is no ceiling', quantityCeiling(0), null);
is('nor is a missing one', [quantityCeiling(null), quantityCeiling(undefined), quantityCeiling('')], [null, null, null]);
is('a real ceiling is kept', [quantityCeiling(1), quantityCeiling(20), quantityCeiling('7')], [1, 20, 7]);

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
is('an unpriced add-on returns nothing rather than zero', estimateMonthlyCost(bare[0], 10), null);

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

/* ---- a price of zero is not a price ------------------------------------ */

/* Reported 1 Oct 2026: Internet fax beside a price of nought. A catalogue
   price of 0 is an unset column, not a free product. Whatever reaches the
   card, the price cell must answer in words - and never with a figure put in
   its place. */
is('a real price is printed as money, with the server\'s unit', priceLine(card('toll-free')), { kind: 'money', amount: 12, per: 'number a month' });
is('fax is an ordinary priced card now', priceLine(fax), { kind: 'money', amount: 9.5, per: 'number a month' });
is('the words for no price carry no figure', /[$\d]/.test(PRICE_NOT_SET), false);
for (const zero of [0, '0', 0.0, -1, NaN, null, undefined, '']) {
  const unset = cardFromCatalogue(readCatalogue(answer([{ ...SERVER_ROWS[5], price: zero }]))[0]);
  is(`a catalogue price of ${String(zero)} prints no figure`, priceLine(unset), { kind: 'words', text: PRICE_NOT_SET });
}
is('a card forced to carry 0 still prints no figure', priceLine({ ...fax, monthlyPrice: 0 }), { kind: 'words', text: PRICE_NOT_SET });
/* Free on the plan is said as that, from the server's own flag - not inferred
   from a price of 0. */
is('an add-on the plan includes says so', priceLine(includedFax), { kind: 'words', text: INCLUDED_WITH_PLAN });
is('and is charged as that', includedFax.billing, 'Included with your plan.');
is('a price of 0 without the flag is still "not set"', priceLine(cardFromCatalogue(readCatalogue(answer([{ ...SERVER_ROWS[5], price: 0 }]))[0])).text, PRICE_NOT_SET);
/* A plan record still on its way is not "no price". */
is('an agent card whose plan list is loading says so', priceLine({ ...voice, monthlyPrice: undefined }, true), { kind: 'words', text: 'Loading price…' });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
