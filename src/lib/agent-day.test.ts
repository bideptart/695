import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  breaksInWindow,
  bucketOf,
  chainIntervals,
  dayWindows,
  intervalWindows,
  previewFigures,
  summariseWindow,
  zonedMidnightMs,
  clockText,
} from './agent-day';

/* One synthetic day in Asia/Kolkata (UTC+5:30, no clock changes):
   09:00 start shift, 12:30-12:45 Lunch, 17:00 end shift = 8 h signed in,
   15 min on a break, 7 h 45 min on duty. Two campaign calls, 2 h on the line. */
const TZ = 'Asia/Kolkata';
const DAY = '2026-09-08';
const local = (hh: number, mm = 0) => zonedMidnightMs(DAY, TZ) + (hh * 60 + mm) * 60 * 1000;

const rows = [
  { user_uuid: 'u1', status: 'Available', at: local(9), ended_at: local(12, 30), source: 'agent' },
  { user_uuid: 'u1', status: 'On Break', reason: 'Lunch', reason_id: 'lunch', at: local(12, 30), ended_at: local(12, 45), source: 'agent' },
  { user_uuid: 'u1', status: 'Available', at: local(12, 45), ended_at: local(17), source: 'agent' },
  { user_uuid: 'u1', status: 'Logged Out', at: local(17), ended_at: null, source: 'agent' },
];
const calls = [
  { start: local(10), seconds: 3600, connected: true },
  { start: local(14), seconds: 3600, connected: true },
  { start: local(15, 30), seconds: 0, connected: false },
];
const events = [
  { event: 'preview_offered', seconds: 0, at: local(9, 58) },
  { event: 'preview_dialled', seconds: 12, at: local(9, 59) },
  { event: 'wrapup_ended', seconds: 300, at: local(11, 1) },
  { event: 'preview_offered', seconds: 0, at: local(13, 58) },
  { event: 'preview_skipped', seconds: 8, at: local(13, 58, ) },
  { event: 'preview_offered', seconds: 0, at: local(13, 59) },
  { event: 'preview_dialled', seconds: 20, at: local(13, 59) },
  { event: 'wrapup_ended', seconds: 300, at: local(15, 1) },
];

test('midnight in a zone is midnight there, not in UTC', () => {
  assert.equal(zonedMidnightMs(DAY, TZ), Date.UTC(2026, 8, 7, 18, 30));
  assert.equal(zonedMidnightMs(DAY, 'UTC'), Date.UTC(2026, 8, 8));
  /* An unknown zone falls back to UTC rather than throwing. */
  assert.equal(zonedMidnightMs(DAY, 'Mars/Olympus'), Date.UTC(2026, 8, 8));
});

test('day windows cover each calendar day once and refuse a backwards range', () => {
  const windows = dayWindows('2026-09-07', '2026-09-09', TZ);
  assert.equal(windows.length, 3);
  assert.equal(windows[0].date, '2026-09-07');
  assert.equal(windows[1].start, windows[0].end);
  assert.equal(windows[2].end - windows[2].start, 24 * 3600 * 1000);
  assert.deepEqual(dayWindows('2026-09-09', '2026-09-07', TZ), []);
  assert.equal(intervalWindows(windows[0]).length, 48);
});

test('a clock change day is 23 hours in a zone that has one', () => {
  /* Europe/London went back an hour on 25 Oct 2026. */
  const [day] = dayWindows('2026-10-25', '2026-10-25', 'Europe/London');
  assert.equal((day.end - day.start) / 3600000, 25);
  const [spring] = dayWindows('2026-03-29', '2026-03-29', 'Europe/London');
  assert.equal((spring.end - spring.start) / 3600000, 23);
});

test('statuses land in the right bucket whatever their case', () => {
  assert.equal(bucketOf('Available'), 'on_duty');
  assert.equal(bucketOf('On break'), 'on_break');
  assert.equal(bucketOf('ON BREAK'), 'on_break');
  assert.equal(bucketOf('Logged Out'), 'off_duty');
  assert.equal(bucketOf(''), 'off_duty');
  assert.equal(bucketOf('Wrap-Up'), 'other');
});

test('rows become a chain of durations; a missing ended_at borrows the next start', () => {
  const now = local(18);
  const chain = chainIntervals(
    [
      { user_uuid: 'u1', status: 'Available', at: local(9) },
      { user_uuid: 'u1', status: 'On Break', reason: 'Lunch', at: local(12), ended_at: null },
      { user_uuid: 'u1', status: 'Logged Out', at: local(13), ended_at: local(14) },
    ],
    now,
  );
  assert.equal(chain[0].end, local(12));
  assert.equal(chain[1].end, local(13));
  assert.equal(chain[2].end, local(14));
  /* A row that says it ended after its successor started is cut at the successor. */
  const cut = chainIntervals(
    [
      { user_uuid: 'u1', status: 'Available', at: local(9), ended_at: local(12) },
      { user_uuid: 'u1', status: 'Logged Out', at: local(11) },
    ],
    now,
  );
  assert.equal(cut[0].end, local(11));
  assert.equal(cut[1].end, now);
});

test('the synthetic day adds up: 8 h signed in, 15 min Lunch, 2 h on calls', () => {
  const [day] = dayWindows(DAY, DAY, TZ);
  const summary = summariseWindow(chainIntervals(rows, local(23)), day, calls, events);
  assert.equal(summary.signed_in_s, 8 * 3600);
  assert.equal(summary.on_duty_s, 7 * 3600 + 45 * 60);
  assert.equal(summary.break_s, 15 * 60);
  assert.deepEqual(summary.breaks, [{ reason: 'Lunch', reason_id: 'lunch', count: 1, seconds: 900 }]);
  assert.equal(summary.on_call_s, 2 * 3600);
  assert.equal(summary.wrapup_s, 600);
  assert.equal(summary.connected_calls, 2);
  /* free = on duty - (calls + wrap-up) = 27900 - 7800 = 20100 */
  assert.equal(summary.free_s, 27900 - 7800);
  /* occupancy = busy / (busy + free) = 7800 / 27900 = 27.96 -> 28.0 */
  assert.equal(summary.occupancy_pct, 28);
  /* productive = busy / signed in = 7800 / 28800 = 27.08 -> 27.1 */
  assert.equal(summary.productive_pct, 27.1);
  assert.equal(summary.adherence, null);
  assert.equal(summary.adherence_reason, 'needs schedules');
  assert.equal(summary.first_start, local(9));
  assert.equal(summary.last_end, local(17));
  assert.equal(summary.off_duty_s, 6 * 3600);
});

test('half-hour intervals sum to the day', () => {
  const [day] = dayWindows(DAY, DAY, TZ);
  const chain = chainIntervals(rows, local(23));
  const buckets = intervalWindows(day).map((w) => summariseWindow(chain, w, calls, events));
  const total = (key: 'signed_in_s' | 'on_duty_s' | 'on_call_s' | 'break_s' | 'wrapup_s') =>
    buckets.reduce((sum, b) => sum + b[key], 0);
  const whole = summariseWindow(chain, day, calls, events);
  assert.equal(total('signed_in_s'), whole.signed_in_s);
  assert.equal(total('on_duty_s'), whole.on_duty_s);
  assert.equal(total('on_call_s'), whole.on_call_s);
  assert.equal(total('break_s'), whole.break_s);
  assert.equal(total('wrapup_s'), whole.wrapup_s);
  /* The Lunch break started in the 12:30 bucket and is counted once. */
  const counted = buckets.reduce((sum, b) => sum + b.breaks.reduce((s, r) => s + r.count, 0), 0);
  assert.equal(counted, 1);
  /* 12:30-13:00: fifteen minutes of Lunch, then back on duty for fifteen. */
  assert.equal(buckets[25].on_duty_s, 900);
  assert.equal(buckets[25].break_s, 900);
  assert.equal(buckets[24].on_duty_s, 1800);
});

test('a shift across midnight is split between the two days', () => {
  const nightRows = [
    { user_uuid: 'u2', status: 'Available', at: local(22), ended_at: local(26) },
    { user_uuid: 'u2', status: 'Logged Out', at: local(26), ended_at: null },
  ];
  const [d1, d2] = dayWindows('2026-09-08', '2026-09-09', TZ);
  const chain = chainIntervals(nightRows, local(30));
  assert.equal(summariseWindow(chain, d1).signed_in_s, 2 * 3600);
  assert.equal(summariseWindow(chain, d2).signed_in_s, 2 * 3600);
});

test('breaks are listed with how far over the allowance they went', () => {
  const [day] = dayWindows(DAY, DAY, TZ);
  const list = breaksInWindow(chainIntervals(rows, local(23)), day, { lunch: 10 }, local(23));
  assert.equal(list.length, 1);
  assert.equal(list[0].reason, 'Lunch');
  assert.equal(list[0].seconds, 900);
  assert.equal(list[0].allowance_minutes, 10);
  assert.equal(list[0].over_by_s, 300);
  assert.equal(list[0].ended, local(12, 45));
  /* Without an allowance nothing is "over". */
  assert.equal(breaksInWindow(chainIntervals(rows, local(23)), day, {}, local(23))[0].over_by_s, 0);
  /* A break still running has no end and no over-by clock stopped. */
  const open = breaksInWindow(
    chainIntervals([{ user_uuid: 'u1', status: 'On Break', reason: 'Break', reason_id: 'break', at: local(16) }], local(16, 20)),
    day,
    { break: 15 },
    local(16, 20),
  );
  assert.equal(open[0].ended, null);
  assert.equal(open[0].over_by_s, 300);
});

test('preview figures: previewed, skipped, seconds, and AHT including wrap-up', () => {
  const [day] = dayWindows(DAY, DAY, TZ);
  const figures = previewFigures(events, calls, day);
  assert.equal(figures.leads_previewed, 3);
  assert.equal(figures.skipped, 1);
  assert.equal(figures.dialled, 2);
  assert.equal(figures.preview_seconds, 40);
  assert.equal(figures.avg_preview_s, 13);
  assert.equal(figures.wrapup_seconds, 600);
  assert.equal(figures.connected_calls, 2);
  assert.equal(figures.talk_seconds, 7200);
  /* (7200 + 600) / 2 */
  assert.equal(figures.aht_incl_wrapup_s, 3900);
});

test('clock text', () => {
  assert.equal(clockText(0), '0:00');
  assert.equal(clockText(65), '1:05');
  assert.equal(clockText(3665), '1:01:05');
  assert.equal(clockText(null), '—');
});
