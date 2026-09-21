-- Shared plumbing: the snapshot every forward step writes to, and the two hard stops a reverse uses.

CREATE TABLE IF NOT EXISTS `c1_migration_snapshot` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `step` varchar(40) NOT NULL,
  `tbl` varchar(64) NOT NULL,
  `row_uuid` varchar(36) NOT NULL,
  `col` varchar(64) NOT NULL,
  `before_value` json DEFAULT NULL,
  `before_md5` char(32) DEFAULT NULL,
  `after_md5` char(32) DEFAULT NULL,
  `taken_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_c1_snap` (`step`, `tbl`, `row_uuid`, `col`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- SIGNAL is rejected by the prepared-statement protocol, so a one-statement procedure carries it instead.
-- MESSAGE_TEXT is capped at 128 characters, so each message points at the detail lines instead of repeating them.
DROP PROCEDURE IF EXISTS `c1_refuse_drift`;
CREATE PROCEDURE `c1_refuse_drift`()
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'REFUSED: a row moved since its snapshot. See the DRIFT lines above. Nothing was restored.';

DROP PROCEDURE IF EXISTS `c1_refuse_conflict`;
CREATE PROCEDURE `c1_refuse_conflict`()
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'REFUSED: phone_system_action sections disagree on a verb. See the CONFLICT lines above. Nothing was added.';
