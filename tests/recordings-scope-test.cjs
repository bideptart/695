/* C2 — the recording and voicemail scope, driven through the REAL live handlers.
 *
 * WHY THIS IS NOT A UNIT TEST OF A PURE FUNCTION. The decision layer was
 * already tested and the recordings were still open to everybody, because
 * nothing on 181 called it. So this file does not import a decision and check
 * it. It takes the actual compiled bytes read off 104.194.8.181 on 21 Sep 2026
 * (backend-patches/c2-recordings-scope/live-bytes/), runs the dist patchers
 * over a copy of them, lifts the real handlers out of the patched result and
 * drives requests through them.
 *
 * EVERY REFUSAL HAS ITS CONTROL. A 403 on its own only proves the endpoint is
 * broken. Each attack below is paired with the same call made by somebody who
 * genuinely should get the file, and that pair must come back 403 / 200.
 *
 * IT MUST BE ABLE TO FAIL. §0 builds the same rig with the guard taken out of
 * the chain and requires the attack to succeed there. Run the whole file with
 * MCM_C2_MUTANT=1 and it must exit non-zero.
 *
 * Run: node tests/recordings-scope-test.cjs   (0 = pass, 2 = could not run)
 */

const assert = require('node:assert');
const { existsSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { join, resolve, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

/* The core gate runs this from a scratch fixture with the repository as cwd. */
const PKG = [
  resolve(process.cwd(), 'backend-patches/c2-recordings-scope'),
  resolve(__dirname, '..', 'backend-patches/c2-recordings-scope'),
].find((p) => existsSync(p));
if (!PKG) { console.error('REFUSED: backend-patches/c2-recordings-scope not found from cwd or beside this file.'); process.exit(2); }
const LIVE = join(PKG, 'live-bytes');
if (!existsSync(join(LIVE, 'MD5SUMS'))) { console.error('REFUSED: live-bytes/MD5SUMS missing.'); process.exit(2); }

const MUTANT = process.env.MCM_C2_MUTANT === '1';

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const isTrue = (label, v) => ok(label, v === true, true);

/* ================================================================== */
/* Rig: patch a copy of the live bytes, then lift what is inside it.    */
/* ================================================================== */

const scratch = mkdtempSync(join(tmpdir(), 'mcm-c2-'));
const rig = join(scratch, 'rig');
mkdirSync(rig);
cpSync(LIVE, rig, { recursive: true });

const patch = (script, root) => spawnSync('python3', [join(PKG, script), '--root', join(rig, root), '--apply'], { encoding: 'utf8' });
const p1 = patch('patch_default_api_recording_scope.py', 'default-api');
const p2 = patch('patch_tenant_api_recording_scope.py', 'tenant-api');
if (p1.status !== 0 || p2.status !== 0) {
  console.error('REFUSED: a patcher would not apply to the live bytes.');
  console.error(p1.stdout || p1.stderr); console.error(p2.stdout || p2.stderr);
  process.exit(2);
}

const readRig = (rel) => readFileSync(join(rig, rel), 'utf8');
const put = (rel, body) => { mkdirSync(dirname(join(rig, rel)), { recursive: true }); writeFileSync(join(rig, rel), body); };

/* The two dependencies the guard reaches for on a real box. Stubbed here so
   the rig can answer without MongoDB or a live tenant-api, and so each pair can
   set exactly the reach and the call row it means to test. */
const RIG = { reach: null, row: undefined, queueThrows: false };
put('default-api/services/QueueDutyScopeService.js', `
const RIG = require('./__rig');
module.exports = {
  queuesOf: async () => { if (RIG.get().queueThrows) throw new Error('mongo down'); const r = RIG.get().reach; return r && r.queues ? r.queues : []; },
  watchableQueuesOf: async (c, u, cand) => { const r = RIG.get().reach; return (r && r.queues ? r.queues : []).filter((q) => cand.indexOf(q) !== -1); },
};
`);
put('default-api/services/TenantApiService.js.rigged', '');
put('default-api/services/__rig.js', `
let state = { reach: null, row: undefined, queueThrows: false, company: undefined };
module.exports = { get: () => state, set: (s) => { state = s; } };
`);
/* TenantApiService is a patched live file; the rig swaps only the transport. */
put('default-api/services/TenantApiService.js', `
const RIG = require('./__rig');
class TenantApiService {}
TenantApiService.asked = [];
TenantApiService.callTenantApi = async (db, endpoint) => {
  TenantApiService.asked.push({ db, endpoint });
  const row = RIG.get().row;
  if (row === undefined) throw new Error('tenant-api unreachable');
  return { data: { data: { found: !!row, row: row || null } } };
};
exports.TenantApiService = TenantApiService;
`);
/* The Company row the db-name resolver reads when req.auth carries none. The
   ONLY way §9's controls can reach a row, so a control that goes 200 there
   proves the real resolution ran rather than a stub handing the name over. */
put('default-api/models/Company.js', `
const RIG = require('../services/__rig');
module.exports = { findOne: async () => {
  const c = RIG.get().company;
  if (c === 'throw') throw new Error('database down');
  return c === undefined ? { uuid: 'x', db_name: 'mcm_resolved' } : c;
} };
module.exports.default = module.exports;
`);
put('default-api/services/AuditLogService.js', `
const written = [];
module.exports = { record: (r) => written.push(r), written };
module.exports.default = module.exports;
`);

const rigState = require(join(rig, 'default-api/services/__rig.js'));
const auditLog = require(join(rig, 'default-api/services/AuditLogService.js'));
const setRig = (over) => rigState.set(Object.assign({ reach: { unresolved: false, queues: [] }, row: null, queueThrows: false, company: undefined }, over));
const tenantApi = require(join(rig, 'default-api/services/TenantApiService.js')).TenantApiService;

/* The guard and the decision module, required out of the PATCHED tree. */
const guardModule = require(join(rig, 'default-api/middlewares/RecordingScopeGuard.js'));
const scopeModule = require(join(rig, 'default-api/helpers/recordingScope.js'));

/* ------------------------------------------------------------------ */
/* Lifting a handler out of the real compiled bytes                     */
/* ------------------------------------------------------------------ */

/** The text of one assignment, from `header` to its balanced closing brace. */
function liftSource(text, header) {
  const start = text.indexOf(header);
  if (start === -1) throw new Error(`anchor not found: ${header}`);
  let i = text.indexOf('{', start);
  if (i === -1) throw new Error('no body');
  let depth = 0, inS = null, esc = false, inLine = false, inBlock = false;
  for (; i < text.length; i += 1) {
    const ch = text[i], next = text[i + 1];
    if (inLine) { if (ch === '\n') inLine = false; continue; }
    if (inBlock) { if (ch === '*' && next === '/') { inBlock = false; i += 1; } continue; }
    if (esc) { esc = false; continue; }
    if (inS) { if (ch === '\\') esc = true; else if (ch === inS) inS = null; continue; }
    /* Comments before strings: an apostrophe inside a comment is not a quote. */
    if (ch === '/' && next === '/') { inLine = true; i += 1; continue; }
    if (ch === '/' && next === '*') { inBlock = true; i += 1; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inS = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth !== 0) continue;
      /* The brace closes the body; the statement may still owe us the `)` of a
         wrapper like __awaiter(...) and its semicolon. */
      let j = i + 1;
      while (j < text.length && /[)\s]/.test(text[j])) j += 1;
      return text[j] === ';' ? text.slice(start, j + 1) : text.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced');
}

/* ================================================================== */
console.log('\n§1  the patchers put the guard where the request actually passes');
/* ================================================================== */

const mediaRouteText = readRig('default-api/routers/mediaRoute.js');
isTrue('1.1  the play route carries the guard', /RecordingScopeGuard\)\("play"\),\s*\(0, responseHelper_1\.catchErrors\)\(getMediaFile\)/.test(mediaRouteText));
isTrue('1.2  the guard runs BEFORE the handler, not after', mediaRouteText.indexOf('RecordingScopeGuard)("play")') < mediaRouteText.indexOf('catchErrors)(getMediaFile)'));
isTrue('1.3  the delete route carries the guard too', mediaRouteText.includes('RecordingScopeGuard)("delete")'));
isTrue('1.4  CONTROL: the untouched public /direct route still has no guard on it', !/direct\/:uuid\/:type\/:file_name", directTypeGuard, \(0, RecordingScopeGuard/.test(mediaRouteText));

const repoText = readRig('tenant-api/repositories/CallListRepository.js');
ok('1.5  both recording/voicemail lists narrow in the query', (repoText.match(/mcmScope\.listWhereFor/g) || []).length, 2);
isTrue('1.6  the narrowing is applied to `where` BEFORE findAndCountAll', repoText.indexOf('mcmScope.listWhereFor') < repoText.indexOf('await CallsHistory.findAndCountAll'));
isTrue('1.7  callHistoryById now reads the authUser it has always been handed', liftSource(repoText, 'CallListRepository.callHistoryById = async').includes('mcmScope.guardRow'));
isTrue('1.8  the delete check sits before the row is marked deleted', liftSource(repoText, 'CallListRepository.callHistoryDeleteById = async').indexOf('guardRow') < liftSource(repoText, 'CallListRepository.callHistoryDeleteById = async').indexOf("is_deleted: 'Y'"));
isTrue('1.9  tenant-api registers the binding lookup default-api asks for', readRig('tenant-api/routers/api.js').includes('report/recording-row'));

/* ================================================================== */
console.log('\n§2  the REAL live getMediaFile, driven behind the REAL guard');
/* ================================================================== */

/* The live handler, lifted out of the real MediaController bytes. */
const mediaControllerText = readRig('default-api/controllers/Media/MediaController.js');
const getMediaFileSrc = liftSource(mediaControllerText, 'this.getMediaFile = (request, response)');
const makeGetMediaFile = new Function(
  'ResponseModel_1', 'MediaApiService_1', 'path_1', 'commonUtils_1', 'axios_1', '__awaiter',
  `const self = {}; (function () { ${getMediaFileSrc} }).call(self); return self.getMediaFile;`
);
const getMediaFile = makeGetMediaFile(
  { ResponseModel: function (b) { Object.assign(this, b); } },
  { MediaApiService: { callMediaApi: async () => ({ data: { data: { result: { url: 'https://media.example/file' } } } }) }, MediaApiError: class extends Error {} },
  { default: { extname: (f) => (String(f).includes('.') ? '.' + String(f).split('.').pop() : '') } },
  { getMimeType: () => 'audio/wav' },
  { default: { get: async () => ({ data: Buffer.from('') }) } },
  function (t, a, P, gen) { const g = gen.apply(t, a); const step = (r) => r.done ? Promise.resolve(r.value) : Promise.resolve(r.value).then((v) => step(g.next(v)), (e) => step(g.throw(e))); return step(g.next()); }
);

const COMPANY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';

const res = () => {
  const r = { code: 200, body: null, redirected: null };
  r.status = (c) => { r.code = c; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.redirect = (u) => { r.redirected = u; r.code = 302; return r; };
  r.setHeader = () => {};
  return r;
};

/** One request all the way through: guard, then the live handler. */
async function fetchRecording(auth, fileName, opts = {}) {
  setRig(opts);
  const request = { params: { uuid: COMPANY, type: opts.type || 'recording', file_name: fileName }, auth, originalUrl: `/api/media/${COMPANY}/recording/${fileName}` };
  const response = res();
  const guard = guardModule.RecordingScopeGuard(opts.action || 'play');
  await new Promise((done) => {
    const next = () => { Promise.resolve(getMediaFile(request, response)).then(done, done); };
    /* §0's mutant: the guard is simply not in the chain, which is exactly the
       shape the platform is in today. */
    if (MUTANT || opts.mutant) return next();
    const finish = guard(request, response, next);
    setTimeout(() => { if (response.code !== 200 || response.body || response.redirected) done(); }, 0);
    Promise.resolve(finish).catch(done);
    setTimeout(done, 25);
  });
  return response;
}

const owner = { uuid: 'own', company_uuid: COMPANY, extension: '1000', roles: 'ADMIN', is_account_owner: true, db_name: 'mcm_test' };
const ccAdmin = { uuid: 'cca', company_uuid: COMPANY, extension: '1001', roles: 'AGENT', db_name: 'mcm_test' };
const supervisorA = { uuid: 'supA', company_uuid: COMPANY, extension: '2001', roles: 'AGENT', db_name: 'mcm_test' };
const agentB = { uuid: 'agB', company_uuid: COMPANY, extension: '3002', roles: 'AGENT', db_name: 'mcm_test' };

const salesRow = { sipcall_id: 'call-sales', forward_type: 'QUEUE', forward_value: SALES, extension: '2009', destination_number: '', members: '2009', is_voicemail: 0 };
const supportRow = { sipcall_id: 'call-support', forward_type: 'QUEUE', forward_value: SUPPORT, extension: '4004', destination_number: '', members: '4004', is_voicemail: 0 };
const bOwnRow = { sipcall_id: 'call-b', forward_type: '', forward_value: '', extension: '3002', destination_number: '', members: '3002', is_voicemail: 0 };

async function pair(label, attack, control) {
  const a = await attack();
  const c = await control();
  ok(`${label} — ATTACK refused`, a.code, 403);
  ok(`${label} — CONTROL allowed`, c.code === 200 || c.code === 302, true);
}

(async () => {
  process.env.RECORDING_SCOPE_ENFORCE = 'enforce';

  /* ---------------------------------------------------------------- */
  console.log('\n§0  the rig can fail — with the guard out of the chain the attack succeeds');
  /* ---------------------------------------------------------------- */
  const bare = await fetchRecording(supervisorA, 'x.wav', { reach: { unresolved: false, queues: [SALES] }, row: supportRow, mutant: true });
  isTrue('0.1  guard removed: a supervisor DOES reach another queue\'s recording (today\'s platform)', bare.code === 200 || bare.code === 302);
  const guarded = await fetchRecording(supervisorA, 'x.wav', { reach: { unresolved: false, queues: [SALES] }, row: supportRow });
  ok('0.2  guard in place: the same call is refused', guarded.code, 403);

  console.log('\n§2  pairs through the real handler');
  await pair('2.1  supervisor of SALES -> a SUPPORT recording / a SALES recording',
    () => fetchRecording(supervisorA, 'support.wav', { reach: { unresolved: false, queues: [SALES] }, row: supportRow }),
    () => fetchRecording(supervisorA, 'sales.wav', { reach: { unresolved: false, queues: [SALES] }, row: salesRow }));

  await pair('2.2  ordinary agent -> a colleague\'s recording / their own',
    () => fetchRecording(agentB, 'sales.wav', { reach: { unresolved: false, queues: [] }, row: salesRow }),
    () => fetchRecording(agentB, 'mine.wav', { reach: { unresolved: false, queues: [] }, row: bOwnRow }));

  await pair('2.3  contact-centre admin of BOTH -> reach is what the server says, not the request',
    () => fetchRecording(ccAdmin, 'support.wav', { reach: { unresolved: false, queues: [SALES] }, row: supportRow }),
    () => fetchRecording(ccAdmin, 'support.wav', { reach: { unresolved: false, queues: [SALES, SUPPORT] }, row: supportRow }));

  const ownerGets = await fetchRecording(owner, 'anything.wav', { reach: { unresolved: false, queues: [] }, row: supportRow });
  isTrue('2.4  CONTROL: the account owner still reaches every recording in the company', ownerGets.code === 200 || ownerGets.code === 302);

  const noRow = await fetchRecording(supervisorA, 'ghost.wav', { reach: { unresolved: false, queues: [SALES] }, row: null });
  ok('2.5  a file with no call row behind it is refused, not served', noRow.code, 403);

  const lookupDown = await fetchRecording(supervisorA, 'sales.wav', { reach: { unresolved: false, queues: [SALES] }, row: undefined });
  ok('2.6  the call lookup failing fails CLOSED', lookupDown.code, 403);

  const reachDown = await fetchRecording(supervisorA, 'sales.wav', { reach: { unresolved: true, queues: [] }, row: salesRow });
  ok('2.7  the membership lookup failing fails CLOSED', reachDown.code, 403);

  const guessed = await fetchRecording(agentB, 'sales.wav', { reach: { unresolved: false, queues: [] }, row: salesRow });
  ok('2.8  IDOR: knowing the file name is not enough, the row decides', guessed.code, 403);

  /* ---------------------------------------------------------------- */
  console.log('\n§3  voicemail — configure and listen are two grants');
  /* ---------------------------------------------------------------- */
  const groupMailboxRow = { sipcall_id: 'vm-1', forward_type: 'VOICEMAILGROUP', forward_value: 'sales-box', extension: '9001', members: '9001', is_voicemail: 1 };
  const ownMailboxRow = { sipcall_id: 'vm-2', forward_type: 'VOICEMAIL', forward_value: '3002', extension: '3002', members: '3002', is_voicemail: 1 };

  const configureOnly = Object.assign({}, agentB, { voicemail_grant: { configure: true, listen: false } });
  const listenGrant = Object.assign({}, agentB, { voicemail_grant: { configure: false, listen: true } });

  await pair('3.1  configure-only -> a group mailbox message / the same with the listen grant',
    () => fetchRecording(configureOnly, 'vm1.wav', { type: 'voicemail', reach: { unresolved: false, queues: [] }, row: groupMailboxRow }),
    () => fetchRecording(listenGrant, 'vm1.wav', { type: 'voicemail', reach: { unresolved: false, queues: [] }, row: groupMailboxRow }));

  const ownBox = await fetchRecording(configureOnly, 'vm2.wav', { type: 'voicemail', reach: { unresolved: false, queues: [] }, row: ownMailboxRow });
  isTrue('3.2  CONTROL: a person\'s own mailbox is always theirs, grant or no grant', ownBox.code === 200 || ownBox.code === 302);

  ok('3.3  the two keys are separate strings, not one', scopeModule.MAILBOX_CONFIGURE_KEY === scopeModule.MAILBOX_LISTEN_KEY, false);

  /* ---------------------------------------------------------------- */
  console.log('\n§4  delete is admin-level, and a refusal is written down');
  /* ---------------------------------------------------------------- */
  auditLog.written.length = 0;
  const supDelete = await fetchRecording(supervisorA, 'sales.wav', { action: 'delete', reach: { unresolved: false, queues: [SALES] }, row: salesRow });
  ok('4.1  a supervisor may hear their queue\'s call but may not destroy it', supDelete.code, 403);
  const ownerDelete = await fetchRecording(owner, 'sales.wav', { action: 'delete', reach: { unresolved: false, queues: [] }, row: salesRow });
  isTrue('4.2  CONTROL: the account owner may', ownerDelete.code === 200 || ownerDelete.code === 302);
  {
    ok('4.3  the refusal reached the audit trail with outcome=failure', auditLog.written.filter((r) => r.outcome === 'failure').length > 0, true);
  }

  /* ---------------------------------------------------------------- */
  console.log('\n§5  report mode — everything through, everything logged');
  /* ---------------------------------------------------------------- */
  process.env.RECORDING_SCOPE_ENFORCE = 'report';
  const warned = [];
  const realWarn = console.warn;
  console.warn = (...a) => { warned.push(a.join(' ')); };
  const reported = await fetchRecording(supervisorA, 'support.wav', { reach: { unresolved: false, queues: [SALES] }, row: supportRow });
  console.warn = realWarn;
  isTrue('5.1  report mode lets the request through', reported.code === 200 || reported.code === 302);
  {
    isTrue('5.2  ... and says it would have refused, with the reason', warned.some((l) => l.includes('would have refused') && l.includes('not_your_queue')));
    isTrue('5.3  ... naming the caller', warned.some((l) => l.includes('supA')));
  }
  ok('5.4  an unset switch reports, it does not refuse', scopeModule.scopeMode({}), 'report');
  ok('5.5  a misspelt switch reports too', scopeModule.scopeMode({ RECORDING_SCOPE_ENFORCE: 'Enforced' }), 'report');
  ok('5.6  only the exact word enforces', scopeModule.scopeMode({ RECORDING_SCOPE_ENFORCE: 'enforce' }), 'enforce');
  process.env.RECORDING_SCOPE_ENFORCE = 'enforce';

  /* ---------------------------------------------------------------- */
  console.log('\n§6  the REAL callHistoryById and callHistoryDeleteById, lifted from the patched repository');
  /* ---------------------------------------------------------------- */
  const tenantScope = require(join(rig, 'tenant-api/utils/tenantRecordingScope.js'));
  const sequelizeStub = { Op: { or: Symbol('or'), and: Symbol('and'), in: Symbol('in'), gt: Symbol('gt') }, fn: (...a) => ({ fn: a }), col: (c) => ({ col: c }), literal: (s) => ({ literal: s }), Sequelize: { where: (a, b) => ({ where: [a, b] }) } };

  const liftRepo = (header, rows) => {
    const src = liftSource(repoText, header);
    const factory = new Function('database_1', 'CallHistoryModel_1', 'CallHistoryOld_1', 'sequelize_1', 'require', 'console', 'process',
      `const CallListRepository = {}; ${src}; return CallListRepository;`);
    const model = {
      findAll: async () => rows.map((r) => ({ dataValues: r, setDataValue: () => {}, ...r })),
      findOne: async () => (rows[0] ? { dataValues: rows[0], update: async () => { rows[0].is_deleted = 'Y'; } } : null),
    };
    return factory(
      { default: () => ({}) },
      { initCallsHistoryModel: () => model },
      { CallHistoryModel: () => model },
      sequelizeStub,
      (spec) => (spec.includes('tenantRecordingScope') ? tenantScope : require(spec)),
      console, process
    );
  };

  const tUser = (over) => Object.assign({ userUuid: 'u', companyUuid: COMPANY, roles: 'AGENT', extension: '3002', queueReach: { unresolved: false, queues: [] } }, over);
  const call = async (repo, method, user, uuid) => {
    try { await repo[method]('db', user, uuid, {}); return 200; }
    catch (error) { return error.status || 500; }
  };

  const byIdSales = liftRepo('CallListRepository.callHistoryById = async', [salesRow]);
  const byIdOwn = liftRepo('CallListRepository.callHistoryById = async', [bOwnRow]);
  ok('6.1  ATTACK: an agent asking for a colleague\'s call by its id', await call(byIdSales, 'callHistoryById', tUser({}), 'call-sales'), 403);
  ok('6.2  CONTROL: the same agent asking for their own call', await call(byIdOwn, 'callHistoryById', tUser({}), 'call-b'), 200);
  ok('6.3  ATTACK: a supervisor of SALES asking for a SUPPORT call',
    await call(liftRepo('CallListRepository.callHistoryById = async', [supportRow]), 'callHistoryById', tUser({ extension: '2001', queueReach: { unresolved: false, queues: [SALES] } }), 'call-support'), 403);
  ok('6.4  CONTROL: the same supervisor asking for a SALES call',
    await call(byIdSales, 'callHistoryById', tUser({ extension: '2001', queueReach: { unresolved: false, queues: [SALES] } }), 'call-sales'), 200);
  ok('6.5  CONTROL: the account owner asking for either',
    await call(liftRepo('CallListRepository.callHistoryById = async', [supportRow]), 'callHistoryById', tUser({ roles: 'ADMIN' }), 'call-support'), 200);

  const delRow = Object.assign({}, salesRow);
  const delRepo = liftRepo('CallListRepository.callHistoryDeleteById = async', [delRow]);
  const delCall = async (repo, user) => { try { await repo.callHistoryDeleteById('db', user, 'call-sales'); return 200; } catch (e) { return e.status || 500; } };
  ok('6.6  ATTACK: a supervisor deleting their own queue\'s call', await delCall(delRepo, tUser({ extension: '2001', queueReach: { unresolved: false, queues: [SALES] } })), 403);
  ok('6.7  ... and the row was NOT marked deleted', delRow.is_deleted, undefined);
  const delRow2 = Object.assign({}, salesRow);
  ok('6.8  CONTROL: the account owner deleting it', await delCall(liftRepo('CallListRepository.callHistoryDeleteById = async', [delRow2]), tUser({ roles: 'ADMIN' })), 200);
  ok('6.9  ... and that one WAS marked deleted', delRow2.is_deleted, 'Y');

  /* ---------------------------------------------------------------- */
  console.log('\n§7  the list narrows IN THE QUERY, and empty is never everything');
  /* ---------------------------------------------------------------- */
  const caller = (over) => tenantScope.callerFromUser(tUser(over));
  ok('7.1  account owner / company admin: no narrowing', tenantScope.listWhereFor(caller({ roles: 'ADMIN' }), { unresolved: false, queues: [] }, sequelizeStub), null);
  ok('7.2  supervisor: their queues OR their own calls', tenantScope.listScopeSummary(caller({ extension: '2001', queueReach: null }), { unresolved: false, queues: [SALES] }).scope, 'queues');
  ok('7.3  ordinary person: their own calls only', tenantScope.listScopeSummary(caller({}), { unresolved: false, queues: [] }).scope, 'own');
  ok('7.4  nobody: an empty reach and no extension narrows to NOTHING, not to everything',
    tenantScope.listWhereFor(caller({ extension: '' }), { unresolved: false, queues: [] }, sequelizeStub), 'none');
  ok('7.5  a failed membership lookup narrows to nothing too', tenantScope.listWhereFor(caller({ extension: '' }), { unresolved: true, queues: [] }, sequelizeStub), 'none');
  ok('7.6  recordingQueueFilter: null means no narrowing', scopeModule.recordingQueueFilter(null), null);
  ok('7.7  recordingQueueFilter: [] means NOTHING', scopeModule.recordingQueueFilter([]), 'none');
  ok('7.8  recordingQueueFilter: the pair a call names its queue with', scopeModule.recordingQueueFilter([SALES]), { forward_type: 'QUEUE', forward_value: [SALES] });
  ok('7.9  a value that is not a queue id is dropped, not passed to the query', scopeModule.recordingQueueFilter(["' OR 1=1 --"]), 'none');
  ok('7.10 the reach comes from the header default-api sets, and an absent one is unresolved',
    tenantScope.reachFromHeaders({}), { unresolved: true, queues: [] });
  ok('7.11 CONTROL: a resolved header is read', tenantScope.reachFromHeaders({ 'x-user-queue-reach-state': 'resolved', 'x-user-queue-reach': SALES }), { unresolved: false, queues: [SALES] });
  ok('7.12 a caller cannot claim reach by sending the header state themselves as anything else',
    tenantScope.reachFromHeaders({ 'x-user-queue-reach-state': 'ALL', 'x-user-queue-reach': SALES }), { unresolved: true, queues: [] });

  /* ---------------------------------------------------------------- */
  console.log('\n§8  the runtime module and the website decision layer still agree');
  /* ---------------------------------------------------------------- */
  let web = null;
  try { web = require(join(__dirname, 'account-role-model.build.cjs')); } catch (error) { web = null; }
  if (!web) {
    console.log('  ...   website decision layer not compiled in this run; parity not checked');
  } else {
    const axes = { uuid: 'supA', is_account_owner: false, is_admin: false, admin_office_ids: [], memberships: [{ group_id: SALES, group_type: 'contact_centre', role: 'supervisor' }] };
    const webDecision = web.decideRecordingAccess({ caller: axes, action: 'play', callForwardType: 'QUEUE', callForwardValue: SUPPORT });
    const runtime = scopeModule.decideRecordingAccess({ caller: { uuid: 'supA', extension: '2001' }, action: 'play', row: supportRow, reach: { unresolved: false, queues: [SALES] } });
    ok('8.1  both refuse another queue for the same reason', [webDecision.ok, webDecision.reason], [runtime.ok, runtime.reason]);
    const webOk = web.decideRecordingAccess({ caller: axes, action: 'play', callForwardType: 'QUEUE', callForwardValue: SALES });
    const runtimeOk = scopeModule.decideRecordingAccess({ caller: { uuid: 'supA', extension: '2001' }, action: 'play', row: salesRow, reach: { unresolved: false, queues: [SALES] } });
    ok('8.2  CONTROL: both allow their own queue, for the same reason', [webOk.ok, webOk.reason], [runtimeOk.ok, runtimeOk.reason]);
    ok('8.3  both agree [] is not everything', [web.recordingQueueFilter([]), scopeModule.recordingQueueFilter([])], ['none', 'none']);
  }

  /* ---------------------------------------------------------------- */
  console.log('\n§9  the tenant database name is RESOLVED, not assumed');
  /* ---------------------------------------------------------------- */
  /* The voicemail lane reported that req.auth carries no db_name, which would
     make every call-row lookup resolve to "" and refuse the ATTACK and the
     CONTROL alike - and a guard that refuses everybody is indistinguishable
     from one that works. Measured on 104.194.8.181, read-only, 21 Sep 2026:
     middlewares/AuthMiddleware.js:223 merges the whole company row into
     req.auth and :224 then dereferences company.db_name with NO optional
     chaining, which would throw on every authenticated request if it were
     absent; companies has 83 rows and 0 with a blank db_name (positive control:
     83 with one). So the field IS set for a signed-in person. It is NOT set on
     the guest/aiBot branch (:238). Either way the service now resolves it the
     way MediaController.js:395 and TenantController.js:51 already do live.
     The actors below carry NO db_name, so the Company lookup is the only way
     any row can be reached. */
  const noDbB = { uuid: 'agB', company_uuid: COMPANY, extension: '3002', roles: 'AGENT' };
  const noDbSup = { uuid: 'supA', company_uuid: COMPANY, extension: '2001', roles: 'AGENT' };
  tenantApi.asked.length = 0;
  const resolvedControl = await fetchRecording(noDbB, 'b.wav', { row: bOwnRow, reach: { unresolved: false, queues: [] } });
  isTrue('9.1  CONTROL: with no db_name on the session, your own recording still opens',
    resolvedControl.code === 200 || resolvedControl.code === 302);
  ok('9.2  and the lookup really went to the RESOLVED database name', (tenantApi.asked[0] || {}).db, 'mcm_resolved');
  ok('9.3  ATTACK: the same kind of session reaching another queue is still refused',
    (await fetchRecording(noDbSup, 'x.wav', { row: supportRow, reach: { unresolved: false, queues: [SALES] } })).code, 403);
  ok('9.4  a Company lookup that throws refuses, it does not open the door',
    (await fetchRecording({ uuid: 'z', company_uuid: 'no-such', extension: '3002', roles: 'AGENT' }, 'b.wav', { row: bOwnRow, company: 'throw' })).code, 403);
  ok('9.5  a company with no db_name refuses too',
    (await fetchRecording({ uuid: 'z2', company_uuid: 'blank-db', extension: '3002', roles: 'AGENT' }, 'b.wav', { row: bOwnRow, company: { uuid: 'x', db_name: '' } })).code, 403);

  rmSync(scratch, { recursive: true, force: true });
  console.log(`\n${checks} checks, ${failed} failed`);
  if (MUTANT && failed === 0) {
    console.log('MUTANT RUN PASSED — that is itself the failure: the suite cannot tell the guard is gone.');
    process.exit(1);
  }
  process.exit(failed ? 1 : 0);
})().catch((error) => { console.error('REFUSED:', error && error.stack); process.exit(2); });
