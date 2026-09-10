/* The agent-workday permission keys: the defaults per role, the tree
 * override, the company lock, and the shape the Roles screen merges in.
 *
 *   npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
 *     --format=cjs --outfile=tests/workday-permissions.build.cjs \
 *     --alias:@=./src
 *   node --test tests/workday-permissions-test.cjs
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('./workday-permissions.build.cjs');

const {
  WORKDAY_KEYS,
  WORKDAY_DEFAULTS,
  WORKDAY_SENTENCES,
  WORKDAY_TREE_LABELS,
  can,
  decideFor,
  normaliseDutyPolicy,
  resolveWorkdayPermission,
  withWorkdayGroup,
  workdayColumnForRole,
  workdayTreePath,
} = lib;

const person = (role, tree) => ({
  user_info: { role, ...(tree ? { custom_role_data: { permission: { plan_features: tree } } } : {}) },
});

test('every key has a sentence and a full defaults row', () => {
  assert.equal(WORKDAY_KEYS.length, 9);
  for (const key of WORKDAY_KEYS) {
    assert.ok(WORKDAY_SENTENCES[key].startsWith('May '), key);
    assert.deepEqual(Object.keys(WORKDAY_DEFAULTS[key]).sort(), ['ADMIN', 'AGENT', 'SUPERVISOR'], key);
    assert.equal(WORKDAY_TREE_LABELS[workdayTreePath(key)], WORKDAY_SENTENCES[key]);
  }
});

test('the defaults table is the contract shared with both servers', () => {
  const expect = {
    'duty.own': [true, true, true],
    'duty.others': [false, true, true],
    'breaks.reasons.manage': [false, false, true],
    'breaks.limits.manage': [false, false, true],
    'campaign.timers.manage': [false, false, true],
    'reports.agents.view': [true, true, true],
    'reports.agents.export': [false, true, true],
    'reports.agents.schedule': [false, false, true],
    'duty.lock': [false, false, true],
  };
  for (const key of WORKDAY_KEYS) {
    const [agent, supervisor, admin] = expect[key];
    assert.equal(can(person('AGENT'), key), agent, `${key} AGENT`);
    assert.equal(can(person('MANAGER'), key), supervisor, `${key} MANAGER`);
    assert.equal(can(person('SUB-ADMIN'), key), supervisor, `${key} SUB-ADMIN`);
    assert.equal(can(person('ADMIN'), key), admin, `${key} ADMIN`);
    assert.equal(can(person('SUPER-ADMIN'), key), admin, `${key} SUPER-ADMIN`);
  }
});

test('the role string is read the way the servers read it', () => {
  assert.equal(workdayColumnForRole('admin'), 'ADMIN');
  assert.equal(workdayColumnForRole('sub_admin'), 'SUPERVISOR');
  assert.equal(workdayColumnForRole(' Manager '), 'SUPERVISOR');
  assert.equal(workdayColumnForRole('Night shift'), 'AGENT');
  assert.equal(workdayColumnForRole(null), 'AGENT');
  assert.equal(workdayColumnForRole(undefined), 'AGENT');
});

test('the lock refuses only an agent, only their own duty, with the sentence the chip shows', () => {
  const locked = decideFor(person('AGENT'), 'duty.own', { lockOwnStatus: true });
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, 'locked');
  assert.equal(locked.message, 'Your supervisor sets your status.');
  assert.equal(can(person('AGENT'), 'duty.own', { lockOwnStatus: false }), true);
  assert.equal(can(person('MANAGER'), 'duty.own', { lockOwnStatus: true }), true);
  assert.equal(can(person('SUB-ADMIN'), 'duty.own', { lockOwnStatus: true }), true);
  assert.equal(can(person('ADMIN'), 'duty.own', { lockOwnStatus: true }), true);
  /* The lock says nothing about anybody else's duty. */
  assert.equal(can(person('AGENT'), 'duty.others', { lockOwnStatus: true }), false);
  assert.equal(can(person('MANAGER'), 'duty.others', { lockOwnStatus: true }), true);
});

test("a custom role's tree box wins over the column, except for the owner", () => {
  const grants = { agent_workday: { action: { duty_others: true, reports_agents_export: 1 } } };
  const denies = { agent_workday: { action: { duty_others: false, duty_own: 'false' } } };
  assert.equal(can(person('AGENT', grants), 'duty.others'), true);
  assert.equal(can(person('AGENT', grants), 'reports.agents.export'), true);
  assert.equal(can(person('MANAGER', denies), 'duty.others'), false);
  assert.equal(can(person('MANAGER', denies), 'duty.own'), false);
  assert.equal(can(person('ADMIN', denies), 'duty.others'), true);
  /* A key the tree does not name falls back to the column. */
  assert.equal(can(person('AGENT', grants), 'campaign.timers.manage'), false);
  assert.equal(can(person('MANAGER', grants), 'reports.agents.view'), true);
  /* The lock still beats a tree grant of duty.own for an agent. */
  const lockedAnyway = decideFor(
    person('AGENT', { agent_workday: { action: { duty_own: true } } }),
    'duty.own',
    { lockOwnStatus: true },
  );
  assert.equal(lockedAnyway.ok, false);
});

test('the tree is read in the order the app reads it: custom role, then role, then the person', () => {
  const user = {
    user_info: {
      role: 'AGENT',
      custom_role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: true } } } } },
      role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: false } } } } },
    },
  };
  assert.equal(can(user, 'duty.others'), true);
  const viaRole = { user_info: { role: 'MANAGER', role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: false } } } } } } };
  assert.equal(can(viaRole, 'duty.others'), false);
  assert.equal(can(null, 'duty.own'), true);
  assert.equal(can(undefined, 'duty.others'), false);
});

test('the Roles screen gets one extra group with a box per key, and the plan is untouched', () => {
  const plan = { reports: { action: { call: true } } };
  const merged = withWorkdayGroup(plan);
  assert.deepEqual(merged.reports, plan.reports);
  assert.equal(merged.agent_workday.IS_SHOW, true);
  assert.deepEqual(Object.keys(merged.agent_workday.action).sort(), WORKDAY_KEYS.map((k) => k.replace(/\./g, '_')).sort());
  assert.deepEqual(withWorkdayGroup(null).reports, undefined);
  assert.equal(plan.agent_workday, undefined);
});

test('the duty_policy section reads as a boolean whatever shape it arrives in', () => {
  assert.deepEqual(normaliseDutyPolicy(undefined), { schema_version: 1, lock_own_status: false, supervisor_may_change_duty: false });
  assert.deepEqual(normaliseDutyPolicy({ lock_own_status: true }), { schema_version: 1, lock_own_status: true, supervisor_may_change_duty: false });
  assert.equal(normaliseDutyPolicy({ lock_own_status: '1' }).lock_own_status, true);
  assert.equal(normaliseDutyPolicy({ lock_own_status: 'true' }).lock_own_status, true);
  assert.equal(normaliseDutyPolicy({ lock_own_status: 0 }).lock_own_status, false);
  assert.equal(normaliseDutyPolicy('garbage').lock_own_status, false);
});

test('resolveWorkdayPermission is the same function as the server carries', () => {
  assert.equal(resolveWorkdayPermission({ role: 'AGENT', key: 'duty.own' }).reason, 'default');
  assert.equal(resolveWorkdayPermission({ role: 'ADMIN', key: 'duty.lock' }).reason, 'owner');
  assert.equal(resolveWorkdayPermission({ role: 'AGENT', key: 'duty.others', tree: true }).reason, 'tree');
  assert.equal(workdayTreePath('breaks.reasons.manage'), 'agent_workday.action.breaks_reasons_manage');
});
