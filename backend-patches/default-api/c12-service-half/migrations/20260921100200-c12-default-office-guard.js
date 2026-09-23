"use strict";

/* c12-default-office-guard: make "exactly one default office per company" a
 * fact the database enforces, not a promise the API makes.
 *
 * THE COLUMN ALREADY EXISTS. `sites.is_default` is declared in
 * src/models/Site.ts and is live on 181: varchar(50), 83 sites flagged, 28 not,
 * and every company with sites has exactly one today (read 21 Sep 2026,
 * read-only). So this migration adds NO column and backfills NOTHING. What it
 * adds is the guard nobody has.
 *
 * WHY A GENERATED COLUMN
 *
 * MySQL has no partial index, so a plain UNIQUE (company_uuid, is_default)
 * would also forbid a company having two NON-default offices, which is the
 * ordinary case. The standard answer on MySQL 8 (181 runs 8.4.11) is a virtual
 * generated column that is the company_uuid when the row IS the default and
 * NULL otherwise, with a unique index over it: NULLs do not collide, so any
 * number of non-defaults are fine and a second default is refused.
 *
 * `is_default` is a varchar in the live table rather than the model's BOOLEAN,
 * so the expression accepts the four shapes that turn up — 1, '1', 'true', 'y'
 * — exactly as isDefaultOffice() does on both sides of the API. A soft-deleted
 * office is excluded, because a deleted default must not block a live one.
 *
 * A COMPANY WITH TWO DEFAULTS WOULD FAIL THIS MIGRATION. That is on purpose.
 * scripts/c12-default-office-report.js reports them first and proposes nothing;
 * deciding which of two offices is a company's home is not a script's decision.
 *
 * THE COLUMN NAME IS DELIBERATELY UGLY. The C13 hours-and-routing lane's call
 * router finds a company's default office by probing `sites` for a column
 * called `is_default_office`, then `default_office`, then `is_default`. This
 * guard column is none of those, and is named so that it cannot be mistaken
 * for one by a prefix match either. The flag C13 will find is `is_default`,
 * which already exists, is already populated on 181, and is the column this
 * guard is derived FROM.
 *
 * Idempotent: it looks for the column and the index before adding either.
 */
const COLUMN = "c12_default_office_guard";
const INDEX = "sites_default_office_unique";

module.exports = {
  async up(queryInterface) {
    const sites = await queryInterface.describeTable("sites");
    if (!sites[COLUMN]) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `sites` ADD COLUMN `" + COLUMN + "` VARCHAR(36) "
        + "GENERATED ALWAYS AS ("
        + "  CASE WHEN `deleted_at` IS NULL "
        + "         AND LOWER(COALESCE(`is_default`, '')) IN ('1','true','y','yes') "
        + "       THEN `company_uuid` ELSE NULL END"
        + ") VIRTUAL",
      );
    }
    const existing = await queryInterface.showIndex("sites").catch(() => []);
    if (!(existing || []).some((index) => String(index.name) === INDEX)) {
      await queryInterface.addIndex("sites", [COLUMN], { name: INDEX, unique: true });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("sites", INDEX).catch(() => {});
    await queryInterface.removeColumn("sites", COLUMN).catch(() => {});
  },
};
