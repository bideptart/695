/* PE-5: the REAL QueueDutyScopeService and the REAL workday constants, compiled
 * from source rebuilt inside this script, driven against fake express objects
 * and a fake Mongo COLLECTION that runs the service's own query.
 *
 * Source comes from the patch that ships in this package, not from anybody's
 * checkout: every rebuilt file is verified byte-for-byte by its git blob hash
 * against the hash the patch records, so a stale or edited base is refused
 * rather than quietly compiled.
 *
 * Run:  node drive-duty-guard.cjs        0 = pass, 1 = a real failure, 2 = could not run
 */

const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve, dirname } = require('node:path');

const PKG = resolve(__dirname, '..');
const PATCH = join(PKG, 'default-api/c1-c2-c3-guards.patch');
const BUNDLE = join(PKG, 'default-api/c1-c2-c3.bundle');

const refuse = (msg, dir) => { if (dir) rmSync(dir, { recursive: true, force: true }); console.error('REFUSED: ' + msg); process.exit(2); };

const blobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
};

/* ---- read the shipped patch ------------------------------------------- */
if (!existsSync(PATCH)) refuse(`the shipped patch is not at ${PATCH}. Nothing could be rebuilt.`);

const parsePatch = (text) => {
  const files = new Map();
  let cur = null;
  for (const line of text.split('\n')) {
    let m = line.match(/^diff --git a\/(\S+) b\/(\S+)$/);
    if (m) { cur = { path: m[2], pre: null, post: null, isNew: false, hunks: [] }; files.set(cur.path, cur); continue; }
    if (!cur) continue;
    if (line.startsWith('new file mode ')) { cur.isNew = true; continue; }
    m = line.match(/^index ([0-9a-f]+)\.\.([0-9a-f]+)/);
    if (m) { cur.pre = m[1]; cur.post = m[2]; continue; }
    m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (m) { cur.hunks.push({ oldStart: +m[1], lines: [] }); continue; }
    if (!cur.hunks.length) continue;
    if (line.startsWith('+') || line.startsWith('-') || line.startsWith(' ') || line === '') cur.hunks[cur.hunks.length - 1].lines.push(line === '' ? ' ' : line);
  }
  return files;
};

/* Apply unified hunks to a base, refusing on the first context line that disagrees. */
const applyHunks = (baseText, hunks) => {
  const base = baseText.split('\n');
  const out = [];
  let i = 0;
  for (const h of hunks) {
    while (i < h.oldStart - 1) out.push(base[i++]);
    for (const l of h.lines) {
      const body = l.slice(1);
      if (l[0] === '+') { out.push(body); continue; }
      if (base[i] !== body) throw new Error(`patch context disagrees at base line ${i + 1}`);
      if (l[0] === ' ') out.push(body);
      i += 1;
    }
  }
  while (i < base.length) out.push(base[i++]);
  return out.join('\n');
};

const patchFiles = parsePatch(readFileSync(PATCH, 'utf8'));
const NEEDED = ['src/services/QueueDutyScopeService.ts', 'src/constants/workdayPermissions.ts'];
for (const p of NEEDED) if (!patchFiles.has(p)) refuse(`the shipped patch carries no diff for ${p}.`);

/* Bases for files the patch only edits, each hash-checked below. MCM_API_SRC
   only: this tree ships the change as a bundle and a patch, not as a source
   checkout, so nothing outside it is read at run time (audit D-A1). */
const BASE_DIRS = [process.env.MCM_API_SRC].filter(Boolean);
if (BASE_DIRS.length === 0) {
  const { skipGate } = require(require('path').resolve(__dirname, '..', '..', '..', 'tests', 'gate-skip.cjs'));
  skipGate('drive-duty-guard needs a default-api source checkout for the files the patch edits. '
    + 'Set MCM_API_SRC. NOT RUN, NOT PASSED.');
}

const scratch = mkdtempSync(join(tmpdir(), 'mcm-duty-guard-'));
const SRC = join(scratch, 'src');
const built = {};

for (const rel of NEEDED) {
  const entry = patchFiles.get(rel);
  let text;
  if (entry.isNew) {
    text = entry.hunks.flatMap((h) => h.lines.filter((l) => l[0] === '+').map((l) => l.slice(1))).join('\n') + '\n';
  } else {
    const tried = [];
    let base = null;
    for (const d of BASE_DIRS) {
      const p = join(d, rel);
      if (!existsSync(p)) { tried.push(`${p} (absent)`); continue; }
      const t = readFileSync(p, 'utf8');
      const sha = blobSha(t);
      if (sha.startsWith(entry.pre)) { base = t; break; }
      tried.push(`${p} (blob ${sha.slice(0, 7)}, patch wants ${entry.pre})`);
    }
    if (base === null) {
      refuse(`no base for ${rel} matching the patch pre-image ${entry.pre}.\n  tried: ${tried.join('\n         ') || '(nothing)'}\n  The shipped bundle ${BUNDLE} cannot supply it: it is a thin bundle whose prerequisite commit is not in it.\n  Set MCM_API_SRC to a default-api checkout at that commit.`, scratch);
    }
    try { text = applyHunks(base, entry.hunks); }
    catch (e) { refuse(`could not apply the shipped patch to ${rel}: ${e.message}`, scratch); }
  }
  const sha = blobSha(text);
  if (!sha.startsWith(entry.post)) refuse(`rebuilt ${rel} hashes to ${sha.slice(0, 7)}, but the patch records ${entry.post}. The rebuild is not the source.`, scratch);
  built[rel] = { text, sha, want: entry.post };
  mkdirSync(dirname(join(scratch, rel)), { recursive: true });
  writeFileSync(join(scratch, rel), text);
}

/* ---- esbuild, found without reaching into anybody's scratchpad ---------- */
const esbuildCandidates = [process.env.MCM_ESBUILD];
for (let d = __dirname; ; d = dirname(d)) {
  esbuildCandidates.push(join(d, 'node_modules/.bin/esbuild'));
  if (d === dirname(d)) break;
}
esbuildCandidates.push('/home/ucaas/mycountrymobile-web/node_modules/.bin/esbuild');
const esbuild = esbuildCandidates.filter(Boolean).find((p) => existsSync(p));
if (!esbuild) refuse('no esbuild to compile the real guard with. Set MCM_ESBUILD.', scratch);

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

/* ---- the fixtures: live id shapes -------------------------------------- */
const SALES = '6aab941a7adc636774859aa5';
const SUPPORT = '6aacf4017adc6367741233f6';
const DASHED = '11111111-1111-4111-8111-111111111111';
const COMPANY = 'c0000000-0000-4000-8000-00000000000a';
const OTHER_COMPANY = 'c0000000-0000-4000-8000-00000000000b';
const SUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
const AGENT_SALES = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02';
const AGENT_SUPPORT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03';

/* SALES stores its people as OBJECTS; SUPPORT as a legacy JSON STRING. */
const QUEUES = [
  { _id: SALES, company_uuid: COMPANY, type: 'QUEUE',
    manager: { user_uuid: SUP }, members: [{ user_uuid: AGENT_SALES }],
    settings: {} },
  { _id: SUPPORT, company_uuid: COMPANY, type: 'QUEUE',
    manager: JSON.stringify({ user_uuid: 'somebody-else' }),
    members: JSON.stringify([{ user_uuid: AGENT_SUPPORT }]),
    settings: { supervisors_may_change_duty: true } },
  { _id: '6aaa7fed7adc6367743aec7a', company_uuid: OTHER_COMPANY, type: 'QUEUE',
    manager: { user_uuid: SUP }, members: [], settings: {} },
];

/* A fake COLLECTION: it runs the service's real query rather than answering it. */
const matches = (doc, q) => Object.entries(q).every(([k, v]) => {
  if (k === '$or') return v.some((clause) => matches(doc, clause));
  if (k.includes('.')) {
    const [head, tail] = k.split('.');
    const field = doc[head];
    if (Array.isArray(field)) return field.some((item) => item && item[tail] === v);
    if (field && typeof field === 'object') return field[tail] === v;
    return false;
  }
  if (v && typeof v === 'object' && ('$type' in v || '$regex' in v)) {
    const field = doc[k];
    if (v.$type === 'string' && typeof field !== 'string') return false;
    if (v.$regex) return v.$regex.test(String(field));
    return true;
  }
  return doc[k] === v;
});
const chainable = (rows) => ({ select: () => chainable(rows), lean: () => Promise.resolve(rows), then: (f) => Promise.resolve(rows).then(f) });

mkdirSync(join(scratch, 'models'), { recursive: true });
writeFileSync(join(scratch, 'models/QueueModel.js'), `
const QUEUES = ${JSON.stringify(QUEUES)};
const matches = ${matches.toString()};
const chainable = ${chainable.toString()};
const model = {
  find: (q) => chainable(QUEUES.filter((d) => matches(d, q))),
  findOne: (q) => chainable(QUEUES.filter((d) => matches(d, q))[0] || null),
};
/* __esModule so esbuild's interop hands the service the model itself. */
module.exports = { __esModule: true, default: model };
`);

/* ---- compile the REAL service and drive it ----------------------------- */
const svcOut = join(scratch, 'QueueDutyScopeService.cjs');
try {
  execFileSync(esbuild, [
    join(SRC, 'services/QueueDutyScopeService.ts'),
    '--bundle', '--platform=node', '--format=cjs', `--outfile=${svcOut}`,
    `--alias:@/models/QueueModel=${join(scratch, 'models/QueueModel.js')}`,
    '--external:@/interfaces/IRequest',
  ], { stdio: 'pipe' });
} catch (e) {
  refuse('the real service would not compile.\n' + String(e.stderr || e), scratch);
}
const Svc = require(svcOut).default;
if (typeof Svc?.reachFor !== 'function') refuse('compiled, but reachFor is not there. Nothing was driven.', scratch);

const constOut = join(scratch, 'workdayPermissions.cjs');
try {
  execFileSync(esbuild, [
    join(SRC, 'constants/workdayPermissions.ts'),
    '--bundle', '--platform=node', '--format=cjs', `--outfile=${constOut}`,
  ], { stdio: 'pipe' });
} catch (e) {
  refuse('the real constants would not compile.\n' + String(e.stderr || e), scratch);
}
const K = require(constOut);

(async () => {
  console.log('\n§0  the source really is the shipped source, and the harness really drives it');
  const svc = built['src/services/QueueDutyScopeService.ts'];
  const con = built['src/constants/workdayPermissions.ts'];
  ok('the service was rebuilt from the shipped patch alone', svc.sha.slice(0, svc.want.length), svc.want);
  ok('the constants were rebuilt to the same bytes the patch records', con.sha.slice(0, con.want.length), con.want);
  ok('NEGATIVE CONTROL: one changed byte does not pass that hash', blobSha(svc.text + 'x').startsWith(svc.want), false);
  ok('the service compiled and exposes reachFor', typeof Svc.reachFor, 'function');
  ok('CONTROL: the fake collection answers a query at all',
    (await Svc.queuesOf(COMPANY, SUP)).length > 0, true);
  ok('NEGATIVE CONTROL: an unknown person reaches nothing',
    await Svc.queuesOf(COMPANY, 'nobody-at-all'), []);

  console.log('\n§1  id shapes');
  ok('a 24-hex ObjectId is a queue id', Svc.isQueueIdLike ? Svc.isQueueIdLike(SALES) : require(svcOut).isQueueIdLike(SALES), true);
  ok('REGRESSION: a dashed uuid is NOT a queue id', require(svcOut).isQueueIdLike(DASHED), false);
  const bad = await Svc.reachFor({ uuid: SUP, company_uuid: COMPANY }, DASHED, AGENT_SALES);
  ok('... and a dashed id is refused with 422, not 403', bad.status, 422);

  console.log('\n§2  membership, resolved server-side from BOTH stored shapes');
  const mine = await Svc.queuesOf(COMPANY, SUP);
  ok('the supervisor is found in SALES (object shape)', mine.includes(SALES), true);
  ok('CONTROL: and is not in SUPPORT', mine.includes(SUPPORT), false);
  const theirs = await Svc.queuesOf(COMPANY, AGENT_SUPPORT);
  ok('an agent stored the LEGACY STRING way is still found', theirs.includes(SUPPORT), true);
  ok('CONTROL: that agent is not in SALES', theirs.includes(SALES), false);

  console.log('\n§3  the cross-queue pair — same call, two queues');
  const auth = { uuid: SUP, company_uuid: COMPANY };
  const allow = await Svc.reachFor(auth, SALES, AGENT_SALES);
  ok('CONTROL: supervisor of SALES reaches SALES', allow.ok, true);
  const deny = await Svc.reachFor(auth, SUPPORT, AGENT_SUPPORT);
  ok('ATTACK:  the same supervisor is refused on SUPPORT', deny.ok, false);
  ok('... with 403 and the queue sentence', [deny.status, deny.reason], [403, 'not_a_member']);

  console.log('\n§4  the target has to be in it too');
  const wrongTarget = await Svc.reachFor(auth, SALES, AGENT_SUPPORT);
  ok('ATTACK:  a target outside SALES is refused', wrongTarget.reason, 'target_not_in_group');
  const rightTarget = await Svc.reachFor(auth, SALES, AGENT_SALES);
  ok('CONTROL: a target inside SALES is allowed', rightTarget.ok, true);

  console.log('\n§5  cross-tenant');
  const otherCo = await Svc.reachFor({ uuid: SUP, company_uuid: COMPANY }, '6aaa7fed7adc6367743aec7a', AGENT_SALES);
  ok('ATTACK:  a queue in another company reads as not found', otherCo.reason, 'not_found');
  ok('... and does not say it exists elsewhere', otherCo.message, 'That contact centre is not one of yours.');

  console.log('\n§6  the per-contact-centre switch, off by default');
  ok('SALES has not chosen, so the switch is OFF', K.readQueueDutySwitch(allow.queueSettings), undefined);
  ok('... and resolves to OFF with no company setting', K.resolveSupervisorDutySwitch(undefined, allow.queueSettings), false);
  const supportSettings = QUEUES[1].settings;
  ok('CONTROL: SUPPORT has chosen ON', K.readQueueDutySwitch(supportSettings), true);
  ok('... and resolves ON even with the company silent', K.resolveSupervisorDutySwitch(undefined, supportSettings), true);
  ok('a contact centre that says NO overrides a company that says yes',
    K.resolveSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: true } }, { supervisors_may_change_duty: false }), false);
  ok('CONTROL: a contact centre that has not chosen takes the company answer',
    K.resolveSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: true } }, {}), true);
  ok('nothing anywhere is OFF', K.resolveSupervisorDutySwitch(undefined, undefined), false);

  console.log('\n§7  the decision the guard actually makes');
  const decide = (role, sw) => K.resolveWorkdayPermission({ role, key: 'duty.others', supervisorMayChangeDuty: sw }).ok;
  ok('ATTACK:  SUPERVISOR, switch off -> refused', decide('SUPERVISOR', false), false);
  ok('CONTROL: SUPERVISOR, switch on  -> allowed', decide('SUPERVISOR', true), true);
  ok('CONTROL: ADMIN is not held by the switch', decide('ADMIN', false), true);
  ok('CONTROL: MANAGER is not held by it either', decide('MANAGER', false), true);
  ok('ATTACK:  AGENT is refused whatever the switch says', decide('AGENT', true), false);

  rmSync(scratch, { recursive: true, force: true });
  console.log(`\n-------------------------------------------------------------`);
  if (checks < 32) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
  if (failed === 0) { console.log(`DUTY GUARD DRIVEN. ${checks} checks, 0 failed.`); process.exit(0); }
  console.log(`DUTY GUARD FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
})().catch((e) => { rmSync(scratch, { recursive: true, force: true }); console.error('REFUSED: the harness itself threw.\n', e); process.exit(2); });
