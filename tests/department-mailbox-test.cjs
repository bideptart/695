'use strict';
/* AUDIT D-12 — the WRITER's rule for a department's own mailbox.
 *
 * The switch half (`group_mailbox.py`, 29 assertions, mutant caught) was always
 * correct; what did not exist was anything that wrote a mailbox onto a
 * department at all. This drives the browser half over the shape 181 actually
 * stores, and over the shape the shared voicemail dialog leaves behind.
 */

const { SETTING_FEATURES } = require('./settings-features.build.cjs');
const mailbox = require('./department-mailbox.build.cjs');

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}`); }
};
const is = (name, actual, expected) => {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) console.log(`      got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`);
  ok(name, same);
};

/* The exact bytes a department on 181 carries today (tenant mcm_1789455782231,
   group "testing group", read 21 Sep 2026). Trimmed to the keys that matter. */
const LIVE_TODAY = {
  media: { hold: { label: 'Hold music - Bach Prelude', value: 'mcm-default-hold-bach-prelude.mp3', enabled: true } },
  call_handling: { timeout: 15, failover: { type: 'VOICEMAIL', label: 'My Voicemail', value: '1000' }, call_waiting: true },
  ring_strategy: 'ring_all',
  transcription: true,
};

/* ------------------------------------------------- reading what exists today */

is('a live department today has NO mailbox', mailbox.readDepartmentMailbox(LIVE_TODAY), mailbox.EMPTY_MAILBOX);
ok('absent is OFF, exactly as group_mailbox_enabled() reads it',
  mailbox.readDepartmentMailbox(LIVE_TODAY).enabled === false);
is('and an absent mailbox writes NO key, so today stays byte-identical',
  mailbox.departmentMailboxPayload(mailbox.readDepartmentMailbox(LIVE_TODAY)), null);
is('a null forward_call_actions reads as no mailbox', mailbox.readDepartmentMailbox(null), mailbox.EMPTY_MAILBOX);
is('a JSON string reads the same as an object',
  mailbox.readDepartmentMailbox(JSON.stringify({ voicemail: { enabled: true, extension: '8200' } })).extension, '8200');

/* CONTROL: the reader is not simply returning EMPTY for everything. */
const WITH_MAILBOX = {
  ...LIVE_TODAY,
  voicemail: { enabled: true, extension: '8200', greeting: { enabled: true, value: 'dept.mp3', label: 'Support hours' } },
};
is('CONTROL: a department that HAS one reads it back', mailbox.readDepartmentMailbox(WITH_MAILBOX), {
  enabled: true,
  extension: '8200',
  greeting: { enabled: true, value: 'dept.mp3', label: 'Support hours' },
});

/* ------------------------------------------------------------- what it saves */

is('the payload is the shape group_mailbox.py reads',
  mailbox.departmentMailboxPayload(mailbox.readDepartmentMailbox(WITH_MAILBOX)),
  { enabled: true, extension: '8200', greeting: { enabled: true, value: 'dept.mp3', label: 'Support hours' } });

is('a greeting switched on with nothing chosen is not a greeting',
  mailbox.departmentMailboxPayload({ enabled: true, extension: '8200', greeting: { enabled: true, value: '', label: '' } }).greeting,
  { enabled: false, value: '', label: '' });

is('a select that hands back {label,value} is read the same way',
  mailbox.readDepartmentMailbox({ voicemail: { enabled: true, greeting: { enabled: true, value: { value: 'a.mp3', label: 'A' } } } }).greeting,
  { enabled: true, value: 'a.mp3', label: 'A' });

/* --------------------------------------------- the extension, C12's rules --- */

is('the mailbox uses the department\'s own extension when it has none of its own',
  mailbox.departmentMailboxExtension({ enabled: true, extension: '', greeting: mailbox.EMPTY_GREETING }, '7261'), '7261');
is('its own extension wins where there is one',
  mailbox.departmentMailboxExtension({ enabled: true, extension: '8200', greeting: mailbox.EMPTY_GREETING }, '7261'), '8200');
is('neither is "", which is what the switch REFUSES on',
  mailbox.departmentMailboxExtension({ enabled: true, extension: '', greeting: mailbox.EMPTY_GREETING }, ''), '');

const POOL = { start: '1000', end: '8999' };
const HOLDERS = [
  { uuid: 'person-1', kind: 'person', name: 'Ann Lee', extension: '1001' },
  { uuid: 'dept-1', kind: 'department', name: 'Support', extension: '7261' },
];

ok('a mailbox on the department\'s OWN extension is never refused for being in use',
  mailbox.checkMailboxExtension({
    mailbox: { enabled: true, extension: '7261', greeting: mailbox.EMPTY_GREETING },
    departmentExtension: '7261', department_uuid: 'dept-1', pool: POOL, holders: HOLDERS,
  }).ok === true);

const taken = mailbox.checkMailboxExtension({
  mailbox: { enabled: true, extension: '1001', greeting: mailbox.EMPTY_GREETING },
  departmentExtension: '7261', department_uuid: 'dept-1', pool: POOL, holders: HOLDERS,
});
ok('a mailbox given somebody else\'s extension is refused by C12\'s own rule', taken.ok === false);
is('and with C12\'s own code, not a second one', taken.code, 'IN_USE');

const reserved = mailbox.checkMailboxExtension({
  mailbox: { enabled: true, extension: '911', greeting: mailbox.EMPTY_GREETING },
  departmentExtension: '7261', pool: POOL, holders: HOLDERS,
});
is('an emergency number is refused before anything else is asked', reserved.code, 'RESERVED');

const outside = mailbox.checkMailboxExtension({
  mailbox: { enabled: true, extension: '9500', greeting: mailbox.EMPTY_GREETING },
  departmentExtension: '7261', pool: POOL, holders: HOLDERS,
});
is('outside the company pool is refused', outside.code, 'OUTSIDE_POOL');

ok('CONTROL: a free in-pool extension is allowed',
  mailbox.checkMailboxExtension({
    mailbox: { enabled: true, extension: '8200', greeting: mailbox.EMPTY_GREETING },
    departmentExtension: '7261', pool: POOL, holders: HOLDERS,
  }).ok === true);

/* ------------------------------------------------- the sentence on the screen */

ok('with no mailbox the screen describes the failover, not a mailbox',
  /no-answer rule/.test(mailbox.describeDepartmentMailbox(mailbox.EMPTY_MAILBOX, '7261')));
ok('with a mailbox and no extension it says what to fix',
  /Give this department an extension first/.test(
    mailbox.describeDepartmentMailbox({ enabled: true, extension: '', greeting: mailbox.EMPTY_GREETING }, '')));
ok('with a mailbox and no greeting it names the company\'s, never a person\'s',
  /company's greeting/.test(mailbox.describeDepartmentMailbox({ enabled: true, extension: '8200', greeting: mailbox.EMPTY_GREETING }, '7261')));
ok('and it never says a person\'s name',
  !/person|owner/i.test(mailbox.describeDepartmentMailbox(mailbox.readDepartmentMailbox(WITH_MAILBOX), '7261')));
ok('with its own greeting it names that greeting',
  /Support hours/.test(mailbox.describeDepartmentMailbox(mailbox.readDepartmentMailbox(WITH_MAILBOX), '7261')));

/* ------------------------------ the feature table knows where this is stored */

const retention = SETTING_FEATURES.voicemail_retention;
ok('CONTROL: the feature table loaded', retention !== undefined && Array.isArray(retention.levels));

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed === 0 ? 0 : 1;
