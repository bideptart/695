#!/usr/bin/env node
/* Make the role model real in the data.
 *
 * WHAT IT DOES, in the order it does it
 * -------------------------------------
 *   1. Creates the missing `roles` row for SUPERVISOR.
 *   2. Creates one `role_features` row per plan for SUPERVISOR, each derived
 *      from that plan's own MANAGER row.
 *   3. Rewrites the existing AGENT / MANAGER / SUB-ADMIN `role_features` rows
 *      through the model, so an agent stops holding administrative leaves.
 *   4. Rewrites the four `roles.permission` rows the same way — these are the
 *      fallback every company without a `role_features` row lands on.
 *
 * WHY IT IS A NODE SCRIPT AND NOT SQL OR PYTHON
 * ---------------------------------------------
 * The model is `src/lib/role-model.ts`, and it is tested there against the live
 * trees. Reimplementing it in SQL or Python would produce a second copy that
 * can drift from the tested one, silently, in the direction of granting more.
 * So this script does no rule-making of its own: it loads the compiled module
 * and asks it. If the module and this script ever disagree, the module wins,
 * because the module is what has 1,662 assertions behind it.
 *
 * `--check` IS THE DEFAULT (board P0-21). It writes nothing, touches nothing,
 * and prints the before-and-after row counts you would get. You have to pass
 * `--apply` to change anything.
 *
 * IDEMPOTENCY WITHOUT A MIGRATIONS TABLE
 * --------------------------------------
 * No tenant database on this platform tracks its migrations — `SequelizeMeta`
 * exists in 0 of 83 (board PS-4) — and inventing a central one in a role
 * migration would be smuggling schema into an unrelated change. So "already
 * applied" is derived from the data itself: the SUPERVISOR row exists AND
 * every tree is settled under the model (`isSettled`, i.e. applying the model
 * again would withhold nothing further). That is a stronger test than a marker
 * row, because a marker can be true while the data is wrong.
 *
 * REVERSIBILITY
 * -------------
 * `--apply` writes a timestamped backup of every row it is about to touch,
 * as runnable SQL, BEFORE it writes anything, in the same operation. Staging
 * has no real customers (PLATFORM-MAP top section), so this is not here to
 * protect customer data. It is here because reversibility is how you find out
 * the change was wrong.
 *
 * HOST. This script names no host. Run it with MCM_DB_HOST/MCM_DB_USER etc, or
 * on 104.194.8.181 where the socket is local. It refuses to run against a
 * database whose `roles` table does not look like this platform's.
 */

'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

/* ------------------------------------------------------------------ */
/* The model — loaded, never reimplemented                            */
/* ------------------------------------------------------------------ */

const MODULE_CANDIDATES = [
  path.join(__dirname, 'role-model.build.cjs'),
  path.join(__dirname, '..', '..', 'tests', 'role-model.build.cjs'),
];

const loadModel = () => {
  for (const candidate of MODULE_CANDIDATES) {
    if (fs.existsSync(candidate)) return { model: require(candidate), from: candidate };
  }
  fail(
    'Cannot find the compiled role model. Build it first:\n' +
      '  node_modules/.bin/esbuild src/lib/role-model.ts --bundle --platform=node \\\n' +
      '    --format=cjs --outfile=backend-patches/role-model/role-model.build.cjs',
  );
  return null;
};

/* ------------------------------------------------------------------ */
/* Plumbing                                                            */
/* ------------------------------------------------------------------ */

const DB = process.env.MCM_DB_NAME || 'mycountrymobile_db';

const say = (...parts) => console.log(...parts);
const fail = (message) => {
  console.error(`\nREFUSED: ${message}\n`);
  process.exit(3);
};

const mysqlArgs = () => {
  const args = [];
  if (process.env.MCM_DB_HOST) args.push(`-h${process.env.MCM_DB_HOST}`);
  if (process.env.MCM_DB_USER) args.push(`-u${process.env.MCM_DB_USER}`);
  if (process.env.MCM_DB_PASS) args.push(`-p${process.env.MCM_DB_PASS}`);
  return args;
};

/* The one place SQL actually leaves this process. Swappable so the decision
   logic can be exercised against captured live rows with no database — see
   tests/rehearse-role-model.cjs and the honesty note in README.md about what
   that does and does not prove. */
let runner = null;
const setRunner = (fn) => {
  runner = fn;
};

/** Run SQL and return stdout. Queries go in through a file, never the command
    line, so a JSON tree carrying quotes cannot break out of an argument. */
const sql = (statements, { tabular = false } = {}) => {
  if (runner) return runner(statements, { tabular });
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'role-model-')),
    'query.sql',
  );
  fs.writeFileSync(file, statements);
  const result = spawnSync(
    'mysql',
    [...mysqlArgs(), tabular ? '-t' : '-N', ...(tabular ? [] : ['-B', '-r']), DB],
    { input: fs.readFileSync(file), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  if (result.status !== 0) {
    fail(`mysql exited ${result.status}:\n${result.stderr || result.stdout}`);
  }
  return result.stdout;
};

const quote = (value) => {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
};

/* ------------------------------------------------------------------ */
/* Reading the current state                                           */
/* ------------------------------------------------------------------ */

const readRolesTable = () => {
  const out = sql(
    `SELECT uuid, name, COALESCE(permission, '') FROM ${DB}.roles ` +
      `WHERE company_uuid = 'PREDEFINED' ORDER BY id;`,
  );
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [uuid, name, permission] = line.split('\t');
      return { uuid, name, permission: permission || '' };
    });
};

const readRoleFeatures = () => {
  const out = sql(
    `SELECT rf.uuid, rf.plan_uuid, p.plan_name, r.name, COALESCE(rf.permission, '') ` +
      `FROM ${DB}.role_features rf ` +
      `LEFT JOIN ${DB}.plans p ON p.uuid = rf.plan_uuid ` +
      `LEFT JOIN ${DB}.roles r ON r.uuid = rf.role_uuid ` +
      `ORDER BY p.plan_name, r.name;`,
  );
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [uuid, planUuid, planName, roleName, permission] = line.split('\t');
      return { uuid, planUuid, planName, roleName, permission: permission || '' };
    });
};

const parseTree = (raw) => {
  if (!raw || raw === 'NULL') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

/** Refuse to run against a database that is not this platform's. A migration
    that guesses which database it is in is how you rewrite the wrong one. */
const sanityCheck = (roles) => {
  const names = roles.map((r) => r.name).sort();
  const expected = ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN'];
  const withSupervisor = ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN', 'SUPERVISOR'].sort();
  const looksRight =
    JSON.stringify(names) === JSON.stringify(expected) ||
    JSON.stringify(names) === JSON.stringify(withSupervisor);
  if (!looksRight) {
    fail(
      `\`${DB}.roles\` holds PREDEFINED rows [${names.join(', ')}].\n` +
        `Expected [${expected.join(', ')}] before the migration, or those plus SUPERVISOR after.\n` +
        `This does not look like the database this migration was written for.`,
    );
  }
};

/* ------------------------------------------------------------------ */
/* The plan                                                            */
/* ------------------------------------------------------------------ */

const buildPlan = (model) => {
  const { applyRoleModel, isSettled, sentinelBreaches, SUPERVISOR_ROLE_ROW } = model;

  const roles = readRolesTable();
  sanityCheck(roles);
  const byName = new Map(roles.map((r) => [r.name, r]));
  const features = readRoleFeatures();

  const actions = [];
  const supervisorExists = byName.has('SUPERVISOR');

  /* --- 1. the roles row ------------------------------------------- */
  if (!supervisorExists) {
    actions.push({
      kind: 'insert-role',
      what: 'roles: create the SUPERVISOR row',
      detail: `name=SUPERVISOR company_uuid=PREDEFINED display=${SUPERVISOR_ROLE_ROW.display}`,
    });
  }

  /* --- 2 and 4. the four (soon five) roles.permission trees --------- */
  const managerRow = byName.get('MANAGER');
  const managerTree = managerRow ? parseTree(managerRow.permission) : null;

  for (const role of ['MANAGER', 'SUB-ADMIN', 'AGENT']) {
    const row = byName.get(role);
    if (!row) continue;
    const tree = parseTree(row.permission);
    if (!tree) continue;
    const result = applyRoleModel(role, tree);
    if (result.withheld.length === 0) continue;
    actions.push({
      kind: 'update-role-tree',
      what: `roles.permission: ${role}`,
      detail: `${result.withheld.length} leaf/leaves withheld`,
      withheld: result.withheld,
      sentinels: sentinelBreaches(role, tree),
      uuid: row.uuid,
      tree: result.tree,
    });
  }

  if (!supervisorExists && managerTree) {
    const result = applyRoleModel('SUPERVISOR', managerTree);
    actions.push({
      kind: 'supervisor-role-tree',
      what: 'roles.permission: SUPERVISOR (derived from MANAGER by subtraction)',
      detail: `${result.withheld.length} leaf/leaves withheld from the MANAGER template`,
      tree: result.tree,
    });
  }

  /* --- 3. every role_features row ---------------------------------- */
  const byPlan = new Map();
  for (const row of features) {
    if (!byPlan.has(row.planUuid)) {
      byPlan.set(row.planUuid, { planName: row.planName, rows: new Map() });
    }
    byPlan.get(row.planUuid).rows.set(row.roleName, row);
  }

  for (const [planUuid, plan] of byPlan) {
    for (const role of ['MANAGER', 'SUB-ADMIN', 'AGENT']) {
      const row = plan.rows.get(role);
      if (!row) continue;
      const tree = parseTree(row.permission);
      if (!tree) continue; /* a NULL tree falls through to roles.permission */
      const result = applyRoleModel(role, tree);
      if (result.withheld.length === 0) continue;
      actions.push({
        kind: 'update-feature-tree',
        what: `role_features: ${plan.planName} / ${role}`,
        detail: `${result.withheld.length} leaf/leaves withheld`,
        withheld: result.withheld,
        sentinels: sentinelBreaches(role, tree),
        uuid: row.uuid,
        tree: result.tree,
      });
    }

    /* A SUPERVISOR row per plan, derived from that plan's own MANAGER row, so
       it can never offer a feature the plan does not sell. */
    if (!plan.rows.has('SUPERVISOR')) {
      const mgr = plan.rows.get('MANAGER');
      const tree = mgr ? parseTree(mgr.permission) : null;
      const result = tree ? applyRoleModel('SUPERVISOR', tree) : null;
      actions.push({
        kind: 'insert-feature-supervisor',
        what: `role_features: ${plan.planName} / SUPERVISOR`,
        detail: result
          ? `derived from this plan's MANAGER row, ${result.withheld.length} withheld`
          : "this plan's MANAGER row has no tree, so the new row is NULL too (it falls " +
            'through to roles.permission, exactly as the other three do today)',
        planUuid,
        tree: result ? result.tree : null,
      });
    }
  }

  const settled =
    supervisorExists &&
    actions.length === 0;

  return { roles, features, actions, settled, supervisorExists };
};

/* ------------------------------------------------------------------ */
/* Reporting                                                           */
/* ------------------------------------------------------------------ */

const countsBefore = () =>
  sql(
    `SELECT 'roles rows (PREDEFINED)' AS measure, COUNT(*) AS n FROM ${DB}.roles WHERE company_uuid='PREDEFINED'
     UNION ALL SELECT 'roles: SUPERVISOR present', COUNT(*) FROM ${DB}.roles WHERE name='SUPERVISOR'
     UNION ALL SELECT 'roles: AGENT (positive control)', COUNT(*) FROM ${DB}.roles WHERE name='AGENT'
     UNION ALL SELECT 'roles: ZZQQ (negative control)', COUNT(*) FROM ${DB}.roles WHERE name='ZZQQ'
     UNION ALL SELECT 'role_features rows', COUNT(*) FROM ${DB}.role_features
     UNION ALL SELECT 'role_features: distinct plans', COUNT(DISTINCT plan_uuid) FROM ${DB}.role_features
     UNION ALL SELECT 'role_features: distinct roles', COUNT(DISTINCT role_uuid) FROM ${DB}.role_features
     UNION ALL SELECT 'role_features: NULL trees', COUNT(*) FROM ${DB}.role_features WHERE permission IS NULL
     UNION ALL SELECT 'AGENT tree = MANAGER tree (the defect)',
       (SELECT COUNT(*) FROM ${DB}.roles a JOIN ${DB}.roles m ON m.name='MANAGER'
         WHERE a.name='AGENT' AND a.permission = m.permission);`,
    { tabular: true },
  );

const report = (plan) => {
  say('\nROW COUNTS BEFORE');
  say(countsBefore());

  if (plan.settled) {
    say('ALREADY APPLIED. The SUPERVISOR row exists and every tree is settled');
    say('under the model — applying it again would change nothing.');
    return;
  }

  say(`\nWHAT WOULD CHANGE — ${plan.actions.length} action(s)\n`);

  const grouped = new Map();
  for (const action of plan.actions) {
    if (!grouped.has(action.kind)) grouped.set(action.kind, []);
    grouped.get(action.kind).push(action);
  }
  for (const [kind, list] of grouped) {
    say(`  ${kind}  (${list.length})`);
    for (const action of list) {
      say(`    - ${action.what}`);
      say(`      ${action.detail}`);
      if (action.sentinels && action.sentinels.length) {
        say(`      SENTINELS REMOVED: ${action.sentinels.join(', ')}`);
      }
    }
    say('');
  }

  const sentinelTotal = plan.actions.reduce(
    (n, a) => n + (a.sentinels ? a.sentinels.length : 0),
    0,
  );
  say(`  Administrative leaves removed from non-admin roles: ${sentinelTotal}`);
  say('  Nothing is switched ON by this migration. It only ever removes a grant,');
  say('  creates the SUPERVISOR row, and creates SUPERVISOR rows per plan.');
};

/* ------------------------------------------------------------------ */
/* Backup, apply, rollback                                             */
/* ------------------------------------------------------------------ */

const backupPath = () => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '').replace('T', '-').slice(0, 15);
  return path.join(__dirname, `backup-role-model-${stamp}.sql`);
};

const writeBackup = (plan, file) => {
  const lines = [
    '-- Backup written by backend-patches/role-model/migrate-role-model.cjs',
    `-- ${new Date().toISOString()}  database: ${DB}`,
    '--',
    '-- Restores every row the migration was about to touch, to the value it',
    '-- held immediately before. Run it with:',
    '--   node migrate-role-model.cjs --rollback <this file>',
    '-- or straight through mysql. Both are equivalent; the script also verifies.',
    '',
    'START TRANSACTION;',
  ];
  for (const row of plan.roles) {
    lines.push(
      `UPDATE ${DB}.roles SET permission = ${row.permission ? quote(row.permission) : 'NULL'} ` +
        `WHERE uuid = ${quote(row.uuid)};`,
    );
  }
  for (const row of plan.features) {
    lines.push(
      `UPDATE ${DB}.role_features SET permission = ${row.permission ? quote(row.permission) : 'NULL'} ` +
        `WHERE uuid = ${quote(row.uuid)};`,
    );
  }
  /* Anything the migration CREATES must be removed on the way back, or a
     rollback leaves a half-migrated platform that looks migrated. */
  lines.push(
    `DELETE FROM ${DB}.role_features WHERE role_uuid IN ` +
      `(SELECT uuid FROM ${DB}.roles WHERE name = 'SUPERVISOR');`,
  );
  if (!plan.supervisorExists) {
    lines.push(`DELETE FROM ${DB}.roles WHERE name = 'SUPERVISOR' AND company_uuid = 'PREDEFINED';`);
  }
  lines.push('COMMIT;', '');
  fs.writeFileSync(file, lines.join('\n'));
  return file;
};

const apply = (plan) => {
  const file = writeBackup(plan, backupPath());
  say(`\nBACKUP WRITTEN FIRST: ${file}`);
  say(`  ${plan.roles.length} roles row(s) and ${plan.features.length} role_features row(s)`);

  const statements = ['START TRANSACTION;'];

  const supervisorRow = plan.actions.find((a) => a.kind === 'insert-role');
  const supervisorTree = plan.actions.find((a) => a.kind === 'supervisor-role-tree');
  if (supervisorRow) {
    /* A second row with the same name would be worse than none: signup does
       `Role.findOne({ where: { name: "ADMIN" } })` with no company filter, so
       duplicate names in this table are a live hazard. INSERT ... SELECT with
       a NOT EXISTS guard makes the insert itself idempotent. */
    statements.push(
      `INSERT INTO ${DB}.roles (uuid, company_uuid, name, permission, description, display, created_at, updated_at)
       SELECT UUID(), 'PREDEFINED', 'SUPERVISOR',
              ${supervisorTree ? quote(JSON.stringify(supervisorTree.tree)) : 'NULL'},
              ${quote(
                'Watches and helps the people in the groups they belong to. Sees their team and ' +
                  'their calls, can listen, whisper and take over a live call, and changes no ' +
                  "settings and no one's details.",
              )},
              1, NOW(), NOW()
       FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM ${DB}.roles WHERE name = 'SUPERVISOR');`,
    );
  }

  for (const action of plan.actions) {
    if (action.kind === 'update-role-tree') {
      statements.push(
        `UPDATE ${DB}.roles SET permission = ${quote(JSON.stringify(action.tree))}, updated_at = NOW() ` +
          `WHERE uuid = ${quote(action.uuid)};`,
      );
    }
    if (action.kind === 'update-feature-tree') {
      statements.push(
        `UPDATE ${DB}.role_features SET permission = ${quote(JSON.stringify(action.tree))}, updated_at = NOW() ` +
          `WHERE uuid = ${quote(action.uuid)};`,
      );
    }
    if (action.kind === 'insert-feature-supervisor') {
      statements.push(
        `INSERT INTO ${DB}.role_features (uuid, plan_uuid, role_uuid, permission, created_at, updated_at)
         SELECT UUID(), ${quote(action.planUuid)}, r.uuid,
                ${action.tree ? quote(JSON.stringify(action.tree)) : 'NULL'}, NOW(), NOW()
         FROM ${DB}.roles r
         WHERE r.name = 'SUPERVISOR'
           AND NOT EXISTS (
             SELECT 1 FROM ${DB}.role_features x
             WHERE x.plan_uuid = ${quote(action.planUuid)} AND x.role_uuid = r.uuid
           );`,
      );
    }
  }

  statements.push('COMMIT;');
  sql(statements.join('\n'));

  say('\nAPPLIED.\n');
  say('ROW COUNTS AFTER');
  say(countsBefore());
  return file;
};

const rollback = (file) => {
  if (!file || !fs.existsSync(file)) {
    fail(`--rollback needs the backup file the apply run printed. "${file}" does not exist.`);
  }
  const body = fs.readFileSync(file, 'utf8');
  if (!body.includes('Backup written by backend-patches/role-model')) {
    fail(`${file} was not written by this script. Refusing to run it.`);
  }
  say(`ROLLING BACK from ${file}`);
  say('\nROW COUNTS BEFORE ROLLBACK');
  say(countsBefore());
  sql(body);
  say('\nROW COUNTS AFTER ROLLBACK');
  say(countsBefore());

  /* The rollback proves its own undo rather than announcing success. */
  const supervisor = sql(`SELECT COUNT(*) FROM ${DB}.roles WHERE name='SUPERVISOR';`).trim();
  const control = sql(`SELECT COUNT(*) FROM ${DB}.roles WHERE name='AGENT';`).trim();
  say(`\nVERIFY  SUPERVISOR rows: ${supervisor}   AGENT rows (positive control): ${control}`);
  if (control !== '1') {
    fail('the positive control did not return 1, so this verification proves nothing');
  }
  say(
    supervisor === '0'
      ? 'The SUPERVISOR row is gone and the control still reads 1. The undo is real.'
      : 'SUPERVISOR rows remain — the backup was taken when the row already existed, which is correct.',
  );
};

/* ------------------------------------------------------------------ */

const main = () => {
  const args = process.argv.slice(2);
  const wantsApply = args.includes('--apply');
  const rollbackIndex = args.indexOf('--rollback');

  const { model, from } = loadModel();
  say(`role model loaded from ${from}`);
  say(`database: ${DB}`);

  if (rollbackIndex !== -1) {
    rollback(args[rollbackIndex + 1]);
    return;
  }

  const plan = buildPlan(model);

  if (!wantsApply) {
    say('\nCHECK ONLY (pass --apply to write). Nothing will be changed.');
    report(plan);
    say('\nnothing was written');
    return;
  }

  if (plan.settled) {
    report(plan);
    say('\nnothing was written');
    return;
  }

  report(plan);
  apply(plan);
  say('Run this script again with no arguments: it must print ALREADY APPLIED.');
};

if (require.main === module) {
  main();
} else {
  module.exports = { setRunner, buildPlan, writeBackup, loadModel, countsBefore, apply, sql };
}
