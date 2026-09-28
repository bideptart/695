-- 300 up: the fact tables and the collector's own bookkeeping (pack W4.3, G2, G6)
--
-- Serving endpoints read ONLY these tables. Nothing on a serving path opens a
-- tenant database. The collector is the one thing that does, and it records
-- every step it took here so a half-finished run can be resumed rather than
-- repeated.
--
-- Every fact row names where the figure came from, in `source`. A figure with
-- no source is a figure nobody can defend.

-- migrate:up

CREATE TABLE IF NOT EXISTS fact_daily_company_usage (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  day DATE NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  db_name VARCHAR(64) NOT NULL DEFAULT '',
  service VARCHAR(8) NOT NULL DEFAULT 'CALL' COMMENT 'CALL | SMS | MMS | FAX | AI',
  direction VARCHAR(10) NOT NULL DEFAULT '' COMMENT 'Outbound | Inbound | empty when the source does not say',
  klass VARCHAR(14) NOT NULL DEFAULT '' COMMENT 'DOMESTIC | INTERNATIONAL | INTERNAL | CAMPAIGN | empty',
  calls INT NOT NULL DEFAULT 0,
  answered INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0,
  minutes DECIMAL(14,2) NOT NULL DEFAULT 0,
  units DECIMAL(14,2) NOT NULL DEFAULT 0 COMMENT 'segments for SMS/MMS, pages for fax, sessions for AI',
  unit_kind VARCHAR(8) NOT NULL DEFAULT 'MINUTE',
  ai_sessions INT NOT NULL DEFAULT 0,
  ai_tokens BIGINT NOT NULL DEFAULT 0,
  would_charge_micros BIGINT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  source VARCHAR(32) NOT NULL COMMENT 'usage_meter | tenant_call_history | mongo_ai',
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fdcu (day, company_uuid, service, direction, klass, source),
  KEY k_fdcu_day (day),
  KEY k_fdcu_company (company_uuid, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fact_daily_company_revenue (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  day DATE NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  revenue_micros BIGINT NOT NULL DEFAULT 0,
  invoiced_micros BIGINT NOT NULL DEFAULT 0,
  paid_micros BIGINT NOT NULL DEFAULT 0,
  credited_micros BIGINT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  source VARCHAR(32) NOT NULL COMMENT 'the ledger table this was summed from',
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fdcr (day, company_uuid, source),
  KEY k_fdcr_day (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fact_daily_company_cost (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  day DATE NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  cost_micros BIGINT NOT NULL DEFAULT 0,
  cost_type VARCHAR(20) NOT NULL DEFAULT 'carrier_call',
  vendor VARCHAR(36) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  source VARCHAR(32) NOT NULL,
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fdcc (day, company_uuid, cost_type, source),
  KEY k_fdcc_day (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fact_daily_platform_summary (
  day DATE NOT NULL PRIMARY KEY,
  companies_total INT NOT NULL DEFAULT 0,
  companies_live INT NOT NULL DEFAULT 0,
  companies_by_state LONGTEXT NULL COMMENT 'canonical JSON, service_status to count',
  calls INT NOT NULL DEFAULT 0,
  answered INT NOT NULL DEFAULT 0,
  failed INT NOT NULL DEFAULT 0,
  minutes DECIMAL(16,2) NOT NULL DEFAULT 0,
  messages INT NOT NULL DEFAULT 0,
  ai_sessions INT NOT NULL DEFAULT 0,
  ai_tokens BIGINT NOT NULL DEFAULT 0,
  would_charge_micros BIGINT NOT NULL DEFAULT 0,
  revenue_micros BIGINT NULL COMMENT 'NULL means no revenue ledger existed when this ran',
  cost_micros BIGINT NULL COMMENT 'NULL means no cost ledger existed when this ran',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  source VARCHAR(64) NOT NULL,
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fact_daily_carrier_quality (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  day DATE NOT NULL,
  provider_uuid VARCHAR(36) NOT NULL DEFAULT '' COMMENT 'empty when the host resolved to no single provider',
  carrier_label VARCHAR(40) NOT NULL DEFAULT '',
  direction VARCHAR(10) NOT NULL DEFAULT '',
  attempts INT NOT NULL DEFAULT 0,
  answered INT NOT NULL DEFAULT 0,
  asr_pct DECIMAL(5,2) NULL COMMENT 'answered / attempts',
  acd_seconds DECIMAL(10,2) NULL COMMENT 'average conversation duration of answered calls',
  pdd_ms DECIMAL(10,2) NULL COMMENT 'NULL when no progress timestamp exists to derive it from',
  pdd_source VARCHAR(32) NULL,
  mos DECIMAL(3,2) NULL COMMENT 'NULL when no real measurement exists. Never zero as a stand-in',
  mos_source VARCHAR(32) NULL,
  mos_samples INT NOT NULL DEFAULT 0,
  source VARCHAR(64) NOT NULL,
  computed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fdcq (day, provider_uuid, carrier_label, direction),
  KEY k_fdcq_day (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rollup_run (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  kind VARCHAR(24) NOT NULL COMMENT 'daily | backfill | carrier_quality',
  day_from DATE NOT NULL,
  day_to DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running' COMMENT 'running | complete | failed | stopped',
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  tenants_total INT NOT NULL DEFAULT 0,
  tenants_done INT NOT NULL DEFAULT 0,
  tenants_failed INT NOT NULL DEFAULT 0,
  tenants_skipped INT NOT NULL DEFAULT 0,
  peak_tenant_connections INT NOT NULL DEFAULT 0,
  connection_ceiling INT NOT NULL DEFAULT 2,
  backoff_events INT NOT NULL DEFAULT 0,
  rows_written INT NOT NULL DEFAULT 0,
  requested_by VARCHAR(36) NULL,
  error VARCHAR(500) NULL,
  KEY k_rr_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rollup_tenant_step (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_uuid CHAR(36) NOT NULL,
  db_name VARCHAR(64) NOT NULL,
  company_uuid VARCHAR(36) NULL,
  step VARCHAR(32) NOT NULL COMMENT 'call_history | carrier_quality',
  status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending | running | complete | failed | skipped | budget_exceeded',
  attempt INT NOT NULL DEFAULT 0,
  watermark_before VARCHAR(64) NULL,
  watermark_after VARCHAR(64) NULL,
  rows_read INT NOT NULL DEFAULT 0,
  duration_ms INT NOT NULL DEFAULT 0,
  error VARCHAR(500) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rts (run_uuid, db_name, step),
  KEY k_rts_status (run_uuid, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rollup_watermark (
  scope VARCHAR(32) NOT NULL COMMENT 'tenant_call_history | usage_meter | mongo_ai',
  scope_key VARCHAR(80) NOT NULL COMMENT 'the tenant db name, or a single ledger name',
  watermark_value VARCHAR(64) NOT NULL DEFAULT '0',
  watermark_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (scope, scope_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rollup_control (
  id TINYINT NOT NULL PRIMARY KEY DEFAULT 1,
  kill_switch TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 stops the collector before its next tenant',
  connection_ceiling INT NOT NULL DEFAULT 2,
  per_tenant_budget_ms INT NOT NULL DEFAULT 5000,
  threads_connected_ceiling INT NOT NULL DEFAULT 120,
  updated_by VARCHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO rollup_control (id, kill_switch) VALUES (1, 0)

-- migrate:down

DROP TABLE IF EXISTS rollup_control;
DROP TABLE IF EXISTS rollup_watermark;
DROP TABLE IF EXISTS rollup_tenant_step;
DROP TABLE IF EXISTS rollup_run;
DROP TABLE IF EXISTS fact_daily_carrier_quality;
DROP TABLE IF EXISTS fact_daily_platform_summary;
DROP TABLE IF EXISTS fact_daily_company_cost;
DROP TABLE IF EXISTS fact_daily_company_revenue;
DROP TABLE IF EXISTS fact_daily_company_usage;
