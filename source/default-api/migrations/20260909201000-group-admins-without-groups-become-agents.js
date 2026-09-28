"use strict";

/* One-off data fix: a group admin who runs no group becomes an agent.
 *
 * Since 9 Sep 2026 reach is derived from the role (helpers/adminScope.ts
 * effectiveScope): a SUB-ADMIN (group admin) reaches the groups they MANAGE
 * unless the owner stored a group list on them. A SUB-ADMIN who manages no
 * department and has no stored scope therefore reaches nobody but themselves
 * - an administrator of an empty set. Live data has many of these: the old
 * screens handed out SUB-ADMIN as "a bit more than an agent". Leaving them
 * is confusing (the People list says admin, the server says nobody) and it
 * keeps an admin-level role on accounts that were never meant to have it.
 *
 * WHO IS CHANGED. A live person (deleted_at IS NULL) whose role_uuid is the
 * PREDEFINED SUB-ADMIN row and who holds no custom role, AND
 *   - has no stored settings.admin_scope (nothing under that key), AND
 *   - is manager (manager.user_uuid) of no `ring_groups` row in their
 *     company's tenant database (companies.db_name).
 * becomes role 'AGENT', role_uuid = the PREDEFINED AGENT row.
 *
 * WHAT IS KEPT. Before each change the old values go into
 * `role_migration_undo` (user_uuid, from_role, from_role_uuid, migration,
 * created_at), created here if missing, so `down` restores exactly those
 * rows and nothing else. A tenant database that does not exist is skipped
 * with a log line (nobody in that company is touched: we cannot tell who
 * manages what). A malformed db_name is skipped the same way.
 *
 * Safe to run twice: changed rows are AGENT afterwards and are not selected
 * again; a person already in the undo table for this migration is skipped.
 * ROLE_CLEANUP_DRY_RUN=1 logs every decision and writes nothing.
 */

const MIGRATION = "20260909201000-group-admins-without-groups-become-agents";
const UNDO_TABLE = "role_migration_undo";
const TAG = "[group-admins-without-groups]";

const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

function parseJson(value) {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch (e) {
    return null;
  }
}

/** Anything at all stored under settings.admin_scope (a non-empty object)
    counts as "the owner set something" and keeps the person as they are.
    This is deliberately wider than the reader's normaliseAdminScope: a
    stored key we cannot read is still a sign of intent, not of absence. */
function hasStoredScope(settings) {
  const blob = parseJson(settings);
  if (!isObject(blob)) return false;
  const scope = parseJson(blob.admin_scope);
  return isObject(scope) && Object.keys(scope).length > 0;
}

/** ring_groups.manager values (TEXT holding JSON {user_uuid}) -> the set of
    manager uuids. Tolerates a bare uuid string and a missing column. */
function managerUuidsFrom(rows) {
  const out = new Set();
  for (const row of rows || []) {
    const raw = row && row.manager;
    if (raw == null) continue;
    const parsed = parseJson(raw);
    const uuid = isObject(parsed) ? parsed.user_uuid : typeof parsed === "string" ? parsed : raw;
    const text = String(uuid == null ? "" : uuid).trim();
    if (text) out.add(text);
  }
  return out;
}

/** Pure: what happens to one candidate SUB-ADMIN. */
function decideCandidate(candidate, managerUuids) {
  if (hasStoredScope(candidate.settings)) return { action: "keep", reason: "stored admin_scope" };
  if (managerUuids.has(String(candidate.uuid))) return { action: "keep", reason: "manages a group" };
  return { action: "demote" };
}

const safeDbName = (name) => /^[A-Za-z0-9_$]+$/.test(String(name || ""));

async function ensureUndoTable(sequelize) {
  await sequelize.query(
    "CREATE TABLE IF NOT EXISTS `" + UNDO_TABLE + "` (" +
      "`id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, " +
      "`user_uuid` VARCHAR(36) NOT NULL, " +
      "`from_role` VARCHAR(100) NULL, " +
      "`from_role_uuid` VARCHAR(36) NULL, " +
      "`migration` VARCHAR(120) NOT NULL, " +
      "`created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, " +
      "KEY `idx_role_migration_undo_migration` (`migration`), " +
      "KEY `idx_role_migration_undo_user` (`user_uuid`)" +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
  );
}

async function schemaExists(sequelize, db) {
  const [rows] = await sequelize.query(
    "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?",
    { replacements: [db] },
  );
  return Number(rows && rows[0] && rows[0].n) > 0;
}

async function tableExists(sequelize, db, table) {
  const [rows] = await sequelize.query(
    "SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
    { replacements: [db, table] },
  );
  return Number(rows && rows[0] && rows[0].n) > 0;
}

async function systemRoles(sequelize) {
  const [rows] = await sequelize.query(
    "SELECT uuid, name FROM `roles` WHERE company_uuid = 'PREDEFINED' AND name IN ('SUB-ADMIN', 'AGENT')",
  );
  const byName = new Map(rows.map((r) => [String(r.name), String(r.uuid)]));
  if (!byName.get("SUB-ADMIN") || !byName.get("AGENT")) {
    throw new Error(`${TAG} PREDEFINED SUB-ADMIN and AGENT roles are both needed; found ${JSON.stringify([...byName.keys()])}`);
  }
  return { subAdminUuid: byName.get("SUB-ADMIN"), agentUuid: byName.get("AGENT") };
}

async function up(queryInterface) {
  const sequelize = queryInterface.sequelize;
  const dryRun = /^(1|true|yes)$/i.test(String(process.env.ROLE_CLEANUP_DRY_RUN || ""));
  const { subAdminUuid, agentUuid } = await systemRoles(sequelize);
  if (!dryRun) await ensureUndoTable(sequelize);
  const undoExists = dryRun ? await tableExists(sequelize, (await sequelize.query("SELECT DATABASE() AS d"))[0][0].d, UNDO_TABLE) : true;

  const [candidates] = await sequelize.query(
    "SELECT u.uuid, u.company_uuid, u.role, u.role_uuid, u.settings, c.db_name " +
      "FROM `users` u LEFT JOIN `companies` c ON c.uuid = u.company_uuid " +
      "WHERE u.deleted_at IS NULL AND u.role_uuid = ? " +
      "AND (u.custom_role_uuid IS NULL OR u.custom_role_uuid = '') " +
      (undoExists ? "AND NOT EXISTS (SELECT 1 FROM `" + UNDO_TABLE + "` r WHERE r.user_uuid = u.uuid AND r.migration = ?) " : "") +
      "ORDER BY u.company_uuid, u.uuid",
    { replacements: undoExists ? [subAdminUuid, MIGRATION] : [subAdminUuid] },
  );

  const byCompany = new Map();
  for (const row of candidates) {
    const key = String(row.company_uuid || "");
    if (!byCompany.has(key)) byCompany.set(key, { db_name: row.db_name, rows: [] });
    byCompany.get(key).rows.push(row);
  }

  const summary = { companies: byCompany.size, candidates: candidates.length, demoted: 0, kept_scope: 0, kept_manager: 0, skipped_no_db: 0 };

  for (const [company, { db_name, rows }] of byCompany) {
    const db = String(db_name || "").trim();
    if (!db || !safeDbName(db) || !(await schemaExists(sequelize, db))) {
      summary.skipped_no_db += rows.length;
      console.warn(`${TAG} company ${company}: tenant database "${db || "-"}" does not exist - ${rows.length} group admin(s) left untouched`);
      continue;
    }
    let managerUuids = new Set();
    if (await tableExists(sequelize, db, "ring_groups")) {
      const [groups] = await sequelize.query("SELECT manager FROM `" + db + "`.`ring_groups` WHERE manager IS NOT NULL");
      managerUuids = managerUuidsFrom(groups);
    } else {
      console.warn(`${TAG} company ${company}: ${db} has no ring_groups table - treated as no groups`);
    }

    const counts = { candidates: rows.length, demoted: 0, kept_scope: 0, kept_manager: 0 };
    await sequelize.transaction(async (transaction) => {
      for (const row of rows) {
        const decision = decideCandidate(row, managerUuids);
        if (decision.action === "keep") {
          if (decision.reason === "stored admin_scope") counts.kept_scope += 1;
          else counts.kept_manager += 1;
          continue;
        }
        if (!dryRun) {
          await sequelize.query(
            "INSERT INTO `" + UNDO_TABLE + "` (user_uuid, from_role, from_role_uuid, migration) VALUES (?, ?, ?, ?)",
            { replacements: [row.uuid, row.role == null ? null : String(row.role), row.role_uuid == null ? null : String(row.role_uuid), MIGRATION], transaction },
          );
          await sequelize.query(
            "UPDATE `users` SET role = 'AGENT', role_uuid = ? WHERE uuid = ? AND role_uuid = ? AND deleted_at IS NULL",
            { replacements: [agentUuid, row.uuid, subAdminUuid], transaction },
          );
        }
        counts.demoted += 1;
        console.log(`${TAG} ${dryRun ? "WOULD DEMOTE" : "DEMOTE"} user ${row.uuid} (company ${company}): SUB-ADMIN -> AGENT`);
      }
    });
    summary.demoted += counts.demoted;
    summary.kept_scope += counts.kept_scope;
    summary.kept_manager += counts.kept_manager;
    console.log(`${TAG} company ${company} (${db}): ${JSON.stringify(counts)}`);
  }

  console.log(`${TAG} ${dryRun ? "DRY RUN " : ""}done: ${JSON.stringify(summary)}`);
  return summary;
}

async function down(queryInterface) {
  const sequelize = queryInterface.sequelize;
  const current = (await sequelize.query("SELECT DATABASE() AS d"))[0][0].d;
  if (!(await tableExists(sequelize, current, UNDO_TABLE))) {
    console.log(`${TAG} no ${UNDO_TABLE} table - nothing to restore`);
    return;
  }
  const [rows] = await sequelize.query(
    "SELECT id, user_uuid, from_role, from_role_uuid FROM `" + UNDO_TABLE + "` WHERE migration = ? ORDER BY id",
    { replacements: [MIGRATION] },
  );
  let restored = 0;
  await sequelize.transaction(async (transaction) => {
    for (const row of rows) {
      const [, meta] = await sequelize.query("UPDATE `users` SET role = ?, role_uuid = ? WHERE uuid = ?", {
        replacements: [row.from_role, row.from_role_uuid, row.user_uuid],
        transaction,
      });
      restored += Number((meta && meta.affectedRows) || 0);
      console.log(`${TAG} RESTORE user ${row.user_uuid}: -> ${row.from_role} (${row.from_role_uuid})`);
    }
    await sequelize.query("DELETE FROM `" + UNDO_TABLE + "` WHERE migration = ?", { replacements: [MIGRATION], transaction });
  });
  console.log(`${TAG} down done: ${rows.length} undo row(s), ${restored} user row(s) updated`);
}

module.exports = {
  up,
  down,
  // Exported for scripts/people-rules.test.cjs.
  hasStoredScope,
  managerUuidsFrom,
  decideCandidate,
  safeDbName,
  MIGRATION,
  UNDO_TABLE,
};
