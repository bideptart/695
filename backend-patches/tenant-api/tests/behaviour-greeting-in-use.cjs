/* Does the guard actually guard? Run the PATCHED repository and see.
 *
 * Text assertions prove a patch was written. These prove it works: the patched
 * function is loaded and called, with stub siblings standing in for the tenant
 * database, and the four outcomes that matter are exercised for real.
 *
 *   in use, no acknowledgement -> 409, naming what plays it
 *   in use, confirm_in_use     -> proceeds
 *   not in use                 -> proceeds
 *   the scan itself fails      -> PROCEEDS, and logs, and never reports clean
 *
 * The last one is the one worth arguing about and so it is the one tested
 * hardest. Failing closed would let one bad query make every recording in a
 * company undeletable -- a worse outage than the bug. But it must never be
 * mistaken for a clean bill of health.
 *
 * Usage: node behaviour-greeting-in-use.cjs <fixture-dir>
 */

const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node behaviour-greeting-in-use.cjs <fixture-dir>');
  process.exit(2);
}

const repo = require(path.join(dir, 'repositories', 'IvrFilesRepository.js')).IvrFilesRepository;
const db = require(path.join(dir, 'config', 'database.js'));
const ivrs = require(path.join(dir, 'models', 'IvrModel.js'));
const files = require(path.join(dir, 'models', 'IvrFilesModel.js'));

let passed = 0;
let failed = 0;

const ok = (name, condition) => {
  if (condition) { passed += 1; }
  else { failed += 1; console.error(`FAIL ${name}`); }
};

const IN_USE_FILE = 'f873dd6c-d676-425d-9309-ec6501e6ad88.mp3';
const UNUSED_FILE = 'aaaaaaaa-0000-0000-0000-000000000000.mp3';

/* The library: two rows, one referenced by a menu and one not. */
files.setRows({
  'g-in-use': { uuid: 'g-in-use', filename: IN_USE_FILE },
  'g-free': { uuid: 'g-free', filename: UNUSED_FILE },
});

/* The real shape of the fault found on 181: IVR "akash" sends key 1 at a
   recording. `ivr_option` is tested as an ARRAY here and as a JSON STRING
   further down, because both shapes are in the data. */
const AKASH = {
  name: 'akash',
  ivr_option: [
    { key: '1', type: 'GREETING', value: IN_USE_FILE },
    { key: '2', type: 'DEPARTMENT', value: 'dept-1' },
  ],
  greeting_short: null,
  invalid_sound: null,
  no_input_sound: null,
  exit_sound: null,
};

const capture = async (run) => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const value = await run();
    return { value, errors, threw: null };
  } catch (error) {
    return { value: null, errors, threw: error };
  } finally {
    console.error = original;
  }
};

const main = async () => {
  /* ---- 1. IN USE, NO ACKNOWLEDGEMENT: refused ---- */
  db.setMode('ok');
  ivrs.setRows([AKASH]);
  let r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('an in-use recording is refused', r.threw !== null);
  ok('refused with 409, not 500', r.threw && r.threw.status === 409);
  ok('the refusal names the menu', r.threw && r.threw.message.includes('akash'));
  ok('the refusal names the key a caller presses', r.threw && r.threw.message.includes('presses 1'));
  ok('the refusal says how to override', r.threw && r.threw.message.includes('confirm_in_use'));

  /* ---- 2. THE CONTROL: the same delete succeeds when nothing uses it ---- */
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-free' }));
  ok('CONTROL: an unused recording still deletes', r.threw === null);
  ok('CONTROL: and reports the deletion', r.value && r.value.deleted === true);

  /* ---- 3. DELETION IS NEVER FORBIDDEN OUTRIGHT ---- */
  r = await capture(() =>
    repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use', confirm_in_use: true }));
  ok('an acknowledged delete of an in-use recording proceeds', r.threw === null);
  ok('and actually deletes', r.value && r.value.deleted === true);

  /* ---- 4. THE ORIGINAL BODY STILL RUNS ---- */
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'no-such-row' }));
  ok('the original 404 for a missing row survives the patch', r.threw && r.threw.status === 404);

  /* ---- 5. ivr_option AS A JSON STRING, the other live shape ---- */
  ivrs.setRows([{ ...AKASH, ivr_option: JSON.stringify(AKASH.ivr_option) }]);
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('a JSON-string ivr_option is read, not skipped', r.threw && r.threw.status === 409);

  /* ---- 6. THE PER-MENU SOUND SLOTS ---- */
  ivrs.setRows([{ name: 'main', ivr_option: [], invalid_sound: IN_USE_FILE }]);
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('a menu sound slot counts as in use', r.threw && r.threw.status === 409);
  ok('and the slot is named readably', r.threw && r.threw.message.includes('invalid sound'));

  /* ---- 7. FAILURE IS NOT A CLEAN RESULT ---- */
  ivrs.setRows([AKASH]);
  db.setMode('throw');
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('a failed scan does NOT block the delete', r.threw === null || r.threw.status !== 409);
  ok('a failed scan is logged', r.errors.some((line) => line.includes('GREETING_IN_USE_CHECK_FAILED')));
  ok('a failed scan never claims nothing is using it',
    !r.errors.some((line) => line.toLowerCase().includes('nothing is using')));

  db.setMode('null');
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('a null connection is also logged, not silently clean',
    r.errors.some((line) => line.includes('GREETING_IN_USE_CHECK_FAILED')));

  /* ---- 8. NO MENUS AT ALL ---- */
  db.setMode('ok');
  ivrs.setRows([]);
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('no menus means nothing is in use', r.threw === null);

  /* ---- 9. RUBBISH DOES NOT THROW FROM THE GUARD ---- */
  ivrs.setRows([null, { name: null, ivr_option: 'not json' }, { ivr_option: 42 }]);
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('malformed menu rows do not become a 409', r.threw === null || r.threw.status !== 409);

  /* ---- 10. A DIFFERENT FILE NAME IS NOT A MATCH ---- */
  ivrs.setRows([{ name: 'other', ivr_option: [{ key: '1', value: UNUSED_FILE }] }]);
  r = await capture(() => repo.deleteGreeting('tenant_1', {}, { uuid: 'g-in-use' }));
  ok('a menu pointing at a DIFFERENT recording is not a match', r.threw === null);

  console.log(`greeting-in-use behaviour: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
};

main().catch((error) => {
  console.error('harness failed:', error);
  process.exitCode = 1;
});
