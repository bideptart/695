-- A-2 forward: add the flat permission key shape beside the nested one, in roles and in every copy-on-write tree.
-- Nothing is removed and no verb is invented: the action object is copied across verbatim.

-- The collation must match roles.uuid, or every join below dies on an illegal mix of collations.
DROP TEMPORARY TABLE IF EXISTS `c1_psa_new`;
CREATE TEMPORARY TABLE `c1_psa_new` (
  `tbl` varchar(64) NOT NULL,
  `row_uuid` varchar(36) NOT NULL,
  `act` json NOT NULL,
  PRIMARY KEY (`tbl`, `row_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TEMPORARY TABLE IF EXISTS `c1_psa_conflict`;
CREATE TEMPORARY TABLE `c1_psa_conflict` (
  `tbl` varchar(64) NOT NULL,
  `row_uuid` varchar(36) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------- conflicts
-- The flat shape holds ONE verb set for all sections, so a row whose sections disagree is refused, not guessed.
INSERT INTO `c1_psa_conflict` (`tbl`, `row_uuid`)
SELECT 'roles', r.`uuid`
  FROM `roles` r
  JOIN JSON_TABLE(JSON_KEYS(r.`permission`, '$.plan_features.phone_system_action.access'),
                  '$[*]' COLUMNS (`sect` VARCHAR(64) PATH '$')) sec
 WHERE r.`uuid` IS NOT NULL
   AND NOT JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.phone_system_action.action')
   AND JSON_EXTRACT(r.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) IS NOT NULL
 GROUP BY r.`uuid`
HAVING COUNT(DISTINCT MD5(JSON_EXTRACT(r.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')))) > 1;

INSERT INTO `c1_psa_conflict` (`tbl`, `row_uuid`)
SELECT 'custom_roles', c.`uuid`
  FROM `custom_roles` c
  JOIN JSON_TABLE(JSON_KEYS(c.`permission`, '$.plan_features.phone_system_action.access'),
                  '$[*]' COLUMNS (`sect` VARCHAR(64) PATH '$')) sec
 WHERE c.`uuid` IS NOT NULL
   AND NOT JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.phone_system_action.action')
   AND JSON_EXTRACT(c.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) IS NOT NULL
 GROUP BY c.`uuid`
HAVING COUNT(DISTINCT MD5(JSON_EXTRACT(c.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')))) > 1;

SELECT CONCAT('CONFLICT ', `tbl`, ' ', `row_uuid`, ' phone_system_action sections disagree on a verb') AS conflict
  FROM `c1_psa_conflict`;

SET @conf := (SELECT COUNT(*) FROM `c1_psa_conflict`);
SET @sig := IF(@conf > 0, 'CALL c1_refuse_conflict()', 'DO 0');
PREPARE sg FROM @sig; EXECUTE sg; DEALLOCATE PREPARE sg;

-- ---------------------------------------------------------------- what to write
-- Sections agree by the check above, so MAX() just picks that one shared action object.
INSERT INTO `c1_psa_new` (`tbl`, `row_uuid`, `act`)
SELECT 'roles', r.`uuid`,
       CAST(MAX(CAST(JSON_EXTRACT(r.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) AS CHAR)) AS JSON)
  FROM `roles` r
  JOIN JSON_TABLE(JSON_KEYS(r.`permission`, '$.plan_features.phone_system_action.access'),
                  '$[*]' COLUMNS (`sect` VARCHAR(64) PATH '$')) sec
 WHERE r.`uuid` IS NOT NULL
   AND NOT JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.phone_system_action.action')
   AND JSON_EXTRACT(r.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) IS NOT NULL
 GROUP BY r.`uuid`;

INSERT INTO `c1_psa_new` (`tbl`, `row_uuid`, `act`)
SELECT 'custom_roles', c.`uuid`,
       CAST(MAX(CAST(JSON_EXTRACT(c.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) AS CHAR)) AS JSON)
  FROM `custom_roles` c
  JOIN JSON_TABLE(JSON_KEYS(c.`permission`, '$.plan_features.phone_system_action.access'),
                  '$[*]' COLUMNS (`sect` VARCHAR(64) PATH '$')) sec
 WHERE c.`uuid` IS NOT NULL
   AND NOT JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.phone_system_action.action')
   AND JSON_EXTRACT(c.`permission`, CONCAT('$.plan_features.phone_system_action.access."', sec.`sect`, '".action')) IS NOT NULL
 GROUP BY c.`uuid`;

-- ---------------------------------------------------------------- snapshot
INSERT IGNORE INTO `c1_migration_snapshot` (`step`, `tbl`, `row_uuid`, `col`, `before_value`, `before_md5`)
SELECT '003-keyshape', 'roles', r.`uuid`, 'permission', r.`permission`, MD5(r.`permission`)
  FROM `roles` r
 WHERE r.`uuid` IS NOT NULL
   AND ( (JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action')
          AND NOT JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.virtual_numbers.action'))
      OR EXISTS (SELECT 1 FROM `c1_psa_new` n WHERE n.`tbl` = 'roles' AND n.`row_uuid` = r.`uuid`) );

INSERT IGNORE INTO `c1_migration_snapshot` (`step`, `tbl`, `row_uuid`, `col`, `before_value`, `before_md5`)
SELECT '003-keyshape', 'custom_roles', c.`uuid`, 'permission', c.`permission`, MD5(c.`permission`)
  FROM `custom_roles` c
 WHERE c.`uuid` IS NOT NULL
   AND ( (JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action')
          AND NOT JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.virtual_numbers.action'))
      OR EXISTS (SELECT 1 FROM `c1_psa_new` n WHERE n.`tbl` = 'custom_roles' AND n.`row_uuid` = c.`uuid`) );

-- ---------------------------------------------------------------- write
-- virtual_numbers has exactly one section, so the action object moves up a level unchanged.
UPDATE `roles` r
   SET r.`permission` = JSON_SET(r.`permission`, '$.plan_features.virtual_numbers.action',
         JSON_EXTRACT(r.`permission`, '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action'))
 WHERE r.`uuid` IS NOT NULL
   AND JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action')
   AND NOT JSON_CONTAINS_PATH(r.`permission`, 'one', '$.plan_features.virtual_numbers.action');

UPDATE `custom_roles` c
   SET c.`permission` = JSON_SET(c.`permission`, '$.plan_features.virtual_numbers.action',
         JSON_EXTRACT(c.`permission`, '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action'))
 WHERE c.`uuid` IS NOT NULL
   AND JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.virtual_numbers.access.VIRTUAL_NUMBER.action')
   AND NOT JSON_CONTAINS_PATH(c.`permission`, 'one', '$.plan_features.virtual_numbers.action');

UPDATE `roles` r
  JOIN `c1_psa_new` n ON n.`tbl` = 'roles' AND n.`row_uuid` = r.`uuid`
   SET r.`permission` = JSON_SET(r.`permission`, '$.plan_features.phone_system_action.action', n.`act`);

UPDATE `custom_roles` c
  JOIN `c1_psa_new` n ON n.`tbl` = 'custom_roles' AND n.`row_uuid` = c.`uuid`
   SET c.`permission` = JSON_SET(c.`permission`, '$.plan_features.phone_system_action.action', n.`act`);

-- ---------------------------------------------------------------- seal
UPDATE `c1_migration_snapshot` s
  JOIN `roles` r ON r.`uuid` = s.`row_uuid`
   SET s.`after_md5` = MD5(r.`permission`)
 WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'roles' AND s.`after_md5` IS NULL;

UPDATE `c1_migration_snapshot` s
  JOIN `custom_roles` c ON c.`uuid` = s.`row_uuid`
   SET s.`after_md5` = MD5(c.`permission`)
 WHERE s.`step` = '003-keyshape' AND s.`tbl` = 'custom_roles' AND s.`after_md5` IS NULL;

DROP TEMPORARY TABLE IF EXISTS `c1_psa_new`;
DROP TEMPORARY TABLE IF EXISTS `c1_psa_conflict`;
