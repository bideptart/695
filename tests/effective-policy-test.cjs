/* Company -> Location -> Person, resolved the way the platform already resolves it.
 *
 * These tests are not checking that the rule is sensible. They are checking that
 * this module agrees with the two implementations already running in production,
 * which is a different and stricter thing. Where the rule is surprising — a lock
 * with no apply preserves the person's stored value rather than clearing it —
 * the surprising answer is the one asserted, because that is what
 * `resolve_policy_node()` on the switch and `resolveSettingsHierarchy` in
 * default-api both do.
 *
 * Every company and person node below was copied off 104.194.8.181 on
 * 20 September 2026. Two facts about that data shape these fixtures:
 *
 *   - 111 of 330 live company sections carry ONLY the legacy `override` flag,
 *     and 55 carry the explicit `apply`/`locked` pair. Both paths are live, so
 *     both are tested.
 *   - Not one person node carries any flag at all. People hold values; flags are
 *     a company and office concept. Fixtures follow that.
 *
 * The office fixtures are the ones with no live equivalent: `site_policy_sections`
 * held 0 rows across all 82 tenants. They are built from the deployed
 * OFFICE_POLICY_CONTRACTS shapes rather than invented, and they are the whole
 * reason for this file — the middle tier has never run, so tests are the only
 * thing standing between it and its first customer.
 */

const {
  resolveEffectivePolicy,
  describeEffectivePolicy,
  describeFieldLock,
  explainPolicyOwner,
  officeTierReadiness,
  REGISTRY_VERSION,
  POLICY_PRECEDENCE,
  OFFICE_POLICY_SECTIONS,
  SECTION_FIELD,
  OFFICE_GOVERNED_FIELDS,
} = require('./effective-policy.build.cjs');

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

/* ---- Real shapes, read off 181 ------------------------------------------ */

/* mcm_1785312032037 user_template "Company Default": recording on, NO flags at
   all. The commonest live shape and the one the switch's `_rule_flags` answers
   (false, false) for. */
const COMPANY_RECORDING_NO_FLAGS = {
  recording: {
    automatic: { label: 'All', value: 'all', enabled: true },
    on_demand: { enabled: true },
  },
};

/* mcm_1787817157170 user_template: legacy `override: true` and nothing else.
   `_rule_flags` reads that as apply=true, locked=false. */
const COMPANY_RECORDING_LEGACY_APPLY = {
  recording: {
    override: true,
    automatic: { label: 'Incoming', value: 'incoming', enabled: false },
    on_demand: { enabled: false },
  },
};

/* mcm_1787814329776 company_settings section 'recording': legacy `override:
   false`. That reads as apply=FALSE, locked=TRUE — the company is not imposing
   its value but nobody below may change theirs. This is the shape that made a
   naive "just delete the gate" fix a regression on the switch. */
const COMPANY_RECORDING_LEGACY_FREEZE = {
  recording: {
    override: false,
    automatic: { label: 'All', value: 'all', enabled: true },
    on_demand: { enabled: false },
  },
};

/* The explicit pair, as 55 live sections carry it. */
const COMPANY_RECORDING_APPLIED_AND_LOCKED = {
  recording: {
    apply: true,
    locked: true,
    override: true,
    automatic: { label: 'All', value: 'all', enabled: true },
  },
};

/* A live person node: 125 of 131 people carry exactly this. No flags. */
const PERSON_RECORDING_OFF = {
  recording: {
    automatic: { label: 'All', value: 'all', enabled: false },
    on_demand: { enabled: false },
  },
};

/* An office node in the deployed `recording` contract shape: allowed root keys
   are automatic, on_demand, apply, locked, override. */
const OFFICE_RECORDING_APPLIED = {
  recording: {
    apply: true,
    locked: false,
    automatic: { label: 'Incoming', value: 'incoming', enabled: true },
  },
};

const OFFICE_RECORDING_LOCKED_NOT_APPLIED = {
  recording: { apply: false, locked: true },
};

const resolve = (company, office, user, field = 'recording') =>
  resolveEffectivePolicy({ company, office, user, field });

/* ---- The contract with the deployed registry ---------------------------- */

is('registry version matches the one deployed on 181', REGISTRY_VERSION, 4);
is('precedence matches the deployed POLICY_PRECEDENCE', POLICY_PRECEDENCE, [
  'company',
  'office',
  'user',
]);
is('the six office sections, in the deployed order', OFFICE_POLICY_SECTIONS, [
  'voicemail_pin',
  'recording',
  'transcription',
  'ai_call_monitoring',
  'display_number',
  'operational_hours',
]);
ok('regional is not an office section', OFFICE_GOVERNED_FIELDS.indexOf('regional') === -1);
ok('role is not an office section', OFFICE_GOVERNED_FIELDS.indexOf('role') === -1);
is('operational_hours is governed by the business_hours field', SECTION_FIELD.operational_hours, 'business_hours');
is('voicemail_pin is governed by the voicemail field', SECTION_FIELD.voicemail_pin, 'voicemail');

/* ---- Nothing set anywhere ----------------------------------------------- */

const nothing = resolve(null, null, null);
is('with no record at all, no source', nothing.source, 'none');
is('and nothing is locked', nothing.lockedBy, null);
ok('so it is editable', nothing.editable === true);
is('and the value is null, never undefined', nothing.value, null);

/* ---- The person alone --------------------------------------------------- */

const personOnly = resolve(null, null, PERSON_RECORDING_OFF);
is("the person's own setting wins when nobody governs", personOnly.source, 'user');
is('and it is theirs to change', personOnly.editable, true);
is('the value is their node', personOnly.value, PERSON_RECORDING_OFF.recording);

/* ---- Company with no flags: the commonest live shape -------------------- */

const noFlags = resolve(COMPANY_RECORDING_NO_FLAGS, null, PERSON_RECORDING_OFF);
is('a company node with no flags applies nothing', noFlags.source, 'user');
is('and locks nothing', noFlags.lockedBy, null);
ok(
  'even though the company holds a value',
  noFlags.company.hasValue === true && noFlags.company.apply === false,
);

/* This is the 21-person consent exposure in one assertion. The company rule is
   on, it is not locked, and the person switched recording off. Their answer
   must win. */
const consent = resolve(COMPANY_RECORDING_NO_FLAGS, null, PERSON_RECORDING_OFF);
is('an unlocked company rule does not beat a person who opted out', consent.source, 'user');
is('and the value carried is the person\'s own "off"', consent.value.automatic.enabled, false);

/* ---- Legacy override: both directions ----------------------------------- */

/* THE ONE THAT SURPRISES PEOPLE, AND THE REASON THIS FILE IS WORTH HAVING.
 *
 * `apply` without `locked` is a DEFAULT, not an imposition. The company value is
 * what somebody gets if they have never chosen — and the moment they choose,
 * theirs wins. Both deployed implementations end their unlocked branch with
 * `else if (userHasValue) { source = 'user' }`, which overwrites the company
 * value assigned a few lines earlier.
 *
 * An admin who ticks "apply" expecting it to take effect on people who have
 * already set their own is wrong, and no screen currently tells them so. That is
 * a product question for the owner, not a bug to fix here: the behaviour is
 * consistent across the API and the switch, and changing it would change what
 * happens on real calls. It is asserted here so that if anybody ever does change
 * it, three tests fail rather than nobody noticing. */
const legacyApply = resolve(COMPANY_RECORDING_LEGACY_APPLY, null, PERSON_RECORDING_OFF);
is('an applied but unlocked company rule yields to a person who has chosen', legacyApply.source, 'user');
is('nothing is locked', legacyApply.lockedBy, null);
ok('so the person may still change it', legacyApply.editable === true);
is('and the company is recorded as having applied a value', legacyApply.company, {
  apply: true,
  locked: false,
  hasValue: true,
});

/* The same rule, for somebody who has never chosen. Now the company value is
   what they get — which is what "apply" is actually for. */
const legacyApplyNoPerson = resolve(COMPANY_RECORDING_LEGACY_APPLY, null, null);
is('with nobody having chosen, the company value is what is in force', legacyApplyNoPerson.source, 'company');
is('and it is still theirs to change', legacyApplyNoPerson.editable, true);

const legacyFreeze = resolve(COMPANY_RECORDING_LEGACY_FREEZE, null, PERSON_RECORDING_OFF);
is('legacy override:false locks without applying', legacyFreeze.lockedBy, 'company');
is("and preserves the person's stored value rather than clearing it", legacyFreeze.source, 'user');
is('which is the value in force', legacyFreeze.value, PERSON_RECORDING_OFF.recording);
ok('and they may not change it', legacyFreeze.editable === false);

/* The same, with no person value at all. Nothing is in force and nothing is
   editable — the state that made deleting the switch's gate a regression. */
const freezeNobody = resolve(COMPANY_RECORDING_LEGACY_FREEZE, null, null);
is('locked with nothing below it leaves no value in force', freezeNobody.source, 'none');
is('still locked', freezeNobody.lockedBy, 'company');
is('and the value is null, not the company\'s unapplied one', freezeNobody.value, null);

/* ---- Explicit apply + locked -------------------------------------------- */

const hard = resolve(COMPANY_RECORDING_APPLIED_AND_LOCKED, null, PERSON_RECORDING_OFF);
is('applied and locked: the company value wins', hard.source, 'company');
is('locked by the company', hard.lockedBy, 'company');
is('the person is overridden, which is correct', hard.value.automatic.enabled, true);
ok('and the control is read-only', hard.editable === false);

/* ---- The office tier ----------------------------------------------------- */

/* An applied office rule is a default in exactly the same way: it reaches the
   people who have chosen nothing, and yields to the ones who have. */
const office = resolve(null, OFFICE_RECORDING_APPLIED, null);
is('an applied office rule reaches somebody who has chosen nothing', office.source, 'office');
is('but an unlocked one leaves it editable', office.editable, true);
is('office flags are reported', office.office, { apply: true, locked: false, hasValue: true });

const officeVsPerson = resolve(null, OFFICE_RECORDING_APPLIED, PERSON_RECORDING_OFF);
is('and it yields to a person who has', officeVsPerson.source, 'user');

const officeLock = resolve(null, OFFICE_RECORDING_LOCKED_NOT_APPLIED, PERSON_RECORDING_OFF);
is('an office lock without apply freezes the person', officeLock.lockedBy, 'office');
is("and keeps the person's value in force", officeLock.source, 'user');
ok('not editable', officeLock.editable === false);

/* The precedence that matters most: a COMPANY lock outranks the office
   entirely. The office branch is not even consulted. */
const companyBeatsOffice = resolve(
  COMPANY_RECORDING_APPLIED_AND_LOCKED,
  OFFICE_RECORDING_APPLIED,
  PERSON_RECORDING_OFF,
);
is('a company lock outranks an applied office rule', companyBeatsOffice.source, 'company');
is('and the company holds the lock', companyBeatsOffice.lockedBy, 'company');

/* Company applies but does not lock: the office may override it. */
const officeOverridesCompany = resolve(
  COMPANY_RECORDING_LEGACY_APPLY,
  OFFICE_RECORDING_APPLIED,
  null,
);
is('an unlocked company rule yields to an applied office rule', officeOverridesCompany.source, 'office');

/* ---- Fields an office may not govern ------------------------------------ */

const regionalWithOfficeNode = resolveEffectivePolicy({
  /* The flag for `regional` sits at operational_hours.regional.override, not on
     operational_hours — `regional` and `business_hours` are two governed fields
     inside one stored node, and putting the flag a level too high silently
     governs nothing. */
  company: { operational_hours: { regional: { override: true, timezone: { value: 'Asia/Kolkata' } } } },
  /* An office blob that tries to claim the clock. The deployed registry gives
     the office clock to sites.timezone and refuses a second owner, so this must
     be ignored rather than honoured. */
  office: { operational_hours: { regional: { apply: true, locked: true, timezone: { value: 'UTC' } } } },
  user: null,
  field: 'regional',
});
is('an office cannot claim the clock', regionalWithOfficeNode.officeGoverned, false);
is('so it locks nothing', regionalWithOfficeNode.lockedBy, null);
is('and the company clock stands', regionalWithOfficeNode.source, 'company');

const roleField = resolveEffectivePolicy({
  company: { role: { override: false } },
  office: { role: { apply: true, locked: true } },
  user: { role: { value: 'AGENT' } },
  field: 'role',
});
is('an office cannot assign a role either', roleField.officeGoverned, false);
is('a company may still lock role editing', roleField.lockedBy, 'company');

/* ---- What the screen says ------------------------------------------------ */

is(
  'a company lock that applies is explained as the company setting it',
  describeEffectivePolicy(hard),
  'Your company sets this, and you cannot change it.',
);
is(
  'a company lock that only freezes says the saved choice stays',
  describeEffectivePolicy(legacyFreeze),
  'Your company has locked this, so your saved choice stays as it is and cannot be changed here.',
);
is(
  'an office rule is named as the location, not the company',
  describeEffectivePolicy(office),
  'This comes from your location. You can change it for yourself.',
);
is(
  'an office lock is named as the location',
  describeEffectivePolicy(officeLock),
  'Your location has locked this, so your saved choice stays as it is and cannot be changed here.',
);
is(
  "a person's own choice says so",
  describeEffectivePolicy(personOnly),
  'This is your own choice. You can change it.',
);
is(
  'and an untouched setting invites them to choose',
  describeEffectivePolicy(nothing),
  'Nobody has set this yet. You can choose it.',
);

/* Every outcome has a sentence. A control: an unhandled combination returning
   undefined would be a control with no explanation next to it. */
[nothing, personOnly, legacyApply, legacyFreeze, hard, office, officeLock, freezeNobody].forEach(
  (resolved, index) => {
    ok(
      `outcome ${index} has a person-facing sentence`,
      typeof describeEffectivePolicy(resolved) === 'string' &&
        describeEffectivePolicy(resolved).length > 0,
    );
    ok(
      `outcome ${index} has an admin-facing sentence`,
      typeof explainPolicyOwner(resolved) === 'string' && explainPolicyOwner(resolved).length > 0,
    );
  },
);

ok(
  'the admin sentence names the location when the location owns it',
  explainPolicyOwner(officeLock).indexOf("location's rule") !== -1,
);
ok(
  'and says plainly when nothing has set it',
  explainPolicyOwner(nothing).indexOf('No level has set this') === 0,
);

/* ---- The office tier's own honesty -------------------------------------- */

const unconfigured = officeTierReadiness(resolve(COMPANY_RECORDING_NO_FLAGS, null, PERSON_RECORDING_OFF));
is('an office with no rule is reported as unconfigured', unconfigured.configured, false);
is('but as governable', unconfigured.governable, true);
ok(
  'and it is described as a normal state, not a fault',
  unconfigured.note.indexOf('no rule of its own') !== -1,
);

const configured = officeTierReadiness(office);
is('an office with a rule is reported as configured', configured.configured, true);

const ungovernable = officeTierReadiness(regionalWithOfficeNode);
is('a field with no office tier says so', ungovernable.governable, false);
ok('and explains what decides it instead', ungovernable.note.indexOf('no location level') !== -1);

/* ---- Inputs are not mutated --------------------------------------------- */

const beforeCompany = JSON.stringify(COMPANY_RECORDING_LEGACY_FREEZE);
const beforePerson = JSON.stringify(PERSON_RECORDING_OFF);
resolve(COMPANY_RECORDING_LEGACY_FREEZE, OFFICE_RECORDING_APPLIED, PERSON_RECORDING_OFF);
is('the company record is not mutated', JSON.stringify(COMPANY_RECORDING_LEGACY_FREEZE), beforeCompany);
is('the person record is not mutated', JSON.stringify(PERSON_RECORDING_OFF), beforePerson);


/* ==========================================================================
 * LANE O: THE TWO RESOLVERS ARE PINNED TO EACH OTHER.
 *
 * This repo ends up with TWO implementations of one cascade:
 *
 *   resolveEffectivePolicy   here, reading a settings blob by field path
 *   resolvePolicyNode        recording-policy.ts, the line-for-line mirror of
 *                            the switch's resolve_policy_node
 *                            (dialplan_service.py:1958), called by
 *                            settings-lock.ts, which is what the SCREENS use
 *
 * Two copies of the rule that decides call recording is two things to keep in
 * step, and this project has already lost a week to exactly that. Deleting one
 * was not the answer either: the three tests above that pin `else if
 * (userHasValue)` are protecting correct reference-matching behaviour and were
 * left alone. So instead the two are PINNED — every combination of the two
 * flags at each tier, with and without a stored person value, must give the
 * same `source` and `lockedBy` from both. If they ever diverge, a test fails
 * rather than somebody being shown the wrong sentence.
 * ========================================================================== */

const { resolvePolicyNode } = require('./recording-policy.build.cjs');

const FLAG_SETS = [
  { name: 'silent', flags: {} },
  { name: 'apply', flags: { apply: true, locked: false } },
  { name: 'lock', flags: { apply: false, locked: true } },
  { name: 'apply+lock', flags: { apply: true, locked: true } },
  { name: 'legacy true', flags: { override: true } },
  { name: 'legacy false', flags: { override: false } },
];

let conformanceCases = 0;

FLAG_SETS.forEach((company) => {
  FLAG_SETS.forEach((office) => {
    [true, false].forEach((userHasValue) => {
      /* `recording` is used because it is office-governed, so both modules
         consult the office tier for it. A field with no office tier would make
         half the matrix vacuous. */
      const companyNode = { ...company.flags, automatic: { enabled: true } };
      const officeNode = { ...office.flags, automatic: { enabled: false } };
      const userNode = userHasValue
        ? { automatic: { enabled: true, value: 'incoming' } }
        : undefined;

      const mine = resolveEffectivePolicy({
        company: { recording: companyNode },
        office: { recording: officeNode },
        user: userHasValue ? { recording: userNode } : null,
        field: 'recording',
      });
      const theirs = resolvePolicyNode(companyNode, officeNode, userNode ?? null);

      const label = `company ${company.name} / office ${office.name} / user ${userHasValue ? 'has' : 'none'}`;
      is(`conformance source: ${label}`, mine.source, theirs.source);
      is(`conformance lockedBy: ${label}`, mine.lockedBy, theirs.lockedBy);
      conformanceCases += 1;
    });
  });
});

is('the conformance matrix covered every flag combination at both tiers', conformanceCases, 72);

/* THE CONTROL for that group. A comparison that can only ever pass proves
   nothing, so here is a case the two resolvers genuinely answer differently:
   this module reads a value by PATH and treats a stored `null` as present,
   while `resolvePolicyNode` is handed a node and treats `null` as absent. The
   difference is real and documented, and its existence is what shows the 72
   agreements above were measured rather than assumed. */
ok('the conformance comparison is capable of failing (control)',
  resolveEffectivePolicy({
    company: { recording: { apply: false, locked: false } },
    office: null,
    user: { recording: null },
    field: 'recording',
  }).source !== resolvePolicyNode({ apply: false, locked: false }, null, null).source);

/* ---- describeFieldLock: the wording, from settings-lock's resolved shape --- */

is('a company lock freezing the person own value says so',
  describeFieldLock({ lockedBy: 'company', source: 'user' }),
  'Your company has locked this, so your saved choice stays as it is and cannot be changed here.');
is('a company lock that replaced it says something different',
  describeFieldLock({ lockedBy: 'company', source: 'company' }),
  'Your company sets this, and you cannot change it.');
is('an office lock freezing the person own value names the location',
  describeFieldLock({ lockedBy: 'office', source: 'user' }),
  'Your location has locked this, so your saved choice stays as it is and cannot be changed here.');
is('an office lock that replaced it names the location too',
  describeFieldLock({ lockedBy: 'office', source: 'office' }),
  'Your location sets this, and you cannot change it.');
is('a company lock with nothing in force at all',
  describeFieldLock({ lockedBy: 'company', source: 'none' }),
  'Your company has locked this setting.');
ok('the two tiers never share a sentence',
  describeFieldLock({ lockedBy: 'company', source: 'user' }) !==
    describeFieldLock({ lockedBy: 'office', source: 'user' }));

/* -------------------------------------------------------------------------- */

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
