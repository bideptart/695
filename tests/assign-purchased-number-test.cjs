/* Proves a fax line bought for somebody actually reaches them.
 *
 * The defect this covers: the Stripe webhook provisions the fax DID with
 * `user_uuid` set to the BUYER, and `/api/did/assign-did/:uuid` only assigns
 * numbers whose `user_uuid` is empty. So the assignment the whole
 * buy-from-a-person feature exists for answered 422 "DID number is already
 * assigned." and nothing happened - quietly, because the number WAS in the
 * inventory, just on the wrong person.
 *
 * Two rules are load-bearing here and both are tested:
 *   - recover ONLY from "already assigned". Releasing a number to recover from
 *     a cap refusal would take a number off whoever legitimately holds it.
 *   - recover by releasing, never by `type: 're-assign'`, which overwrites the
 *     person's outbound caller ID with their fax number.
 */

const {
  assignPurchasedNumber,
  holderUuidOf,
  isAlreadyAssignedRefusal,
  serverMessageOf,
} = require('./assign-purchased-number.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

/* The refusal this recovers from is 422 {success:false, message} - the shape
   BaseController.sendError actually produces. Reading the wrong field would
   make a recoverable refusal look unknown and the recovery would never run. */
const refusal = (message) => ({ response: { data: { success: false, message } } });
const nestedRefusal = (message) => ({ response: { data: { error: { message } } } });

/* --- reading the server's answer --- */
check('reads the flat message', serverMessageOf(refusal('DID number is already assigned.')), 'DID number is already assigned.');
check('reads a nested message', serverMessageOf(nestedRefusal('DID number is already assigned.')), 'DID number is already assigned.');
check('falls back to the error itself', serverMessageOf(new Error('Network Error')), 'Network Error');
check('nothing at all is empty, not a crash', serverMessageOf(null), '');

check('the refusal we can fix', isAlreadyAssignedRefusal(refusal('DID number is already assigned.')), true);
check('nested, same answer', isAlreadyAssignedRefusal(nestedRefusal('DID number is already assigned.')), true);
check('case and spacing do not matter', isAlreadyAssignedRefusal(refusal('did number is  ALREADY   assigned')), true);
check('a cap refusal is NOT ours to fix', isAlreadyAssignedRefusal(refusal('A person can hold at most 30 numbers.')), false);
check('an unknown user is NOT ours to fix', isAlreadyAssignedRefusal(refusal('User not found.')), false);
check('a network failure is NOT ours to fix', isAlreadyAssignedRefusal(new Error('Network Error')), false);

/* --- who holds the number --- */
const rows = [
  { did_number: '+12125550100', user_uuid: 'buyer-uuid' },
  { did_number: '+1 (212) 555-0199', user_uuid: 'bob-uuid' },
  { did_number: '+12125550200', user_uuid: null },
];
check('finds the holder', holderUuidOf(rows, '+12125550100'), 'buyer-uuid');
check('formatting is ignored', holderUuidOf(rows, '12125550199'), 'bob-uuid');
check('an unheld number has no holder', holderUuidOf(rows, '+12125550200'), '');
check('a number not in the list has no holder', holderUuidOf(rows, '+12125559999'), '');
check('no list at all is not a crash', holderUuidOf(null, '+12125550100'), '');

/* --- the assignment itself --- */
const recorder = (plan) => {
  const calls = [];
  let attempt = 0;
  return {
    calls,
    assign: async (payload) => {
      calls.push(['assign', payload]);
      const outcome = plan[attempt++];
      if (outcome) throw outcome;
      return { ok: true };
    },
    unassign: async (payload) => {
      calls.push(['unassign', payload]);
      return { ok: true };
    },
  };
};

(async () => {
  /* The ordinary case: a spare number, one call, done. */
  let r = recorder([null]);
  check(
    'a free number is assigned in one call',
    await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }),
    'assigned',
  );
  check('and nothing was released', r.calls, [['assign', { uuid: 'bob-uuid', did_number: '+12125550100' }]]);

  /* The reported defect: the number arrived held by the buyer. */
  r = recorder([refusal('DID number is already assigned.'), null]);
  check(
    'a number held by the buyer still reaches the person',
    await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }),
    'assigned',
  );
  check('released first, then assigned', r.calls.map((c) => c[0]), ['assign', 'unassign', 'assign']);

  /* The rule that keeps this from being destructive. */
  r = recorder([refusal('A person can hold at most 30 numbers.')]);
  check(
    'a cap refusal fails rather than releasing the number',
    await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }),
    'failed',
  );
  check('nothing was released', r.calls.map((c) => c[0]), ['assign']);

  /* One retry, not a loop. */
  r = recorder([refusal('DID number is already assigned.'), refusal('DID number is already assigned.')]);
  check(
    'a second refusal is reported, not retried again',
    await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }),
    'failed',
  );
  check('exactly one release attempt', r.calls.filter((c) => c[0] === 'unassign').length, 1);

  /* Already where it belongs: do not churn the caller ID for nothing. */
  r = recorder([null]);
  check(
    'a number already on the right person is left alone',
    await assignPurchasedNumber({
      didNumber: '+12125550199', personUuid: 'bob-uuid',
      assign: r.assign, unassign: r.unassign, liveNumbers: rows,
    }),
    'already-theirs',
  );
  check('and nothing was called', r.calls, []);

  /* The list is an optimisation, not a requirement. */
  r = recorder([refusal('DID number is already assigned.'), null]);
  check(
    'the list showing the WRONG holder still assigns',
    await assignPurchasedNumber({
      didNumber: '+12125550100', personUuid: 'bob-uuid',
      assign: r.assign, unassign: r.unassign, liveNumbers: rows,
    }),
    'assigned',
  );

  /* Nonsense in, refusal out - never a stray release. */
  r = recorder([null]);
  check('no number is a failure', await assignPurchasedNumber({ didNumber: '', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }), 'failed');
  check('no person is a failure', await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: '', assign: r.assign, unassign: r.unassign }), 'failed');
  check('and neither touched the server', r.calls, []);

  /* A release that itself fails must not be reported as an assignment. */
  r = recorder([refusal('DID number is already assigned.')]);
  r.unassign = async () => { throw new Error('Network Error'); };
  check(
    'a failed release is reported as failed',
    await assignPurchasedNumber({ didNumber: '+12125550100', personUuid: 'bob-uuid', assign: r.assign, unassign: r.unassign }),
    'failed',
  );

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
