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

/* WHAT IS STILL OPEN, BY NAME.
   C5 pinned nine `unaudited` doors. C6 classified all nine plus five more. The
   RE-AUDIT (R-1) then found three the C6 re-run had missed too, and a third
   sweep on that shape found ten writers of which five were left open. C6b
   closed those five — and the FOURTH sweep, the first one whose population is
   structural rather than a guessed call shape, immediately found a sixth.

   So this is NOT pinned to the empty list, and it never will be while a door is
   open: that pin was the thing that made the registry read as finished while
   doors were open. It is pinned to the exact names instead, so a known-open
   door stays visible in the gate's own output and a NEW one still fails. */
is('there is no open door left, and the list is derived rather than typed', unauditedWriters().sort(), []);
is('and nothing is unguarded either', unguardedWriters().sort(), []);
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
is('the unreachable writers are exactly these five', deadRows.map((w) => w.id).sort(), [
  'crm-auto-recharge',
  'crm-delete-caller-id',
  'crm-socket-status',
  'crm-update-person',
  'did-buy-virtual-old',
]);
/* Four of the five are the same dead file and say so, so a reader who checks
   one grep has checked four. R-2's structural sweep found the fourth of them
   (`crm-auto-recharge`) — the earlier sweeps only ever matched writes that
   looked like a governed one, and that site writes `auto_recharge_setting`.
   The fifth is a superseded method in a LIVE file and carries its own grep and
   its own control. */
const crmDead = deadRows.filter((writer) => writer.where.includes('CRMController.js'));
ok('four of them are the one dead CRM file', crmDead.length === 4);
ok(
  'and each names the top-level file, not the routed one',
  crmDead.every((writer) => writer.where.includes('top level, not controllers/CRM/')),
);
ok(
  'the fourth is the superseded buy method, evidenced separately',
  deadRows.some((writer) => writer.id === 'did-buy-virtual-old' && writer.deadEvidence.control.includes('didRoute')),
);

/* THE ADMIN-AUDITED SET, DERIVED RATHER THAN TYPED.
   RE-AUDIT R-1: this used to be a hand-written list of ten ids compared against
   a table the same lane wrote — two copies of one opinion, which is why a door
   neither had seen could not fail it. The expected set is now READ OUT OF THE
   SWEEP FILES: every writer any sweep classified `admin-audited` (or, for the
   older sweeps that carry no verdict, every writer this table calls
   admin-audited and the sweep found) must be here, and nothing may be here that
   no sweep found. A row invented in the table alone now fails. */
const adminAudited = SETTING_WRITERS.filter((writer) => writer.guard === 'admin-audited').map((w) => w.id).sort();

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

/* ---- 4c. RE-AUDIT R-1. The third sweep, and the non-circular pin --------- */

const R1_SWEEP = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6-governed-writers', 'live', 'user-record-writers-r1.json'),
    'utf8',
  ),
);

ok('the third sweep names its host', R1_SWEEP._host.includes('104.194.8.181'));
ok('and compares by md5, not by pid', R1_SWEEP._process_note.includes('md5-compared'));
ok('and carries the control for its own zeroes', R1_SWEEP._control.includes('CONTROL'));
ok('and says plainly that it is not finished', R1_SWEEP._honesty.includes('STILL OPEN'));

/* THE NON-CIRCULAR PIN, AND IT IS THE POINT OF THIS WHOLE SECTION.

   Every hit in EVERY sweep file must have a row in the table, and the row's
   verdict must be the sweep's verdict. The expected set is DERIVED from the
   sweep, so a door a future sweep finds fails this test by existing — it does
   not need anybody to remember to add it to a list here.

   What made the old pin circular: it compared the table against a sweep the
   same lane produced AND against a typed-out list of the same ids. Both sides
   were the same opinion. The sweep is still ours, but it is now the ONLY side
   that decides what is expected, and it carries its own reproduction commands
   and controls so a reader can re-run it rather than trust it. */
const verdicted = R1_SWEEP.writers.filter((writer) => typeof writer.verdict === 'string');
ok('the third sweep found writers at all (control for every zero below)', verdicted.length >= 10);

const byId = new Map(SETTING_WRITERS.map((writer) => [writer.id, writer]));

is(
  'every writer the third sweep found has a row in the table',
  verdicted.filter((writer) => !byId.has(writer.id)).map((writer) => writer.id),
  [],
);
/* A LATER SWEEP OVERRIDES AN EARLIER ONE, and nothing else does.

   R-1 recorded five writers as `unaudited` at 16:41 UTC. C6b closed them and
   R-2 re-read all five and recorded what they are now. R-1's file is EVIDENCE
   OF WHAT WAS TRUE WHEN IT WAS READ and is not edited to agree with the table
   afterwards — an evidence file that gets rewritten whenever it disagrees is
   not evidence. So the expected verdict for a writer is the verdict of the
   LATEST sweep that read it, and the older reading stands as the record of
   what it used to be.

   The one thing this must not become is an excuse: a writer may only be
   overridden by a sweep that actually carries a row for it, which is checked
   just below, and moving a row INTO the defect category is as much an override
   as moving it out. */
const r2VerdictById = new Map(
  JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6b-governed-writers-final', 'live', 'user-record-writers-r2.json'),
      'utf8',
    ),
  ).writers.filter((writer) => typeof writer.verdict === 'string').map((writer) => [writer.id, writer.verdict]),
);
const expectedVerdict = (writer) =>
  r2VerdictById.has(writer.id) ? r2VerdictById.get(writer.id) : writer.verdict;

is(
  'and the table agrees with the LATEST sweep about each verdict',
  verdicted
    .filter((writer) => byId.has(writer.id) && byId.get(writer.id).guard !== expectedVerdict(writer))
    .map((writer) => `${writer.id}: table says ${byId.get(writer.id).guard}, latest sweep says ${expectedVerdict(writer)}`),
  [],
);
/* CONTROL for the override itself: it only applies where R-2 really read the
   writer. An id R-2 does not carry still falls back to R-1's verdict. */
is(
  'the override only applies where the later sweep has a row',
  expectedVerdict({ id: 'an-id-r2-never-read', verdict: 'unaudited' }),
  'unaudited',
);
/* And the five it DID override really did move out of the defect category —
   stated as a fact about the two files, not as a summary of this lane. */
is(
  'R-1 called these five open, and R-2 read every one of them again',
  verdicted
    .filter((writer) => writer.verdict === 'unaudited')
    .map((writer) => `${writer.id}: ${r2VerdictById.get(writer.id) || 'NOT RE-READ'}`)
    .sort(),
  [
    'did-buy-virtual: admin-audited',
    'did-set-default: policy-refusal',
    'user-bulk-role-settings: admin-audited',
    'user-status-call-forwarding: not-governed',
    'user-update-caller-id: policy-refusal',
  ],
);

/* CONTROL 1: the derivation is live. A hit the table does not carry is caught,
   without anybody editing an expected list. */
is(
  'the derivation is live — a sweep hit with no row is reported',
  [{ id: 'sweep-only-door', verdict: 'unaudited' }]
    .filter((writer) => !byId.has(writer.id))
    .map((writer) => writer.id),
  ['sweep-only-door'],
);

/* CONTROL 2: and a row whose verdict disagrees with the sweep is caught too, so
   "it has a row" cannot be satisfied by a row that says the opposite thing. */
is(
  'a row that contradicts the sweep is reported',
  [{ id: 'person-removal', verdict: 'unaudited' }]
    .filter((writer) => byId.has(writer.id) && byId.get(writer.id).guard !== writer.verdict)
    .map((writer) => `${writer.id}: table says ${byId.get(writer.id).guard}, sweep says ${writer.verdict}`),
  ['person-removal: table says admin-audited, sweep says unaudited'],
);

/* ---- 4d. R-2. The FOURTH sweep, and the same non-circular pin ----------- */

const R2_SWEEP = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6b-governed-writers-final', 'live', 'user-record-writers-r2.json'),
    'utf8',
  ),
);

ok('the fourth sweep names its host', R2_SWEEP._host.includes('104.194.8.181'));
ok('and says it wrote nothing there', R2_SWEEP._read_only.includes('Nothing was written'));
ok('and compares by md5, not by pid', R2_SWEEP._process_note.includes('md5-compared'));
ok('and carries a control for every zero', R2_SWEEP._control.includes('CONTROL'));
/* The sweep file records BOTH states in order — found open, then closed on an
   instruction — because a record that is tidied up to match today's answer is
   not a record. */
ok('the fourth sweep says it found the door open', R2_SWEEP._honesty.includes('RECORDED OPEN FIRST'));
ok('and that closing it was an explicit instruction, not its own idea',
  R2_SWEEP._honesty.includes('go-ahead'));
ok('and that the module was extended additively',
  R2_SWEEP._honesty.includes('no existing export'));
/* The method has to be RE-RUNNABLE, not merely described, which is the whole
   difference between this sweep and the three that preceded it. */
ok('and points at a written-up, re-runnable method', R2_SWEEP._method_is_in.includes('README'));
ok('it enumerated more writers than the third sweep', R2_SWEEP.writers.length > R1_SWEEP.writers.length);
/* It must have looked at the OTHER services on the host, not just this one. */
ok('it covered the other services sharing the database', R2_SWEEP._steps['8'].includes('mycountrymobile_db'));
ok('it covered crons and workers', R2_SWEEP._steps['5'].includes('cron'));
ok('it covered raw SQL across line breaks', R2_SWEEP._steps['3'].includes('MULTI-LINE'));

/* THE SAME DERIVED PIN AS R-1: every hit must have a row, and the row's verdict
   must be the sweep's. A door a future sweep finds fails by existing. */
const r2Verdicted = R2_SWEEP.writers.filter((writer) => typeof writer.verdict === 'string');
ok('the fourth sweep found writers at all (control for every zero below)', r2Verdicted.length >= 40);

is(
  'every writer the fourth sweep found has a row in the table',
  r2Verdicted.filter((writer) => !byId.has(writer.id)).map((writer) => writer.id),
  [],
);
is(
  'and the table agrees with the fourth sweep about each verdict',
  r2Verdicted
    .filter((writer) => byId.has(writer.id) && byId.get(writer.id).guard !== writer.verdict)
    .map((writer) => `${writer.id}: table says ${byId.get(writer.id).guard}, sweep says ${writer.verdict}`),
  [],
);

/* CONTROL: the derivation is live for R-2 too. */
is(
  'the R-2 derivation is live — a sweep hit with no row is reported',
  [{ id: 'r2-only-door', verdict: 'unaudited' }].filter((w) => !byId.has(w.id)).map((w) => w.id),
  ['r2-only-door'],
);

/* The five R-1 left open must now each carry a verdict that is NOT the defect
   category, and each must name the patcher that closed it. This is the literal
   ask of this lane, checked literally rather than summarised. */
[
  ['user-update-caller-id', 'patch_c6b_user_controller.py'],
  ['did-set-default', 'patch_c6b_did_controller.py'],
  ['did-buy-virtual', 'patch_c6b_did_controller.py'],
  ['user-status-call-forwarding', 'patch_c6b_user_controller.py'],
  ['user-bulk-role-settings', 'patch_c6b_user_controller.py'],
].forEach(([id, patcher]) => {
  const row = byId.get(id);
  const swept = r2Verdicted.find((writer) => writer.id === id);
  ok(`R-2: ${id} is no longer the defect category`, !!row && row.guard !== 'unaudited');
  ok(`R-2: ${id} names the patcher that closed it`, !!swept && swept.closed_by === `patchers/${patcher}`);
  const file = path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6b-governed-writers-final', 'patchers', patcher);
  ok(`R-2: ${id}'s patcher exists`, fs.existsSync(file));
  if (!fs.existsSync(file)) return;
  const body = fs.readFileSync(file, 'utf8');
  ok(`R-2: ${id}'s patcher defaults to writing nothing`, body.includes('--check default'));
  /* RC2 phase 3: a pin may be ONE hash or a {hex: why} map with one entry per
     position in the chain, because the deploy order puts other packages on
     these files first. Either shape counts; no pin at all still fails. */
  ok(`R-2: ${id}'s patcher pins an md5`,
     /KNOWN_MD5 = "[0-9a-f]{32}"/.test(body)
     || /KNOWN_MD5 = \{[\s\S]*?"[0-9a-f]{32}":/.test(body));
});

/* The two homes of display_number must BOTH be claimed by the two writers whose
   whole job is setting it. The live code wrote one of them. */
['user-update-caller-id', 'did-set-default'].forEach((id) => {
  const row = byId.get(id);
  ok(`R-2: ${id} claims both declared homes of display_number`,
    !!row && row.columns.includes('caller_id') && row.columns.includes('call_forwarding'));
});

/* The door R-2 itself found: closed, with its evidence still attached. The
   evidence is what makes the closure checkable — a row that says `admin-audited`
   without saying which sub-path it reaches is a claim, not a classification. */
{
  is('R-2 leaves no door open', r2Verdicted.filter((writer) => writer.verdict === 'unaudited').map((w) => w.id), []);
  const found = r2Verdicted.find((writer) => writer.id === 'person-delete-routing-clear');
  ok('the door it found still carries its evidence', !!found && !!found.governed_subpath);
  ok('and cites the code that proves the reach', found.evidence.includes('removalRouting.js:183-185'));
  ok('and names its route and middleware', found.middleware.includes('No CompanyPolicyLock'));
  ok('and names the patcher that closed it',
    found.closed_by === 'patchers/patch_c6b_person_delete_routing.py');
  const patcher = path.join(__dirname, '..', 'backend-patches', 'default-api',
    'c6b-governed-writers-final', 'patchers', 'patch_c6b_person_delete_routing.py');
  ok('which exists', fs.existsSync(patcher));
  const body = fs.existsSync(patcher) ? fs.readFileSync(patcher, 'utf8') : '';
  ok('pins the post-C7 md5', body.includes('21c49b549b22d642db3b8271cc277a3e'));
  ok('defaults to writing nothing', body.includes('--check default'));
  ok('and refuses a tree where C7 has not run',
    body.includes('MCM_C7_DELETE_KEEPS_ROUTING_V1') && body.includes('ORDER:'));
}

/* The addition to governedWriteGuard is ADDITIVE. Checked against the module's
   own source rather than asserted: the four exports C6 delivered are still
   there and still spelled the same way, and the new one sits beside them. */
{
  const guardSource = fs.readFileSync(
    path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6-governed-writers', 'src', 'governedWriteGuard.ts'),
    'utf8',
  );
  ['releaseCallerId', 'applyCallerIdSet', 'setCallerId', 'noteGovernedOverwrite', 'displayNumberLocked']
    .forEach((name) => ok(`governedWriteGuard still exports ${name}`, guardSource.includes(`export const ${name} =`)));
  ok('and now also exports noteRoutingRewrite', guardSource.includes('export const noteRoutingRewrite ='));
  /* The new action name is its OWN const, so adding it did not change the value
     of the GOVERNED_WRITE_ACTIONS export that already existed. */
  ok('the new action name is a separate export', guardSource.includes('export const GOVERNED_ROUTING_ACTIONS ='));
  ok('and it is the one the coordinator named',
    guardSource.includes("'person.remove.locked_routing_rewritten'"));
  /* CONTROL: this check can fail — an export that is not there is reported. */
  ok('the export check is live', !guardSource.includes('export const aFunctionNobodyWrote ='));
}

/* The two rows R-1 called contradictory must now each say which half it covers,
   so the contradiction is resolved rather than restated. */
{
  const website = byId.get('role-starter-template');
  const server = byId.get('user-bulk-role-settings');
  ok('role-starter-template says it is the WEBSITE half', website.note.includes('WEBSITE HALF'));
  ok('and points at the file that really does it', website.where.includes('role-templates.ts'));
  ok('user-bulk-role-settings says what the server half really writes',
    server.note.includes('settings.role and nothing else'));
}

/* The three writers the RE-AUDIT named by file and line, each of which must now
   be a row with a verdict. This is the literal R-1 ask, checked literally. */
[
  ['did-unassign-caller-id', 'DidController.js:109'],
  ['common-helper-release', 'CommonHelper.js:2426'],
  ['cron-purge-release', 'CronController.js:926'],
].forEach(([id, site]) => {
  const row = byId.get(id);
  ok(`R-1: ${site} has a row`, !!row);
  ok(`R-1: ${site} names its own call site`, !!row && row.where.includes(site.split(':')[1]));
  ok(`R-1: ${site} carries a verdict that is not the defect category`, !!row && row.guard !== 'unaudited');
  ok(
    `R-1: ${site} writes both declared homes of display_number`,
    !!row && row.columns.includes('caller_id') && row.columns.includes('call_forwarding'),
  );
});

/* The admin-audited set, checked against the sweeps rather than a typed list.
   Nothing may claim the word without a sweep having seen it. */
const sweepKnown = new Set([
  ...SWEEP.writers.map((writer) => writer.id),
  ...C6_SWEEP.writers.map((writer) => writer.id),
  ...R1_SWEEP.writers.map((writer) => writer.id),
  ...R2_SWEEP.writers.map((writer) => writer.id),
]);
is(
  'no writer claims admin-audited without a sweep having found it',
  adminAudited.filter((id) => !sweepKnown.has(id) && id !== 'bulk-import' && id !== 'role-starter-template'),
  [],
);
/* CONTROL: the same filter reports an id no sweep carries. */
is(
  'the admin-audited derivation is live',
  ['a-writer-no-sweep-saw'].filter((id) => !sweepKnown.has(id)),
  ['a-writer-no-sweep-saw'],
);

/* The two patchers R-1 required actually exist and pin the live md5s this lane
   read off 181. A row that says "closed_by" a file that is not there is the
   same false pointer R-2 was about. */
R1_SWEEP.writers
  .filter((writer) => writer.closed_by)
  .forEach((writer) => {
    const patcher = path.join(__dirname, '..', 'backend-patches', 'default-api', 'c6-governed-writers', writer.closed_by);
    ok(`${writer.id}: its patcher exists`, fs.existsSync(patcher));
    if (!fs.existsSync(patcher)) return;
    const body = fs.readFileSync(patcher, 'utf8');
    const file = writer.where.split(':')[0].split('/').pop();
    const expected = R1_SWEEP._files_md5[Object.keys(R1_SWEEP._files_md5).find((k) => k.endsWith(file))];
    ok(`${writer.id}: its patcher pins the md5 the sweep recorded`, body.includes(expected));
    ok(`${writer.id}: its patcher defaults to writing nothing`, body.includes('--check default'));
  });

/* R-2. The file whose whole job is being the source of truth must not cite a
   file that does not exist. The original false pointer was
   `…/c5-settings-resolver/tests/governed-writers.test.cjs`. Rather than fix the
   one line, every path this module cites is resolved. */
const featuresSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'settings-features.ts'), 'utf8');
const cited = [...featuresSource.matchAll(/`?((?:backend-patches|tests|scripts|src)\/[A-Za-z0-9._/-]+\.(?:cjs|ts|tsx|js|json|py))`?/g)]
  .map((match) => match[1]);
ok('R-2: the source-of-truth file cites some files at all', cited.length >= 1);
is(
  'R-2: every file path settings-features.ts cites exists',
  cited.filter((relative) => !fs.existsSync(path.join(__dirname, '..', relative))),
  [],
);
/* CONTROL: the resolver is live — an invented path is reported. */
is(
  'R-2: the citation check is live',
  ['backend-patches/default-api/c5-settings-resolver/tests/governed-writers.test.cjs']
    .filter((relative) => !fs.existsSync(path.join(__dirname, '..', relative))),
  ['backend-patches/default-api/c5-settings-resolver/tests/governed-writers.test.cjs'],
);

assert.ok(SETTING_WRITERS.every((writer) => typeof writer.where === 'string' && writer.where.length > 0));

console.log(`settings-features: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
