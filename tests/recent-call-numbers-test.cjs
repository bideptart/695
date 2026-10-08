const assert = require('node:assert/strict');
const { belongsToAgent, pickRecentCallNumbers } = require(process.argv[2]);

const mine = {
  extension: '1000', direction: 'Outbound', caller_id_number: '1000_web',
  destination_number: '+14155550101', start_stamp: '2026-09-22 10:00:00',
  contact_name: 'Ava',
};
const anotherAgent = {
  extension: '2000', direction: 'Outbound', caller_id_number: '2000_web',
  destination_number: '+14155550202', start_stamp: '2026-09-22 11:00:00',
  contact_name: 'Other agent customer',
};
const earlierMine = {
  ...mine, destination_number: '+14155550303', start_stamp: '2026-09-22 09:00:00',
  contact_name: 'Ben',
};
const spoofedCaller = {
  extension: '2000', direction: 'Inbound', caller_id_number: '1000',
  destination_number: '+14155550404', start_stamp: '2026-09-22 12:00:00',
};
const rows = [
  { ...anotherAgent, call_logs: [anotherAgent, earlierMine] },
  mine,
  spoofedCaller,
];
assert.equal(belongsToAgent(spoofedCaller, '1000'), false, 'caller ID must not establish ownership');
assert.deepEqual(pickRecentCallNumbers(rows, '', '', [], 'UTC'), [], 'no extension returns no calls');
assert.deepEqual(
  pickRecentCallNumbers(rows, '1000', '', [], 'UTC').map((row) => row.number),
  ['+14155550101', '+14155550303'],
  'only own calls are shown and sorted by own leg time, not another agent group time',
);
assert.deepEqual(
  pickRecentCallNumbers(rows, '1000', '', ['+14155550101'], 'UTC').map((row) => row.number),
  ['+14155550303'],
  'the current call is omitted',
);
const names = { '+14155550101': 'Ava', '+14155550303': 'Ben' };
const resolveName = (number) => names[number] || '';
assert.deepEqual(
  pickRecentCallNumbers(rows, '1000', 'Ben', [], 'UTC', resolveName).map((row) => row.number),
  ['+14155550303'],
  'name search keeps matching recent calls',
);
assert.deepEqual(
  pickRecentCallNumbers([{ ...mine, contact_name: 'Agent Own Name' }], '1000', '', [], 'UTC')
    .map((row) => row.name),
  ['+14155550101'],
  'the log row contact_name (the agent own name) is never shown as the other party',
);
assert.deepEqual(
  pickRecentCallNumbers([mine], '1000', '', [], 'UTC', resolveName).map((row) => row.name),
  ['Ava'],
  'a directory or saved-contact name is shown when one is known',
);
assert.deepEqual(
  pickRecentCallNumbers([mine, { ...mine, start_stamp: '2026-09-22 08:00:00' }], '1000', '', [], 'UTC')
    .map((row) => row.number),
  ['+14155550101'],
  'repeated calls to one number collapse to one row',
);
assert.deepEqual(
  pickRecentCallNumbers([{ extension: '1000', direction: 'Local', caller_id_number: '1000_web',
    destination_number: '1852', start_stamp: '2026-09-22 13:00:00' }], '1000', '', [], 'UTC')
    .map((row) => row.number),
  ['1852'],
  'outgoing internal calls show the other extension, not the agent extension',
);
console.log('Recent-call ownership, ordering, exclusion, search, and dedup checks passed.');
