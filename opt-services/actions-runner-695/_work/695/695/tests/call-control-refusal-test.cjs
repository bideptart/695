/* The refusal decision: two event names, one message, one rollback.
 *
 *   npx esbuild src/lib/call-control-refusal.ts --bundle --platform=node \
 *     --format=cjs --outfile=tests/call-control-refusal.build.cjs
 *   node tests/call-control-refusal-test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('./call-control-refusal.build.cjs');

const NOW = 1_800_000_000_000;
const refusal = (extra = {}) => ({
  status: 403,
  ok: false,
  event: 'call-hangup',
  error: 'You can only end calls in the contact centres you look after.',
  target_uuid: 'CALL-A',
  ...extra,
});

test('the body is read as the server sends it, and nothing else is', () => {
  const read = lib.normalizeRefusal(refusal());
  assert.equal(read.status, 403);
  assert.equal(read.event, 'call-hangup');
  assert.equal(read.targetUuid, 'CALL-A');
  assert.equal(lib.normalizeRefusal(null), null);
  assert.equal(lib.normalizeRefusal('call-hangup'), null);
  assert.equal(lib.normalizeRefusal({ ok: false }), null, 'a body with no event is not a refusal');
  assert.equal(lib.normalizeRefusal({ event: 'call-hangup' }).status, null, 'no status is not zero');
});

test("the screen says the server's sentence, and falls back only when there is none", () => {
  assert.equal(
    lib.refusalMessage(lib.normalizeRefusal(refusal())),
    'You can only end calls in the contact centres you look after.',
  );
  assert.equal(
    lib.refusalMessage(lib.normalizeRefusal(refusal({ error: '' }))),
    "You can't do that on this call.",
  );
  assert.equal(lib.refusalMessage(null), "You can't do that on this call.");
  assert.equal(lib.CALL_CONTROL_REFUSAL_FALLBACK, "You can't do that on this call.");
});

test('a refused hang-up arrives under both names and is shown once', () => {
  const shouldAnnounce = lib.createRefusalDedupe(5_000);
  const control = lib.normalizeRefusal(refusal());
  const older = lib.normalizeRefusal(refusal());
  assert.equal(shouldAnnounce(control, NOW), true, 'call-control-refused');
  assert.equal(shouldAnnounce(older, NOW + 3), false, 'call-hangup-refused, same body');
  assert.equal(shouldAnnounce(control, NOW + 5_000), true, 'a later refusal is a new message');
  const other = lib.normalizeRefusal(refusal({ event: 'call-transfer', target_uuid: 'CALL-B' }));
  assert.equal(shouldAnnounce(other, NOW + 4), true, 'a different action is its own message');
  assert.deepEqual([...lib.CALL_CONTROL_REFUSAL_EVENTS], [
    'call-control-refused',
    'call-hangup-refused',
  ]);
});

test('a refusal rolls back only the change it contradicts', () => {
  lib.resetCallControlRollbacks();
  const undone = [];
  lib.registerCallControlRollback(
    { event: 'add-call-conf', targets: ['CONF-1', '2002'], rollback: () => undone.push('added') },
    NOW,
  );
  lib.registerCallControlRollback(
    { event: 'transcript', targets: ['SIP-9'], rollback: () => undone.push('transcript') },
    NOW,
  );

  assert.equal(
    lib.runCallControlRollbacks(lib.normalizeRefusal(refusal({ event: 'call-hangup' })), NOW + 10),
    0,
    'an action with no optimistic state undoes nothing',
  );
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'add-call-conf', target_uuid: 'CONF-OTHER' })),
      NOW + 10,
    ),
    0,
    'another conference is not this screen',
  );
  assert.deepEqual(undone, []);

  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'add-call-conf', target_uuid: 'conf-1' })),
      NOW + 10,
    ),
    1,
  );
  assert.deepEqual(undone, ['added']);
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'add-call-conf', target_uuid: 'CONF-1' })),
      NOW + 20,
    ),
    0,
    'the second event name must not undo the same change twice',
  );
  assert.deepEqual(undone, ['added']);
});

test('with no target named, one candidate rolls back and an ambiguous set does not', () => {
  lib.resetCallControlRollbacks();
  const undone = [];
  const forgetFirst = lib.registerCallControlRollback(
    { event: 'transcript', targets: ['SIP-1'], rollback: () => undone.push('one') },
    NOW,
  );
  lib.registerCallControlRollback(
    { event: 'transcript', targets: ['SIP-2'], rollback: () => undone.push('two') },
    NOW,
  );
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'transcript', target_uuid: '' })),
      NOW + 10,
    ),
    0,
    'two calls could have been refused, so neither is guessed at',
  );
  forgetFirst();
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'transcript', target_uuid: '' })),
      NOW + 10,
    ),
    1,
  );
  assert.deepEqual(undone, ['two']);
});

test('an old optimistic change is left alone, and a throwing rollback is survived', () => {
  lib.resetCallControlRollbacks();
  lib.registerCallControlRollback(
    { event: 'park-call', targets: ['SIP-5'], rollback: () => { throw new Error('screen gone'); } },
    NOW,
  );
  lib.registerCallControlRollback(
    { event: 'park-call', targets: ['SIP-6'], rollback: () => {} },
    NOW,
  );
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'park-call', target_uuid: 'SIP-5' })),
      NOW + lib.CALL_CONTROL_ROLLBACK_TTL_MS + 1,
    ),
    0,
    'a minute later the screen has moved on',
  );
  assert.equal(
    lib.runCallControlRollbacks(
      lib.normalizeRefusal(refusal({ event: 'park-call', target_uuid: 'SIP-5' })),
      NOW + 10,
    ),
    1,
    'a rollback that throws is still counted and does not escape',
  );
});

test('the mutant: the checks above can fail', () => {
  const mutantMessage = () => lib.CALL_CONTROL_REFUSAL_FALLBACK;
  assert.notEqual(
    mutantMessage(lib.normalizeRefusal(refusal())),
    lib.refusalMessage(lib.normalizeRefusal(refusal())),
    'a paraphrasing UI would be caught',
  );

  const mutantSelect = (pending, sought) => pending.filter((one) => one.event === sought.event);
  const pending = [
    { event: 'add-call-conf', targets: ['CONF-1'], rollback: () => {}, registeredAt: NOW },
    { event: 'add-call-conf', targets: ['CONF-2'], rollback: () => {}, registeredAt: NOW },
  ];
  const sought = lib.normalizeRefusal(refusal({ event: 'add-call-conf', target_uuid: 'CONF-2' }));
  assert.equal(lib.selectRefusedActions(pending, sought, NOW + 10).length, 1);
  assert.equal(mutantSelect(pending, sought).length, 2, 'ignoring the target would roll back both');

  const mutantDedupe = () => true;
  const shouldAnnounce = lib.createRefusalDedupe(5_000);
  const body = lib.normalizeRefusal(refusal());
  shouldAnnounce(body, NOW);
  assert.equal(shouldAnnounce(body, NOW + 3), false);
  assert.equal(mutantDedupe(), true, 'without the de-dupe a hang-up would say it twice');
});
