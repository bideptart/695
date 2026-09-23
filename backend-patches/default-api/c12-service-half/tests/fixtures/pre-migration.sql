-- 181's PRE-migration shape, for driving the two C12 pre-flight reports.
--
-- PROVENANCE, said exactly. `sites` is lifted VERBATIM from
-- backend-patches/default-api/c4-office-policy-save/schema-from-181.sql, which
-- is a read-only `SHOW CREATE TABLE` taken from 104.194.8.181 on 21 September
-- 2026 - and it is the evidence that the three extension_* columns are NOT on
-- that host: they are not in it. The other four tables are MINIMAL fixtures,
-- built from the columns the two reports select and the columns
-- 20260921100000-c12-extension-pool.js adds. They are not a dump of 181 and
-- this file does not pretend they are; what they have to be faithful about is
-- which columns exist before the migration, and that is checked against the
-- migration itself by the test that loads this.

SET NAMES utf8mb4;

CREATE TABLE `companies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) NOT NULL,
  `name` varchar(120) DEFAULT NULL,
  `db_name` varchar(64) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uuid` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- verbatim from the 21 Sep 2026 read of 181
CREATE TABLE `sites` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `company_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `postal_code` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caller_id_type` enum('CUSTOM','MAIN','BLANK') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CUSTOM',
  `caller_id_name` varchar(15) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `timezone` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_default` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `company_uuid` (`company_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) NOT NULL,
  `company_uuid` varchar(36) DEFAULT NULL,
  `site_uuid` varchar(36) DEFAULT NULL,
  `first_name` varchar(60) DEFAULT NULL,
  `last_name` varchar(60) DEFAULT NULL,
  `extension` varchar(20) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uuid` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sip_devices` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) NOT NULL,
  `company_uuid` varchar(36) DEFAULT NULL,
  `site_uuid` varchar(36) DEFAULT NULL,
  `user_uuid` varchar(36) DEFAULT NULL,
  `label` varchar(60) DEFAULT NULL,
  `sip_username` varchar(60) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uuid` (`uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One company's own schema, which is how departments are stored: a separate
-- database per company, named by companies.db_name.
CREATE DATABASE `tenant_acme`;
CREATE TABLE `tenant_acme`.`ring_groups` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) NOT NULL,
  `name` varchar(60) DEFAULT NULL,
  `extension` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Two companies. `acme` has a tenant schema; `beta` names one that does not
-- exist, which is the case the report must REPORT rather than skip silently.
INSERT INTO `companies` (`uuid`, `name`, `db_name`) VALUES
  ('c-acme', 'Acme Telecom', 'tenant_acme'),
  ('c-beta', 'Beta Lines',   'tenant_missing');

INSERT INTO `sites` (`uuid`, `company_uuid`, `name`, `is_default`) VALUES
  ('s-acme-1', 'c-acme', 'Head Office', '1'),
  ('s-acme-2', 'c-acme', 'Branch',      '0'),
  ('s-beta-1', 'c-beta', 'Main',        '1');

-- 2001 is held by a person AND a department: one live duplicate group, which
-- is a duplicate the BUSINESS cares about but NOT one the index covers,
-- because the index is over `users` alone.
-- 2002 is held by two LIVE people: that one the index does cover, and it is
-- what makes the migration refuse. The test deletes it to get the clean case.
-- 911 is a reserved code in use.
-- 2003 appears twice but one row is soft-deleted: ALL ROWS sees it, the index
-- does not. That is the whole reason there are three counts.
INSERT INTO `users` (`uuid`, `company_uuid`, `site_uuid`, `first_name`, `last_name`, `extension`, `deleted_at`) VALUES
  ('u-1', 'c-acme', 's-acme-1', 'Ada',  'Lovelace', '2001', NULL),
  ('u-2', 'c-acme', 's-acme-1', 'Alan', 'Turing',   '2002', NULL),
  ('u-3', 'c-acme', 's-acme-2', 'Grace','Hopper',   '2002', NULL),
  ('u-4', 'c-acme', 's-acme-1', 'Karen','Sparck',   '2003', NULL),
  ('u-5', 'c-acme', 's-acme-1', 'Gone', 'Person',   '2003', '2026-09-01 00:00:00'),
  ('u-6', 'c-beta', 's-beta-1', 'Emmy', 'Noether',  '911',  NULL);

INSERT INTO `sip_devices` (`uuid`, `company_uuid`, `site_uuid`, `user_uuid`, `label`, `sip_username`) VALUES
  ('d-1', 'c-acme', 's-acme-1', NULL, 'Boardroom', '2010_p1');

INSERT INTO `tenant_acme`.`ring_groups` (`uuid`, `name`, `extension`) VALUES
  ('g-1', 'Support', '2001');
