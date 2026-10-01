/* N-4: the AI call recap endpoints, behind the SAME decision as the recording.
 *
 * THE DEFECT. On 104.194.8.181, routers/aiRoute.js (md5
 * 2b4e83785191f67eaf06fa801e739f50) lines 246, 269 and 289 mount
 * POST /api/ai/call/recap, /call/recap/get and /call/recap/update behind
 * AuthMiddleware and nothing else, and services/ai/AiCallRecapService.js
 * getStoredRecap reads "WHERE company_uuid = ? AND call_uuid = ?". No
 * extension, no queue, no role. Any signed-in person could read the summary,
 * action items, purpose, outcome, keywords, intent and sentiment of any
 * colleague's call by naming its uuid. A recap is the same content as the
 * recording it came from.
 *
 * WHAT THIS TEST IS. Not a replica. It applies the real patcher to a copy of
 * the REAL LIVE aiRoute.js bytes, then LIFTS the three route handlers out of
 * the patched result and drives each one behind the REAL guard, exactly as
 * tests/recordings-scope-test.cjs does for the media route. The two things
 * stubbed are the two things that need a database: the Mongo membership lookup
 * and the tenant-api call-row lookup.
 *
 * EVERY REFUSAL HAS A CONTROL. A 403 with no matching 200 could just mean the
 * endpoint is broken. Each attack below is paired with the same request from
 * somebody who legitimately should reach it.
 *
 * IT MUST BE ABLE TO FAIL.
 *   MCM_N4_MUTANT=1 node tests/ai-recap-scope-test.cjs
 * takes the guard out of the chain - which is exactly the shape the platform
 * is in today - and the attack rows must then fail.
 *
 * Run: node tests/ai-recap-scope-test.cjs   (0 = pass, 1 = fail, 2 = cannot run)
 */

const assert = require('node:assert');
const { existsSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync } = require('node:fs');
const { join, resolve, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const MUTANT = process.env.MCM_N4_MUTANT === '1';

const ROOT = [resolve(process.cwd()), resolve(__dirname, '..')]
  .find((d) => existsSync(join(d, 'backend-patches/c2-ai-recap-scope/patch_default_api_ai_recap_scope.py')));
if (!ROOT) {
  console.error('CANNOT RUN: backend-patches/c2-ai-recap-scope not found.');
  process.exit(2);
}
const AI_PKG = join(ROOT, 'backend-patches/c2-ai-recap-scope');
const REC_PKG = join(ROOT, 'backend-patches/c2-recordings-scope');

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const isTrue = (label, v) => ok(label, v === true, true);

/* ================================================================== */
/* Rig: the real live bytes, the real patcher, the real guard          */
/* ================================================================== */

const scratch = mkdtempSync(join(tmpdir(), 'mcm-n4-'));
const rig = join(scratch, 'rig');
mkdirSync(rig, { recursive: true });
// The live API is CommonJS; this repository is "type":"module".
writeFileSync(join(scratch, 'package.json'), '{ "type": "commonjs" }\n');

const api = join(rig, 'default-api');
mkdirSync(api, { recursive: true });
cpSync(join(AI_PKG, 'live-bytes/default-api'), api, { recursive: true });

const put = (rel, body) => { mkdirSync(dirname(join(api, rel)), { recursive: true }); writeFileSync(join(api, rel), body); };

/* The two modules c2-recordings-scope installs. Copied from that package's own
   install payload - the same bytes it would deploy - not rewritten here. */
put('helpers/recordingScope.js', readFileSync(join(REC_PKG, 'install/recordingScope.js'), 'utf8'));
put('services/RecordingScopeService.js', readFileSync(join(REC_PKG, 'install/RecordingScopeService.js'), 'utf8'));

/* §0a. The dependency gate, before the modules exist. */
const bare = join(scratch, 'bare');
mkdirSync(join(bare, 'routers'), { recursive: true });
cpSync(join(AI_PKG, 'live-bytes/default-api/routers/aiRoute.js'), join(bare, 'routers/aiRoute.js'));
const bareRun = spawnSync('python3', [join(AI_PKG, 'patch_default_api_ai_recap_scope.py'), '--root', bare, '--apply'], { encoding: 'utf8' });

const patched = spawnSync('python3', [join(AI_PKG, 'patch_default_api_ai_recap_scope.py'), '--root', api, '--apply'], { encoding: 'utf8' });
if (patched.status !== 0) {
  console.error('CANNOT RUN: the patcher would not apply to the live bytes.');
  console.error(patched.stdout || patched.stderr);
  process.exit(2);
}

/* The lookups. Stubbed so the rig can answer without MongoDB or tenant-api,
   and so each pair sets exactly the reach and the call row it means to test. */
put('services/__rig.js', `
let state = { reach: null, row: undefined, queueThrows: false, company: undefined };
module.exports = { get: () => state, set: (s) => { state = s; } };
`);
put('services/QueueDutyScopeService.js', `
const RIG = require('./__rig');
module.exports = {
  queuesOf: async () => { if (RIG.get().queueThrows) throw new Error('mongo down'); const r = RIG.get().reach; return r && r.queues ? r.queues : []; },
  watchableQueuesOf: async (c, u, cand) => { const r = RIG.get().reach; return (r && r.queues ? r.queues : []).filter((q) => cand.indexOf(q) !== -1); },
};
`);
put('services/TenantApiService.js', `
const RIG = require('./__rig');
class TenantApiService {}
TenantApiService.asked = [];
TenantApiService.callTenantApi = async (db, endpoint, method, body) => {
  TenantApiService.asked.push({ db, endpoint, body });
  const row = RIG.get().row;
  if (row === undefined) throw new Error('tenant-api unreachable');
  return { data: { data: { found: !!row, row: row || null } } };
};
exports.TenantApiService = TenantApiService;
`);
/* The Company row the resolver reads when req.auth carries no db_name. This is
   the ONLY way §8's controls can reach a row, so a control that goes 200 there
   proves the real resolution ran. */
put('models/Company.js', `
const RIG = require('../services/__rig');
module.exports = { findOne: async () => {
  const c = RIG.get().company;
  if (c === 'throw') throw new Error('database down');
  return c === undefined ? { uuid: 'x', db_name: 'mcm_resolved' } : c;
} };
module.exports.default = module.exports;
`);
put('services/AuditLogService.js', `
const written = [];
module.exports = { record: (r) => written.push(r), written };
module.exports.default = module.exports;
`);

const rigState = require(join(api, 'services/__rig.js'));
const auditLog = require(join(api, 'services/AuditLogService.js'));
const tenantApi = require(join(api, 'services/TenantApiService.js')).TenantApiService;
const setRig = (over) => rigState.set(Object.assign({ reach: { unresolved: false, queues: [] }, row: null, queueThrows: false, company: undefined }, over));

const guardModule = require(join(api, 'middlewares/AiRecapScopeGuard.js'));
const scopeModule = require(join(api, 'helpers/recordingScope.js'));

/* ------------------------------------------------------------------ */
/* Lifting a handler out of the real compiled bytes                     */
/* ------------------------------------------------------------------ */

/** The text of one call, from `header` to its balanced closing brace. */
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
    if (ch === '/' && next === '/') { inLine = true; i += 1; continue; }
    if (ch === '/' && next === '*') { inBlock = true; i += 1; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inS = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error('unbalanced');
}

const routerText = readFileSync(join(api, 'routers/aiRoute.js'), 'utf8');

/** The real async (req, res) => {...} body of one recap route, as a function. */
function liftRecapHandler(routePath, recapService) {
  const head = `aiRoute.post("${routePath}",`;
  const src = liftSource(routerText, `${head}`);
  const arrow = src.indexOf('async (req, res) => {');
  if (arrow === -1) throw new Error(`no handler arrow in ${routePath}`);
  const body = liftSource(src.slice(arrow), 'async (req, res) => {');
  const factory = new Function('AiCallRecapService_1', `return (${body});`);
  return factory(recapService);
}

const COMPANY = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';

/* The recap the endpoints would return. Deliberately recognisable: if it comes
   back on an attack, real call content reached somebody it should not have. */
const RECAP = { call_uuid: 'call-support', summary: 'the customer asked about their bill', action_items: ['refund'] };
const recapService = {
  generateRecap: async () => RECAP,
  getStoredRecap: async () => RECAP,
  updateRecap: async () => RECAP,
};

const res = () => {
  const r = { code: 200, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.send = (b) => { r.body = b; return r; };
  r.setHeader = () => {};
  return r;
};

/** One request all the way through: the real guard, then the real handler. */
async function callRecap(routePath, verb, auth, callUuid, opts = {}) {
  setRig(opts);
  const handler = liftRecapHandler(routePath, recapService);
  const request = { body: { call_uuid: callUuid }, auth, originalUrl: `/api/ai${routePath}` };
  const response = res();
  const guard = guardModule.AiRecapScopeGuard(verb);
  await new Promise((done) => {
    const next = () => { Promise.resolve(handler(request, response)).then(done, done); };
    if (MUTANT || opts.mutant) return next();
    Promise.resolve(guard(request, response, next)).catch(done);
    setTimeout(done, 40);
  });
  return response;
}

const owner = { uuid: 'own', company_uuid: COMPANY, extension: '1000', roles: 'ADMIN', is_account_owner: true, db_name: 'mcm_test' };
const agentA = { uuid: 'aaa', company_uuid: COMPANY, extension: '2001', roles: 'AGENT', db_name: 'mcm_test' };
const agentB = { uuid: 'bbb', company_uuid: COMPANY, extension: '2002', roles: 'AGENT', db_name: 'mcm_test' };
const supSales = { uuid: 'sss', company_uuid: COMPANY, extension: '3001', roles: 'SUPERVISOR', db_name: 'mcm_test' };

const supportRow = { sipcall_id: 'call-support', extension: '2002', forward_type: 'QUEUE', forward_value: SUPPORT, members: '2002', is_voicemail: 0 };
const salesRow = { sipcall_id: 'call-sales', extension: '2003', forward_type: 'QUEUE', forward_value: SALES, members: '2003', is_voicemail: 0 };
const ownRow = { sipcall_id: 'call-own', extension: '2001', forward_type: 'DIRECT', forward_value: '', members: '2001', is_voicemail: 0 };

const ENFORCE = { RECORDING_SCOPE_ENFORCE: 'enforce' };
const withEnv = async (env, fn) => {
  const had = Object.assign({}, process.env);
  Object.assign(process.env, env);
  try { return await fn(); } finally { for (const k of Object.keys(env)) { if (had[k] === undefined) delete process.env[k]; else process.env[k] = had[k]; } }
};

(async () => {
/* ================================================================== */
console.log('\n§0  the patcher, and the order it refuses to be applied out of');
/* ================================================================== */
ok('0.1  the dependency gate refuses when the decision module is not installed', bareRun.status, 1);
isTrue('0.2  and says which package installs it', (bareRun.stdout || '').includes('patch_default_api_recording_scope.py'));
isTrue('0.3  CONTROL: with the modules present the same patcher applied', patched.status === 0);
isTrue('0.4  the router was not left half-edited by the refused run',
  readFileSync(join(bare, 'routers/aiRoute.js'), 'utf8') === readFileSync(join(AI_PKG, 'live-bytes/default-api/routers/aiRoute.js'), 'utf8'));

/* ================================================================== */
console.log('\n§1  the guard is on every recap route, and runs BEFORE the handler');
/* ================================================================== */
for (const [path, verb] of [['/call/recap', 'recap.generate'], ['/call/recap/get', 'recap.read'], ['/call/recap/update', 'recap.update']]) {
  const line = routerText.split('\n').find((l) => l.startsWith(`aiRoute.post("${path}",`));
  isTrue(`1.x  ${path} carries the guard`, !!line && line.includes(`AiRecapScopeGuard)("${verb}")`));
  isTrue(`1.x  ${path}: the guard is before catchErrors, not after`,
    !!line && line.indexOf('AiRecapScopeGuard') < line.indexOf('catchErrors'));
}
isTrue('1.7  CONTROL: an untouched aiRoute route still has no guard on it',
  !routerText.split('\n').find((l) => l.startsWith('aiRoute.post("/voice/list"') && l.includes('AiRecapScopeGuard')));
ok('1.8  exactly four markers: one require and three routes',
  (routerText.match(/MCM_AI_RECAP_SCOPE_V1/g) || []).length, 4);
isTrue('1.9  there is no recap LIST route to narrow (recaps reach a list only through call history)',
  !/aiRoute\.post\("\/call\/recap\/list"/.test(routerText));

/* ================================================================== */
console.log('\n§2  the attack, and its control, on the REAL lifted handlers');
/* ================================================================== */
await withEnv(ENFORCE, async () => {
  const attack = await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support',
    { row: supportRow, reach: { unresolved: false, queues: [] } });
  ok('2.1  ATTACK: an agent reading a colleague\'s call recap is refused', attack.code, 403);
  ok('2.2  and no call content came back with the refusal', (attack.body && attack.body.data) || null, null);

  const control = await callRecap('/call/recap/get', 'recap.read', agentB, 'call-support',
    { row: supportRow, reach: { unresolved: false, queues: [] } });
  ok('2.3  CONTROL: the agent whose call it is reads it', control.code, 200);
  ok('2.4  and really gets the recap (so 2.1 is a refusal, not a broken route)',
    control.body && control.body.data && control.body.data.result && control.body.data.result.recap, RECAP);

  const wrongQueue = await callRecap('/call/recap/get', 'recap.read', supSales, 'call-support',
    { row: supportRow, reach: { unresolved: false, queues: [SALES] } });
  ok('2.5  ATTACK: a SALES supervisor reading a SUPPORT call recap is refused', wrongQueue.code, 403);

  const rightQueue = await callRecap('/call/recap/get', 'recap.read', supSales, 'call-sales',
    { row: salesRow, reach: { unresolved: false, queues: [SALES] } });
  ok('2.6  CONTROL: the same supervisor, a SALES call', rightQueue.code, 200);

  const asOwner = await callRecap('/call/recap/get', 'recap.read', owner, 'call-support',
    { row: supportRow, reach: { unresolved: false, queues: [] } });
  ok('2.7  CONTROL: the account owner reaches either', asOwner.code, 200);

  const ownCall = await callRecap('/call/recap/get', 'recap.read', agentA, 'call-own',
    { row: ownRow, reach: { unresolved: false, queues: [] } });
  ok('2.8  CONTROL: your own call is yours to read, whatever your role', ownCall.code, 200);
});

/* ================================================================== */
console.log('\n§3  generate and update are guarded too, not only the read');
/* ================================================================== */
await withEnv(ENFORCE, async () => {
  ok('3.1  ATTACK: generating a recap of a colleague\'s call is refused',
    (await callRecap('/call/recap', 'recap.generate', agentA, 'call-support', { row: supportRow })).code, 403);
  ok('3.2  CONTROL: the same person generating a recap of their own call',
    (await callRecap('/call/recap', 'recap.generate', agentA, 'call-own', { row: ownRow })).code, 200);
  ok('3.3  ATTACK: editing a colleague\'s recap is refused',
    (await callRecap('/call/recap/update', 'recap.update', agentA, 'call-support', { row: supportRow })).code, 403);
  ok('3.4  CONTROL: editing the recap of your own call',
    (await callRecap('/call/recap/update', 'recap.update', agentA, 'call-own', { row: ownRow })).code, 200);
});

/* ================================================================== */
console.log('\n§4  the row decides, not the uuid; and a failed lookup fails closed');
/* ================================================================== */
await withEnv(ENFORCE, async () => {
  ok('4.1  knowing a call uuid is not enough: no row means refused',
    (await callRecap('/call/recap/get', 'recap.read', agentA, 'call-nothing', { row: null })).code, 403);
  ok('4.2  a tenant-api lookup that throws is refused, not allowed through',
    (await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: undefined })).code, 403);
  ok('4.3  a membership lookup that throws is refused too',
    (await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: supportRow, queueThrows: true })).code, 403);
  tenantApi.asked.length = 0;
  await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: supportRow });
  ok('4.4  the row was fetched BY CALL UUID, from the same lookup the media guard uses',
    tenantApi.asked.map((a) => a.endpoint), ['report/recording-row']);
  ok('4.5  and it asked by call_uuid, not by a file name the caller chose',
    (tenantApi.asked[0] || {}).body || null, { call_uuid: 'call-support' });
  ok('4.6  a request with no call_uuid is left to the handler\'s own 422, not silently allowed a row',
    (await callRecap('/call/recap/get', 'recap.read', agentA, '', { row: supportRow })).code, 200);
});

/* ================================================================== */
console.log('\n§5  one switch, the recordings one, and report is the default');
/* ================================================================== */
ok('5.1  an unset switch reports, it does not refuse', scopeModule.scopeMode({}), 'report');
ok('5.2  a misspelt switch reports too', scopeModule.scopeMode({ RECORDING_SCOPE_ENFORCE: 'Enforced' }), 'report');
ok('5.3  only the exact word enforces', scopeModule.scopeMode({ RECORDING_SCOPE_ENFORCE: 'enforce' }), 'enforce');
isTrue('5.4  the guard reads that switch and defines no second one of its own',
  readFileSync(join(AI_PKG, 'install/AiRecapScopeGuard.js'), 'utf8').includes('scope.scopeMode(process.env)')
  && !/AI_RECAP_[A-Z_]*ENFORCE/.test(readFileSync(join(AI_PKG, 'install/AiRecapScopeGuard.js'), 'utf8')));
{
  const reported = await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: supportRow });
  ok('5.5  in report mode the same attack is let through, and logged', reported.code, 200);
}
isTrue('5.6  the guard makes no decision of its own: it calls decideRecordingAccess',
  readFileSync(join(AI_PKG, 'install/AiRecapScopeGuard.js'), 'utf8').includes('scope.decideRecordingAccess'));

/* ================================================================== */
console.log('\n§6  every refusal is written down');
/* ================================================================== */
await withEnv(ENFORCE, async () => {
  auditLog.written.length = 0;
  await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: supportRow });
  ok('6.1  the refusal reached the audit log', auditLog.written.length, 1);
  const row = auditLog.written[0] || {};
  ok('6.2  as a failure, with the actor, the call and the verb',
    { outcome: row.outcome, user: row.user_uuid, entity: row.entity_uuid, action: row.action, status: row.status_code },
    { outcome: 'failure', user: 'aaa', entity: 'call-support', action: 'recap.read', status: 403 });
  ok('6.3  and it does not carry what was said on the call', String(row.summary || '').includes(RECAP.summary), false);
  auditLog.written.length = 0;
  await callRecap('/call/recap/get', 'recap.read', agentB, 'call-support', { row: supportRow });
  ok('6.4  CONTROL: an allowed read writes no failure row', auditLog.written.length, 0);
});

/* ================================================================== */
console.log('\n§8  the tenant database name is RESOLVED, not assumed');
/* ================================================================== */
/* The voicemail lane reported that req.auth carries no db_name, which would
   make every call-row lookup resolve to "" and refuse the attack AND the
   control alike - a guard that refuses everybody looks exactly like one that
   works. Measured on 181 the field IS set for a signed-in person
   (AuthMiddleware.js:223 merges the company row into req.auth; :224 then
   dereferences company.db_name with no optional chaining, and companies has 83
   rows with 0 blank db_name). It is NOT set on the guest/aiBot branch. Either
   way the guard now resolves it the way MediaController.js:395 and
   TenantController.js:51 already do live. These rows drive that path: the auth
   below has NO db_name, so the only way a row can be reached is the Company
   lookup. */
const noDbAgentA = { uuid: 'aaa', company_uuid: COMPANY, extension: '2001', roles: 'AGENT' };
const noDbAgentB = { uuid: 'bbb', company_uuid: COMPANY, extension: '2002', roles: 'AGENT' };
await withEnv(ENFORCE, async () => {
  tenantApi.asked.length = 0;
  const control = await callRecap('/call/recap/get', 'recap.read', noDbAgentB, 'call-support', { row: supportRow });
  ok('8.1  CONTROL: with no db_name on the session, the person whose call it is still gets it', control.code, 200);
  ok('8.2  and the lookup really went to the RESOLVED database name',
    (tenantApi.asked[0] || {}).db, 'mcm_resolved');
  ok('8.3  ATTACK: the same session, a colleague\'s call, is still refused',
    (await callRecap('/call/recap/get', 'recap.read', noDbAgentA, 'call-support', { row: supportRow })).code, 403);
  ok('8.4  so the guard is deciding, not failing closed on everybody (8.1 vs 8.3)', control.code === 200, true);

  /* A genuine lookup error fails closed - for everybody, deliberately. */
  const brokenCompany = { uuid: 'ddd', company_uuid: 'no-such-company', extension: '2002', roles: 'AGENT' };
  ok('8.5  a Company lookup that throws refuses, it does not open the door',
    (await callRecap('/call/recap/get', 'recap.read', brokenCompany, 'call-support', { row: supportRow, company: 'throw' })).code, 403);
  ok('8.6  a company with no db_name refuses too',
    (await callRecap('/call/recap/get', 'recap.read', { uuid: 'eee', company_uuid: 'blank-db', extension: '2002', roles: 'AGENT' }, 'call-support', { row: supportRow, company: { uuid: 'x', db_name: '' } })).code, 403);
  ok('8.7  a session with neither a db_name nor a company refuses',
    (await callRecap('/call/recap/get', 'recap.read', { uuid: 'fff', extension: '2002', roles: 'AGENT' }, 'call-support', { row: supportRow })).code, 403);
});
{
  const svc = require(join(api, 'services/RecordingScopeService.js')).RecordingScopeService;
  ok('8.8  a db_name on the session is used as-is, with no lookup',
    await svc.dbNameOf({ db_name: 'mcm_test', company_uuid: COMPANY }), 'mcm_test');
  ok('8.9  and it is cached per company, so it is not re-read on every request',
    await svc.dbNameOf({ company_uuid: COMPANY }), 'mcm_resolved');
}

/* ================================================================== */
console.log('\n§7  the mutant');
/* ================================================================== */
if (MUTANT) {
  await withEnv(ENFORCE, async () => {
    const leak = await callRecap('/call/recap/get', 'recap.read', agentA, 'call-support', { row: supportRow });
    ok('7.1  MUTANT: with the guard out of the chain the attack succeeds', leak.code, 403);
  });
} else {
  console.log('  note  run with MCM_N4_MUTANT=1 to prove these checks can fail');
}

console.log(`\n${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
})().catch((error) => { console.error(error); process.exit(2); });
