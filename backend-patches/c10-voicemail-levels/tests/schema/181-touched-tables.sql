-- 181's DDL for the tables the retention sweep touches. SCHEMA ONLY.
--
-- Read from 104.194.8.181 on 21 Sep 2026 with `SHOW CREATE TABLE`, by the
-- read-only probe in this package's audit-fix lane. No customer row is here and
-- none ever should be: the harness inserts its own synthetic rows.
--
-- `mycountrymobile_db` is the CENTRAL database; `mcm_tenant` stands in for one
-- of the 83 per-tenant schemas (all 83 carry the same ring_groups shape:
-- information_schema reports `extension`, `site`, `forward_call_actions` and
-- `uuid` in 83 schemas each, and `settings` / `site_uuid` in none).

CREATE DATABASE IF NOT EXISTS `mycountrymobile_db` DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `mcm_tenant` DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------------ central --
USE `mycountrymobile_db`;

-- Trimmed to the columns the sweep reads plus the keys. The full live table has
-- 40 columns; every one this code names is here with its live type.
CREATE TABLE `users` (
  `id`           int unsigned NOT NULL AUTO_INCREMENT,
  `uuid`         varchar(36)  DEFAULT NULL,
  `company_uuid` varchar(36)  DEFAULT NULL,
  `site_uuid`    varchar(36)  DEFAULT NULL,
  `first_name`   varchar(50)  DEFAULT NULL,
  `extension`    varchar(6)   NOT NULL,
  `settings`     json         DEFAULT NULL,
  `status`       enum('PENDING','EXPIRED','ACTIVE','INACTIVE','SUSPENDED') DEFAULT 'PENDING',
  `created_at`   datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   datetime     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at`   datetime     DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `uuid` (`uuid`),
  KEY `company_uuid` (`company_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sites` (
  `id`           int unsigned NOT NULL AUTO_INCREMENT,
  `uuid`         varchar(36) DEFAULT NULL,
  `company_uuid` varchar(36) DEFAULT NULL,
  `name`         varchar(60) DEFAULT NULL,
  `timezone`     varchar(100) DEFAULT NULL,
  `created_at`   datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at`   datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `uuid` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 0 rows platform-wide on 181, and the table is real (11 columns). Both facts
-- matter: the office rung is fixture-only today but its reader must still work.
CREATE TABLE `site_policy_sections` (
  `id`           int unsigned NOT NULL AUTO_INCREMENT,
  `uuid`         varchar(36) DEFAULT NULL,
  `company_uuid` varchar(36) DEFAULT NULL,
  `site_uuid`    varchar(36) DEFAULT NULL,
  `section`      varchar(50) DEFAULT NULL,
  `settings`     json DEFAULT NULL,
  `created_by`   varchar(36) DEFAULT NULL,
  `updated_by`   varchar(36) DEFAULT NULL,
  `created_at`   datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at`   datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `site_uuid` (`site_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- NOTE: `retention_policies` and `voicemail_legal_holds` are DELIBERATELY absent
-- here, because they are absent on 181. The harness creates them only when it is
-- rehearsing the migration, which is how "hold table missing" gets tested at all.

-- ------------------------------------------------------------------- tenant --
USE `mcm_tenant`;

CREATE TABLE `ring_groups` (
  `id`                       int unsigned NOT NULL AUTO_INCREMENT,
  `uuid`                     varchar(36) NOT NULL,
  `site`                     text,
  `name`                     varchar(30) DEFAULT NULL,
  `created_by`               varchar(36) DEFAULT NULL,
  `manager`                  text,
  `members`                  json DEFAULT NULL,
  `description`              text,
  `caller_id`                text,
  `extension`                varchar(6) DEFAULT NULL,
  `forward_call_actions`     json DEFAULT NULL,
  `missed_call_sms_settings` text,
  `created_at`               datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`               datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uuid` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
