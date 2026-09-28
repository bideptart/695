-- 330 up: recording access, retention, legal hold, registries, data-subject requests
-- (pack I4, I5, I6, S7)
--
-- recording_access_log is append-only and is written for a refusal as well as
-- for an allow. The media path is elsewhere: this service decides and records,
-- it does not serve audio.
--
-- Erasure is DRY RUN ONLY. There is no code path here that deletes a customer
-- row, and dsr_request.executed_at is always NULL.

-- migrate:up

CREATE TABLE IF NOT EXISTS recording_access_log (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  admin_uuid CHAR(36) NULL,
  admin_email VARCHAR(190) NULL,
  company_uuid VARCHAR(36) NULL COMMENT 'the company that owns the recording',
  requested_company_uuid VARCHAR(36) NULL COMMENT 'the company the caller claimed',
  tenant_db VARCHAR(64) NULL,
  recording_ref VARCHAR(190) NOT NULL,
  purpose VARCHAR(120) NULL,
  decision VARCHAR(8) NOT NULL COMMENT 'allow | deny',
  reason VARCHAR(64) NOT NULL,
  ip VARCHAR(64) NULL,
  request_id CHAR(36) NULL,
  UNIQUE KEY uq_ral_uuid (uuid),
  KEY k_ral_company (company_uuid, occurred_at),
  KEY k_ral_admin (admin_uuid, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS retention_policy (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  scope VARCHAR(10) NOT NULL DEFAULT 'platform' COMMENT 'platform | company',
  company_uuid VARCHAR(36) NULL,
  data_kind VARCHAR(20) NOT NULL COMMENT 'recording | call_record | message | audit | voicemail',
  retain_days INT NOT NULL,
  action VARCHAR(12) NOT NULL DEFAULT 'delete' COMMENT 'delete | anonymise',
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  note VARCHAR(255) NULL,
  updated_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rp (scope, company_uuid, data_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS legal_hold (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  subject_ref VARCHAR(190) NULL COMMENT 'NULL means the whole company is held',
  matter_ref VARCHAR(80) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  placed_by CHAR(36) NULL,
  placed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lifted_by CHAR(36) NULL,
  lifted_at DATETIME NULL,
  lift_reason VARCHAR(500) NULL,
  KEY k_lh_live (company_uuid, lifted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS registry_record (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(20) NOT NULL COMMENT '10dlc_brand | 10dlc_campaign | stir_shaken | number',
  company_uuid VARCHAR(36) NOT NULL,
  external_ref VARCHAR(120) NOT NULL COMMENT 'the identifier the registry gave us',
  parent_ref VARCHAR(120) NULL COMMENT 'a campaign names its brand here',
  status VARCHAR(20) NOT NULL DEFAULT 'recorded' COMMENT 'recorded | submitted | approved | rejected | expired',
  attestation VARCHAR(2) NULL COMMENT 'A | B | C, STIR/SHAKEN only',
  detail LONGTEXT NULL COMMENT 'canonical JSON',
  source VARCHAR(10) NOT NULL DEFAULT 'manual' COMMENT 'manual | import',
  submitted_at DATETIME NULL,
  decided_at DATETIME NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rr (kind, external_ref),
  KEY k_rr_company (company_uuid, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dsr_request (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(8) NOT NULL COMMENT 'export | erasure',
  company_uuid VARCHAR(36) NOT NULL,
  subject_kind VARCHAR(20) NOT NULL DEFAULT 'person' COMMENT 'person | number | email',
  subject_ref VARCHAR(190) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'received'
    COMMENT 'received | manifest_ready | awaiting_approval | dry_run_complete | closed | rejected | blocked_by_legal_hold',
  requested_by CHAR(36) NULL,
  requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approval_uuid CHAR(36) NULL,
  second_approver CHAR(36) NULL,
  dry_run TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'always 1. No execution path exists',
  executed_at DATETIME NULL COMMENT 'always NULL',
  closed_at DATETIME NULL,
  note VARCHAR(500) NULL,
  KEY k_dsr_company (company_uuid, kind, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dsr_manifest_entry (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_uuid CHAR(36) NOT NULL,
  source VARCHAR(40) NOT NULL COMMENT 'main_db | tenant_db | mongo | object_store | absent',
  location VARCHAR(190) NOT NULL COMMENT 'schema and table, or collection',
  row_estimate INT NOT NULL DEFAULT 0,
  personal_data TINYINT(1) NOT NULL DEFAULT 1,
  readable TINYINT(1) NOT NULL DEFAULT 1 COMMENT '0 when this service could not read the source and says so',
  note VARCHAR(255) NULL,
  KEY k_dme_request (request_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4

-- migrate:down

DROP TABLE IF EXISTS dsr_manifest_entry;
DROP TABLE IF EXISTS dsr_request;
DROP TABLE IF EXISTS registry_record;
DROP TABLE IF EXISTS legal_hold;
DROP TABLE IF EXISTS retention_policy;
DROP TABLE IF EXISTS recording_access_log;
