/* Scheduled reports: when they run, what they cover, and the CSV they produce.
 *
 * The point of these is that nobody can check a cron by looking at it. A
 * schedule that fires an hour early in India, or twice when the service
 * restarts, or never in February, looks exactly like one that works.
 */
const { computeNextRun, periodFor, toCsv } = require('./report-schedule.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const S = (over) => Object.assign({
  frequency: 'daily', send_hour: 7, send_day: null, timezone: 'UTC',
}, over);

/* Read a Date back as wall-clock time in a named zone, which is what the
   company actually experiences. */
const inZone = (date, timeZone) => {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour12: false, weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date).reduce((a, x) => (a[x.type] = x.value, a), {});
  return { weekday: p.weekday, day: Number(p.day), month: Number(p.month), hour: Number(p.hour), minute: Number(p.minute) };
};

console.log('  --- daily ---');
let now = new Date('2026-09-09T03:00:00Z');
let next = computeNextRun(S({ send_hour: 7 }), now);
t('later today, not tomorrow', inZone(next, 'UTC').hour === 7 && inZone(next, 'UTC').day === 9);

now = new Date('2026-09-09T09:00:00Z');
next = computeNextRun(S({ send_hour: 7 }), now);
t('the hour has passed, so tomorrow', inZone(next, 'UTC').hour === 7 && inZone(next, 'UTC').day === 10);

console.log('  --- the hour is the company\'s, not the server\'s ---');
now = new Date('2026-09-09T00:00:00Z');
next = computeNextRun(S({ send_hour: 7, timezone: 'Asia/Kolkata' }), now);
t('07:00 in Kolkata really is 07:00 there', inZone(next, 'Asia/Kolkata').hour === 7);
t('which is not 07:00 UTC', inZone(next, 'UTC').hour !== 7);

next = computeNextRun(S({ send_hour: 9, timezone: 'America/New_York' }), now);
t('09:00 in New York really is 09:00 there', inZone(next, 'America/New_York').hour === 9);

console.log('  --- weekly ---');
now = new Date('2026-09-09T03:00:00Z'); // a Wednesday
next = computeNextRun(S({ frequency: 'weekly', send_day: 1, send_hour: 7 }), now);
t('day 1 means Monday', inZone(next, 'UTC').weekday === 'Mon');
t('and it is in the future', next.getTime() > now.getTime());
next = computeNextRun(S({ frequency: 'weekly', send_day: 7, send_hour: 7 }), now);
t('day 7 means Sunday, not Saturday', inZone(next, 'UTC').weekday === 'Sun');
next = computeNextRun(S({ frequency: 'weekly', send_day: 3, send_hour: 7 }), now);
t('today counts when the hour has not passed', inZone(next, 'UTC').weekday === 'Wed' && inZone(next, 'UTC').day === 9);
next = computeNextRun(S({ frequency: 'weekly', send_day: 3, send_hour: 7 }), new Date('2026-09-09T09:00:00Z'));
t('today does not count once the hour has passed', inZone(next, 'UTC').day === 16);

console.log('  --- monthly ---');
next = computeNextRun(S({ frequency: 'monthly', send_day: 1, send_hour: 7 }), new Date('2026-09-09T03:00:00Z'));
t('the 1st, next month', inZone(next, 'UTC').day === 1 && inZone(next, 'UTC').month === 10);
next = computeNextRun(S({ frequency: 'monthly', send_day: 28, send_hour: 7 }), new Date('2026-01-30T03:00:00Z'));
t('the 28th is reachable in February', inZone(next, 'UTC').day === 28 && inZone(next, 'UTC').month === 2);
let ok = true;
for (let m = 0; m < 12; m += 1) {
  for (let d = 1; d <= 28; d += 1) {
    const from = new Date(Date.UTC(2026, m, 15, 3, 0, 0));
    const r = computeNextRun(S({ frequency: 'monthly', send_day: d, send_hour: 7 }), from);
    if (inZone(r, 'UTC').day !== d || r.getTime() <= from.getTime()) ok = false;
  }
}
t('every day 1-28 of every month resolves, always forward', ok);

console.log('  --- clock changes ---');
/* The hour is the company's. A schedule set for 09:00 must still arrive at
   09:00 the Monday after the clocks move, which means the offset has to be
   measured at the instant the report runs, not at the moment somebody asks. */
const at = (s, f, z) => inZone(computeNextRun(s, new Date(f)), z);
t('09:00 survives the US clocks going back',
  at({ frequency:'weekly', send_day:1, send_hour:9, timezone:'America/New_York' }, '2026-10-28T12:00:00Z', 'America/New_York').hour === 9);
t('09:00 survives the UK clocks going back',
  at({ frequency:'weekly', send_day:1, send_hour:9, timezone:'Europe/London' }, '2026-10-21T12:00:00Z', 'Europe/London').hour === 9);
t('09:00 survives the US clocks going forward',
  at({ frequency:'weekly', send_day:1, send_hour:9, timezone:'America/New_York' }, '2026-03-04T12:00:00Z', 'America/New_York').hour === 9);
t('a monthly send a month out still lands on its hour',
  at({ frequency:'monthly', send_day:15, send_hour:6, timezone:'Europe/London' }, '2026-10-20T12:00:00Z', 'Europe/London').hour === 6);
t('a zone with no DST at all is unaffected',
  at({ frequency:'weekly', send_day:1, send_hour:9, timezone:'Asia/Kolkata' }, '2026-10-28T12:00:00Z', 'Asia/Kolkata').hour === 9);

console.log('  --- it never fires twice to settle a backlog ---');
/* The service was down for three days. The schedule should catch up to the next
   real slot, not queue three sends. */
now = new Date('2026-09-12T09:00:00Z');
next = computeNextRun(S({ send_hour: 7 }), now);
t('a missed run is skipped, not repeated', next.getTime() > now.getTime());
t('and it is the very next slot', (next.getTime() - now.getTime()) < 24 * 3600 * 1000);

console.log('  --- an unknown timezone must not stop the report ---');
next = computeNextRun(S({ timezone: 'Mars/Olympus_Mons', send_hour: 7 }), new Date('2026-09-09T03:00:00Z'));
t('it falls back rather than throwing', next instanceof Date && !Number.isNaN(next.getTime()));

console.log('  --- the period covered ---');
const nowP = new Date('2026-09-09T10:00:00Z');
let p = periodFor('daily', nowP);
t('daily covers one day', p.from === '2026-09-08 10:00:00' && p.to === '2026-09-09 10:00:00');
p = periodFor('weekly', nowP);
t('weekly covers seven days', p.from === '2026-09-02 10:00:00');
p = periodFor('monthly', nowP);
t('monthly covers one month', p.from === '2026-08-09 10:00:00');
t('the period moves with the clock, so it cannot re-send the same week',
  periodFor('weekly', new Date('2026-09-16T10:00:00Z')).from === '2026-09-09 10:00:00');

console.log('  --- CSV ---');
t('nothing in, nothing out', toCsv([]) === '');
t('a header and a row', toCsv([{ a: 1, b: 2 }]) === 'a,b\n1,2');
t('a comma is quoted', toCsv([{ a: 'x,y' }]) === 'a\n"x,y"');
t('a quote is doubled', toCsv([{ a: 'say "hi"' }]) === 'a\n"say ""hi"""');
t('a newline is quoted', toCsv([{ a: 'one\ntwo' }]) === 'a\n"one\ntwo"');
t('null and undefined are empty, not the words', toCsv([{ a: null, b: undefined }]) === 'a,b\n,');
t('a column only the second row has still appears',
  toCsv([{ a: 1 }, { a: 2, b: 3 }]) === 'a,b\n1,\n2,3');
t('an object cell becomes JSON rather than [object Object]',
  toCsv([{ a: { x: 1 } }]) === 'a\n"{""x"":1}"');
t('zero is written, not dropped as falsy', toCsv([{ a: 0 }]) === 'a\n0');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
