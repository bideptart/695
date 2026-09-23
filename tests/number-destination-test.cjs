/* A number with no destination, and what the caller is told about the caller.
 *
 * The state under test is the one C7 leaves behind on purpose: the owner is
 * removed and the number keeps its routing — except when it never had any. The
 * control throughout is a number that IS routed, which must produce no message
 * at all, because a warning that appears on every row is a warning nobody
 * reads.
 */

const {
  hasDestination,
  fallbackOffice,
  describeDestination,
  needsDestination,
  countByState,
} = require('./number-destination.build.cjs');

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

const routed = { call_handling: { business_hours: { type: 'EXTENSION', name: 'Asha', value: '2001' } } };

const HQ = { uuid: 'hq', name: 'Head Office', is_default: 1, office_routed: true };
const MUMBAI = { uuid: 'mum', name: 'Mumbai', is_default: 0, office_routed: true };
const BARE = { uuid: 'bare', name: 'New Site', is_default: 0, office_routed: false };
const OFFICES = [HQ, MUMBAI, BARE];

/* ---- Is there a destination at all? -------------------------------------- */

ok('CONTROL: a routed number has one',
  hasDestination({ forward_call_actions: routed }) === true);
ok('the same thing as a JSON string reads the same',
  hasDestination({ forward_call_actions: JSON.stringify(routed) }) === true);
ok('null has none', hasDestination({ forward_call_actions: null }) === false);
ok('an empty string has none', hasDestination({ forward_call_actions: '' }) === false);
ok('an empty object has none', hasDestination({ forward_call_actions: {} }) === false);
ok('a slot with no type has none',
  hasDestination({ forward_call_actions: { call_handling: { business_hours: { name: 'x' } } } }) === false);
ok('a cleared slot stored as NONE has none',
  hasDestination({ forward_call_actions: { call_handling: { business_hours: { type: 'NONE' } } } }) === false);
ok('a cleared slot stored as HANGUP has none',
  hasDestination({ forward_call_actions: { call_handling: { business_hours: { type: 'HANGUP' } } } }) === false);
ok('malformed JSON does not throw, it reads as none',
  hasDestination({ forward_call_actions: '{not json' }) === false);

/* ---- Which office a caller would land on --------------------------------- */

is("the number's own office wins",
  fallbackOffice({ site_uuid: 'mum' }, OFFICES).uuid, 'mum');
is('a number with no office falls back to the default',
  fallbackOffice({ site_uuid: null }, OFFICES).uuid, 'hq');
is('a number pointing at an office that is gone falls back to the default',
  fallbackOffice({ site_uuid: 'vanished' }, OFFICES).uuid, 'hq');
is('with no default at all it returns null rather than guessing the first',
  fallbackOffice({ site_uuid: null }, [MUMBAI, BARE]), null);

/* ---- THE MESSAGE --------------------------------------------------------- */

{
  const verdict = describeDestination({ forward_call_actions: null, site_uuid: 'mum' }, OFFICES);
  is('an unrouted number at a routed office names that office',
    verdict.message, "This number has no destination. Callers reach Mumbai's main line.");
  is('and is not a warning, because nothing is broken', verdict.warn, false);
  is('the state says where it lands', verdict.state, 'FALLS_BACK_TO_OFFICE');
  is('the office comes back with it', verdict.office.uuid, 'mum');
}

{
  const verdict = describeDestination({ forward_call_actions: null, site_uuid: null }, OFFICES);
  ok('a number with no office of its own names the DEFAULT office',
    verdict.message.includes('Head Office'));
}

{
  const verdict = describeDestination({ forward_call_actions: null, site_uuid: 'bare' }, OFFICES);
  is('an office with no routing of its own means the caller hears an error',
    verdict.message, 'This number has no destination. Callers hear an error until you choose one.');
  is('and that IS a warning', verdict.warn, true);
  is('the state says so', verdict.state, 'NOWHERE');
}

{
  const verdict = describeDestination({ forward_call_actions: null, site_uuid: null }, [BARE]);
  is('no office to fall back to is the same error', verdict.state, 'NOWHERE');
  is('and it does not name an office it could not find', verdict.office, undefined);
}

/* ---- THE CONTROL: a routed number says nothing --------------------------- */

{
  const verdict = describeDestination({ forward_call_actions: routed, site_uuid: 'mum' }, OFFICES);
  is('CONTROL: a routed number is ROUTED', verdict.state, 'ROUTED');
  is('CONTROL: and carries no message at all', verdict.message, '');
  is('CONTROL: and is not a warning', verdict.warn, false);
  ok('CONTROL: and needs nothing chosen', needsDestination(verdict) === false);
}

{
  const verdict = describeDestination({ is_fax_enabled: 1, forward_call_actions: null }, OFFICES);
  is('a fax number is left alone entirely', verdict.state, 'FAX');
  is('and says nothing', verdict.message, '');
  ok('and offers no button', needsDestination(verdict) === false);
}

/* ---- The button ----------------------------------------------------------- */

ok('a number that falls back is still offered a destination',
  needsDestination(describeDestination({ forward_call_actions: null, site_uuid: 'mum' }, OFFICES)) === true);
ok('a number that goes nowhere certainly is',
  needsDestination(describeDestination({ forward_call_actions: null, site_uuid: 'bare' }, OFFICES)) === true);

/* ---- The count above the table ------------------------------------------- */

is('a mixed page counts correctly',
  countByState([
    { forward_call_actions: routed, site_uuid: 'mum' },
    { forward_call_actions: null, site_uuid: 'mum' },
    { forward_call_actions: null, site_uuid: 'bare' },
    { is_fax_enabled: 1 },
  ], OFFICES),
  { ROUTED: 1, FALLS_BACK_TO_OFFICE: 1, NOWHERE: 1, FAX: 1 });

is('CONTROL: a page where everything is routed counts one thing only',
  countByState([
    { forward_call_actions: routed },
    { forward_call_actions: routed },
  ], OFFICES),
  { ROUTED: 2, FALLS_BACK_TO_OFFICE: 0, NOWHERE: 0, FAX: 0 });

is('an empty page is an empty count, not a crash',
  countByState([], OFFICES),
  { ROUTED: 0, FALLS_BACK_TO_OFFICE: 0, NOWHERE: 0, FAX: 0 });

console.log(`number-destination: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
