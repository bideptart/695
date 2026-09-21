-- C1 forward: unique index, admin_office_ids backfill, AGENT monitoring narrowed. Idempotent; run by migrate.cjs only.

-- ---------------------------------------------------------------- step 1
-- MySQL 8 has no CREATE INDEX IF NOT EXISTS, so the index is read before it is added.
SET @have_ix := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'roles' AND index_name = 'ux_roles_company_name'
);
SET @sql := IF(@have_ix = 0,
  'ALTER TABLE `roles` ADD UNIQUE KEY `ux_roles_company_name` (`company_uuid`, `name`)',
  'DO 0');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------- step 2
-- A row with no uuid cannot be snapshotted, so it is reported and then left alone rather than changed blind.
SELECT CONCAT('SKIPPED users row id ', `id`, ': no uuid, so it cannot be snapshotted or reversed') AS skipped
  FROM `users`
 WHERE `uuid` IS NULL
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL
   AND (JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')) = 'company'
        OR JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids') IS NOT NULL);

-- The snapshot is taken BEFORE the value moves, and covers both branches below in one pass.
INSERT IGNORE INTO `c1_migration_snapshot` (`step`, `tbl`, `row_uuid`, `col`, `before_value`, `before_md5`)
SELECT '001-admin-scope', 'users', `uuid`, 'settings', `settings`, MD5(`settings`)
  FROM `users`
 WHERE `uuid` IS NOT NULL
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL
   AND (JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')) = 'company'
        OR JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids') IS NOT NULL);

-- 2a. A company-wide admin stores an EMPTY location list, so the explicit ALL must be written FIRST.
UPDATE `users`
   SET `settings` = JSON_SET(`settings`, '$.admin_scope.admin_office_ids', 'ALL')
 WHERE `uuid` IS NOT NULL
   AND JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')) = 'company'
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL;

-- 2b. Every other stored scope copies its location list across once; the WHERE clause is the idempotence.
UPDATE `users`
   SET `settings` = JSON_SET(
         `settings`,
         '$.admin_scope.admin_office_ids',
         JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids'))
 WHERE `uuid` IS NOT NULL
   AND JSON_EXTRACT(`settings`, '$.admin_scope.location_uuids') IS NOT NULL
   AND JSON_EXTRACT(`settings`, '$.admin_scope.admin_office_ids') IS NULL
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(`settings`, '$.admin_scope.level')), '') <> 'company';

-- Record what this step produced, so the reverse can tell "unchanged since" from "somebody edited it".
UPDATE `c1_migration_snapshot` s
  JOIN `users` u ON u.`uuid` = s.`row_uuid`
   SET s.`after_md5` = MD5(u.`settings`)
 WHERE s.`step` = '001-admin-scope' AND s.`tbl` = 'users' AND s.`after_md5` IS NULL;

-- ---------------------------------------------------------------- step 3
-- The AGENT row alone. MANAGER, SUB-ADMIN and every custom role are byte-identical blobs and are NOT touched.
SELECT CONCAT('SKIPPED roles row id ', `id`, ': no uuid, so it cannot be snapshotted or reversed') AS skipped
  FROM `roles`
 WHERE `uuid` IS NULL AND `name` = 'AGENT' AND `company_uuid` = 'PREDEFINED';

-- "Not already fully narrowed" rather than "listen is still true": a half-applied row must still be finished.
INSERT IGNORE INTO `c1_migration_snapshot` (`step`, `tbl`, `row_uuid`, `col`, `before_value`, `before_md5`)
SELECT '001-monitoring', 'roles', `uuid`, 'permission', `permission`, MD5(`permission`)
  FROM `roles`
 WHERE `uuid` IS NOT NULL
   AND `name` = 'AGENT'
   AND `company_uuid` = 'PREDEFINED'
   AND NOT (
         IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.access.ALL_CALLS') = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.barge')     = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.hangup')    = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.listen')    = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.wishper')   = CAST('false' AS JSON), 0));

UPDATE `roles`
   SET `permission` = JSON_SET(
         `permission`,
         '$.plan_features.monitoring.access.ALL_CALLS', CAST('false' AS JSON),
         '$.plan_features.monitoring.action.barge',     CAST('false' AS JSON),
         '$.plan_features.monitoring.action.hangup',    CAST('false' AS JSON),
         '$.plan_features.monitoring.action.listen',    CAST('false' AS JSON),
         '$.plan_features.monitoring.action.wishper',   CAST('false' AS JSON))
 WHERE `uuid` IS NOT NULL
   AND `name` = 'AGENT'
   AND `company_uuid` = 'PREDEFINED'
   AND NOT (
         IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.access.ALL_CALLS') = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.barge')     = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.hangup')    = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.listen')    = CAST('false' AS JSON), 0)
     AND IFNULL(JSON_EXTRACT(`permission`, '$.plan_features.monitoring.action.wishper')   = CAST('false' AS JSON), 0));

UPDATE `c1_migration_snapshot` s
  JOIN `roles` r ON r.`uuid` = s.`row_uuid`
   SET s.`after_md5` = MD5(r.`permission`)
 WHERE s.`step` = '001-monitoring' AND s.`tbl` = 'roles' AND s.`after_md5` IS NULL;
