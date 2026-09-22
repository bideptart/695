-- The five columns, the generated column and the unique index that
-- migrations/20260921100000-c12-extension-pool.js adds, as raw SQL.
--
-- WHY NOT RUN THE MIGRATION ITSELF. It is a sequelize-cli migration and needs
-- a sequelize queryInterface; this fixture runs against a bare MySQL 8.4
-- container. So the columns are written out here instead - and
-- c12-reports-preflight.test.cjs reads the migration's own addColumn calls and
-- refuses unless this file names exactly the same set, so the two cannot
-- drift apart. The `after:` positions in the migration are cosmetic and are
-- not reproduced.

ALTER TABLE `companies`
  ADD COLUMN `extension_pool_start` VARCHAR(6) NULL DEFAULT NULL,
  ADD COLUMN `extension_pool_end`   VARCHAR(6) NULL DEFAULT NULL;

ALTER TABLE `sites`
  ADD COLUMN `extension_prefix`      VARCHAR(4) NULL DEFAULT NULL,
  ADD COLUMN `extension_range_start` VARCHAR(6) NULL DEFAULT NULL,
  ADD COLUMN `extension_range_end`   VARCHAR(6) NULL DEFAULT NULL;

ALTER TABLE `users` ADD COLUMN `c12_extension_guard` VARCHAR(80)
  GENERATED ALWAYS AS (
    CASE WHEN `deleted_at` IS NULL
           AND `extension` IS NOT NULL AND TRIM(`extension`) <> ''
         THEN CONCAT(`company_uuid`, ':', TRIM(`extension`)) ELSE NULL END
  ) VIRTUAL;

CREATE UNIQUE INDEX `users_company_extension_unique` ON `users` (`c12_extension_guard`);
