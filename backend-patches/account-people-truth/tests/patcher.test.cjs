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
const { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } = require('node:fs');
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

ok('1.0 MD5SUMS lists the five live files this patcher touches', SUMS.length === 5);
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
  ok('2.2 it says what it would do', out.includes('WILL INSERT') && out.includes('WILL SUBST'));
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
  /* PATCH-a: rollback is two-phase now, so it names the backup while VERIFYING
     and again before restoring. */
  ok('5.1 the rollback names the backup it used', rolled.includes('Verifying every backup in'));
  ok('5.1b and verifies everything before restoring anything', rolled.indexOf('verified') < rolled.indexOf('restored'));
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

/* ---- 8 · MA-5-c: there is no hand step left ------------------------------ *
 *
 * The previous version left the joi key and three route lines to be made by
 * hand, and `version` alone broke every preferences and notifications save for
 * every user: /api/user/info started returning a version, the browser started
 * sending if_updated_at, and validator.js answered 422 ahead of everything.
 */
{
  const dir = freshSandbox();
  const out = run(dir, ['--only', 'version', '--apply']);
  const validator = readFileSync(join(dir, 'dist', 'validators', 'AuthValidator.js'), 'utf8');
  const controller = readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8');
  const authRoute = readFileSync(join(dir, 'dist', 'routers', 'authRoute.js'), 'utf8');
  const userRoute = readFileSync(join(dir, 'dist', 'routers', 'userRoute.js'), 'utf8');

  is('8.1 the joi key is added, not left to a person', countOf(validator, 'if_updated_at:'), 1);
  ok('8.2 and it is inside updateUserSettingValidation, not in a neighbour', (() => {
    /* The DECLARATION line, not the compiled `exports.a = exports.b = void 0`
       header at the top, which names every export in the file. */
    const lines = validator.split('\n');
    const block = lines.findIndex((l) => l.startsWith('exports.updateUserSettingValidation = joi_1.default.object({'));
    const key = lines.findIndex((l) => l.includes('if_updated_at:'));
    const next = lines.findIndex((l, i) => i > block && /^exports\.[A-Za-z]+ = joi_1/.test(l));
    return block !== -1 && key > block && next !== -1 && key < next;
  })());
  ok('8.3 it is optional and allows null and empty', validator.includes('allow(null, "").optional()'));

  is('8.4 the guard is mounted once, on /update-user-setting', countOf(authRoute, 'IfUpdatedAt_1.IfUpdatedAt'), 1);
  ok('8.4b and its require was added', authRoute.includes('const IfUpdatedAt_1 = require("../middlewares/IfUpdatedAt");'));
  ok('8.5 and after AuthMiddleware, so req.auth is populated',
    authRoute.split('\n').find((l) => l.includes('/update-user-setting')).indexOf('AuthMiddleware_1.default')
    < authRoute.split('\n').find((l) => l.includes('/update-user-setting')).indexOf('IfUpdatedAt_1.IfUpdatedAt'));
  ok('8.6 and on /update/:uuid?', userRoute.split('\n').find((l) => l.includes('"/update/:uuid?"')).includes('IfUpdatedAt_1.IfUpdatedAt'));

  /* The capability flag the browser feature-detects on. It is added by THIS
     step, so it cannot appear without the validator key and the guard. */
  is('8.7 the capability flag is advertised on /api/user/info', countOf(controller, 'supports_if_updated_at'), 1);
  ok('8.8 and it sits inside the info block, with updated_at',
    lineOf(controller, 'supports_if_updated_at') > lineOf(controller, 'const user_info = yield User_1.default.findOne({'));

  ok('8.9 the epilogue no longer sends anybody off to edit a file by hand',
    !out.includes('STILL TO DO BY HAND') && out.includes('There is no hand edit to make'));
  ok('8.10 and the restart is still named', out.includes('pm2 restart default-api'));

  /* `--only version` must NOT mount the role guard: that belongs to `pending`
     and changes behaviour. */
  is('8.11 CONTROL --only version does not mount PendingRoleGuard', countOf(userRoute, 'PendingRoleGuard_1.PendingRoleGuard'), 0);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 8b · and it REFUSES rather than warning ----------------------------- */
{
  /* A build whose validator has no place to put the key. The old script printed
     a warning AFTER writing; this one must refuse before touching anything. */
  const dir = freshSandbox();
  const vpath = join(dir, 'dist', 'validators', 'AuthValidator.js');
  writeFileSync(vpath, readFileSync(vpath, 'utf8').replace(
    'value: joi_1.default.alternatives().try(joi_1.default.string().required(), joi_1.default.object().required()),',
    'value: joi_1.default.any(),',
  ));
  const before = md5(join(dir, 'dist', 'controllers', 'UserController.js'));

  let code = 0;
  let out = '';
  try {
    out = execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, '--only', 'version', '--apply'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
    out = String(error.stdout || '') + String(error.stderr || '');
  }

  is('8b.1 version refuses when the validator cannot take the key', code, 1);
  ok('8b.2 and says why, naming the 422', out.includes('422'));
  /* The refusal is wrapped for a terminal, so the sentence spans lines.
     Collapsed before matching rather than matching a fragment, because a
     fragment is what stops a test noticing the sentence was reworded. */
  const flat = out.replace(/\s+/g, ' ');
  ok('8b.3 and names the blast radius', flat.includes('Every preferences and notifications save, for every user, would break.'));
  is('8b.4 THE POINT: nothing was written', md5(join(dir, 'dist', 'controllers', 'UserController.js')), before);
  is('8b.5 and /api/user/info did NOT start returning a version',
    countOf(readFileSync(join(dir, 'dist', 'controllers', 'UserController.js'), 'utf8'), '"updated_at",'), 0);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 9 · PATCH-a: rollback verifies everything before restoring anything -- */
{
  const dir = freshSandbox();
  run(dir, ['--apply']);

  const backupRoot = join(dir, '.account-people-truth-backup');
  const stamp = readdirSync(backupRoot).sort().pop();
  const latest = join(backupRoot, stamp);
  const manifest = readFileSync(join(latest, 'MANIFEST'), 'utf8').trim().split('\n');
  ok('9.0 the manifest covers every file that was edited', manifest.length === 5);

  /* Tamper with the LAST entry, so the old code would already have restored
     the earlier ones before it noticed. That is exactly what the audit saw. */
  const lastRel = manifest[manifest.length - 1].trim().split(/\s+/)[1];
  const flat = join(latest, lastRel.replace(/\//g, '_'));
  writeFileSync(flat, readFileSync(flat, 'utf8') + '\n// tampered\n');

  const patchedNow = Object.fromEntries(
    manifest.map((l) => {
      const rel = l.trim().split(/\s+/)[1];
      return [rel, md5(join(dir, 'dist', rel))];
    }),
  );

  let code = 0;
  let out = '';
  try {
    out = execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, '--rollback'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
    out = String(error.stdout || '') + String(error.stderr || '');
  }

  is('9.1 a tampered backup refuses', code, 1);
  ok('9.2 and names the file and both sums', out.includes(lastRel) && out.includes('manifest says'));
  ok('9.3 and says plainly that nothing was restored', out.includes('NOTHING WAS RESTORED'));

  /* THE DEFECT. Every file must still be in its patched state: not one may
     have been put back before the refusal. */
  for (const [rel, sum] of Object.entries(patchedNow)) {
    is(`9.4 ${rel} was NOT restored`, md5(join(dir, 'dist', rel)), sum);
  }
  is('9.5 and the new files are still there', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')), true);

  /* CONTROL: repair the backup and the same rollback succeeds completely, so
     9.4 is a refusal and not a broken rollback. */
  writeFileSync(flat, readFileSync(join(FIXTURES, lastRel), 'utf8'));
  const good = run(dir, ['--rollback']);
  ok('9.6 CONTROL an untampered rollback restores', good.includes('restored'));
  for (const [sum, rel] of SUMS) {
    is(`9.7 CONTROL ${rel} is back to the live bytes`, md5(join(dir, 'dist', rel)), sum);
  }
  is('9.8 CONTROL and the new files are gone', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')), false);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 10 · PE-4-b: revoke is scoped and carries its reader ---------------- */
{
  const dir = freshSandbox();
  run(dir, ['--only', 'revoke', '--apply']);
  const inviteRoute = readFileSync(join(dir, 'dist', 'routers', 'inviteRoute.js'), 'utf8');
  const line = inviteRoute.split('\n').find((l) => l.includes('inviteRoute.post("/revoke"'));

  ok('10.1 revoke is mounted', Boolean(line));
  ok('10.2 behind AuthMiddleware', line.includes('AuthMiddleware_1.default'));
  ok('10.3 and RequireAdminRole, as resend is', line.includes('RoleGuard_1.RequireAdminRole'));
  ok('10.4 THE FIX: and RequireInScope, as /user/restore/:uuid is', line.includes('PermissionGuard_1.RequireInScope'));
  ok('10.5 reading the target out of the BODY, which is where this route takes it', line.includes('req.body') && line.includes('user_uuid'));
  ok('10.6 the PermissionGuard require was added, since inviteRoute had none',
    inviteRoute.includes('const PermissionGuard_1 = require("../middlewares/PermissionGuard");'));

  /* CONTROL: resend, the route this one was modelled on, is untouched. */
  const resend = inviteRoute.split('\n').find((l) => l.includes('inviteRoute.post("/resend"'));
  ok('10.7 CONTROL resend is still there and still unscoped', resend.includes('RequireAdminRole') && !resend.includes('RequireInScope'));
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 11 · Atomicity: a late refusal writes nothing at all ---------------- */
{
  const dir = freshSandbox();
  const cpath = join(dir, 'dist', 'controllers', 'UserController.js');
  /* Break the block the LAST edit needs, so the earlier edits are all staged
     successfully before the run refuses. */
  writeFileSync(cpath, readFileSync(cpath, 'utf8').replace(
    'const users = yield User_1.default.findAndCountAll({',
    'const users = yield User_1.default.findAndCountAllX({',
  ));
  const before = {
    controller: md5(cpath),
    authRoute: md5(join(dir, 'dist', 'routers', 'authRoute.js')),
    userRoute: md5(join(dir, 'dist', 'routers', 'userRoute.js')),
    inviteRoute: md5(join(dir, 'dist', 'routers', 'inviteRoute.js')),
    validator: md5(join(dir, 'dist', 'validators', 'AuthValidator.js')),
  };

  let code = 0;
  try {
    execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, '--apply'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
  }

  is('11.1 the run refuses', code, 1);
  is('11.2 UserController.js is untouched', md5(cpath), before.controller);
  is('11.3 authRoute.js is untouched', md5(join(dir, 'dist', 'routers', 'authRoute.js')), before.authRoute);
  is('11.4 userRoute.js is untouched', md5(join(dir, 'dist', 'routers', 'userRoute.js')), before.userRoute);
  is('11.5 inviteRoute.js is untouched', md5(join(dir, 'dist', 'routers', 'inviteRoute.js')), before.inviteRoute);
  is('11.6 AuthValidator.js is untouched', md5(join(dir, 'dist', 'validators', 'AuthValidator.js')), before.validator);
  is('11.7 no new file was created', existsSync(join(dir, 'dist', 'services', 'inviteRevoke.js')), false);
  is('11.8 and no backup directory was taken for a run that wrote nothing',
    existsSync(join(dir, '.account-people-truth-backup')), false);
  rmSync(dir, { recursive: true, force: true });
}

/* ---- 12 · The md5 pin --------------------------------------------------- */
{
  const dir = freshSandbox();
  const apath = join(dir, 'dist', 'routers', 'authRoute.js');
  /* Somebody else edited this line since the patch was written. */
  writeFileSync(apath, readFileSync(apath, 'utf8').replace(
    'authRoute.post("/update-user-setting", (0, validator_1.validate)',
    'authRoute.post("/update-user-setting", SomebodyElse_1.Thing, (0, validator_1.validate)',
  ));
  const before = md5(apath);

  let code = 0;
  let out = '';
  try {
    out = execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, '--only', 'version', '--apply'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
    out = String(error.stdout || '') + String(error.stderr || '');
  }

  is('12.1 an edited line is refused', code, 1);
  ok('12.2 and both sums are named', out.includes('pinned to'));
  is('12.3 and nothing was written', md5(apath), before);

  /* CONTROL: the same run on the pristine file succeeds, so 12.1 is the pin
     firing and not a patcher that refuses everything. */
  const clean = freshSandbox();
  const ok2 = run(clean, ['--only', 'version', '--apply']);
  ok('12.4 CONTROL the pristine file applies', ok2.includes('Applied.'));
  rmSync(dir, { recursive: true, force: true });
  rmSync(clean, { recursive: true, force: true });
}

/* ---- 13 · PATCH-b: the epilogue and the refusal tell the truth ---------- */
{
  /* The epilogue said "there is no hand edit to make, the joi key and all three
     route lines are applied above" after EVERY run, including --only pending,
     which applies one of them. Then --only version afterwards was refused with
     a message about the line "having been changed since this patch was
     written", which reads as somebody else's drift rather than as your own
     previous step. */
  const dir = freshSandbox();
  const first = run(dir, ['--only', 'pending', '--apply']);

  ok('13.1 the epilogue names the step that ran', first.includes('Applied STEP "pending" ONLY'));
  ok('13.2 and names the three that did not', /NOT applied: revoke, version, pronouns/.test(first));
  /* The lie was never "no hand edit" — that is true in every mode. It was
     claiming all three route lines were applied when one step had run. */
  ok('13.3 it no longer claims all three route lines are applied',
    !/all three route lines/i.test(first));
  ok('13.3b and it says outright that this is not the whole patch',
    first.includes('this is not the whole patch'));
  ok('13.4 and it says how to get the rest', first.includes('--rollback') && first.includes('with no --only'));

  const userRoute = join(dir, 'dist', 'routers', 'userRoute.js');
  const before = md5(userRoute);
  let code = 0;
  let out = '';
  try {
    out = execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), dir, '--only', 'version', '--apply'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    code = error.status;
    out = String(error.stdout || '') + String(error.stderr || '');
  }
  is('13.5 the second --only run is still refused', code, 1);
  is('13.6 and still writes nothing', md5(userRoute), before);
  ok('13.7 the refusal names OUR step, not a stranger', out.includes("already carries this patcher's own step pending"));
  ok('13.8 it says plainly that this is not drift', out.includes('That is not drift'));
  ok('13.9 and it says what to do instead', out.includes('--rollback') && /run the remaining steps together/i.test(out));
  ok('13.10 the drift wording is NOT used for our own step', !out.includes('has been changed since this patch was written'));

  /* CONTROL 1: a line a STRANGER edited must still get the drift message, or
     13.10 would pass on a patcher that had simply lost it. */
  const stranger = freshSandbox();
  const apath = join(stranger, 'dist', 'routers', 'authRoute.js');
  writeFileSync(apath, readFileSync(apath, 'utf8').replace(
    'authRoute.post("/update-user-setting", (0, validator_1.validate)',
    'authRoute.post("/update-user-setting", SomebodyElse_1.Thing, (0, validator_1.validate)',
  ));
  let strangerOut = '';
  try {
    execFileSync('bash', [join(PACKAGE, 'apply-dist.sh'), stranger, '--only', 'version', '--apply'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    strangerOut = String(error.stdout || '') + String(error.stderr || '');
  }
  ok('13.11 CONTROL a stranger\'s edit still reads as drift',
    strangerOut.includes('has been changed since this patch was written'));
  ok('13.12 CONTROL and is not blamed on one of our steps',
    !strangerOut.includes("this patcher's own step"));

  /* CONTROL 2: a full run says all four, and says it only then. */
  const full = freshSandbox();
  const whole = run(full, ['--apply']);
  ok('13.13 CONTROL a full run says all four steps applied',
    whole.includes('All four steps applied: revoke, pending, version, pronouns'));
  ok('13.14 CONTROL and only then are all three route lines claimed',
    /all three route lines/i.test(whole));
  ok('13.15 CONTROL a full run does not claim to be a single step',
    !whole.includes('Applied STEP'));

  rmSync(dir, { recursive: true, force: true });
  rmSync(stranger, { recursive: true, force: true });
  rmSync(full, { recursive: true, force: true });
}

console.log(`account-people-truth patcher: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
