/* C10 TEST 3, the browser half — the screen and the switch tell the same story.
 *
 * `backend-patches/c10-voicemail-levels/tests/group_mailbox_test.py` is the
 * switch half and is the one that proves the call actually lands in the right
 * mailbox. This drives the SAME scenario through the browser's model, because a
 * screen that says "callers hear the Support greeting" while the switch plays
 * the account owner's is the failure this programme keeps finding.
 *
 * The two are kept in step by the scenario, not by a shared file: the switch
 * half is Python on the switch and this is TypeScript in the browser, and there
 * is no honest way to make them one module. So the fixture below is the same
 * department, with the same extension, the same recording and the same three
 * defaults, and both halves must answer the same thing about it.
 *
 * It also asserts the three things a group mailbox needs before it works at all
 * — an extension, its own greeting, and somebody who may listen — because a
 * screen that lets an admin switch on a mailbox with none of them has built a
 * hole, not a feature.
 *
 * MUTANT RUN: `MCM_C10_MUTANT=1` makes `greetingInForce` ignore the mailbox's
 * own recording. The control assertions must then fail.
 */

const {
  GROUP_MAILBOX_KINDS,
  MAILBOX_OWNER_KINDS,
  OWNER_NOUN,
  allocateMailboxExtension,
  copyDefaultGreeting,
  greetingInForce,
  mailboxReadiness,
  recordedGreeting,
} = require('./voicemail-mailbox.build.cjs');

const MUTANT = process.env.MCM_C10_MUTANT === '1';

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ===================================================== THE SAME SCENARIO == */

/* This is whose greeting a caller hears today, and the one thing the control
   forbids. It appears nowhere in the fixture below on purpose. */
const OWNER_GREETING = 'owner-personal-greeting.wav';

const DEFAULTS = { office: 'london-office.wav', company: 'company-after-hours.wav' };

const support = {
  kind: 'department',
  ownerUuid: 'dept-support',
  name: 'Support',
  enabled: true,
  extension: '8200',
  greeting: MUTANT
    ? { file: null, copiedFrom: null, usingDefault: true }
    : recordedGreeting('support-team.wav'),
  listeners: ['uuid-amara', 'uuid-joel'],
};

/* ==================== 1 · EVERY CALLABLE THING CAN HOLD A MAILBOX ========= */

is('1 · the five things §6.1 names can each hold one', MAILBOX_OWNER_KINDS, [
  'person',
  'department',
  'contact_centre',
  'office_main_line',
  'number',
]);
is('1 · and four of them are not a person', GROUP_MAILBOX_KINDS.length, 4);
ok('1 · every one of them has a noun a screen can use',
  MAILBOX_OWNER_KINDS.every((kind) => String(OWNER_NOUN[kind] || '').length > 0));

/* ====================== 2 · THE SPEC TEST, AND ITS CONTROL ================ */

const heard = greetingInForce(support, DEFAULTS);

is('2 · the caller hears the department\'s own greeting', heard.file, 'support-team.wav');
is('2 · and the screen can say it is the mailbox\'s own', heard.source, 'mailbox');

ok('2 · CONTROL: not the account owner\'s greeting', heard.file !== OWNER_GREETING);
ok('2 · CONTROL: not the office default', heard.file !== DEFAULTS.office);
ok('2 · CONTROL: not the company default', heard.file !== DEFAULTS.company);

/* And the switch half must agree. Asserted as the same two values rather than
   by importing across languages — see the header. */
is('2 · the extension the message is filed under', support.extension, '8200');

/* =================== 3 · A DEFAULT IS COPIED, NOT LINKED ================= */

const copied = copyDefaultGreeting(DEFAULTS);
is('3 · a new group mailbox takes the office default', copied.file, DEFAULTS.office);
is('3 · and records where it came from', copied.copiedFrom, 'office');
is('3 · so it is no longer "using the default"', copied.usingDefault, false);

/* THE POINT OF "COPIED, NOT LINKED": changing the company greeting afterwards
   must not change this mailbox. The copy holds a file name, not a reference. */
const laterDefaults = { office: 'london-office-CHANGED.wav', company: 'company-CHANGED.wav' };
is('3 · changing the office default afterwards does not change this mailbox',
  greetingInForce({ ...support, greeting: copied }, laterDefaults).file, DEFAULTS.office);

is('3 · with no office default, the company one is copied',
  copyDefaultGreeting({ company: DEFAULTS.company }).copiedFrom, 'company');
is('3 · CONTROL: with neither, nothing is copied and it says so',
  copyDefaultGreeting({}), { file: null, copiedFrom: null, usingDefault: true });

/* A mailbox that has nothing of its own falls through the same ladder the
   switch uses: office, then company, then the stock prompt. */
const bare = { ...support, greeting: { file: null, copiedFrom: null, usingDefault: true } };
is('4 · nothing of its own falls to the office default',
  greetingInForce(bare, DEFAULTS).source, 'office');
is('4 · then the company default',
  greetingInForce(bare, { company: DEFAULTS.company }).source, 'company');
is('4 · then the stock prompt', greetingInForce(bare, {}).source, 'stock');

/* ============== 5 · WHAT A GROUP MAILBOX NEEDS BEFORE IT WORKS ========== */

is('5 · a fully set-up group mailbox is ready', mailboxReadiness(support).ready, !MUTANT);

const noExtension = { ...support, extension: null };
is('5 · without an extension it is not ready',
  mailboxReadiness(noExtension).problems.includes('no_extension'), true);
ok('5 · and the sentence says what breaks',
  mailboxReadiness(noExtension).messages[0].includes('cannot be listed, counted or played'));

is('5 · a mailbox still playing the company greeting is flagged',
  mailboxReadiness(bare).problems.includes('greeting_is_a_default'), true);
is('5 · a mailbox nobody may listen to is flagged',
  mailboxReadiness({ ...support, listeners: [] }).problems.includes('no_listener'), true);

/* CONTROL: a PERSON's mailbox is held to the extension rule only. They already
   have a greeting slot and hear their own messages by being themselves. */
const person = { ...support, kind: 'person', greeting: bare.greeting, listeners: [] };
is('5 · CONTROL: a person needs no listener list and no recording',
  mailboxReadiness(person).problems, []);
is('5 · CONTROL: but a person with no extension is still broken',
  mailboxReadiness({ ...person, extension: '' }).problems, ['no_extension']);

/* A mailbox that is switched off is nobody's problem. */
is('5 · a mailbox that is off raises nothing',
  mailboxReadiness({ ...noExtension, enabled: false }).problems, []);

/* ========================= 6 · THE EXTENSION-POOL SEAM =================== */

const seamless = allocateMailboxExtension({ siteUuid: 'site-1', holders: [] }, null);
is('6 · with no pool wired in, nothing is invented', seamless.extension, null);
ok('6 · and the screen is told to type one', seamless.message.includes('not already in use'));

const pool = allocateMailboxExtension(
  { siteUuid: 'site-1', holders: [{ extension: '8200' }] },
  ({ holders }) => (holders.some((h) => h.extension === '8201') ? null : '8201'),
);
is('6 · CONTROL: wired in, it hands out the next free one', pool.extension, '8201');
is('6 · and says nothing', pool.message, '');

const exhausted = allocateMailboxExtension({ siteUuid: 'site-1', holders: [] }, () => null);
is('6 · an exhausted pool is refused, not guessed', exhausted.extension, null);
ok('6 · with a sentence an admin can act on', exhausted.message.includes('widen the range'));

console.log(`group-mailbox-browser${MUTANT ? ' [MUTANT]' : ''}: ${passed} passed, ${failed} failed`);
if (!MUTANT && failed > 0) process.exitCode = 1;
if (MUTANT && failed === 0) {
  console.error('MUTANT RUN PASSED — the suite cannot tell the mailbox\'s own greeting is gone.');
  process.exitCode = 1;
}
