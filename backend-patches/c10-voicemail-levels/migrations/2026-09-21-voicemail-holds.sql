-- C10 / AUDIT D-3 — the two legal-hold tables, and the department retention node.
--
-- NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved. This file was
-- rehearsed on a local MySQL 8.4 container carrying 181's DDL for the touched
-- tables (schema only, synthetic rows) and on nothing else.
--
-- WHY IT EXISTS
--
-- `retention_policies` is the table the LIVE sweep's `legalHoldFor` has always
-- read (dist/services/RetentionSweepService.js:136 on 181). It exists in NO
-- schema on 181: `SELECT COUNT(*) FROM information_schema.tables WHERE
-- table_name LIKE '%retention%' OR table_name LIKE '%hold%'` returns 0, against
-- a control of 4 rows for '%voicemail%'. So the company legal hold the
-- Retention screen has always offered has never held anything, and the sweep
-- could not tell the difference between "no hold" and "nobody could look".
--
-- `voicemail_legal_holds` is C10's new per-mailbox hold. It does not exist
-- either; the package disclosed that one and not the other.
--
-- Both live in the CENTRAL database (mycountrymobile_db), beside `users` and
-- `sites`, because a hold is placed by an account-level screen and the sweep
-- reads it through `database_1.sequelize`, not through the tenant connection.
--
-- WHAT IS *NOT* HERE, AND WHY
--
-- No retention-override storage is created. Every rung already has a home in a
-- column that exists:
--   office      site_policy_sections.settings  (central; 11 columns, 0 rows today)
--   department  ring_groups.forward_call_actions  (tenant; json, present in 83/83)
--   person      users.settings                 (central; json, present)
-- Adding columns for them would be a second place to look for the same value.
--
-- IDEMPOTENT. Every statement is CREATE TABLE IF NOT EXISTS or an
-- information_schema-guarded ALTER, so a second run changes nothing. Run it
-- twice on the rehearsal container and the second run reports 0 rows affected.
--
-- REVERSIBLE. `2026-09-21-voicemail-holds.down.sql` beside this file drops
-- exactly what this creates, and nothing else. Neither table is written by
-- anything on 181 today, so a rollback loses no data that existed before.

-- ---------------------------------------------------------------------------
-- 1 · The company-wide hold the live sweep already reads.
--     Column names and types are dictated by the SELECT in legalHoldFor:
--       WHERE company_uuid = :company_uuid AND legal_hold = 1
--         AND data_type IN ('voicemail') / ('recording','transcript')
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `retention_policies` (
  `id`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid`          VARCHAR(36)  NOT NULL,
  `company_uuid`  VARCHAR(36)  NOT NULL,
  `data_type`     VARCHAR(20)  NOT NULL COMMENT 'voicemail | recording | transcript',
  `legal_hold`    TINYINT(1)   NOT NULL DEFAULT 0,
  `reason`        VARCHAR(255)     NULL,
  `placed_by`     VARCHAR(36)      NULL COMMENT 'users.uuid of whoever placed it',
  `placed_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `released_at`   DATETIME         NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `retention_policies_uuid` (`uuid`),
  UNIQUE KEY `retention_policies_company_type` (`company_uuid`, `data_type`),
  KEY `retention_policies_hold` (`company_uuid`, `legal_hold`, `data_type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 2 · C10's per-mailbox hold. `mailbox_extension` is call_history's
--     `vm_target_extension`, the only mailbox key this platform has.
--     `released_at IS NULL` is what loadCompanyRules filters on.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `voicemail_legal_holds` (
  `id`                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `uuid`              VARCHAR(36)  NOT NULL,
  `company_uuid`      VARCHAR(36)  NOT NULL,
  `mailbox_extension` VARCHAR(6)   NOT NULL,
  `reason`            VARCHAR(255)     NULL,
  `placed_by`         VARCHAR(36)      NULL,
  `placed_at`         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `released_at`       DATETIME         NULL,
  `released_by`       VARCHAR(36)      NULL,
  `created_at`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `voicemail_legal_holds_uuid` (`uuid`),
  KEY `voicemail_legal_holds_open` (`company_uuid`, `released_at`, `mailbox_extension`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
