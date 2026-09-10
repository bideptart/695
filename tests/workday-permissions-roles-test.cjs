/* Stage C (roles) of the agent workday, the browser's copy: every one of the
 * nine keys against every role string the site can meet (AGENT, MANAGER,
 * SUB-ADMIN, SUPERVISOR, ADMIN, SUPER-ADMIN, a custom name, a uuid, nothing),
 * the company lock, the supervisor switch, the custom-role object exactly as
 * /api/user/info hands it to useUser(), and - the part that keeps three
 * codebases honest - a key-by-key diff of the site's table against the two
 * servers' tables, read from their own source files.
 *
 *   npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
 *     --format=cjs --outfile=tests/workday-permissions.build.cjs \
 *     --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs --alias:@=./src
 *   npx esbuild ${CAMPAIGN_API:-/root/mcm-wt/campaign-api-preview-blockers}/src/constants/workdayPermissions.ts \
 *     --format=cjs --outfile=tests/workday-server-campaign.build.cjs
 *   npx esbuild ${DEFAULT_API:-/root/UCAAS/mcm-repos/default-api}/src/constants/workdayPermissions.ts \
 *     --format=cjs --outfile=tests/workday-server-gateway.build.cjs
 *   node --test tests/workday-permissions-roles-test.cjs
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const site = require('./workday-permissions.build.cjs');
const campaign = require('./workday-server-campaign.build.cjs');
const gateway = require('./workday-server-gateway.build.cjs');

const { WORKDAY_KEYS, WORKDAY_DEFAULTS, can, decideFor, normaliseDutyPolicy, workdayColumnForRole, workdayTreePath } = site;

/* Every role string the site can meet, with the column each one reads. */
const ROLES = {
  AGENT: 'AGENT',
  MANAGER: 'SUPERVISOR',
  'SUB-ADMIN': 'SUPERVISOR',
  SUPERVISOR: 'SUPERVISOR',
  ADMIN: 'ADMIN',
  'SUPER-ADMIN': 'ADMIN',
  /* unknown: a custom role's name, a uuid, an empty string, nothing */
  'Night shift': 'AGENT',
  '2f1c0c7e-0000-4000-8000-000000000000': 'AGENT',
  'ADMIN-like': 'AGENT',
  '': 'AGENT',
};
const person = (role, extra = {}) => ({ user_info: { role, ...extra } });

test('9 keys x every role: the column decides, and only the column, when nothing else is set', () => {
  for (const [role, column] of Object.entries(ROLES)) {
    assert.equal(workdayColumnForRole(role), column, role);
    for (const key of WORKDAY_KEYS) {
      const expected = key === 'duty.others' && role === 'SUPERVISOR' ? false /* the switch, off by default */ : WORKDAY_DEFAULTS[key][column];
      assert.equal(can(person(role), key), expected, `${role || '(empty)'} ${key}`);
    }
  }
  /* No user at all reads the AGENT column. */
  for (const key of WORKDAY_KEYS) {
    assert.equal(can(null, key), WORKDAY_DEFAULTS[key].AGENT, `null ${key}`);
    assert.equal(can(undefined, key), WORKDAY_DEFAULTS[key].AGENT, `undefined ${key}`);
    assert.equal(can({ user_info: null }, key), WORKDAY_DEFAULTS[key].AGENT, `no user_info ${key}`);
  }
});

test('the lock: only duty.own, only the AGENT column, with the sentence the chip shows', () => {
  for (const [role, column] of Object.entries(ROLES)) {
    const decision = decideFor(person(role), 'duty.own', { lockOwnStatus: true });
    assert.equal(decision.ok, column !== 'AGENT', `${role || '(empty)'} under the lock`);
    if (!decision.ok) {
      assert.equal(decision.reason, 'locked');
      assert.equal(decision.message, 'Your supervisor sets your status.');
      assert.equal(site.LOCKED_SENTENCE, decision.message);
    }
    for (const key of WORKDAY_KEYS) {
      if (key === 'duty.own') continue;
      assert.equal(can(person(role), key, { lockOwnStatus: true }), can(person(role), key), `${role} ${key} is not the lock's business`);
    }
  }
});

test('the supervisor switch: only duty.others, only the SUPERVISOR role string', () => {
  assert.equal(can(person('SUPERVISOR'), 'duty.others'), false);
  assert.equal(decideFor(person('SUPERVISOR'), 'duty.others').reason, 'policy');
  assert.equal(can(person('SUPERVISOR'), 'duty.others', { supervisorMayChangeDuty: true }), true);
  assert.equal(can(person('supervisor'), 'duty.others', { supervisorMayChangeDuty: false }), false);
  /* A ticked box cannot open what the company has not switched on. */
  const ticked = person('SUPERVISOR', { custom_role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: true } } } } } });
  assert.equal(can(ticked, 'duty.others'), false);
  assert.equal(can(ticked, 'duty.others', { supervisorMayChangeDuty: true }), true);
  for (const role of ['MANAGER', 'SUB-ADMIN', 'ADMIN']) {
    assert.equal(can(person(role), 'duty.others', { supervisorMayChangeDuty: false }), true, `${role} is not gated by the switch`);
  }
  for (const key of WORKDAY_KEYS) {
    if (key === 'duty.others') continue;
    assert.equal(can(person('SUPERVISOR'), key, { supervisorMayChangeDuty: true }), can(person('SUPERVISOR'), key), key);
  }
});

test('the custom role as /api/user/info hands it over: role = the parent key, custom_role_data.permission = the tree, often as a JSON string', () => {
  /* UserController includes custom_role_data {name, permission, description}
     and role_data {name, description, permission}; since the people rules of
     9 Sep the role column carries the parent's key, not the custom name. */
  const fromMysql = JSON.stringify({ plan_features: { agent_workday: { action: { reports_agents_view: false, reports_agents_export: 'false' } }, reports: { action: { call: true } } } });
  const reportsRole = {
    user_info: {
      uuid: 'u-1',
      role: 'MANAGER',
      custom_role_uuid: 'c-reports',
      custom_role_data: { name: 'Reports and monitoring', description: '', permission: fromMysql },
      role_data: { name: 'MANAGER', description: '', permission: null },
      permission: null,
    },
  };
  assert.equal(can(reportsRole, 'reports.agents.view'), false, 'the unticked box narrows the MANAGER column');
  assert.equal(decideFor(reportsRole, 'reports.agents.view').reason, 'tree');
  assert.equal(can(reportsRole, 'reports.agents.export'), false, '"false" as a string counts');
  assert.equal(can(reportsRole, 'duty.others'), true, 'a key the tree does not name reads the parent column');
  assert.equal(can(reportsRole, 'campaign.timers.manage'), false);

  /* Old rows: the custom name in the role column. The site cannot resolve the
     parent, so it reads the narrow column unless the tree says otherwise -
     the server resolves the parent and answers for real. */
  const oldRow = { user_info: { role: 'Reports and monitoring', custom_role_data: { permission: fromMysql } } };
  assert.equal(can(oldRow, 'duty.others'), false);
  assert.equal(can(oldRow, 'reports.agents.view'), false);

  /* Precedence is the one hooks/rbac.tsx uses: custom role, then role, then the person. */
  const layered = {
    user_info: {
      role: 'AGENT',
      custom_role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: true } } } } },
      role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: false } } } } },
      permission: { plan_features: { agent_workday: { action: { duty_others: false } } } },
    },
  };
  assert.equal(can(layered, 'duty.others'), true);
  delete layered.user_info.custom_role_data;
  assert.equal(can(layered, 'duty.others'), false);
  delete layered.user_info.role_data;
  layered.user_info.permission = { plan_features: { agent_workday: { action: { duty_others: 1 } } } };
  assert.equal(can(layered, 'duty.others'), true);
  /* A tree that does not reach the key, or holds junk there, is no box. */
  assert.equal(can(person('AGENT', { custom_role_data: { permission: 'not json' } }), 'duty.others'), false);
  assert.equal(can(person('AGENT', { custom_role_data: { permission: { plan_features: { agent_workday: { action: { duty_others: 'yes' } } } } } }), 'duty.others'), false);
  /* The owner is never narrowed. */
  assert.equal(can(person('ADMIN', { custom_role_data: { permission: { plan_features: { agent_workday: { action: { duty_lock: false } } } } } }), 'duty.lock'), true);
  assert.equal(decideFor(person('ADMIN'), 'duty.lock').reason, 'owner');
});

test('normaliseDutyPolicy: every stored shape reads as two booleans', () => {
  const cases = [
    [undefined, false, false],
    [null, false, false],
    ['garbage', false, false],
    [{}, false, false],
    [{ lock_own_status: true }, true, false],
    [{ lock_own_status: '1', supervisor_may_change_duty: 'true' }, true, true],
    [{ lock_own_status: 1, supervisor_may_change_duty: 1 }, true, true],
    [{ lock_own_status: 0, supervisor_may_change_duty: '0' }, false, false],
    [{ lock_own_status: 'false', supervisor_may_change_duty: false }, false, false],
    [{ lock_own_status: 'yes', supervisor_may_change_duty: 'on' }, false, false],
    [{ schema_version: 1, lock_own_status: false, supervisor_may_change_duty: true }, false, true],
  ];
  for (const [raw, lock, sw] of cases) {
    assert.deepEqual(normaliseDutyPolicy(raw), { schema_version: 1, lock_own_status: lock, supervisor_may_change_duty: sw }, JSON.stringify(raw));
  }
  assert.deepEqual(site.DEFAULT_DUTY_POLICY, { schema_version: 1, lock_own_status: false, supervisor_may_change_duty: false });
});

/* ---- the three tables, read from the three source files ---------------- */

test('the site, campaign-api and the gateway carry the same keys, in the same order', () => {
  assert.deepEqual([...campaign.WORKDAY_KEYS], [...WORKDAY_KEYS]);
  assert.deepEqual([...gateway.WORKDAY_KEYS], [...WORKDAY_KEYS]);
  assert.equal(WORKDAY_KEYS.length, 9);
});

test('WORKDAY_DEFAULTS agree key by key, column by column', () => {
  for (const key of WORKDAY_KEYS) {
    for (const column of ['AGENT', 'SUPERVISOR', 'ADMIN']) {
      assert.equal(campaign.WORKDAY_DEFAULTS[key][column], WORKDAY_DEFAULTS[key][column], `campaign-api ${key}.${column}`);
      assert.equal(gateway.WORKDAY_DEFAULTS[key][column], WORKDAY_DEFAULTS[key][column], `gateway ${key}.${column}`);
    }
    assert.deepEqual(Object.keys(campaign.WORKDAY_DEFAULTS[key]).sort(), ['ADMIN', 'AGENT', 'SUPERVISOR'], key);
    assert.deepEqual(Object.keys(gateway.WORKDAY_DEFAULTS[key]).sort(), ['ADMIN', 'AGENT', 'SUPERVISOR'], key);
  }
});

test('the sentences the Roles screen shows are the same three files', () => {
  assert.deepEqual(campaign.WORKDAY_SENTENCES, site.WORKDAY_SENTENCES);
  assert.deepEqual(gateway.WORKDAY_SENTENCES, site.WORKDAY_SENTENCES);
  for (const key of WORKDAY_KEYS) {
    assert.equal(campaign.workdayTreePath(key), workdayTreePath(key), key);
    assert.equal(gateway.workdayTreePath(key), workdayTreePath(key), key);
  }
  assert.equal(campaign.WORKDAY_TREE_MODULE, site.WORKDAY_TREE_MODULE);
  assert.equal(gateway.WORKDAY_TREE_MODULE, site.WORKDAY_TREE_MODULE);
  for (const reason of ['default', 'tree', 'locked']) {
    assert.equal(campaign.WORKDAY_REFUSALS[reason], site.WORKDAY_REFUSALS[reason], reason);
    assert.equal(gateway.WORKDAY_REFUSALS[reason], site.WORKDAY_REFUSALS[reason], reason);
  }
});

test('every role string reads the same column in all three files', () => {
  const strings = [...Object.keys(ROLES), 'admin', 'sub_admin', ' Manager ', 'super_admin', 'Supervisor', null, undefined, 42];
  for (const role of strings) {
    const mine = workdayColumnForRole(role);
    assert.equal(campaign.workdayColumnForRole(role), mine, `campaign-api reads ${JSON.stringify(role)} as ${mine}`);
    assert.equal(gateway.workdayColumnForRole(role), mine, `gateway reads ${JSON.stringify(role)} as ${mine}`);
  }
});

test('resolveWorkdayPermission answers the same in all three files for every role x key x lock x box', () => {
  let compared = 0;
  for (const role of Object.keys(ROLES)) {
    for (const key of WORKDAY_KEYS) {
      for (const lockOwnStatus of [false, true]) {
        for (const tree of [undefined, true, false]) {
          for (const supervisorMayChangeDuty of [false, true]) {
            const input = { role, key, lockOwnStatus, tree, supervisorMayChangeDuty };
            const mine = site.resolveWorkdayPermission(input);
            const theirs = gateway.resolveWorkdayPermission(input);
            assert.equal(theirs.ok, mine.ok, `gateway ${JSON.stringify(input)}`);
            if (mine.reason !== 'policy') assert.equal(theirs.reason, mine.reason, `gateway reason ${JSON.stringify(input)}`);
            else assert.equal(theirs.reason, 'switch_off', 'the gateway names the same refusal switch_off');
            /* campaign-api never reads the switch: the gateway has refused a
               SUPERVISOR's duty.others before forwarding, so that one cell is
               compared with the switch on. */
            const other = campaign.resolveWorkdayPermission(input);
            const reference = role === 'SUPERVISOR' && key === 'duty.others' ? site.resolveWorkdayPermission({ ...input, supervisorMayChangeDuty: true }) : mine;
            assert.equal(other.ok, reference.ok, `campaign-api ${JSON.stringify(input)}`);
            assert.equal(other.reason, reference.reason, `campaign-api reason ${JSON.stringify(input)}`);
            compared++;
          }
        }
      }
    }
  }
  assert.equal(compared, Object.keys(ROLES).length * 9 * 2 * 3 * 2);
});
