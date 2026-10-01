#!/usr/bin/env node
/* What still sends calls to the thing you are about to delete.
 *
 * `src/lib/points-here.ts`, compiled by scripts/test-core-regressions.mjs into
 * points-here.build.cjs beside this file.
 *
 * THE CONTROL is its own section: things that point somewhere ELSE must all
 * be left out. Without it a warning that fired on every delete would pass
 * every other case here, and a warning that always fires is a warning nobody
 * reads.
 */
'use strict';

const {
  numberSlotsPointingAt,
  numbersPointingAt,
  menuOptionsPointingAt,
  fallbacksPointingAt,
  whatPointsHere,
  countPointsHere,
  pointsHereSentence,
  NOTHING_POINTS_HERE,
  LOOKUP_FAILED,
} = require('./points-here.build.cjs');

let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  -> ' + detail : '')); }
};

/* Queues are 24-hex Mongo ObjectIds; menus and departments are 36-char uuids.
   Both shapes appear here on purpose. */
const QUEUE = '6aad02447adc63677419db93';
const MENU = 'b4f7d9be-1111-2222-3333-444455556666';
const DEPT = 'c9a1e2f0-aaaa-bbbb-cccc-ddddeeeeffff';
const SKILL = '6aacd59d7adc636774030659';

const routing = (extra) => Object.assign({
  media: { welcome_greeting: { media_uuid: 'm1' } },
  condition: { operational_hours: { weekly: [{ day: 'mon' }], holidays: [] } },
  call_handling: { business_hours: { type: '', value: '' } },
}, extra || {});

const numberTo = (type, value) => ({
  uuid: 'n-' + value, did_number: '+15550100', did_name: 'Main line',
  forward_call_actions: JSON.stringify(routing({
    call_handling: { business_hours: { type, value, label: 'x' } },
  })),
});

console.log('WHICH SLOTS ON ONE NUMBER SEND CALLS HERE');
t('1  the daytime slot', numberSlotsPointingAt(numberTo('QUEUE', QUEUE), 'QUEUE', QUEUE)
  .includes('business_hours'));
t('1  a menu uuid on the daytime slot', numberSlotsPointingAt(numberTo('IVR', MENU), 'IVR', MENU)
  .includes('business_hours'));
t('1  a department uuid on the daytime slot',
  numberSlotsPointingAt(numberTo('DEPARTMENT', DEPT), 'DEPARTMENT', DEPT).includes('business_hours'));
t('1  a person, by extension', numberSlotsPointingAt(numberTo('EXTENSION', '1001'), 'EXTENSION', '1001')
  .includes('business_hours'));

const closed = {
  uuid: 'n-closed', did_number: '+15550111', did_name: '',
  forward_call_actions: JSON.stringify(routing({
    call_handling: { business_hours: { type: 'EXTENSION', value: '1001' }, closed_hours: { type: 'QUEUE', value: QUEUE } },
  })),
};
t('2  a CLOSED-hours slot counts too',
  numberSlotsPointingAt(closed, 'QUEUE', QUEUE).includes('closed_hours'));
t('2  and that number is not counted for its daytime person',
  !numberSlotsPointingAt(closed, 'QUEUE', QUEUE).includes('business_hours'));

const closedUnderHours = {
  uuid: 'n-ch', did_number: '+15550112', did_name: '',
  forward_call_actions: JSON.stringify({
    condition: { operational_hours: { closed_hour_action: { type: 'IVR', value: MENU } } },
  }),
};
t('2  closed_hour_action under condition.operational_hours counts',
  numberSlotsPointingAt(closedUnderHours, 'IVR', MENU).includes('closed_hours'));

const holiday = {
  uuid: 'n-h', did_number: '+15550113', did_name: '',
  forward_call_actions: JSON.stringify({
    operational_hours: { holidays: [{ name: 'Xmas', type: 'QUEUE', value: QUEUE }] },
  }),
};
t('3  a holiday destination counts', numberSlotsPointingAt(holiday, 'QUEUE', QUEUE).includes('holiday'));

const missed = {
  uuid: 'n-m', did_number: '+15550114', did_name: '',
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'EXTENSION', value: '1001', missed_call_action: { type: 'QUEUE', value: QUEUE } } },
  }),
};
t('3  a missed-call action counts',
  numberSlotsPointingAt(missed, 'QUEUE', QUEUE).includes('missed_call_action'));

const stored = {
  uuid: 'n-owned', did_number: '+15550115', did_name: '',
  owner_type: 'menu', owner_uuid: MENU,
  forward_call_actions: null,
};
t('4  the stored owner column is trusted when the blob is missing',
  numberSlotsPointingAt(stored, 'IVR', MENU).includes('business_hours'));
t('4  ... and only for the matching kind',
  numberSlotsPointingAt(stored, 'QUEUE', MENU).length === 0);

console.log('');
console.log('THE C13 routing_options PAIR, read defensively');
const withOptions = (options) => ({
  uuid: 'n-ro', did_number: '+15550120', did_name: '',
  forward_call_actions: JSON.stringify({ routing_options: options }),
});
t('5  open.menu', numberSlotsPointingAt(
  withOptions({ open: { menu: { type: 'QUEUE', value: QUEUE } } }), 'QUEUE', QUEUE)
  .includes('routing_options.open'));
t('5  closed.fallback', numberSlotsPointingAt(
  withOptions({ closed: { fallback: { type: 'QUEUE', value: QUEUE } } }), 'QUEUE', QUEUE)
  .includes('routing_options.closed'));
t('5  a half that is absent is skipped, not guessed',
  numberSlotsPointingAt(withOptions({ open: { menu: { type: 'QUEUE', value: QUEUE } } }), 'QUEUE', QUEUE)
    .filter((s) => s === 'routing_options.closed').length === 0);
t('5  a malformed routing_options is skipped',
  numberSlotsPointingAt(withOptions('not an object'), 'QUEUE', QUEUE).length === 0);
t('5  no routing_options at all is fine',
  numberSlotsPointingAt(numberTo('QUEUE', QUEUE), 'QUEUE', QUEUE).length === 1);

console.log('');
console.log('MENU KEYS');
const menus = [
  { uuid: 'ivr-1', name: 'Reception', ivr_option: [
    { key: 1, type: 'EXTENSION', value: '1001' },
    { key: 3, type: 'QUEUE', value: QUEUE + '~' + SKILL },
    { key: 4, type: 'QUEUE', value: '6aad07ec7adc6367741cf84f' },
  ] },
  { uuid: 'ivr-2', name: 'Sales', ivrActions: [
    { key: { value: '2' }, forwardType: { value: 'IVR' }, forwardValue: { value: MENU } },
  ] },
];
const keys = menuOptionsPointingAt(menus, 'QUEUE', QUEUE);
t('6  the tilde form "<id>~<skill>" is matched', keys.length === 1 && keys[0].key === '3',
  JSON.stringify(keys));
t('6  and it names the menu it is on', keys[0] && keys[0].menuName === 'Reception');
t('6  the other nesting (ivrActions / forwardValue) is read too',
  menuOptionsPointingAt(menus, 'IVR', MENU).length === 1);

console.log('');
console.log('ANOTHER QUEUE OR DEPARTMENT FALLING BACK HERE');
const queues = [
  { _id: 'q-other', name: 'Sales queue', overflow_action: { type: 'QUEUE', value: QUEUE } },
  { _id: QUEUE, name: 'This one', overflow_action: { type: 'QUEUE', value: QUEUE } },
];
const departments = [{ uuid: 'dep-1', name: 'Support', fallback_action: { type: 'QUEUE', value: QUEUE } }];
const backs = fallbacksPointingAt({ queues, departments }, 'QUEUE', QUEUE);
t('7  another queue counts', backs.some((b) => b.ownerKind === 'queue' && b.ownerName === 'Sales queue'));
t('7  a department counts', backs.some((b) => b.ownerKind === 'department' && b.ownerName === 'Support'));
t('7  the thing being deleted never counts as pointing at itself',
  !backs.some((b) => b.ownerUuid === QUEUE), JSON.stringify(backs));
t('7  a field this does not know is skipped, not guessed',
  fallbacksPointingAt({ queues: [{ _id: 'q2', name: 'X', some_new_thing: { type: 'QUEUE', value: QUEUE } }] },
    'QUEUE', QUEUE).length === 0);

console.log('');
console.log('THE CONTROL: everything that points somewhere ELSE is left out');
const others = [
  numberTo('QUEUE', '6aad07ec7adc6367741cf84f'),
  numberTo('IVR', MENU),
  numberTo('DEPARTMENT', DEPT),
  numberTo('EXTENSION', '1001'),
  { uuid: 'n-empty', did_number: '+15550199', forward_call_actions: JSON.stringify(routing()) },
  { uuid: 'n-null', did_number: '+15550198', forward_call_actions: null },
];
t('8  none of six other numbers is counted for this queue',
  numbersPointingAt(others, 'QUEUE', QUEUE).length === 0,
  JSON.stringify(numbersPointingAt(others, 'QUEUE', QUEUE)));
t('8  ... and the SAME list DOES find the menu one (so the zero above is real)',
  numbersPointingAt(others, 'IVR', MENU).length === 1);
t('8  an empty id finds nothing', numbersPointingAt([numberTo('QUEUE', QUEUE)], 'QUEUE', '').length === 0);
t('8  a null list finds nothing', numbersPointingAt(null, 'QUEUE', QUEUE).length === 0);
t('8  a queue id looked up as a menu finds nothing',
  numbersPointingAt([numberTo('QUEUE', QUEUE)], 'IVR', QUEUE).length === 0);

console.log('');
console.log('THE SENTENCE A PERSON READS');
const found = whatPointsHere({
  numbers: [numberTo('QUEUE', QUEUE), closed],
  menus,
  queues,
  departments,
}, 'QUEUE', QUEUE);
t('9  it counts every kind', countPointsHere(found) === 2 + 1 + 2,
  JSON.stringify({ n: found.numbers.length, m: found.menuOptions.length, f: found.fallbacks.length }));
const sentence = pointsHereSentence(found);
t('9  it names numbers, menu options and fallbacks',
  /2 numbers/.test(sentence) && /1 menu option/.test(sentence) && /2 fallbacks/.test(sentence), sentence);
t('9  it says what happens to them',
  /keep their settings/.test(sentence) && /no destination until you choose one/.test(sentence), sentence);
t('9  one thing reads as one thing',
  /^1 number sends calls here\. It will keep its settings/.test(
    pointsHereSentence({ numbers: [numberTo('QUEUE', QUEUE)], menuOptions: [], fallbacks: [] })),
  pointsHereSentence({ numbers: [numberTo('QUEUE', QUEUE)], menuOptions: [], fallbacks: [] }));
t('9  nothing pointing here is an empty sentence, not a misleading one',
  pointsHereSentence({ numbers: [], menuOptions: [], fallbacks: [] }) === '');
t('9  the two fixed lines are distinct and neither is blank',
  NOTHING_POINTS_HERE.length > 10 && LOOKUP_FAILED.length > 10
  && NOTHING_POINTS_HERE !== LOOKUP_FAILED);
t('9  a failed lookup never reads as "nothing points here"',
  !/nothing/i.test(LOOKUP_FAILED) && /could not check/i.test(LOOKUP_FAILED), LOOKUP_FAILED);

console.log('');
console.log('passed ' + pass + ', failed ' + fail);
process.exit(fail === 0 ? 0 : 1);
