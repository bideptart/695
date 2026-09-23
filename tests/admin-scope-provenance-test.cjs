/* N-1: D-1's provenance, and the admin-scope route's three rules, in the DIST.
 *
 * THE DEFECT. `c1-settings-privilege/README.md` lists three changes and only
 * the first has a deployment path. Measured on 104.194.8.181, read-only,
 * 21 Sep 2026: `granted_by` appears in 0 files of the whole live dist
 * (positive control: `admin_scope` appears 3 times in
 * helpers/adminScope.js, so the search works; negative control `zzfakekeyzz`
 * -> 0). `scopeContains` exists only in the TypeScript source patch. So the
 * documented package could be deployed in full and `effectiveScope` would
 * still believe ANY stored scope, including one replayed from before the
 * choke point existed.
 *
 * WHAT THIS TEST IS. Not a replica. It applies the real `apply-*.sh` scripts
 * to byte-identical copies of the REAL LIVE bytes and then:
 *   - requires the PATCHED `helpers/adminScope.js` and drives the real
 *     `effectiveScope` / `decideScopeChange` / `normaliseAdminScope`;
 *   - LIFTS the real `AdminScopeService.setScope` out of the patched service
 *     bytes and runs it with only the database layer injected, so the stamp
 *     and the refusal logging are the shipped ones.
 *
 * EVERY REFUSAL HAS A CONTROL. A 403 with no matching 200 could just mean the
 * route is broken.
 *
 * IT MUST BE ABLE TO FAIL.
 *   MCM_N1_MUTANT=1 node tests/admin-scope-provenance-test.cjs
 * patches only e05 (the office axis) and leaves N-1's two edits off - which is
 * exactly the shape the repository was in - and the N-1 rows must then fail.
 *
 * Run: node tests/admin-scope-provenance-test.cjs  (0 = pass, 1 = fail, 2 = cannot run)
 */

const assert = require('node:assert');
const { existsSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const MUTANT = process.env.MCM_N1_MUTANT === '1';

const ROOT = [resolve(process.cwd()), resolve(__dirname, '..')]
  .find((d) => existsSync(join(d, 'backend-patches/c1-guard-dist/edits/e11_admin_scope_provenance.py')));
if (!ROOT) {
  console.error('CANNOT RUN: backend-patches/c1-guard-dist/edits/e11_admin_scope_provenance.py not found.');
  process.exit(2);
}
const PKG = join(ROOT, 'backend-patches/c1-guard-dist');
const LIVE = join(PKG, 'live-bytes/default-api/dist');

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const isTrue = (label, v) => ok(label, v === true, true);

/* ================================================================== */
/* Rig: the real live bytes, the real patchers                         */
/* ================================================================== */
const scratch = mkdtempSync(join(tmpdir(), 'mcm-n1-'));
const rig = join(scratch, 'dist');
mkdirSync(rig, { recursive: true });
cpSync(LIVE, rig, { recursive: true });
// The live API is CommonJS; this repository is "type":"module".
writeFileSync(join(rig, 'package.json'), '{ "type": "commonjs" }\n');

const pristineScope = readFileSync(join(LIVE, 'helpers/adminScope.js'), 'utf8');
const apply = (script) => spawnSync('bash', [join(PKG, script), '--apply', '--root', rig], { encoding: 'utf8' });

/* e05 first, deliberately: N-1's edits must survive the office axis being on
   top of the same file, and the plain lifecycle covers the other order. */
const r05 = apply('apply-admin-office-scope.sh');
const r11 = MUTANT ? { status: 0, stdout: 'MUTANT: e11 not applied' } : apply('apply-admin-scope-provenance.sh');
const r12 = MUTANT ? { status: 0, stdout: 'MUTANT: e12 not applied' } : apply('apply-admin-scope-route-rules.sh');
if (r05.status !== 0 || r11.status !== 0 || r12.status !== 0) {
  console.error('CANNOT RUN: a patcher would not apply to the live bytes.');
  for (const r of [r05, r11, r12]) if (r.status !== 0) console.error(r.stdout || r.stderr);
  process.exit(2);
}

const scopeText = readFileSync(join(rig, 'helpers/adminScope.js'), 'utf8');
const serviceText = readFileSync(join(rig, 'services/AdminScopeService.js'), 'utf8');
const scope = require(join(rig, 'helpers/adminScope.js'));

/* ------------------------------------------------------------------ */
/* Lifting setScope out of the real compiled service bytes             */
/* ------------------------------------------------------------------ */
function liftSource(text, header) {
  const start = text.indexOf(header);
  if (start === -1) throw new Error(`anchor not found: ${header}`);
  let i = text.indexOf('{', start);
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
    else if (ch === '}') { depth -= 1; if (depth === 0) return text.slice(start, i + 1); }
  }
  throw new Error('unbalanced');
}

const awaiter = function (thisArg, args, P, gen) {
  const g = gen.apply(thisArg, args || []);
  const step = (r) => (r.done ? Promise.resolve(r.value) : Promise.resolve(r.value).then((v) => step(g.next(v)), (e) => step(g.throw(e))));
  return step(g.next());
};

/* `static setScope(...) {...}` as it stands in the class body; the `static`
   keyword is dropped so the same text is a method of a plain object literal.
   Nothing else about the body is touched. */
const setScopeSrc = liftSource(serviceText, 'static setScope(auth, targetUuid, raw) {').replace(/^static /, '');

const COMPANY = 'company-1';
const SITE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const SITE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const GROUP_A = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';  // the live cleanUuidList drops anything that is not a dashed uuid

const granted = (s) => Object.assign({}, s, { granted_by: 'owner-1', granted_at: '2026-09-21T10:00:00.000Z' });

/* Under MCM_N1_MUTANT the new exports do not exist. Reporting that as a
   failed check is the point; throwing would end the run before the rest of
   the suite could show which rows survive. */
const contains = (outer, inner) => (typeof scope.scopeContains === 'function'
  ? scope.scopeContains(outer, inner) : 'scopeContains IS NOT INSTALLED');

(async () => {
/* ================================================================== */
console.log('\n§1  the edits are on the real bytes, and the office axis is still there');
/* ================================================================== */
isTrue('1.1  the pristine live file carried no provenance at all', !/granted_by/.test(pristineScope));
ok('1.2  MUTANT/clean: the N-1 marker is on helpers/adminScope.js', /MCM_C1_SCOPE_PROVENANCE_V1/.test(scopeText), !MUTANT);
ok('1.3  and on services/AdminScopeService.js', /MCM_C1_SCOPE_ROUTE_RULES_V1/.test(serviceText), !MUTANT);
isTrue('1.4  CONTROL: e05\'s office axis is still on the same file underneath', /MCM_C3_OFFICE_AXIS_V1/.test(scopeText));
isTrue('1.5  the patched file parses', spawnSync('node', ['--check', join(rig, 'helpers/adminScope.js')]).status === 0);
isTrue('1.6  and so does the service', spawnSync('node', ['--check', join(rig, 'services/AdminScopeService.js')]).status === 0);

/* ================================================================== */
console.log('\n§2  a stored scope WITH provenance is honoured; WITHOUT it is ignored');
/* ================================================================== */
{
  const stampedGroup = scope.normaliseAdminScope(granted({ level: 'group', group_uuids: [GROUP_A] }));
  const bareGroup = scope.normaliseAdminScope({ level: 'group', group_uuids: [GROUP_A] });
  ok('2.1  normaliseAdminScope carries granted_by off the stored blob', stampedGroup.granted_by, 'owner-1');
  ok('2.2  CONTROL: a blob with none gets none invented for it', bareGroup.granted_by, undefined);

  const honoured = scope.effectiveScope({ role: 'SUB-ADMIN', stored: stampedGroup, managed_group_uuids: [] });
  ok('2.3  CONTROL: a granted group scope IS believed', [honoured.source, honoured.scope.group_uuids], ['stored', [GROUP_A]]);

  const ignored = scope.effectiveScope({ role: 'SUB-ADMIN', stored: bareGroup, managed_group_uuids: [] });
  ok('2.4  ATTACK: an unstamped scope is read as ABSENT, so the role default applies',
    [ignored.source, ignored.scope.group_uuids], ['role-default', []]);
  ok('2.5  and the caller is TOLD it was ignored, so it can be logged', ignored.ignored_stored, 'no_provenance');
  ok('2.6  CONTROL: a believed one says nothing of the kind', honoured.ignored_stored, undefined);

  /* The replay the re-audit named: a scope stored before the choke point. */
  const manager = scope.effectiveScope({ role: 'MANAGER', stored: scope.normaliseAdminScope({ level: 'company' }), site_uuid: SITE_A });
  ok('2.7  ATTACK: a REPLAYED company-wide scope no longer widens a location admin',
    [manager.scope.level, manager.scope.location_uuids], ['location', [SITE_A]]);
  const stampedCompany = scope.effectiveScope({ role: 'MANAGER', stored: scope.normaliseAdminScope(granted({ level: 'company' })), site_uuid: SITE_A });
  ok('2.8  CONTROL: the same scope, granted by the route, still widens them', stampedCompany.scope.level, 'company');

  ok('2.9  the group-admin shortcut agrees: an unstamped group scope still needs the lookup',
    scope.defaultsToManagedGroups('SUB-ADMIN', bareGroup), true);
  ok('2.10 CONTROL: a granted one does not', scope.defaultsToManagedGroups('SUB-ADMIN', stampedGroup), false);
  ok('2.11 e05 is intact: admin_office_ids ALL still reads as company-wide',
    scope.normaliseAdminScope({ admin_office_ids: 'ALL' }).level, 'company');
  ok('2.12 and an office list still carries provenance through that path',
    scope.normaliseAdminScope(granted({ admin_office_ids: [SITE_A] })).granted_by, 'owner-1');
}

/* ================================================================== */
console.log('\n§3  scopeContains, the rule nobody had');
/* ================================================================== */
{
  const loc = (ids) => ({ level: 'location', location_uuids: ids, group_uuids: [] });
  ok('3.1  a company scope contains everything', contains({ level: 'company', location_uuids: [], group_uuids: [] }, loc([SITE_A])), true);
  ok('3.2  ATTACK: one office does not contain two', contains(loc([SITE_A]), loc([SITE_A, SITE_B])), false);
  ok('3.3  CONTROL: it does contain itself', contains(loc([SITE_A]), loc([SITE_A])), true);
  ok('3.4  ATTACK: nothing narrower contains the whole company', contains(loc([SITE_A]), { level: 'company', location_uuids: [], group_uuids: [] }), false);
  ok('3.5  an empty ask is refused, not read as harmless', contains(loc([SITE_A]), loc([])), false);
  ok('3.6  a null outer is no reach to give', contains(null, loc([SITE_A])), false);
  ok('3.7  levels do not cross', contains(loc([SITE_A]), { level: 'group', location_uuids: [], group_uuids: [GROUP_A] }), false);
}

/* ================================================================== */
console.log('\n§4  the three rules on decideScopeChange, each with its control');
/* ================================================================== */
{
  const owner = (over) => Object.assign({ uuid: 'owner-1', systemRole: 'ADMIN', scope: { level: 'company', location_uuids: [], group_uuids: [] } }, over);
  const wideManager = (over) => Object.assign({ uuid: 'mgr-1', systemRole: 'MANAGER', scope: { level: 'company', location_uuids: [], group_uuids: [] } }, over);
  const targetManager = { uuid: 'tgt-1', systemRole: 'MANAGER' };
  const loc = (ids) => ({ level: 'location', location_uuids: ids, group_uuids: [] });

  /* Rule: nobody edits their own scope. Already live; kept, not rewritten. */
  ok('4.1  ATTACK: editing your OWN scope is refused',
    scope.decideScopeChange({ caller: owner(), target: { uuid: 'owner-1', systemRole: 'MANAGER' }, level: 'location', requested: loc([SITE_A]) }).status, 403);
  ok('4.2  CONTROL: the same owner editing ANOTHER person\'s scope is allowed',
    scope.decideScopeChange({ caller: owner(), target: targetManager, level: 'location', requested: loc([SITE_A]) }).ok, true);

  const targetGroupAdmin = { uuid: 'tgt-2', systemRole: 'SUB-ADMIN' };
  const grp = (ids) => ({ level: 'group', location_uuids: [], group_uuids: ids });

  /* Rule: only an account owner grants the whole company / every office.
     WHERE IT ACTUALLY BITES, measured rather than assumed. Two rules that are
     ALREADY LIVE refuse earlier for most shapes: MANAGER_TARGET (only the
     account owner may touch a location admin's scope) and GROUP_ADMIN_LEVEL
     (a group admin only ever gets a group scope). The shape that reaches the
     new rule is the interesting one - asking for EVERY OFFICE through
     admin_office_ids while declaring a level that fits the target. */
  ok('4.3  CONTROL: the account owner granting the whole company is allowed',
    scope.decideScopeChange({ caller: owner(), target: targetManager, level: 'company', requested: { level: 'company', location_uuids: [], group_uuids: [] } }).ok, true);
  const bypass = scope.decideScopeChange({ caller: wideManager(), target: targetGroupAdmin, level: 'group', allOffices: true, requested: grp([GROUP_A]) });
  ok('4.4  ATTACK: a non-owner asking for EVERY OFFICE through admin_office_ids is refused', bypass.status, 403);
  ok('4.5  and the message is the new one, not one that happened to fire first', bypass.message, scope.SCOPE_CHANGE_MESSAGES.OWNER_ONLY_ALL);
  ok('4.6  CONTROL: the identical request WITHOUT the ALL token is allowed',
    scope.decideScopeChange({ caller: wideManager(), target: targetGroupAdmin, level: 'group', requested: grp([GROUP_A]) }).ok, true);
  ok('4.7  CONTROL: and the account owner may use the ALL token',
    scope.decideScopeChange({ caller: owner(), target: targetGroupAdmin, level: 'group', allOffices: true, requested: grp([GROUP_A]) }).ok, true);

  /* Rule: nobody grants wider than their own. STATED HONESTLY: with today's
     live rule set this branch is DEFENCE IN DEPTH and nothing more. A caller
     who is not ADMIN and not company-wide is already refused outright by the
     live CALLER_SCOPED rule (helpers/adminScope.js:414), and a caller who IS
     company-wide contains everything - so no caller shape I could construct
     reaches WIDER_THAN_OWN. It becomes load-bearing the day CALLER_SCOPED is
     relaxed to let a scoped admin delegate, which is what D-1 part 3 is for.
     The function itself is exercised directly in section 3. */
  const scopedManager = wideManager({ scope: loc([SITE_A]) });
  const scopedOut = scope.decideScopeChange({ caller: scopedManager, target: targetManager, level: 'location', requested: loc([SITE_A, SITE_B]) });
  ok('4.8  a scoped caller is refused - today by the LIVE rule, not the new one', scopedOut.status, 403);
  ok('4.9  and this says which rule fired, so nobody reads it as proof of the new one',
    scopedOut.message, scope.SCOPE_CHANGE_MESSAGES.CALLER_SCOPED);
  ok('4.10 CONTROL: the account owner may grant two offices, because ADMIN is company-wide',
    scope.decideScopeChange({ caller: owner(), target: targetManager, level: 'location', requested: loc([SITE_A, SITE_B]) }).ok, true);
  isTrue('4.11 WIDER_THAN_OWN is nevertheless installed and fails closed on a null reach',
    String(scope.SCOPE_CHANGE_MESSAGES.WIDER_THAN_OWN || '').length > 0 && contains(null, loc([SITE_A])) === false);
}

/* ================================================================== */
console.log('\n§5  the REAL lifted setScope: it stamps, and it writes refusals down');
/* ================================================================== */
{
  /* The lifted body calls this.callerContext / this.person / this.siteUuids /
     this.groups - the service's own database lookups. They, and only they, are
     the world under test; the decision, the normalisation, the stamp and the
     logging are the shipped bytes. */
  const world = { targetRole: 'MANAGER', written: [], logged: [] };
  const setScope = new Function(
    '__awaiter', 'adminScope_1', 'RoleResolverService_1', 'User_2', 'companyCache', 'console', 'WORLD',
    `const self = {
       callerContext: async () => WORLD.caller,
       person: async () => WORLD.target,
       siteUuids: async () => WORLD.sites,
       groups: async () => WORLD.groups,
       ${setScopeSrc}
     }; return self.setScope.bind(self);`,
  )(
    awaiter, scope,
    { default: { resolveIdentity: async () => ({ systemRole: world.targetRole }) } },
    { default: { update: async (values, where) => { world.written.push({ values, where }); } } },
    () => ({ delete: () => {} }),
    { warn: (...a) => world.logged.push(a.join(' ')), log: (...a) => world.logged.push(a.join(' ')), error: (...a) => world.logged.push(a.join(' ')) },
    world,
  );

  const run = async (over) => {
    Object.assign(world, { written: [], logged: [], sites: [SITE_A, SITE_B], groups: [], targetRole: 'MANAGER' }, over);
    return setScope(world.auth, 'tgt-1', world.raw);
  };

  const ownerAuth = { uuid: 'owner-1', company_uuid: COMPANY };
  const ownerCtx = { callerRole: 'ADMIN', stored_scope: null, effective_scope: { level: 'company', location_uuids: [], group_uuids: [] }, scope_source: 'role-default' };

  let out = await run({ auth: ownerAuth, caller: ownerCtx, target: { uuid: 'tgt-1', settings: { ringtone: 'chime' } }, raw: { level: 'location', location_uuids: [SITE_A] } });
  ok('5.1  CONTROL: the account owner\'s grant succeeds', out.ok, true);
  const stored = (world.written[0] || {}).values || {};
  const storedScope = (stored.settings || {}).admin_scope || {};
  ok('5.2  and what reaches the database carries granted_by', storedScope.granted_by, 'owner-1');
  isTrue('5.3  and a granted_at that parses as a time', Number.isFinite(Date.parse(storedScope.granted_at || '')));
  ok('5.4  the rest of the settings blob was NOT replaced', (stored.settings || {}).ringtone, 'chime');
  isTrue('5.5  and effectiveScope believes what was just written',
    scope.effectiveScope({ role: 'MANAGER', stored: scope.normaliseAdminScope(storedScope), site_uuid: SITE_B }).source === 'stored');

  const scopedCtx = { callerRole: 'MANAGER', stored_scope: null, effective_scope: { level: 'location', location_uuids: [SITE_A], group_uuids: [] }, scope_source: 'stored' };
  out = await run({ auth: { uuid: 'mgr-1', company_uuid: COMPANY }, caller: scopedCtx, target: { uuid: 'tgt-1', settings: {} }, raw: { level: 'location', location_uuids: [SITE_A, SITE_B] } });
  ok('5.6  ATTACK: through the REAL route, granting wider than your own is refused', out.status, 403);
  ok('5.7  and NOTHING was written', world.written.length, 0);
  isTrue('5.8  and the refusal was written down, with the actor and the target',
    world.logged.some((l) => l.includes('refused') && l.includes('mgr-1') && l.includes('tgt-1') && l.includes('"outcome":"failure"')));

  out = await run({ auth: ownerAuth, caller: ownerCtx, target: { uuid: 'owner-1', settings: {} }, raw: { level: 'location', location_uuids: [SITE_A] } });
  ok('5.9  ATTACK: through the REAL route, editing your own scope is refused', out.status, 403);
  ok('5.10 and nothing was written for that either', world.written.length, 0);

  out = await run({ auth: ownerAuth, caller: ownerCtx, target: { uuid: 'tgt-1', settings: {} }, raw: { level: 'location', location_uuids: ['not-a-real-office'] } });
  ok('5.11 a value naming an office that does not exist is refused', out.status, 422);
  isTrue('5.12 and that refusal is written down too', world.logged.some((l) => l.includes('value refused') && l.includes('"outcome":"failure"')));
}

console.log(`\n${checks} checks, ${failed} failed`);
if (MUTANT && failed === 0) {
  console.log('MUTANT RUN PASSED - that is itself the failure: the suite cannot tell N-1 is missing.');
  process.exit(1);
}
process.exit(failed ? 1 : 0);
})().catch((error) => { console.error('REFUSED:', error && error.stack); process.exit(2); });
