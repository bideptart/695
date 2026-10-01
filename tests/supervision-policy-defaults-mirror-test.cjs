/* CA-B6b mirror test. Four copies of "the five CA-B6 fields' safe defaults
 * and enforcement status" have to agree, because they cannot be one file:
 *
 *   frontend    src/lib/supervision-recording-policy.ts        (TypeScript)
 *   default-api backend-patches/default-api/supervision-policy-
 *               defaults/install/services/supervisionPolicyDefaults.js
 *   tenant-api  backend-patches/tenant-api/supervision-policy-save-guard/
 *               install/helpers/supervisionPolicyEnforcement.js
 *   the switch  backend-patches/switch/supervision-policy-defaults/
 *               patch_switch_supervision_policy_defaults.py (SUPERVISION_
 *               POLICY_DEFAULTS, lifted out of the real patched router)
 *
 * A divergence here fails the gate, not a customer's screen. This is the
 * "mirror test" named in the CA-B6b brief and in each package's README.
 *
 * CA-Q24's recording row is checked separately, against the LIVE Python
 * literal (not the frontend, which has no reason to know about a field it
 * never renders) - see section 3 below.
 *
 * Run:  node tests/supervision-policy-defaults-mirror-test.cjs
 */
'use strict';
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');

const root = resolve(__dirname, '..');

let pass = 0;
const failures = [];
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) pass += 1;
  else failures.push(`${name}\n      expected ${e}\n      actual   ${a}`);
};
const ok = (name, cond, detail) => {
  if (cond) pass += 1;
  else failures.push(`${name}${detail ? `  ${detail}` : ''}`);
};

/* ---- 1 · the frontend, bundled fresh, never read from a checked-in build - */
const scratch = mkdtempSync(join(tmpdir(), 'supervision-mirror-'));
let FIELD_ENFORCEMENT;
let FIELD_DEFAULTS;
try {
  const bundle = join(scratch, 'supervision-recording-policy.cjs');
  const built = spawnSync(
    join(root, 'node_modules/.bin/esbuild'),
    ['src/lib/supervision-recording-policy.ts', '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${bundle}`],
    { cwd: root, encoding: 'utf8' },
  );
  if (built.status !== 0) throw new Error(`esbuild failed: ${built.stderr || built.stdout}`);
  ({ FIELD_ENFORCEMENT, FIELD_DEFAULTS } = require(bundle));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

/* ---- 2 · default-api, tenant-api and the switch's own copies ------------- */
const defaultApi = require(join(root, 'backend-patches/default-api/supervision-policy-defaults/install/services/supervisionPolicyDefaults.js'));
const tenantApi = require(join(root, 'backend-patches/tenant-api/supervision-policy-save-guard/install/helpers/supervisionPolicyEnforcement.js'));

const pythonPrint = spawnSync('python3',
  [join(root, 'backend-patches/switch/supervision-policy-defaults/tools/print_defaults.py')],
  { encoding: 'utf8' });
if (pythonPrint.status !== 0) {
  console.error('could not lift the python defaults:', pythonPrint.stderr || pythonPrint.stdout);
  process.exit(1);
}
const switchDefaults = JSON.parse(pythonPrint.stdout);

const FIVE = ['barge_announce', 'recording_direction', 'recording_pause_allowed', 'recording_on_conference', 'external_transfer_scope'];

/* ---- 3 · the five CA-B6 fields: all four copies agree --------------------- */
FIVE.forEach((field) => {
  is(`default: frontend vs default-api  (${field})`, FIELD_DEFAULTS[field], defaultApi.DEFAULTS_BY_FIELD[field]);
  is(`default: frontend vs switch       (${field})`, FIELD_DEFAULTS[field], switchDefaults[field]);
  is(`enforcement: frontend vs default-api (${field})`,
    FIELD_ENFORCEMENT[field].status, defaultApi.ENFORCEMENT_BY_FIELD[field]);
  is(`enforcement: frontend vs tenant-api   (${field})`,
    FIELD_ENFORCEMENT[field].status, tenantApi.ENFORCEMENT_BY_FIELD[field]);
});

/* ---- 4 · every CA-B6 field ships "none" everywhere - the whole point ----- */
FIVE.forEach((field) => {
  is(`still "none" everywhere (${field}) - frontend`, FIELD_ENFORCEMENT[field].status, 'none');
  is(`still "none" everywhere (${field}) - default-api`, defaultApi.ENFORCEMENT_BY_FIELD[field], 'none');
  is(`still "none" everywhere (${field}) - tenant-api`, tenantApi.ENFORCEMENT_BY_FIELD[field], 'none');
});

/* ---- 5 · CA-Q24: the ONE non-CA-B6 row, checked against the LIVE literal - */
{
  is('recording default: default-api registry vs "off"', defaultApi.DEFAULTS_BY_FIELD.recording, 'off');
  is('recording default: tenant-api registry status is "live" (never refused)', tenantApi.ENFORCEMENT_BY_FIELD.recording, 'live');
  is('recording default: default-api registry enforcement is "live"', defaultApi.ENFORCEMENT_BY_FIELD.recording, 'live');

  const liveRouter = readFileSync(join(root, 'backend-patches/switch/supervision-policy-defaults/live/dialplan_service.py'), 'utf8');
  ok('recording default: the live DEFAULT_RECORDING_MODE constant is "off"',
    liveRouter.includes('DEFAULT_RECORDING_MODE = "off"'));
  ok('recording default: the live effective_recording_policy fallback literal is "off"',
    liveRouter.includes('mode = _recording_mode(node) if node is not None else "off"'));
  /* CONTROL for the two checks above: a value that is NOT in the file must
     not be found, proving these are real string matches and not vacuous. */
  ok('CONTROL: an invented literal is NOT found in the live router',
    !liveRouter.includes('DEFAULT_RECORDING_MODE = "on-by-default-for-a-control-that-must-fail"'));

  /* CA-Q24 also asks: `recording` must NOT be in FILL_DEFAULT_FIELDS (no
     behaviour change to the switch's own recording resolution). */
  ok('recording is excluded from default-api\'s FILL_DEFAULT_FIELDS (no behaviour change)',
    !defaultApi.FILL_DEFAULT_FIELDS.has('recording'));
}

/* ---- 6 · CONTROL: a field that is NOT one of the six must be absent ------ */
ok('CONTROL: an invented field name is absent from every registry',
  FIELD_ENFORCEMENT.totally_invented_field_xyz === undefined &&
  defaultApi.ENFORCEMENT_BY_FIELD.totally_invented_field_xyz === undefined &&
  tenantApi.ENFORCEMENT_BY_FIELD.totally_invented_field_xyz === undefined &&
  switchDefaults.totally_invented_field_xyz === undefined);

console.log('');
console.log('================================================================');
console.log(`checks: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  failures.forEach((f) => console.log('FAIL ' + f));
  process.exit(1);
}
console.log('ALL PASS');
process.exit(0);
