"use strict";

// ============================================================================
// B4 — one live row per did_number, enforced by the database.
// Agent-1.2 (AG1.2), 121, 2026-09-07. FOR REVIEW — do not run until approved.
// Destination once approved:
//   /var/www/prod/default-api/migrations/20260907120000-add-unique-active-did-number.js
// ============================================================================
//
// WHY NOT THE HOUSE PATTERN
//   Every existing migration is a syncModelByTable() wrapper, which runs
//   model.sync({ alter: true }) and needs src/models/*.ts + ts-node. Prod ships
//   compiled dist/ only and has no src/, so that helper cannot run there at all.
//   This migration therefore uses raw queryInterface DDL: no helper, no src/,
//   no alter:true, and nothing outside did_numbers is touched.
//
// WHY A GENERATED COLUMN RATHER THAN A PLAIN UNIQUE INDEX
//   Releases are represented by deleted_at, NOT by status — verified: status is
//   an ENUM whose only value in use is 'A' across all 34 rows, while 2 rows
//   carry a deleted_at. So the brief's suggested (did_number, status) would add
//   nothing.
//   And UNIQUE(did_number, deleted_at) is a trap in MySQL: NULLs compare as
//   distinct, so two LIVE rows with the same number and deleted_at IS NULL would
//   both be allowed — the exact opposite of the intent.
//   A STORED generated column that is did_number while live and NULL once
//   soft-deleted gives: exactly one live row per number, unlimited release
//   history, and re-purchasing a previously released number still works.
//
// DATA VERIFIED BEFORE WRITING (2026-09-07, prod DB)
//   34 rows, 34 distinct did_number values — no duplicates, live or deleted.
//   2 soft-deleted rows (ids 3, 25). deleted_did_numbers table exists, 0 rows.
//   did_number is VARCHAR(36) utf8mb4_unicode_ci, nullable.
//   MySQL 8.4.8 — STORED generated columns and functional indexes available.
//
// MODEL UPDATE — A DELIBERATE, RECORDED DIVERGENCE FROM GROUND RULE 3
//   Ground rule 3 says update the Sequelize model in the same change. I have
//   NOT added did_number_active to DIDNumber, on purpose: Sequelize has no
//   "generated column" concept, so declaring it would make Sequelize include it
//   in INSERT/UPDATE statements and MySQL would reject every write to the table.
//   The column is a database-level constraint mechanism, not an application
//   field. This is recorded here rather than left as silent drift.
//
// ROLLBACK: the down() below fully reverses it (drops index, then column).
// ============================================================================

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const sql = queryInterface.sequelize;

    // ---- Guard 1: refuse to proceed if live duplicates exist -------------
    // Adding the index would fail anyway, but failing here gives the operator
    // the offending numbers instead of a bare MySQL 1062.
    const [dupes] = await sql.query(`
      SELECT did_number, COUNT(*) AS copies
      FROM did_numbers
      WHERE deleted_at IS NULL AND did_number IS NOT NULL
      GROUP BY did_number
      HAVING COUNT(*) > 1
    `);
    if (dupes.length > 0) {
      const detail = dupes.map((d) => `${d.did_number} (x${d.copies})`).join(", ");
      throw new Error(
        `B4 aborted: ${dupes.length} duplicate live did_number value(s) must be resolved first: ${detail}`
      );
    }

    // ---- Guard 2: idempotency -------------------------------------------
    const [existingCol] = await sql.query(`
      SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'did_numbers'
        AND COLUMN_NAME = 'did_number_active'
    `);
    if (existingCol.length === 0) {
      await sql.query(`
        ALTER TABLE did_numbers
          ADD COLUMN did_number_active VARCHAR(36)
            COLLATE utf8mb4_unicode_ci
            GENERATED ALWAYS AS (IF(deleted_at IS NULL, did_number, NULL)) STORED
      `);
    }

    const [existingIdx] = await sql.query(`
      SELECT INDEX_NAME FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'did_numbers'
        AND INDEX_NAME = 'uq_did_numbers_active_number'
    `);
    if (existingIdx.length === 0) {
      await sql.query(`
        ALTER TABLE did_numbers
          ADD UNIQUE INDEX uq_did_numbers_active_number (did_number_active)
      `);
    }
  },

  async down(queryInterface) {
    const sql = queryInterface.sequelize;

    const [idx] = await sql.query(`
      SELECT INDEX_NAME FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'did_numbers'
        AND INDEX_NAME = 'uq_did_numbers_active_number'
    `);
    if (idx.length > 0) {
      await sql.query(`ALTER TABLE did_numbers DROP INDEX uq_did_numbers_active_number`);
    }

    const [col] = await sql.query(`
      SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'did_numbers'
        AND COLUMN_NAME = 'did_number_active'
    `);
    if (col.length > 0) {
      await sql.query(`ALTER TABLE did_numbers DROP COLUMN did_number_active`);
    }
  },
};
