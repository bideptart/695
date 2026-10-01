/* Exactly one default office, and what falls back to it.
 *
 * The rule that matters is the one an admin can walk into: the default office
 * cannot be deleted or un-flagged unless the SAME action names its successor.
 * The control beside it is an ordinary office being deleted without ceremony.
 */

const {
  isDefaultOffice,
  defaultOffice,
  shouldBecomeDefault,
  checkDeleteOffice,
  checkClearDefault,
  planDefaultChange,
  resolveOffice,
  proposeDefaults,
  tooManyDefaults,
} = require('./default-office.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const OFFICES = [
  { uuid: 'hq', name: 'Head Office', is_default: 1, created_at: '2025-01-01' },
  { uuid: 'mum', name: 'Mumbai', is_default: 0, created_at: '2025-06-01' },
];

/* ---- The live column reads in four shapes -------------------------------- */

ok('1 is default', isDefaultOffice({ uuid: 'a', name: 'A', is_default: 1 }) === true);
ok('"1" is default', isDefaultOffice({ uuid: 'a', name: 'A', is_default: '1' }) === true);
ok('true is default', isDefaultOffice({ uuid: 'a', name: 'A', is_default: true }) === true);
ok('"true" is default', isDefaultOffice({ uuid: 'a', name: 'A', is_default: 'true' }) === true);
ok('CONTROL: 0 is not', isDefaultOffice({ uuid: 'a', name: 'A', is_default: 0 }) === false);
ok('CONTROL: null is not', isDefaultOffice({ uuid: 'a', name: 'A', is_default: null }) === false);

is('the default is found', defaultOffice(OFFICES).uuid, 'hq');
is('a deleted office is never the default',
  defaultOffice([{ uuid: 'x', name: 'X', is_default: 1, deleted_at: '2026-01-01' }]), undefined);

/* ---- The first office gets the flag -------------------------------------- */

ok('a company with no offices: the first one becomes the default', shouldBecomeDefault([]) === true);
ok('CONTROL: a company that already has one does not get a second', shouldBecomeDefault(OFFICES) === false);
ok('a company whose only default was deleted gets a new one',
  shouldBecomeDefault([{ uuid: 'x', name: 'X', is_default: 1, deleted_at: '2026-01-01' }]) === true);

/* ---- Deleting ------------------------------------------------------------- */

is('CONTROL: an ordinary office deletes with no successor needed',
  checkDeleteOffice('mum', OFFICES), { ok: true });

is('the default cannot be deleted without naming a successor',
  checkDeleteOffice('hq', OFFICES).code, 'NO_SUCCESSOR');
ok('the refusal names the office',
  checkDeleteOffice('hq', OFFICES).message.includes('Head Office'));

is('the default deletes when the successor is named in the same action',
  checkDeleteOffice('hq', OFFICES, 'mum'), { ok: true });

is('a successor that does not exist is refused',
  checkDeleteOffice('hq', OFFICES, 'nowhere').code, 'NOT_FOUND');

is('the last office cannot be deleted at all',
  checkDeleteOffice('hq', [OFFICES[0]], null).code, 'LAST_OFFICE');
is('and naming a successor does not help when there is none',
  checkDeleteOffice('hq', [OFFICES[0]], 'mum').code, 'LAST_OFFICE');

/* ---- Un-flagging ---------------------------------------------------------- */

is('the default cannot simply stop being the default',
  checkClearDefault('hq', OFFICES).code, 'NO_SUCCESSOR');
is('it can when another takes over', checkClearDefault('hq', OFFICES, 'mum'), { ok: true });
is('naming itself is not naming a successor',
  checkClearDefault('hq', OFFICES, 'hq').code, 'NO_SUCCESSOR');
is('CONTROL: a non-default office un-flagging is a no-op',
  checkClearDefault('mum', OFFICES), { ok: true });

/* ---- The transaction's intention ----------------------------------------- */

is('the change clears the old and sets the new',
  planDefaultChange(OFFICES, 'mum'), { clear: ['hq'], set: 'mum' });

is('a company that somehow has two defaults has both cleared',
  planDefaultChange([
    { uuid: 'a', name: 'A', is_default: 1 },
    { uuid: 'b', name: 'B', is_default: 1 },
    { uuid: 'c', name: 'C', is_default: 0 },
  ], 'c'), { clear: ['a', 'b'], set: 'c' });

is('setting an office that does not exist sets nothing',
  planDefaultChange(OFFICES, 'nowhere').set, null);

/* ---- The fallback --------------------------------------------------------- */

is('a thing with its own office keeps it', resolveOffice('mum', OFFICES).uuid, 'mum');
is('a thing with no office lands on the default', resolveOffice(null, OFFICES).uuid, 'hq');
is('a thing pointing at a deleted office lands on the default',
  resolveOffice('gone', OFFICES).uuid, 'hq');
is('with no default at all it returns null rather than guessing',
  resolveOffice(null, [{ uuid: 'a', name: 'A', is_default: 0 }]), null);

/* ---- The dry-run report --------------------------------------------------- */

{
  const proposals = proposeDefaults([
    { company_uuid: 'c1', offices: [
      { uuid: 'old', name: 'Old', is_default: 0, created_at: '2024-01-01' },
      { uuid: 'new', name: 'New', is_default: 0, created_at: '2025-01-01' },
    ] },
    { company_uuid: 'c2', offices: OFFICES },
  ]);
  is('only the company without a default is proposed for', proposals.length, 1);
  is('the oldest office is the proposal', proposals[0].propose_uuid, 'old');
  is('it says how many offices that company has', proposals[0].office_count, 2);
}

is('CONTROL: a company with no offices at all is not proposed for',
  proposeDefaults([{ company_uuid: 'c3', offices: [] }]).length, 0);

is('CONTROL: 181 today — every company has exactly one, so nothing is proposed',
  proposeDefaults([{ company_uuid: 'c2', offices: OFFICES }]).length, 0);

is('a company with two defaults is reported separately',
  tooManyDefaults([{ company_uuid: 'c1', offices: [
    { uuid: 'a', name: 'A', is_default: 1 },
    { uuid: 'b', name: 'B', is_default: 1 },
  ] }]).length, 1);

is('CONTROL: a company with one default is not',
  tooManyDefaults([{ company_uuid: 'c2', offices: OFFICES }]).length, 0);

console.log(`default-office: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
