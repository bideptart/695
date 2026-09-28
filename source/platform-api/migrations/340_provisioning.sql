-- 340 up: the provisioning state machine and the read-only tenant observer
-- (pack A4, A6, W3.3 state machine only)
--
-- The live sign-up path is NOT changed by this lane and is not deployed from
-- here. provisioning_job exists so a future sign-up can record which step it
-- reached. The handlers that touch MySQL DDL ship disabled.
--
-- tenant_observation is the part that answers the pack question nobody could
-- answer: for each of the tenant databases, is it healthy, half-built, or the
-- leftovers of a deleted company. It is produced by SELECTs on
-- information_schema and reads no customer row.

-- migrate:up

CREATE TABLE IF NOT EXISTS provisioning_job (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  company_uuid VARCHAR(36) NULL COMMENT 'NULL until the company row step completes',
  company_name VARCHAR(190) NOT NULL DEFAULT '',
  request LONGTEXT NULL COMMENT 'canonical JSON of what was asked for',
  status VARCHAR(14) NOT NULL DEFAULT 'pending'
    COMMENT 'pending | running | failed | complete | rolled_back | disabled',
  current_step VARCHAR(40) NULL,
  attempt INT NOT NULL DEFAULT 0,
  executor VARCHAR(16) NOT NULL DEFAULT 'disabled' COMMENT 'disabled | test | live',
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME(3) NULL,
  finished_at DATETIME(3) NULL,
  duration_ms INT NULL,
  error VARCHAR(500) NULL,
  KEY k_pj_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS provisioning_step (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_uuid CHAR(36) NOT NULL,
  seq INT NOT NULL,
  step_key VARCHAR(40) NOT NULL,
  status VARCHAR(14) NOT NULL DEFAULT 'pending'
    COMMENT 'pending | running | complete | failed | skipped | compensated',
  attempt INT NOT NULL DEFAULT 0,
  started_at DATETIME(3) NULL,
  finished_at DATETIME(3) NULL,
  duration_ms INT NULL,
  detail LONGTEXT NULL COMMENT 'canonical JSON of what the step produced',
  error VARCHAR(500) NULL,
  compensated_at DATETIME(3) NULL,
  UNIQUE KEY uq_ps (job_uuid, seq),
  KEY k_ps_job (job_uuid, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tenant_observation_run (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  host VARCHAR(64) NOT NULL COMMENT 'the host the figures were measured on',
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  companies_total INT NOT NULL DEFAULT 0,
  companies_live INT NOT NULL DEFAULT 0,
  databases_seen INT NOT NULL DEFAULT 0,
  healthy INT NOT NULL DEFAULT 0,
  half_built INT NOT NULL DEFAULT 0,
  orphan INT NOT NULL DEFAULT 0,
  missing_database INT NOT NULL DEFAULT 0,
  unreferenced INT NOT NULL DEFAULT 0,
  manifest_version VARCHAR(24) NOT NULL DEFAULT '',
  status VARCHAR(12) NOT NULL DEFAULT 'complete',
  error VARCHAR(500) NULL,
  KEY k_tor_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tenant_observation (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_uuid CHAR(36) NOT NULL,
  db_name VARCHAR(64) NOT NULL,
  company_uuid VARCHAR(36) NULL,
  company_name VARCHAR(190) NULL,
  company_deleted TINYINT(1) NOT NULL DEFAULT 0,
  classification VARCHAR(20) NOT NULL
    COMMENT 'healthy | half_built | orphan | missing_database | unreferenced',
  table_count INT NOT NULL DEFAULT 0,
  missing_tables LONGTEXT NULL COMMENT 'canonical JSON array',
  missing_columns LONGTEXT NULL COMMENT 'canonical JSON array of table.column',
  narrow_columns LONGTEXT NULL COMMENT 'canonical JSON array of columns narrower than the ingest needs',
  missing_migration VARCHAR(190) NULL COMMENT 'the earliest tenant migration whose result is absent',
  observed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_to (run_uuid, db_name),
  KEY k_to_class (run_uuid, classification)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4

-- migrate:down

DROP TABLE IF EXISTS tenant_observation;
DROP TABLE IF EXISTS tenant_observation_run;
DROP TABLE IF EXISTS provisioning_step;
DROP TABLE IF EXISTS provisioning_job;
