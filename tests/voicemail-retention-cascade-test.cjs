/* C10 TEST 2 — retention cascades four levels, and a legal hold beats them all.
 *
 * The specification's words: "Retention set to 30 days at company and 365 at one
 * contact centre — a message in that contact centre survives day 31. CONTROL: a
 * personal mailbox message does not."
 *
 * The control is the whole test. A purge job that simply stopped deleting would
 * pass the first half perfectly. The personal mailbox is the same company, the
 * same day, the same message age, one different mailbox — so the only thing that
 * can explain the two answers is the cascade.
 *
 * §9.4 is the defect this closes: "`src/lib/voicemail-retention.ts` reads
 * exactly one place: `settings.company_policies.data_retention.voicemails` — a
 * company-wide value with no office, department or person level beneath it."
 *
 * WHAT IS REAL HERE AND WHAT IS A FIXTURE
 *   real      the company path, and the SELECT the nightly sweep runs. Read on
 *             181 at `dist/services/RetentionSweepService.js:90`, `:116` and
 *             `:207-212`, 21 September 2026, md5 a5a6899d99ba40c902a0b7999b9c4db6.
 *   real      the company legal hold: `retention_policies`, `legal_hold = 1`,
 *             `data_type IN ('voicemail')`, RetentionSweepService.js:136-149.
 *   fixture   the office row (`site_policy_sections` has 0 rows platform-wide),
 *             the group level, and the per-mailbox hold. All three are what the
 *             C10 package installs; none of them is deployed anywhere.
 *
 * MUTANT RUN: `MCM_C10_MUTANT=1` drops the group level out of the cascade. Every
 * assertion that depends on the contact centre's own rule must then fail, and no
 * CONTROL may.
 */

const {
  describeRetentionSkip,
  holdFor,
  LEGAL_HOLD_CAPABILITY,
  LEGAL_HOLD_LIVE_NOTE,
  legalHoldNote,
  readLegalHoldCapability,
  normaliseCompanyRetention,
  readGroupRetention,
  readRetentionNode,
  readVoicemailRetention,
  resolveVoicemailRetention,
  retentionSourceTag,
  retentionTimezone,
  voicemailDeletionDate,
  writeRetentionNode,
} = require('./voicemail-retention.build.cjs');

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

/* ============================================== THE SWEEP, AS IT RUNS ==== */

const DAY = 86400000;
const NOW = new Date('2026-09-21T00:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * DAY);

/**
 * The nightly sweep's own decision, restated over a RESOLVED rule.
 *
 * `cutoffFor` on 181 is `now - days * 86400 * 1000` compared against
 * `call_history.start_stamp`. This is that, with the one change the C10 patch
 * makes: the rule comes from the message's own mailbox instead of the company.
 */
const wouldPurge = (resolved, startedAt, now = NOW) => {
  const rule = resolved.value;
  if (rule.mode === 'indefinite') return false;
  if (rule.mode === 'immediate') return true;
  return new Date(startedAt).getTime() < now.getTime() - rule.days * DAY;
};

/* ===================================================== THE FIXTURES ====== */

/* Thirty days for the company, at the LIVE path the sweep reads today. */
const company30 = {
  company_policies: { data_retention: { voicemails: { mode: 'days', days: 30 } } },
  voicemail_pin: { apply: true, locked: false },
};

/* The contact centre that keeps a year. */
const salesFloor = { settings: { voicemail: { retention: { mode: 'days', days: 365 } } } };

/* The mutant: the group's record never arrives. */
const group = (record) => (MUTANT ? null : record);

const CC_MAILBOX = '8100';
const PERSON_MAILBOX = '201';

/* ============================== 1 · THE SPEC TEST, AND ITS CONTROL ======= */

const inContactCentre = resolveVoicemailRetention({
  company: company30,
  officeSection: null,
  group: group(salesFloor),
  groupKind: 'contact_centre',
  mailbox: CC_MAILBOX,
});

is('1 · the contact centre keeps messages for 365 days', inContactCentre.value, {
  mode: 'days',
  days: 365,
});
is('1 · and the screen can say which level decided it', inContactCentre.source, 'group');
is('1 · named as a contact centre, not a department', inContactCentre.groupKind, 'contact_centre');

const personal = resolveVoicemailRetention({
  company: company30,
  officeSection: null,
  group: null,
  person: {},
  mailbox: PERSON_MAILBOX,
});

is('1 · CONTROL: a personal mailbox keeps the company rule', personal.value, {
  mode: 'days',
  days: 30,
});
is('1 · CONTROL: and says so', personal.source, 'company');

/* THE ACCEPTANCE ASSERTION. One message age, two mailboxes, two answers. */
const day31 = daysAgo(31);
is('1 · a 31-day-old message in the contact centre SURVIVES', wouldPurge(inContactCentre, day31), false);
is('1 · CONTROL: the same-age message in a personal mailbox does NOT', wouldPurge(personal, day31), true);

/* And the boundary is the company rule, not an accident of arithmetic. */
is('1 · CONTROL: a 29-day-old personal message survives', wouldPurge(personal, daysAgo(29)), false);
is('1 · CONTROL: a 366-day-old contact-centre message does not',
  wouldPurge(inContactCentre, daysAgo(366)), true);

/* ================================= 2 · A LEGAL HOLD BEATS EVERY LEVEL === */

const mailboxHold = {
  scope: 'mailbox',
  mailbox: PERSON_MAILBOX,
  reason: 'employment tribunal',
};

const heldPersonal = resolveVoicemailRetention({
  company: company30,
  group: null,
  person: {},
  mailbox: PERSON_MAILBOX,
  holds: [mailboxHold],
});

is('2 · a hold on one mailbox stops its purge', wouldPurge(heldPersonal, daysAgo(4000)), false);
is('2 · and the rule reads as indefinite', heldPersonal.value.mode, 'indefinite');
is('2 · while the rule it overrode is still visible', heldPersonal.ruleWithoutHold, {
  mode: 'days',
  days: 30,
});
is('2 · the purge log says what it skipped and why',
  describeRetentionSkip(heldPersonal), 'legal hold on mailbox 201 (employment tribunal)');

/* CONTROL: the hold is on ONE mailbox. Everything else is purged as before. */
const otherUnderSameHolds = resolveVoicemailRetention({
  company: company30,
  group: null,
  person: {},
  mailbox: '202',
  holds: [mailboxHold],
});
is('2 · CONTROL: the mailbox next door is not held', otherUnderSameHolds.heldBy, null);
is('2 · CONTROL: and is still purged on day 31', wouldPurge(otherUnderSameHolds, day31), true);

/* A company hold covers everything under it, including the contact centre that
   set its own longer rule. */
const companyHold = { scope: 'company', reason: 'regulatory review' };
const heldEverywhere = resolveVoicemailRetention({
  company: company30,
  group: group(salesFloor),
  groupKind: 'contact_centre',
  mailbox: CC_MAILBOX,
  holds: [companyHold],
});
is('2 · a company hold reaches the contact centre too', heldEverywhere.heldBy.scope, 'company');
is('2 · nothing under it is purged', wouldPurge(heldEverywhere, daysAgo(4000)), false);
is('2 · and the log names the company',
  describeRetentionSkip(heldEverywhere), 'legal hold on the whole company (regulatory review)');

is('2 · a company hold wins over a mailbox one',
  holdFor([mailboxHold, companyHold], PERSON_MAILBOX).scope, 'company');
is('2 · CONTROL: with no company hold, the mailbox one applies',
  holdFor([mailboxHold], PERSON_MAILBOX).scope, 'mailbox');
is('2 · CONTROL: and reaches no other mailbox', holdFor([mailboxHold], '999'), null);

/* ================================= 3 · A LOCK STOPS THE LEVELS BELOW ==== */

const companyLocked = {
  company_policies: { data_retention: { voicemails: { mode: 'days', days: 30 } } },
  voicemail_pin: { apply: true, locked: true },
};

const groupUnderLock = resolveVoicemailRetention({
  company: companyLocked,
  group: group(salesFloor),
  groupKind: 'contact_centre',
  mailbox: CC_MAILBOX,
});

is('3 · a company lock beats a contact centre trying to keep longer',
  groupUnderLock.value, { mode: 'days', days: 30 });
is('3 · the level that decided it is the company', groupUnderLock.source, 'company');
is('3 · and the control is read-only', groupUnderLock.editable, false);
/* The positive case for the lock, not a control for the cascade: unlocked, the
   same contact centre does win. */
is('3 · unlocked, the same contact centre wins', inContactCentre.source, 'group');

/* An office between the two. Fixture-only: no office has ever saved a policy. */
const officeSection = { retention: { mode: 'days', days: 90 } };
const officeThenGroup = resolveVoicemailRetention({
  company: company30,
  officeSection,
  group: group(salesFloor),
  groupKind: 'contact_centre',
  mailbox: CC_MAILBOX,
});
is('3 · the group still beats the office', officeThenGroup.source, MUTANT ? 'office' : 'group');

const officeNoGroup = resolveVoicemailRetention({
  company: company30,
  officeSection,
  group: null,
  person: {},
  mailbox: PERSON_MAILBOX,
});
is('3 · CONTROL: with no group, the office beats the company', officeNoGroup.source, 'office');
is('3 · CONTROL: and its number is the one in force', officeNoGroup.value, { mode: 'days', days: 90 });

/* A person's own rule is the most specific of all. */
const personOwn = resolveVoicemailRetention({
  company: company30,
  officeSection,
  group: null,
  person: { voicemail_pin: { retention: { mode: 'days', days: 7 } } },
  mailbox: PERSON_MAILBOX,
});
is('3 · a person may keep less than their office', personOwn.value, { mode: 'days', days: 7 });
is('3 · and it reads as theirs', personOwn.source, 'person');

/* ============================= 4 · NOTHING CHANGED UNDER ANYBODY ======== */

/* The company reader that the running sweep uses is untouched, and the cascade
   falls back to exactly its answer when no C10 node has been saved. */
is('4 · the live company reader still answers',
  readVoicemailRetention(company30), { mode: 'days', days: 30 });
ok('4 · and the cascade starts from it',
  JSON.stringify(normaliseCompanyRetention(company30).voicemail_retention.value) ===
    JSON.stringify({ mode: 'days', days: 30 }));

/* With nothing set anywhere, nothing is deleted. A retention job that defaults
   to deleting is the one mistake this code must never make. */
const nothingSet = resolveVoicemailRetention({ company: {}, mailbox: PERSON_MAILBOX });
is('4 · with no rule anywhere, messages are kept', nothingSet.value.mode, 'indefinite');
is('4 · and nothing is purged', wouldPurge(nothingSet, daysAgo(9999)), false);
is('4 · the tag says nobody set it', retentionSourceTag(nothingSet), 'Not set');

/* ===================================== 5 · NODES, TAGS AND ROUND TRIPS == */

is('5 · a node with no mode reads as nothing set', readRetentionNode({ days: 30 }), null);
is('5 · zero days is not a rule', readRetentionNode({ mode: 'days', days: 0 }), null);
is('5 · ten thousand days is clamped', readRetentionNode({ mode: 'days', days: 99999 }).days, 3650);
is('5 · a write round-trips', readRetentionNode(writeRetentionNode({ mode: 'days', days: 365 })), {
  mode: 'days',
  days: 365,
});
is('5 · a group record is read from either shape',
  readGroupRetention({ voicemail: { retention: { mode: 'immediate', days: null } } }),
  { mode: 'immediate', days: null });

is('5 · a held control says so first', retentionSourceTag(heldPersonal), 'Held — nothing is deleted');
is('5 · a contact-centre rule names it',
  retentionSourceTag(inContactCentre, { group: 'Sales floor' }), 'From Sales floor');
is('5 · and falls back to the kind when unnamed',
  retentionSourceTag(inContactCentre), 'From this contact centre');
is('5 · CONTROL: a company rule reads as the company default',
  retentionSourceTag(personal), 'From company default');

/* The existing deletion-date helper still agrees with the resolved rule. */
const due = voicemailDeletionDate(personal.value, daysAgo(1).toISOString());
ok('5 · a personal message is due 29 days from now',
  Math.round((due.getTime() - NOW.getTime()) / DAY) === 29);

/* ================ 6 · WHICH CLOCK, AND WHERE IT MATTERS ================= */

/* C13's order: the object's own, then its office's, then the company's, then
   the server's. Used for the DATE a person reads, never for the arithmetic. */
is('6 · the mailbox owner\'s own timezone wins',
  retentionTimezone({ object: 'Asia/Kolkata', office: 'Europe/London', company: 'UTC' }),
  { timezone: 'Asia/Kolkata', source: 'object' });
is('6 · then the office\'s', retentionTimezone({ office: 'Europe/London', company: 'UTC' }),
  { timezone: 'Europe/London', source: 'office' });
is('6 · then the company\'s', retentionTimezone({ company: 'UTC' }),
  { timezone: 'UTC', source: 'company' });
is('6 · CONTROL: with none of them, the server\'s', retentionTimezone({}),
  { timezone: '', source: 'server' });
is('6 · and a blank string is not a timezone',
  retentionTimezone({ object: '   ', office: 'Europe/London' }).source, 'office');

/* THE ARITHMETIC IS DELIBERATELY TIMEZONE-FREE. The running sweep compares
   start_stamp against now - days * 86400 * 1000, and a day is 86,400,000
   milliseconds everywhere. Moving the browser to a local-midnight boundary
   would put it out of step with the job that deletes the file. Asserted so
   nobody "fixes" it later without reading why. */
const acrossMidnight = new Date('2026-09-21T23:30:00Z');
is('6 · the same message, the same answer, whatever clock is nearby',
  [
    wouldPurge(personal, daysAgo(31), acrossMidnight),
    wouldPurge(personal, daysAgo(29), acrossMidnight),
  ],
  [true, false]);


/* ========== AUDIT D-3 · the legal hold says what is true about itself ===== */

ok('D-3: with no capability advertised, a hold is NOT available',
  readLegalHoldCapability(undefined) === false);
ok('D-3: an empty catalogue is the same answer', readLegalHoldCapability([]) === false);
ok('D-3: and so is a catalogue of other things',
  readLegalHoldCapability(['routing_options', 'voicemail_listen_grant']) === false);
ok('D-3: CONTROL: the flag in an array is read', readLegalHoldCapability([LEGAL_HOLD_CAPABILITY]) === true);
ok('D-3: CONTROL: and under a capabilities key',
  readLegalHoldCapability({ capabilities: [LEGAL_HOLD_CAPABILITY] }) === true);
ok('D-3: CONTROL: and as an object flag',
  readLegalHoldCapability({ [LEGAL_HOLD_CAPABILITY]: true }) === true);
ok('D-3: while it is off the screen says a hold cannot be placed yet',
  legalHoldNote(false).includes('cannot be placed yet'));
ok('D-3: and says what the cleanup does instead - it holds everything',
  legalHoldNote(false).includes('holds everything'));
ok('D-3: it must NOT claim a hold stops a deletion while nothing can record one',
  !legalHoldNote(false).includes('Nothing is removed while a legal hold is set'));
ok('D-3: CONTROL: once it is on, that is exactly what it says',
  legalHoldNote(true) === LEGAL_HOLD_LIVE_NOTE);

console.log(
  `voicemail-retention-cascade${MUTANT ? ' [MUTANT]' : ''}: ${passed} passed, ${failed} failed`,
);
if (!MUTANT && failed > 0) process.exitCode = 1;
if (MUTANT && failed === 0) {
  console.error('MUTANT RUN PASSED — the suite cannot tell the group level is gone.');
  process.exitCode = 1;
}
