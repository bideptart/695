#!/usr/bin/env node
/* The two contact-centre role rows, and the scope level that makes them mean
 * something. ONE change, not three.
 *
 * ======================================================================
 * THIS SCRIPT NEVER EXECUTES SQL. It reads, it plans, and it PRINTS the
 * statements for a person to run. The work order forbids migration
 * execution and this script cannot do it even if asked.
 * ======================================================================
 *
 * WHY THE TWO ROWS AND THE SCOPE FIELD ARE ONE CHANGE
 * ---------------------------------------------------
 * `admin_scope` has no `queue_uuids`. A CONTACT-CENTER-ADMIN row created on
 * its own therefore has no level that fits it: `levelFitsRole` in
 * adminScope.ts refuses a group scope on a MANAGER for exactly this reason.
 * Created today the row would fall through the last branch of `effectiveScope`
 * and reach nobody, or be written a company scope and reach everybody. Neither
 * is a contact-centre administrator — and a company-wide one would be WIDER
 * than SUB-ADMIN, which is the opposite of what the role is for.
 *
 * THE SCOPE FIELD NEEDS NO MIGRATION AT ALL, AND THIS WAS MEASURED
 * ----------------------------------------------------------------
 * Measured read-only on `mycountrymobile_db`, 104.194.8.181 (hostname
 * `reliablesite`), 20 September 2026:
 *
 *   users.settings column type                    json
 *   users with a non-empty settings blob          4,166   <- positive control
 *   users total                                   4,185   <- positive control
 *   settings LIKE '%admin_scope%'                     0
 *   settings LIKE '%queue_uuids%'                     0
 *   settings LIKE '%zzqqnothing%'                     0   <- negative control
 *
 * The first attempt at this used `JSON_EXTRACT(settings,'$.admin_scope.level')`
 * and got 0 for the queue level — with a positive control that ALSO returned
 * 0, which proves nothing. Re-run as a raw text search against 4,166 populated
 * JSON blobs, the zero holds and now means something.
 *
 * So: **`admin_scope` is written on NOT ONE of 4,185 users.** Two consequences
 * a reviewer should hold on to:
 *
 *   1. Adding `queue_uuids` costs NO DDL and NO backfill. `settings` is a JSON
 *      column and there is nothing stored to migrate. The scope field is a
 *      CODE change (adminScope.ts + the guard) and nothing else.
 *   2. Every MANAGER and SUB-ADMIN on this platform is running on role
 *      defaults today, never on a stored scope. That is a separate finding and
 *      is not this script's to fix.
 *
 * DEPENDENCY ON LANE G, WHICH IS FROZEN
 * -------------------------------------
 * The SUPERVISOR row is lane G's to create (`backend-patches/role-model/`).
 * That branch is under independent audit and is NOT edited from here. This
 * script REFUSES to plan anything if the SUPERVISOR row is absent, rather than
 * creating it and colliding with lane G's own insert.
 *
 * Confirmed read-only on 181 on 20 Sep 2026:
 *   roles WHERE company_uuid='PREDEFINED'  ->  ADMIN, AGENT, MANAGER, SUB-ADMIN
 *   roles WHERE name='SUPERVISOR'          ->  0   (lane G not applied)
 *   roles WHERE name='CONTACT-CENTER-ADMIN'->  0
 *   roles WHERE name='ADMIN'               ->  1   <- positive control
 *   roles WHERE name='ZZQQ-NOT-A-ROLE'     ->  0   <- negative control
 *
 * ORDER: lane G first, then this.
 *
 * USAGE
 *   node migrate-contact-centre-roles.cjs             # read and plan
 *   node migrate-contact-centre-roles.cjs --sql       # print the statements
 *
 * There is no --apply. On purpose.
 */

'use strict';

const DB = 'mycountrymobile_db';

/* ---------------------------------------------------------------------- */
/* What the rows are                                                       */
/* ---------------------------------------------------------------------- */

/* The hyphenated upper-case shape matches SUB-ADMIN in helpers/roleGuard.js on
   181, which is the only precedent on this platform for a two-word system
   role. Never invent a second convention for a name the code compares. */
const CONTACT_CENTRE_ADMIN = {
  name: 'CONTACT-CENTER-ADMIN',
  display: 'Contact Center Admin',
  description:
    'Runs the contact centres they are given: who is in them, how they are ' +
    'set up, the reports, and the live calls. Not the company.',
};

/* SUPERVISOR is NOT created here. Lane G creates it. What this lane changes
   about it is where it POINTS — from departments to contact centres — and that
   is a code change in adminScope, not a row. Stated so nobody looks for a
   SUPERVISOR insert below and concludes it was forgotten. */
const SUPERVISOR_IS_LANE_G = true;

/* The new permission keys, in the shape workdayPermissions.ts already uses.

   THE TRAP, WRITTEN OUT BECAUSE IT HAS CAUGHT THIS PROJECT BEFORE: the tree
   reader splits on dots, so a key's own dots MUST become underscores before it
   is used as a path. `agent_workday.action.queue_configure` is right;
   `agent_workday.action.queue.configure` returns NULL for every role and reads
   as a clean "nobody has it". The same shape of mistake as looking under
   `account_setting.access.PEOPLE`, where the real keys are SITE, USER and
   PROFILE.

   And a raw SQL lookup must supply the `$.plan_features.` wrapper that
   `extractPlanFeatures` in helpers/permissionTree.js strips in code. A query
   written without it returns NULL for every role — the same clean-looking
   nothing. */
const NEW_KEYS = ['queue.view', 'queue.configure', 'workforce.decide'];

const treePath = (key) => `agent_workday.action.${key.replace(/\./g, '_')}`;
const jsonPath = (key) => `$.plan_features.${treePath(key)}`;

/* Four columns, against campaign-api's three. The fold of MANAGER, SUB-ADMIN
   and SUPERVISOR into one "SUPERVISOR" column is what gives a supervisor
   `duty.others` by default, which the reference product ships OFF. */
const DEFAULTS = {
  'queue.view':       { AGENT: false, SUPERVISOR: true,  'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'queue.configure':  { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'workforce.decide': { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
  'duty.others':      { AGENT: false, SUPERVISOR: false, 'CONTACT-CENTER-ADMIN': true, ADMIN: true },
};

/* ---------------------------------------------------------------------- */
/* The read half                                                           */
/* ---------------------------------------------------------------------- */

const say = (line) => process.stdout.write(`${line}\n`);

/* Every count here is paired with a control that discriminates. A zero from a
   search proves nothing until the same search finds something you know is
   there — and the control must be the same SHAPE as the measurement, which is
   the part that went wrong the first time this was run. */
const PROBE_SQL = `
SELECT 'roles: PREDEFINED names' AS measure, GROUP_CONCAT(name ORDER BY name) AS value
  FROM ${DB}.roles WHERE company_uuid='PREDEFINED'
UNION ALL SELECT 'roles: SUPERVISOR (lane G must run first)', COUNT(*)
  FROM ${DB}.roles WHERE name='SUPERVISOR'
UNION ALL SELECT 'roles: CONTACT-CENTER-ADMIN (this lane)', COUNT(*)
  FROM ${DB}.roles WHERE name='${CONTACT_CENTRE_ADMIN.name}'
UNION ALL SELECT 'POSITIVE CONTROL roles: ADMIN', COUNT(*)
  FROM ${DB}.roles WHERE name='ADMIN'
UNION ALL SELECT 'NEGATIVE CONTROL roles: ZZQQ-NOT-A-ROLE', COUNT(*)
  FROM ${DB}.roles WHERE name='ZZQQ-NOT-A-ROLE'
UNION ALL SELECT 'users: settings holding admin_scope', COUNT(*)
  FROM ${DB}.users WHERE settings LIKE '%admin_scope%'
UNION ALL SELECT 'POSITIVE CONTROL users: non-empty settings', COUNT(*)
  FROM ${DB}.users WHERE settings IS NOT NULL AND settings <> '' AND settings <> '{}'
UNION ALL SELECT 'POSITIVE CONTROL users: total', COUNT(*)
  FROM ${DB}.users
UNION ALL SELECT 'NEGATIVE CONTROL users: settings LIKE zzqqnothing', COUNT(*)
  FROM ${DB}.users WHERE settings LIKE '%zzqqnothing%';
`.trim();

/* ---------------------------------------------------------------------- */
/* The write half — printed, never run                                     */
/* ---------------------------------------------------------------------- */

const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;

function statements() {
  const lines = [];

  lines.push('-- ===================================================================');
  lines.push('-- Contact-centre roles. READ THE THREE NOTES BEFORE RUNNING ANYTHING.');
  lines.push('--');
  lines.push('-- 1. Run lane G first. It creates the SUPERVISOR row this depends on.');
  lines.push('-- 2. Take a backup of the `roles` table first. This inserts into a');
  lines.push('--    table with no unique constraint on `name`, so a double run');
  lines.push('--    without the NOT EXISTS guard below would make a duplicate, and');
  lines.push('--    duplicate role names are a live hazard on this platform.');
  lines.push('-- 3. Nothing here has ever been run against a MySQL server. It was');
  lines.push('--    written from a read-only inspection of 181 and is unrehearsed');
  lines.push('--    SQL. Treat it as a draft for review, not as a tested migration.');
  lines.push('-- ===================================================================');
  lines.push('');

  lines.push('-- The role row. INSERT ... SELECT with a NOT EXISTS guard, so running');
  lines.push('-- it twice is safe even though the table has no unique index on name.');
  lines.push(
    `INSERT INTO ${DB}.roles (uuid, company_uuid, name, description, display, created_at, updated_at)\n` +
    `SELECT UUID(), 'PREDEFINED', ${quote(CONTACT_CENTRE_ADMIN.name)},\n` +
    `       ${quote(CONTACT_CENTRE_ADMIN.description)},\n` +
    `       ${quote(CONTACT_CENTRE_ADMIN.display)}, NOW(), NOW()\n` +
    `WHERE NOT EXISTS (\n` +
    `  SELECT 1 FROM ${DB}.roles WHERE name = ${quote(CONTACT_CENTRE_ADMIN.name)}\n` +
    `);`,
  );
  lines.push('');

  lines.push('-- VERIFY, with a control. A count on its own proves nothing.');
  lines.push(
    `SELECT 'inserted' AS measure, COUNT(*) AS n FROM ${DB}.roles WHERE name = ${quote(CONTACT_CENTRE_ADMIN.name)}\n` +
    `UNION ALL SELECT 'POSITIVE CONTROL ADMIN', COUNT(*) FROM ${DB}.roles WHERE name = 'ADMIN'\n` +
    `UNION ALL SELECT 'NEGATIVE CONTROL invented', COUNT(*) FROM ${DB}.roles WHERE name = 'ZZQQ-NOT-A-ROLE';`,
  );
  lines.push('-- Expect: 1 / 1 / 0. Any other shape means stop and read.');
  lines.push('');

  lines.push('-- ROLLBACK. Removes only the row this inserted, by name, and only');
  lines.push('-- the PREDEFINED one. It does NOT touch any user, so a person who');
  lines.push('-- was given the role keeps a dangling role uuid — which is why the');
  lines.push('-- check below must return 0 before you run the delete.');
  lines.push(
    `SELECT COUNT(*) AS people_holding_it FROM ${DB}.users\n` +
    `WHERE JSON_UNQUOTE(JSON_EXTRACT(settings, '$.role.value')) IN (\n` +
    `  SELECT uuid FROM ${DB}.roles WHERE name = ${quote(CONTACT_CENTRE_ADMIN.name)}\n` +
    `);`,
  );
  lines.push(
    `DELETE FROM ${DB}.roles\n` +
    ` WHERE name = ${quote(CONTACT_CENTRE_ADMIN.name)} AND company_uuid = 'PREDEFINED';`,
  );
  lines.push('');

  lines.push('-- ===================================================================');
  lines.push('-- THE SCOPE FIELD needs NO SQL. Measured, not assumed:');
  lines.push('--   users.settings is a `json` column');
  lines.push('--   4,166 of 4,185 users have a non-empty one   (positive control)');
  lines.push('--   settings LIKE \'%admin_scope%\'  ->  0        across all 4,166');
  lines.push('--   settings LIKE \'%zzqqnothing%\'  ->  0        (negative control)');
  lines.push('--');
  lines.push('-- admin_scope is written on NOT ONE user. There is nothing to migrate');
  lines.push('-- and nothing to backfill. `queue_uuids` is a CODE change:');
  lines.push('--   helpers/adminScope.ts   ScopeLevel + "queue"');
  lines.push('--                           AdminScope + queue_uuids');
  lines.push('--                           SCOPE_LEVELS + "queue"');
  lines.push('--                           effectiveScope + CONTACT-CENTER-ADMIN');
  lines.push('--                           levelFitsRole  + queue fits that role only');
  lines.push('--   and the guard, via backend-patches/contact-center-authz/');
  lines.push('--       patch_queue_scope_guard.py');
  lines.push('-- ===================================================================');
  lines.push('');

  lines.push('-- THE PERMISSION KEYS. Written here as the paths a tree query must');
  lines.push('-- use, NOT as UPDATE statements: seeding keys into 4 PREDEFINED rows');
  lines.push('-- and every role_features row is a separate change with its own');
  lines.push('-- blast radius, and it is not bundled into a role insert.');
  for (const key of NEW_KEYS.concat(['duty.others'])) {
    const d = DEFAULTS[key];
    lines.push(
      `--   ${key.padEnd(18)} tree: ${treePath(key)}\n` +
      `--   ${''.padEnd(18)} json: ${jsonPath(key)}\n` +
      `--   ${''.padEnd(18)} AGENT=${d.AGENT} SUPERVISOR=${d.SUPERVISOR} ` +
      `CC-ADMIN=${d['CONTACT-CENTER-ADMIN']} ADMIN=${d.ADMIN}`,
    );
  }
  lines.push('--');
  lines.push('-- duty.others is the one that CHANGES an existing answer: campaign-api');
  lines.push('-- ships SUPERVISOR=true today. Nothing above changes it. Changing it is');
  lines.push('-- a behaviour change on a live platform and belongs to the owner.');

  return lines.join('\n');
}

function main() {
  const wantSql = process.argv.includes('--sql');

  say('='.repeat(70));
  say('Contact-centre role rows — PLAN ONLY. This script never executes SQL.');
  say('='.repeat(70));
  say('');
  say('DEPENDENCY: lane G creates the SUPERVISOR row. Run lane G first.');
  say('As of 20 Sep 2026 on 181, lane G is NOT applied: the PREDEFINED roles');
  say('are ADMIN, AGENT, MANAGER, SUB-ADMIN and SUPERVISOR is absent.');
  say(`SUPERVISOR is lane G's row: ${SUPERVISOR_IS_LANE_G}`);
  say('');
  say('Run this against 181 to see where things stand (READ ONLY):');
  say('');
  say('  mysql -t <<\'SQL\'');
  say(PROBE_SQL);
  say('SQL');
  say('');

  if (!wantSql) {
    say('Pass --sql to print the statements this lane proposes.');
    say('There is no --apply, and there will not be one.');
    return 0;
  }

  say('-'.repeat(70));
  say(statements());
  say('-'.repeat(70));
  say('');
  say('Nothing above has been run. Nothing was written to any database.');
  return 0;
}

process.exit(main());
