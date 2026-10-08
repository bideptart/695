/* The next bill, as the server will charge it.
 *
 * `POST /api/user/current-plan-detail` answers with
 *
 *     next_bill: { plan_amount, addons: [{ addon_id, name, qty, unit_price,
 *                  amount, included }], addons_amount, total }
 *
 * before tax, in dollars, null for anything it could not work out.
 * src/lib/next-bill.ts reads it and says what Billing prints. Held here:
 *
 *   - every amount printed is one the server sent: nothing is multiplied or
 *     added up in the portal, so a discount and the add-ons are in the figure
 *     because the server put them there;
 *   - an add-on the plan includes says so and shows no charge;
 *   - a part the server could not work out is said in words, never as $0;
 *   - with no `next_bill` in the answer (the old server) there is nothing to
 *     read, and the screens keep what they showed before.
 *
 * Run by `npm run test:core`, which compiles the sources fresh.
 */

const fs = require('fs');
const path = require('path');
const {
  readNextBill, nextBillLines, nextBillBreakdown,
  NEXT_BILL_INCLUDED_TEXT, NEXT_BILL_NO_CHARGE_TEXT, NEXT_BILL_BEFORE_TAX, NEXT_BILL_CANCELLING_SHORT, NEXT_BILL_CANCELLING_TEXT,
} = require('./next-bill.build.cjs');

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

/* A discounted plan - list $20 a seat, charged $17.35 - for 4 seats, with two
   held add-ons: one charged, one the plan includes. Figures the portal could
   not have arrived at by multiplying a list price. */
const DETAIL = {
  current_plan_details: { plan_name: 'Business phone Standard', original_price: 20, discount_enabled: true, discount_price: 17.35, plan_duration: 1 },
  next_billing_details: { original_price: 20, next_billing_amount: 80, next_billing_date: '2026-10-17' },
  license_detail: { payable_licenses: 4 },
  next_bill: {
    plan_amount: 69.4,
    addons: [
      { addon_id: 'fax', name: 'Paper-free fax', qty: 2, unit_price: 7.25, amount: 14.5, included: false },
      { addon_id: 'ai-copilot', name: 'Call notes', qty: 4, unit_price: 11, amount: 0, included: true },
    ],
    addons_amount: 14.5,
    total: 83.9,
  },
};

/* ---- reading ---------------------------------------------------------------- */

const bill = readNextBill(DETAIL);
is('the bill is read as it was sent', bill, {
  planAmount: 69.4,
  addons: [
    { id: 'fax', name: 'Paper-free fax', qty: 2, unitPrice: 7.25, amount: 14.5, included: false },
    { id: 'ai-copilot', name: 'Call notes', qty: 4, unitPrice: 11, amount: 0, included: true },
  ],
  addonsAmount: 14.5,
  total: 83.9,
});
is('no `next_bill` in the answer is nothing to read', [readNextBill({ ...DETAIL, next_bill: undefined }), readNextBill({ next_billing_details: {} }), readNextBill(null), readNextBill(undefined)], [null, null, null, null]);
is('nor is one that is not an object', [readNextBill({ next_bill: null }), readNextBill({ next_bill: 83.9 }), readNextBill({ next_bill: [] })], [null, null, null]);
is('amounts that arrive as text are read', readNextBill({ next_bill: { plan_amount: '69.40', addons: [], addons_amount: '0', total: '69.40' } }), { planAmount: 69.4, addons: [], addonsAmount: 0, total: 69.4 });
const unknown = readNextBill({ next_bill: { plan_amount: null, addons: [{ addon_id: 'fax', name: 'Paper-free fax', qty: 1, unit_price: null, amount: null, included: false }], addons_amount: null, total: null } });
is('a part the server could not work out is null, not 0', [unknown.planAmount, unknown.addons[0].amount, unknown.addons[0].unitPrice, unknown.addonsAmount, unknown.total], [null, null, null, null, null]);
is('a part left out is null too', readNextBill({ next_bill: {} }), { planAmount: null, addons: [], addonsAmount: null, total: null });
is('a negative amount is not a charge', readNextBill({ next_bill: { plan_amount: -5, total: -5 } }).total, null);
is('a real 0 the server sent stays 0', readNextBill({ next_bill: { plan_amount: 0, addons: [], addons_amount: 0, total: 0 } }).total, 0);
is('an add-on with no name is shown by its key; with neither it is left out',
  readNextBill({ next_bill: { addons: [{ addon_id: 'fax', qty: 1 }, { qty: 2, amount: 3 }, 'x'] } }).addons.map((a) => a.name), ['fax']);
is('"included" is only what the server said it is', readNextBill({ next_bill: { addons: [{ name: 'A', amount: 0 }, { name: 'B', amount: 0, included: 1 }] } }).addons.map((a) => a.included), [false, false]);

/* ---- the lines -------------------------------------------------------------- */

const lines = nextBillLines(bill, { planName: 'Business phone Standard', seats: 4 });
is('one line for the plan, one for each add-on held, and the total', lines.map((l) => l.kind), ['plan', 'addon', 'addon', 'total']);
is('the plan line is the server\'s amount - the discount is in it, and the list price is not multiplied',
  [lines[0].label, lines[0].detail, lines[0].value], ['Business phone Standard', '4 seats', '$69.40']);
is('not the old sum of list price × seats', lines.some((l) => l.value === '$80.00'), false);
is('a charged add-on: how many, what each costs, and its amount', [lines[1].label, lines[1].detail, lines[1].value, lines[1].inWords], ['2 × Paper-free fax', '$7.25 each', '$14.50', false]);
is('an add-on the plan includes says so and shows no charge', [lines[2].label, lines[2].detail, lines[2].value, lines[2].inWords], ['4 × Call notes', NEXT_BILL_INCLUDED_TEXT, NEXT_BILL_NO_CHARGE_TEXT, true]);
is('not "$0.00", and not the price its row carries', /\$/.test(lines[2].value + lines[2].detail), false);
is('the total is the server\'s, and says it is before tax', [lines[3].label, lines[3].value], [`Total, ${NEXT_BILL_BEFORE_TAX}`, '$83.90']);
is('"before tax" are the words', NEXT_BILL_BEFORE_TAX, 'before tax');

const partial = nextBillLines(unknown, { seats: 1 });
is('a plan amount the server could not work out is said in words', [partial[0].value, partial[0].inWords, partial[0].detail], ['Not available yet', true, '1 seat']);
is('so is an add-on amount', [partial[1].value, partial[1].detail], ['Not available yet', null]);
is('and the total - never $0', [partial[2].value, partial[2].inWords], ['Not available yet', true]);
is('no line of it prints a figure', partial.some((l) => /\$|\b0\b/.test(l.value)), false);
/* Held at a price of nothing, and not included by the plan: `amount: 0,
   included: false`. Charged nothing - and not called included, which it is not. */
const heldFree = nextBillLines(readNextBill({ next_bill: { plan_amount: 10, addons: [{ addon_id: 'fax', name: 'Paper-free fax', qty: 1, unit_price: 0, amount: 0, included: false }], addons_amount: 0, total: 10 } }))[1];
is('an add-on held at no charge says "No charge"', [heldFree.value, heldFree.inWords], [NEXT_BILL_NO_CHARGE_TEXT, true]);
is('and is not called included, and prints no "$0.00"', [heldFree.detail, /\$|Included/.test(`${heldFree.value} ${heldFree.detail}`)], [null, false]);
/* The server's own example. */
const example = readNextBill({
  next_billing_details: { original_price: 1, next_billing_amount: 3, next_billing_date: '2099-01-02' },
  next_bill: { plan_amount: 3, addons: [{ addon_id: 'ai-copilot', name: 'AI Copilot', qty: 3, unit_price: 10, amount: 30, included: false }, { addon_id: 'fax', name: 'Internet fax', qty: 2, unit_price: 0, amount: 0, included: true }], addons_amount: 30, total: 33 },
});
is('the server\'s example reads: the plan, a charged add-on, an included one, the total',
  nextBillLines(example, { planName: 'Business phone Standard', seats: 3 }).map((l) => [l.label, l.detail, l.value]),
  [['Business phone Standard', '3 seats', '$3.00'], ['3 × AI Copilot', '$10.00 each', '$30.00'], ['2 × Internet fax', NEXT_BILL_INCLUDED_TEXT, NEXT_BILL_NO_CHARGE_TEXT], ['Total, before tax', null, '$33.00']]);
/* A pending cancellation: the server sends zeros. The words for it carry no figure. */
is('the words for a pending cancellation carry no figure', /[$\d]/.test(NEXT_BILL_CANCELLING_SHORT + NEXT_BILL_CANCELLING_TEXT), false);
is('and say nothing will be charged', /nothing will be charged/.test(NEXT_BILL_CANCELLING_TEXT) && /cancellation is pending/.test(NEXT_BILL_CANCELLING_TEXT), true);
is('with no seats known, none are claimed; with no name, it is "Plan"', [nextBillLines(bill)[0].label, nextBillLines(bill)[0].detail], ['Plan', null]);
is('no add-ons held: the plan and the total', nextBillLines(readNextBill({ next_bill: { plan_amount: 69.4, addons: [], addons_amount: 0, total: 69.4 } })).map((l) => l.kind), ['plan', 'total']);
is('an add-on with no quantity sent claims none', nextBillLines(readNextBill({ next_bill: { addons: [{ name: 'Paper-free fax', amount: 7 }] } }))[1].label, 'Paper-free fax');

/* ---- one sentence under a headline figure ------------------------------------ */

is('what the total is made of', nextBillBreakdown(bill), 'Plan $69.40 · add-ons $14.50 · before tax');
is('with nothing held, add-ons are not mentioned', nextBillBreakdown(readNextBill({ next_bill: { plan_amount: 69.4, addons: [], addons_amount: 0, total: 69.4 } })), 'Plan $69.40 · before tax');
is('a part that is not known is said as not known', nextBillBreakdown(unknown), 'Plan not available yet · add-ons not available yet · before tax');

/* ---- nothing is added up here ------------------------------------------------ */

/* A total that disagrees with its parts is printed as the server sent it: the
   portal does not correct a bill, and does not make one. */
const odd = readNextBill({ next_bill: { plan_amount: 10, addons: [{ name: 'A', qty: 3, unit_price: 2, amount: 5 }], addons_amount: 99, total: 12.34 } });
is('the amounts are the server\'s, even where they do not add up', nextBillLines(odd).map((l) => l.value), ['$10.00', '$5.00', '$12.34']);
const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'next-bill.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
is('the library has no arithmetic on amounts in it', /(amount|Amount|price|Price|total|qty)\s*[*+]\s*[A-Za-z(]/.test(code) || /\.reduce\(/.test(code), false);
is('and reads none of the older fields the sum used to be made from', /next_billing_amount|original_price|payable_licenses/.test(code), false);

console.log(`\nnext-bill: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
