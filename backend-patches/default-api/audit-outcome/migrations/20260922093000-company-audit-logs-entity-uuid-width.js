"use strict";

/* company_audit_logs.entity_uuid: wide enough for what is actually put in it.
 *
 * WHAT IS WRONG
 *
 * The column is `varchar(36)` - a uuid - but MEDIA_RULES does not put a uuid
 * in it. `middlewares/AuditTrail.ts` records a recording open with
 * `entity: (r) => r.params?.file_name`, a recording FILE NAME. Measured on 181
 * on 22 September 2026: `dist/middlewares/AuditTrail.js:260` carries that
 * arrow function, and it is in the PRE-IMAGE too
 * (`AuditTrail.js.bak.20260922T084035Z:162`), so the mismatch is older than
 * this release.
 *
 * It was latent until Step 0 of this release. Before it, the listener returned
 * early on a 302 and the insert was never attempted. Step 0 removed that early
 * return, so every `recordings.play` now tries to insert and MySQL answers
 * "Data too long for column 'entity_uuid' at row 1". 39 caught failures in
 * default-api's pm2 error log at the time of writing, all of them
 * `recordings.play` and no other action, against a positive control of 365,219
 * lines matching `companyPolicy:` over the same file. The insert is wrapped in
 * try/catch, so nothing 500s and the customer sees nothing - but C9's headline
 * outcome, "a refused or redirected recording open is now in the audit trail",
 * is FALSE for recordings until this lands.
 *
 * WHY WIDEN AND NOT CLIP
 *
 * `AuditLogService` already clips `summary` to 255, and clipping `entity_uuid`
 * the same way was the obvious cheap fix. It is the wrong one: `entity_uuid`
 * is what an auditor follows back to the thing that was touched, and a clipped
 * file name is a broken reference. It is also a KEY column -
 * `company_audit_logs_entity (company_uuid, entity_type, entity_uuid)` - so a
 * clipped value makes two different recordings index as one.
 *
 * WHY 255
 *
 * It matches `summary`, it is what the rest of this table uses for free text,
 * and it is more than twice the longest recording file name the media route
 * can produce. The column stays NULLable and keeps its collation, both read
 * from the database rather than assumed.
 *
 * WHAT IT COSTS, SAID RATHER THAN HIDDEN
 *
 * A varchar whose maximum byte length crosses 256 needs a longer length
 * prefix, so MySQL cannot do this INSTANT or INPLACE: it is ALGORITHM=COPY,
 * LOCK=SHARED. `entity_uuid` is utf8mb4, so 36 chars is 144 bytes (1-byte
 * prefix) and 255 chars is 1020 (2-byte prefix). On 181's 752 rows the copy is
 * sub-second, and it is rehearsed in tests/entity-uuid-width.test.cjs against
 * a MySQL 8.4 container built from 181's own SHOW CREATE TABLE. On a much
 * bigger table it would not be free, which is why the algorithm is named here.
 *
 * The index stays: 144 + 160 + 1020 bytes plus null flags is about 1,327, well
 * inside InnoDB's 3,072-byte limit for a DYNAMIC row format. The rehearsal
 * asserts the index is still there afterwards rather than assuming it.
 *
 * IDEMPOTENT, and the reverse REFUSES rather than truncating
 *
 * `up` reads the current width first and does nothing at all if it is already
 * 255 or more. `down` counts the rows that would not fit in 36 characters and
 * throws if there are any - narrowing a column MySQL would silently truncate
 * is how evidence is lost. Restoring the dump the apply script takes is the
 * reverse that is always safe.
 *
 * SCOPE: central only. `company_audit_logs` exists in exactly one schema,
 * `mycountrymobile_db`. This is not a tenant migration.
 */

const TABLE = "company_audit_logs";
const COLUMN = "entity_uuid";
const WIDE = 255;
const NARROW = 36;

/** The column as the database has it: width, nullability, collation. */
const readColumn = async (queryInterface) => {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT CHARACTER_MAXIMUM_LENGTH AS width, IS_NULLABLE AS nullable,
            COLLATION_NAME AS collation, DATA_TYPE AS type
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column`,
    { replacements: { table: TABLE, column: COLUMN } },
  );
  return rows && rows[0] ? rows[0] : null;
};

const modify = (width, column) =>
  `ALTER TABLE \`${TABLE}\` MODIFY COLUMN \`${COLUMN}\` VARCHAR(${width})`
  + ` CHARACTER SET utf8mb4 COLLATE ${column.collation}`
  + ` ${String(column.nullable).toUpperCase() === "YES" ? "NULL" : "NOT NULL"}`;

module.exports = {
  up: async (queryInterface) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(TABLE)) return;

    const column = await readColumn(queryInterface);
    if (!column) return;

    /* Read the width FIRST. A second run must do nothing at all, not repeat a
       table copy on a table that is already right. */
    if (Number(column.width) >= WIDE) return;

    await queryInterface.sequelize.query(modify(WIDE, column));
  },

  down: async (queryInterface) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(TABLE)) return;

    const column = await readColumn(queryInterface);
    if (!column) return;
    if (Number(column.width) <= NARROW) return;

    /* REFUSE rather than truncate. Every one of these rows is a recording
       somebody opened; narrowing the column would cut the file name and leave
       an audit entry pointing at nothing. */
    const [rows] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS too_long, COALESCE(MAX(CHAR_LENGTH(\`${COLUMN}\`)), 0) AS longest
         FROM \`${TABLE}\` WHERE CHAR_LENGTH(\`${COLUMN}\`) > ${NARROW}`,
    );
    const tooLong = Number(rows && rows[0] ? rows[0].too_long : 0);
    if (tooLong > 0) {
      throw new Error(
        `REFUSING to narrow ${TABLE}.${COLUMN} to ${NARROW}: ${tooLong} row(s) hold a `
        + `longer value, the longest being ${rows[0].longest} characters. MySQL would `
        + `truncate them and the audit entries would point at a file name that does not `
        + `exist. Restore the dump the apply script took instead.`,
      );
    }

    await queryInterface.sequelize.query(modify(NARROW, column));
  },
};
