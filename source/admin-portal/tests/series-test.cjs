/* The dashboard's data decisions.
 *
 * These exist because the old charts were wrong in a way nobody could see: seven
 * lines drawn, five of them flat on zero, across a year in which only three
 * months had any data. That looks identical to a broken chart. The rules below
 * are what stops it happening again.
 */
const S = require('./series.build.cjs');
const F = require('./format.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };
const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/* A year shaped like the real one: nothing until July. */
const year = (vals) => M.map((label, i) => ({ label, total: vals[i] ?? 0, topup: 0, plan: (vals[i] ?? 0) / 2 }));
const REAL = year([0,0,0,0,0,0, 692.63, 1266.02, 1532.47, 0,0,0]);

console.log('  --- a series with nothing in it is not drawn ---');
const specs = [
  { key: 'total', name: 'Total', tone: 1 },
  { key: 'plan', name: 'Plan', tone: 2 },
  { key: 'topup', name: 'Top up', tone: 3 },
];
let active = S.activeSeries(REAL, specs);
t('the two live series survive', active.length === 2);
t('the flat-zero series is dropped', !active.find((s) => s.key === 'topup'));
t('order is preserved', active[0].key === 'total' && active[1].key === 'plan');
t('all-zero data leaves nothing to draw', S.activeSeries(year([]), specs).length === 0);

console.log('  --- but a series that moved and came back is real ---');
/* +5 then -5 sums to zero. It happened, so it must still be drawn - which is
   why the test is "any non-zero", not "the sum is non-zero". */
const swing = [{ label: 'Jan', net: 5 }, { label: 'Feb', net: -5 }];
t('a net-zero series is still drawn', S.hasData(swing, 'net') === true);
t('a genuinely empty one is not', S.hasData([{ label: 'Jan', net: 0 }], 'net') === false);

console.log('  --- empty months before the business existed ---');
let trimmed = S.trimLeadingEmpty(REAL, ['total']);
t('the six dead months go', trimmed.length === 6);
t('it starts at the first real month', trimmed[0].label === 'Jul');
t('the quiet months AFTER activity stay', trimmed[trimmed.length - 1].label === 'Dec');
t('nothing to trim leaves the year alone', S.trimLeadingEmpty(year([1,0,0,0,0,0,0,0,0,0,0,0]), ['total']).length === 12);
t('an entirely empty year is left alone rather than emptied',
  S.trimLeadingEmpty(year([]), ['total']).length === 12);
t('one busy month still yields a chart, not a single bar',
  S.trimLeadingEmpty(year([0,0,0,0,0,0,0,0,0,0,0,9]), ['total'], 3).length === 3);

console.log('  --- totals and movement ---');
t('a total is the sum', Math.round(S.total(REAL, 'total') * 100) / 100 === 3491.12);
let m = S.movement([{ label: 'a', v: 100 }, { label: 'b', v: 125 }], 'v');
t('current is the last month', m.current === 125);
t('previous is the one before', m.previous === 100);
t('a rise is +25%', m.percent === 25 && m.direction === 'up');
m = S.movement([{ label: 'a', v: 200 }, { label: 'b', v: 150 }], 'v');
t('a fall is -25%', m.percent === -25 && m.direction === 'down');
m = S.movement([{ label: 'a', v: 7 }, { label: 'b', v: 7 }], 'v');
t('no change reads as flat', m.direction === 'flat' && m.percent === 0);

console.log('  --- growth from nothing is not a percentage ---');
/* "Up 100%" from a base of zero reads as a fact and is not one. */
t('zero base gives null, not Infinity', S.deltaPercent(50, 0) === null);
t('and null survives to the screen as --', F.percent(S.deltaPercent(50, 0)) === '--');
t('a single month has no comparison', S.movement([{ label: 'a', v: 9 }], 'v').percent === null);
t('no rows at all does not throw', S.movement([], 'v').current === 0);

console.log('  --- is there anything to say at all ---');
t('a real year is not empty', S.isEmpty(REAL, ['total']) === false);
t('an all-zero year is empty', S.isEmpty(year([]), ['total']) === true);
t('no rows is empty', S.isEmpty([], ['total']) === true);
t('a key nobody has is empty', S.isEmpty(REAL, ['nonexistent']) === true);

console.log('  --- bad data must not blank the screen ---');
const junk = [{ label: 'Jan', total: null }, { label: 'Feb', total: 'oops' }, { label: 'Mar', total: '12' }];
t('null and rubbish count as zero', S.total(junk, 'total') === 12);
t('a numeric string is read as a number', S.column(junk, 'total')[2] === 12);
t('undefined rows do not throw', S.total(undefined, 'total') === 0);

console.log('  --- formatting ---');
t('cents matter on small money', F.money(4.5) === '$4.50');
t('cents are noise on large money', F.money(12480) === '$12,480');
t('a float does not leak its tail', F.money(2878.4099999) === '$2,878');
t('and a small one rounds to cents', F.money(4.5099999) === '$4.51');
/* Tested on the rounded figure, so 999.999 does not print as $1,000.00 next
   to a $1,000 elsewhere on the same screen. */
t('the cents threshold is judged after rounding', F.money(999.999) === '$1,000');
t('counts get separators', F.count(4089) === '4,089');
t('axes stay narrow', F.compact(4089) === '4.1K' || F.compact(4089) === '4.1k');
t('a whole percent spends no decimal', F.percent(12) === '+12%');
t('a fractional one keeps one', F.percent(12.44) === '+12.4%');
t('a fall carries its sign once', F.percent(-3.2) === '-3.2%');
t('zero change is unsigned', F.percent(0) === '0%');
t('a duration reads as time', F.duration(3840) === 'h04m'.replace('h', '1h ') && F.duration(45) === '45s');
t('minutes and seconds', F.duration(192) === '3m 12s');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
