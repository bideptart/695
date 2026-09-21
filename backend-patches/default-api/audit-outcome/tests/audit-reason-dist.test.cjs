/* C9 follow-up: a refusal is recorded WITH ITS REASON, and 422 is recorded.
 *
 * The audit-outcome build recorded 401 and 403 and left ordinary 4xx off by
 * default, with no rule opting in. 422 is what the guards on this platform
 * actually refuse with - decideRoleChange, decidePersonDelete, the admin-scope
 * check, the plan ceiling and the reserved role names all return 422 through
 * sendError - so the refusals an administrator most often meets were still
 * invisible. And a row that says "refused" and nothing about why is half an
 * audit trail.
 *
 * Same method as audit-trail-dist.test.cjs: the REAL pre-image dist files, the
 * REAL patch script run over them in a throwaway directory, only the database
 * and the IP lookup stubbed. Nothing under /var/www is read or written.
 *
 * THE CONTROL is the same pre-image files with the patch NOT applied: the 422
 * must record nothing there, or the assertions below prove nothing.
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

/* A response with the two methods Express gives it, so the reason capture has
   something to wrap. `send` is what a handler that answers with res.status().send()
   uses; `json` is what sendError uses. */
const makeRes = (statusCode) => {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  res.sent = null;
  res.json = (body) => { res.sent = body; return res; };
  res.send = (body) => { res.sent = body; return res; };
  return res;
};

const finishWith = async (middleware, req, statusCode, answer) => {
  const res = makeRes(statusCode);
  await new Promise((resolve) => middleware(req, res, resolve));
  if (answer !== undefined) res.json(answer);
  res.emit('finish');
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  return res;
};

const roleChangeRequest = () => ({
  method: 'POST',
  auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'MANAGER' },
  route: { path: '/assign-role-bulk-users' },
  params: {},
  body: { role_uuid: 'role-7', users: ['u1', 'u2'] },
  baseUrl: '/user',
});

before(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-reason-'));
  for (const dir of ['middlewares', 'services', 'models', 'helpers']) {
    fs.mkdirSync(path.join(sandbox, 'dist', dir), { recursive: true });
  }
  for (const name of [
    'middlewares/AuditTrail.js', 'services/AuditLogService.js',
    'models/CompanyAuditLog.js', 'helpers/auditRedaction.js', 'helpers/auditDiff.js',
  ]) {
    fs.copyFileSync(path.join(PRE_IMAGES, name), path.join(sandbox, 'dist', name));
  }

  const patch = spawnSync('python3', [
    path.join(PATCH_DIR, 'patch_audit_outcome.py'), '--root', sandbox, '--apply',
  ], { encoding: 'utf8' });
  assert.equal(patch.status, 0, `the patch script failed:\n${patch.stdout}\n${patch.stderr}`);

  recorded = [];
  global.__AUDIT_REASON_RECORDED = recorded;
  fs.writeFileSync(path.join(sandbox, 'dist', 'services', 'AuditLogService.js'),
    'module.exports = { __esModule: true, default: {\n'
    + '  record: async (actor, event) => { global.__AUDIT_REASON_RECORDED.push({ actor, event }); },\n'
    + '} };\n');
  fs.writeFileSync(path.join(sandbox, 'dist', 'helpers', 'CommonHelper.js'),
    'module.exports = { __esModule: true, default: { getClientIp: async () => "203.0.113.9" } };\n');

  AuditTrail = require(path.join(sandbox, 'dist', 'middlewares', 'AuditTrail.js'));

  /* THE CONTROL: the same pre-images, the same stubs, unpatched. */
  control = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-reason-control-'));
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
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true });
  if (control) fs.rmSync(control, { recursive: true, force: true });
});

/* ------------------------------------------------------------- the control */

test('CONTROL: unpatched, a 422 role refusal records nothing', async () => {
  recorded.length = 0;
  const middleware = ControlAuditTrail.AuditTrail(ControlAuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422,
    { success: false, message: 'Only an administrator can change a person’s role.' });
  assert.equal(recorded.length, 0, 'if this is not 0 the assertions below prove nothing');
});

test('CONTROL: unpatched, the same request at 200 IS recorded', async () => {
  recorded.length = 0;
  const middleware = ControlAuditTrail.AuditTrail(ControlAuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 200, { success: true });
  assert.equal(recorded.length, 1, 'the harness works, so the zero above is a real absence');
});

/* ------------------------------------------------------------- 422 recorded */

test('a 422 from a guard is recorded, as a rejection, with its status', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422,
    { success: false, message: 'Only an administrator can change a person’s role.' });

  assert.equal(recorded.length, 1, 'the refusal an administrator most often meets');
  assert.equal(recorded[0].event.outcome, 'rejected');
  assert.equal(recorded[0].event.status_code, 422);
  assert.equal(recorded[0].event.action, 'people.role.bulk');
});

test('the reason the guard gave is in the row, after what was attempted', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422,
    { success: false, message: 'Only an administrator can change a person’s role.' });

  const summary = recorded[0].event.summary;
  assert.match(summary, /^Changed the role of 2 people/, 'the attempted action comes first');
  assert.match(summary, /refused: Only an administrator can change/, 'and then why');
});

test('a reason answered through res.send is captured too', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.ROLE_RULES);
  const res = makeRes(403);
  const req = {
    method: 'POST', auth: { company_uuid: 'c1', uuid: 'a1', role: 'MANAGER' },
    route: { path: '/custom/upsert' }, params: {}, body: { name: 'Super Admin' }, baseUrl: '/roles',
  };
  await new Promise((resolve) => middleware(req, res, resolve));
  res.send({ success: false, error: { message: 'You cannot change the role you are signed in as.' } });
  res.emit('finish');
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(recorded.length, 1);
  assert.match(recorded[0].event.summary, /refused: You cannot change the role you are signed in as/);
});

test('a success carries no "refused" text', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 200, { success: true, message: 'Saved' });
  assert.equal(recorded[0].event.outcome, 'succeeded');
  assert.equal(recorded[0].event.summary, 'Changed the role of 2 people');
});

test('a refusal with no message reads as the attempted action alone', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422, { success: false });
  assert.equal(recorded[0].event.summary, 'Changed the role of 2 people');
  assert.equal(recorded[0].event.outcome, 'rejected');
});

test('the reason is clipped, because summary is VARCHAR(255)', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422,
    { success: false, message: 'x'.repeat(400) });
  assert.ok(recorded[0].event.summary.length <= 255);
  assert.ok(recorded[0].event.summary.includes('…'), 'and says it was clipped');
});

/* ------------------------------------------------- which rules opted in */

test('the administrative rule lists record rejections', async () => {
  for (const name of ['PEOPLE_RULES', 'ROLE_RULES', 'NUMBER_RULES', 'NUMBER_RELEASE_RULES',
    'SITE_RULES', 'DESK_PHONE_RULES']) {
    const noisy = ['numbers.buy', 'numbers.buy.trial', 'numbers.buy.complete', 'people.license.buy'];
    for (const rule of AuditTrail[name]) {
      if (noisy.includes(rule.action)) {
        assert.notEqual(rule.record_rejections, true, `${rule.action} is a payment flow, not an access decision`);
      } else {
        assert.equal(rule.record_rejections, true, `${name}: ${rule.action}`);
      }
    }
  }
});

test('the recording route does NOT record ordinary rejections', async () => {
  for (const rule of AuditTrail.MEDIA_RULES) {
    assert.notEqual(rule.record_rejections, true, 'a 404 on a file name is not a refusal');
  }
  /* But its 401 and 403 still are, without the flag. */
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.MEDIA_RULES);
  await finishWith(middleware, {
    method: 'GET', auth: { company_uuid: 'c1', uuid: 'a1', role: 'AGENT' },
    route: { path: '/:uuid/:type/:file_name' },
    params: { uuid: 'c1', type: 'recording', file_name: 'call-42.wav' },
    body: {}, baseUrl: '/media',
  }, 403, { success: false, message: 'You cannot open this recording.' });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].event.outcome, 'denied');
  assert.match(recorded[0].event.summary, /refused: You cannot open this recording/);
});

test('a buy route still drops an ordinary 4xx', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.NUMBER_RULES);
  await finishWith(middleware, {
    method: 'POST', auth: { company_uuid: 'c1', uuid: 'a1', role: 'ADMIN' },
    route: { path: '/create-order' }, params: {}, body: {}, baseUrl: '/did',
  }, 422, { success: false, message: 'Card declined' });
  assert.equal(recorded.length, 0, 'a payment rejection is not an access decision');
});

test('nothing is recorded for a request with no authenticated company', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  const req = roleChangeRequest();
  delete req.auth;
  await finishWith(middleware, req, 401, { success: false, message: 'Not signed in' });
  assert.equal(recorded.length, 0, 'company_uuid is NOT NULL; this belongs in the sign-in log');
});
