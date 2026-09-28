-- 320 up: toll-fraud prevention and detection, spend caps (pack I1, C8)
--
-- Preventive half: a dated list of high-cost destinations, published here as
-- DATA. The switch lanes read it. Nothing in this migration changes the switch.
--
-- Detective half: rules evaluated on a tick over the money ledgers, raising
-- deduplicated alerts. Automatic restriction is per rule and ships OFF.

-- migrate:up

CREATE TABLE IF NOT EXISTS fraud_destination_list (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  prefix VARCHAR(12) NOT NULL COMMENT 'E.164 prefix without a plus sign',
  iso2 VARCHAR(4) NULL,
  label VARCHAR(80) NOT NULL DEFAULT '',
  risk VARCHAR(10) NOT NULL DEFAULT 'high' COMMENT 'high | blocked',
  block_new_companies TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'a new company starts blocked from this prefix',
  effective_from DATE NOT NULL,
  effective_to DATE NULL COMMENT 'NULL means still in force',
  note VARCHAR(255) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fdl (prefix, effective_from),
  KEY k_fdl_force (effective_to, prefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fraud_company_destination_exception (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  prefix VARCHAR(12) NOT NULL,
  allowed TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'the written request that lifts a default block',
  reason VARCHAR(255) NULL,
  granted_by CHAR(36) NULL,
  granted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NULL,
  UNIQUE KEY uq_fcde (company_uuid, prefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fraud_rule (
  rule_key VARCHAR(40) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  severity VARCHAR(10) NOT NULL DEFAULT 'high' COMMENT 'low | medium | high | critical',
  params LONGTEXT NULL COMMENT 'canonical JSON thresholds',
  dedupe_minutes INT NOT NULL DEFAULT 60,
  auto_restrict TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'ships OFF. When on, a fired alert asks PA-1 to RESTRICT',
  updated_by CHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fraud_alert (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  rule_key VARCHAR(40) NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  severity VARCHAR(10) NOT NULL DEFAULT 'high',
  status VARCHAR(14) NOT NULL DEFAULT 'open' COMMENT 'open | acknowledged | resolved',
  title VARCHAR(200) NOT NULL,
  detail LONGTEXT NULL COMMENT 'canonical JSON, including the figures that fired it and where they came from',
  dedupe_key VARCHAR(190) NOT NULL,
  occurrences INT NOT NULL DEFAULT 1,
  first_seen_at DATETIME(3) NOT NULL,
  last_seen_at DATETIME(3) NOT NULL,
  acknowledged_by CHAR(36) NULL,
  acknowledged_at DATETIME NULL,
  resolved_by CHAR(36) NULL,
  resolved_at DATETIME NULL,
  resolution VARCHAR(255) NULL,
  auto_action VARCHAR(24) NULL COMMENT 'restricted | restrict_failed | NULL when the rule flag was off',
  UNIQUE KEY uq_fa_dedupe (dedupe_key),
  KEY k_fa_open (status, severity, last_seen_at),
  KEY k_fa_company (company_uuid, last_seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fraud_alert_event (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  alert_uuid CHAR(36) NOT NULL,
  occurred_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  kind VARCHAR(24) NOT NULL COMMENT 'raised | repeated | acknowledged | resolved | auto_restricted',
  actor_uuid CHAR(36) NULL,
  detail LONGTEXT NULL,
  KEY k_fae_alert (alert_uuid, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS company_spend_cap (
  company_uuid VARCHAR(36) NOT NULL PRIMARY KEY,
  cap_micros BIGINT NOT NULL DEFAULT 0,
  cap_window VARCHAR(8) NOT NULL DEFAULT 'day' COMMENT 'day | month',
  alert_at_pct TINYINT NOT NULL DEFAULT 80,
  action VARCHAR(10) NOT NULL DEFAULT 'alert' COMMENT 'alert | restrict',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_by CHAR(36) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS fraud_run (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at DATETIME(3) NULL,
  window_from DATETIME NOT NULL,
  window_to DATETIME NOT NULL,
  rows_examined INT NOT NULL DEFAULT 0,
  alerts_raised INT NOT NULL DEFAULT 0,
  alerts_repeated INT NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'complete',
  source VARCHAR(64) NOT NULL DEFAULT 'usage_meter',
  error VARCHAR(500) NULL,
  KEY k_fr_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4

-- migrate:down

DROP TABLE IF EXISTS fraud_run;
DROP TABLE IF EXISTS company_spend_cap;
DROP TABLE IF EXISTS fraud_alert_event;
DROP TABLE IF EXISTS fraud_alert;
DROP TABLE IF EXISTS fraud_rule;
DROP TABLE IF EXISTS fraud_company_destination_exception;
DROP TABLE IF EXISTS fraud_destination_list;
