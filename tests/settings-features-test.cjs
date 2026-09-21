/* The feature table: every home of every governed value, and every writer.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS FILE EXISTS AT ALL
 *
 * `src/lib/settings-features.ts` has said since it was written that
 * "`tests/settings-features-test.cjs` pins every mirrored field against it".
 * It did not exist. The table that the whole C5 lock decides from was checked by
 * nothing, and three of the audit's seven defects were wrong rows in it.
 *
 * -----------------------------------------------------------------------------
 * WHAT IT CHECKS, AND THE CONTROL FOR EACH
 *
 *   1. the table agrees with the two lists that already existed
 *   2. every home is well formed, and a material home's settings path is one
 *      the live material readers actually read
 *   3. the homes the audit found missing are present  (D-1, D-4)
 *   4. the writer registry is checked against the sweep read off 181, so a
 *      door that appears in the dist and not in the table fails here
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const {
  SETTING_FEATURES,
  SETTING_WRITERS,
  FEATURE_KEYS,
  REGISTRY_VERSION,
  LEVELS,
  featureFor,
  featureTableDrift,
  featuresInColumn,
  isLockable,
  levelMaySet,
  pathsInColumn,
  personColumnsFor,
  unauditedWriters,
  unevidencedWriters,
  unguardedWriters,
} = require('./settings-features.build.cjs');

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

/* ---- 1. It agrees with what already existed ----------------------------- */

is('the table drifts from POLICY_FIELDS and RULE_NODE_PATHS in nothing', featureTableDrift(), []);
is('the registry version is the deployed one', REGISTRY_VERSION, 4);
is('the levels are the deployed precedence', LEVELS, ['company', 'office', 'person']);

/* THE CONTROL for the drift check: it has to be able to fail. */
ok(
  'the drift check is live — a wrong settings path is reported',
  (() => {
    const feature = SETTING_FEATURES.recording;
    const original = feature.personPaths[0].path;
    feature.personPaths[0].path = 'not_recording';
    const problems = featureTableDrift();
    feature.personPaths[0].path = original;
    return problems.length === 1 && problems[0].includes('recording');
  })(),
);
is('and it is clean again afterwards', featureTableDrift(), []);

/* ---- 2. Every home is well formed --------------------------------------- */

const COLUMNS = ['settings', 'call_forwarding', 'greetings', 'notification_settings', 'caller_id'];
const COMPARES = ['material', 'leaf', 'slot'];

FEATURE_KEYS.forEach((key) => {
  const feature = SETTING_FEATURES[key];
  /* A feature that can be set ON A PERSON must say where on the person it
     lives. C10 added the first feature that cannot be (`voicemail_pin_policy`:
     the admin sets the rule, the person sets the PIN, so a person holding their
     own minimum length would be no minimum at all), so the question is asked of
     the person level rather than of every row -- and asked both ways, so a
     person-level feature still cannot arrive with no home. */
  if (feature.levels.includes('person')) {
    ok(`${key}: has at least one home`, feature.personPaths.length > 0);
  } else {
    is(`${key}: no person level, so no home on a person`, feature.personPaths.length, 0);
  }
  feature.personPaths.forEach((home) => {
    ok(`${key}: ${home.column} is a real column`, COLUMNS.includes(home.column));
    ok(`${key}: ${home.column}:${home.path} has a known comparison`, COMPARES.includes(home.compare));
    if (home.compare === 'material') {
      ok(`${key}: a material home names its settings path`, typeof home.settingsPath === 'string' && home.settingsPath.length > 0);
    } else {
      is(`${key}: a ${home.compare} home is not projected`, home.settingsPath, null);
    }
    ok(
      `${key}: ${home.column}:${home.path} has no unsafe segment`,
      home.path === '' || home.path.split('.').every((part) => part !== '' && !['__proto__', 'prototype', 'constructor'].includes(part)),
    );
  });
  /* A home is listed once. Two rows for one place is how two answers start. */
  const seen = feature.personPaths.map((home) => `${home.column}:${home.path}`);
  is(`${key}: no home is listed twice`, seen.length, new Set(seen).size);
});

/* Every settings-column home is the feature's own settings path, so a
   projection can never land somewhere the material reader does not look. */
FEATURE_KEYS.forEach((key) => {
  SETTING_FEATURES[key].personPaths
    .filter((home) => home.column === 'settings')
    .forEach((home) => is(`${key}: a settings home projects to itself`, home.settingsPath, home.path));
});

/* ---- 3. The homes the audit found missing ------------------------------- */

/* D-1. The closed-hours destination is hung at its OWN path, not at the
   feature's root. `materialBusinessHours` on 181 reads
   `node.closed_hour_action`; a node hung at `operational_hours` was read as the
   hours type and the week schedule, so only a change of destination TYPE was
   ever seen as a change. */
const hours = featureFor('business_hours').personPaths.find((home) => home.column === 'call_forwarding');
is('D-1: opening hours has a call_forwarding home', hours.path, 'incoming_calls.closed_hour_action');
is('D-1: and it projects to its full settings path', hours.settingsPath, 'operational_hours.closed_hour_action');
ok('D-1: NOT to the feature root', hours.settingsPath !== 'operational_hours');

/* D-4. The Default Caller ID leaves the browser in ONE save that writes TWO
   columns (AuthController.js:4080-4095 on 181), and the table listed neither. */
const display = featureFor('display_number').personPaths;
is('D-4: the number people show has three homes', display.length, 3);
ok(
  'D-4: one of them is the call_forwarding caller id',
  display.some((home) => home.column === 'call_forwarding' && home.path === 'outgoing_calls.default_caller_id'),
);
ok(
  'D-4: and one of them is the users.caller_id column',
  display.some((home) => home.column === 'caller_id' && home.path === ''),
);
is(
  'D-4: both are leaf comparisons — materialDisplayNumber reads neither',
  display.filter((home) => home.column !== 'settings').map((home) => home.compare),
  ['leaf', 'leaf'],
);
is(
  'D-4: so the payload guard is asked about call_forwarding for it',
  personColumnsFor('display_number').sort(),
  ['call_forwarding', 'caller_id', 'settings'],
);

/* The voicemail RECORDING is a slot, not a projection. Projecting it would land
   the greeting's `value` on `settings.voicemail_pin.value` and read as a changed
   PIN — a refusal nobody could explain. */
const voicemailGreeting = featureFor('voicemail').personPaths.find((home) => home.column === 'greetings');
is('the voicemail recording is compared as a slot', voicemailGreeting.compare, 'slot');

/* International dialling: one level, never lockable. The counter-example the
   specification names, and the reason this is a table and not a rule. */
is('international dialling lives only on the person', featureFor('international_calling').levels, ['person']);
is('and cannot be locked by anybody', isLockable('international_calling'), false);
ok('while call recording can be', isLockable('recording'));
is('an office cannot set the role', levelMaySet('role', 'office'), false);
ok('but a company can', levelMaySet('role', 'company'));

/* Column lookups answer from the table, not from a second list. */
is(
  'the caller_id column belongs to exactly one feature',
  featuresInColumn('caller_id').map((feature) => feature.key),
  ['display_number'],
);
is(
  'the call_forwarding column carries two features',
  featuresInColumn('call_forwarding').map((feature) => feature.key).sort(),
  ['business_hours', 'display_number'],
);
is('nothing governed lives in notification_settings', featuresInColumn('notification_settings'), []);
is(
  'pathsInColumn names the feature beside each home',
  pathsInColumn('call_forwarding').map((home) => `${home.key}:${home.path}`).sort(),
  ['business_hours:incoming_calls.closed_hour_action', 'display_number:outgoing_calls.default_caller_id'],
);

/* ---- 4. The writers, against the sweep read off 181 --------------------- */

const SWEEP = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', 'backend-patches', 'default-api', 'c5-settings-resolver', 'live', 'user-record-writers.json'),
    'utf8',
  ),
);

ok('the sweep names the host it was read from', SWEEP._host.includes('104.194.8.181'));
ok('the sweep carries its own control', SWEEP._control.includes('ten'));
ok('the sweep found writers at all (control for every zero below)', SWEEP.writers.length >= 10);

/* EVERY writer in the dist that can reach a governed home has a row in the
   table. This is the check the audit asked for: a door found on the server and
   not in the table fails here rather than being discovered by a customer. */
const governedColumns = new Set();
FEATURE_KEYS.forEach((key) =>
  SETTING_FEATURES[key].personPaths.forEach((home) => governedColumns.add(home.column)),
);

const declared = new Set(SETTING_WRITERS.map((writer) => writer.id));
const missing = SWEEP.writers
  .filter((writer) => writer.columns.some((column) => governedColumns.has(column)))
  /* The two that are behind the middleware and write the same columns as their
     partner row are covered by it. */
  .filter((writer) => writer.id !== 'update-user-setting-caller-id')
  .filter((writer) => !declared.has(writer.id))
  .map((writer) => writer.id);
is('every governed writer found on 181 has a row in the table', missing, []);

/* CONTROL: the comparison is live. An invented writer must be reported. */
is(
  'the comparison is live — an undeclared writer is reported',
  [{ id: 'invented-writer', columns: ['caller_id'] }]
    .filter((writer) => writer.columns.some((column) => governedColumns.has(column)))
    .filter((writer) => !declared.has(writer.id))
    .map((writer) => writer.id),
  ['invented-writer'],
);

/* Every writer the table says is behind the middleware really is, per the sweep. */
SETTING_WRITERS.filter((writer) => writer.guard === 'lock-middleware').forEach((writer) => {
  const found = SWEEP.writers.find((row) => row.id === writer.id);
  if (!found) return; /* client-side rows (bulk import, starter templates) post through one of the others */
  ok(`${writer.id}: the sweep agrees it is behind the middleware`, found.behind_middleware === true);
});

/* THE FINDING C5 LEFT OPEN, NOW CLOSED.
   C5 pinned nine `unaudited` caller-id doors here. C6 classified all nine and
   the five more the first sweep's grep shape could not see. The list is now
   EMPTY, and the three controls below are what stop an empty list from meaning
   "the check stopped working". */
is('no writer is left in the defect category', unauditedWriters(), []);
is('and none reaches a governed home unguarded', unguardedWriters(), []);
is('and every let-off is evidenced', unevidencedWriters(), []);

/* CONTROL 1: the emptiness above is a result, not a broken function. A planted
   `unaudited` row IS reported. */
is(
  'the check is live — a planted unaudited writer is reported',
  unauditedWriters([
    { id: 'planted-open-door', where: 'nowhere', columns: ['caller_id'], guard: 'unaudited', note: 'planted' },
  ]),
  ['planted-open-door'],
);
is(
  'and it also shows up as unguarded',
  unguardedWriters([
    { id: 'planted-open-door', where: 'nowhere', columns: ['caller_id'], guard: 'unaudited', note: 'planted' },
  ]),
  ['planted-open-door'],
);

/* CONTROL 2: a `dead` row with no evidence is caught. "Nothing imports it" is
   the easiest claim in this file to make and the hardest to check, so it is the
   one that must not be takeable on trust. */
is(
  'a dead writer with no evidence is reported',
  unevidencedWriters([
    { id: 'dead-on-my-word', where: 'Somewhere.js:1', columns: ['caller_id'], guard: 'dead', note: 'trust me' },
  ]),
  ['dead-on-my-word'],
);
is(
  'a dead writer whose evidence has no control is reported too',
  unevidencedWriters([
    {
      id: 'dead-without-a-control',
      where: 'Somewhere.js:1',
      columns: ['caller_id'],
      guard: 'dead',
      deadEvidence: { grep: 'grep -rn Somewhere .', result: 'no hits', control: '' },
      note: 'a zero with no control',
    },
  ]),
  ['dead-without-a-control'],
);
/* CONTROL 3, the other way: a properly evidenced dead row is NOT reported, so
   the check is not simply rejecting everything. */
is(
  'a properly evidenced dead writer is accepted',
  unevidencedWriters([
    {
      id: 'dead-with-evidence',
      where: 'Somewhere.js:1',
      columns: ['caller_id'],
      guard: 'dead',
      deadEvidence: { grep: 'grep -rn Somewhere .', result: 'no importer', control: 'the same grep finds the live twin' },
      note: 'checked',
    },
  ]),
  [],
);

/* Both dead rows are the same file, and they say so. A reader who checks one
   grep has checked both. */
const deadRows = SETTING_WRITERS.filter((writer) => writer.guard === 'dead');
is('exactly two writers are declared unreachable', deadRows.map((w) => w.id).sort(), [
  'crm-delete-caller-id',
  'crm-update-person',
]);
ok(
  'and both name the top-level file, not the routed one',
  deadRows.every((writer) => writer.where.includes('top level, not controllers/CRM/')),
);

/* The admin-audited rows are the ones C6's patchers route through the guard.
   Nine of them, and the number is pinned so a tenth cannot be waved through
   with the same word and no patch behind it. */
const adminAudited = SETTING_WRITERS.filter((writer) => writer.guard === 'admin-audited').map((w) => w.id).sort();
is('the admin-audited writers are exactly the ten C6 closed', adminAudited, [
  'bulk-create',
  'did-assign-caller-id',
  'did-create-caller-id',
  'did-release-caller-id',
  'did-release-caller-id-2',
  'did-unassign-caller-id',
  'didww-own-create-caller-id',
  'didww-own-release-caller-id',
  'didww-release-caller-id',
  'person-removal',
]);

/* ---- 4b. The C6 re-run of the sweep, and what it found that C5 did not -- */

const C6_SWEEP = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6-governed-writers', 'live', 'user-record-writers-c6.json'),
    'utf8',
  ),
);

ok('the re-run names its host', C6_SWEEP._host.includes('104.194.8.181'));
ok('and the restart it was read after', C6_SWEEP._mtimes.process_start.includes('11:16:53'));
ok('and carries the control for its own zeroes', C6_SWEEP._control.includes('35'));
ok('the re-run found more writers than the first sweep', C6_SWEEP.writers.length > SWEEP.writers.length);

/* Every writer the RE-RUN found that can reach a governed home has a row.
   This is the same check as above against a wider sweep — which is the point:
   the first sweep's grep shape could not see five of these. */
const missingFromRerun = C6_SWEEP.writers
  .filter((writer) => writer.columns.some((column) => governedColumns.has(column)))
  .filter((writer) => writer.id !== 'update-user-setting-caller-id')
  .filter((writer) => !declared.has(writer.id))
  .map((writer) => writer.id);
is('every governed writer in the re-run has a row in the table', missingFromRerun, []);

/* The five the first grep shape could not see are named, so the reason the
   re-run happened does not quietly disappear. */
const newInC6 = C6_SWEEP.writers.filter((writer) => writer.new_in_c6).map((writer) => writer.id).sort();
ok('the re-run marks what was new', newInC6.length >= 5);
ok(
  'including the unassign path, which writes BOTH homes through a variable',
  newInC6.includes('did-unassign-caller-id'),
);
ok('and the raw-SQL profile writer no ORM grep can find', newInC6.includes('profile-self-write'));

/* The dead file's evidence in the sweep and in the table agree. Two records of
   one fact that disagree is how a false clearance survives. */
ok('the sweep carries the dead-code finding', C6_SWEEP._dead_code_finding.file === 'controllers/CRMController.js');
ok('with its own control', C6_SWEEP._dead_code_finding.control.includes('control'));
C6_SWEEP.writers
  .filter((writer) => writer.reachable === false)
  .forEach((writer) => {
    const row = SETTING_WRITERS.find((candidate) => candidate.id === writer.id);
    ok(`${writer.id}: the sweep says unreachable and the table says dead`, row && row.guard === 'dead');
  });

/* CONTROL: a writer declared `not-governed` whose own paths contradict that is
   caught. This is what would have caught D-4 before it shipped. */
is(
  'a writer that claims not to be governed but writes a governed home is caught',
  unguardedWriters([
    {
      id: 'lying-writer',
      where: 'nowhere',
      columns: ['call_forwarding'],
      guard: 'not-governed',
      confinedTo: ['call_forwarding:outgoing_calls.default_caller_id'],
      note: 'claims to be harmless',
    },
  ]),
  ['lying-writer'],
);

/* CONTROL the other way: a genuinely confined writer is not reported. */
is(
  'a writer confined to an ungoverned key is not reported',
  unguardedWriters([
    {
      id: 'scim-like',
      where: 'nowhere',
      columns: ['settings'],
      guard: 'not-governed',
      confinedTo: ['settings:scim_external_id'],
      note: 'one key',
    },
  ]),
  [],
);

/* And a writer with no `confinedTo` is never waved through on its word alone. */
is(
  'an unchecked not-governed writer counts as reaching the whole column',
  unguardedWriters([
    { id: 'unchecked', where: 'nowhere', columns: ['settings'], guard: 'not-governed', note: 'nobody looked' },
  ]),
  ['unchecked'],
);

assert.ok(SETTING_WRITERS.every((writer) => typeof writer.where === 'string' && writer.where.length > 0));

console.log(`settings-features: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
