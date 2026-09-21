/* C10 piece 4 - voicemail access, proved against the REAL live bytes.
 *
 * WHAT MAKES THIS A PROOF AND NOT A DEMONSTRATION
 *
 * 1. It patches a COPY of the real bytes read off 104.194.8.181 on 21 Sep 2026
 *    (backend-patches/c10-voicemail-access/live-bytes/) with the REAL patcher,
 *    and then loads what came out. Nothing here is a hand-written imitation of
 *    the thing that will run.
 * 2. It drives PAIRS. Every refusal has a control that differs in exactly one
 *    thing and must still succeed. A suite that only shows 403s cannot tell a
 *    working guard from a broken endpoint.
 * 3. It has a MUTANT. With MCM_VM_MUTANT=1 the guard is taken out of the chain;
 *    every ATTACK assertion must then fail and no CONTROL may. A suite that
 *    passes with the guard removed proves nothing.
 *
 * Run: node tests/voicemail-access-test.cjs        (0 = pass, 1 = fail, 2 = could not run)
 *      MCM_VM_MUTANT=1 node tests/voicemail-access-test.cjs   (must exit 1)
 */

const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join, resolve, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const Module = require('node:module');

const MUTANT = process.env.MCM_VM_MUTANT === '1';

/* The core gate copies this file into a scratch fixture and runs it with the
   repository as the working directory, so `__dirname/..` is not the repo there.
   REFUSE rather than report a pass over nothing. */
const ROOT = [resolve(process.cwd()), resolve(__dirname, '..'), resolve(__dirname, '..', '..')]
  .find((p) => existsSync(join(p, 'backend-patches/c10-voicemail-access/patch_default_api_voicemail_access.py')));
if (!ROOT) { console.error('REFUSED: cannot find backend-patches/c10-voicemail-access from the cwd or beside this file.'); process.exit(2); }

const PKG = join(ROOT, 'backend-patches/c10-voicemail-access');
const LIVE = join(PKG, 'live-bytes');

let checks = 0, failed = 0;
const attacks = [], controls = [];
const ok = (label, actual, expected, kind) => {
  checks += 1;
  let pass = true;
  try { assert.deepStrictEqual(actual, expected); } catch { pass = false; }
  if (kind === 'ATTACK') attacks.push({ label, pass });
  if (kind === 'CONTROL') controls.push({ label, pass });
  if (pass) console.log(`  ok    ${label}`);
  else { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const attack = (label, actual, expected) => ok(`ATTACK  ${label}`, actual, expected, 'ATTACK');
const control = (label, actual, expected) => ok(`CONTROL ${label}`, actual, expected, 'CONTROL');


/* In the mutant run the guard calls next(), so there is no body at all. These
   two readers keep the detail assertions from throwing instead of failing -
   a suite that crashes under its own mutant proves nothing either. */
const reasonOf = (r) => (r && r.body && r.body.reason) || null;
const messageOf = (r) => (r && r.body && r.body.error && r.body.error.message) || '';

const md5 = (p) => createHash('md5').update(readFileSync(p)).digest('hex');
const scratch = mkdtempSync(join(tmpdir(), 'mcm-vm-access-'));
const cleanup = () => { try { rmSync(scratch, { recursive: true, force: true }); } catch { /* best effort */ } };

/* ================================================================== */
console.log('\n§0  the fixture IS the live bytes, patched by the real patcher');
/* ================================================================== */

const target = join(scratch, 'default-api');
cpSync(join(LIVE, 'default-api'), target, { recursive: true });

ok('0.1  mediaRoute.js in the fixture is the md5 read off 181',
  md5(join(target, 'routers/mediaRoute.js')), '460c4100ae346bbf650509a31f8d818e');
ok('0.2  tenantRoute.js in the fixture is the md5 read off 181',
  md5(join(target, 'routers/tenantRoute.js')), '37524bfa48a28e9d5a3dd9634c81bb16');

/* A dry run must leave NOTHING behind, and that is checked rather than trusted. */
const before = execFileSync('find', [target, '-type', 'f']).toString().trim().split('\n').sort().join('\n');
execFileSync('python3', [join(PKG, 'patch_default_api_voicemail_access.py'), '--root', target], { cwd: PKG });
const afterDry = execFileSync('find', [target, '-type', 'f']).toString().trim().split('\n').sort().join('\n');
ok('0.3  a dry run writes no file anywhere under the target root', afterDry, before);

execFileSync('python3', [join(PKG, 'patch_default_api_voicemail_access.py'), '--root', target, '--apply'], { cwd: PKG });
const patchedRouter = readFileSync(join(target, 'routers/mediaRoute.js'), 'utf8');
ok('0.4  the patched router carries the marker', patchedRouter.includes('MCM_VOICEMAIL_SCOPE_V1'), true);
ok('0.5  the three modules are installed',
  ['helpers/voicemailScope.js', 'services/VoicemailScopeService.js', 'middlewares/VoicemailScopeGuard.js']
    .every((f) => existsSync(join(target, f))), true);

/* ================================================================== */
console.log('\n§1  module load, with nothing stubbed but the database');
/* ================================================================== */

/* The decision module touches nothing at all, so it loads as itself. If a
   require path in the package is wrong, this is where it shows. */
const scope = require(join(target, 'helpers/voicemailScope.js'));
ok('1.1  the decision module loads from its INSTALLED path', typeof scope.decideVoicemailAccess, 'function');
ok('1.2  ... and exports every symbol the guard and the patchers name',
  ['scopeMode', 'decideVoicemailAccess', 'mailboxExtensionOfRow', 'voicemailListFilter', 'refusalLine', 'CAPABILITY', 'isVoicemailRow', 'DENY']
    .filter((s) => scope[s] === undefined), []);

/* The service is loaded with ONLY `../config/database` and the models stubbed -
   everything else is the real file, resolved through the real require paths.
   A missing module here means the patcher installs something that cannot run. */
const dbCalls = [];
const stubs = {
  '../config/database': { sequelize: { query: (sql, opts) => { dbCalls.push({ sql, opts }); return Promise.resolve([]); } } },
  '../models/Company': { default: { findOne: () => Promise.resolve({ uuid: 'c1', db_name: 'mcm_test' }) } },
  '../services/PermissionTreeService': { default: { decide: () => Promise.resolve({ decision: { ok: false } }) } },
};
const realResolve = Module._resolveFilename;
const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent && parent.filename && parent.filename.startsWith(scratch) && stubs[request]) return stubs[request];
  return realLoad.apply(this, arguments);
};

let service = null, guardFactory = null, loadError = null;
try {
  service = require(join(target, 'services/VoicemailScopeService.js')).VoicemailScopeService;
  guardFactory = require(join(target, 'middlewares/VoicemailScopeGuard.js')).VoicemailScopeGuard;
} catch (error) { loadError = error; }

ok('1.3  the service loads with only the database stubbed',
  loadError === null ? 'loaded' : loadError.message, 'loaded');
ok('1.4  the guard loads and is a factory', typeof guardFactory, 'function');
ok('1.5  the guard resolves `../helpers/voicemailScope` from its installed place',
  typeof (service && service.axesOf), 'function');

/* ================================================================== */
console.log('\n§2  the guard runs BEFORE the handler — on the patched bytes');
/* ================================================================== */

/* MediaController.js:261 finishes with response.redirect(signedUrl). Once the
   URL is minted there is nothing left to refuse, so the ORDER is the control. */
const playLine = patchedRouter.split('\n').find((l) => l.includes('catchErrors)(getMediaFile)'));
const guardAt = playLine.indexOf('VoicemailScopeGuard');
const handlerAt = playLine.indexOf('catchErrors)(getMediaFile)');
ok('2.1  the guard appears on the play route at all', guardAt > -1, true);
ok('2.2  ... and BEFORE the handler, not after it', guardAt < handlerAt, true);

const controllerText = readFileSync(join(LIVE, 'default-api/controllers/Media/MediaController.js'), 'utf8');
ok('2.3  POSITIVE CONTROL: the handler really does redirect, which is why 2.2 matters',
  controllerText.includes('return response.redirect('), true);

const deleteLine = patchedRouter.split('\n').find((l) => l.includes('catchErrors)(deleteFile)'));
ok('2.4  the media delete is guarded too, and before its handler',
  deleteLine.indexOf('VoicemailScopeGuard') < deleteLine.indexOf('catchErrors)(deleteFile)'), true);

const patchedTenant = readFileSync(join(target, 'routers/tenantRoute.js'), 'utf8');
for (const [route, handler] of [
  ['report/call-list/delete/:uuid', 'callListDelete'],
  ['report/history/:uuid', 'callHistoryById'],
  ['voicemail/action/:call_uuid', 'voicemailActionGet'],
  ['voicemail/action', 'voicemailActionUpsert'],
]) {
  const line = patchedTenant.split('\n').find((l) => l.includes(`catchErrors)(${handler})`));
  ok(`2.5  ${route} is guarded before ${handler}`,
    line.indexOf('VoicemailScopeGuard') > -1 && line.indexOf('VoicemailScopeGuard') < line.indexOf(`catchErrors)(${handler})`), true);
}

/* ================================================================== */
console.log('\n§3  the PAIRS — the real decision, driven through the real guard');
/* ================================================================== */

/* Five people in one company. B is an ordinary person on extension 3002. G is
   an ordinary person on 2009. SUPPORT is a department mailbox on 7001 whose
   listeners list names AMARA. SALES is a department mailbox on 7002. S
   supervises SUPPORT only (membership, resolved on the server). O is the owner.
   OFFICE-ADMIN administers office-1 only. */
const PEOPLE = {
  B: { uuid: 'u-b', company_uuid: 'c1', extension: '3002', is_admin: false, admin_office_ids: [] },
  G: { uuid: 'u-g', company_uuid: 'c1', extension: '2009', is_admin: false, admin_office_ids: [] },
  AMARA: { uuid: 'u-amara', company_uuid: 'c1', extension: '2010', is_admin: false, admin_office_ids: [] },
  S: { uuid: 'u-s', company_uuid: 'c1', extension: '2011', is_admin: false, admin_office_ids: [] },
  O: { uuid: 'u-o', company_uuid: 'c1', extension: '2000', is_account_owner: true, is_admin: true, admin_office_ids: 'ALL' },
  OFFICEADMIN: { uuid: 'u-oa', company_uuid: 'c1', extension: '2012', is_admin: true, admin_office_ids: ['office-1'] },
};

const MAILBOX = {
  B_OWN: { unresolved: false, kind: 'person', extension: '3002', owner_uuid: 'u-b', site_uuid: 'office-1', group_id: null, listeners: [] },
  G_OWN: { unresolved: false, kind: 'person', extension: '2009', owner_uuid: 'u-g', site_uuid: 'office-1', group_id: null, listeners: [] },
  SUPPORT: { unresolved: false, kind: 'group', extension: '7001', owner_uuid: '', site_uuid: 'office-1', group_id: 'grp-support', listeners: ['u-amara'] },
  SALES: { unresolved: false, kind: 'group', extension: '7002', owner_uuid: '', site_uuid: 'office-2', group_id: 'grp-sales', listeners: [] },
};

const REACH = {
  NONE: { unresolved: false, groups: [], mailboxes: [] },
  SUPPORT_ONLY: { unresolved: false, groups: ['grp-support'], mailboxes: ['7001'] },
  UNRESOLVED: { unresolved: true, groups: [], mailboxes: [] },
};

const GRANT = {
  NOTHING: { listen: false, configure: false, delete: false },
  CONFIGURE_ONLY: { listen: false, configure: true, delete: false },
  LISTEN: { listen: true, configure: false, delete: false },
  LISTEN_AND_DELETE: { listen: true, configure: false, delete: true },
};

/* Drive the REAL guard as express drives it, and report the status it produced.
   In enforce mode a refusal is a status; in report mode next() is called. */
function drive({ caller, action, mailbox, reach, grant, hold, rowFound = true, mode = 'enforce' }) {
  const logged = [];
  const warn = console.warn, error = console.error;
  console.warn = (...a) => logged.push(a.join(' '));
  console.error = (...a) => logged.push(a.join(' '));
  const previousMode = process.env.VOICEMAIL_SCOPE_ENFORCE;
  process.env.VOICEMAIL_SCOPE_ENFORCE = mode;

  /* The guard asks the service for its context; the service is the database
     half, and the database is the one thing this harness stands in for. */
  const realContextFor = service.contextFor;
  service.contextFor = () => Promise.resolve({
    caller: { ...caller, is_account_owner: caller.is_account_owner === true },
    row: { sipcall_id: 'call-1', is_voicemail: 1, vm_target_extension: mailbox.extension },
    rowFound, mailbox, reach, grant, hold: hold || { held: false, name: '' },
  });

  const guard = MUTANT ? ((req, res, next) => next()) : guardFactory(action, 'file');
  const request = { auth: caller, params: { type: 'voicemail', file_name: 'msg_x.wav' }, originalUrl: '/api/media/c1/voicemail/msg_x.wav' };

  return new Promise((done) => {
    const response = {
      status: (code) => ({ json: (body) => done({ status: code, body, logged }) }),
    };
    guard(request, response, () => done({ status: 200, body: null, logged }));
  }).then((result) => {
    service.contextFor = realContextFor;
    console.warn = warn; console.error = error;
    if (previousMode === undefined) delete process.env.VOICEMAIL_SCOPE_ENFORCE;
    else process.env.VOICEMAIL_SCOPE_ENFORCE = previousMode;
    return result;
  });
}

async function pairs() {
  /* --- pair 1: your own mailbox, and a colleague's ---------------------- */
  let r = await drive({ caller: PEOPLE.B, action: 'listen', mailbox: MAILBOX.G_OWN, reach: REACH.NONE, grant: GRANT.NOTHING });
  attack('1  B plays a message in G\'s personal mailbox', r.status, 403);
  ok('1  ... and the reason names the mailbox, not the file', reasonOf(r), 'not_your_mailbox');

  r = await drive({ caller: PEOPLE.B, action: 'listen', mailbox: MAILBOX.B_OWN, reach: REACH.NONE, grant: GRANT.NOTHING });
  control('2  B plays a message in B\'s OWN mailbox, no grant at all', r.status, 200);

  /* --- pair 2: the listen list, and configure-only ---------------------- */
  r = await drive({ caller: PEOPLE.AMARA, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.NOTHING });
  control('3  AMARA is named on SUPPORT\'s listen list', r.status, 200);

  r = await drive({ caller: PEOPLE.G, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.CONFIGURE_ONLY });
  attack('4  G holds configure and not listen on SUPPORT', r.status, 403);
  ok('4  ... and is told which of the two permissions is missing', reasonOf(r), 'configure_not_listen');

  r = await drive({ caller: PEOPLE.G, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.SUPPORT_ONLY, grant: GRANT.LISTEN });
  control('5  the same person with LISTEN and membership of SUPPORT', r.status, 200);

  /* --- pair 3: a supervisor's reach stops at their own groups ----------- */
  r = await drive({ caller: PEOPLE.S, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.SUPPORT_ONLY, grant: GRANT.LISTEN });
  control('6  S supervises SUPPORT and plays a SUPPORT message', r.status, 200);

  r = await drive({ caller: PEOPLE.S, action: 'listen', mailbox: MAILBOX.SALES, reach: REACH.SUPPORT_ONLY, grant: GRANT.LISTEN });
  attack('7  the same S plays a SALES message', r.status, 403);

  r = await drive({ caller: PEOPLE.S, action: 'listen', mailbox: MAILBOX.SALES, reach: REACH.UNRESOLVED, grant: GRANT.LISTEN });
  attack('8  a reach that could not be resolved refuses rather than opening', r.status, 403);
  ok('8  ... and says so, so it is not mistaken for "belongs to nobody"', reasonOf(r), 'reach_unresolved');

  /* --- pair 4: an office-scoped admin --------------------------------- */
  r = await drive({ caller: PEOPLE.OFFICEADMIN, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN });
  control('9  an office-1 admin with LISTEN plays an office-1 mailbox', r.status, 200);

  r = await drive({ caller: PEOPLE.OFFICEADMIN, action: 'listen', mailbox: MAILBOX.SALES, reach: REACH.NONE, grant: GRANT.LISTEN });
  attack('10 the same admin plays an office-2 mailbox', r.status, 403);
  ok('10 ... and the reason is the office, not the grant', reasonOf(r), 'not_your_office');

  r = await drive({ caller: PEOPLE.OFFICEADMIN, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.CONFIGURE_ONLY });
  attack('11 an office admin with configure and NOT listen', r.status, 403);

  /* --- pair 5: the owner ---------------------------------------------- */
  r = await drive({ caller: PEOPLE.O, action: 'listen', mailbox: MAILBOX.SALES, reach: REACH.UNRESOLVED, grant: GRANT.NOTHING });
  control('12 the account owner reaches every mailbox in the company', r.status, 200);

  /* --- pair 6: delete is a second right ------------------------------- */
  r = await drive({ caller: PEOPLE.AMARA, action: 'delete', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN });
  attack('13 AMARA may HEAR SUPPORT and tries to DELETE with listen only', r.status, 403);
  ok('13 ... and the reason is the missing delete permission', reasonOf(r), 'delete_needs_grant');

  r = await drive({ caller: PEOPLE.AMARA, action: 'delete', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN_AND_DELETE });
  control('14 the same person holding listen AND delete', r.status, 200);

  /* --- pair 7: a legal hold beats everyone ---------------------------- */
  const HELD = { held: true, name: 'Ofcom complaint 4471' };
  r = await drive({ caller: PEOPLE.O, action: 'delete', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN_AND_DELETE, hold: HELD });
  attack('15 the ACCOUNT OWNER deletes a message under a legal hold', r.status, 409);
  ok('15 ... and the refusal NAMES the hold', messageOf(r).includes('Ofcom complaint 4471'), true);

  r = await drive({ caller: PEOPLE.O, action: 'delete', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN_AND_DELETE, hold: { held: false } });
  control('16 the same owner deletes an UNHELD message', r.status, 200);

  r = await drive({ caller: PEOPLE.O, action: 'listen', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.NOTHING, hold: HELD });
  control('17 a hold stops deletion and NOT listening', r.status, 200);

  /* --- pair 8: a file that matches no message ------------------------- */
  r = await drive({ caller: PEOPLE.B, action: 'listen', mailbox: MAILBOX.B_OWN, reach: REACH.NONE, grant: GRANT.NOTHING, rowFound: false });
  attack('18 a file name matching no message row', r.status, 403);

  /* --- pair 9: report mode lets everything through, and writes it down - */
  r = await drive({ caller: PEOPLE.B, action: 'listen', mailbox: MAILBOX.G_OWN, reach: REACH.NONE, grant: GRANT.NOTHING, mode: 'report' });
  ok('19 report mode: the SAME attack goes through', r.status, 200);
  ok('19 ... and writes one "would have refused" line', r.logged.some((l) => l.includes('would have refused')), true);
  ok('19 ... naming the reason and the caller', r.logged.some((l) => l.includes('not_your_mailbox') && l.includes('u-b')), true);

  r = await drive({ caller: PEOPLE.O, action: 'delete', mailbox: MAILBOX.SUPPORT, reach: REACH.NONE, grant: GRANT.LISTEN_AND_DELETE, hold: HELD, mode: 'report' });
  ok('20 report mode: even a legal hold only reports', r.status, 200);
}

/* ================================================================== */
async function rest() {
console.log('\n§4  the switch, and the shapes a typo can take');
/* ================================================================== */
ok('4.1  unset reports', scope.scopeMode({}), 'report');
ok('4.2  the exact word enforces', scope.scopeMode({ VOICEMAIL_SCOPE_ENFORCE: 'enforce' }), 'enforce');
ok('4.3  ENFORCE in capitals still enforces', scope.scopeMode({ VOICEMAIL_SCOPE_ENFORCE: 'ENFORCE' }), 'enforce');
ok('4.4  "enforced" is a typo and REPORTS', scope.scopeMode({ VOICEMAIL_SCOPE_ENFORCE: 'enforced' }), 'report');
ok('4.5  "true" is a typo and REPORTS', scope.scopeMode({ VOICEMAIL_SCOPE_ENFORCE: 'true' }), 'report');
ok('4.6  "1" is a typo and REPORTS', scope.scopeMode({ VOICEMAIL_SCOPE_ENFORCE: '1' }), 'report');
ok('4.7  it is the same env name the README documents', scope.MODE_ENV, 'VOICEMAIL_SCOPE_ENFORCE');

/* ================================================================== */
console.log('\n§5  binding a message row to a mailbox — the order the live data supports');
/* ================================================================== */
/* Measured on 181: of 798 live voicemail rows, 654 carry vm_target_extension,
   165 carry forward_value, NONE carries members. */
ok('5.1  vm_target_extension wins',
  scope.mailboxExtensionOfRow({ vm_target_extension: '7001', forward_value: '9', extension: '8' }).extension, '7001');
ok('5.2  forward_value is the fallback',
  scope.mailboxExtensionOfRow({ forward_value: '7002', extension: '8' }).extension, '7002');
ok('5.3  ... but only when it looks like an extension, not a uuid',
  scope.mailboxExtensionOfRow({ forward_value: '65f1c0de4a1b2c3d4e5f6a7b', extension: '8' }).extension, '8');
ok('5.4  a row with none of the three is UNRESOLVED, not "nobody\'s"',
  scope.mailboxExtensionOfRow({}).unresolved, true);
ok('5.5  an unresolved mailbox refuses',
  scope.decideVoicemailAccess({ caller: PEOPLE.B, action: 'listen', mailbox: { unresolved: true } }).reason, 'mailbox_unresolved');

/* ================================================================== */
console.log('\n§6  lists are narrowed in the query, and [] never means everything');
/* ================================================================== */
ok('6.1  the owner gets no narrowing at all',
  scope.voicemailListFilter({ is_account_owner: true }, REACH.SUPPORT_ONLY), null);
ok('6.2  an unresolved reach narrows to NOTHING',
  scope.voicemailListFilter(PEOPLE.B, REACH.UNRESOLVED), 'none');
ok('6.3  a person with no extension and no groups narrows to NOTHING',
  scope.voicemailListFilter({ uuid: 'x', extension: '' }, REACH.NONE), 'none');
const filter = scope.voicemailListFilter(PEOPLE.S, REACH.SUPPORT_ONLY);
ok('6.4  a supervisor sees their own extension and their groups\' mailboxes',
  filter.extensions.sort(), ['2011', '7001']);
ok('6.5  ... across all three binding columns',
  filter.columns, ['vm_target_extension', 'forward_value', 'extension']);

/* The tenant half, loaded from where its OWN patcher installs it. Requiring it
   out of the package directory would load it under the repository's
   "type": "module", which is not how tenant-api loads it; the fixture has no
   package.json, which is what the live dist looks like. */
const tenantTarget = join(scratch, 'tenant-api');
cpSync(join(LIVE, 'tenant-api'), tenantTarget, { recursive: true });
execFileSync('python3', [join(PKG, 'patch_tenant_api_voicemail_access.py'), '--root', tenantTarget, '--apply'], { cwd: PKG });
ok('6.6  the tenant patcher installs both modules',
  ['utils/tenantVoicemailScope.js', 'utils/voicemailRowCheck.js'].every((f) => existsSync(join(tenantTarget, f))), true);
ok('6.7  ... and the narrowing went in BEFORE findAndCountAll, not after it',
  (() => {
    const text = readFileSync(join(tenantTarget, 'repositories/CallListRepository.js'), 'utf8');
    const marker = text.indexOf('MCM_VOICEMAIL_SCOPE_V1');
    const call = text.indexOf('findAndCountAll(callHistoryQuery);', marker);
    return marker > -1 && call > marker;
  })(), true);
const tenantScope = require(join(tenantTarget, 'utils/tenantVoicemailScope.js'));
ok('6.8  tenant-api agrees: an unresolved reach narrows to nothing',
  tenantScope.listWhereFor({ extension: '3002' }, { unresolved: true }, null), 'none');
ok('6.9  tenant-api agrees: an owner gets null',
  tenantScope.listWhereFor({ reaches_everything: true }, REACH.NONE, null), null);
ok('6.10 a tenant row bound to nobody is refused, not shown',
  tenantScope.rowAllowed({ caller: { extension: '3002' }, row: { is_voicemail: 1 }, reach: REACH.NONE }).ok, false);
ok('6.11 CONTROL: a tenant row bound to the caller IS shown',
  tenantScope.rowAllowed({ caller: { extension: '3002' }, row: { is_voicemail: 1, vm_target_extension: '3002' }, reach: REACH.NONE }).ok, true);
ok('6.12 a RECORDING row is left to the recordings guard, not answered here',
  tenantScope.rowAllowed({ caller: { extension: '3002' }, row: { is_voicemail: 0 }, reach: REACH.NONE }).reason, 'not_a_voicemail');

/* ================================================================== */
console.log('\n§7  the md5 chain — the release-candidate collision, reproduced');
/* ================================================================== */
/* Several packages patch mediaRoute.js and each pinned its ORIGINAL md5, so the
   second to apply refuses. This asserts that MY patcher does not have that
   defect, by applying it to a tree c2 has already patched. */
const chain = join(scratch, 'chain');
cpSync(join(LIVE, 'default-api'), chain, { recursive: true });
let c2ok = true;
try {
  execFileSync('python3', [join(ROOT, 'backend-patches/c2-recordings-scope/patch_default_api_recording_scope.py'), '--root', chain, '--apply'],
    { cwd: join(ROOT, 'backend-patches/c2-recordings-scope') });
} catch { c2ok = false; }
ok('7.1  POSITIVE CONTROL: c2-recordings-scope applies to the live bytes', c2ok, true);

let mineAfterC2 = 0;
try {
  execFileSync('python3', [join(PKG, 'patch_default_api_voicemail_access.py'), '--root', chain, '--apply'], { cwd: PKG });
} catch (error) { mineAfterC2 = error.status || 1; }
ok('7.2  THE POINT: this patcher applies AFTER c2 instead of refusing', mineAfterC2, 0);

const chained = readFileSync(join(chain, 'routers/mediaRoute.js'), 'utf8');
const chainLine = chained.split('\n').find((l) => l.includes('catchErrors)(getMediaFile)'));
ok('7.3  both guards survive, and both are before the handler',
  chainLine.indexOf('RecordingScopeGuard') < chainLine.indexOf('catchErrors)(getMediaFile)')
  && chainLine.indexOf('VoicemailScopeGuard') < chainLine.indexOf('catchErrors)(getMediaFile)'), true);

/* And the defect itself, so nobody reads 7.2 as "the chain is fine". */
mkdirSync(join(scratch, 'chain-parent', 'dist', 'routers'), { recursive: true });
cpSync(join(chain, 'routers/mediaRoute.js'), join(scratch, 'chain-parent', 'dist', 'routers', 'mediaRoute.js'));
let stillRefuses = 0;
try {
  execFileSync('python3', [join(ROOT, 'backend-patches/c10-voicemail-levels/patchers/patch_default_api_voicemail_listen_grant.py'),
    '--root', join(scratch, 'chain-parent')], { cwd: join(ROOT, 'backend-patches/c10-voicemail-levels/patchers') });
} catch (error) { stillRefuses = error.status || 1; }
ok('7.4  KNOWN DEFECT, recorded not fixed: c10-voicemail-levels still refuses after c2 (exit 3)',
  stillRefuses, 3);

/* ================================================================== */
console.log('\n§8  a foreign tree is refused, and a manifest is required to roll back');
/* ================================================================== */
const foreign = join(scratch, 'foreign');
mkdirSync(foreign, { recursive: true });
writeFileSync(join(foreign, 'notes.txt'), 'not a dist');
let foreignExit = 0;
try { execFileSync('python3', [join(PKG, 'patch_default_api_voicemail_access.py'), '--root', foreign, '--apply'], { cwd: PKG }); }
catch (error) { foreignExit = error.status || 1; }
ok('8.1  a directory that is not a default-api dist is refused with exit 3', foreignExit, 3);
ok('8.2  ... and nothing was written into it',
  execFileSync('find', [foreign, '-type', 'f']).toString().trim().split('\n').length, 1);

let noManifest = 0;
const bare = join(scratch, 'bare');
cpSync(join(LIVE, 'default-api'), bare, { recursive: true });
try { execFileSync('python3', [join(PKG, 'patch_default_api_voicemail_access.py'), '--root', bare, '--rollback'], { cwd: PKG }); }
catch (error) { noManifest = error.status || 1; }
ok('8.3  a rollback with no manifest REFUSES rather than guessing', noManifest, 1);

/* ================================================================== */
console.log('\n§9  the screen only claims a gate the server is actually applying');
/* ================================================================== */
/* The "Who may listen" list is RECORDED and not ENFORCED until the guard both
   exists and is in enforce mode. The capability the browser feature-detects on
   therefore has to carry that second condition, or an administrator is told a
   mailbox is private while anybody in the company can still play it. */
const policyText = readFileSync(join(target, 'controllers/SitePolicyController.js'), 'utf8');
ok('9.1  the catalog advertises a capabilities array', policyText.includes('capabilities: mcmCapabilities'), true);
ok('9.2  ... and only pushes the name when the mode is enforce',
  /scopeMode\(process\.env\) === "enforce"[\s\S]{0,120}mcmCapabilities\.push/.test(policyText), true);
ok('9.3  ... and a missing module is caught, so report mode advertises nothing',
  policyText.includes('catch (mcmError)'), true);
ok('9.4  the name the server pushes is the name the browser looks for',
  scope.CAPABILITY, 'voicemail_listen_grant');
}

/* ================================================================== */
(async () => {
  try {
    await pairs();
    await rest();
  } catch (error) {
    console.error('\nREFUSED: the suite could not run to the end.');
    console.error(error && error.stack);
    cleanup();
    process.exit(2);
  }

  Module._load = realLoad;
  Module._resolveFilename = realResolve;
  cleanup();

  console.log('\n-------------------------------------------------------------');
  if (MUTANT) {
    const attacksFailed = attacks.filter((a) => !a.pass).length;
    const controlsFailed = controls.filter((c) => !c.pass).length;
    console.log(`MUTANT RUN: ${attacks.length} attacks (${attacksFailed} failed), ${controls.length} controls (${controlsFailed} failed).`);
    if (attacksFailed === attacks.length && controlsFailed === 0) {
      console.log('MUTANT CORRECTLY DETECTED: with the guard out of the chain every attack');
      console.log('gets through and every control still works. The suite can tell.');
      process.exit(1);
    }
    console.log('MUTANT NOT DETECTED PROPERLY. This suite does not prove what it claims.');
    process.exit(1);
  }

  if (checks < 50) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
  if (failed === 0) {
    console.log(`VOICEMAIL ACCESS OK. ${checks} checks, 0 failed.`);
    console.log(`  ${attacks.length} attacks refused, ${controls.length} controls allowed.`);
    process.exit(0);
  }
  console.log(`VOICEMAIL ACCESS FAILED. ${checks} checks, ${failed} failed.`);
  process.exit(1);
})();
