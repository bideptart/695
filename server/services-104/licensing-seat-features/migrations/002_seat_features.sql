-- Features follow the seat's plan (MCM_LICENSING_SEAT_FEATURES_V1).
-- docs/LICENSING-SEAT-FEATURES.md §3 (per-company opt-in) and §4 (index).
--
-- ADDITIVE AND IDEMPOTENT. Needs 001_licensing.sql first (licensing_settings,
-- company_licenses.plan_uuid / seat_status). Adds:
--   licensing_settings.seat_features TINYINT NOT NULL DEFAULT 0   per-company opt-in;
--       LICENSING_SEAT_FEATURES=on applies only where this is 1 (and the company
--       has a licensing subscription). Turning one org back = one UPDATE to 0.
--   INDEX idx_cl_company_user (company_uuid, user_uuid) on company_licenses
--       for the resolver's one lookup per person per minute.
-- Nothing is dropped, renamed, retyped or rewritten. No row is changed.
--
-- Run with the mysql client (it needs DELIMITER):
--   mysql --defaults-extra-file=<creds> <DB_NAME> < 002_seat_features.sql

DROP PROCEDURE IF EXISTS mcm_seat_add_column;
DROP PROCEDURE IF EXISTS mcm_seat_add_index;
DELIMITER //
CREATE PROCEDURE mcm_seat_add_column(IN t VARCHAR(64), IN c VARCHAR(64), IN ddl TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND COLUMN_NAME = c) THEN
    SET @mcm_sql = CONCAT('ALTER TABLE `', t, '` ADD COLUMN `', c, '` ', ddl);
    PREPARE mcm_stmt FROM @mcm_sql; EXECUTE mcm_stmt; DEALLOCATE PREPARE mcm_stmt;
  END IF;
END //
CREATE PROCEDURE mcm_seat_add_index(IN t VARCHAR(64), IN i VARCHAR(64), IN ddl TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND INDEX_NAME = i) THEN
    SET @mcm_sql = CONCAT('ALTER TABLE `', t, '` ADD ', ddl);
    PREPARE mcm_stmt FROM @mcm_sql; EXECUTE mcm_stmt; DEALLOCATE PREPARE mcm_stmt;
  END IF;
END //
DELIMITER ;

CALL mcm_seat_add_column('licensing_settings', 'seat_features', 'TINYINT NOT NULL DEFAULT 0');
CALL mcm_seat_add_index('company_licenses', 'idx_cl_company_user', 'INDEX `idx_cl_company_user` (`company_uuid`, `user_uuid`)');

DROP PROCEDURE IF EXISTS mcm_seat_add_column;
DROP PROCEDURE IF EXISTS mcm_seat_add_index;
