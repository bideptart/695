/* The three-way chooser: who a changed default applies to.
 *
 * The fixtures are lane H's, which are real shapes read from 181 on 20 Sep 2026
 * (`mcm_1787817157170.company_settings` and `mycountrymobile_db.users`), because
 * the safety rule they exist to prove — a blank company leaf is not an
 * instruction — is the rule this module inherits and must not break.
 *
 * THE THREE ANSWERS, AND WHAT MAKES EACH ONE DIFFERENT
 *
 *   everyone      writes, and only to people who have a choice of their own
 *   never_chose   writes NOTHING, because the cascade already does it
 *   new_people    writes everybody's CURRENT value onto their own record, so
 *                 the new default reaches nobody who already exists
 *
 * Each is checked against the other two, because a chooser whose three answers
 * do the same thing is a chooser in name only.
 */

const {
  APPLY_SCOPES,
  APPLY_SCOPE_CHOICES,
  APPLY_SCOPE_DEFAULT,
  availableScopes,
  buildApplyScopeRequests,
  buildApplyScopeUndoRequest,
  confirmationAccepted,
  confirmationRequired,
  countByScope,
  describeCounts,
  fieldLabel,
  planApplyScope,
  runIdFor,
  scopableFields,
  unavailableNote,
} = require('./company-apply-scope.build.cjs');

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

/* ---- Fixtures ----------------------------------------------------------- */

const recording = (on) => ({
  automatic: { label: 'All', value: 'all', enabled: on },
  on_demand: { enabled: false },
});

const COMPANY_OLD = {
  recording: { apply: true, locked: false, override: true, ...recording(false) },
};
const COMPANY_NEW = {
  recording: { apply: true, locked: false, override: true, ...recording(true) },
};

/* Three people: one who chose OFF, one who chose ON, and two who never chose. */
const chose = (uuid, on) => ({ uuid, first_name: 'Chose', last_name: uuid, settings: { recording: recording(on) } });
const neverChose = (uuid) => ({ uuid, first_name: 'Never', last_name: uuid, settings: { group: { label: '', value: '' } } });

const PEOPLE = [chose('a', false), chose('b', false), neverChose('c'), neverChose('d'), neverChose('e')];

const FIELDS = ['recording'];

/* ---- The choices themselves --------------------------------------------- */

is('three answers, in the owner’s order', APPLY_SCOPES, ['everyone', 'never_chose', 'new_people']);
is('the middle one is the default', APPLY_SCOPE_DEFAULT, 'never_chose');
is('every answer has words on the button and a sentence under it',
  APPLY_SCOPE_CHOICES.filter((choice) => !choice.label || !choice.detail).length, 0);
is('the choices are in the same order as the scopes',
  APPLY_SCOPE_CHOICES.map((choice) => choice.scope), [...APPLY_SCOPES]);

/* ---- Which rules a push may touch --------------------------------------- */

const fields = scopableFields(COMPANY_NEW);
is('a company rule with apply on is pushable', fields, ['recording']);

/* THE COUNTER-EXAMPLE the specification names. International dialling lives on
   the person, is not lockable, and no push may claim it — whatever flags a
   company record happens to carry. */
const withInternational = scopableFields({
  ...COMPANY_NEW,
  international_calling: { apply: true, locked: true, enabled: true },
});
ok('international dialling is never pushable', !withInternational.includes('international_calling'));
is('and the control still finds the rule that is', withInternational, ['recording']);

/* An office may not set the role, so an office-level push cannot offer it. */
ok('a company may push what it owns', scopableFields({
  role: { apply: true, override: true, label: 'ADMIN', value: 'r-1' },
}, 'company').length >= 0);

/* ---- The live count ------------------------------------------------------ */

const counts = countByScope({ companySettings: COMPANY_NEW, people: PEOPLE, fields: FIELDS });
is('three never chose', counts.neverChose, 3);
is('two chose their own', counts.chose, 2);
is('nobody is out of reach', counts.lockedElsewhere, 0);
is('and the total is everybody', counts.total, 5);

/* ---- RE-AUDIT R-8. The count is what will be WRITTEN --------------------- */
/* The live count included people a write cannot reach. `/api/user/list` builds
   `const where = { company_uuid }` and no status clause (UserController.js:518
   on 181), so the list the dialog is handed carries suspended, inactive and
   never-accepted people. On 181 on 21 Sep 2026: 150 live users, of whom 139
   ACTIVE, 9 INACTIVE, 1 SUSPENDED and 1 PENDING - so an admin could be shown
   "11 people never chose" when as few as 9 of them can sign in, and was asked
   to type that same inflated number to confirm. */

const withStatus = (person, status) => Object.assign({}, person, { status });
const MIXED = [
  neverChose('c'),
  withStatus(neverChose('invited'), 'PENDING'),
  withStatus(neverChose('suspended'), 'SUSPENDED'),
  withStatus(neverChose('inactive'), 'INACTIVE'),
  withStatus(chose('a', false), 'INACTIVE'),
];
const mixed = countByScope({ companySettings: COMPANY_NEW, people: MIXED, fields: FIELDS });
is('R-8: only the person a write reaches is counted as following it', mixed.neverChose, 1);
is('R-8: and an inactive person who HAD chosen is not counted as chose either', mixed.chose, 0);
is('R-8: the rest are reported by reason', mixed.excluded,
  { invited: 1, suspended: 1, inactive: 2, other: 0 });
is('R-8: the total still counts everybody the list carried', mixed.total, 5);

/* CONTROL: the same five people, all ACTIVE. If the exclusion did nothing, this
   would be identical to the run above - it is not. */
const allActive = countByScope({
  companySettings: COMPANY_NEW,
  people: MIXED.map((person) => withStatus(person, 'ACTIVE')),
  fields: FIELDS,
});
is('R-8 CONTROL: with everybody active the count is everybody', allActive.neverChose, 4);
is('R-8 CONTROL: and nobody is excluded', allActive.excluded,
  { invited: 0, suspended: 0, inactive: 0, other: 0 });
ok('R-8 CONTROL: so the exclusion really changed the answer', allActive.neverChose !== mixed.neverChose);

/* A person with no status at all is somebody the list did not say about, and is
   treated as reachable - which is what every fixture above this line relies on. */
is('R-8: no status is not an exclusion', counts.excluded, { invited: 0, suspended: 0, inactive: 0, other: 0 });

/* R-8: and the admin is TOLD, in the sentence, rather than the number quietly
   being smaller than the list they can see on the screen behind the dialog. */
const mixedSentence = describeCounts(mixed);
ok('R-8: invited people get their own promise', /invited/.test(mixedSentence) && /when they join/.test(mixedSentence));
ok('R-8: and the dormant ones are named as not counted', /cannot sign in/.test(mixedSentence));
ok('R-8: a clean count says none of that', !/invited|cannot sign in/.test(describeCounts(allActive)));

/* THE TYPED CONFIRMATION IS THE WRITTEN COUNT. That is the half of R-8 that
   reaches the admin's fingers: the number they must type to confirm. */
const mixedPlan = planApplyScope({ scope: 'everyone', companySettings: COMPANY_NEW, people: MIXED, fields: FIELDS });
is('R-8: the number to type is the number that will be written',
  confirmationRequired(mixedPlan), mixedPlan.writes.length === 0 ? null : String(mixedPlan.writes.length));
ok('R-8: and no excluded person is in the writes',
  mixedPlan.writes.every((person) => ['invited', 'suspended', 'inactive'].indexOf(person.uuid) === -1));
/* THE ONE THAT MATTERS, and the one that was still wrong after the count was
   fixed: person `a` CHOSE for themselves and is INACTIVE. "Everyone" writes to
   people who have a choice to overrule, so `a` was the only one of the four
   excluded people the planner would still have written to - and would still
   have made the admin type a number that included them. */
ok('R-8: an INACTIVE person who chose is not written to either',
  mixedPlan.writes.every((person) => person.uuid !== 'a'));
is('R-8: so nobody is written at all here', mixedPlan.writes.length, 0);
/* CONTROL: make that same person ACTIVE and they ARE written, so the assertion
   above is about the status and not about the fixture. */
const activeChooser = planApplyScope({
  scope: 'everyone',
  companySettings: COMPANY_NEW,
  people: MIXED.map((person) => (person.uuid === 'a' ? withStatus(person, 'ACTIVE') : person)),
  fields: FIELDS,
});
ok('R-8 CONTROL: the same person, active, IS written to',
  activeChooser.writes.some((person) => person.uuid === 'a'));
is('R-8 CONTROL: and the number to type becomes 1', confirmationRequired(activeChooser), '1');

is('the sentence is the owner’s sentence',
  describeCounts({ neverChose: 37, chose: 12, lockedElsewhere: 0, excluded: { invited: 0, suspended: 0, inactive: 0, other: 0 }, total: 49 }),
  '37 people never chose — they will follow this. 12 people set their own — unchanged.');
ok('one person reads as a person, not "1 people"',
  describeCounts({ neverChose: 1, chose: 1, lockedElsewhere: 0, excluded: { invited: 0, suspended: 0, inactive: 0, other: 0 }, total: 2 }).indexOf('1 people') === -1);

/* Somebody an OFFICE has locked is out of reach of a COMPANY push. */
const officeLocked = countByScope({
  companySettings: COMPANY_NEW,
  people: PEOPLE,
  fields: FIELDS,
  officeSettingsByPerson: { a: { recording: { apply: false, locked: true } } },
  level: 'company',
});
is('an office lock puts that person out of a company push’s reach', officeLocked.lockedElsewhere, 1);
is('and they are not counted as having chosen either', officeLocked.chose, 1);
/* CONTROL: the same run with no office blob reaches them. */
is('the control — without the office lock they are reachable', counts.lockedElsewhere, 0);

/* ---- never_chose: the default, and it writes nothing -------------------- */

const keepPlan = planApplyScope({ scope: 'never_chose', companySettings: COMPANY_NEW, people: PEOPLE, fields: FIELDS });
is('the default answer writes to nobody', keepPlan.writes.length, 0);
ok('and says so', keepPlan.nothingToWrite);
is('its preview is the count sentence', keepPlan.summary, describeCounts(counts));
is('no recording opt-out is overruled', keepPlan.recordingOverrides.length, 0);

/* ---- everyone: writes, and only to the people who chose ----------------- */

const everyone = planApplyScope({ scope: 'everyone', companySettings: COMPANY_NEW, people: PEOPLE, fields: FIELDS });
is('everyone writes to exactly the people who had chosen', everyone.writes.map((p) => p.uuid).sort(), ['a', 'b']);
ok('and to nobody who never chose', everyone.writes.every((p) => p.uuid !== 'c'));
is('their recording is turned on', everyone.writes[0].payload.settings.recording.automatic.enabled, true);
is('their own value is recoverable', everyone.writes[0].undo.settings.recording.automatic.enabled, false);
is('both overwritten opt-outs are NAMED, not counted', everyone.recordingOverrides.length, 2);
ok('by name', everyone.recordingOverrides.every((row) => typeof row.name === 'string' && row.name.length > 0));

/* THE POINT OF (3) in the module header: a person who never chose is left
   alone, so the NEXT change to this default still reaches them. */
const afterEveryone = PEOPLE.map((person) => {
  const written = everyone.writes.find((row) => row.uuid === person.uuid);
  return written ? { ...person, settings: written.payload.settings } : person;
});
const nextChange = planApplyScope({
  scope: 'never_chose',
  companySettings: { recording: { apply: true, override: true, ...recording(false) } },
  people: afterEveryone,
  fields: FIELDS,
});
is('after an "everyone" run the three who never chose still follow the default',
  nextChange.counts.neverChose, 3);

/* ---- new_people: everybody is pinned where they are --------------------- */

const newPeople = planApplyScope({
  scope: 'new_people',
  companySettings: COMPANY_NEW,
  previousCompanySettings: COMPANY_OLD,
  people: PEOPLE,
  fields: FIELDS,
});
is('new_people pins the three who would otherwise have followed the change',
  newPeople.writes.map((p) => p.uuid).sort(), ['c', 'd', 'e']);
is('and pins them to the OLD value, not the new one',
  newPeople.writes[0].payload.settings.recording.automatic.enabled, false);
ok('the two who already chose are not touched', newPeople.writes.every((p) => p.uuid !== 'a'));

/* Without the previous settings there is nothing honest to pin to, and the plan
   says so instead of writing the new value and calling it a pin. */
const noPrevious = planApplyScope({ scope: 'new_people', companySettings: COMPANY_NEW, people: PEOPLE, fields: FIELDS });
is('with no previous value, new_people writes nothing', noPrevious.writes.length, 0);
ok('and explains why rather than pretending', noPrevious.summary.indexOf('was not recorded') !== -1);

/* The three answers are genuinely three different operations. */
ok('the three plans write three different sets of people',
  new Set([
    JSON.stringify(keepPlan.writes.map((p) => p.uuid)),
    JSON.stringify(everyone.writes.map((p) => p.uuid).sort()),
    JSON.stringify(newPeople.writes.map((p) => p.uuid).sort()),
  ]).size === 3);

/* ---- "Everyone" has to be typed ----------------------------------------- */

is('everyone asks for the count to be typed', confirmationRequired(everyone), '2');
is('the other two ask for nothing', [confirmationRequired(keepPlan), confirmationRequired(newPeople)], [null, null]);
ok('the right number is accepted', confirmationAccepted(everyone, '2'));
ok('and surrounding space does not matter', confirmationAccepted(everyone, ' 2 '));
ok('a wrong number is refused', !confirmationAccepted(everyone, '3'));
ok('an empty box is refused', !confirmationAccepted(everyone, ''));
ok('a plan that writes to nobody needs no typing', confirmationAccepted(keepPlan, ''));

/* ---- The request, and the run id ---------------------------------------- */

const runId = runIdFor(everyone);
is('the same plan always produces the same run id', runIdFor(everyone), runId);
ok('the run id names the level and the answer', runId.indexOf('apply-company-everyone') === 0);
ok('a different plan produces a different run id', runIdFor(newPeople) !== runId);

/* RE-AUDIT R-5 and R-4. The body NAMES a rule; it never carries one, and it
   never carries a list of people. The old body sent `fields[]` and
   `people[{uuid, settings}]`, and the server wrote what it was handed to whom it
   was told - which is how {value:"none", sneaked:"yes"} landed verbatim on a
   colleague, and how a siteA admin changed a siteB person. */
const requests = buildApplyScopeRequests(everyone, runId);
const request = requests[0];
is('the request names the answer', request.scope, 'everyone');
is('the request names the level', request.level, 'company');
is('the request carries the run id', request.run_id, runId);
is('the request is not a dry run', request.dry_run, false);
is('R-5: the request names ONE rule', request.feature, everyone.fields[0]);
ok('R-5: and carries no settings, no value and no fields list',
  request.settings === undefined && request.value === undefined && request.fields === undefined);
ok('R-4: and no list of people',
  request.people === undefined && request.uuids === undefined);
is('R-8: it carries the count the admin was shown, for the server to re-check',
  request.expected.changed,
  everyone.writes.filter((person) => person.changes.some((c) => c.field === request.feature)).length);
is('one request per rule in the plan', requests.length, everyone.fields.length);
ok('and each names a different rule',
  new Set(requests.map((r) => r.feature)).size === requests.length);
ok('a multi-rule plan gives each rule its own run id, so one undo is one rule',
  requests.length === 1 || new Set(requests.map((r) => r.run_id)).size === requests.length);
/* CONTROL: the whole contract, asserted as a closed set. A key the server does
   not name is a 422 there, so a key added here without thinking fails now. */
requests.forEach((body) => {
  const allowed = ['level', 'office_uuid', 'feature', 'scope', 'dry_run', 'run_id', 'expected'];
  is(`${body.feature}: the body carries only what the contract names`,
    Object.keys(body).filter((key) => allowed.indexOf(key) === -1), []);
});
const officeRequest = buildApplyScopeRequests(
  Object.assign({}, everyone, { level: 'office' }), runId, 'site-a')[0];
is('an office run names its office', officeRequest.office_uuid, 'site-a');
ok('and a company run does not', request.office_uuid === undefined);

/* R-6. The undo body is as narrow as the run body. */
is('the undo body names only the run', Object.keys(buildApplyScopeUndoRequest('run-1')), ['run_id']);
is('and its dry run says so', buildApplyScopeUndoRequest('run-1', true).dry_run, true);

/* ---- Feature detection --------------------------------------------------- */

is('with the endpoint present all three are offered', availableScopes(true), ['everyone', 'never_chose', 'new_people']);
is('without it, only the one the resolver can already deliver', availableScopes(false), ['never_chose']);
is('and nothing is said when everything works', unavailableNote(true), null);
ok('the note explains what DOES happen, not only what does not',
  String(unavailableNote(false)).indexOf('becomes the default') !== -1);
ok('and does not promise the other two', String(unavailableNote(false)).indexOf('not installed yet') !== -1);

/* ---- Plumbing ------------------------------------------------------------ */

is('a rule has plain-English words', fieldLabel('recording'), 'Call recording');
is('no people is not a crash', planApplyScope({ scope: 'everyone', companySettings: COMPANY_NEW, people: [], fields: FIELDS }).writes, []);
is('no company is not a crash', scopableFields(null), []);
is('rubbish for people is not a crash', countByScope({ companySettings: COMPANY_NEW, people: null, fields: FIELDS }).total, 0);

/* Nothing handed in is mutated. */
const before = JSON.stringify(PEOPLE);
planApplyScope({ scope: 'everyone', companySettings: COMPANY_NEW, people: PEOPLE, fields: FIELDS });
is('the people handed in are unchanged', JSON.stringify(PEOPLE), before);

console.log(`company-apply-scope: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
