/* What the Roles screens say the server does about the BILLING permissions,
 * since four billing routes began to refuse.
 *
 * src/lib/server-enforcement-truth.ts is a dated census of which permission
 * checks the server refuses on and which it only records. It called every
 * billing permission "recorded, not yet refused". Since the round-3 server
 * change that is no longer so: buying or stopping an add-on, and scheduling or
 * withdrawing a plan change, are refused without `billing.action.change_plan`
 * (403, in the server's own sentence). The census is left as measured; what
 * changed after it is written as a dated amendment, and the labels are derived
 * from both.
 *
 * The census itself is re-derived from its fixture by
 * tests/server-enforcement-truth-test.cjs, which needs that fixture. This test
 * needs nothing but the module, so it runs in `npm run test:core`.
 */

const truth = require('./server-enforcement-truth.build.cjs');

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

const census = truth.PERMISSION_AREAS.find((area) => area.id === 'billing');
const row = truth.permissionAreaRows().find((r) => r.id === 'billing');
const amendments = truth.ENFORCEMENT_AMENDMENTS.filter((entry) => entry.areaId === 'billing');

is('the census for Billing is left as it was measured', [census.enforceRows, census.reportRows, census.enforcedVia], [0, 5, []]);
is('one amendment, for the key the four routes ask for', amendments.map((entry) => [entry.key, entry.enforceRows]), [['billing.action.change_plan', 4]]);
is('it is a key the census already files under Billing', census.keys.includes('billing.action.change_plan'), true);
const cited = amendments[0].enforcedVia.join(' ');
is('it names the four routes', ['POST /api/company-addon/buy', 'POST /api/company-addon/cancel', 'POST /api/plan/change/request', 'GET /api/plan/cancel/request/:uuid'].filter((route) => !cited.includes(route)), []);
is('it is dated, and says which server change it came with', [/October 2026/.test(amendments[0].since), /round-3/.test(amendments[0].since)], [true, true]);

is('Billing is no longer "recorded, not yet refused"', row.status, 'partly');
is('and is not called "refused" either: paying and renewing still only record', row.statusWords, 'refused on some routes, only recorded on others');
is('its citation names where it refuses', /company-addon\/buy/.test(row.citation) && /plan\/change\/request/.test(row.citation), true);
is('and where it still only records', /records only on .*paymentRoute/.test(row.citation), true);
is('the amended area adds to the census rather than replacing it', [truth.amendedArea(census).enforceRows, truth.amendedArea(census).reportRows], [4, 5]);
is('an area with no amendment is returned as it is', truth.amendedArea(truth.PERMISSION_AREAS[0]), truth.PERMISSION_AREAS[0]);

const note = truth.PERMISSIONS_ARE_CHECKED_NOTE;
const partly = note.slice(note.indexOf('Refused on some routes and only recorded on others'), note.indexOf('Recorded but NOT yet refused'));
const recorded = note.slice(note.indexOf('Recorded but NOT yet refused'), note.indexOf('Since the round-3'));
is('the sentence on the Roles screens puts Billing with the partly-refused areas', partly.includes('Billing'), true);
is('and no longer with the ones that refuse nobody', recorded.includes('Billing'), false);
is('it says what is refused, and since when', /Since the round-3 server change of October 2026, Billing refuses buying or stopping an add-on, and scheduling or withdrawing a plan change without the permission/.test(note), true);
is('the census count is not rewritten: it is said that these routes are not in it', /those routes are not in the count above/.test(note) && note.includes(String(truth.GUARD_ROWS_ENFORCE)) && note.includes(String(truth.GUARD_ROWS_REPORT)), true);
is('the other areas are as the census left them', truth.permissionAreaRows().filter((r) => r.id !== 'billing').map((r) => r.status),
  truth.PERMISSION_AREAS.filter((area) => area.id !== 'billing').map((area) => truth.deriveAreaStatus(area)));
is('the sentence still never says a bare "is enforced"', /\bis enforced\b/.test(note), false);

console.log(`\nserver-enforcement-amendments: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
