"use strict";

/* c12-extension-pool: the company's extension range, and each office's slice
 * of it.
 *
 * WHAT READS THESE COLUMNS
 *   src/lib/c12/extensionPool.ts (default-api) — the allocator and the checks
 *   src/lib/extension-pool.ts (frontend) — the same decisions, for the screen
 *
 * WHY THE UNIQUE INDEX IS IN THIS MIGRATION AND NOT ALREADY THERE
 *
 * src/models/User.ts:269 declares a composite unique index on
 * (company_uuid, extension). The LIVE table on 181 does not have it — a
 * SHOW INDEX FROM users on 21 Sep 2026 returned only PRIMARY, uuid and a
 * NON-unique company_uuid. So for as long as anybody has believed extensions
 * were unique, nothing has been enforcing it.
 *
 * WHY THE INDEX IS OVER A GENERATED COLUMN AND NOT OVER THE TWO COLUMNS
 *
 * This migration first carried a plain UNIQUE (company_uuid, extension). It
 * would have FAILED on 181. Measured there on 21 Sep 2026, live, read-only:
 *
 *   users rows                                        4189
 *     of which soft-deleted (deleted_at IS NOT NULL)   4041
 *     of which live                                     148
 *   duplicate (company_uuid, extension) groups
 *     among LIVE rows only                                0
 *     over ALL rows, which is what a plain index sees  1815
 *
 * The earlier "0 duplicates" was true and was measured with `deleted_at IS
 * NULL` in the WHERE. A MySQL unique index has no such WHERE: it covers every
 * row in the table, deleted or not, and extensions are recycled the moment
 * somebody leaves. Control for that 1815, same query shape: restricted to live
 * rows it returns 0, and 148 groups exist in total — so the query does find
 * groups when there are any.
 *
 * So the same idiom as 20260921100200-c12-default-office-guard: a virtual
 * generated column that is "<company>:<extension>" for a live row with an
 * extension and NULL otherwise, with a unique index over it. NULLs never
 * collide, so every soft-deleted row and every blank extension is ignored, and
 * two live people in one company cannot hold the same number.
 *
 * `users.extension` is varchar(6) NOT NULL live (the model says INTEGER), so
 * "no extension" is the empty string, not NULL. The expression excludes '' for
 * that reason: a plain index would also have collided every person who has no
 * extension against every other.
 *
 * THE INDEX IS NOT THE WHOLE GUARD. It covers people only. Room phones live in
 * sip_devices.sip_username and groups live in other databases entirely, so the
 * allocator still has to look at all four. The index is the backstop for the
 * one race a transaction cannot see: two requests inserting the same extension
 * at the same instant.
 *
 * Additive and idempotent. Running it twice does nothing the second time.
 */
const EXTENSION_GUARD = "c12_extension_guard";
const EXTENSION_INDEX = "users_company_extension_unique";
module.exports = {
  async up(queryInterface, Sequelize) {
    const companies = await queryInterface.describeTable("companies");
    if (!companies.extension_pool_start) {
      await queryInterface.addColumn("companies", "extension_pool_start", {
        type: Sequelize.STRING(6), allowNull: true, defaultValue: null, after: "licenses",
      });
    }
    if (!companies.extension_pool_end) {
      await queryInterface.addColumn("companies", "extension_pool_end", {
        type: Sequelize.STRING(6), allowNull: true, defaultValue: null, after: "extension_pool_start",
      });
    }

    const sites = await queryInterface.describeTable("sites");
    if (!sites.extension_prefix) {
      await queryInterface.addColumn("sites", "extension_prefix", {
        type: Sequelize.STRING(4), allowNull: true, defaultValue: null, after: "timezone",
      });
    }
    /* An explicit range wins over the prefix, for the office that needs
       2000-2049 rather than the whole of 20xx. */
    if (!sites.extension_range_start) {
      await queryInterface.addColumn("sites", "extension_range_start", {
        type: Sequelize.STRING(6), allowNull: true, defaultValue: null, after: "extension_prefix",
      });
    }
    if (!sites.extension_range_end) {
      await queryInterface.addColumn("sites", "extension_range_end", {
        type: Sequelize.STRING(6), allowNull: true, defaultValue: null, after: "extension_range_start",
      });
    }

    const users = await queryInterface.describeTable("users");
    if (!users[EXTENSION_GUARD]) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `users` ADD COLUMN `" + EXTENSION_GUARD + "` VARCHAR(80) "
        + "GENERATED ALWAYS AS ("
        + "  CASE WHEN `deleted_at` IS NULL "
        + "         AND `extension` IS NOT NULL AND TRIM(`extension`) <> '' "
        + "       THEN CONCAT(`company_uuid`, ':', TRIM(`extension`)) ELSE NULL END"
        + ") VIRTUAL",
      );
    }
    const existing = await queryInterface.showIndex("users").catch(() => []);
    if (!(existing || []).some((index) => String(index.name) === EXTENSION_INDEX)) {
      await queryInterface.addIndex("users", [EXTENSION_GUARD], {
        name: EXTENSION_INDEX, unique: true,
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("users", EXTENSION_INDEX).catch(() => {});
    await queryInterface.removeColumn("users", EXTENSION_GUARD).catch(() => {});
    for (const column of ["extension_range_end", "extension_range_start", "extension_prefix"]) {
      await queryInterface.removeColumn("sites", column).catch(() => {});
    }
    for (const column of ["extension_pool_end", "extension_pool_start"]) {
      await queryInterface.removeColumn("companies", column).catch(() => {});
    }
  },
};
