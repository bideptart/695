"use strict";

/**
 * `waitsec` becomes a number, and the columns every queue report filters on get indexed.
 *
 * TWO THINGS, deliberately in one migration because the second is worthless
 * without the first.
 *
 * 1. `waitsec` was VARCHAR(10). Numeric comparison against a literal coerces and
 *    happens to work, but MAX/MIN/ORDER BY sort lexicographically — which is why
 *    the abandoned set on tenant mcm_1787400463485 genuinely returns AVG=44.1
 *    with MAX=9. Every percentile, longest-wait and ordering built on this column
 *    is wrong by construction until it is a real integer.
 *
 * 2. `call_history` carried only PRIMARY(id) and an index on `mos`. Nothing on
 *    `forward_type`, `forward_value`, `start_stamp` or `is_missed` — every column
 *    a service-level query filters or groups on. Cheap to add now at ~1k rows;
 *    a full scan per queue per dashboard refresh later.
 *
 * THE ONE THING THAT MUST NOT BE LOST: NULL means "nobody measured this wait",
 * and 0 means "measured, and it was instant". Those are different facts and the
 * screens render them differently — an unmeasured wait shows a dash, a measured
 * zero shows 00:00. A plain ALTER would turn '' into 0 and silently convert
 * "unknown" into "answered instantly" across the whole table, permanently, which
 * is precisely the defect this workstream exists to fix. So anything that is not
 * a plain run of digits is set to NULL *first*, explicitly, and only then does
 * the column change type.
 *
 * (DigitalOcean's MySQL runs STRICT_ALL_TABLES, so without that pre-pass the
 * ALTER would abort on the first non-numeric value rather than coerce it. Either
 * way the pre-pass is what makes the outcome deterministic instead of
 * environment-dependent.)
 *
 * NOTE FOR WHOEVER RUNS THIS: the tenant migration runner only fires when a
 * database is created — nothing walks existing tenants. This file therefore
 * reaches NEW tenants only. The 23 existing tenant databases need the same
 * change applied separately, or the platform splits into two schemas again, the
 * way `company_settings` ended up in 8 of 23.
 */

const INDEXES = [
  // Per-queue reporting: "this queue, over this period".
  {
    name: "call_history_queue_window",
    columns: ["forward_type", "forward_value", "start_stamp"],
  },
  // Answered vs abandoned splits: service level, abandon rate, ASA.
  {
    name: "call_history_queue_outcome",
    columns: ["forward_type", "is_missed", "start_stamp"],
  },
];

module.exports = {
  up: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      // Tenant DB without call_history table - skip safely.
      return;
    }

    if (table.waitsec) {
      const type = String(table.waitsec.type || "").toUpperCase();
      // Only convert while it is still a string type. Re-running on an already
      // converted column must be a no-op, not a second ALTER.
      if (type.includes("CHAR") || type.includes("TEXT")) {
        // Anything that is not a plain run of digits is not a measurement.
        // Empty strings, blanks and any HH:MM:SS leftovers become NULL rather
        // than collapsing to zero. See the header - this is the whole point.
        await queryInterface.sequelize.query(
          "UPDATE `call_history` SET `waitsec` = NULL " +
            "WHERE `waitsec` IS NOT NULL AND `waitsec` NOT REGEXP '^[0-9]+$'"
        );

        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` MODIFY COLUMN `waitsec` INT UNSIGNED NULL"
        );
      }
    }

    // MySQL has no CREATE INDEX IF NOT EXISTS, so ask before adding.
    for (const index of INDEXES) {
      const missingColumn = index.columns.find((column) => !table[column]);
      if (missingColumn) {
        // Older tenant schema without one of these columns - skip rather than fail.
        continue;
      }

      const [rows] = await queryInterface.sequelize.query(
        "SELECT COUNT(*) AS n FROM information_schema.statistics " +
          "WHERE table_schema = DATABASE() AND table_name = 'call_history' " +
          "AND index_name = :name",
        { replacements: { name: index.name } }
      );

      if (Number(rows?.[0]?.n || 0) === 0) {
        await queryInterface.addIndex("call_history", index.columns, {
          name: index.name,
        });
      }
    }
  },

  down: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      return;
    }

    for (const index of INDEXES) {
      const [rows] = await queryInterface.sequelize.query(
        "SELECT COUNT(*) AS n FROM information_schema.statistics " +
          "WHERE table_schema = DATABASE() AND table_name = 'call_history' " +
          "AND index_name = :name",
        { replacements: { name: index.name } }
      );

      if (Number(rows?.[0]?.n || 0) > 0) {
        await queryInterface.removeIndex("call_history", index.name);
      }
    }

    if (table.waitsec) {
      const type = String(table.waitsec.type || "").toUpperCase();
      if (!type.includes("CHAR") && !type.includes("TEXT")) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` MODIFY COLUMN `waitsec` VARCHAR(10) NULL"
        );
      }
    }
    // NULLs written by `up` are not restored. The strings they replaced carried
    // no measurement, so there is nothing to restore them to.
  },
};
