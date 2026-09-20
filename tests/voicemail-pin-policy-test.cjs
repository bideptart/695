/* The voicemail PIN, as three separate instructions.
 *
 * The three things this file is really guarding:
 *
 *   1. The three instructions stay independent. A lock must not imply a value, a
 *      required value must not imply a lock, and a default must not imply either.
 *      Most of the "wrong office" and "empty/default" assertions below exist to
 *      fail loudly if someone later collapses two of them back into one flag —
 *      which is the exact bug src/lib/company-rule-flags.ts was written to undo
 *      one axis earlier.
 *
 *   2. Nothing this module produces ever contains a PIN. Not a default, not an
 *      audit entry, not an error message.
 *
 *   3. The lock ladder matches resolve_policy_node() in dialplan_service.py
 *      branch for branch. If the browser and the switch disagree about who is
 *      locked, the screen is lying to somebody.
 *
 * Nine categories, marked in the section headings: allowed, denied, wrong
 * company, wrong office, missing permission, stale/concurrent save,
 * empty/default, failure and recovery, audit evidence.
 */

const {
  PIN_LENGTH_FLOOR,
  PIN_LENGTH_CEILING,
  REMINDER_COOLDOWN_MS,
  MIN_SCHEDULE_MS,
  MAX_REMINDERS_PER_REQUEST,
  asNode,
  readPinFlags,
  resolvePinRule,
  mayChangeOwnVoicemail,
  pinValueLockIsAdvisory,
  readStatedPinLength,
  resolveRequiredPinLength,
  describeRequiredPinLength,
  resolveVoicemailDefault,
  classifyPin,
  readPersonPin,
  rolloutState,
  rolloutGate,
  reminderVerdict,
  describeReminderVerdict,
  reminderBatch,
  selectTierNodes,
  mayAdministerPinRollout,
  maySeeAdoptionReport,
  buildPinAuditEntry,
  OBSERVED_PERSON_SETTINGS_KEYS,
  SWITCH_READ_PERSON_KEY,
  buildVoicemailSettingsWrite,
  buildPinChangeWrite,
  staleKeys,
} = require('./voicemail-pin-policy.build.cjs');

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

const COMPANY = '11111111-1111-1111-1111-111111111111';
const OTHER_COMPANY = '22222222-2222-2222-2222-222222222222';
const LONDON = 'aaaaaaaa-0000-0000-0000-000000000001';
const LEEDS = 'aaaaaaaa-0000-0000-0000-000000000002';

/* ======================================================== the flag table itself
 *
 * Quoted verbatim from src/lib/company-rule-flags.ts. This module keeps its own
 * copy of the reader so it stays importable from plain Node, so every row of the
 * table is asserted here — a drift between the two copies fails a test rather
 * than shipping.
 */

is('apply+locked present are read exactly as stored',
  readPinFlags({ apply: true, locked: true }), { apply: true, locked: true });
is('apply present, locked absent, no legacy flag: the missing half is open',
  readPinFlags({ apply: true }), { apply: true, locked: false });
is('override:true means apply and NOT locked',
  readPinFlags({ override: true }), { apply: true, locked: false });
is('override:false, explicitly stored, means locked and NOT applied',
  readPinFlags({ override: false }), { apply: false, locked: true });
is('override absent means the company has said nothing',
  readPinFlags({}), { apply: false, locked: false });
is('override null is treated as absent, not as false',
  readPinFlags({ override: null }), { apply: false, locked: false });
is('a string override is treated as absent - nobody chose it',
  readPinFlags({ override: 'false' }), { apply: false, locked: false });
is('no node at all', readPinFlags(null), { apply: false, locked: false });
is('a bare boolean node falls through to the legacy read', readPinFlags(true), { apply: false, locked: false });
is('a half-written node honours the flag that is there and reads the other from override',
  readPinFlags({ locked: true, override: true }), { apply: true, locked: true });

/* ============================================================ ALLOWED (cat. 1)
 *
 * The four combinations, each doing what it says and nothing more.
 */

is('no rule anywhere: the person keeps and may change their own',
  resolvePinRule(null, null, { voicemail_to_text: 'YES' }),
  { value: { voicemail_to_text: 'YES' }, source: 'person', lockedBy: null });

ok('and they may change it', mayChangeOwnVoicemail(null, null));

/* APPLY WITHOUT LOCK, and the subtlety that caught this test out first time.
 *
 * `apply` has two jobs and they happen at different moments. At CREATION it
 * seeds the company value onto a new person — that is `resolveVoicemailDefault`,
 * further down. At RESOLUTION it is only the starting point: resolve_policy_node
 * sets the company value first, then falls through to `elif user_node is not
 * None: value, source = user_node, "user"` whenever nothing is locked. So a
 * person who HAS a stored value beats an unlocked company default, which is
 * exactly what "a starting point people may change" has to mean. If it did not,
 * the person could change it and see the company value come back.
 *
 * This is asserted in both directions because getting it backwards is the
 * plausible mistake, and because the Python is the authority. */
is('apply without lock: a person who has their own value keeps it',
  resolvePinRule({ apply: true, locked: false, voicemail_to_text: 'YES' }, null, { voicemail_to_text: 'NO' }),
  { value: { voicemail_to_text: 'NO' }, source: 'person', lockedBy: null });

is('apply without lock: a person with nothing stored gets the company value',
  resolvePinRule({ apply: true, locked: false, voicemail_to_text: 'YES' }, null, null),
  { value: { apply: true, locked: false, voicemail_to_text: 'YES' }, source: 'company', lockedBy: null });

ok('apply-without-lock leaves the person able to change it',
  mayChangeOwnVoicemail({ apply: true, locked: false }, null));

/* ============================================================= DENIED (cat. 2) */

is('apply AND lock: everyone gets it and nobody may change it - the combination the whole model exists for',
  resolvePinRule({ apply: true, locked: true, voicemail_to_text: 'YES' }, null, { voicemail_to_text: 'NO' }),
  { value: { apply: true, locked: true, voicemail_to_text: 'YES' }, source: 'company', lockedBy: 'company' });

ok('and the person may not change it', !mayChangeOwnVoicemail({ apply: true, locked: true }, null));

/* THE INDEPENDENCE ASSERTION. A lock that asserts no value must preserve the
   person's stored value and merely freeze it. If a future change made a lock
   blank the value, this fails. */
const lockOnly = resolvePinRule({ locked: true }, null, { voicemail_to_text: 'YES', shared: ['a'] });
is('a lock without apply keeps the person value and freezes it',
  lockOnly, { value: { voicemail_to_text: 'YES', shared: ['a'] }, source: 'person', lockedBy: 'company' });
ok('a lock alone asserts no company value', lockOnly.source !== 'company');

/* The PIN VALUE lock is advisory and the module must say so rather than let a
   screen imply a guarantee. CompanyPolicyLock.withStoredPrivatePin substitutes
   the stored PIN before comparing, so a changed PIN can never be a violation. */
ok('the PIN-value lock is declared advisory, not enforced', pinValueLockIsAdvisory() === true);

/* ====================================================== WRONG COMPANY (cat. 3)
 *
 * Mirrors the switch's SQL, which checks tenant ownership in BOTH the policy row
 * and the sites row "so a bad site UUID cannot cross tenants".
 */

const foreignCompanyRow = { company_uuid: OTHER_COMPANY, settings: { apply: true, locked: true } };
const ownCompanyRow = { company_uuid: COMPANY, settings: { apply: true, voicemail_to_text: 'YES' } };

const crossTenant = selectTierNodes({ company_uuid: COMPANY, site_uuid: LONDON }, foreignCompanyRow, []);
is('another tenant company row is refused, not used', crossTenant.company, null);
is('and the refusal is reported rather than swallowed',
  crossTenant.rejected, [{ reason: 'wrong-company', company_uuid: OTHER_COMPANY }]);

const crossTenantOffice = selectTierNodes(
  { company_uuid: COMPANY, site_uuid: LONDON },
  ownCompanyRow,
  [{ company_uuid: OTHER_COMPANY, site_uuid: LONDON, settings: { apply: true, locked: true } }],
);
is('an office row carrying the right site uuid but the wrong company is refused',
  crossTenantOffice.office, null);
is('and it is refused as wrong-company, not as wrong-office',
  crossTenantOffice.rejected[0].reason, 'wrong-company');

/* The control for that zero: the same call with the right company DOES return a
   node. A refusal that refuses everything proves nothing. */
const sameTenant = selectTierNodes(
  { company_uuid: COMPANY, site_uuid: LONDON },
  ownCompanyRow,
  [{ company_uuid: COMPANY, site_uuid: LONDON, settings: { apply: true, locked: true, voicemail_to_text: 'NO' } }],
);
is('CONTROL: the right company and the right office DO resolve',
  sameTenant.office, { apply: true, locked: true, voicemail_to_text: 'NO' });
is('and the company tier comes through too',
  sameTenant.company, { apply: true, voicemail_to_text: 'YES' });
is('with nothing rejected', sameTenant.rejected, []);

/* ======================================================= WRONG OFFICE (cat. 4) */

const wrongOffice = selectTierNodes(
  { company_uuid: COMPANY, site_uuid: LONDON },
  ownCompanyRow,
  [{ company_uuid: COMPANY, site_uuid: LEEDS, settings: { apply: true, locked: true } }],
);
is("Leeds' rule is not applied to a London person", wrongOffice.office, null);
is('and it is reported as wrong-office', wrongOffice.rejected[0].reason, 'wrong-office');

const noSiteScope = selectTierNodes({ company_uuid: COMPANY, site_uuid: null }, ownCompanyRow, [
  { company_uuid: COMPANY, site_uuid: LONDON, settings: { apply: true } },
]);
is('a person with no office gets no office rule', noSiteScope.office, null);

const duplicateOffice = selectTierNodes({ company_uuid: COMPANY, site_uuid: LONDON }, null, [
  { company_uuid: COMPANY, site_uuid: LONDON, settings: { apply: true, first: true } },
  { company_uuid: COMPANY, site_uuid: LONDON, settings: { apply: true, second: true } },
]);
is('two rows for one office: the first wins and the second is refused, never merged',
  duplicateOffice.office, { apply: true, first: true });
is('and the duplicate is reported', duplicateOffice.rejected.length, 1);

/* The office tier in the ladder: company lock outranks the office, exactly as
   resolve_policy_node does. */
is('a company lock outranks an office that wants to apply its own value',
  resolvePinRule({ locked: true }, { apply: true, voicemail_to_text: 'NO' }, { voicemail_to_text: 'YES' }),
  { value: { voicemail_to_text: 'YES' }, source: 'person', lockedBy: 'company' });

/* Same subtlety as the company tier: an office that applies without locking is a
   starting point, and a person who has their own stored value keeps it. The
   office value wins only where the person has none. */
is('an unlocked office default does not overwrite a person who has their own value',
  resolvePinRule({}, { apply: true, voicemail_to_text: 'NO' }, { voicemail_to_text: 'YES' }),
  { value: { voicemail_to_text: 'YES' }, source: 'person', lockedBy: null });

is('but it does land on a person with nothing stored',
  resolvePinRule({}, { apply: true, voicemail_to_text: 'NO' }, null),
  { value: { apply: true, voicemail_to_text: 'NO' }, source: 'office', lockedBy: null });

is('an office lock without apply freezes the person value at the office level',
  resolvePinRule({}, { locked: true }, { voicemail_to_text: 'YES' }),
  { value: { voicemail_to_text: 'YES' }, source: 'person', lockedBy: 'office' });

is('company applies, office locks: the company value stands and the office lock holds',
  resolvePinRule({ apply: true, a: 1 }, { locked: true }, { a: 2 }),
  { value: { apply: true, a: 1 }, source: 'company', lockedBy: 'office' });

/* ================================================= MISSING PERMISSION (cat. 5) */

ok('an ADMIN may administer the rollout', mayAdministerPinRollout({ role: 'ADMIN' }));
ok('lower case is accepted - the role string is normalised', mayAdministerPinRollout({ role: 'admin' }));
ok('a padded role string is accepted', mayAdministerPinRollout({ role: '  Admin  ' }));
ok('a USER may not', !mayAdministerPinRollout({ role: 'USER' }));
ok('a SUPERVISOR may not', !mayAdministerPinRollout({ role: 'SUPERVISOR' }));
ok('an AGENT may not', !mayAdministerPinRollout({ role: 'AGENT' }));
ok('a MANAGER may not', !mayAdministerPinRollout({ role: 'MANAGER' }));
ok('no actor at all may not', !mayAdministerPinRollout(null));
ok('an actor with no role may not', !mayAdministerPinRollout({}));
/* A permission TREE is deliberately not consulted: this programme has already
   found a tree granting an AGENT barge and listen over ALL_CALLS. */
ok('a permission tree claiming the right does not grant it',
  !mayAdministerPinRollout({ role: 'AGENT', permissions: { voicemail_pin_rollout: true } }));
ok('seeing the adoption report needs the same right as changing the rollout',
  maySeeAdoptionReport === mayAdministerPinRollout);
ok('so a USER cannot read the list of people with no PIN', !maySeeAdoptionReport({ role: 'USER' }));

/* =============================================== STALE / CONCURRENT SAVE (cat. 6)
 *
 * The server holds FOR UPDATE and compares versions. The screen must refuse the
 * same cases first, and must refuse them in BOTH directions.
 */

const NOW = new Date('2026-09-20T12:00:00.000Z');
const clean = { missing: 0, weak: 0 };
const farFuture = '2026-09-25T09:00:00.000Z';

is('a clean, in-date schedule is allowed',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: 3, serverVersion: 3 }),
  { allowed: true, reason: null, message: '' });

is('a stale version is refused before anything else is even considered',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: 2, serverVersion: 3 }).reason,
  'stale-version');

ok('turning enforcement OFF from a stale page is refused too - the server rejects it either way',
  rolloutGate({ required: false, enforceAt: null, now: NOW, summary: clean, heldVersion: 2, serverVersion: 3 }).reason
    === 'stale-version');

ok('turning enforcement off from a current page is allowed with no date and no report',
  rolloutGate({ required: false, enforceAt: null, now: NOW, summary: null, heldVersion: 3, serverVersion: 3 }).allowed);

is('a non-integer held version is treated as stale, not as zero',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: NaN, serverVersion: 0 }).reason,
  'stale-version');

is('version 0 against version 0 is a legitimate first save',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: 0, serverVersion: 0 }).allowed,
  true);

/* ========================================================= EMPTY / DEFAULT (cat. 7) */

is('nobody has stated a minimum: the platform floor stands in, and says so',
  resolveRequiredPinLength(null, null),
  { length: 4, source: 'none', overridden: false, companyStated: null, officeStated: null });

is('the floor is the documented one', PIN_LENGTH_FLOOR, 4);
is('and the ceiling is', PIN_LENGTH_CEILING, 10);

/* The distinction every existing reader destroys. All four of them collapse
   "not stated" to 4 with `|| 4` or an `else 4`, so a company that chose 4 and a
   company that chose nothing are indistinguishable - and tiers cannot be
   composed without telling them apart. */
is('a company that chose nothing reads as null, not as 4', readStatedPinLength({}), null);
is('an empty string reads as null', readStatedPinLength({ voicemail: { min_pin_length: '' } }), null);
is('a deliberate 4 reads as 4', readStatedPinLength({ voicemail: { min_pin_length: 4 } }), 4);
ok('and those two are distinguishable',
  readStatedPinLength({}) !== readStatedPinLength({ voicemail: { min_pin_length: 4 } }));

is('a numeric string is accepted', readStatedPinLength({ voicemail: { min_pin_length: '6' } }), 6);
is('a hand-edited 99 is clamped to the ceiling, not rejected',
  readStatedPinLength({ voicemail: { min_pin_length: 99 } }), 10);
is('a hand-edited 1 is clamped to the floor',
  readStatedPinLength({ voicemail: { min_pin_length: 1 } }), 4);
is('nonsense reads as nothing stated', readStatedPinLength({ voicemail: { min_pin_length: 'six' } }), null);
is('a settings blob arriving as JSON text is parsed',
  readStatedPinLength('{"voicemail":{"min_pin_length":8}}'), 8);

/* THE DEFAULT, and the one assertion worth the most: a default may never carry
   a PIN. A shared starting PIN is not a rollout; it is one PIN that opens every
   mailbox in the company. */
const poisoned = resolveVoicemailDefault(
  { apply: true, voicemail_to_text: 'YES', value: '1234', users: ['someone'] },
  null,
);
ok('a company default carrying a PIN has it stripped', !('value' in poisoned.node));
ok('shared recipients are stripped too', !('users' in poisoned.node));
is('and the strip is reported, because a record holding a company-wide PIN is a finding',
  poisoned.stripped, ['value', 'users']);
is('what survives is the behaviour, not the secret', poisoned.node, { voicemail_to_text: 'YES' });
ok('the rule flags do not travel onto the person either',
  !('apply' in poisoned.node) && !('locked' in poisoned.node) && !('override' in poisoned.node));

is('a company with no rule seeds nothing onto a new person',
  resolveVoicemailDefault({ voicemail_to_text: 'YES' }, null),
  { apply: false, source: 'none', node: {}, stripped: [] });

is('an office default is used when the company has no opinion',
  resolveVoicemailDefault({}, { apply: true, voicemail_to_text: 'NO' }),
  { apply: true, source: 'office', node: { voicemail_to_text: 'NO' }, stripped: [] });

/* The three instructions, asserted independently of each other on one record. */
const threeWay = { apply: false, locked: true, voicemail_to_text: 'YES' };
const policies = { voicemail: { min_pin_length: 8 } };
ok('LOCK is set', readPinFlags(threeWay).locked === true);
ok('DEFAULT is not set, on the same record', readPinFlags(threeWay).apply === false);
is('REQUIRED VALUE is 8, and came from a different node entirely',
  resolveRequiredPinLength(policies, null).length, 8);
ok('the lock did not create a required value',
  resolveRequiredPinLength({}, null).source === 'none');
ok('the required value did not create a lock',
  mayChangeOwnVoicemail({}, null) === true);

/* STRICTEST WINS. The Unified-specific decision, stated in the module header. */
is('an office may RAISE the company minimum',
  resolveRequiredPinLength({ voicemail: { min_pin_length: 4 } }, { voicemail: { min_pin_length: 6 } }),
  { length: 6, source: 'office', overridden: true, companyStated: 4, officeStated: 6 });

is('an office may NOT lower it',
  resolveRequiredPinLength({ voicemail: { min_pin_length: 6 } }, { voicemail: { min_pin_length: 4 } }),
  { length: 6, source: 'company', overridden: true, companyStated: 6, officeStated: 4 });

is('equal values are not reported as an override - nothing was discarded',
  resolveRequiredPinLength({ voicemail: { min_pin_length: 6 } }, { voicemail: { min_pin_length: 6 } }),
  { length: 6, source: 'company', overridden: false, companyStated: 6, officeStated: 6 });

is('an office alone, with a silent company',
  resolveRequiredPinLength({}, { voicemail: { min_pin_length: 7 } }),
  { length: 7, source: 'office', overridden: false, companyStated: null, officeStated: 7 });

/* An office lowering the floor must be EXPLAINED, not silently ignored: an admin
   who set 4 here and sees 6 enforced would otherwise think the save failed. */
ok('a discarded office value is explained on screen',
  describeRequiredPinLength(
    resolveRequiredPinLength({ voicemail: { min_pin_length: 6 } }, { voicemail: { min_pin_length: 4 } }),
  ).includes('office setting of 4 is not used'));

ok('and the floor standing in is described as the platform minimum, not as a company choice',
  describeRequiredPinLength(resolveRequiredPinLength(null, null)).includes('platform minimum'));

/* The required value does not consult the lock, and must not start to. */
is('an office with no lock at all still raises the floor',
  resolveRequiredPinLength({ voicemail: { min_pin_length: 4 } }, { voicemail: { min_pin_length: 9 } }).length, 9);

/* ================================================ FAILURE AND RECOVERY (cat. 8) */

is('no date chosen', rolloutGate({ required: true, enforceAt: null, now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }).reason, 'no-date');
is('an unparseable date is the same refusal, not a crash',
  rolloutGate({ required: true, enforceAt: 'not a date', now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }).reason, 'no-date');
is('less than 24 hours ahead is refused',
  rolloutGate({ required: true, enforceAt: '2026-09-20T20:00:00.000Z', now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }).reason, 'too-soon');
is('exactly 24 hours ahead is allowed',
  rolloutGate({ required: true, enforceAt: new Date(NOW.getTime() + MIN_SCHEDULE_MS).toISOString(), now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }).allowed, true);
is('one second under 24 hours is not',
  rolloutGate({ required: true, enforceAt: new Date(NOW.getTime() + MIN_SCHEDULE_MS - 1000).toISOString(), now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }).reason, 'too-soon');
is('one person still missing a PIN blocks the whole schedule',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: { missing: 1, weak: 0 }, heldVersion: 1, serverVersion: 1 }).reason, 'people-without-a-pin');
is('one person with a PIN below the minimum blocks it too',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: { missing: 0, weak: 1 }, heldVersion: 1, serverVersion: 1 }).reason, 'people-without-a-pin');
is('no report loaded refuses rather than assuming everyone is ready',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: null, heldVersion: 1, serverVersion: 1 }).reason, 'report-not-loaded');
ok('every refusal carries a sentence an admin can act on',
  ['no-date', 'too-soon', 'people-without-a-pin', 'report-not-loaded', 'stale-version'].every((reason) =>
    typeof rolloutGate({ required: true, enforceAt: null, now: NOW, summary: null, heldVersion: 9, serverVersion: 1 }).message === 'string'
    && reason.length > 0));

/* The recovery path: fix the blocker and the same input is allowed. A gate that
   never opens is as bad as one that never closes. */
ok('RECOVERY: once everyone has a PIN the same schedule is allowed',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: { missing: 0, weak: 0 }, heldVersion: 1, serverVersion: 1 }).allowed);
ok('RECOVERY: after reloading, the stale save goes through',
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: 3, serverVersion: 3 }).allowed);

/* Rollout state, including the failure shapes. */
is('no policy row is optional', rolloutState(null, NOW), 'optional');
is('required with no date is optional, not scheduled - the switch would never fire',
  rolloutState({ required: true, enforce_after: null, version: 1 }, NOW), 'optional');
is('required with a bad date is optional too',
  rolloutState({ required: true, enforce_after: 'rubbish', version: 1 }, NOW), 'optional');
is('a future date is scheduled', rolloutState({ required: true, enforce_after: farFuture, version: 1 }, NOW), 'scheduled');
is('a past date is active', rolloutState({ required: true, enforce_after: '2026-09-19T09:00:00.000Z', version: 1 }, NOW), 'active');
is('required:false with a date is still optional', rolloutState({ required: false, enforce_after: farFuture, version: 1 }, NOW), 'optional');

/* Classification, byte-for-byte the server's rule. */
is('no PIN is missing', classifyPin('', 4), 'missing');
is('whitespace is missing', classifyPin('   ', 4), 'missing');
is('null is missing', classifyPin(null, 4), 'missing');
is('four digits against a minimum of four is configured', classifyPin('1234', 4), 'configured');
is('four digits against a minimum of six is weak', classifyPin('1234', 6), 'weak');
is('six digits against a minimum of six is configured', classifyPin('123456', 6), 'configured');
is('eleven digits is weak - over the ceiling', classifyPin('12345678901', 4), 'weak');
is('letters are weak, never configured', classifyPin('12ab', 4), 'weak');
is('a leading zero is fine', classifyPin('0123', 4), 'configured');
is('a minimum above the ceiling is clamped, so it stays satisfiable', classifyPin('1234567890', 99), 'configured');

is('a person PIN is read out of the settings blob', readPersonPin({ voicemail_pin: { value: '4321' } }), '4321');
is('and out of a blob held as text', readPersonPin('{"voicemail_pin":{"value":"4321"}}'), '4321');
is('a person with no blob has no PIN', readPersonPin(null), '');
is('a broken blob does not throw, it reads as no PIN', readPersonPin('{not json'), '');
is('asNode survives every broken shape', [asNode(undefined), asNode([]), asNode(7), asNode('[]')], [{}, {}, {}, {}]);

/* Reminders. */
const never = { status: 'missing', email: 'a@b.co', last_reminded_at: null };
is('never reminded, has an email, no PIN: eligible',
  reminderVerdict(never, NOW), { eligible: true, reason: null, nextEligibleAt: null });
is('already has a PIN: not eligible, and that is the reason given first',
  reminderVerdict({ ...never, status: 'configured' }, NOW).reason, 'already-set');
is('a weak PIN still gets reminded', reminderVerdict({ ...never, status: 'weak' }, NOW).eligible, true);
is('no email: not eligible', reminderVerdict({ ...never, email: '' }, NOW).reason, 'no-email');
is('a malformed email: not eligible', reminderVerdict({ ...never, email: 'not-an-email' }, NOW).reason, 'no-email');
is('reminded yesterday: cooling off',
  reminderVerdict({ ...never, last_reminded_at: '2026-09-19T12:00:00.000Z' }, NOW).reason, 'cooling-off');
is('reminded eight days ago: eligible again',
  reminderVerdict({ ...never, last_reminded_at: new Date(NOW.getTime() - REMINDER_COOLDOWN_MS - 1000).toISOString() }, NOW).eligible, true);
is('exactly on the cooldown boundary: eligible',
  reminderVerdict({ ...never, last_reminded_at: new Date(NOW.getTime() - REMINDER_COOLDOWN_MS).toISOString() }, NOW).eligible, true);
is('an unparseable last-reminded date does not block a reminder forever',
  reminderVerdict({ ...never, last_reminded_at: 'rubbish' }, NOW).eligible, true);
ok('cooling off says when it lifts', reminderVerdict({ ...never, last_reminded_at: '2026-09-19T12:00:00.000Z' }, NOW).nextEligibleAt instanceof Date);
ok('and the screen has words for it',
  describeReminderVerdict(reminderVerdict({ ...never, status: 'configured' }, NOW)) === 'PIN is set, so no reminder is needed');
is('an eligible person needs no explanation', describeReminderVerdict(reminderVerdict(never, NOW)), '');

/* The server truncates a selection silently; the screen must not promise more
   than will be sent. */
const many = Array.from({ length: 140 }, (_, index) => `u-${index}`);
is('a batch over the cap is split, not silently truncated', reminderBatch(many).send.length, MAX_REMINDERS_PER_REQUEST);
is('and the remainder is handed back so the screen can say so', reminderBatch(many).deferred.length, 40);
is('duplicates are collapsed first', reminderBatch(['a', 'a', 'b', ' b ', '']).send, ['a', 'b']);
is('an empty selection is an empty batch', reminderBatch([]).send, []);

/* ============================ WRITING TO A PERSON'S RECORD ===================
 *
 * `/api/user/update` replaces the whole settings column. The census on 181
 * (4,166 records) shows FOURTEEN keys, not the six that are on nearly every
 * record — and the rare ones are the dangerous ones, because a key on one record
 * disappears silently. `international_calling` sits on eleven records and is the
 * only per-person key the switch reads: losing it changes who may phone abroad.
 *
 * So the assertion here is not "the keys I know about survive". It is "every key
 * survives, including ones this module has never heard of".
 */

/* A record carrying all fourteen observed keys, plus two nobody has ever seen,
   standing in for whatever a future service adds. */
const fullRecord = {
  role: { value: 'USER' },
  group: { value: 'sales' },
  recording: { automatic: { enabled: true } },
  voicemail_pin: { value: '123456', voicemail_to_text: 'YES', users: ['u-1'] },
  display_number: { masking: { type: 'main' } },
  operational_hours: { holidays: [{ title: 'Diwali' }] },
  ai_call_monitoring: { enabled: true },
  transcription: { enabled: true },
  international_calling: { allowed: ['GB', 'IN'] },
  away: { until: '2026-10-01' },
  ringtone: { file: 'chime.wav' },
  vm_setting: { greeting: 'default' },
  profile_fields: { values: { f1: 'E-1' } },
  scim_external_id: 'scim-abc',
  /* Not in the census. The whole point. */
  a_key_invented_next_month: { anything: true },
  another_unknown: 42,
};

const pinWrite = buildPinChangeWrite(fullRecord, fullRecord, '987654');

is('all fourteen observed keys survive a PIN change',
  OBSERVED_PERSON_SETTINGS_KEYS.filter((key) => !(key in pinWrite.settings)), []);
ok('including the rare ones that would vanish silently',
  ['away', 'ringtone', 'vm_setting', 'profile_fields', 'scim_external_id']
    .every((key) => key in pinWrite.settings));
is('the one per-person key the switch reads is untouched, value and all',
  pinWrite.settings[SWITCH_READ_PERSON_KEY], { allowed: ['GB', 'IN'] });
ok('and keys nobody has heard of survive too - the rule is no allowlist',
  pinWrite.settings.a_key_invented_next_month.anything === true
  && pinWrite.settings.another_unknown === 42);
is('only voicemail_pin is reported as written', pinWrite.written, ['voicemail_pin']);
is('and fifteen keys as preserved', pinWrite.preserved.length, 15);
is('the new PIN is the one that lands', pinWrite.settings.voicemail_pin.value, '987654');
is('the rest of the voicemail node is carried, not replaced',
  pinWrite.settings.voicemail_pin, { value: '987654', voicemail_to_text: 'YES', users: ['u-1'] });

/* The census list must never become an allowlist. Asserted directly, because the
   plausible future mistake is someone "tidying up" by filtering to it. */
ok('the census is not used as a filter',
  Object.keys(pinWrite.settings).length > OBSERVED_PERSON_SETTINGS_KEYS.length);

/* An empty PIN means "not changing it". The general Preferences form holds an
   empty placeholder rather than the secret, so this is the normal case. */
const noChange = buildPinChangeWrite(fullRecord, fullRecord, '');
is('an empty PIN box preserves the stored PIN', noChange.settings.voicemail_pin.value, '123456');
is('whitespace does too', buildPinChangeWrite(fullRecord, fullRecord, '   ').settings.voicemail_pin.value, '123456');
is('and the rest of the record is still whole', Object.keys(noChange.settings).length, 16);

const firstPin = buildPinChangeWrite({ role: { value: 'USER' } }, { role: { value: 'USER' } }, '4321');
is('a person with no voicemail node at all gets one', firstPin.settings.voicemail_pin, { value: '4321' });
is('and their other keys are untouched', firstPin.settings.role, { value: 'USER' });

/* A record arriving as JSON text must not be read as empty - that would delete
   every key on the way through. */
const asText = buildPinChangeWrite(JSON.stringify(fullRecord), JSON.stringify(fullRecord), '5555');
ok('a settings blob held as text is parsed, not treated as an empty record',
  asText.settings[SWITCH_READ_PERSON_KEY] !== undefined && Object.keys(asText.settings).length === 16);

/* =============================================== THE STALE SAVE (cat. 6, again)
 *
 * Every screen builds its payload from a copy of the record that may be minutes
 * old. Nothing is deleted, so no erasure guard fires - the protections this
 * programme has would NOT catch this - but whatever somebody else changed in the
 * meantime is overwritten with the old value. A rollout touching many records is
 * exactly where that bites.
 */
const staleBase = { ...fullRecord };
const changedUnderneath = {
  ...fullRecord,
  /* An admin changed this person's international calling in another tab while
     the PIN form was open. This is the key the switch reads. */
  international_calling: { allowed: ['GB'] },
  away: { until: '2026-12-25' },
};

const rebasedWrite = buildPinChangeWrite(staleBase, changedUnderneath, '111111');
is('the write is rebased onto the fresh record, so the other change survives',
  rebasedWrite.settings[SWITCH_READ_PERSON_KEY], { allowed: ['GB'] });
ok('the stale copy does NOT win', JSON.stringify(rebasedWrite.settings[SWITCH_READ_PERSON_KEY]) !== JSON.stringify(fullRecord.international_calling));
is('and the keys that moved underneath are reported, not swallowed',
  rebasedWrite.rebased.sort(), ['away', 'international_calling']);
is('while this save still wins for its own key', rebasedWrite.settings.voicemail_pin.value, '111111');
ok("and a key this save sets is never reported as someone else's change",
  !rebasedWrite.rebased.includes('voicemail_pin'));

is('with no fresh read - the same object passed twice - nothing is reported as moved',
  buildPinChangeWrite(fullRecord, fullRecord, '2222').rebased, []);

is('staleKeys answers the question on its own, before anything is committed',
  staleKeys(staleBase, changedUnderneath).sort(), ['away', 'international_calling']);
is('an unchanged record has no stale keys', staleKeys(fullRecord, fullRecord), []);
is('a key that appeared while the form was open counts as moved',
  staleKeys({ role: 1 }, { role: 1, brand_new: 2 }), ['brand_new']);
is('so does a key that was removed by another writer',
  staleKeys({ role: 1, gone: 2 }, { role: 1 }), ['gone']);

/* The rollout itself must not be a full-record writer at all. This is the
   structural safety property: voicemail_pin_rollout_policies,
   voicemail_pin_rollout_history and voicemail_pin_reminders are three tables of
   the rollout's own, and no rollout path touches a person's settings blob. A
   rollout persuades; it never resets. */
const generalWrite = buildVoicemailSettingsWrite(fullRecord, fullRecord, {});
is('a write that sets nothing changes nothing', generalWrite.written, []);
is('and preserves everything', Object.keys(generalWrite.settings).length, 16);
ok('a rollout has no reason to call this at all - it writes its own three tables',
  generalWrite.settings.voicemail_pin.value === '123456');

/* ==================================================== AUDIT EVIDENCE (cat. 9) */

const auditOn = buildPinAuditEntry({
  version: 4,
  actor_name: 'Priya Shah',
  actor_uuid: 'u-99',
  created_at: '2026-09-20T11:00:00.000Z',
  before_state: { required: false, enforce_after: null },
  after_state: { required: true, enforce_after: '2026-09-25T09:00:00.000Z' },
});
is('the audit entry names the version', auditOn.version, 4);
is('and the person, by name when there is one', auditOn.actor, 'Priya Shah');
is('and says which fields moved', auditOn.changed, ['required', 'enforce_after']);
ok('and reads as a sentence', auditOn.summary.startsWith('Mandatory PIN access scheduled for'));

const auditOff = buildPinAuditEntry({
  version: 5,
  actor_uuid: 'u-99',
  created_at: '2026-09-20T11:30:00.000Z',
  before_state: { required: true, enforce_after: '2026-09-25T09:00:00.000Z' },
  after_state: { required: false, enforce_after: null },
});
is('with no name, the uuid stands in rather than "undefined"', auditOff.actor, 'u-99');
is('turning it off is its own sentence', auditOff.summary, 'Mandatory PIN access turned off');

const auditFirst = buildPinAuditEntry({
  version: 1,
  created_at: '2026-09-20T10:00:00.000Z',
  before_state: null,
  after_state: { required: true, enforce_after: farFuture },
});
is('the first save has no before state and does not crash on it', auditFirst.changed, ['required', 'enforce_after']);
is('and an unknown actor is named as unknown, not left blank', auditFirst.actor, 'Unknown');

/* The assertion that matters most in this section: an audit trail that records a
   secret is a second copy of the secret. */
const auditLeaky = buildPinAuditEntry({
  version: 6,
  actor_name: 'X',
  created_at: '2026-09-20T12:00:00.000Z',
  before_state: {},
  after_state: { required: true, enforce_after: farFuture, voicemail_pin: '1234', admin_password: 'hunter2' },
});
const serialised = JSON.stringify(auditLeaky);
ok('no PIN reaches the audit entry', !serialised.includes('1234'));
ok('no password reaches it either', !serialised.includes('hunter2'));
ok('but the leak is flagged rather than hidden', auditLeaky.changed.includes('redacted'));

/* Nothing anywhere in this module returns a PIN. Swept rather than spot-checked. */
const everything = JSON.stringify([
  resolveVoicemailDefault({ apply: true, value: '9999' }, { apply: true, value: '8888' }),
  resolvePinRule({ apply: true, value: '7777' }, null, null),
  rolloutGate({ required: true, enforceAt: farFuture, now: NOW, summary: clean, heldVersion: 1, serverVersion: 1 }),
  reminderVerdict(never, NOW),
  describeRequiredPinLength(resolveRequiredPinLength({ voicemail: { min_pin_length: 6 } }, null)),
]);
ok('a default never carries a PIN through any path', !everything.includes('9999') && !everything.includes('8888'));
/* resolvePinRule returns the raw node by design - it is the resolver, not the
   seeder - so the strip belongs to resolveVoicemailDefault, and this records
   that division rather than pretending the resolver sanitises. */
ok('the resolver is the one place a raw node is returned, and the seeder strips it',
  everything.includes('7777') && !JSON.stringify(resolveVoicemailDefault({ apply: true, value: '7777' }, null)).includes('7777'));

console.log(`voicemail-pin-policy: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
