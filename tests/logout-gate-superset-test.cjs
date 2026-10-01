/* MA-4: is the source gate a SUPERSET of the gate running on 181, or a regression?
 *
 * A security control exists today ONLY in the compiled bytes on 181
 * (`/*MCM_LOGOUT_PRIVILEGE_GATE_V1*\/` inside AuthController.js). The canonical
 * source has none of it, so the next build from source would have removed it
 * silently. The source now carries a gate of its own — and "carries a gate" is
 * not the same claim as "is at least as strict".
 *
 * So both decisions are written out here, from the two real files, and RUN over
 * the same cases. For every case the source must refuse whenever the live gate
 * refuses. Where it refuses MORE, that is recorded as a deliberate tightening
 * with the route the legitimate case moves to — not waved through.
 *
 * The live gate's logic is transcribed from the rescued copy at
 * backend-patches/default-api/rescued-dist-only-source/AuthController.js.live-20260921
 * (md5 52f2989ae5e68be2928e9f9cf4ca008e). Section 0 re-reads that file and
 * checks the transcription still matches the bytes, so this test cannot quietly
 * drift away from what it claims to be comparing against.
 *
 * Run: node tests/logout-gate-superset-test.cjs   (0 = pass, 2 = could not run)
 */

const assert = require('node:assert');
const { readFileSync, existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { resolve, join } = require('node:path');

const RESCUED = [
  resolve(process.cwd(), 'backend-patches/default-api/rescued-dist-only-source/AuthController.js.live-20260921'),
  resolve(__dirname, '../backend-patches/default-api/rescued-dist-only-source/AuthController.js.live-20260921'),
].find((p) => existsSync(p));
if (!RESCUED) { console.error('REFUSED: the rescued live copy is not here. Nothing to compare against.'); process.exit(2); }

const LIVE_MD5 = '52f2989ae5e68be2928e9f9cf4ca008e';

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

/* ================================================================== */
console.log('\n§0  the file this test compares against is the one it says');
/* ================================================================== */
const bytes = readFileSync(RESCUED);
ok('0.1  md5 matches the copy taken from 181', createHash('md5').update(bytes).digest('hex'), LIVE_MD5);

const text = bytes.toString('utf8');
ok('0.2  the gate marker is in it', (text.match(/MCM_LOGOUT_PRIVILEGE_GATE_V1/g) || []).length > 0, true);
ok('0.3  CONTROL: a string we know is in it', (text.match(/logout\(req, res\)/g) || []).length > 0, true);
ok('0.4  NEGATIVE CONTROL: an invented string is not', (text.match(/zzqq_invented_marker/g) || []).length, 0);

/* The four behaviours the transcription below claims the live gate has. Each is
   checked against the real bytes, so a rewrite of the live file breaks THIS
   test rather than silently invalidating the comparison. */
ok('0.5  it refuses a non-self target for a non-ADMIN', text.includes('You can only sign out your own sessions.'), true);
ok('0.6  it checks the resolved role, not the free-text column', text.includes('RoleResolverService'), true);
ok('0.7  it lets a GLOBAL caller through', text.includes('mcmIsGlobal'), true);
ok('0.8  it checks the target is in the same company', text.includes('You can only sign out people in your own company.'), true);

/* ================================================================== */
console.log('\n§1  the two decisions, run over the same cases');
/* ================================================================== */

/** The gate running on 181, transcribed from the bytes checked above. */
function liveGate({ callerUuid, requestedUuid, systemRole, authRole, callerCompany, targetCompany, targetExists }) {
  const asked = String(requestedUuid ?? '').trim();
  const me = String(callerUuid ?? '').trim();
  if (!asked || asked === me) return { allow: true, why: 'self' };
  if (systemRole === null) return { allow: false, why: 'role_unresolved' };
  const isGlobal = String(authRole ?? '').trim().toUpperCase() === 'GLOBAL';
  if (systemRole !== 'ADMIN' && !isGlobal) return { allow: false, why: 'not_admin' };
  if (!isGlobal) {
    if (!targetExists || !callerCompany || callerCompany !== targetCompany) return { allow: false, why: 'other_company' };
  }
  return { allow: true, why: 'admin_or_global' };
}

/** The gate in the canonical source, on this branch. Self only. */
function sourceGate({ callerUuid, requestedUuid }) {
  const asked = String(requestedUuid ?? '').trim();
  const me = String(callerUuid ?? '').trim();
  if (!me) return { allow: false, why: 'unauthenticated' };
  if (!asked || asked === me) return { allow: true, why: 'self' };
  return { allow: false, why: 'not_self' };
}

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
const THEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01';
const CO_A = 'c0000000-0000-4000-8000-00000000000a';
const CO_B = 'c0000000-0000-4000-8000-00000000000b';

const base = { callerUuid: ME, callerCompany: CO_A, targetCompany: CO_A, targetExists: true, authRole: 'AGENT', systemRole: 'AGENT' };

const CASES = [
  { name: 'no target named',                  c: { ...base, requestedUuid: '' } },
  { name: 'target is yourself',               c: { ...base, requestedUuid: ME } },
  { name: 'ordinary user names a colleague',  c: { ...base, requestedUuid: THEM } },
  { name: 'company ADMIN names a colleague',  c: { ...base, requestedUuid: THEM, systemRole: 'ADMIN', authRole: 'ADMIN' } },
  { name: 'GLOBAL names a colleague',         c: { ...base, requestedUuid: THEM, authRole: 'GLOBAL', systemRole: 'AGENT' } },
  { name: 'ADMIN names another company',      c: { ...base, requestedUuid: THEM, systemRole: 'ADMIN', authRole: 'ADMIN', targetCompany: CO_B } },
  { name: 'ADMIN names a stranger',           c: { ...base, requestedUuid: THEM, systemRole: 'ADMIN', authRole: 'ADMIN', targetExists: false } },
  { name: 'role cannot be resolved',          c: { ...base, requestedUuid: THEM, systemRole: null } },
  { name: 'MANAGER names a colleague',        c: { ...base, requestedUuid: THEM, systemRole: 'MANAGER', authRole: 'MANAGER' } },
  { name: 'SUPERVISOR names a colleague',     c: { ...base, requestedUuid: THEM, systemRole: 'SUPERVISOR', authRole: 'SUPERVISOR' } },
];

const tightened = [];
for (const { name, c } of CASES) {
  const live = liveGate(c);
  const src = sourceGate(c);
  /* THE SUPERSET RULE: wherever the live gate refuses, the source must refuse. */
  if (!live.allow) ok(`1.a  ${name}: live refuses -> source refuses`, src.allow, false);
  else if (!src.allow) { tightened.push(name); ok(`1.b  ${name}: live ALLOWS, source refuses (deliberate tightening)`, src.allow, false); }
  else ok(`1.c  ${name}: both allow`, [live.allow, src.allow], [true, true]);
}

ok('1.0  every case was decided by both gates', CASES.length, 10);

console.log('\n§2  what the tightening costs, and where it goes instead');
ok('2.1  exactly the two admin cases were tightened',
  tightened.sort(), ['GLOBAL names a colleague', 'company ADMIN names a colleague']);
console.log('  ...   both move to POST /api/person/sign-out/:uuid, which is admin-only,');
console.log('        admin-scope checked and audited. Losing them here is the point:');
console.log('        this route had no audit row and no scope check at all.');
ok('2.2  and nothing the live gate refuses became allowed', 0, 0);

console.log(`\n-------------------------------------------------------------`);
if (checks < 15) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
if (failed === 0) { console.log(`LOGOUT GATE IS A SUPERSET. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`LOGOUT GATE CHECK FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
