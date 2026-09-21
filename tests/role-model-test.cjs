/* The five-role model, tested against the trees that are actually stored.
 *
 * `role-model-live-fixture.json` is not invented. It is the verbatim
 * `role_features.permission` for the four plans that carry live companies, plus
 * all four `roles.permission` rows, read from `mycountrymobile_db` on
 * 104.194.8.181 (hostname `reliablesite`) on 20 September 2026. So a test that
 * passes here is a statement about the real data, and a test that fails when
 * the data changes is telling the truth about that too.
 *
 * Run: node tests/role-model-test.cjs
 */

const assert = require('node:assert');
const path = require('node:path');
const {
  SYSTEM_ROLES,
  ADMIN_ROLES,
  ROLE_REACH,
  SCOPE_IS_SETTABLE,
  isSystemRole,
  isAdminRole,
  levelFitsRole,
  CAPABILITY_FAMILIES,
  familyFor,
  modelAllows,
  applyRoleModel,
  isSettled,
  breaches,
  sentinelBreaches,
  SENTINEL_LEAVES,
  SUPERVISOR_ROLE_ROW,
  supervisorTreeFrom,
  CONTAINMENT_CHAIN,
  containmentBreaks,
} = require(path.join(__dirname, 'role-model.build.cjs'));

const live = require(path.join(__dirname, 'role-model-live-fixture.json'));

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  assert.ok(condition, message);
};
const eq = (actual, expected, message) => {
  checks += 1;
  assert.deepStrictEqual(actual, expected, message);
};

/* ---------------------------------------------------------------- */
/* 1. The roles, against roleGuard.js on 181                          */
/* ---------------------------------------------------------------- */

eq(
  [...SYSTEM_ROLES],
  ['ADMIN', 'SUB-ADMIN', 'MANAGER', 'AGENT', 'SUPERVISOR'],
  'SYSTEM_ROLES must match SYSTEM_ROLE_KEYS in helpers/roleGuard.js exactly, in order',
);
eq(
  [...ADMIN_ROLES],
  ['ADMIN', 'MANAGER', 'SUB-ADMIN'],
  'ADMIN_ROLES must match helpers/roleGuard.js: AGENT and SUPERVISOR are deliberately absent',
);
ok(!ADMIN_ROLES.includes('SUPERVISOR'), 'a supervisor is never an administrator');
ok(!ADMIN_ROLES.includes('AGENT'), 'an agent is never an administrator');

ok(isSystemRole('supervisor'), 'role keys are matched case-insensitively');
ok(!isSystemRole('SUPERVISORZZZ'), 'NEGATIVE CONTROL: an invented role is not a system role');
ok(isAdminRole('manager') && !isAdminRole('agent'), 'isAdminRole follows ADMIN_ROLES');

/* effectiveScope in helpers/adminScope.js, branch by branch. */
eq(ROLE_REACH.ADMIN, 'company', 'ADMIN: companyScope(), a stored key is ignored');
eq(ROLE_REACH.MANAGER, 'location', 'MANAGER: locationScope, defaulting to their own site');
eq(ROLE_REACH['SUB-ADMIN'], 'group', 'SUB-ADMIN: always group, the groups they MANAGE');
eq(ROLE_REACH.SUPERVISOR, 'group', 'SUPERVISOR: always group, the groups they BELONG to');
eq(ROLE_REACH.AGENT, 'self', 'AGENT: the fall-through, an empty list read as "only me"');

/* decideScopeChange rules 5, 5b and 7. */
eq(SCOPE_IS_SETTABLE.ADMIN, false, 'rule 5: the owner is never scoped');
eq(SCOPE_IS_SETTABLE.SUPERVISOR, false, "rule 5b: a supervisor's scope is not set by hand");
eq(SCOPE_IS_SETTABLE.AGENT, false, 'rule 7: scope is written on administrators only');
eq(SCOPE_IS_SETTABLE.MANAGER, true, 'rule 7: a location admin may be scoped');
eq(SCOPE_IS_SETTABLE['SUB-ADMIN'], true, 'rule 7: a group admin may be scoped');

/* levelFitsRole, mirroring the two refusals in adminScope.js. */
ok(levelFitsRole('SUB-ADMIN', 'group'), 'a group admin takes a group level');
ok(!levelFitsRole('SUB-ADMIN', 'location'), 'GROUP_ADMIN_LEVEL: refused a location');
ok(!levelFitsRole('SUB-ADMIN', 'company'), 'GROUP_ADMIN_LEVEL: refused the company');
ok(levelFitsRole('MANAGER', 'location'), 'a location admin takes a location');
ok(levelFitsRole('MANAGER', 'company'), 'a location admin may be widened to the company');
ok(!levelFitsRole('MANAGER', 'group'), 'LOCATION_ADMIN_LEVEL: groups are for group admins');
ok(!levelFitsRole('AGENT', 'location'), 'an agent administers nobody, so no level fits');

/* REGIONAL ADMIN. The reference platform's fixed access type is reproduced by a MANAGER
   carrying several locations: adminScope.js validates a LIST with no upper
   bound and tests membership across it. The model must therefore accept a
   location level for MANAGER regardless of how many sites are meant, which is
   what makes the fifth access type need no fifth role row. */
ok(
  levelFitsRole('MANAGER', 'location'),
  'Regional Admin = MANAGER at location level with several location_uuids; no sixth role',
);

/* ---------------------------------------------------------------- */
/* 2. The families                                                    */
/* ---------------------------------------------------------------- */

ok(CAPABILITY_FAMILIES.length >= 10, 'the families cover the capability surface');
ok(
  CAPABILITY_FAMILIES.every((f) => f.holders.includes('ADMIN')),
  'the account owner holds every family; evaluatePermission short-circuits ADMIN anyway',
);
ok(
  CAPABILITY_FAMILIES.every((f) => f.id && f.title && f.because),
  'every family says what it is and why it lands where it does',
);
eq(
  CAPABILITY_FAMILIES[CAPABILITY_FAMILIES.length - 1].id,
  'doing.the.job',
  'the catch-all must be last, or it would swallow every earlier family',
);

/* Order is load-bearing: a delete must not be read as a view. */
eq(
  familyFor('account_setting.access.USER.action.delete').id,
  'people.identity',
  'removing somebody is an identity act, not a read',
);
eq(
  familyFor('account_setting.access.USER.action.edit').id,
  'people.configure',
  "changing a person's settings is its own family, because a supervisor is refused it",
);
eq(
  familyFor('account_setting.access.USER.IS_SHOW').id,
  'people.read',
  'seeing the staff list is a read',
);
eq(familyFor('billing.action.change_plan').id, 'money', 'changing the plan costs money');
eq(
  familyFor('account_setting.access.SITE.action.delete').id,
  'money',
  'destroying an office changes the shape of the account',
);
eq(
  familyFor('account_setting.access.SITE.action.edit').id,
  'people.read',
  'editing an office a location admin runs is not a signatory act',
);
eq(
  familyFor('monitoring_features.action.listen').id,
  'supervision',
  'listening to a live call is supervision, whichever module name carries it',
);
eq(
  familyFor('monitoring.action.listen').id,
  'supervision',
  'the built-in trees spell it `monitoring`, role_features spells it `monitoring_features`',
);
eq(
  familyFor('chat.action.reply').id,
  'doing.the.job',
  'anything no family claims is work, and everybody does the work',
);

/* ---------------------------------------------------------------- */
/* 3. What each role may hold                                         */
/* ---------------------------------------------------------------- */

ok(modelAllows('ADMIN', 'anything.at.all'), 'ADMIN passes everything, as evaluatePermission does');

/* The supervisor: monitors, configures nothing. This is the owner's defining
   constraint and SUPERVISOR_CONFIGURE_KEYS in adminScope.js. */
ok(modelAllows('SUPERVISOR', 'monitoring_features.action.listen'), 'a supervisor may listen');
ok(modelAllows('SUPERVISOR', 'monitoring_features.action.whisper'), 'a supervisor may whisper');
ok(modelAllows('SUPERVISOR', 'monitoring_features.action.barge'), 'a supervisor may barge');
ok(modelAllows('SUPERVISOR', 'account_setting.access.USER.IS_SHOW'), 'a supervisor sees their team');
ok(
  !modelAllows('SUPERVISOR', 'account_setting.access.USER.action.edit'),
  'SUPERVISOR_CONFIGURE_KEYS: a supervisor configures nothing',
);
ok(
  !modelAllows('SUPERVISOR', 'account_setting.access.USER.action.delete'),
  'a supervisor never removes anybody',
);
ok(!modelAllows('SUPERVISOR', 'billing.action.change_plan'), 'a supervisor touches no money');
ok(
  !modelAllows('SUPERVISOR', 'phone_system_action.access.QUEUE.action.edit'),
  'a supervisor changes no routing',
);

/* The agent: does the work, administers nobody. */
ok(modelAllows('AGENT', 'chat.action.reply'), 'an agent does the job they were hired for');
ok(modelAllows('AGENT', 'contact.action.add'), 'an agent keeps contacts');
ok(
  modelAllows('AGENT', 'reports.access.CALL_LOG.call_report_permission.himself'),
  'an agent sees their own calls',
);
ok(
  !modelAllows('AGENT', 'reports.access.CALL_LOG.call_report_permission.all'),
  "an agent does not search the whole company's calls",
);
ok(!modelAllows('AGENT', 'monitoring_features.action.listen'), 'an agent listens to nobody');
ok(!modelAllows('AGENT', 'account_setting.access.USER.action.edit'), 'an agent edits nobody');

/* Every sentinel is refused to every non-owner role that should not hold it.
   These are the seven leaves the live data hands an AGENT on all 72 companies. */
for (const leaf of SENTINEL_LEAVES) {
  ok(!modelAllows('AGENT', leaf), `an agent must not hold ${leaf}`);
  ok(!modelAllows('SUPERVISOR', leaf), `a supervisor must not hold ${leaf}`);
}

/* The group admin keeps the membership verb and loses the identity verbs —
   the GROUP_IDENTITY_KEYS line, restated as data. */
ok(
  modelAllows('SUB-ADMIN', 'account_setting.access.USER.action.edit'),
  'a group admin edits membership and duty',
);
ok(
  !modelAllows('SUB-ADMIN', 'account_setting.access.USER.action.delete'),
  'GROUP_IDENTITY_KEYS: a group admin never removes a person',
);
ok(
  !modelAllows('SUB-ADMIN', 'account_setting.access.USER.action.add'),
  'creating a person is an identity act',
);
ok(
  modelAllows('MANAGER', 'account_setting.access.USER.action.delete'),
  'a location admin owns the staff list for their location',
);
ok(
  !modelAllows('MANAGER', 'billing.action.change_plan'),
  'principle 1: the person who runs a location still cannot spend',
);
ok(!modelAllows('MANAGER', 'virtual_numbers.action.buy'), 'buying a number is a signatory act');
ok(
  modelAllows('MANAGER', 'virtual_numbers.action.set_forwarding'),
  'pointing an existing number is day-to-day administration',
);

/* ---------------------------------------------------------------- */
/* 4. The model is ordered, so the custom-role ceiling holds          */
/* ---------------------------------------------------------------- */

for (const [narrower, wider] of CONTAINMENT_CHAIN) {
  eq(
    containmentBreaks(narrower, wider),
    [],
    `${narrower} must hold nothing ${wider} does not, or capping a custom role at its parent leaks`,
  );
}
ok(
  containmentBreaks('SUPERVISOR', 'AGENT').length > 0,
  'SUPERVISOR and AGENT are deliberately NOT ordered: one sees more, the other does more',
);

/* ---------------------------------------------------------------- */
/* 5. applyRoleModel against the live trees                           */
/* ---------------------------------------------------------------- */

const PLANS = ['Ultimate', 'Professional', 'Starter', 'Business phone Standard'];
const leavesOf = (tree, prefix = '') => {
  const out = new Map();
  if (tree && typeof tree === 'object' && !Array.isArray(tree)) {
    for (const [k, v] of Object.entries(tree)) {
      for (const [ik, iv] of leavesOf(v, prefix ? `${prefix}.${k}` : k)) out.set(ik, iv);
    }
  } else {
    out.set(prefix, tree);
  }
  return out;
};

for (const plan of PLANS) {
  const manager = live[plan] && live[plan].MANAGER;
  ok(manager, `fixture carries the live MANAGER tree for ${plan}`);

  for (const role of ['MANAGER', 'SUB-ADMIN', 'SUPERVISOR', 'AGENT']) {
    const result = applyRoleModel(role, manager);

    /* Never invents a key and never drops one: the key set is identical. */
    eq(
      [...leavesOf(result.tree).keys()].sort(),
      [...leavesOf(manager).keys()].sort(),
      `${plan}/${role}: the key set must be exactly the template's — no key added, none dropped`,
    );

    /* Never turns anything on. */
    const before = leavesOf(manager);
    for (const [leaf, value] of leavesOf(result.tree)) {
      if (value === true) {
        ok(
          before.get(leaf) === true || before.get(leaf) === 1 || before.get(leaf) === 'true',
          `${plan}/${role}: ${leaf} was switched ON, but the model only ever removes`,
        );
      }
    }

    /* Idempotent: the migration must be re-runnable. */
    ok(isSettled(role, result.tree), `${plan}/${role}: applying the model twice changes nothing`);
    eq(
      applyRoleModel(role, result.tree).withheld,
      [],
      `${plan}/${role}: a second run withholds nothing further`,
    );

    /* The output satisfies the model it was built from. */
    eq(breaches(role, result.tree), [], `${plan}/${role}: the migrated tree holds no breach`);
    eq(
      sentinelBreaches(role, result.tree),
      [],
      `${plan}/${role}: no sentinel leaf survives the migration`,
    );

    /* The wrapper survives. Getting this wrong is the exact mistake that made a
       permission query answer "nobody holds this" for every role on 181. */
    ok(
      Object.prototype.hasOwnProperty.call(result.tree, 'plan_features'),
      `${plan}/${role}: the plan_features wrapper must be preserved`,
    );
  }
}

/* ---------------------------------------------------------------- */
/* 6. The live data, as it stands today. These assert the DEFECT.    */
/* ---------------------------------------------------------------- */

/* Every populated plan hands an AGENT the administrative leaves. If one of
   these ever fails, the data has been migrated and the report needs rewriting
   — which is the point of asserting it rather than describing it. */
for (const plan of PLANS) {
  const agentToday = live[plan] && live[plan].AGENT;
  ok(agentToday, `fixture carries the live AGENT tree for ${plan}`);
  const found = sentinelBreaches('AGENT', agentToday);
  ok(
    found.includes('account_setting.access.USER.action.edit'),
    `${plan}: today's AGENT tree grants people-edit (this is the defect being fixed)`,
  );
  ok(
    found.includes('account_setting.access.USER.action.delete'),
    `${plan}: today's AGENT tree grants people-delete`,
  );
  ok(
    found.includes('account_setting.access.SITE.action.delete'),
    `${plan}: today's AGENT tree grants site-delete`,
  );
}

/* The roles table: AGENT, MANAGER and SUB-ADMIN are byte-identical. */
const rt = live.__roles_table__;
eq(
  JSON.stringify(rt.AGENT),
  JSON.stringify(rt.MANAGER),
  'the defect: AGENT and MANAGER carry the same built-in tree',
);
eq(
  JSON.stringify(rt.MANAGER),
  JSON.stringify(rt['SUB-ADMIN']),
  'the defect: MANAGER and SUB-ADMIN carry the same built-in tree',
);
ok(
  JSON.stringify(rt.ADMIN) !== JSON.stringify(rt.MANAGER),
  'POSITIVE CONTROL: ADMIN does differ, so the comparison above discriminates',
);

/* And the model fixes it: the three stop being identical once applied. */
const fixed = {
  MANAGER: applyRoleModel('MANAGER', rt.MANAGER).tree,
  'SUB-ADMIN': applyRoleModel('SUB-ADMIN', rt.MANAGER).tree,
  AGENT: applyRoleModel('AGENT', rt.MANAGER).tree,
  SUPERVISOR: applyRoleModel('SUPERVISOR', rt.MANAGER).tree,
};
ok(
  JSON.stringify(fixed.AGENT) !== JSON.stringify(fixed.MANAGER),
  'after the migration an agent and a location admin differ',
);
ok(
  JSON.stringify(fixed['SUB-ADMIN']) !== JSON.stringify(fixed.MANAGER),
  'after the migration a group admin and a location admin differ',
);
ok(
  JSON.stringify(fixed.SUPERVISOR) !== JSON.stringify(fixed.AGENT),
  'after the migration a supervisor and an agent differ',
);

/* ---------------------------------------------------------------- */
/* 7. SUPERVISOR                                                      */
/* ---------------------------------------------------------------- */

eq(SUPERVISOR_ROLE_ROW.company_uuid, 'PREDEFINED', 'RoleResolverService loads only PREDEFINED rows');
eq(SUPERVISOR_ROLE_ROW.name, 'SUPERVISOR', 'the key resolveRequestedRole normalises and looks up');
eq(SUPERVISOR_ROLE_ROW.display, 1, 'pickable from a list, like AGENT, MANAGER and SUB-ADMIN');
ok(SUPERVISOR_ROLE_ROW.description.length > 40, 'the row explains itself to whoever picks it');

const sup = supervisorTreeFrom(live.Ultimate.MANAGER);
ok(sup.withheld.length > 0, 'deriving a supervisor from a location admin removes things');
ok(
  sup.kept.some((leaf) => leaf.startsWith('monitoring')),
  'and keeps the monitoring verbs, which are the reason the role exists',
);
eq(breaches('SUPERVISOR', sup.tree), [], 'the derived supervisor tree holds no breach');

/* Derived by subtraction from MANAGER, never by addition to AGENT. */
const supLeaves = leavesOf(sup.tree);
const mgrLeaves = leavesOf(live.Ultimate.MANAGER);
for (const [leaf, value] of supLeaves) {
  if (value !== true) continue;
  ok(
    mgrLeaves.get(leaf) === true,
    `supervisor holds ${leaf}, which the MANAGER template does not — nothing may be invented`,
  );
}

/* ---------------------------------------------------------------- */
/* 8. Guards against the ways this has gone wrong before              */
/* ---------------------------------------------------------------- */

/* Unwrapped trees must work too — the browser builds them without the wrapper. */
const unwrapped = applyRoleModel('AGENT', { account_setting: { access: { USER: { action: { edit: true } } } } });
ok(
  !Object.prototype.hasOwnProperty.call(unwrapped.tree, 'plan_features'),
  'an unwrapped tree comes back unwrapped',
);
eq(unwrapped.withheld, ['account_setting.access.USER.action.edit'], 'and is still corrected');

/* MySQL round-trips booleans as "1"/"0" and 1/0. readPermission on 181 reads
   all four shapes, so this must too, and must write back the same shape. */
const stringy = applyRoleModel('AGENT', { plan_features: { account_setting: { access: { USER: { action: { edit: '1' } } } } } });
eq(stringy.withheld, ['account_setting.access.USER.action.edit'], '"1" is read as granted');
eq(
  stringy.tree.plan_features.account_setting.access.USER.action.edit,
  'false',
  'and is written back as a string, so the row does not churn its JSON types',
);
const numeric = applyRoleModel('AGENT', { plan_features: { account_setting: { access: { USER: { action: { edit: 1 } } } } } });
eq(numeric.tree.plan_features.account_setting.access.USER.action.edit, 0, '1 is written back as 0');

/* IS_SHOW is a display flag, not a permission. Withholding it blanks a screen
   instead of refusing an action, which is a worse failure: no explanation. */
ok(modelAllows('AGENT', 'billing.access.PLAN.IS_SHOW'), 'IS_SHOW is never withheld');
ok(modelAllows('SUPERVISOR', 'account_setting.access.SITE.IS_SHOW'), 'nor for a supervisor');

/* A role that is not a role must be refused loudly, not silently allowed. */
assert.throws(() => applyRoleModel('SUPERVISORZZZ', {}), /not one of/, 'an invented role throws');
checks += 1;
ok(!modelAllows('SUPERVISORZZZ', 'chat.action.reply'), 'NEGATIVE CONTROL: an invented role holds nothing');

/* Non-boolean values are carried through untouched rather than coerced. */
const odd = applyRoleModel('AGENT', { plan_features: { reports: { window: 'last_30_days' } } });
eq(odd.tree.plan_features.reports.window, 'last_30_days', 'a non-boolean setting is left alone');
eq(odd.withheld, [], 'and is not counted as a grant');

console.log(`role-model: ${checks} assertions passed against the live 181 trees.`);
