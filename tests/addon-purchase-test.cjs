/* What Billing says about the add-ons a company HOLDS.
 *
 * The catalogue says what is on offer; `POST /api/company-addon/list` says what
 * the company has. Four things about the second were wrong on a screen, and
 * each is held here:
 *
 *   1. A held add-on that is CHARGED prints its amount on Licences & resources.
 *      One the company's PLAN INCLUDES (the back office's "Included" for that
 *      plan, which the catalogue reports as `included`) is not charged while
 *      the company is on that plan, whatever price its row carries - so it is
 *      printed as included and adds nothing to the monthly total.
 *   2. An add-on the catalogue no longer lists (switched off in the back
 *      office) is still held, still renews, and must still be stoppable: the
 *      rows are found and grouped so the Add-ons page can show them.
 *   3. The Summary says which add-ons are held and that its next-bill estimate
 *      is the seats, in words, with no figure of its own.
 *   4. After a purchase, what is asked for again is what the screens actually
 *      read: every key named is a key some screen queries with.
 *
 * Run by `npm run test:core`, which compiles the sources fresh.
 */

const fs = require('fs');
const path = require('path');

const {
  ADDON_PURCHASE_REFRESHES,
  INCLUDED_HELD_DETAIL,
  heldAddonsNote,
  heldLicenceLines,
  heldMonthlyTotal,
  heldNotOffered,
  heldQty,
  includedAddonIds,
} = require('./addon-purchase.build.cjs');
const { readCatalogue } = require('./addons.build.cjs');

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

/* Rows as POST /api/company-addon/list sends them: DECIMAL columns arrive as
   text. Prices chosen so that none is one the portal ever held. */
const row = (over) => ({ uuid: 'r', addon_id: 'fax', name: 'Fax line', qty: 1, unit_price: '9.5000', setup_fee: '2.00', per: 'number', status: 'ACTIVE', starts_at: '2026-10-01', ends_at: null, ...over });
const HELD = [
  row({ uuid: 'fax-1', qty: 2 }),
  row({ uuid: 'cop-1', addon_id: 'ai-copilot', name: 'AI Copilot', qty: 3, unit_price: '11.2500', per: 'seat' }),
  row({ uuid: 'cop-2', addon_id: 'ai-copilot', name: 'AI Copilot', qty: 1, unit_price: '11.2500', per: 'seat', status: 'CANCELLED', ends_at: '2026-10-16' }),
  row({ uuid: 'old-1', addon_id: 'spam-watch', name: 'Spam and robocall watch', qty: 1, unit_price: '15.0000', status: 'ENDED', ends_at: '2026-09-16' }),
];

/* ---- 1. charged, and included ------------------------------------------- */

const lines = heldLicenceLines(HELD, (d) => `on ${d}`);
is('one line per row still held; an ended row is not held', lines.map((l) => l.label), ['Fax line', 'AI Copilot', 'AI Copilot']);
is('a charged add-on carries its amount: quantity × the price its row renews at', [lines[0].qty, lines[0].rate, lines[0].amount], [2, 9.5, 19]);
is('and says so', lines[0].detail, '2 × $9.5 a number a month');
is('a stopped one says when it ends', lines[2].detail, '1 × $11.25 a seat a month · ends on 2026-10-16');
is('the total is what is charged', heldMonthlyTotal(HELD), 19 + 33.75 + 11.25);

/* The server's catalogue, with the copilot included on this company's plan. */
const answer = (addons) => ({ data: { data: { result: { addons } } } });
const catalogue = readCatalogue(answer([
  { id: 'fax', name: 'Fax line', price: 9.5, setup_fee: 2, per: 'number', max_qty: 10, purchasable: true, reason: null, included: false },
  { id: 'ai-copilot', name: 'AI Copilot', price: 0, setup_fee: 0, per: 'seat', max_qty: 0, purchasable: true, reason: null, included: true },
]));
const included = includedAddonIds(catalogue);
is('the add-ons the plan includes are the ones the server marked', [...included], ['ai-copilot']);
is('a catalogue not read includes nothing', [[...includedAddonIds(null)], [...includedAddonIds(undefined)], [...includedAddonIds('x')]], [[], [], []]);
is('a price of 0 without the server\'s flag is not "included"', [...includedAddonIds(readCatalogue(answer([{ id: 'fax', name: 'Fax line', price: 0, per: 'number', purchasable: true }])))], []);

const withIncluded = heldLicenceLines(HELD, (d) => `on ${d}`, included);
const copilot = withIncluded[1];
is('an add-on the plan includes carries no rate and no amount', [copilot.rate, copilot.amount], [null, null]);
is('and says why, not the price its row carries', copilot.detail, `3 × ${INCLUDED_HELD_DETAIL}`);
is('the row\'s own price is nowhere on the line', /11\.25/.test(JSON.stringify(copilot)), false);
is('the charged one beside it is unchanged', [withIncluded[0].rate, withIncluded[0].amount], [9.5, 19]);
is('the total leaves the included ones out', heldMonthlyTotal(HELD, included), 19);
is('nothing held is a total of nought', heldMonthlyTotal([]), 0);
is('only included ones held is a total of nought, not unknown', heldMonthlyTotal([HELD[1]], included), 0);
is('a charged row with no readable price makes the total unknown', heldMonthlyTotal([row({ unit_price: 'x' })]), null);
is('but an included row with no readable price does not', heldMonthlyTotal([row({ addon_id: 'ai-copilot', unit_price: 'x' })], included), 0);
is('the words for "included" carry no figure', /[$\d]/.test(INCLUDED_HELD_DETAIL), false);
is('held quantity counts what is still held', [heldQty(HELD, 'ai-copilot'), heldQty(HELD, 'spam-watch')], [4, 0]);

/* ---- 2. held, and no longer on offer ------------------------------------- */

/* The provider switched "AI Copilot" off: the catalogue lists only fax. */
const offered = ['fax'];
const gone = heldNotOffered(HELD, offered);
is('an add-on the catalogue no longer lists is found', gone.map((g) => g.addon_id), ['ai-copilot']);
is('with the name on the held rows, since the catalogue gives none', gone[0].name, 'AI Copilot');
is('and every row of it still held, so each can be stopped', gone[0].rows.map((r) => [r.uuid, r.status]), [['cop-1', 'ACTIVE'], ['cop-2', 'CANCELLED']]);
is('one that is on offer is not in the list', heldNotOffered(HELD, ['fax', 'ai-copilot']), []);
is('an ended row is not held, so it is not listed', heldNotOffered([HELD[3]], []), []);
is('nothing held, nothing listed', [heldNotOffered([], offered), heldNotOffered(undefined, offered)], [[], []]);
is('a row with no name is shown by its key rather than dropped', heldNotOffered([row({ addon_id: 'mystery', name: '' })], [])[0].name, 'mystery');

/* ---- 3. what the Summary says -------------------------------------------- */

const note = heldAddonsNote(HELD);
is('the Summary names what is held and continues, by the server\'s names',
  note,
  'This account holds 2 × Fax line, 3 × AI Copilot. Add-ons are billed apart from the seats when the plan renews, so the next bill estimate above does not include them.');
is('a stopped add-on does not renew, so it is not in the sentence', /4 × AI Copilot/.test(note), false);
is('the same add-on from two purchases is one entry', heldAddonsNote([row({ qty: 1 }), row({ uuid: 'b', qty: 2 })]).startsWith('This account holds 3 × Fax line.'), true);
is('nothing held and continuing: nothing said', [heldAddonsNote([]), heldAddonsNote(null), heldAddonsNote([HELD[2], HELD[3]])], [null, null, null]);
is('the sentence carries no price', /\$/.test(note), false);

/* ---- 4. what a purchase asks for again ------------------------------------ */

/* Every key the purchase invalidates must be a key something is held under.
   The dialog used to name two nothing was held under, and invalidating a key
   nobody reads refreshes nothing, silently. Read from the sources. */
const SRC = path.join(__dirname, '..', 'src');
const sources = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) sources.push(fs.readFileSync(full, 'utf8'));
  }
};
walk(SRC);
const all = sources.join('\n');
const isRead = (key) =>
  new RegExp(`queryKey:\\s*\\[\\s*['"\`]${key}['"\`]`).test(all) ||
  /* The shared table reads with `[fetcherKey, payload]`. */
  new RegExp(`fetcherKey:\\s*['"\`]${key}['"\`]`).test(all);
is('the reading finds a key that is read', isRead('companyAddons'), true);
is('and does not find one that is not', isRead('getBillingList'), false);
for (const [key] of ADDON_PURCHASE_REFRESHES) {
  is(`"${key}" is a key a screen reads with`, isRead(key), true);
}
is('the plan detail is refreshed under the key it is held under', ADDON_PURCHASE_REFRESHES.some(([key]) => key === 'useGetMyPlanDetails'), true);
/* The same dead key was named after seats were bought, a licence was revoked
   and a plan request was cancelled, so the Plan screen went on showing the
   figures from before. */
/* Comments may say what used to be here, by name. Only the code is judged. */
const code = all.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
is('nothing names the key the plan detail is not held under', /['"`]getMyPlanDetails['"`]/.test(code), false);
is('and the reading would catch it', /['"`]getMyPlanDetails['"`]/.test("queryClient.invalidateQueries({ queryKey: ['getMyPlanDetails'] });"), true);

console.log(`\naddon-purchase: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
