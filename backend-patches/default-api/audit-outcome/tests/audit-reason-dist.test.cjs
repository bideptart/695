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

/* ------------------------------------------------- D2: the reason is redacted */

/* The auditor's exact reproduction. Joi's pattern rule answers with the value
   it rejected, and src/middlewares/validator.ts returns
   error.details[0].message verbatim. `changes` was redacted and `summary` was
   not. No audited route carries such a rule today, so this leaked nothing --
   it was one line of future code away from leaking plaintext into a column
   every company admin can read and export. */
const JOI_PATTERN_MESSAGE =
  '"password" with value "hunter2-secret" fails to match the required pattern: /^[A-Z]{12}$/';

test('D2 CONTROL: the message this is fed really does carry the plaintext', () => {
  /* If this ever stops being true the four cases below are testing nothing.
     This is the string Joi produces and validator.ts returns verbatim. */
  assert.ok(JOI_PATTERN_MESSAGE.includes('hunter2-secret'),
    'the fixture no longer contains a secret, so the redaction is unproven');
  assert.ok(JOI_PATTERN_MESSAGE.includes('"password"'),
    'the fixture no longer names a protected field');
});

test('D2: a validator message never carries the value it rejected', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    body: { email: 'sam@example.com', password: 'hunter2-secret' },
    baseUrl: '/user',
  }, 422, { success: false, message: JOI_PATTERN_MESSAGE });

  assert.equal(recorded.length, 1, 'the refusal is still recorded');
  const summary = recorded[0].event.summary;
  assert.ok(!summary.includes('hunter2-secret'), `the plaintext is in the row: ${summary}`);
  assert.ok(!JSON.stringify(recorded[0]).includes('hunter2-secret'),
    'and it is nowhere else in the row either');
  assert.equal(recorded[0].event.outcome, 'rejected');
});

test('D2: naming a protected field keeps the field and drops the rest', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {}, body: { email: 'sam@example.com' }, baseUrl: '/user',
  }, 422, { success: false, message: JOI_PATTERN_MESSAGE });

  const summary = recorded[0].event.summary;
  assert.match(summary, /"password" was refused/, summary);
  assert.ok(!summary.includes('hunter2-secret'), summary);
  assert.ok(!summary.includes('/^[A-Z]{12}$/'), 'and not the rule that would hint at the shape');
});

test('D2: a message repeating a submitted secret is dropped whole', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    /* Shaped so neither of the first two rules recognises it. */
    body: { email: 'sam@example.com', voicemail_pin: '918273' },
    baseUrl: '/user',
  }, 422, { success: false, message: 'The value 918273 is not allowed here.' });

  const summary = recorded[0].event.summary;
  assert.ok(!summary.includes('918273'), summary);
  assert.match(summary, /repeated a protected value/, summary);
});

/* N7, the 21 September re-audit's exact reproduction: the backstop walked only
   the top level of the body, so a secret one level down survived a message that
   neither quoted the field nor said "with value". */
test('N7: a secret nested one level down is caught too', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    body: { email: 'sam@example.com', user: { pin: '4821' } },
    baseUrl: '/user',
  }, 422, { success: false, message: 'Code 4821 is not valid for this account.' });

  const summary = recorded[0].event.summary;
  assert.ok(!summary.includes('4821'), summary);
  assert.match(summary, /repeated a protected value/, summary);
});

test('N7: a secret inside an array of objects is caught', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    body: { members: [{ extension: '701' }, { voicemail_pin: '553311' }] },
    baseUrl: '/user',
  }, 422, { success: false, message: 'The value 553311 is already taken.' });

  const summary = recorded[0].event.summary;
  assert.ok(!summary.includes('553311'), summary);
  assert.match(summary, /repeated a protected value/, summary);
});

test('N7: everything under a protected key is protected, however deep', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    body: { credentials: { primary: { secret_word: 'orangutan' } } },
    baseUrl: '/user',
  }, 422, { success: false, message: 'orangutan cannot be used here.' });

  const summary = recorded[0].event.summary;
  assert.ok(!summary.includes('orangutan'), summary);
});

test('N7 CONTROL: a non-secret nested value is still recorded', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {},
    body: { user: { extension: '4821' } },
    baseUrl: '/user',
  }, 422, { success: false, message: 'Extension 4821 is not valid for this account.' });

  assert.match(recorded[0].event.summary, /Extension 4821 is not valid for this account\./,
    'the walk must not treat every nested value as a secret');
});

test('D2: an ordinary guard refusal is still recorded in full', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, roleChangeRequest(), 422,
    { success: false, message: 'Only an administrator can change a person’s role.' });
  assert.match(recorded[0].event.summary,
    /refused: Only an administrator can change a person’s role\./,
    'the redaction must not swallow the reasons this whole change exists to record');
});

test('D2: a short protected value cannot blank every message by coincidence', async () => {
  recorded.length = 0;
  const middleware = AuditTrail.AuditTrail(AuditTrail.PEOPLE_RULES);
  await finishWith(middleware, {
    method: 'POST',
    auth: { company_uuid: 'company-1', uuid: 'actor-1', role: 'ADMIN' },
    route: { path: '/add-member' },
    params: {}, body: { email: 'sam@example.com', pin: '1' }, baseUrl: '/user',
  }, 422, { success: false, message: 'Extension 1 is already in use.' });
  assert.match(recorded[0].event.summary, /Extension 1 is already in use\./,
    'a one-character secret matches everything; the rule needs three or more');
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
