-- C1 reverse: restores each row to the exact value 001 snapshotted, and refuses if a row moved since.

-- ---------------------------------------------------------------- drift check
-- A missing row counts as drift too: it cannot be restored, so the reverse must not pretend it did.
SELECT CONCAT('DRIFT roles ', s.`row_uuid`, ' expected ', IFNULL(s.`after_md5`, 'NULL'),
              ' found ', IFNULL(MD5(r.`permission`), 'ROW GONE')) AS drift
  FROM `c1_migration_snapshot` s
  LEFT JOIN `roles` r ON r.`uuid` = s.`row_uuid`
 WHERE s.`step` = '001-monitoring' AND s.`tbl` = 'roles'
   AND NOT (MD5(r.`permission`) <=> s.`after_md5`);

SELECT CONCAT('DRIFT users ', s.`row_uuid`, ' expected ', IFNULL(s.`after_md5`, 'NULL'),
              ' found ', IFNULL(MD5(u.`settings`), 'NULL OR ROW GONE')) AS drift
  FROM `c1_migration_snapshot` s
  LEFT JOIN `users` u ON u.`uuid` = s.`row_uuid`
 WHERE s.`step` = '001-admin-scope' AND s.`tbl` = 'users'
   AND NOT (MD5(u.`settings`) <=> s.`after_md5`);

SET @drift := (
  SELECT COUNT(*) FROM `c1_migration_snapshot` s
    LEFT JOIN `roles` r ON r.`uuid` = s.`row_uuid`
   WHERE s.`step` = '001-monitoring' AND s.`tbl` = 'roles'
     AND NOT (MD5(r.`permission`) <=> s.`after_md5`)
) + (
  SELECT COUNT(*) FROM `c1_migration_snapshot` s
    LEFT JOIN `users` u ON u.`uuid` = s.`row_uuid`
   WHERE s.`step` = '001-admin-scope' AND s.`tbl` = 'users'
     AND NOT (MD5(u.`settings`) <=> s.`after_md5`)
);

SET @sig := IF(@drift > 0, 'CALL c1_refuse_drift()', 'DO 0');
PREPARE sg FROM @sig; EXECUTE sg; DEALLOCATE PREPARE sg;

-- ---------------------------------------------------------------- step 3 back
-- The stored value goes back, whatever it was. Nothing here hard-codes true.
UPDATE `roles` r
  JOIN `c1_migration_snapshot` s
    ON s.`row_uuid` = r.`uuid` AND s.`tbl` = 'roles' AND s.`col` = 'permission'
   SET r.`permission` = s.`before_value`
 WHERE s.`step` = '001-monitoring';

-- ---------------------------------------------------------------- step 2 back
-- Restoring the whole settings blob also puts back an admin_office_ids that was there before 001 ran.
UPDATE `users` u
  JOIN `c1_migration_snapshot` s
    ON s.`row_uuid` = u.`uuid` AND s.`tbl` = 'users' AND s.`col` = 'settings'
   SET u.`settings` = s.`before_value`
 WHERE s.`step` = '001-admin-scope';

-- Spending the snapshot is what makes a second reverse a no-op instead of a false drift report.
DELETE FROM `c1_migration_snapshot` WHERE `step` IN ('001-monitoring', '001-admin-scope');

-- ---------------------------------------------------------------- step 1 back
SET @have_ix := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = DATABASE() AND table_name = 'roles' AND index_name = 'ux_roles_company_name'
);
SET @sql := IF(@have_ix > 0,
  'ALTER TABLE `roles` DROP INDEX `ux_roles_company_name`',
  'DO 0');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;
