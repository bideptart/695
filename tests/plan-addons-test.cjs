/* What each plan sells as an add-on, as the comparisons print it.
 *
 * Each plan row of the plan list carries
 *
 *     addons: [{ id, name, per, state, price, setup_fee, purchasable, reason }]
 *
 * as THAT plan is sold each add-on. src/lib/plan-addons.ts turns those rows
 * into one row per add-on and one cell per plan. Held here:
 *
 *   1. every name, price, unit and fee printed is a row's - the figures below
 *      are ones the portal never held;
 *   2. the three states read differently: included, a price, a dash with the
 *      reason; a price that is not set is said in words, never as $0; a
 *      NOT_AVAILABLE entry never prints the catalogue price it carries; one
 *      not sold from the Add-ons screen prints no price to buy it at; and the
 *      server's own sentence - written about the signed-in company's plan - is
 *      behind a dash only for somebody signed in, after the plan's wording;
 *   3. an add-on no row lists has no row; plan rows with no lists at all (the
 *      old server) get a sentence with no figure in it, and no list of ours;
 *   4. NO ADD-ON NAME, KEY OR PRICE IS TYPED INTO THE COMPARISON. The sources
 *      are read, and the test fails if one is typed in again - the reading is
 *      itself checked against what was removed, so it cannot pass by not
 *      looking.
 *
 * Run by `npm run test:core`, which compiles the sources fresh.
 */

const fs = require('fs');
const path = require('path');
const f = require('./plan-addons.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL  ${name}\n        expected ${b}\n        got      ${a}`);
  }
};

/* The public page's money ("$7.25", "$31") and Billing's ("$7.25", "$31.00"). */
const short = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const long = (n) => `$${n.toFixed(2)}`;

const fax = (state, over = {}) => ({ id: 'fax', name: 'Paper-free fax', per: 'number', state, price: 7.25, setup_fee: 1.5, purchasable: true, reason: null, ...over });
const rooms = (state, over = {}) => ({ id: 'big-rooms', name: 'Bigger rooms', per: 'account', state, price: 31, setup_fee: 0, purchasable: true, reason: null, ...over });
const plan = (addons) => (addons === undefined ? { uuid: 'p' } : { uuid: 'p', addons });

/* ---- reading a plan row ---------------------------------------------------- */

is('a row with no `addons` has none to read - which is not the same as an empty list', [f.readPlanAddons(plan()), f.readPlanAddons(plan([]))], [null, []]);
is('nor has no row at all, or a list that is not one', [f.readPlanAddons(null), f.readPlanAddons(undefined), f.readPlanAddons({ addons: 'fax' })], [null, null, null]);
is('an entry is read as it was sent', f.readPlanAddons(plan([fax('ADD_ON')]))[0],
  { id: 'fax', name: 'Paper-free fax', per: 'number', state: 'ADD_ON', price: 7.25, setupFee: 1.5, purchasable: true, reason: null });
is('figures that arrive as text are read', f.readPlanAddons(plan([fax('ADD_ON', { price: '7.2500', setup_fee: '1.50' })]))[0].price, 7.25);
is('a price that was not sent is null, not 0', [null, undefined, '', 'x', -3].map((price) => f.readPlanAddons(plan([fax('ADD_ON', { price })]))[0].price), [null, null, null, null, null]);
is('the state is read whatever its case', f.readPlanAddons(plan([fax('included')]))[0].state, 'INCLUDED');
is('an entry with a state this file does not know is left out, not guessed at', f.readPlanAddons(plan([fax('MAYBE'), rooms('ADD_ON')])).map((a) => a.id), ['big-rooms']);
is('so is one with no key, and one with no name', f.readPlanAddons(plan([fax('ADD_ON', { id: '' }), rooms('ADD_ON', { name: ' ' })])), []);
is('the same key twice is one entry', f.readPlanAddons(plan([fax('ADD_ON'), fax('INCLUDED')])).length, 1);
is('only an explicit no is "not purchasable"', [true, undefined, false, 0].map((purchasable) => f.readPlanAddons(plan([fax('ADD_ON', { purchasable })]))[0].purchasable), [true, true, false, false]);

/* ---- one cell --------------------------------------------------------------- */

const cellOf = (entry, money = short) => f.planAddonCell(f.readPlanAddons(plan([entry]))[0], true, money);
is('included: says so, and carries no price', cellOf(fax('INCLUDED', { price: 0 })), { kind: 'included' });
is('included stays included whatever price the row carries', cellOf(fax('INCLUDED', { price: 7.25 })), { kind: 'included' });
is('sold: the plan\'s price and the server\'s unit, with the one-off fee', cellOf(fax('ADD_ON')), { kind: 'price', text: '$7.25 a number a month', fee: 'plus $1.50 once' });
is('in the money format of the page it is printed on', [cellOf(rooms('ADD_ON')).text, cellOf(rooms('ADD_ON'), long).text], ['$31 a account a month', '$31.00 a account a month']);
is('no fee set, no fee said', cellOf(rooms('ADD_ON')).fee, null);
is('no unit sent, nothing said about one', cellOf(rooms('ADD_ON', { per: '' })).text, '$31 a month');
is('a price changed for one plan is the price in that plan\'s cell', cellOf(fax('ADD_ON', { price: 4.4 })).text, '$4.40 a number a month');
is('a price that is not set is said in words', cellOf(fax('ADD_ON', { price: null })), { kind: 'not-set' });
is('and 0 on something sold is an unset price, never "$0"', cellOf(fax('ADD_ON', { price: 0 })), { kind: 'not-set' });

/* NOT_AVAILABLE, as the server sends it: the catalogue's price still on the
   entry, and a sentence written about the signed-in company's own plan. */
const notOnPlan = fax('NOT_AVAILABLE', { price: 10, setup_fee: 0, purchasable: false, reason: 'Fax is not available on your plan yet.' });
is('not available: no price, though the entry carries the catalogue\'s', cellOf(notOnPlan), { kind: 'not-available', reason: 'Fax is not available on your plan yet.' });
is('nothing of that price reaches the cell', /10|\$/.test(JSON.stringify(cellOf(notOnPlan))), false);
is('signed out, the dash is explained by the plan - not by a sentence about "your plan"', f.planAddonCellHint(cellOf(notOnPlan)), f.PLAN_ADDON_NOT_AVAILABLE_TEXT);
is('signed in, the plan\'s wording comes first and the server\'s sentence after it', f.planAddonCellHint(cellOf(notOnPlan), true), 'Not available on this plan. Fax is not available on your plan yet.');
is('the server\'s plain "Not available on your plan." is not said a second time after the plan\'s wording', f.planAddonCellHint(cellOf({ ...notOnPlan, reason: 'Not available on your plan.' }), true), f.PLAN_ADDON_NOT_AVAILABLE_TEXT);
is('with no reason sent, the plan\'s wording alone, signed in or out', [f.planAddonCellHint(cellOf(fax('NOT_AVAILABLE'))), f.planAddonCellHint(cellOf(fax('NOT_AVAILABLE')), true)], [f.PLAN_ADDON_NOT_AVAILABLE_TEXT, f.PLAN_ADDON_NOT_AVAILABLE_TEXT]);
is('the plan\'s wording says "this plan", never "your plan"', [/this plan/.test(f.PLAN_ADDON_NOT_AVAILABLE_TEXT), /your plan/i.test(f.PLAN_ADDON_NOT_AVAILABLE_TEXT + f.PLAN_ADDON_SOLD_SEPARATELY_HINT + f.PLAN_ADDON_NOT_LISTED_TEXT)], [true, false]);

/* Not sold from the Add-ons screen: a number is bought where the number is
   chosen. Its price is not a price to buy it at here. */
const elsewhere = rooms('ADD_ON', { price: 12, purchasable: false, reason: 'Bought on the Numbers page, where the number itself is chosen.' });
is('sold separately: said as that, with no price', cellOf(elsewhere), { kind: 'sold-separately', reason: 'Bought on the Numbers page, where the number itself is chosen.' });
is('no figure reaches that cell either', /12|\$/.test(JSON.stringify(cellOf(elsewhere))), false);
is('signed out it is explained without the server\'s sentence', f.planAddonCellHint(cellOf(elsewhere)), f.PLAN_ADDON_SOLD_SEPARATELY_HINT);
is('signed in, the server says where it is bought', f.planAddonCellHint(cellOf(elsewhere), true), 'Bought on the Numbers page, where the number itself is chosen.');
is('something the plan includes is included, wherever it is bought', cellOf(rooms('INCLUDED', { purchasable: false, reason: 'x' })), { kind: 'included' });

is('a plan whose list leaves it out does not offer it', f.planAddonCell(undefined, true, short), { kind: 'not-listed' });
is('a plan with no list at all says nothing either way', f.planAddonCell(undefined, false, short), { kind: 'unknown' });
is('the cells that say everything themselves have nothing behind them', [
  f.planAddonCellHint({ kind: 'not-listed' }),
  f.planAddonCellHint({ kind: 'unknown' }),
  f.planAddonCellHint(cellOf(fax('ADD_ON')), true),
  f.planAddonCellHint(cellOf(fax('ADD_ON', { price: null })), true),
  f.planAddonCellHint({ kind: 'included' }, true),
], [f.PLAN_ADDON_NOT_LISTED_TEXT, f.PLAN_ADDON_UNKNOWN_TEXT, null, null, null]);

/* ---- the rows --------------------------------------------------------------- */

/* Three plans: one includes fax, one sells it at its own price, one does not
   sell it. */
const PLANS = [
  plan([fax('INCLUDED', { price: 0, setup_fee: 0 }), rooms('ADD_ON')]),
  plan([fax('ADD_ON', { price: 4.4 }), rooms('ADD_ON', { price: null })]),
  plan([fax('NOT_AVAILABLE', { reason: 'Fax is not sold on this plan.' })]),
];
const table = f.planAddonTable(PLANS, short);
is('lists from the server are shown as rows', table.kind, 'rows');
is('one row per add-on, in the provider\'s order, named by the server', table.rows.map((r) => [r.id, r.name]), [['fax', 'Paper-free fax'], ['big-rooms', 'Bigger rooms']]);
is('one cell per plan, each plan answering for itself', table.rows[0].cells.map((c) => c.kind), ['included', 'price', 'not-available']);
is('the second plan\'s own price is in the second plan\'s cell', table.rows[0].cells[1].text, '$4.40 a number a month');
is('an add-on one plan does not list is "not offered" there, and priced where it is', table.rows[1].cells.map((c) => c.kind), ['price', 'not-set', 'not-listed']);
is('a plan with no list sits beside ones that have them as "not said"', f.planAddonTable([PLANS[0], plan()], short).rows[0].cells.map((c) => c.kind), ['included', 'unknown']);
is('an add-on only a later plan lists still gets its row, after the others',
  f.planAddonTable([plan([fax('ADD_ON')]), plan([fax('ADD_ON'), rooms('ADD_ON')])], short).rows.map((r) => r.id), ['fax', 'big-rooms']);
/* Every figure and every name in the output came in with the rows. */
const printed = JSON.stringify(table);
is('nothing is printed that the rows did not carry', (printed.match(/\$[\d.]+/g) || []).sort(), ['$1.50', '$31', '$4.40'].sort());

/* The old server: no plan row carries a list. */
const none = f.planAddonTable([plan(), plan()], short);
is('no lists at all: a sentence, and no rows', none, { kind: 'words', text: f.PLAN_ADDONS_ELSEWHERE_TEXT });
is('it says where the add-ons are', /Add-ons page/.test(f.PLAN_ADDONS_ELSEWHERE_TEXT) && /Add-ons page/.test(f.PLAN_ADDONS_ELSEWHERE_IN_APP_TEXT), true);
is('no plans is the same answer', f.planAddonTable([], short).kind, 'words');
is('`addons: null` - the server could not read its add-on tables - is read like a row with none', [f.readPlanAddons({ uuid: 'p', addons: null }), f.planAddonTable([{ uuid: 'p', addons: null }], short).kind], [null, 'words']);
/* The server's own examples, as it sends them. */
const SERVER_ROWS = [
  { id: 'fax', name: 'Internet fax', per: 'number', state: 'ADD_ON', price: 4, setup_fee: 0, purchasable: true, reason: null },
  { id: 'fax', name: 'Internet fax', per: 'number', state: 'NOT_AVAILABLE', price: 10, setup_fee: 0, purchasable: false, reason: 'Fax is not available on your plan yet.' },
  { id: 'ai-copilot', name: 'AI Copilot', per: 'seat', state: 'INCLUDED', price: 0, setup_fee: 0, purchasable: true, reason: null },
];
is('the server\'s example rows read as: a price, a dash, included', [
  f.planAddonCell(f.readPlanAddons({ addons: [SERVER_ROWS[0]] })[0], true, short),
  f.planAddonCell(f.readPlanAddons({ addons: [SERVER_ROWS[1]] })[0], true, short).kind,
  f.planAddonCell(f.readPlanAddons({ addons: [SERVER_ROWS[2]] })[0], true, short),
], [{ kind: 'price', text: '$4 a number a month', fee: null }, 'not-available', { kind: 'included' }]);
is('lists with nothing on them is a different sentence: nothing is on sale', f.planAddonTable([plan([]), plan([])], short), { kind: 'words', text: f.PLAN_ADDONS_NONE_TEXT });
const WORDS = [
  f.PLAN_ADDON_INCLUDED_TEXT, f.PLAN_ADDON_PRICE_NOT_SET_TEXT, f.PLAN_ADDON_SOLD_SEPARATELY_TEXT, f.PLAN_ADDON_SOLD_SEPARATELY_HINT,
  f.PLAN_ADDON_NOT_AVAILABLE_TEXT, f.PLAN_ADDON_NOT_LISTED_TEXT,
  f.PLAN_ADDON_UNKNOWN_TEXT, f.PLAN_ADDONS_ELSEWHERE_TEXT, f.PLAN_ADDONS_ELSEWHERE_IN_APP_TEXT, f.PLAN_ADDONS_NONE_TEXT,
];
is('none of the wording carries a figure', WORDS.filter((text) => /[$\d]/.test(text)), []);

/* ---- 4. nothing typed into the comparison ----------------------------------- */

/* Comments say what used to be here, by name. Only the code is judged. */
const codeOf = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const sourceOf = (rel) => fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');

/* The add-ons the server sells, by the keys and the names they have gone by -
   in the catalogue, and in the lists the portal used to keep. */
const ADD_ON_KEYS = [
  'fax', 'toll-free', 'toll_free', 'extra-number', 'extra_number', 'international', 'storage', 'ai-copilot', 'ai_copilot',
  'screen-capture', 'spam-watch', 'spam_watch', 'compliance', 'room-device', 'room_device', 'large-meeting', 'large_meeting', 'porting',
];
const ADD_ON_NAMES = [
  'Internet fax', 'Fax line', 'Toll-free number', 'Extra local number', 'International calling pool', 'Extra storage', 'AI Copilot',
  'Agent screen capture', 'Spam and robocall watch', 'Automatic spam call detection', 'Messaging compliance pack',
  'Room and desk devices', 'Meeting room devices', 'Large meetings',
];
const quoted = (text) => `['"\`]${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`;

/**
 * Every way an add-on can be typed into a comparison, as a list of what was
 * found. Empty means none.
 *
 *   - a row or an object given an `addon` (or `addons`) of its own;
 *   - a cell whose text is "Add-on" from the file, rather than a state from a
 *     row (a column headed "Add-on" is a heading, and is not this);
 *   - an add-on's name written as a string;
 *   - an add-on's key given to something as its id (`id: 'fax'`,
 *     `addon: 'fax'`) - the bare word is not judged: "storage" is also an
 *     allowance and "toll-free" a kind of number;
 *   - a price, a fee or a rate given a number.
 */
const typedAddOns = (source) => {
  const code = codeOf(source);
  const found = [];
  if (/\baddons?\s*:\s*['"`\[{]/.test(code)) found.push('gives a row an add-on');
  if (new RegExp(`(text\\s*:|===)\\s*${quoted('Add-on')}`).test(code)) found.push('prints "Add-on" from the file');
  for (const name of ADD_ON_NAMES) if (new RegExp(quoted(name), 'i').test(code)) found.push(`names "${name}"`);
  for (const key of ADD_ON_KEYS) {
    if (new RegExp(`\\b(id|addon_id|addon_key|addons?)\\s*:\\s*${quoted(key)}`).test(code)) found.push(`keys "${key}"`);
  }
  for (const match of code.matchAll(/\b(price|monthlyPrice|monthly_price|setupFee|setup_fee|fee|rate|overageRate)\s*:\s*-?\d/g)) {
    found.push(`${match[1]} given a number`);
  }
  return found;
};

const COMPARISON_FILES = [
  'lib/plan-addons.ts',
  'lib/plan-parity.ts',
  'lib/plan-compare.ts',
  'pages/pricing/compare-table.tsx',
  'pages/pricing/index.tsx',
  'pages/admin-settings/billing/plan/plan-comparison.tsx',
];
for (const rel of COMPARISON_FILES) {
  is(`src/${rel} types no add-on, and no add-on price`, typedAddOns(sourceOf(rel)), []);
}

/* ITS CONTROL: the same reading, of what the comparison used to say. */
const WAS_IN_PLAN_PARITY = `
  rows: [
    { label: 'Internet fax', module: 'messages', access: 'FAX', addon: 'fax' },
    { label: 'Large meetings', addon: 'large_meeting' },
  ],
const withAddon = (row, cell) => cell.kind === 'none' && row.addon ? { kind: 'text', text: 'Add-on' } : cell;`;
is('the reading catches the rows plan-parity.ts had', typedAddOns(WAS_IN_PLAN_PARITY), [
  'gives a row an add-on', 'prints "Add-on" from the file', 'names "Internet fax"', 'names "Large meetings"', 'keys "fax"', 'keys "large_meeting"',
]);
is('a price slipped into a comparison is caught', typedAddOns(`const EXTRAS = [{ id: 'fax', name: 'Fax line', price: 9.5 }];`),
  ['names "Fax line"', 'keys "fax"', 'price given a number']);
is('an add-on mentioned in a comment is not code', typedAddOns(`/* rows used to carry addon: 'fax' and print 'Add-on' */\nexport const x = 1; // 'Internet fax'`), []);
is('reading a row\'s own list is not typing one', typedAddOns(`const list = plan?.addons; const hint = { kind: 'text', text: row.name };`), []);

/* And the one place the comparison gets them from is the plan row. */
is('the comparison library builds its add-on rows from the plan rows', /planAddonTable\(plans, money\)/.test(codeOf(sourceOf('lib/plan-parity.ts'))), true);
is('and Billing\'s comparison does the same', /planAddonTable\(plans, addOnMoney\)/.test(codeOf(sourceOf('pages/admin-settings/billing/plan/plan-comparison.tsx'))), true);

console.log(`\nplan-addons: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
