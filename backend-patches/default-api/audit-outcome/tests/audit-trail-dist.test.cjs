/* The patched middleware, driven as Express drives it.
 *
 * WHY THIS EXISTS AND NOT JUST THE HELPER TEST
 *
 * audit-outcome-dist.test.cjs proves the decision is right. It cannot prove the
 * decision is WIRED IN. The defect this whole change is about was never a wrong
 * decision - it was one comparison in the wrong place, in a file nobody tested.
 * So this test builds the real dist files from their real pre-images, runs the
 * real patch script over them, stubs only the database and the IP helper, and
 * then finishes a response at each status to see what gets recorded.
 *
 * Self-contained: it patches into a throwaway directory and never reads or
 * writes anything under /var/www.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { spawnSync } = require('node:child_process');

const PATCH_DIR = path.join(__dirname, '..');
const PRE_IMAGES = path.join(PATCH_DIR, '..', 'audit-trail');

let sandbox;
let control;
let AuditTrail;
let ControlAuditTrail;
let recorded;

/* Express calls the finish listener with the response already sent. */
const finishAt = async (middleware, req, statusCode) => {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  await new Promise((resolve) => middleware(req, res, resolve));
  res.emit('finish');
  /* The listener records inside an async IIFE; let it run. */
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

const recordingRequest = () => ({
  method: 'GET',
  auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'admin' },
  route: { path: '/:uuid/:type/:file_name' },
  params: { uuid: 'company-1', type: 'recording', file_name: 'call-42.wav' },
  body: {},
  baseUrl: '/media',
});

before(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-outcome-middleware-'));
  for (const dir of ['middlewares', 'services', 'models', 'helpers']) {
    fs.mkdirSync(path.join(sandbox, 'dist', dir), { recursive: true });
  }
  for (const [from, to] of [
    ['middlewares/AuditTrail.js', 'middlewares/AuditTrail.js'],
    ['services/AuditLogService.js', 'services/AuditLogService.js'],
    ['models/CompanyAuditLog.js', 'models/CompanyAuditLog.js'],
    ['helpers/auditRedaction.js', 'helpers/auditRedaction.js'],
    ['helpers/auditDiff.js', 'helpers/auditDiff.js'],
  ]) {
    fs.copyFileSync(path.join(PRE_IMAGES, from), path.join(sandbox, 'dist', to));
  }

  const patch = spawnSync('python3', [
    path.join(PATCH_DIR, 'patch_audit_outcome.py'), '--root', sandbox, '--apply',
  ], { encoding: 'utf8' });
  assert.equal(patch.status, 0, `the patch script failed:\n${patch.stdout}\n${patch.stderr}`);

  /* Only the database and the IP lookup are stubbed. Everything the decision
     depends on is the real patched file. */
  recorded = [];
  global.__AUDIT_RECORDED = recorded;
  fs.writeFileSync(path.join(sandbox, 'dist', 'services', 'AuditLogService.js'),
    'module.exports = { __esModule: true, default: {\n'
    + '  record: async (actor, event) => { global.__AUDIT_RECORDED.push({ actor, event }); },\n'
    + '} };\n');
  fs.writeFileSync(path.join(sandbox, 'dist', 'helpers', 'CommonHelper.js'),
    'module.exports = { __esModule: true, default: { getClientIp: async () => "203.0.113.9" } };\n');

  AuditTrail = require(path.join(sandbox, 'dist', 'middlewares', 'AuditTrail.js'));

  /* THE CONTROL. The same pre-image files, the same stubs, the patch NOT
     applied. Every assertion below is only worth reading because this one
     behaves the old way. A test that would pass either way proves nothing. */
  control = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-outcome-control-'));
  for (const dir of ['middlewares', 'services', 'models', 'helpers']) {
    fs.mkdirSync(path.join(control, 'dist', dir), { recursive: true });
  }
  fs.copyFileSync(path.join(PRE_IMAGES, 'middlewares/AuditTrail.js'),
    path.join(control, 'dist', 'middlewares', 'AuditTrail.js'));
  fs.copyFileSync(path.join(PRE_IMAGES, 'helpers/auditRedaction.js'),
    path.join(control, 'dist', 'helpers', 'auditRedaction.js'));
  fs.copyFileSync(path.join(sandbox, 'dist', 'services', 'AuditLogService.js'),
    path.join(control, 'dist', 'services', 'AuditLogService.js'));
  fs.copyFileSync(path.join(sandbox, 'dist', 'helpers', 'CommonHelper.js'),
    path.join(control, 'dist', 'helpers', 'CommonHelper.js'));
  ControlAuditTrail = require(path.join(control, 'dist', 'middlewares', 'AuditTrail.js'));
});

after(() => {
  /* Both created by mkdtemp above; each holds only this test's files. */
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true });
  if (control) fs.rmSync(control, { recursive: true, force: true });
});

/* ------------------------------------------------------------- the control */

test('CONTROL: the unpatched file records nothing at 302, 403 or 500', async () => {
  for (const status of [302, 403, 500]) {
    recorded.length = 0;
    const middleware = ControlAuditTrail.AuditTrail(ControlAuditTrail.MEDIA_RULES);
    await finishAt(middleware, recordingRequest(), status);
    assert.equal(recorded.length, 0, `the live file drops ${status}`);
  }
});

test('CONTROL: the unpatched file DOES record a 200, so the harness works', async () => {
  recorded.length = 0;
  const middleware = ControlAuditTrail.AuditTrail(ControlAuditTrail.PEOPLE_RULES);
  await finishAt(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-2', uuid: 'actor-2', role: 'admin' },
    route: { path: '/update/:uuid?' },
    params: { uuid: 'person-9' },
    body: { first_name: 'Sam' },
    baseUrl: '/user',
  }, 200);

  assert.equal(recorded.length, 1, 'a zero from the control above is a real absence');
  assert.equal(recorded[0].event.action, 'people.update');
  assert.equal(recorded[0].event.outcome, undefined,
    'and the old file has no outcome to give');
});

/* ------------------------------------------------------- the reported defect */

test('a 302 on the recording route is now recorded, and as a success', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishAt(middleware, recordingRequest(), 302);

  assert.equal(recorded.length, 1, '661 of these in five days recorded nothing before');
  assert.equal(recorded[0].event.action, 'recordings.play');
  assert.equal(recorded[0].event.outcome, 'succeeded');
  assert.equal(recorded[0].event.status_code, 302);
  assert.equal(recorded[0].event.entity_uuid, 'call-42.wav');
  assert.equal(recorded[0].actor.company_uuid, 'company-1');
});

test('a 403 on the recording route is recorded as a denial', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishAt(middleware, recordingRequest(), 403);

  assert.equal(recorded.length, 1, 'a refusal to open a recording is what a trail is for');
  assert.equal(recorded[0].event.outcome, 'denied');
  assert.equal(recorded[0].event.status_code, 403);
});

test('a 500 is recorded as a failure', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishAt(middleware, recordingRequest(), 500);

  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].event.outcome, 'failed');
});

test('an ordinary 404 is still not recorded', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishAt(middleware, recordingRequest(), 404);

  assert.equal(recorded.length, 0);
});

/* ------------------------------------------------------- what did not change */

test('a 200 is recorded exactly as it always was, plus the two new fields', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishAt(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-2', uuid: 'actor-2', role: 'admin' },
    route: { path: '/update/:uuid?' },
    params: { uuid: 'person-9' },
    body: { first_name: 'Sam', password: 'hunter2' },
    baseUrl: '/user',
  }, 200);

  assert.equal(recorded.length, 1);
  const { event } = recorded[0];
  assert.equal(event.action, 'people.update');
  assert.equal(event.entity_uuid, 'person-9');
  assert.equal(event.summary, 'Edited a person');
  assert.equal(event.outcome, 'succeeded');
  assert.equal(event.status_code, 200);
  assert.deepEqual(event.changes.first_name, { from: null, to: 'Sam' });
  assert.equal(event.changes.password.to, '[hidden]', 'secrets are still redacted');
});

test('a request matching no rule records nothing, whatever the status', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  for (const status of [200, 302, 403, 500]) {
    await finishAt(middleware, { ...recordingRequest(), route: { path: '/not-a-rule' } }, status);
  }
  assert.equal(recorded.length, 0);
});

test('the recording rule still ignores media that is not a recording', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  const req = recordingRequest();
  req.params.type = 'greeting';
  await finishAt(middleware, req, 302);
  assert.equal(recorded.length, 0, 'hold music and greetings are not sensitive');
});

/* --------------------------------------------------- the limit, stated aloud */

test('an unauthenticated 401 records nothing, and that is deliberate', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  const req = recordingRequest();
  delete req.auth;
  await finishAt(middleware, req, 401);

  assert.equal(recorded.length, 0,
    'company_audit_logs.company_uuid is NOT NULL and there is no authenticated '
    + 'company on a 401. Taking it from the URL would let anyone who knows a '
    + 'company uuid write rows into that company log. A refused sign-in belongs '
    + 'in company_security_audit_logs.');
});

test('a 401 that happened after authentication IS recorded', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishAt(middleware, recordingRequest(), 401);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].event.outcome, 'denied');
});

/* --------------------------------------------------------- the per-rule flag */

test('a rule can opt in to recording ordinary rejections', async () => {
  recorded.length = 0;
  const rules = [{
    method: 'POST', path: /^\/update\/:uuid\?$/, action: 'people.update',
    entity_type: 'person', summary: 'Edited a person', record_rejections: true,
  }];
  const middleware = AuditTrail.AuditTrail(rules);
  const req = {
    method: 'POST', auth: { company_uuid: 'c', uuid: 'a', role: 'admin' },
    route: { path: '/update/:uuid?' }, params: {}, body: {}, baseUrl: '/user',
  };
  await finishAt(middleware, req, 422);

  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].event.outcome, 'rejected');
  assert.equal(recorded[0].event.status_code, 422);
});

test('without that flag the same 422 records nothing', async () => {
  recorded.length = 0;
  const rules = [{
    method: 'POST', path: /^\/update\/:uuid\?$/, action: 'people.update',
    entity_type: 'person', summary: 'Edited a person',
  }];
  const middleware = AuditTrail.AuditTrail(rules);
  await finishAt(middleware, {
    method: 'POST', auth: { company_uuid: 'c', uuid: 'a', role: 'admin' },
    route: { path: '/update/:uuid?' }, params: {}, body: {}, baseUrl: '/user',
  }, 422);

  assert.equal(recorded.length, 0);
});
