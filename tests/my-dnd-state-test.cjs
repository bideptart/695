/* Do Not Disturb as the screen shows it on your avatar: the status, the My
 * Phone switch, or the schedule while it is in force. The schedule cases are
 * the ones the switch itself is checked against
 * (server/services-104/dnd-priority/dnd_priority_test.py), so the dot and the
 * phone system agree on when the schedule is in force.
 *
 * Run by scripts/test-core-regressions.mjs against a freshly compiled bundle
 * placed beside this file.
 */
const assert = require('node:assert/strict');
const { myDndState, scheduleWindow, personTimezone, clockLabel, dndReason } = require('./my-dnd-state.build.cjs');

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}\n${error.stack || error}`);
    process.exit(1);
  }
};

const IST = { operational_hours: { regional: { timezone: { label: 'Asia/Kolkata', value: 'Asia/Kolkata' } } } };
const SCHED = { dnd_schedule: { enabled: true, days: ['mon', 'tue', 'wed', 'thu', 'fri'], start: '18:00', end: '08:00' } };
// IST is UTC+5:30. 5 Oct 2026 is a Monday.
const ist = (d, hh, mm) => new Date(Date.UTC(2026, 9, d, hh, mm) - (5 * 60 + 30) * 60000);

test('Monday 19:00 IST is inside Mon 18:00-08:00, until 08:00', () => {
  assert.deepEqual(scheduleWindow(SCHED, IST, ist(5, 19, 0)), { active: true, until: '08:00' });
});
test('Tuesday 07:59 IST is the tail of Monday night', () => {
  assert.equal(scheduleWindow(SCHED, IST, ist(6, 7, 59)).active, true);
});
test('Tuesday 08:00 IST is outside (end is exclusive)', () => {
  assert.equal(scheduleWindow(SCHED, IST, ist(6, 8, 0)).active, false);
});
test('Monday 12:00 IST is outside', () => {
  assert.equal(scheduleWindow(SCHED, IST, ist(5, 12, 0)).active, false);
});
test('Saturday 07:00 IST is the tail of Friday night', () => {
  assert.equal(scheduleWindow(SCHED, IST, ist(10, 7, 0)).active, true);
});
test('Sunday 07:00 IST is outside (Saturday is not a day)', () => {
  assert.equal(scheduleWindow(SCHED, IST, ist(11, 7, 0)).active, false);
});
test("the owner's screenshot: Fri 11:15-11:20, at 11:16 IST it is on", () => {
  const fri = { dnd_schedule: { enabled: true, days: ['fri'], start: '11:15', end: '11:20' } };
  assert.deepEqual(scheduleWindow(fri, IST, ist(9, 11, 16)), { active: true, until: '11:20' });
  assert.equal(scheduleWindow(fri, IST, ist(9, 11, 20)).active, false);
  assert.equal(scheduleWindow(fri, IST, ist(9, 11, 14)).active, false);
});
test('no timezone, or one that will not resolve, means not in force', () => {
  assert.equal(scheduleWindow(SCHED, {}, ist(5, 19, 0)).active, false);
  const mars = { operational_hours: { regional: { timezone: { value: 'Mars/Base' } } } };
  assert.equal(scheduleWindow(SCHED, mars, ist(5, 19, 0)).active, false);
});
test('switched off, start equal to end, or no days: not in force', () => {
  const at = ist(5, 19, 0);
  assert.equal(scheduleWindow({ dnd_schedule: { ...SCHED.dnd_schedule, enabled: false } }, IST, at).active, false);
  assert.equal(scheduleWindow({ dnd_schedule: { ...SCHED.dnd_schedule, end: '18:00' } }, IST, at).active, false);
  assert.equal(scheduleWindow({ dnd_schedule: { ...SCHED.dnd_schedule, days: [] } }, IST, at).active, false);
});
test('stored as JSON strings, as the API sometimes returns them', () => {
  assert.equal(scheduleWindow(JSON.stringify(SCHED), JSON.stringify(IST), ist(5, 19, 0)).active, true);
  assert.equal(personTimezone(JSON.stringify(IST)), 'Asia/Kolkata');
});

test('status Do not disturb wins, whatever else is set', () => {
  assert.deepEqual(myDndState({ callForwarding: { dnd: true }, settings: IST, presence: 'dnd' }), {
    on: true, source: 'status', until: null,
  });
});
test('the My Phone switch on', () => {
  assert.deepEqual(myDndState({ callForwarding: { dnd: true }, settings: IST, presence: 'online' }), {
    on: true, source: 'switch', until: null,
  });
  assert.equal(myDndState({ callForwarding: { dnd: { enabled: true } }, settings: {} }).source, 'switch');
});
test('a "true" string or 1 is not on - the switch reads it the same way', () => {
  assert.equal(myDndState({ callForwarding: { dnd: 'true' }, settings: {} }).on, false);
  assert.equal(myDndState({ callForwarding: { dnd: 1 }, settings: {} }).on, false);
});
test('the schedule in force, with its end time', () => {
  assert.deepEqual(myDndState({ callForwarding: SCHED, settings: IST, presence: 'online', now: ist(5, 19, 0) }), {
    on: true, source: 'schedule', until: '08:00',
  });
});
test('nothing set: off', () => {
  assert.deepEqual(myDndState({ callForwarding: null, settings: null, presence: 'online' }), {
    on: false, source: null, until: null,
  });
  assert.equal(myDndState({ callForwarding: SCHED, settings: IST, now: ist(5, 12, 0) }).on, false);
});
test('Busy is not Do Not Disturb', () => {
  assert.equal(myDndState({ callForwarding: {}, settings: {}, presence: 'busy' }).on, false);
});
test('the words', () => {
  assert.equal(clockLabel('11:20'), '11:20 AM');
  assert.equal(clockLabel('00:05'), '12:05 AM');
  assert.equal(clockLabel('12:00'), '12:00 PM');
  assert.equal(clockLabel('18:30'), '6:30 PM');
  assert.equal(dndReason({ on: true, source: 'switch', until: null }), 'Turned on in My Phone');
  assert.equal(dndReason({ on: true, source: 'schedule', until: '08:00' }), 'On a schedule until 8:00 AM');
  assert.equal(dndReason({ on: true, source: 'status', until: null }), null);
  assert.equal(dndReason({ on: false, source: null, until: null }), null);
});

console.log(`my-dnd-state: ${passed} passed, 0 failed`);
