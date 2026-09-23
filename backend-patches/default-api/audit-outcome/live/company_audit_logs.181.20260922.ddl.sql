-- company_audit_logs as it stands on 181 (104.194.8.181, `ssh mcm-api-new`),
-- read READ-ONLY with SHOW CREATE TABLE on 22 September 2026 at 10:0x UTC,
-- after Step 0.1 of the Stage 1 deploy had added `outcome` and `status_code`.
-- MySQL 8.4.11, innodb_default_row_format=dynamic, schema mycountrymobile_db.
-- Nothing was written on that host. This file is the rehearsal's input:
-- tests/entity-uuid-width.test.cjs creates exactly this table in a MySQL 8.4
-- container and runs the migration against it.
--
-- `entity_uuid` is varchar(36) here, and MEDIA_RULES puts a recording FILE
-- NAME in it - `entity: (r) => r.params?.file_name`, dist/middlewares/
-- AuditTrail.js:260 on 181. Every recordings.play insert therefore throws
-- "Data too long for column 'entity_uuid'". 39 caught failures in
-- /root/.pm2/logs/default-api-error-23.log as of this read, against a positive
-- control of 365,219 lines matching `companyPolicy:` over the same file.
--
-- Widened by migrations/20260922093000-company-audit-logs-entity-uuid-width.js.
CREATE TABLE `company_audit_logs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `company_uuid` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `actor_uuid` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actor_role` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `acting_for_uuid` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `action` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity_type` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `entity_uuid` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `summary` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `changes` text COLLATE utf8mb4_unicode_ci,
  `client_ip` varchar(45) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outcome` varchar(12) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'succeeded',
  `status_code` smallint unsigned DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_audit_logs_uuid` (`uuid`),
  KEY `company_audit_logs_company_time` (`company_uuid`,`created_at`),
  KEY `company_audit_logs_entity` (`company_uuid`,`entity_type`,`entity_uuid`),
  KEY `company_audit_logs_actor` (`company_uuid`,`actor_uuid`),
  KEY `company_audit_logs_company_outcome_time` (`company_uuid`,`outcome`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=753 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
