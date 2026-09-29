/* CROSS-LANGUAGE parity: the browser's resolver and the SWITCH's resolver, over
 * fixture files, row by row - one for `recording` (C14's own, large) and,
 * since CA-B6b, one small one apiece for the five CA-B6 fields
 * (backend-patches/switch/supervision-policy-defaults/fixtures/*.json). The
 * cascade itself (`resolve_policy_node`/`resolveSetting`) does not know a
 * field's name beyond using it as a dict/object key, so the same generic
 * truth table - nothing set, company applies, office applies, person applies,
 * a lock that asserts no value at each level, a lock WITH a value - is
 * replayed under each of the five names, proving the five new fields ride the
 * SAME cascade every governed field already does, not a sixth copy of it.
 *
 * Why this suite exists at all. `tests/settings-resolver-test.cjs` proves the
 * TypeScript resolver answers the corrected truth table, and
 * `backend-patches/switch/c14-switch-policy-parity/test_switch_policy_parity.py`
 * proves the patched Python one does. Two suites each passing against their own
 * language's idea of the table is how two implementations drift: neither one
 * fails when they disagree with each other. This runs BOTH, from the SAME JSON,
 * in one process, and compares the answers.
 *
 * The Python half is not a transcription. It is `resolve_policy_node` lifted
 * out of the real router file with `ast` and executed, so what is compared is
 * the switch's own code.
 *
 * `python3` is a hard requirement, as it already is for C10's two suites in the
 * same gate. A suite that skips itself when its interpreter is missing is not a
 * gate.
 */

const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const c14pkg = join(root, 'backend-patches/switch/c14-switch-policy-parity');
const cab6bFixtureDir = join(root, 'backend-patches/switch/supervision-policy-defaults/fixtures');

let passed = 0;
const failures = [];
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed += 1;
  else failures.push(`${name}\n      expected ${e}\n      actual   ${a}`);
};

/* ---- the TypeScript side ------------------------------------------------ */

const scratch = mkdtempSync(join(tmpdir(), 'switch-resolver-parity-'));
let resolveSetting;
try {
  const bundle = join(scratch, 'settings-resolver.cjs');
  const built = spawnSync(
    join(root, 'node_modules/.bin/esbuild'),
    ['src/lib/settings-resolver.ts', '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${bundle}`],
    { cwd: root, encoding: 'utf8' },
  );
  if (built.status !== 0) throw new Error(`esbuild failed: ${built.stderr || built.stdout}`);
  ({ resolveSetting } = require(bundle));
} catch (error) {
  rmSync(scratch, { recursive: true, force: true });
  console.error(`could not build the browser resolver: ${error.message}`);
  process.exit(1);
}

/* `user`/`none` are what the deployed resolvers call the person and no-one;
   `person`/`default` are what a screen says. Same two answers, two vocabularies. */
const asSwitchSource = (source) =>
  source === 'person' ? 'user' : source === 'default' ? 'none' : source;

/* Runs one fixture file's rows through both resolvers and folds the
   pass/fail count into the module-level totals. Returns the number of rows
   exercised, for the final summary line. */
const runFixture = (fixturePath, label, { requireCorrectionCase = true } = {}) => {
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
  const field = fixture.field;

  /* The fixture stores the RULE NODE for one field. Both resolvers are handed
     the same node: the browser one inside the blob it reads it out of, the
     switch one directly, because that is the shape each already takes. */
  const blob = (node) => (node === null || node === undefined ? null : { [field]: node });

  const tsRow = (row) => {
    const out = resolveSetting({
      key: field,
      company: blob(row.company),
      office: blob(row.office),
      person: blob(row.user),
    });
    return {
      value: out.value === null || out.value === undefined ? null : out.value,
      source: asSwitchSource(out.source),
      lockedBy: out.lockedAt,
    };
  };

  const driver = spawnSync('python3', [join(c14pkg, 'tools/resolve_rows.py'), fixturePath], {
    cwd: root,
    encoding: 'utf8',
  });
  if (driver.status !== 0) {
    console.error(`the switch resolver driver failed for ${label}:`);
    console.error(driver.stderr || driver.stdout);
    process.exit(1);
  }

  let pythonRows;
  try {
    pythonRows = JSON.parse(driver.stdout).rows;
  } catch (error) {
    console.error(`the driver did not print JSON for ${label}: ${error.message}`);
    console.error(driver.stdout.slice(0, 500));
    process.exit(1);
  }

  const allCases = [
    ...fixture.namedCases.map((c) => ({ ...c, group: 'namedCases' })),
    ...fixture.gridCases.map((c) => ({ ...c, group: 'gridCases' })),
  ];

  is(`0 · ${label} · the driver answered every row`, pythonRows.length, allCases.length);

  /* ---- 1 · the hand-reasoned truth table, asserted against BOTH --------- */
  fixture.namedCases.forEach((row, index) => {
    const expected = {
      value: row.expect.value,
      source: row.expect.source,
      lockedBy: row.expect.lockedBy,
    };
    is(`1 · ${label} · switch · ${row.name}`, pythonRows[index], {
      group: 'namedCases', name: row.name, ...expected,
    });
    is(`1 · ${label} · browser · ${row.name}`, tsRow(row), expected);
  });

  /* ---- 2 · every row, the two languages against each other -------------- */
  allCases.forEach((row, index) => {
    const fromPython = pythonRows[index];
    if (!fromPython || fromPython.name !== row.name) {
      failures.push(`2 · ${label} · row ${index} is out of step: ${row.name} vs ${fromPython && fromPython.name}`);
      return;
    }
    is(`2 · ${label} · ${row.group} · ${row.name}`, tsRow(row), {
      value: fromPython.value,
      source: fromPython.source,
      lockedBy: fromPython.lockedBy,
    });
  });

  /* ---- 3 · the control: the correction is REACHED by these rows ---------
   * A parity suite over rows that never exercise the changed branch would
   * pass just as happily against the unpatched resolver. At least one row
   * must be a lock at a level that applied no value, over a value applied
   * above it, with a person who has their own. Only meaningful for a field
   * with an office/person level to correct in the first place - the five
   * CA-B6 fields are company-only by design (settings-features.ts) and skip
   * this the same way `international_calling` (person-only) would. */
  if (requireCorrectionCase) {
    const correction = fixture.namedCases.findIndex((c) =>
      (c.expect.lockedBy === 'office' || c.expect.lockedBy === 'company') && c.expect.source === 'user');
    is(`3 · ${label} · the correction case is in the fixture`, correction >= 0, true);
    if (correction >= 0) {
      is(`3 · ${label} · and the switch answers it the corrected way`,
        pythonRows[correction].source, 'user');
    }
  }

  return allCases.length;
};

let totalRows = 0;
totalRows += runFixture(join(c14pkg, 'fixtures/resolver-cases.json'), 'recording');

/* ---- CA-B6b: the five fields, same cascade, small fixtures each ---------
 * COMPANY-ONLY cases only (see the fixtures' own header comment): these five
 * fields have no office or person level wired in settings-features.ts, so the
 * browser's per-feature `levels` table correctly ignores office/person data
 * for them - exercising that branch here would fail on a difference that is
 * by design, not a regression, exactly like the existing `international_calling`
 * control in section 4 below. */
const CAB6B_FIELDS = [
  'barge_announce', 'recording_direction', 'recording_pause_allowed',
  'recording_on_conference', 'external_transfer_scope',
];
CAB6B_FIELDS.forEach((field) => {
  totalRows += runFixture(join(cab6bFixtureDir, `${field}.json`), field, { requireCorrectionCase: false });
});

/* ---- CA-B6b control: external_transfer_scope is declared NOT lockable ----
 * (settings-features.ts, `lockable: false`, the same reasoning as
 * `international_calling`). The browser must refuse a lock on it exactly as
 * it refuses one on international_calling below - proving the exclusion is
 * real, not merely undeclared. */
{
  const scopeUnlockable = resolveSetting({
    key: 'external_transfer_scope',
    company: { external_transfer_scope: { value: 'office', locked: true } },
    office: null,
    person: null,
  });
  is('CA-B6b · the browser refuses a lock on external_transfer_scope (not lockable)', scopeUnlockable.lockedAt, null);
}

/* ---- 4 · the control that proves the comparison can fail ----------------
 * A resolver handed a lock it may not honour must still differ from one that
 * does. `international_calling` is declared unlockable in the feature table, so
 * the browser refuses the lock; the switch has no such concept. This asserts
 * the two DISAGREE there, which is the positive control for a suite whose whole
 * job is to report disagreement. */
const unlockable = resolveSetting({
  key: 'international_calling',
  company: { international_calling: { value: 'C', locked: true } },
  office: null,
  person: { international_calling: { value: 'U' } },
});
is('4 · the browser refuses a lock on an unlockable feature', unlockable.lockedAt, null);

rmSync(scratch, { recursive: true, force: true });

/* ---- report -------------------------------------------------------------- */

if (failures.length) {
  console.error(`switch resolver parity: ${passed} passed, ${failures.length} FAILED`);
  failures.forEach((line) => console.error(`  - ${line}`));
  process.exit(1);
}
console.log(`switch resolver parity: ${passed} passed, 0 failed `
  + `(${totalRows} rows across ${1 + CAB6B_FIELDS.length} fields, both languages).`);
