/* Analytics › Workforce: the live judgement mirrors campaign-api's
   expectedBucket, totals come from minutes (never an average of
   percentages), and time-off days stay out of adherence. Built from
   src/lib/workforce-analytics.ts by scripts/test-core-regressions.mjs. */
const assert = require('node:assert/strict');
const w = require('./workforce-analytics.build.cjs');

const cats = { lunch: 'meal', break: 'break', busy: 'off_queue_work', training: 'training', vacation: 'time_off', sick: 'unavailable' };

/* expectedBucket, as services/workforce.ts */
assert.equal(w.expectedBucket('on_queue', cats), 'on_duty');
assert.equal(w.expectedBucket('lunch', cats), 'on_break');
assert.equal(w.expectedBucket('busy', cats), 'on_break');
assert.equal(w.expectedBucket('training', cats), 'on_break');
assert.equal(w.expectedBucket('vacation', cats), 'off_duty');
assert.equal(w.expectedBucket('sick', cats), 'off_duty');
assert.equal(w.expectedBucket('time_off', {}), 'off_duty');
assert.equal(w.expectedBucket('Lunch', {}), 'on_break');

/* Real-time: on queue now but on break since 10:02 → out of adherence since then. */
const nowMs = Date.UTC(2026, 9, 19, 10, 21);
const schedule = { user_uuid: 'a', date: '2026-10-19', published: true, blocks: [
  { start: '09:00', end: '12:30', code: 'on_queue' }, { start: '12:30', end: '13:00', code: 'lunch' }, { start: '13:00', end: '17:30', code: 'on_queue' },
] };
const out = w.rtaRowOf({ user_uuid: 'a', schedule, duty: { duty: 'on_break', reason: 'Break', since: Date.UTC(2026, 9, 19, 10, 2) / 1000 }, categories: cats, nowMin: 10 * 60 + 21, nowMs });
assert.equal(out.judged, true);
assert.equal(out.ok, false);
assert.equal(out.expected, 'on_duty');
assert.equal(out.actual, 'on_break');
assert.equal(Math.round(w.outMinutes(out, nowMs)), 19);
assert.deepEqual(out.next, { code: 'lunch', at: 750 });
/* Signed in before the block: the timer starts at the block, not the duty change. */
const early = w.rtaRowOf({ user_uuid: 'a', schedule, duty: { duty: 'off_duty', since: Date.UTC(2026, 9, 19, 7, 0) / 1000 }, categories: cats, nowMin: 9 * 60 + 13, nowMs: Date.UTC(2026, 9, 19, 9, 13) });
assert.equal(early.offNow, true);
assert.equal(Math.round(w.outMinutes(early, Date.UTC(2026, 9, 19, 9, 13))), 13);
/* A draft day is never judged; a time-off day is shown, not judged. */
assert.equal(w.rtaRowOf({ user_uuid: 'a', schedule: { ...schedule, published: false }, duty: null, categories: cats, nowMin: 600, nowMs }).judged, false);
const off = w.rtaRowOf({ user_uuid: 'a', schedule: { ...schedule, blocks: [{ start: '00:00', end: '24:00', code: 'vacation' }] }, duty: null, categories: cats, nowMin: 600, nowMs });
assert.equal(off.timeOff, true);
assert.equal(off.judged, false);
assert.equal(off.ok, true);

/* Totals from minutes: 27600 + 0 over 28800 + 28800 = 47.9 %, not the 47.9 average by luck; a time-off day is left out. */
const rows = [
  { user_uuid: 'a', date: '2026-10-16', adherence: 95.8, scheduled_s: 28800, in_adherence_s: 27600, scheduled_on_queue_s: 27000, worked_on_queue_s: 25800, exceptions: [{ start: '09:00', end: '09:10', expected: 'on_queue', actual: 'off_duty', seconds: 600 }] },
  { user_uuid: 'b', date: '2026-10-16', adherence: 0, no_activity: true, scheduled_s: 28800, in_adherence_s: 0, scheduled_on_queue_s: 27000, worked_on_queue_s: 0, exceptions: [{ start: '09:00', end: '17:00', expected: 'on_queue', actual: 'off_duty', seconds: 28800 }] },
  { user_uuid: 'c', date: '2026-10-16', adherence: 100, scheduled_s: 3600, in_adherence_s: 3600, scheduled_on_queue_s: 0, worked_on_queue_s: 0, exceptions: [] },
  { user_uuid: 'd', date: '2026-10-16', adherence: null, adherence_reason: 'needs schedules' },
  { user_uuid: 'e', date: '2026-10-17', adherence: null, adherence_reason: 'not started yet' },
];
const t = w.adherenceTotals(rows, (r) => r.user_uuid === 'c');
assert.equal(t.measured, 2);
assert.equal(t.timeOffDays, 1);
assert.equal(t.needs, 1);
assert.equal(t.noActivity, 1);
assert.equal(t.adherence.toFixed(1), '47.9');
assert.equal(t.conformance.toFixed(1), '47.8');
assert.equal(t.exceptions, 2);
assert.equal(t.out_s, 30000);

/* Exception types. */
const shift = w.shiftOf(schedule.blocks, cats);
assert.deepEqual(shift, { start: 540, end: 1050 });
assert.equal(w.exceptionType({ start: '09:00', end: '09:13', expected: 'on_queue', actual: 'off_duty', seconds: 780 }, shift, cats), 'Late start');
assert.equal(w.exceptionType({ start: '17:10', end: '17:30', expected: 'on_queue', actual: 'off_duty', seconds: 1200 }, shift, cats), 'Left early');
assert.equal(w.exceptionType({ start: '10:02', end: '10:21', expected: 'on_queue', actual: 'on_break', seconds: 1140 }, shift, cats), 'On break in on-queue time');
assert.equal(w.exceptionType({ start: '12:30', end: '12:40', expected: 'lunch', actual: 'on_duty', seconds: 600 }, shift, cats), 'Worked through a break');
assert.equal(w.exceptionType({ start: '14:00', end: '14:20', expected: 'training', actual: 'on_duty', seconds: 1200 }, shift, cats), 'On queue in a meeting or training');

/* By hour: 09:00 has 60 scheduled minutes, 10 of them out. */
const hours = w.hourlyAdherence([{ blocks: schedule.blocks, exceptions: rows[0].exceptions }], cats, null);
assert.equal(hours[0].label, '09:00');
assert.equal(hours[0].scheduled, 3600);
assert.equal(hours[0].inAdherence, 3000);

/* Duty as judged inside scheduled time. */
const segs = w.judgedDuty(schedule.blocks, [{ start: '12:30', end: '12:40', expected: 'lunch', actual: 'on_duty', seconds: 600 }], cats, 13 * 60);
assert.deepEqual(segs.map((s) => [s.start, s.end, s.bucket]), [[540, 750, 'on_duty'], [750, 760, 'on_duty'], [760, 780, 'on_break']]);

/* Occupancy as the server works it out. */
const occ = w.occupancyTotals([{ signed_in_s: 28800, on_duty_s: 27000, on_call_s: 3600, wrapup_s: 300, free_s: 23100, break_s: 1800, connected_calls: 12 }]);
assert.equal(occ.busy_s, 3900);
assert.equal(occ.occupancy.toFixed(1), '14.4');
assert.equal(occ.productive.toFixed(1), '13.5');

/* Breaks against their allowance. */
const br = w.breakFigures([
  { user_uuid: 'a', reason: 'Break', reason_id: 'break', started: 1, ended: 2, seconds: 1140, allowance_minutes: 15, over_by_s: 240 },
  { user_uuid: 'a', reason: 'Lunch', reason_id: 'lunch', started: 3, ended: 4, seconds: 1800, allowance_minutes: 30, over_by_s: 0 },
  { user_uuid: 'b', reason: 'Busy', reason_id: 'busy', started: 5, ended: null, seconds: 600, allowance_minutes: null, over_by_s: 0 },
]);
assert.equal(br.count, 3);
assert.equal(br.over, 1);
assert.equal(br.overSeconds, 240);
assert.equal(br.byReason[0].key, 'lunch');

/* A break carried over from an earlier day (26 Oct retest): counted on the day
   it began, so not in today's count or over-allowance; only its minutes inside
   today are added, as the agent-day summary's break_s adds them. */
{
const win = w.rangeWindow('2026-10-26', '2026-10-26', 'Asia/Kolkata');
assert.equal(win.start, Date.parse('2026-10-25T18:30:00Z'));
assert.equal(win.end, Date.parse('2026-10-26T18:30:00Z'));
const carriedLunch = { user_uuid: 'a', reason: 'Lunch', reason_id: 'lunch', started: Date.parse('2026-10-23T07:22:00Z'), ended: null, seconds: 0, allowance_minutes: 30, over_by_s: 9999 };
const todayBreak = { user_uuid: 'a', reason: 'Break', reason_id: 'break', started: Date.parse('2026-10-26T04:00:00Z'), ended: Date.parse('2026-10-26T04:20:00Z'), seconds: 1200, allowance_minutes: 15, over_by_s: 300 };
const nowMs = Date.parse('2026-10-26T10:42:00Z');
const part = w.breakInWindow(carriedLunch, win, nowMs);
assert.equal(part.carried, true);
assert.equal(part.began, false);
assert.equal(part.start, win.start);
assert.equal(part.seconds, (nowMs - win.start) / 1000);
const day = w.breakFigures([carriedLunch, todayBreak], win, nowMs);
assert.equal(day.count, 1);
assert.equal(day.carried, 1);
assert.equal(day.over, 1);
assert.equal(day.overSeconds, 300);
assert.equal(day.seconds, (nowMs - win.start) / 1000 + 1200);
const lunch = day.byReason.find((r) => r.key === 'lunch');
assert.equal(lunch.count, 0);
assert.equal(lunch.over, 0);
/* No window: exactly as before. */
assert.equal(w.breakFigures([carriedLunch, todayBreak]).count, 2);
}

/* Coverage and time off. */
const cov = w.coverageFigures([{ start: '09:00', scheduled: 3, need: 4, gap: -1, calls: 5 }, { start: '09:30', scheduled: 4, need: 2, gap: 2, calls: 2 }]);
assert.equal(cov.short, 1);
assert.equal(cov.spare, 1);
assert.equal(cov.peakNeed, 4);
assert.equal(w.bucketAt([{ start: '09:30', scheduled: 1, need: 1, gap: 0, calls: 1 }], 9 * 60 + 45).start, '09:30');
const to = w.timeOffFigures([
  { user_uuid: 'a', code: 'vacation', date_from: '2026-10-19', date_to: '2026-10-21', status: 'approved', decided_at: '2026-10-10T10:00:00Z' },
  { user_uuid: 'b', code: 'vacation', date_from: '2026-10-25', date_to: '2026-10-25', status: 'pending', created_at: '2026-10-17T10:00:00Z' },
  { user_uuid: 'c', code: 'vacation', date_from: '2026-10-01', date_to: '2026-10-01', status: 'declined', decided_at: '2026-09-01T10:00:00Z' },
], '2026-10-19', Date.UTC(2026, 9, 19, 12));
assert.equal(to.pending, 1);
assert.equal(to.oldestWaitingDays, 2);
assert.equal(to.offToday.length, 1);
assert.equal(to.approvedAheadDays, 3);
assert.deepEqual(to.decided30, { approved: 1, declined: 0 });
assert.equal(to.perDay.length, 14);
console.log('workforce analytics: ok');
