-- A-2 reverse: restores the exact blob 003 snapshotted, and refuses if a row moved since.

SELECT CONCAT('DRIFT roles ', s.`row_uuid`, ' expected ', IFNULL(s.`after_md5`, 'NULL'),
              ' found ', IFNULL(MD5(r.`permission`), 'ROW GONE')) AS drift
  FROM `c1_migration_snapshot` s
  LEFT JOIN `roles` r ON r.`uuid` = s.`row_uuid`
 WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'roles'
   AND NOT (MD5(r.`permission`) <=> s.`after_md5`);

SELECT CONCAT('DRIFT custom_roles ', s.`row_uuid`, ' expected ', IFNULL(s.`after_md5`, 'NULL'),
              ' found ', IFNULL(MD5(c.`permission`), 'ROW GONE')) AS drift
  FROM `c1_migration_snapshot` s
  LEFT JOIN `custom_roles` c ON c.`uuid` = s.`row_uuid`
 WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'custom_roles'
   AND NOT (MD5(c.`permission`) <=> s.`after_md5`);

SET @drift := (
  SELECT COUNT(*) FROM `c1_migration_snapshot` s
    LEFT JOIN `roles` r ON r.`uuid` = s.`row_uuid`
   WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'roles'
     AND NOT (MD5(r.`permission`) <=> s.`after_md5`)
) + (
  SELECT COUNT(*) FROM `c1_migration_snapshot` s
    LEFT JOIN `custom_roles` c ON c.`uuid` = s.`row_uuid`
   WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'custom_roles'
     AND NOT (MD5(c.`permission`) <=> s.`after_md5`)
);

SET @sig := IF(@drift > 0, 'CALL c1_refuse_drift()', 'DO 0');
PREPARE sg FROM @sig; EXECUTE sg; DEALLOCATE PREPARE sg;

UPDATE `roles` r
  JOIN `c1_migration_snapshot` s
    ON s.`row_uuid` = r.`uuid` AND s.`tbl` = 'roles' AND s.`col` = 'permission'
   SET r.`permission` = s.`before_value`
 WHERE s.`step` = '003-keyshape';

UPDATE `custom_roles` c
  JOIN `c1_migration_snapshot` s
    ON s.`row_uuid` = c.`uuid` AND s.`tbl` = 'custom_roles' AND s.`col` = 'permission'
   SET c.`permission` = s.`before_value`
 WHERE s.`step` = '003-keyshape';

DELETE FROM `c1_migration_snapshot` WHERE `step` = '003-keyshape';
