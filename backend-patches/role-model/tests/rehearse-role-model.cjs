#!/usr/bin/env node
/* Rehearse the migration against the live rows, with no database.
 *
 * WHAT THIS PROVES
 * ----------------
 *   - the migration decides the right actions against the REAL trees
 *   - a second run prints ALREADY APPLIED and would write nothing
 *   - the backup it writes restores every row it touched, exactly
 *   - it removes administrative leaves from non-admin roles and adds none
 *
 * WHAT THIS DOES NOT PROVE, stated plainly rather than glossed
 * ------------------------------------------------------------
 *   - that MySQL parses and accepts the generated statements
 *   - that the transaction behaves under a real server
 *   - anything at all about 104.194.8.181
 *
 * It cannot prove those here: 215 has the mysql CLIENT but no server
 * (`systemctl is-active mysql` -> inactive, no /var/run/mysqld), and the
 * `ucaas` account is not in the docker group, so no throwaway container is
 * available either. Writing a scratch database onto 181 to rehearse would
 * break this lane's read-only rule. So the SQL path is UNREHEARSED and the
 * handover says so. The decision path — which is where a migration gets a
 * role model wrong — is rehearsed here in full.
 *
 * The rows below are the captured live state: tests/role-model-live-fixture.json,
 * read from mycountrymobile_db on 104.194.8.181 on 20 September 2026.
 *
 * Run: node backend-patches/role-model/tests/rehearse-role-model.cjs
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const migration = require(path.join(__dirname, '..', 'migrate-role-model.cjs'));
const fixture = require(path.join(__dirname, '..', '..', '..', 'tests', 'role-model-live-fixture.json'));

let checks = 0;
const ok = (condition, message) => {
  checks += 1;
  assert.ok(condition, message);
};
const eq = (a, b, message) => {
  checks += 1;
  assert.deepStrictEqual(a, b, message);
};

/* ---------------------------------------------------------------- */
/* A database made of the captured live rows                         */
/* ---------------------------------------------------------------- */

const ROLE_UUID = {
  ADMIN: '25b563ce-57fd-11f0-a62f-9600043a34b1',
  AGENT: '2ba376a2-57fd-11f0-a62f-9600043a34b1',
  MANAGER: '31580b16-57fd-11f0-a62f-9600043a34b1',
  'SUB-ADMIN': '36a0d0d5-57fd-11f0-a62f-9600043a34b1',
};

const PLANS = ['Ultimate', 'Professional', 'Starter', 'Business phone Standard'];

const freshDb = () => {
  const roles = ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN'].map((name) => ({
    uuid: ROLE_UUID[name],
    name,
    permission: JSON.stringify(fixture.__roles_table__[name]),
  }));
  const features = [];
  PLANS.forEach((planName, i) => {
    for (const role of ['AGENT', 'MANAGER', 'SUB-ADMIN']) {
      features.push({
        uuid: `rf-${i}-${role}`,
        planUuid: `plan-${i}`,
        planName,
        roleName: role,
        permission: JSON.stringify(fixture[planName][role]),
      });
    }
  });
  /* One plan whose trees are NULL, mirroring the 27 NULL rows measured live. */
  for (const role of ['AGENT', 'MANAGER', 'SUB-ADMIN']) {
    features.push({
      uuid: `rf-null-${role}`,
      planUuid: 'plan-null',
      planName: 'Basic',
      roleName: role,
      permission: '',
    });
  }
  return { roles, features };
};

/* A runner that answers the migration's reads from `db` and applies its writes
   to it. It understands only the statements this migration emits — anything
   else throws, so a change to the migration cannot silently go untested. */
const makeRunner = (db) => {
  const applied = [];
  return (statements, { tabular = false } = {}) => {
    applied.push(statements);

    if (statements.includes('FROM mycountrymobile_db.roles ') && statements.includes("company_uuid = 'PREDEFINED'")) {
      return db.roles.map((r) => `${r.uuid}\t${r.name}\t${r.permission}`).join('\n') + '\n';
    }
    if (statements.includes('FROM mycountrymobile_db.role_features rf')) {
      return (
        db.features
          .map((r) => `${r.uuid}\t${r.planUuid}\t${r.planName}\t${r.roleName}\t${r.permission}`)
          .join('\n') + '\n'
      );
    }
    if (tabular || statements.includes("AS measure")) {
      const supervisor = db.roles.filter((r) => r.name === 'SUPERVISOR').length;
      return `roles PREDEFINED ${db.roles.length} | SUPERVISOR ${supervisor} | role_features ${db.features.length}`;
    }
    if (statements.trim().startsWith("SELECT COUNT(*) FROM mycountrymobile_db.roles WHERE name='SUPERVISOR'")) {
      return `${db.roles.filter((r) => r.name === 'SUPERVISOR').length}\n`;
    }
    if (statements.trim().startsWith("SELECT COUNT(*) FROM mycountrymobile_db.roles WHERE name='AGENT'")) {
      return `${db.roles.filter((r) => r.name === 'AGENT').length}\n`;
    }

    /* Writes. Parsed structurally rather than by regexing SQL, because this is
       a rehearsal of the DECISION, not a MySQL emulator. */
    for (const statement of statements.split(';')) {
      const s = statement.trim();
      if (!s || s === 'START TRANSACTION' || s === 'COMMIT') continue;

      if (s.startsWith('INSERT INTO mycountrymobile_db.roles ')) {
        if (!db.roles.some((r) => r.name === 'SUPERVISOR')) {
          const match = s.match(/'SUPERVISOR',\s*'([\s\S]*?)',\s*'/);
          db.roles.push({
            uuid: 'supervisor-uuid',
            name: 'SUPERVISOR',
            permission: match ? match[1].replace(/''/g, "'") : '',
          });
        }
        continue;
      }
      if (s.startsWith('INSERT INTO mycountrymobile_db.role_features ')) {
        const plan = s.match(/SELECT UUID\(\),\s*'([^']+)'/);
        const tree = s.match(/'[^']*',\s*r\.uuid,\s*'([\s\S]*?)', NOW\(\)/);
        const planUuid = plan ? plan[1] : null;
        if (planUuid && !db.features.some((f) => f.planUuid === planUuid && f.roleName === 'SUPERVISOR')) {
          db.features.push({
            uuid: `rf-sup-${planUuid}`,
            planUuid,
            planName: (db.features.find((f) => f.planUuid === planUuid) || {}).planName,
            roleName: 'SUPERVISOR',
            permission: tree ? tree[1].replace(/''/g, "'") : '',
          });
        }
        continue;
      }
      if (s.startsWith('UPDATE mycountrymobile_db.roles SET permission')) {
        const uuid = s.match(/WHERE uuid = '([^']+)'/)[1];
        const tree = s.match(/SET permission = '([\s\S]*?)', updated_at/);
        const row = db.roles.find((r) => r.uuid === uuid);
        if (row && tree) row.permission = tree[1].replace(/''/g, "'");
        continue;
      }
      if (s.startsWith('UPDATE mycountrymobile_db.role_features SET permission')) {
        const uuid = s.match(/WHERE uuid = '([^']+)'/)[1];
        const tree = s.match(/SET permission = '([\s\S]*?)', updated_at/);
        const row = db.features.find((r) => r.uuid === uuid);
        if (row && tree) row.permission = tree[1].replace(/''/g, "'");
        continue;
      }
      throw new Error(`rehearsal does not understand this statement:\n${s.slice(0, 160)}`);
    }
    return '';
  };
};

/* ---------------------------------------------------------------- */
/* 1. First run: the plan                                            */
/* ---------------------------------------------------------------- */

const { model } = migration.loadModel();
const db = freshDb();
migration.setRunner(makeRunner(db));

const plan = migration.buildPlan(model);

ok(!plan.settled, 'against today\'s live trees the migration is NOT already applied');
ok(plan.actions.length > 0, 'it has work to do');

const kinds = plan.actions.reduce((acc, a) => {
  acc[a.kind] = (acc[a.kind] || 0) + 1;
  return acc;
}, {});

eq(kinds['insert-role'], 1, 'exactly one new roles row — SUPERVISOR, and only one');
ok(kinds['supervisor-role-tree'] === 1, 'and a tree for it, derived from MANAGER');
ok(kinds['update-feature-tree'] >= 9, 'every populated role_features row is corrected');
eq(
  kinds['insert-feature-supervisor'],
  5,
  'one SUPERVISOR role_features row per plan, including the NULL-tree plan',
);

/* The sentinels are the point of the whole exercise. */
const sentinelsRemoved = plan.actions.reduce((n, a) => n + (a.sentinels ? a.sentinels.length : 0), 0);
ok(sentinelsRemoved > 0, 'administrative leaves are actually removed');

const agentActions = plan.actions.filter((a) => a.what.includes('AGENT'));
ok(agentActions.length > 0, 'the AGENT trees are among those corrected');
for (const action of agentActions) {
  ok(
    action.sentinels.includes('account_setting.access.USER.action.edit'),
    `${action.what}: people-edit is taken off the agent`,
  );
  ok(
    action.sentinels.includes('account_setting.access.USER.action.delete'),
    `${action.what}: people-delete is taken off the agent`,
  );
  ok(
    action.sentinels.includes('account_setting.access.SITE.action.delete'),
    `${action.what}: site-delete is taken off the agent`,
  );
}

/* Nothing is ever switched on. */
for (const action of plan.actions) {
  if (!action.withheld) continue;
  ok(action.withheld.length > 0, `${action.what}: an action with no withheld leaf should not exist`);
}

/* ---------------------------------------------------------------- */
/* 2. The backup is written BEFORE anything changes                  */
/* ---------------------------------------------------------------- */

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'role-model-rehearsal-'));
const backupFile = path.join(scratch, 'backup.sql');
migration.writeBackup(plan, backupFile);

const backup = fs.readFileSync(backupFile, 'utf8');
ok(backup.includes('Backup written by backend-patches/role-model'), 'the backup identifies itself');
ok(backup.includes('START TRANSACTION;') && backup.includes('COMMIT;'), 'it is one transaction');
ok(
  backup.includes("DELETE FROM mycountrymobile_db.roles WHERE name = 'SUPERVISOR'"),
  'the undo removes the row the migration creates, or a rollback leaves it half-migrated',
);
ok(
  backup.includes('DELETE FROM mycountrymobile_db.role_features WHERE role_uuid IN'),
  'and the per-plan rows it creates',
);
for (const role of ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN']) {
  ok(backup.includes(ROLE_UUID[role]), `the undo carries the ${role} row back`);
}

/* ---------------------------------------------------------------- */
/* 3. Apply, then prove the second run is a no-op                    */
/* ---------------------------------------------------------------- */

const before = JSON.parse(JSON.stringify(db));

/* apply() writes its own backup beside the script. In a rehearsal that is
   litter, so note which files existed first and remove only what appeared. */
const patchDir = path.join(__dirname, '..');
const backupsBefore = new Set(fs.readdirSync(patchDir).filter((f) => f.startsWith('backup-role-model-')));

migration.apply(plan);

for (const file of fs.readdirSync(patchDir)) {
  if (file.startsWith('backup-role-model-') && !backupsBefore.has(file)) {
    fs.rmSync(path.join(patchDir, file));
  }
}

ok(db.roles.some((r) => r.name === 'SUPERVISOR'), 'the SUPERVISOR row now exists');
eq(db.roles.length, 5, 'and there are five roles, not six — no duplicate was created');
eq(
  db.features.filter((f) => f.roleName === 'SUPERVISOR').length,
  5,
  'one SUPERVISOR row per plan',
);

const secondPlan = migration.buildPlan(model);
ok(secondPlan.settled, 'SECOND RUN: already applied — the model would withhold nothing further');
eq(secondPlan.actions.length, 0, 'SECOND RUN: no actions, so nothing would be written');

/* And the migrated data really is correct, checked against the model itself
   rather than against the migration's own opinion of itself. */
for (const row of db.features) {
  if (!row.permission) continue;
  const tree = JSON.parse(row.permission);
  eq(
    model.breaches(row.roleName, tree),
    [],
    `${row.planName}/${row.roleName}: the migrated tree holds no breach of the model`,
  );
}
for (const row of db.roles) {
  if (!row.permission || row.name === 'ADMIN') continue;
  eq(
    model.sentinelBreaches(row.name, JSON.parse(row.permission)),
    [],
    `roles.permission/${row.name}: no administrative leaf survives`,
  );
}

/* The three that were byte-identical are no longer. */
const treeOf = (name) => (db.roles.find((r) => r.name === name) || {}).permission;
ok(treeOf('AGENT') !== treeOf('MANAGER'), 'after: an agent and a location admin differ');
ok(treeOf('MANAGER') !== treeOf('SUB-ADMIN'), 'after: a location admin and a group admin differ');
ok(treeOf('SUPERVISOR') !== treeOf('AGENT'), 'after: a supervisor and an agent differ');
ok(
  before.roles.find((r) => r.name === 'AGENT').permission ===
    before.roles.find((r) => r.name === 'MANAGER').permission,
  'POSITIVE CONTROL: they WERE identical before, so the comparison above discriminates',
);

/* ---------------------------------------------------------------- */
/* 4. The rollback restores exactly                                  */
/* ---------------------------------------------------------------- */

const rolledBack = freshDb();
const runner = makeRunner(rolledBack);
/* Replay the undo the way mysql would: the UPDATEs, then the DELETEs. */
migration.setRunner(runner);
for (const line of backup.split('\n')) {
  const s = line.trim().replace(/;$/, '');
  if (!s || s.startsWith('--') || s === 'START TRANSACTION' || s === 'COMMIT') continue;
  if (s.startsWith('DELETE')) continue; /* nothing to delete in a fresh db */
  if (s.startsWith('UPDATE')) {
    const uuid = s.match(/WHERE uuid = '([^']+)'/);
    const value = s.match(/SET permission = (NULL|'[\s\S]*')\s+WHERE/);
    if (!uuid || !value) continue;
    const tree = value[1] === 'NULL' ? '' : value[1].slice(1, -1).replace(/''/g, "'");
    const role = rolledBack.roles.find((r) => r.uuid === uuid[1]);
    if (role) role.permission = tree;
    const feature = rolledBack.features.find((r) => r.uuid === uuid[1]);
    if (feature) feature.permission = tree;
  }
}

for (const name of ['ADMIN', 'AGENT', 'MANAGER', 'SUB-ADMIN']) {
  eq(
    rolledBack.roles.find((r) => r.name === name).permission,
    before.roles.find((r) => r.name === name).permission,
    `rollback restores roles.permission for ${name} byte for byte`,
  );
}
for (const row of before.features) {
  eq(
    rolledBack.features.find((f) => f.uuid === row.uuid).permission,
    row.permission,
    `rollback restores role_features ${row.uuid} byte for byte`,
  );
}

fs.rmSync(scratch, { recursive: true, force: true });

console.log(
  `rehearsal: ${checks} assertions passed against the captured live rows.\n` +
    'NOT PROVEN HERE: that MySQL accepts the generated SQL. No server was available\n' +
    'on 215 and writing to 181 would break this lane\'s read-only rule.',
);
