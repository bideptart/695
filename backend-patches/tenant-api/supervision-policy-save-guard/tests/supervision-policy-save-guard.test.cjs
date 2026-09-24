/* Drives the REAL patched CompanySettingsController.js (patched by the real
 * patcher, applied to a fresh copy of the pristine live-181 bytes) with a
 * mock request/response, against stub siblings for the modules it requires
 * (BaseController, ApiErrors, ResponseModel, CompanySettingsRepository,
 * companyRuleFlags - trivial stand-ins; companySettingsSections is the REAL
 * file read off 181, pure logic, no DB).
 *
 * Also runs the UNPATCHED pristine controller as the CONTROL: it must let a
 * 'none' field through to the repository, proving the gap audit item (d)
 * found is real before the patch closes it.
 *
 * Run: node supervision-policy-save-guard.test.cjs
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PATCHER = path.join(ROOT, 'patch_supervision_policy_save_guard.py');
const PRISTINE = path.join(ROOT, 'tests/fixtures/pristine/controllers/CompanySettingsController.js');
const STUBS = path.join(ROOT, 'tests/fixtures/stubs');

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass += 1; }
  else { failures.push(`${name}${detail ? `  ${detail}` : ''}`); }
};

const buildTree = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'save-guard-'));
  fs.mkdirSync(path.join(dir, 'controllers'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'constants'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'repositories'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'helpers'), { recursive: true });
  fs.copyFileSync(PRISTINE, path.join(dir, 'controllers/CompanySettingsController.js'));
  fs.copyFileSync(path.join(STUBS, 'controllers/BaseController.js'), path.join(dir, 'controllers/BaseController.js'));
  fs.copyFileSync(path.join(STUBS, 'controllers/ResponseModel.js'), path.join(dir, 'controllers/ResponseModel.js'));
  fs.copyFileSync(path.join(STUBS, 'constants/ApiErrors.js'), path.join(dir, 'constants/ApiErrors.js'));
  fs.copyFileSync(path.join(STUBS, 'repositories/CompanySettingsRepository.js'), path.join(dir, 'repositories/CompanySettingsRepository.js'));
  fs.copyFileSync(path.join(STUBS, 'helpers/companyRuleFlags.js'), path.join(dir, 'helpers/companyRuleFlags.js'));
  fs.copyFileSync(path.join(STUBS, 'helpers/companySettingsSections.js'), path.join(dir, 'helpers/companySettingsSections.js'));
  return dir;
};

const fakeReqRes = (body, roles) => {
  const req = { body, headers: {}, user: { userUuid: 'u-1', roles }, tenantDbName: 'tenant_test' };
  const res = {
    statusCode: null,
    sent: null,
    status(code) { this.statusCode = code; return this; },
    send(body) { this.sent = body; return this; },
  };
  return { req, res };
};

const freshRequireOf = (controllerPath) => {
  // Clear the require cache for the whole tree so two builds (pristine vs
  // patched) in one process never share a stale module.
  Object.keys(require.cache).forEach((key) => {
    if (key.startsWith(path.dirname(path.dirname(controllerPath)))) delete require.cache[key];
  });
  // eslint-disable-next-line import/no-dynamic-require, global-require
  return require(controllerPath);
};

/* ---- 1 · CONTROL: the pristine (unpatched) controller lets a 'none' field
   save through to the repository - the exact gap audit item (d) found. ---- */
const controlDir = buildTree();
{
  const { CompanySettingsController } = freshRequireOf(path.join(controlDir, 'controllers/CompanySettingsController.js'));
  const { SAVE_CALLS } = require(path.join(controlDir, 'repositories/CompanySettingsRepository.js'));
  const controller = new CompanySettingsController();
  const { req, res } = fakeReqRes({ section: 'barge_announce', settings: { value: 'silent', apply: true, locked: false } }, 'ADMIN');
  controller.save(req, res).then(() => {
    ok('CONTROL: pristine controller lets an unenforced field save', res.statusCode === 200 && SAVE_CALLS.length === 1,
      `status=${res.statusCode} calls=${SAVE_CALLS.length}`);
    runPatchedChecks();
  });
}

function runPatchedChecks() {
  const dir = buildTree();
  const apply = spawnSync('python3', [PATCHER, dir, '--apply'], { encoding: 'utf8' });
  ok('patcher --apply on the stub tree exits 0', apply.status === 0, apply.stdout + apply.stderr);

  const { CompanySettingsController } = freshRequireOf(path.join(dir, 'controllers/CompanySettingsController.js'));
  const { SAVE_CALLS } = require(path.join(dir, 'repositories/CompanySettingsRepository.js'));
  const controller = new CompanySettingsController();

  const run = (body, roles) => {
    const { req, res } = fakeReqRes(body, roles);
    return controller.save(req, res).then(() => res);
  };

  /* ---- 2 · a 'none' field is refused 400, shaped {code, field} --------- */
  run({ section: 'barge_announce', settings: { value: 'silent', apply: true, locked: false } }, 'ADMIN').then((res) => {
    ok('2a: barge_announce (none) refused 400', res.statusCode === 400, `status=${res.statusCode}`);
    ok('2b: refusal body carries code/field', res.sent && res.sent.error && res.sent.error.detail &&
      res.sent.error.detail.code === 'not-enforced' && res.sent.error.detail.field === 'barge_announce',
      JSON.stringify(res.sent));
    ok('2c: repository never reached for a none field', SAVE_CALLS.length === 0, `calls=${SAVE_CALLS.length}`);

    /* ---- 3 · every one of the five CA-B6 fields refuses ---------------- */
    const FIVE = ['barge_announce', 'recording_direction', 'recording_pause_allowed', 'recording_on_conference', 'external_transfer_scope'];
    Promise.all(FIVE.map((field) => run({ section: field, settings: { value: 'x' } }, 'ADMIN').then((r) => ({ field, r }))))
      .then((results) => {
        results.forEach(({ field, r }) => {
          ok(`3: ${field} refused 400`, r.statusCode === 400 && r.sent.error.detail.field === field, `status=${r.statusCode}`);
        });

        /* ---- 4 · a 'live'-status/unknown field saves exactly as today --- */
        run({ section: 'recording', settings: { automatic: { enabled: true, value: 'all' } } }, 'ADMIN').then((res4) => {
          ok('4a: recording (live) saves 200', res4.statusCode === 200, `status=${res4.statusCode}`);
          ok('4b: repository WAS reached for recording', SAVE_CALLS.some((c) => c.section === 'recording'), JSON.stringify(SAVE_CALLS));

          run({ section: 'operational_hours', settings: { monday: { open: true } } }, 'ADMIN').then((res5) => {
            ok('5: a section this table does not know at all still saves', res5.statusCode === 200, `status=${res5.statusCode}`);

            /* ---- 6 · non-admin still refused 403, unaffected by this patch */
            run({ section: 'barge_announce', settings: { value: 'x' } }, 'AGENT').then((res6) => {
              ok('6: non-admin still 403', res6.statusCode === 403, `status=${res6.statusCode}`);

              /* ---- 7 · idempotent re-apply is a no-op -------------------- */
              const reapply = spawnSync('python3', [PATCHER, dir, '--apply'], { encoding: 'utf8' });
              ok('7a: second --apply exits 0', reapply.status === 0, reapply.stdout + reapply.stderr);
              ok('7b: prints ALREADY APPLIED', /ALREADY APPLIED/.test(reapply.stdout), reapply.stdout);

              /* ---- 8 · rollback restores the pristine byte for byte ------ */
              const rb = spawnSync('python3', [PATCHER, dir, '--rollback', '--apply'], { encoding: 'utf8' });
              ok('8a: rollback exits 0', rb.status === 0, rb.stdout + rb.stderr);
              const crypto = require('crypto');
              const restored = fs.readFileSync(path.join(dir, 'controllers/CompanySettingsController.js'));
              const pristine = fs.readFileSync(PRISTINE);
              const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');
              ok('8b: rollback is byte-identical to the pristine controller', md5(restored) === md5(pristine),
                `${md5(restored)} vs ${md5(pristine)}`);
              ok('8c: rollback removed the installed helper', !fs.existsSync(path.join(dir, 'helpers/supervisionPolicyEnforcement.js')));

              fs.rmSync(dir, { recursive: true, force: true });
              fs.rmSync(controlDir, { recursive: true, force: true });

              console.log('');
              console.log('================================================================');
              console.log(`checks: ${pass} passed, ${failures.length} failed`);
              if (failures.length) {
                failures.forEach((f) => console.log('FAIL ' + f));
                process.exit(1);
              }
              console.log('ALL PASS');
              process.exit(0);
            });
          });
        });
      });
  });
}
