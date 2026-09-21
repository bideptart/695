/* The patcher, run against the REAL bytes from the live host.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS IN `fixtures/` AND WHY IT IS THERE
 *
 * Four files copied out of /var/www/prod/default-api/dist on 104.194.8.181 on
 * 21 September 2026, unmodified, with their md5 sums recorded below. The live
 * dist is closer to the mcm-repos WORKING TREE than to its HEAD, so a patcher
 * written against this repository's idea of those files would be written
 * against bytes that are not on the box.
 *
 *   routers/inviteRoute.js        02c5e801b8fa022f15674636cbc1189f
 *   routers/userRoute.js          (recorded in fixtures/MD5SUMS)
 *   routers/authRoute.js          (recorded in fixtures/MD5SUMS)
 *   controllers/UserController.js b346ec0601c72e79bf94fdd17a98aa4d
 *
 * §1 asserts those sums before anything else runs. A patcher tested against
 * bytes that have drifted proves nothing about the box, and a silent drift is
 * exactly the failure this project has had.
 *
 * -----------------------------------------------------------------------------
 * THE THING THIS TEST WAS WRITTEN TO CATCH
 *
 * The first draft of the patcher anchored `"updated_at"` on the line `"uuid",`
 * and `"pronouns"` on `"job_title",`. Both matched — in the wrong blocks. The
 * version landed in the COMPANY attribute list four hundred lines earlier, and
 * the pronoun landed in `info` rather than in the people list. Everything
 * reported success. §3 is that test: the inserted lines must be inside the
 * named block and nowhere else.
 */

const { execFileSync } = require('node:child_process');
const { cpSync, mkdtempSync, readFileSync, rmSync, existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const HERE = __dirname;
const PACKAGE = join(HERE, '..');
const FIXTURES = join(HERE, 'fixtures');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  if (String(actual) === String(expected)) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${expected}\n  actual   ${actual}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const md5 = (path) => createHash('md5').update(readFileSync(path)).digest('hex');

/* The line index of the first line containing `needle`, or -1. */
const lineOf = (text, needle) => text.split('\n').findIndex((l) => l.includes(needle));
/* How many lines contain it. */
const countOf = (text, needle) => text.split('\n').filter((l) => l.includes(needle)).length;

const run = (dir, args) =>
  execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, ...args], { encoding: 'utf8' });

const freshSandbox = () => {
  const dir = mkdtempSync(join(tmpdir(), 'account-people-truth-'));
  cpSync(FIXTURES, join(dir, 'dist'), { recursive: true });
  rmSync(join(dir, 'dist', 'MD5SUMS'), { force: true });
  return dir;
};

/* ---- 1 · The fixtures are the live bytes --------------------------------- */

const SUMS = readFileSync(join(FIXTURES, 'MD5SUMS'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => line.trim().split(/\s+/));

ok('1.0 MD5SUMS lists four files', SUMS.length === 4);
for (const [sum, rel] of SUMS) {
  is(`1.1 ${rel} is the byte-for-byte copy taken from 181`, md5(join(FIXTURES, rel)), sum);
}
is('1.2 CONTROL the recorded sum of UserController.js is the one read from 181', SUMS.find(([, r]) => r.endsWith('UserController.js'))[0], 'b346ec0601c72e79bf94fdd17a98aa4d');

/* ---- 2 · --check is the default and writes nothing ----------------------- */

{
  const dir = freshSandbox();
  const before = md5(join(dir, 'dist', 'controllers', 'UserController.js'));
  const out = run(dir, []);
  ok('2.1 the default mode is check', out.includes('mode:        check'));
  ok('2.2 it says what it would do', out.includes('WILL EDIT'));
  ok('2.3 and that it wrote nothing', out.includes('Nothing was written'));
  is('2.4 the file is untouched', md5(join(dir, 'dist', 'controllers', 'UserController.js')), before);
  is('2.5 no new file appeared', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')), false);
  is('2.6 and no backup was taken', existsSync(join(dir, '.account-people-truth-backup')), false);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 3 · --apply puts each line in the RIGHT block ----------------------- */

{
  const dir = freshSandbox();
  run(dir, ['--apply']);

  const controller = readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8');
  const invite = readFileSync(join(dir, 'dist', 'routers', 'inviteRoute.js'), 'utf8');

  /* The three new files. */
  ok('3.1 the revoke service is installed', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')));
  ok('3.2 the pending-role guard is installed', existsSync(join(dir, 'dist', 'middlewares', 'PendingRoleGuard.js')));
  ok('3.3 the version middleware is installed', existsSync(join(dir, 'dist', 'middlewares', 'IfUpdatedAt.js')));

  /* The route. */
  ok('3.4 /revoke is mounted', invite.includes('inviteRoute.post("/revoke"'));
  ok('3.5 behind the same two guards as /resend', invite.includes('inviteRoute.post("/revoke", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole'));
  ok('3.6 and its module is required', invite.includes('require("../services/inviteRevoke")'));
  is('3.7 exactly once', countOf(invite, 'inviteRoute.post("/revoke"'), 1);

  /* THE REGRESSION. Each line must be inside its own block. */
  const infoBlock = lineOf(controller, 'const user_info = yield User_1.default.findOne({');
  const listBlock = lineOf(controller, 'const users = yield User_1.default.findAndCountAll({');
  const updatedAt = lineOf(controller, '"updated_at",');
  const pronouns = lineOf(controller, '"pronouns",');

  ok('3.8 both blocks were found', infoBlock > 0 && listBlock > infoBlock);
  ok('3.9 updated_at is INSIDE the info block, not in the company list above it', updatedAt > infoBlock);
  ok('3.10 and before the list block starts', updatedAt < listBlock);
  ok('3.11 pronouns is INSIDE the people list block', pronouns > listBlock);
  is('3.12 updated_at appears exactly once', countOf(controller, '"updated_at",'), 1);
  is('3.13 pronouns appears exactly once', countOf(controller, '"pronouns",'), 1);

  /* Everything still parses. */
  for (const rel of ['controllers/UserController.js', 'routers/inviteRoute.js', 'routers/userRoute.js', 'routers/authRoute.js', 'services/inviteRevoke.js', 'middlewares/PendingRoleGuard.js', 'middlewares/IfUpdatedAt.js']) {
    try {
      execFileSync(process.execPath, ['--check', join(dir, 'dist', rel)]);
      passed += 1;
    } catch {
      failed += 1;
      console.error(`FAIL 3.14 ${rel} does not parse after the patch`);
    }
  }

  /* The backup, and the manifest that makes the rollback verifiable. */
  ok('3.15 a backup was taken', existsSync(join(dir, '.account-people-truth-backup')));

  /* ---- 4 · Idempotency ---------------------------------------------------- */

  const second = run(dir, []);
  ok('4.1 a second check finds nothing to do', second.includes('0 change(s) to make'));
  const applyAgain = run(dir, ['--apply']);
  ok('4.2 and a second apply says so rather than doubling anything', applyAgain.includes('Nothing to do'));
  const after = readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8');
  is('4.3 still exactly one updated_at', countOf(after, '"updated_at",'), 1);
  is('4.4 still exactly one pronouns', countOf(after, '"pronouns",'), 1);

  /* ---- 5 · Rollback, with its md5 check ---------------------------------- */

  const rolled = run(dir, ['--rollback']);
  ok('5.1 the rollback names the backup it used', rolled.includes('Restoring from'));
  const restored = readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8');
  is('5.2 updated_at is gone', countOf(restored, '"updated_at",'), 0);
  is('5.3 pronouns is gone', countOf(restored, '"pronouns",'), 0);
  is('5.4 the controller is byte-for-byte the live file again', md5(join(dir, 'dist', 'controllers', 'UserController.js')), SUMS.find(([, r]) => r.endsWith('UserController.js'))[0]);
  is('5.5 and so is the invite router', md5(join(dir, 'dist', 'routers', 'inviteRoute.js')), SUMS.find(([, r]) => r.endsWith('inviteRoute.js'))[0]);
  is('5.6 the new service file was removed', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')), false);
  is('5.7 and both middlewares', existsSync(join(dir, 'dist', 'middlewares', 'IfUpdatedAt.js')), false);

  rmSync(dir, { recursive: true, force: true });
}

/* ---- 6 · It refuses bytes it was not written for ------------------------- */

{
  const dir = freshSandbox();
  /* Take the anchor out, the way a future build would. */
  const path = join(dir, 'dist', 'controllers', 'UserController.js');
  const mangled = readFileSync(path, 'utf8').replace('                    "low_balance_settings",\n', '');
  require('node:fs').writeFileSync(path, mangled);

  let refused = false;
  let message = '';
  try {
    run(dir, ['--only', 'version', '--apply']);
  } catch (error) {
    refused = true;
    message = String(error.stderr || error.stdout || '');
  }
  ok('6.1 a missing anchor is refused rather than guessed at', refused);
  ok('6.2 and the refusal names the anchor it could not find', message.includes('low_balance_settings'));
  is('6.3 CONTROL nothing was written on the way to refusing', existsSync(join(dir, 'dist', 'middlewares', 'IfUpdatedAt.js')), false);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 7 · One step at a time --------------------------------------------- */

{
  const dir = freshSandbox();
  run(dir, ['--only', 'pronouns', '--apply']);
  const controller = readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8');
  is('7.1 --only pronouns adds the pronoun', countOf(controller, '"pronouns",'), 1);
  is('7.2 and does NOT add the version', countOf(controller, '"updated_at",'), 0);
  is('7.3 nor mount the revoke route', countOf(readFileSync(join(dir, 'dist', 'routers', 'inviteRoute.js'), 'utf8'), 'inviteRoute.post("/revoke"'), 0);
  rmSync(dir, { recursive: true, force: true });
}

console.log(`account-people-truth patcher: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
