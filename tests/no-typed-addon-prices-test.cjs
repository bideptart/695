/* Proves no add-on price is kept in the portal, and that the screens which
 * used to read one now print the server's - or say, in words, that they have
 * none.
 *
 * docs/FAX-ROUND-3.md, section E. Add-ons, and everything about them that is a
 * figure, live in the database and reach the portal from
 * `GET /api/company-addon/catalogue`. Two files in the portal used to carry
 * add-on price lists of their own - `CATALOGUE_ADD_ONS` in
 * src/lib/product-plans.ts and `PLAN_ADD_ONS` in src/lib/plan-catalogue.ts -
 * and the pricing page, the plan comparison and the example statement printed
 * them. A price changed in the back office went on being shown at the old
 * figure.
 *
 * Three things are held here:
 *
 *   1. THE TWO FILES STAY EMPTY OF IT. Their sources are read, and the test
 *      fails if either declares an add-on list again or gives anything an
 *      add-on price. The reading is itself tested against a copy of what was
 *      removed (ITS CONTROL), so it cannot pass by not looking.
 *   2. WITH THE SERVER'S LIST, EVERY FIGURE SHOWN IS THE SERVER'S - prices
 *      chosen here are ones the portal never held.
 *   3. WITHOUT IT - nobody signed in, or the list not sent - what is shown is
 *      a sentence with no figure in it, never a figure standing in.
 *
 * Run by `npm run test:core`, which compiles the sources fresh.
 */

const fs = require('fs');
const path = require('path');

const productPlans = require('./product-plans.build.cjs');
const planCatalogue = require('./plan-catalogue.build.cjs');
const { readCatalogue } = require('./addons.build.cjs');
const {
  addOnOffer,
  ADD_ONS_SIGN_IN_TEXT,
  ADD_ONS_LOADING_TEXT,
  ADD_ONS_NOT_SENT_TEXT,
  ADD_ONS_NONE_TEXT,
} = require('./addon-offer.build.cjs');
const { exampleStatement, EXAMPLE_ADD_ONS_NOT_SENT } = require('./statement.build.cjs');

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

/* ---- 1. the two files ---------------------------------------------------- */

const FILES = ['product-plans.ts', 'plan-catalogue.ts'];
const sourceOf = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', name), 'utf8');
/* Comments say what used to be here, by name. Only the code is judged. */
const codeOf = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/**
 * Every way an add-on price can be typed into a file, as a list of what was
 * found. Empty means none.
 *
 *   - anything declared with "add-on" in its name: a list, a type for one, or
 *     a function over one;
 *   - a property that is an add-on's figure - `price`, `monthlyPrice`,
 *     `setupFee`, `overageRate` - given a number. A plan's own price in these
 *     files is `monthlyPerSeat` / `yearlyPerSeat`, which is a different name
 *     on purpose and is not what this is about;
 *   - an entry whose id is one of the add-ons the server sells, sitting in an
 *     object that also has a number in it.
 */
const ADD_ON_IDS = [
  'toll-free', 'extra-number', 'international', 'storage', 'ai-copilot', 'ai_copilot', 'screen-capture',
  'spam-watch', 'spam_watch', 'compliance', 'room-device', 'large-meeting', 'fax', 'porting', 'call_recording',
];
const typedAddOnPrices = (source) => {
  const code = codeOf(source);
  const found = [];
  for (const match of code.matchAll(/\b(?:const|let|var|function|interface|type|class|enum)\s+(\w*add_?ons?\w*)/gi)) {
    found.push(`declares ${match[1]}`);
  }
  for (const match of code.matchAll(/\b(price|monthlyPrice|monthly_price|setupFee|setup_fee|overageRate)\s*:\s*-?\d/g)) {
    found.push(`${match[1]} given a number`);
  }
  for (const id of ADD_ON_IDS) {
    const entry = new RegExp(`\\bid\\s*:\\s*['"\`]${id}['"\`][^{}]*\\b\\d`, 's');
    if (entry.test(code)) found.push(`an entry for "${id}" with a number in it`);
  }
  return found;
};

for (const name of FILES) {
  check(`src/lib/${name} types no add-on price`, typedAddOnPrices(sourceOf(name)), []);
}

/* ITS CONTROL. The same reading, of what the two files used to say. */
const WAS_IN_PRODUCT_PLANS = `
export interface CatalogueAddOn { id: string; name: string; price: number | null; per: string }
export const CATALOGUE_ADD_ONS: CatalogueAddOn[] = [
  { id: 'toll-free', name: 'Toll-free number', summary: 'A free-to-call number.', price: 12, per: 'number a month', available: true },
];`;
const WAS_IN_PLAN_CATALOGUE = `
export const PLAN_ADD_ONS = [
  { id: 'ai_copilot', name: 'AI copilot', monthlyPrice: 10, per: 'seat', overageRate: 0.005 },
];`;
check('the reading catches the list product-plans.ts had', typedAddOnPrices(WAS_IN_PRODUCT_PLANS), [
  'declares CatalogueAddOn', 'declares CATALOGUE_ADD_ONS', 'price given a number', 'an entry for "toll-free" with a number in it',
]);
check('and the one plan-catalogue.ts had', typedAddOnPrices(WAS_IN_PLAN_CATALOGUE), [
  'declares PLAN_ADD_ONS', 'monthlyPrice given a number', 'overageRate given a number', 'an entry for "ai_copilot" with a number in it',
]);
check('a price slipped into a list under another name is still caught',
  typedAddOnPrices(`const EXTRAS = [{ id: 'fax', name: 'Fax line', price: 9.5 }];`),
  ['price given a number', 'an entry for "fax" with a number in it']);
check('a figure mentioned in a comment is not code', typedAddOnPrices(`/* PLAN_ADD_ONS used to give ai_copilot a price: 10 */\nexport const x = 1; // price: 12`), []);
check('a plan\'s own price is not an add-on price', typedAddOnPrices(`export const PLANS = [{ id: 'pro', monthlyPerSeat: 30 }];`), []);

/* What the compiled files export. */
const addOnExports = (built) => Object.keys(built).filter((name) => /add_?on/i.test(name));
check('product-plans exports nothing about add-ons', addOnExports(productPlans), []);
check('plan-catalogue exports nothing about add-ons', [addOnExports(planCatalogue), 'monthlyCostForSeat' in planCatalogue], [[], false]);

/* ---- 2. with the server's list -------------------------------------------- */

/* Prices the portal never held, so a figure on a screen can only be from here. */
const ROWS = [
  { id: 'toll-free', name: 'Toll-free number', price: 13.37, setup_fee: 0, per: 'number', max_qty: 0, purchasable: true, reason: null, included: false },
  { id: 'fax', name: 'Fax line', price: 9.5, setup_fee: 2, per: 'number', max_qty: 10, purchasable: true, reason: null, included: false },
  { id: 'ai-copilot', name: 'AI Copilot', price: 11, setup_fee: 0, per: 'seat', max_qty: 0, purchasable: true, reason: null, included: false },
  { id: 'compliance', name: 'Messaging compliance pack', price: 10.25, setup_fee: 26.5, per: 'brand', max_qty: 20, purchasable: true, reason: null, included: false },
  { id: 'storage', name: 'Extra storage', price: 0, setup_fee: 0, per: 'GB', max_qty: 0, purchasable: false, reason: 'Not available on your plan.', included: false },
  { id: 'spam-watch', name: 'Spam monitoring', price: 0, setup_fee: 0, per: 'number', max_qty: 0, purchasable: true, reason: null, included: true },
];
const answer = (addons) => ({ data: { status: true, data: { result: { addons } } } });
const catalogue = readCatalogue(answer(ROWS));

const offer = addOnOffer({ catalogue });
check('a list from the server is shown as a list', offer.kind, 'rows');
check('one row for each the server listed, in its order', offer.rows.map((row) => row.id), ROWS.map((row) => row.id));
const rowOf = (id) => offer.rows.find((row) => row.id === id);
check('name, price and unit are the server\'s', [rowOf('toll-free').name, rowOf('toll-free').price, rowOf('toll-free').priceWords], ['Toll-free number', '$13.37', 'a number a month']);
check('fax is priced like any other', [rowOf('fax').price, rowOf('fax').priceWords, rowOf('fax').oneOff], ['$9.50', 'a number a month', 'plus $2.00 once']);
check('the one-off fee is the server\'s', rowOf('compliance').oneOff, 'plus $26.50 once');
check('no fee set, no fee said', rowOf('toll-free').oneOff, null);
check('a price of 0 is an unset price: words, and no figure', [rowOf('storage').price, rowOf('storage').priceWords], [null, 'Price not set']);
check('one the server will not sell says the server\'s reason', rowOf('storage').unavailable, 'Not available on your plan.');
check('one the plan includes says so, and is not "unavailable"', [rowOf('spam-watch').price, rowOf('spam-watch').priceWords, rowOf('spam-watch').unavailable], [null, 'Included with your plan', null]);
check('an add-on this portal has no words for still has its row', addOnOffer({ catalogue: readCatalogue(answer([{ id: 'brand-new', name: 'Something new', price: 4, per: 'seat', purchasable: true }])) }).rows[0],
  { id: 'brand-new', name: 'Something new', summary: '', price: '$4.00', priceWords: 'a seat a month', oneOff: null, unavailable: null });
/* The descriptions are the portal's own words and carry no figure. */
check('no digit and no dollar sign in what the portal adds to a row', /[$\d]/.test(offer.rows.map((row) => row.summary).join(' ')), false);

/* ---- 3. without it --------------------------------------------------------- */

const WORDS = [ADD_ONS_SIGN_IN_TEXT, ADD_ONS_LOADING_TEXT, ADD_ONS_NOT_SENT_TEXT, ADD_ONS_NONE_TEXT];
check('nobody signed in: a sentence', addOnOffer({ catalogue: null, signedIn: false }), { kind: 'words', text: ADD_ONS_SIGN_IN_TEXT });
check('signed in or not, a catalogue held from before is not shown to somebody signed out', addOnOffer({ catalogue, signedIn: false }).kind, 'words');
check('the list on its way: a sentence', addOnOffer({ catalogue: undefined, pending: true }), { kind: 'words', text: ADD_ONS_LOADING_TEXT });
check('the list not sent: a sentence', addOnOffer({ catalogue: null }), { kind: 'words', text: ADD_ONS_NOT_SENT_TEXT });
check('an answer that could not be read is "not sent"', addOnOffer({ catalogue: readCatalogue({ data: { success: false } }) }), { kind: 'words', text: ADD_ONS_NOT_SENT_TEXT });
check('the server offering none: a sentence, and not the same one', addOnOffer({ catalogue: readCatalogue(answer([])) }), { kind: 'words', text: ADD_ONS_NONE_TEXT });
check('none of those sentences carries a figure', WORDS.filter((text) => /[$\d]/.test(text)), []);

/* ---- the example statement -------------------------------------------------- */

const PLAN_ROWS = [
  { uuid: 'ccp', plan_name: 'Contact centre Premium', product_line: 'SUPPORT', tier: 'Premium', billing_model: 'PER_SEAT', show_on_pricing: 1, free_sms: 500, cost: [{ type: 'MONTHLY', original_price: 125 }] },
];
const TODAY = new Date('2026-10-15T12:00:00Z');
const linesOf = (statement) => statement.sections.flatMap((section) => section.lines.flatMap((line) => [line, ...(line.children ?? [])]));
const lineOf = (statement, label) => linesOf(statement).find((line) => line.label === label);

const priced = exampleStatement(PLAN_ROWS, TODAY, catalogue);
check('an add-on line is the server\'s price times the example\'s quantity', [lineOf(priced, 'Toll-free number').rate, lineOf(priced, 'Toll-free number').amount], [13.37, 13.37]);
check('per seat, nested under the licence', [lineOf(priced, 'AI Copilot').rate, lineOf(priced, 'AI Copilot').amount], [11, 88]);
check('fax lines are in it, at the server\'s price', [lineOf(priced, 'Fax line').rate, lineOf(priced, 'Fax line').amount], [9.5, 19]);
check('the registration fee is the catalogue\'s one-off fee, not a figure kept here', lineOf(priced, 'Messaging compliance pack — one-off fee').amount, 26.5);
check('an add-on with no price set has no line', lineOf(priced, 'Extra storage'), undefined);
check('one the plan includes is not charged for', lineOf(priced, 'Spam monitoring'), undefined);
check('with a catalogue nothing is said about a missing one', linesOf(priced).some((line) => line.detail === EXAMPLE_ADD_ONS_NOT_SENT), false);

/* The add-on names the example can print, whatever the server calls them. */
const ADD_ON_LABELS = new Set(ROWS.flatMap((row) => [row.name, `${row.name} — one-off fee`]));
for (const [said, statement] of [['not sent', exampleStatement(PLAN_ROWS, TODAY, null)], ['not passed', exampleStatement(PLAN_ROWS, TODAY)]]) {
  check(`catalogue ${said}: the example has no add-on line`, linesOf(statement).filter((line) => ADD_ON_LABELS.has(line.label)).length, 0);
  const note = lineOf(statement, 'Add-ons');
  check(`catalogue ${said}: it says so in words, with no figure`, [note.detail, note.amount, note.rate ?? null, note.kind, /[$\d]/.test(note.detail)], [EXAMPLE_ADD_ONS_NOT_SENT, null, null, 'info', false]);
  check(`catalogue ${said}: the licence line is still the plan's own price`, statement.sections[0].lines[0].amount, 1000);
}
check('the server offering none is not "could not be read"', linesOf(exampleStatement(PLAN_ROWS, TODAY, [])).some((line) => line.label === 'Add-ons'), false);
/* What the example used to print whatever the server said. */
check('the old typed prices are gone from the example', [12, 3, 15, 8, 25, 0.5].filter((old) => linesOf(exampleStatement(PLAN_ROWS, TODAY, null)).some((line) => ['toll-free', 'number', 'device', 'host', 'registration', 'GB'].includes(String(line.unit)) && line.rate === old)), []);

console.log(`no-typed-addon-prices: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
