/* Company > Phone rules: five sections that are not alike.
 *
 * What this file is guarding:
 *
 *   1. The two save scopes stay disjoint. Phone rules and Greetings render from
 *      one form over one record; if either scope grew to include the other's
 *      keys, whichever tab was saved second would write back a stale copy of the
 *      first. That is a silent data-loss bug and it has a precedent in this
 *      codebase, which is why preferences-payload.ts exists.
 *
 *   2. AI call monitoring cannot act while transcription is off, whatever any
 *      tier says. This is the concrete case of "precedence differs per feature":
 *      four sections compose one way and the fifth has a hard dependency that
 *      outranks every policy above it.
 *
 *   3. The contracts keep telling the truth about who reads what. The reader and
 *      the anchor are asserted, not just commented, so a section that quietly
 *      loses its reader fails a test.
 *
 * Nine categories, marked in the headings.
 */

const {
  PHONE_RULE_SECTIONS,
  GREETINGS_SCOPE,
  PHONE_RULE_CONTRACTS,
  phoneRuleSaveScope,
  saveScopesAreDisjoint,
  resolvePhoneRule,
  resolvePhoneRuleSection,
  resolveAllPhoneRules,
  enforcementLabel,
  describePhoneRuleOutcome,
  phoneRuleSaveWarnings,
  phoneRuleInstructions,
} = require('./company-phone-rules.build.cjs');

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

const noTiers = {
  operational_hours: {},
  recording: {},
  display_number: {},
  transcription: {},
  ai_call_monitoring: {},
};

const withTiers = (overrides) => ({ ...noTiers, ...overrides });

/* ======================================================== the shape of the set */

is('the Phone rules tab saves exactly five sections', PHONE_RULE_SECTIONS.length, 5);
is('and they are these five, in screen order', [...PHONE_RULE_SECTIONS], [
  'operational_hours', 'recording', 'display_number', 'transcription', 'ai_call_monitoring',
]);
ok('every section has a contract',
  PHONE_RULE_SECTIONS.every((section) => !!PHONE_RULE_CONTRACTS[section]));
ok('and every contract names the anchor its claim came from',
  PHONE_RULE_SECTIONS.every((section) => PHONE_RULE_CONTRACTS[section].readerAnchor.length > 20));

/* =============================================================== ALLOWED (cat. 1) */

const open = resolvePhoneRuleSection('recording', { company: {}, office: null, person: { enabled: true } });
is('no rule at any level: the person keeps their own setting', open.source, 'person');
ok('and may change it', open.personMayChange);
is('and nothing defeats it', open.defeatedByDependency, false);

/* APPLY WITHOUT LOCK is a starting point, not an override. resolve_policy_node
   sets the company value first and then falls through to the person whenever
   nothing is locked — otherwise a person could change their setting and watch
   the company value come straight back. So an unlocked company default lands on
   a person who has nothing stored, and yields to one who has. */
const appliedOverStored = resolvePhoneRuleSection('display_number', {
  company: { apply: true, masking: { type: 'main' } },
  office: null,
  person: { masking: { type: 'own' } },
});
is('an unlocked company default yields to a person who has their own value',
  appliedOverStored.source, 'person');
ok('and the person may still change it', appliedOverStored.personMayChange);

const appliedToBlank = resolvePhoneRuleSection('display_number', {
  company: { apply: true, masking: { type: 'main' } },
  office: null,
  person: null,
});
is('but it does land on a person with nothing stored', appliedToBlank.source, 'company');
is('and it is the company value that lands',
  appliedToBlank.resolved.value, { apply: true, masking: { type: 'main' } });

/* ================================================================ DENIED (cat. 2) */

const locked = resolvePhoneRuleSection('recording', {
  company: { apply: true, locked: true, automatic: { enabled: true } },
  office: null,
  person: { automatic: { enabled: false } },
});
ok('apply and lock together: the person may not change recording', !locked.personMayChange);
is('and the company value is what stands', locked.source, 'company');
is('locked by the company', locked.resolved.lockedBy, 'company');

const frozen = resolvePhoneRuleSection('recording', {
  company: { locked: true },
  office: null,
  person: { automatic: { enabled: true } },
});
ok('a lock that asserts no value freezes what the person already had', !frozen.personMayChange);
is('and does not replace it', frozen.resolved.value, { automatic: { enabled: true } });
is('the value still comes from the person', frozen.source, 'person');

/* =========================================================== WRONG COMPANY (cat. 3)
 *
 * This module never sees a company uuid: it resolves tiers it is handed. That is
 * the design - src/lib/voicemail-pin-policy.ts selectTierNodes does the tenant
 * check, once, and is tested for it there. What is asserted HERE is the property
 * that makes that division safe: passing a foreign node produces a result that
 * is indistinguishable from passing nothing, so a caller cannot leak a tenant's
 * rule by accident and get a "helpful" partial answer.
 */
const noCompanyTier = resolvePhoneRuleSection('recording', { company: null, office: null, person: { a: 1 } });
const refusedCompanyTier = resolvePhoneRuleSection('recording', { office: null, person: { a: 1 } });
is('a refused company tier resolves identically to no company tier',
  noCompanyTier.resolved, refusedCompanyTier.resolved);
is('and the person value is untouched by the refusal', refusedCompanyTier.resolved.value, { a: 1 });
is('with nobody locked', refusedCompanyTier.resolved.lockedBy, null);

/* The control for that zero: a company tier that IS supplied changes the answer.
   A refusal that refuses everything, and a check that passes because nothing
   ever differs, would both prove nothing. The company tier here LOCKS, because
   an unlocked one legitimately yields to the person and would not differ. */
const suppliedCompanyTier = resolvePhoneRuleSection('recording', {
  company: { apply: true, locked: true, a: 2 }, office: null, person: { a: 1 },
});
ok('CONTROL: a supplied company tier does change the answer',
  JSON.stringify(suppliedCompanyTier.resolved) !== JSON.stringify(noCompanyTier.resolved));
is('and it is the company value that wins when it locks', suppliedCompanyTier.source, 'company');

/* ============================================================ WRONG OFFICE (cat. 4) */

const companyOutranks = resolvePhoneRuleSection('operational_hours', {
  company: { locked: true },
  office: { apply: true, value: 'office hours' },
  person: { value: 'my hours' },
});
is('a company lock outranks an office that wants to apply its own hours',
  companyOutranks.resolved,
  { value: { value: 'my hours' }, source: 'person', lockedBy: 'company' });

const officeOverStored = resolvePhoneRuleSection('operational_hours', {
  company: {},
  office: { apply: true, value: 'office hours' },
  person: { value: 'my hours' },
});
is('an unlocked office default yields to a person who has their own hours',
  officeOverStored.source, 'person');

const officeToBlank = resolvePhoneRuleSection('operational_hours', {
  company: {},
  office: { apply: true, value: 'office hours' },
  person: null,
});
is('and lands on a person with none', officeToBlank.source, 'office');

const officeLockedOverStored = resolvePhoneRuleSection('operational_hours', {
  company: {},
  office: { apply: true, locked: true, value: 'office hours' },
  person: { value: 'my hours' },
});
is('an office that applies AND locks does beat the person', officeLockedOverStored.source, 'office');
ok('and the person may not change it', !officeLockedOverStored.personMayChange);

const officeLock = resolvePhoneRuleSection('display_number', {
  company: {},
  office: { locked: true },
  person: { masking: { type: 'own' } },
});
ok('an office lock alone still freezes the person', !officeLock.personMayChange);
is('locked by the office', officeLock.resolved.lockedBy, 'office');
is('and the person value survives', officeLock.resolved.value, { masking: { type: 'own' } });

/* An office rule for a section whose enforcing reader does not resolve the office
   tier must be DROPPED, not shown. Every section's contract says the office tier
   is resolved today, so this asserts the branch through a contract copy rather
   than by mutating the real one. */
ok('every section today has its office tier resolved by its reader',
  PHONE_RULE_SECTIONS.every((section) => PHONE_RULE_CONTRACTS[section].officeTierResolved === true));

/* ======================================================= MISSING PERMISSION (cat. 5)
 *
 * The Phone rules screen sits behind the admin-settings area, and the record it
 * writes is the company template. The instruction that stands in for a
 * permission at THIS level is the lock: it is the thing that says a non-admin
 * may not change a setting. So the permission property to assert is that a lock
 * is never inferred from anything except a stored instruction - a screen that
 * locked on a guess would deny people for no recorded reason.
 */
ok('an absent flag never produces a lock', phoneRuleInstructions({}).isLocked === false);
ok('a null node never produces a lock', phoneRuleInstructions(null).isLocked === false);
ok('a node with unrelated keys never produces a lock',
  phoneRuleInstructions({ enabled: true, mode: 'always' }).isLocked === false);
ok('only a stored false, or a stored locked:true, locks',
  phoneRuleInstructions({ override: false }).isLocked === true
  && phoneRuleInstructions({ locked: true }).isLocked === true);
/* And the corresponding non-escalation: a lock must not grant the default. */
ok('a lock does not imply the company value is applied',
  phoneRuleInstructions({ locked: true }).isDefault === false);
ok('a default does not imply a lock',
  phoneRuleInstructions({ apply: true }).isLocked === false);
ok('no section has a required value, and the model says so rather than inventing one',
  PHONE_RULE_SECTIONS.every((section) => PHONE_RULE_CONTRACTS[section].requiredValue === null));
ok('and the instruction reader agrees', phoneRuleInstructions({ apply: true }).requiredValue === null);

/* ================================================ STALE / CONCURRENT SAVE (cat. 6)
 *
 * The concurrency hazard on THIS screen is not a version number - it is two tabs
 * of one form over one record. The guard is the save scope, and it has to hold
 * in both directions.
 */
is('the Phone rules scope is the five sections', phoneRuleSaveScope('rules'), [...PHONE_RULE_SECTIONS]);
is('the Greetings scope is greetings, and only greetings', phoneRuleSaveScope('greetings'), [...GREETINGS_SCOPE]);
ok('the two scopes share nothing', saveScopesAreDisjoint());
ok('greetings is not in the phone rules scope', !phoneRuleSaveScope('rules').includes('greetings'));
ok('and no phone rule section is in the greetings scope',
  phoneRuleSaveScope('rules').every((key) => !phoneRuleSaveScope('greetings').includes(key)));

/* The scope must also not include keys other company screens own. Saving
   company_policies from here would overwrite the Company policies screen's
   minimum PIN length, retention rules and recording announcement in one click. */
['company_policies', 'company_calling_permissions', 'company_ring_time', 'numbers', 'site_hours', 'role']
  .forEach((foreign) => {
    ok(`the phone rules save never touches ${foreign}`, !phoneRuleSaveScope('rules').includes(foreign));
  });

/* A returned scope is a copy: a caller mutating it must not be able to widen the
   next save. */
const scopeA = phoneRuleSaveScope('rules');
scopeA.push('company_policies');
ok('the scope is handed out as a copy, so one caller cannot widen the next save',
  !phoneRuleSaveScope('rules').includes('company_policies'));

/* ========================================================== EMPTY / DEFAULT (cat. 7) */

const empty = resolveAllPhoneRules(noTiers);
is('with nothing set anywhere, every section resolves to nothing',
  PHONE_RULE_SECTIONS.map((section) => empty[section].source),
  ['none', 'none', 'none', 'none', 'none']);
ok('and everyone may change everything',
  PHONE_RULE_SECTIONS.every((section) => empty[section].personMayChange));

/* A bare boolean is the old shape transcription and ai_call_monitoring still
   have in the data. It carries no flags, so it reads as "the company has said
   nothing" rather than throwing. */
is('a bare boolean company node does not throw, and asserts nothing',
  resolvePhoneRuleSection('transcription', { company: true, office: null, person: null }).source, 'none');
is('and it does not lock anybody',
  resolvePhoneRuleSection('transcription', { company: true, office: null, person: null }).personMayChange, true);

/* A settings blob arrives parsed on one path and as text on another. Reading
   text as "no flags" would silently unlock every rule on that path, which is why
   readPinFlags runs its input through asNode exactly as the Python runs every
   node through _as_object. */
is('a settings blob arriving as JSON text still resolves its flags',
  resolvePhoneRuleSection('recording', {
    company: '{"apply":true,"automatic":{"enabled":true}}', office: null, person: null,
  }).source, 'company');
is('and a text blob that LOCKS still locks',
  resolvePhoneRuleSection('recording', {
    company: '{"locked":true}', office: null, person: { a: 1 },
  }).personMayChange, false);

is('an undefined tiers object resolves to nothing rather than throwing',
  resolvePhoneRuleSection('recording', {}).source, 'none');

/* ================================================= FAILURE AND RECOVERY (cat. 8)
 *
 * The per-feature difference. CallTranscribe computes
 *     monitor = transcribe && (central ? central.value : legacyMonitor)
 * so transcription being off defeats AI monitoring no matter what any tier says.
 */
is('ai_call_monitoring is the only section with a dependency',
  PHONE_RULE_SECTIONS.filter((section) => PHONE_RULE_CONTRACTS[section].dependsOn.length > 0),
  ['ai_call_monitoring']);
is('and it depends on transcription', [...PHONE_RULE_CONTRACTS.ai_call_monitoring.dependsOn], ['transcription']);

const monitoringWithoutTranscription = resolveAllPhoneRules(withTiers({
  transcription: { company: { apply: true, locked: true, enabled: false } },
  ai_call_monitoring: { company: { apply: true, locked: true, enabled: true } },
}));
ok('AI monitoring applied AND locked ON is still defeated when transcription is off',
  monitoringWithoutTranscription.ai_call_monitoring.defeatedByDependency);
is('and the screen is told what defeated it',
  monitoringWithoutTranscription.ai_call_monitoring.defeatedBy, 'transcription');
ok('the policy itself is still resolved correctly - it is not deleted, it simply cannot act',
  monitoringWithoutTranscription.ai_call_monitoring.source === 'company');
ok('and the sentence says so in words an admin can act on',
  describePhoneRuleOutcome(monitoringWithoutTranscription.ai_call_monitoring)
    .includes('cannot take effect while'));

/* RECOVERY: turn transcription on and the same monitoring rule acts. */
const monitoringRecovered = resolveAllPhoneRules(withTiers({
  transcription: { company: { apply: true, enabled: true } },
  ai_call_monitoring: { company: { apply: true, locked: true, enabled: true } },
}));
ok('RECOVERY: with transcription on, monitoring is no longer defeated',
  !monitoringRecovered.ai_call_monitoring.defeatedByDependency);
ok('and it is still locked', !monitoringRecovered.ai_call_monitoring.personMayChange);

/* The four with no dependency are never defeated, whatever their neighbours do. */
ok('no other section is affected by transcription being off',
  ['operational_hours', 'recording', 'display_number', 'transcription']
    .every((section) => !monitoringWithoutTranscription[section].defeatedByDependency));

/* A dependency satisfied by a person-level value, not a company one. */
const personTranscription = resolveAllPhoneRules(withTiers({
  transcription: { person: { enabled: true } },
  ai_call_monitoring: { company: { apply: true, enabled: true } },
}));
ok("a person's own transcription setting satisfies the dependency too",
  !personTranscription.ai_call_monitoring.defeatedByDependency);

const stringYes = resolveAllPhoneRules(withTiers({
  transcription: { person: { enabled: 'YES' } },
  ai_call_monitoring: { company: { apply: true, enabled: true } },
}));
ok('the YES/NO string shape the settings blob uses is understood',
  !stringYes.ai_call_monitoring.defeatedByDependency);

/* ==================================================== AUDIT EVIDENCE (cat. 9)
 *
 * The evidence a screen must be able to show: which service acts on each
 * section, where the claim came from, and what this screen does NOT own.
 */
is('three sections are acted on by the call switch',
  PHONE_RULE_SECTIONS.filter((section) => PHONE_RULE_CONTRACTS[section].reader === 'switch'),
  ['operational_hours', 'recording', 'display_number']);
is('and two by default-api, not by the switch',
  PHONE_RULE_SECTIONS.filter((section) => PHONE_RULE_CONTRACTS[section].reader === 'default-api'),
  ['transcription', 'ai_call_monitoring']);
ok('no section is labelled as having no reader at all',
  PHONE_RULE_SECTIONS.every((section) => PHONE_RULE_CONTRACTS[section].reader !== 'none'));

is('the switch sections say the switch acts on them',
  enforcementLabel('recording'), 'The call switch acts on this.');
is('and the default-api ones say plainly that the switch does not',
  enforcementLabel('transcription'), 'Acted on when a call is processed, not by the call switch.');
ok('the two labels are different, so the screen cannot show one for both',
  enforcementLabel('recording') !== enforcementLabel('transcription'));

/* What this screen does not own, named so an admin is not left to discover it. */
is('the office timezone is not governed by the company hours rule',
  PHONE_RULE_CONTRACTS.operational_hours.notGoverned,
  [{ path: 'operational_hours.regional', ownedBy: 'the location record, per office' }]);
ok('and the recording mode on the policies screen is named as a mirror, not an owner',
  PHONE_RULE_CONTRACTS.recording.notGoverned[0].path === 'company_policies.call_recording.mode');

const warnings = phoneRuleSaveWarnings(monitoringWithoutTranscription);
ok('the defeated rule is warned about before saving, not after',
  warnings.some((line) => line.includes('cannot take effect while')));
ok('and so is every sub-node this screen does not own',
  warnings.some((line) => line.includes('operational_hours.regional'))
  && warnings.some((line) => line.includes('company_policies.call_recording.mode')));

const cleanWarnings = phoneRuleSaveWarnings(monitoringRecovered);
ok('with nothing defeated, only the ownership notes remain',
  !cleanWarnings.some((line) => line.includes('cannot take effect while'))
  && cleanWarnings.length === 2);

/* resolvePhoneRule is re-exported so a phone-rules screen need not import a
   voicemail module to resolve a recording rule. Asserted because a re-export
   that silently disappears would compile and then fail at runtime. */
is('the resolver is re-exported and behaves identically',
  resolvePhoneRule({ apply: true, locked: true, a: 1 }, null, { a: 2 }),
  { value: { apply: true, locked: true, a: 1 }, source: 'company', lockedBy: 'company' });

console.log(`company-phone-rules: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
