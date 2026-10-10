/* D6 on the website: the delete dialog knows which numbers answer through a
   menu, so nobody deletes one without being told.

   The control is at the bottom: numbers pointing at a DIFFERENT menu, at a
   queue, at a person, and at nothing must all be left out, or the warning
   would fire on every delete and be ignored. */
const { numbersOnMenu, menuSlotsOf, menuNumbersWarning } = require('./menu-numbers.build.cjs');

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const MENU = 'ivr-reception';
const OTHER = 'ivr-sales';

const did = (uuid, number, actions, extra) => ({
  uuid, did_number: number, forward_call_actions: JSON.stringify(actions), ...(extra || {}),
});

const daytime = (value) => ({
  call_handling: { business_hours: { type: 'IVR', value, label: 'Reception' } },
});
const afterHours = (value) => ({
  call_handling: { business_hours: { type: 'QUEUE', value: 'queue-1' } },
  condition: { operational_hours: { closed_hour_action: { type: 'IVR', value } } },
});

console.log('  --- which numbers answer through this menu ---');
const numbers = [
  did('n1', '13055649243', daytime(MENU), { did_name: 'Main line' }),
  did('n2', '13055649244', afterHours(MENU)),
  did('n3', '13055649245', daytime(OTHER)),
  did('n4', '13055649246', { call_handling: { business_hours: { type: 'QUEUE', value: 'queue-2' } } }),
  did('n5', '13055649247', { call_handling: { business_hours: { type: 'EXTENSION', value: '1000' } } }),
  did('n6', '13055649248', { call_handling: { business_hours: { type: '', value: '' } } }),
  { uuid: 'n7', did_number: '13055649249', forward_call_actions: null },
];
const found = numbersOnMenu(numbers, MENU);
t('the daytime number is found', found.some((r) => r.uuid === 'n1'));
t('and carries its label', found.find((r) => r.uuid === 'n1').label === 'Main line');
t('the after-hours-only number is found too', found.some((r) => r.uuid === 'n2'));
t('and is marked as closed hours, not business hours',
  found.find((r) => r.uuid === 'n2').slots.join() === 'closed_hours');
t('exactly two numbers answer through this menu', found.length === 2, String(found.length));

console.log('  --- THE CONTROL: everything else is left out ---');
t('a number on a DIFFERENT menu is not counted', !found.some((r) => r.uuid === 'n3'));
t('a number on a queue is not counted', !found.some((r) => r.uuid === 'n4'));
t('a number on a person is not counted', !found.some((r) => r.uuid === 'n5'));
t('a number with an empty destination is not counted', !found.some((r) => r.uuid === 'n6'));
t('a number with no routing record at all is not counted', !found.some((r) => r.uuid === 'n7'));
t('and the other menu finds its own one number', numbersOnMenu(numbers, OTHER).length === 1);
t('an empty menu uuid finds nothing', numbersOnMenu(numbers, '').length === 0);
t('no numbers at all is not a crash', numbersOnMenu(null, MENU).length === 0);

console.log('  --- the stored owner column is preferred where the server sends it ---');
t('owner_type menu is read without parsing the blob',
  menuSlotsOf({ owner_type: 'menu', owner_uuid: MENU }, MENU).join() === 'business_hours');
t('an owner column for a different menu does not match',
  menuSlotsOf({ owner_type: 'menu', owner_uuid: OTHER }, MENU).length === 0);
t('owner_type person never matches a menu',
  menuSlotsOf({ owner_type: 'person', owner_uuid: MENU }, MENU).length === 0);
t('an older server with no owner column still works from the blob',
  menuSlotsOf(did('x', '1', daytime(MENU)), MENU).join() === 'business_hours');

console.log('  --- both slots on one number ---');
const both = did('n8', '13055649250', {
  call_handling: { business_hours: { type: 'IVR', value: MENU } },
  condition: { operational_hours: { closed_hour_action: { type: 'IVR', value: MENU } } },
});
t('are reported as one number with two slots',
  menuSlotsOf(both, MENU).join() === 'business_hours,closed_hours');
t('and it counts once, not twice', numbersOnMenu([both], MENU).length === 1);

console.log('  --- the sentence a person reads ---');
t('nothing pointing at it says nothing at all', menuNumbersWarning([]) === '');
const one = menuNumbersWarning(numbersOnMenu([numbers[0]], MENU));
t('one number reads in the singular', one.includes('1 number answers') && one.includes('that number'));
const many = menuNumbersWarning(found);
t('two numbers read in the plural', many.includes('2 numbers answer') && many.includes('those numbers'));
t('and it says which are daytime and which are after hours',
  many.includes('1 during opening hours, 1 after hours'), many);
t('it says what deleting the menu does', many.includes('nowhere to send'));
const closedOnly = menuNumbersWarning(numbersOnMenu([numbers[1]], MENU));
t('after-hours-only says so', closedOnly.includes('after hours'), closedOnly);

console.log(`  menu numbers: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
