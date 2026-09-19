/* Proves the fax-line dialog never tells somebody to buy capacity they own.
 *
 * Capacity is two numbers from two requests - licences held, fax numbers in
 * use. The expensive failure is not arithmetic, it is a list that has not
 * loaded looking exactly like a list with nothing in it. An admin holding five
 * spare licences must not be invited to buy a sixth because a request was slow.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-line-capacity.ts --bundle --platform=node --format=cjs --outfile=tests/fax-line-capacity.build.cjs
 */

const {
  faxCapacity,
  capacityNote,
  addingSpendsNewLicence,
  FAX_ADDON_KEY,
} = require('./fax-line-capacity.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

const lic = (qty, status = 'ACTIVE') => ({ addon_id: 'fax', qty, status });
const faxNum = () => ({ did_number: '+12125550100', is_fax_enabled: true });
const voiceNum = () => ({ did_number: '+12125550101', is_fax_enabled: false });

/* --- the ordinary cases --- */
check('three held, one used, two spare',
  faxCapacity([lic(3)], [faxNum(), voiceNum()]),
  { state: 'spare', held: 3, consumed: 1, spare: 2 });

check('held and consumed equal means none spare',
  faxCapacity([lic(2)], [faxNum(), faxNum()]).state, 'none');

check('never bought one reads as unlicensed, not as none',
  faxCapacity([], [voiceNum()]).state, 'unlicensed');

/* Those two are different sentences to a customer: one needs explaining, the
   other just needs a button. */
check('unlicensed and none say different things',
  capacityNote(faxCapacity([], [])) !== capacityNote(faxCapacity([lic(1)], [faxNum()])), true);

/* --- the expensive failure --- */
check('licences not loaded is UNKNOWN, never unlicensed',
  faxCapacity(undefined, [voiceNum()]).state, 'unknown');
check('numbers not loaded is UNKNOWN, never spare',
  faxCapacity([lic(5)], undefined).state, 'unknown');
check('neither loaded is unknown', faxCapacity(null, null).state, 'unknown');
/* The sentence must not claim anything while unknown. */
check('unknown says it is checking, not that you have none',
  capacityNote(faxCapacity(null, null)), 'Checking your fax licences…');
/* And the dialog must withhold the cost rather than guess it. */
check('unknown withholds the buy-or-not answer',
  addingSpendsNewLicence(faxCapacity(null, null)), null);

/* --- counting rules --- */
check('only fax-enabled numbers consume a licence',
  faxCapacity([lic(2)], [voiceNum(), voiceNum(), voiceNum()]).consumed, 0);
/* A cancelled licence still runs to period end, so it still holds capacity -
   billing the customer for a period and refusing them its use would be theft
   of a kind nobody notices. */
check('a cancelled-but-unexpired licence still counts as held',
  faxCapacity([lic(1, 'CANCELLED')], []).held, 1);
check('an ended licence does not count',
  faxCapacity([lic(1, 'ENDED')], []).held, 0);
check('licences of other kinds are ignored',
  faxCapacity([{ addon_id: 'toll-free', qty: 9, status: 'ACTIVE' }], []).held, 0);
check('multiple fax rows add up',
  faxCapacity([lic(2), lic(3)], []).held, 5);

/* Over-consumption must not produce a negative spare - it reads as a credit. */
check('more fax numbers than licences floors spare at zero',
  faxCapacity([lic(1)], [faxNum(), faxNum(), faxNum()]).spare, 0);
check('and reports none, not unlicensed',
  faxCapacity([lic(1)], [faxNum(), faxNum()]).state, 'none');

/* --- spending --- */
check('a spare licence does not buy another', addingSpendsNewLicence(faxCapacity([lic(2)], [])), false);
check('no spare means this buys one', addingSpendsNewLicence(faxCapacity([lic(1)], [faxNum()])), true);
check('unlicensed means this buys one', addingSpendsNewLicence(faxCapacity([], [])), true);

/* The key that ties client catalogue to server row. */
check('catalogue key', FAX_ADDON_KEY, 'fax');

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
