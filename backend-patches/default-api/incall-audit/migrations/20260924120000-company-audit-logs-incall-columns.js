"use strict";

/* company_audit_logs gains four columns the in-call audit row needs and the
 * table does not have: actor_extension, domain, meta (JSON), refusal_code.
 * Contract: docs/INCALL-AUDIT-CONTRACT-2026-09-24.md S4. Central schema only
 * (mycountrymobile_db), same scope as the 22 Sep entity_uuid-width migration
 * this one sits beside. Idempotent: each column is added only if missing,
 * read from information_schema first rather than assumed. `down` drops only
 * what `up` added, and only if this migration is the one that added it (it
 * does not drop a column another patch may since have started relying on -
 * it checks the column comment this migration writes before dropping).
 */

const TABLE = "company_audit_logs";
const OWNED_BY = "MCM_INCALL_AUDIT_V1";

const COLUMNS = [
  { name: "actor_extension", ddl: "VARCHAR(20) NULL", comment: OWNED_BY },
  { name: "domain", ddl: "VARCHAR(120) NULL", comment: OWNED_BY },
  { name: "meta", ddl: "JSON NULL", comment: OWNED_BY },
  { name: "refusal_code", ddl: "VARCHAR(40) NULL", comment: OWNED_BY },
];

const columnExists = async (queryInterface, table, column) => {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT COLUMN_NAME AS name, COLUMN_COMMENT AS comment
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column`,
    { replacements: { table, column } },
  );
  return rows && rows[0] ? rows[0] : null;
};

module.exports = {
  up: async (queryInterface) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(TABLE)) return;

    for (const col of COLUMNS) {
      const found = await columnExists(queryInterface, TABLE, col.name);
      if (found) continue;
      await queryInterface.sequelize.query(
        `ALTER TABLE \`${TABLE}\` ADD COLUMN \`${col.name}\` ${col.ddl} COMMENT '${col.comment}'`,
      );
    }
  },

  down: async (queryInterface) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(TABLE)) return;

    for (const col of COLUMNS) {
      const found = await columnExists(queryInterface, TABLE, col.name);
      if (!found) continue;
      // Only drop a column this migration is the one that added - never a
      // same-named column something else since started writing.
      if (found.comment !== OWNED_BY) continue;
      await queryInterface.sequelize.query(`ALTER TABLE \`${TABLE}\` DROP COLUMN \`${col.name}\``);
    }
  },
};
