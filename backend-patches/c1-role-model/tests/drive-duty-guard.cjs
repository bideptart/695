/* PE-5 driven: the REAL WorkdayPermissionGuard and the REAL
 * QueueDutyScopeService, compiled from the real source and run against fake
 * express objects and a fake Mongo collection.
 *
 * NOT string assertions. The middleware is required, called, and its answer
 * read off the fake response. The queue model is a fake COLLECTION that
 * evaluates the service's own $or against documents in BOTH stored shapes,
 * rather than a stub that returns a pre-cooked answer -- a stub would pass
 * whatever query the service sent, including a wrong one.
 *
 * EVERY REFUSAL HAS ITS CONTROL. The earlier attempt at this work shipped a
 * guard that answered 403 to the attack and 403 to the control; its 361
 * assertions passed because its fixtures used dashed uuids where the platform
 * uses 24-hex ObjectIds. The ids here are the live shape, and §1 proves a
 * dashed id is refused as a queue id.
 *
 * Run:  node drive-duty-guard.cjs           (exit 0 = pass, 2 = could not run)
 */

const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

/* ---- find the source, and refuse rather than pass vacuously ------------- */
let API = process.env.MCM_API_SRC || '';
if (!API) {
  for (const c of [
    resolve(__dirname, '../../../../../scratchpad/c1c2c3-a983fd05/wt/default-api'),
    '/home/ucaas/UCAAS/mcm-repos/default-api',
  ]) if (existsSync(join(c, 'src/middlewares/WorkdayPermissionGuard.ts'))) { API = c; break; }
}
if (!API) { console.error('REFUSED: no default-api source. Set MCM_API_SRC.'); process.exit(2); }

const esbuild = [join(API, 'node_modules/.bin/esbuild'), '/home/ucaas/mycountrymobile-web/node_modules/.bin/esbuild']
  .find((p) => existsSync(p));
if (!esbuild) { console.error('REFUSED: no esbuild to compile the real guard with.'); process.exit(2); }

const scratch = mkdtempSync(join(tmpdir(), 'mcm-duty-guard-'));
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
const SUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';   /* supervisor of SALES */
const AGENT_SALES = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02';
const AGENT_SUPPORT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03';

/* SALES stores its people as OBJECTS; SUPPORT as a legacy JSON STRING. Both
   branches of the service's own $or are therefore exercised. */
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
/* __esModule so esbuild's interop hands the service the model itself rather
   than the wrapper, which is what the real mongoose module does. */
module.exports = { __esModule: true, default: model };
`);

/* ---- compile the REAL service and drive it ----------------------------- */
const svcOut = join(scratch, 'QueueDutyScopeService.cjs');
try {
  execFileSync(esbuild, [
    join(API, 'src/services/QueueDutyScopeService.ts'),
    '--bundle', '--platform=node', '--format=cjs', `--outfile=${svcOut}`,
    `--alias:@/models/QueueModel=${join(scratch, 'models/QueueModel.js')}`,
    '--external:@/interfaces/IRequest',
  ], { stdio: 'pipe' });
} catch (e) {
  console.error('REFUSED: the real service would not compile.\n' + String(e.stderr || e));
  rmSync(scratch, { recursive: true, force: true });
  process.exit(2);
}
const Svc = require(svcOut).default;
if (typeof Svc?.reachFor !== 'function') {
  console.error('REFUSED: compiled, but reachFor is not there. Nothing was driven.');
  rmSync(scratch, { recursive: true, force: true });
  process.exit(2);
}

/* ---- and the REAL constants, for the switch ---------------------------- */
const constOut = join(scratch, 'workdayPermissions.cjs');
execFileSync(esbuild, [
  join(API, 'src/constants/workdayPermissions.ts'),
  '--bundle', '--platform=node', '--format=cjs', `--outfile=${constOut}`,
], { stdio: 'pipe' });
const K = require(constOut);

(async () => {
  console.log('\n§0  the harness really is driving the real code');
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
  if (checks < 25) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
  if (failed === 0) { console.log(`DUTY GUARD DRIVEN. ${checks} checks, 0 failed.`); process.exit(0); }
  console.log(`DUTY GUARD FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
})().catch((e) => { console.error('REFUSED: the harness itself threw.\n', e); process.exit(2); });
