/* My Phone, round 2: the Do Not Disturb schedule and priority callers.
 *
 * Pure helpers from src/lib/phone-dnd-extras.ts, plus one check that the
 * immediate Do Not Disturb switch (saveConfirmedDnd) carries both stored keys
 * through untouched. Run by scripts/test-core-regressions.mjs against freshly
 * compiled bundles placed beside this file.
 */
const assert = require('node:assert/strict');
const {
  DND_DAYS,
  addPriorityCaller,
  buildDndExtrasPayload,
  callerInitials,
  cleanNumber,
  defaultDndSchedule,
  defaultPriorityCallers,
  isOvernight,
  isValidNumber,
  maskNumber,
  normaliseDndSchedule,
  normalisePriorityCallers,
  priorityChip,
  removePriorityCaller,
  toggleDay,
  validateDndSchedule,
  PRIORITY_ERRORS,
  PRIORITY_MAX,
} = require('./phone-dnd-extras.build.cjs');
const { saveConfirmedDnd } = require('./save-confirmed-dnd.build.cjs');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/* ---- schedule ------------------------------------------------------------ */

test('default schedule: off, Mon-Fri, 18:00 -> 08:00', () => {
  assert.deepEqual(defaultDndSchedule(), {
    enabled: false,
    days: ['mon', 'tue', 'wed', 'thu', 'fri'],
    start: '18:00',
    end: '08:00',
  });
  assert.deepEqual(DND_DAYS, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
});

test('normalise schedule: absent and malformed values fall back safely', () => {
  for (const raw of [undefined, null, 'x', 7, [], true]) {
    assert.deepEqual(normaliseDndSchedule(raw), defaultDndSchedule());
  }
  assert.deepEqual(
    normaliseDndSchedule({ enabled: 'true', days: ['sun', 'mon', 'xyz', 'mon'], start: '25:00', end: '7:00' }),
    { enabled: false, days: ['mon', 'sun'], start: '18:00', end: '08:00' },
  );
  assert.deepEqual(
    normaliseDndSchedule({ enabled: true, days: 'mon', start: '22:30', end: '06:15' }),
    { enabled: true, days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '22:30', end: '06:15' },
  );
  /* A stored empty list stays empty (allowed while the schedule is off). */
  assert.deepEqual(normaliseDndSchedule({ enabled: false, days: [] }).days, []);
});

test('toggle day keeps week order', () => {
  assert.deepEqual(toggleDay(['fri', 'mon'], 'wed'), ['mon', 'wed', 'fri']);
  assert.deepEqual(toggleDay(['mon', 'wed'], 'mon'), ['wed']);
});

test('validate schedule', () => {
  assert.equal(validateDndSchedule({ ...defaultDndSchedule(), days: [] }), null, 'off is never blocked');
  assert.equal(validateDndSchedule({ ...defaultDndSchedule(), enabled: true }), null);
  assert.equal(validateDndSchedule({ enabled: true, days: [], start: '18:00', end: '08:00' }), 'Pick at least one day.');
  assert.equal(
    validateDndSchedule({ enabled: true, days: ['mon'], start: '09:00', end: '09:00' }),
    'The start and end times must be different.',
  );
  assert.equal(
    validateDndSchedule({ enabled: true, days: ['mon'], start: '', end: '09:00' }),
    'Enter a start and an end time.',
  );
});

test('overnight range is allowed and recognised', () => {
  assert.equal(isOvernight({ start: '18:00', end: '08:00' }), true);
  assert.equal(isOvernight({ start: '08:00', end: '18:00' }), false);
  assert.equal(validateDndSchedule({ enabled: true, days: ['sat'], start: '23:00', end: '01:00' }), null);
});

/* ---- priority callers ---------------------------------------------------- */

test('clean and validate numbers', () => {
  assert.equal(cleanNumber(' +1 (212) 555-01.23 '), '+12125550123');
  assert.equal(isValidNumber('+1 212 555 0123'), true);
  assert.equal(isValidNumber('2125550'), true, 'seven digits');
  assert.equal(isValidNumber('212555'), false, 'six digits');
  assert.equal(isValidNumber('+1234567890123456'), false, 'sixteen digits');
  assert.equal(isValidNumber('+12a5550123'), false);
  assert.equal(isValidNumber('++12125550123'), false);
  assert.equal(isValidNumber(undefined), false);
});

test('add: the three inline errors and a clean row', () => {
  assert.deepEqual(addPriorityCaller([], 'Mum', 'abc'), { ok: false, error: PRIORITY_ERRORS.invalid });
  assert.equal(PRIORITY_ERRORS.invalid, 'Enter a valid number, for example +12125550123.');
  const one = addPriorityCaller([], '  Mum  ', '+1 212-555-0123');
  assert.deepEqual(one, { ok: true, list: [{ name: 'Mum', number: '+12125550123' }] });
  assert.deepEqual(addPriorityCaller(one.list, '', '12125550123'), { ok: false, error: PRIORITY_ERRORS.duplicate });
  assert.equal(PRIORITY_ERRORS.duplicate, 'That number is already on your list.');
  const full = Array.from({ length: PRIORITY_MAX }, (_, i) => ({ name: '', number: `+1212555${String(i).padStart(4, '0')}` }));
  assert.deepEqual(addPriorityCaller(full, '', '+447700900123'), { ok: false, error: PRIORITY_ERRORS.full });
  assert.equal(PRIORITY_ERRORS.full, 'You can add up to 20 priority callers.');
  const longName = addPriorityCaller([], 'x'.repeat(40), '+447700900123');
  assert.equal(longName.list[0].name.length, 30);
});

test('remove', () => {
  const list = [{ name: 'A', number: '+111111111' }, { name: 'B', number: '+222222222' }];
  assert.deepEqual(removePriorityCaller(list, '+111111111'), [list[1]]);
});

test('mask keeps first two digits and last four', () => {
  assert.equal(maskNumber('+12125550123'), '+12•••••0123');
  assert.equal(maskNumber('447700900123'), '44••••••0123');
  assert.equal(maskNumber('+1234567'), '+12•4567');
  assert.ok(!maskNumber('+12125550123').includes('555'));
});

test('initials and chip', () => {
  assert.equal(callerInitials('asha rao patel'), 'AR');
  assert.equal(callerInitials(''), '#');
  assert.equal(priorityChip({ enabled: false, list: [{ name: '', number: '+111111111' }] }), 'Off');
  assert.equal(priorityChip({ enabled: true, list: [] }), '0 numbers');
  assert.equal(priorityChip({ enabled: true, list: [{ name: '', number: '+111111111' }] }), '1 number');
  assert.equal(priorityChip({ enabled: true, list: [{}, {}] }), '2 numbers');
});

test('normalise priority callers', () => {
  for (const raw of [undefined, null, 'x', [], 3]) {
    assert.deepEqual(normalisePriorityCallers(raw), defaultPriorityCallers());
  }
  const rows = [
    { name: 'Mum', number: '+1 212 555 0123' },
    { name: 'Dup', number: '+12125550123' },
    { name: 'Bad', number: 'nope' },
    'junk',
    { number: '447700900123' },
  ];
  assert.deepEqual(normalisePriorityCallers({ enabled: true, list: rows }), {
    enabled: true,
    list: [
      { name: 'Mum', number: '+12125550123' },
      { name: '', number: '447700900123' },
    ],
  });
  const many = Array.from({ length: 30 }, (_, i) => ({ number: `+1212555${String(i).padStart(4, '0')}` }));
  assert.equal(normalisePriorityCallers({ enabled: true, list: many }).list.length, PRIORITY_MAX);
});

/* ---- request pieces ------------------------------------------------------ */

test('payload: untouched defaults on a record without the keys add nothing', () => {
  assert.deepEqual(buildDndExtrasPayload({ dnd: false }, defaultDndSchedule(), defaultPriorityCallers()), {});
  assert.deepEqual(buildDndExtrasPayload(undefined, defaultDndSchedule(), defaultPriorityCallers()), {});
});

test('payload: a changed value is written', () => {
  const schedule = { ...defaultDndSchedule(), enabled: true, days: ['sun', 'sat'] };
  const priority = { enabled: true, list: [{ name: 'Mum', number: '+12125550123' }] };
  assert.deepEqual(buildDndExtrasPayload({}, schedule, priority), {
    dnd_schedule: { enabled: true, days: ['sat', 'sun'], start: '18:00', end: '08:00' },
    priority_callers: priority,
  });
});

test('payload: once stored, switching off is written too (string record as well)', () => {
  const stored = JSON.stringify({
    dnd_schedule: { enabled: true, days: ['mon'], start: '18:00', end: '08:00' },
    priority_callers: { enabled: true, list: [] },
  });
  assert.deepEqual(buildDndExtrasPayload(stored, defaultDndSchedule(), defaultPriorityCallers()), {
    dnd_schedule: defaultDndSchedule(),
    priority_callers: defaultPriorityCallers(),
  });
});

/* ---- the immediate DND switch keeps both keys ---------------------------- */

test('saveConfirmedDnd carries dnd_schedule and priority_callers through', async () => {
  let stored = {
    dnd: false,
    status: 'busy',
    forward_calls: { enabled: false },
    dnd_schedule: { enabled: true, days: ['mon', 'tue'], start: '18:00', end: '08:00' },
    priority_callers: { enabled: true, list: [{ name: 'Mum', number: '+12125550123' }] },
  };
  const before = structuredClone(stored);
  const read = async () => ({ data: { data: { result: { call_forwarding: JSON.stringify(stored) } } } });
  const write = async (payload) => {
    assert.equal(payload.key, 'call_forwarding');
    stored = payload.value;
  };
  assert.equal(await saveConfirmedDnd(true, read, write), true);
  assert.deepEqual(stored, { ...before, dnd: true });
});

(async () => {
  for (const [name, fn] of tests) {
    try {
      await fn();
      passed += 1;
    } catch (error) {
      console.error(`FAIL ${name}\n${error.stack || error}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`phone-dnd-extras: ${passed} passed, 0 failed`);
})();
