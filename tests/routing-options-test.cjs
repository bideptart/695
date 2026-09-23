/* C13. Every case below was checked against business_hours_state() in the live
   dialplan on 181 (md5 390acb4386a1696ad8fb7ade24bd4449) before it was written. */
const {
  resolveRouting, hoursState, readRoutingOptions, readConfiguration,
  describeClosed, parseHhmm, parseDay, localClock, findHoliday, DAY_ORDER,
} = require('./routing-options.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const NY = 'America/New_York';
const KOLKATA = 'Asia/Kolkata';
const day = (open, start, end, extra) => Object.assign({ open, start, end, is_checked: false }, extra || {});
const week = (entry) => {
  const value = {};
  DAY_ORDER.forEach((name) => { value[name] = entry(name); });
  return value;
};
const weekly = (value, timezone) => ({
  type: 'weekly', value,
  regional: { timezone: { value: timezone, label: timezone }, time_format: 12 },
  holidays: [],
});
const nineToFive = (timezone) => weekly(week((name) =>
  name === 'saturday' || name === 'sunday' ? day(false, '', '') : day(true, '09:00', '17:00')), timezone);

/* ---- small parts ---- */
t('parseHhmm reads a time', parseHhmm('09:30') === 570 && parseHhmm('00:00') === 0 && parseHhmm('23:59') === 1439);
t('parseHhmm refuses rubbish', parseHhmm('') === null && parseHhmm('9') === null && parseHhmm('24:00') === null && parseHhmm('09:60') === null && parseHhmm(570) === null);
t('parseDay reads both stored shapes', String(parseDay('2026-12-25')) === '2026,12,25' && String(parseDay('25/12/2026')) === '2026,12,25' && String(parseDay('2026-12-25T00:00:00Z')) === '2026,12,25');
t('parseDay refuses rubbish', parseDay('') === null && parseDay('tomorrow') === null && parseDay(null) === null);

/* ---- the clock, including DST ---- */
const noonUtc = new Date('2026-06-15T12:00:00Z');
t('local clock converts', localClock(noonUtc, NY).minutes === 8 * 60 && localClock(noonUtc, KOLKATA).minutes === 17 * 60 + 30);
t('weekday is monday-first', localClock(new Date('2026-06-15T12:00:00Z'), 'UTC').weekday === 0);
t('an unusable zone is refused', localClock(noonUtc, 'Mars/Olympus') === null);
/* US DST ended 01:00 EST on 1 Nov 2026; 05:30Z is 01:30 EDT before it and 00:30 EST after. */
t('DST spring forward: 06:30Z on 8 Mar 2026 is 01:30 EST, 07:30Z is 03:30 EDT',
  localClock(new Date('2026-03-08T06:30:00Z'), NY).minutes === 90 &&
  localClock(new Date('2026-03-08T07:30:00Z'), NY).minutes === 210);
t('DST fall back: 05:30Z on 1 Nov 2026 is 01:30 EDT, 06:30Z is 01:30 EST',
  localClock(new Date('2026-11-01T05:30:00Z'), NY).minutes === 90 &&
  localClock(new Date('2026-11-01T06:30:00Z'), NY).minutes === 90);

/* ---- hoursState: the unknown rule ---- */
t('no hours at all is unknown', hoursState({}).state === 'unknown' && hoursState(null).state === 'unknown' && hoursState('x').state === 'unknown');
t('a block with no type is unknown', hoursState({ value: {} }, { at: noonUtc }).state === 'unknown');
t('24 hours is always open', hoursState({ type: '24_hours' }, { at: new Date('2026-06-15T03:00:00Z') }).state === 'open');
t('an unknown type is unknown', hoursState({ type: 'lunar' }, { at: noonUtc }).state === 'unknown');
t('weekly with no timezone is unknown', hoursState({ type: 'weekly', value: week(() => day(true, '09:00', '17:00')) }, { at: noonUtc }).state === 'unknown');
t('weekly with a broken timezone is unknown', hoursState(weekly(week(() => day(true, '09:00', '17:00')), 'Mars/Olympus'), { at: noonUtc }).state === 'unknown');
t('a day that is missing is unknown', hoursState(weekly({}, NY), { at: noonUtc }).state === 'unknown');
t('start equal to end is unknown', hoursState(weekly(week(() => day(true, '09:00', '09:00')), NY), { at: noonUtc }).state === 'unknown');

/* ---- hoursState: the ordinary week ---- */
t('inside 9-5 on a Monday is open', hoursState(nineToFive(NY), { at: new Date('2026-06-15T14:00:00Z') }).state === 'open');
t('before 9 on a Monday is closed', hoursState(nineToFive(NY), { at: new Date('2026-06-15T12:00:00Z') }).state === 'closed');
t('after 5 on a Monday is closed', hoursState(nineToFive(NY), { at: new Date('2026-06-15T22:00:00Z') }).state === 'closed');
t('exactly 09:00 is open and exactly 17:00 is closed',
  hoursState(nineToFive(NY), { at: new Date('2026-06-15T13:00:00Z') }).state === 'open' &&
  hoursState(nineToFive(NY), { at: new Date('2026-06-15T21:00:00Z') }).state === 'closed');
t('a Saturday marked shut is closed', hoursState(nineToFive(NY), { at: new Date('2026-06-20T14:00:00Z') }).state === 'closed');
t('the office timezone decides, not the server: 14:00Z is open in New York and shut in Kolkata',
  hoursState(nineToFive(NY), { at: new Date('2026-06-15T14:00:00Z') }).state === 'open' &&
  hoursState(nineToFive(KOLKATA), { at: new Date('2026-06-15T14:00:00Z') }).state === 'closed');
t('an explicit timezone argument beats the stored one',
  hoursState(nineToFive(KOLKATA), { at: new Date('2026-06-15T14:00:00Z'), timezone: NY }).state === 'open');

/* ---- overnight ---- */
const overnight = weekly(week(() => day(true, '22:00', '06:00')), 'UTC');
t('overnight 22:00-06:00 is open at 23:00 and at 02:00',
  hoursState(overnight, { at: new Date('2026-06-15T23:00:00Z') }).state === 'open' &&
  hoursState(overnight, { at: new Date('2026-06-15T02:00:00Z') }).state === 'open');
t('overnight 22:00-06:00 is closed at 12:00', hoursState(overnight, { at: new Date('2026-06-15T12:00:00Z') }).state === 'closed');

/* ---- split hours ---- */
const split = weekly(week(() => day(true, '09:00', '12:00', {
  periods: [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '17:00' }],
})), 'UTC');
t('split hours are open in the morning period', hoursState(split, { at: new Date('2026-06-15T10:00:00Z') }).state === 'open');
t('split hours are shut over lunch', hoursState(split, { at: new Date('2026-06-15T12:30:00Z') }).state === 'closed');
t('split hours are open in the afternoon period', hoursState(split, { at: new Date('2026-06-15T15:00:00Z') }).state === 'open');
t('split hours are shut in the evening', hoursState(split, { at: new Date('2026-06-15T19:00:00Z') }).state === 'closed');
const halfBroken = weekly(week(() => day(true, '09:00', '12:00', {
  periods: [{ start: 'oops', end: '12:00' }, { start: '13:00', end: '17:00' }],
})), 'UTC');
t('an unparseable period is skipped, not treated as all day',
  hoursState(halfBroken, { at: new Date('2026-06-15T10:00:00Z') }).state === 'closed' &&
  hoursState(halfBroken, { at: new Date('2026-06-15T15:00:00Z') }).state === 'open');
const overnightSplit = weekly(week(() => day(true, '', '', { periods: [{ start: '22:00', end: '02:00' }] })), 'UTC');
t('a period may itself run past midnight',
  hoursState(overnightSplit, { at: new Date('2026-06-15T23:30:00Z') }).state === 'open' &&
  hoursState(overnightSplit, { at: new Date('2026-06-15T01:30:00Z') }).state === 'open' &&
  hoursState(overnightSplit, { at: new Date('2026-06-15T12:00:00Z') }).state === 'closed');

/* ---- holidays ---- */
const withHoliday = (list, timezone) => Object.assign({}, nineToFive(timezone || NY), { holidays: list });
const xmas = { title: 'Christmas', from: '2026-12-25', to: '2026-12-25' };
t('a holiday beats open hours', hoursState(withHoliday([xmas]), { at: new Date('2026-12-25T15:00:00Z') }).state === 'closed');
t('a holiday beats 24 hours', hoursState({ type: '24_hours', holidays: [xmas] }, { at: new Date('2026-12-25T15:00:00Z') }).state === 'closed');
t('a holiday closes a company with no timetable at all', hoursState({ holidays: [xmas] }, { at: new Date('2026-12-25T15:00:00Z') }).state === 'closed');
t('the day after the holiday is judged normally', hoursState(withHoliday([xmas]), { at: new Date('2026-12-28T15:00:00Z') }).state === 'open');
t('a holiday range covers every day in it',
  hoursState(withHoliday([{ title: 'Shutdown', from: '2026-12-24', to: '2027-01-02' }]), { at: new Date('2026-12-31T15:00:00Z') }).state === 'closed');
t('a yearly holiday ignores the year',
  hoursState(withHoliday([{ title: 'New Year', from: '2020-01-01', to: '2020-01-01', repeats_yearly: true }]), { at: new Date('2027-01-01T15:00:00Z') }).state === 'closed');
t('a holiday with reduced hours is open inside them and shut outside',
  hoursState(withHoliday([{ title: 'Eve', from: '2026-12-24', to: '2026-12-24', open_from: '09:00', open_until: '13:00' }]), { at: new Date('2026-12-24T15:00:00Z') }).state === 'open' &&
  hoursState(withHoliday([{ title: 'Eve', from: '2026-12-24', to: '2026-12-24', open_from: '09:00', open_until: '13:00' }]), { at: new Date('2026-12-24T19:00:00Z') }).state === 'closed');
t('an unreadable holiday is skipped, never guessed closed',
  hoursState(withHoliday([{ title: 'Typo', from: 'someday', to: '' }]), { at: new Date('2026-06-15T14:00:00Z') }).state === 'open');
t('a holiday whose end precedes its start is skipped',
  hoursState(withHoliday([{ title: 'Backwards', from: '2026-06-16', to: '2026-06-14' }]), { at: new Date('2026-06-15T14:00:00Z') }).state === 'open');
t('the company calendar is merged with the object holidays',
  hoursState(nineToFive(NY), { at: new Date('2026-12-25T15:00:00Z'), extraHolidays: [xmas] }).state === 'closed');
t('a holiday is judged on the object clock: 03:00Z on the 26th is still the 25th in New York',
  hoursState({ type: '24_hours', holidays: [xmas], regional: { timezone: { value: NY } } }, { at: new Date('2026-12-26T03:00:00Z') }).state === 'closed' &&
  hoursState({ type: '24_hours', holidays: [xmas], regional: { timezone: { value: KOLKATA } } }, { at: new Date('2026-12-26T03:00:00Z') }).state === 'open');
t('a plain date string is accepted as a holiday', hoursState(withHoliday(['2026-12-25']), { at: new Date('2026-12-25T15:00:00Z') }).state === 'closed');
t('findHoliday returns the entry it matched', findHoliday([xmas], localClock(new Date('2026-12-25T15:00:00Z'), 'UTC')).title === 'Christmas');

/* ---- configurations ---- */
const ops = { first_action: 'RING_OPERATORS', operators: ['101', '102'], ring_strategy: 'round_robin', fallback: { type: 'VOICEMAIL', value: '900', label: 'Sales voicemail' } };
const menu = { first_action: 'MENU', menu: { type: 'IVR', value: 'ivr-uuid', label: 'Out of hours menu' }, fallback: { type: 'HANGUP', value: 'HANGUP' } };
t('an empty configuration reads as nothing set', readConfiguration({}) === null && readConfiguration(null) === null && readConfiguration({ first_action: 'MENU' }) === null);
t('operators may be plain strings or pickers', readConfiguration({ operators: ['101', { value: '102' }, { extension: '103' }, '', null] }).operators.join() === '101,102,103');
t('ring strategy defaults', readConfiguration({ operators: ['1'] }).ring_strategy === 'ring_all');
t('routing options with neither half set read as null', readRoutingOptions({ open: {}, closed: {} }) === null && readRoutingOptions(null) === null);
t('holidays follow closed unless told otherwise',
  readRoutingOptions({ closed: ops }).holidays_follow === 'closed' &&
  readRoutingOptions({ closed: ops, holidays_follow: 'open' }).holidays_follow === 'open');

/* ---- resolveRouting ---- */
const routing = { open: menu, closed: ops };
const at = (iso) => new Date(iso);
const resolve = (extra) => resolveRouting(Object.assign(
  { objectType: 'contact_centre', objectId: 'q1', hours: nineToFive(NY), routing }, extra));

t('inside hours picks the open configuration', (() => {
  const r = resolve({ at: at('2026-06-15T14:00:00Z') });
  return r.state === 'open' && r.reason === 'hours' && r.configuration.first_action === 'MENU';
})());
t('outside hours picks the closed configuration', (() => {
  const r = resolve({ at: at('2026-06-15T03:00:00Z') });
  return r.state === 'closed' && r.reason === 'hours' && r.configuration.operators.join() === '101,102';
})());
t('a holiday picks the closed configuration and says so', (() => {
  const r = resolve({ at: at('2026-12-25T14:00:00Z'), extraHolidays: [xmas] });
  return r.state === 'closed' && r.reason === 'holiday' && r.holiday.title === 'Christmas';
})());
t('a holiday beats open hours even at midday', resolve({ at: at('2026-12-25T14:00:00Z'), extraHolidays: [xmas] }).state === 'closed');
t('an override beats the clock', (() => {
  const r = resolve({ at: at('2026-06-15T14:00:00Z'), override: 'closed' });
  return r.state === 'closed' && r.reason === 'override';
})());
t('no hours set resolves open', (() => {
  const r = resolve({ at: at('2026-06-15T03:00:00Z'), hours: {} });
  return r.state === 'open' && r.reason === 'hours';
})());
t('an empty closed configuration resolves closed with no configuration, which is today behaviour', (() => {
  const r = resolveRouting({ objectType: 'department', objectId: 'g1', at: at('2026-06-15T03:00:00Z'), hours: nineToFive(NY), routing: { open: menu } });
  return r.state === 'closed' && r.configuration === null;
})());
t('an object with no routing options at all resolves with no configuration', (() => {
  const r = resolveRouting({ objectType: 'office', objectId: 's1', at: at('2026-06-15T03:00:00Z'), hours: nineToFive(NY) });
  return r.state === 'closed' && r.configuration === null;
})());
t('the log line names the object, the state and the reason',
  resolve({ at: at('2026-06-15T03:00:00Z') }).logLine === 'routing-config resolved object=contact_centre:q1 state=closed reason=hours');
t('the same call inside and outside hours reaches two different destinations', (() => {
  const open = resolve({ at: at('2026-06-15T14:00:00Z') });
  const closed = resolve({ at: at('2026-06-15T03:00:00Z') });
  return open.configuration.first_action !== closed.configuration.first_action;
})());
t('holidays_follow open keeps the open configuration on a holiday', (() => {
  const r = resolveRouting({ objectType: 'office', objectId: 's1', at: at('2026-12-25T14:00:00Z'), hours: withHoliday([xmas]), routing: { open: menu, closed: ops, holidays_follow: 'open' } });
  return r.state === 'open' && r.reason === 'holiday';
})());
t('the preview is pure: the same instant always gives the same answer',
  resolve({ at: at('2026-06-15T03:00:00Z') }).state === resolve({ at: at('2026-06-15T03:00:00Z') }).state);

/* ---- the old closed_hour_action, read as a closed configuration ---- */
const { routingFromLegacyHours, initialRoutingOptions } = require('./routing-options.build.cjs');
t('a disabled closed-hours action is nothing',
  routingFromLegacyHours({ closed_hour_action: { enabled: false, type: 'VOICEMAIL', value: '900' } }) === null);
t('an enabled one becomes the closed fallback, in the saved flat spelling', (() => {
  const r = routingFromLegacyHours({ closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '900', value_label: 'Night mailbox' } });
  return r.closed.fallback.type === 'VOICEMAIL' && r.closed.fallback.value === '900' && r.closed.fallback.label === 'Night mailbox' && r.open === null;
})());
t('and in the form spelling the editors hold it in', (() => {
  const r = routingFromLegacyHours({ closed_hour_action: { enabled: true, type: { value: 'IVR', label: 'Menu' }, value: { value: 'ivr-uuid', label: 'Out of hours' } } });
  return r.closed.fallback.type === 'IVR' && r.closed.fallback.value === 'ivr-uuid' && r.closed.fallback.label === 'Out of hours';
})());
t('an enabled action with nothing chosen is still nothing',
  routingFromLegacyHours({ closed_hour_action: { enabled: true, type: '', value: '' } }) === null);
t('the new field wins when both exist', (() => {
  const r = initialRoutingOptions(routing, { closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '900' } });
  return r.closed.operators.join() === '101,102';
})());
t('the old field is used when the new one is absent', (() => {
  const r = initialRoutingOptions(null, { closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '900' } });
  return r.closed.fallback.value === '900';
})());
t('neither present is null', initialRoutingOptions(null, {}) === null);
t('an object opened with only the old field still resolves closed to it', (() => {
  const r = resolveRouting({ objectType: 'contact_centre', objectId: 'q9', at: at('2026-06-15T03:00:00Z'),
    hours: nineToFive(NY), routing: initialRoutingOptions(null, { closed_hour_action: { enabled: true, type: 'VOICEMAIL', value: '900' } }) });
  return r.state === 'closed' && r.configuration.fallback.value === '900';
})());

/* ---- plain English ---- */
t('nothing set says so in words', describeClosed(null).indexOf('exactly as they are now') > 0);
t('ring operators is described with a count', describeClosed({ closed: ops }).indexOf('2 people are rung') === 0);
t('a menu is described by its name', describeClosed({ closed: menu }).indexOf('Out of hours menu') > 0);
t('no operators is described honestly', describeClosed({ closed: { first_action: 'RING_OPERATORS', operators: [], fallback: ops.fallback } }).indexOf('Nobody is rung') === 0);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
