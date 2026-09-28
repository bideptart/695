-- 310 up: saved views, scheduled report definitions and the render outbox (pack G4, G5)
--
-- Nothing here sends mail. A scheduled report renders into report_outbox and
-- stops. delivered_at stays NULL until somebody builds delivery, deliberately.

-- migrate:up

CREATE TABLE IF NOT EXISTS report_saved_view (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  admin_uuid CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  report_key VARCHAR(48) NOT NULL,
  params LONGTEXT NULL COMMENT 'canonical JSON',
  shared TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 means every admin who holds report.view may read it',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rsv (admin_uuid, name),
  KEY k_rsv_shared (shared, report_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS report_schedule (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  report_key VARCHAR(48) NOT NULL,
  params LONGTEXT NULL COMMENT 'canonical JSON',
  cadence VARCHAR(10) NOT NULL DEFAULT 'daily' COMMENT 'daily | weekly | monthly',
  hour_utc TINYINT NOT NULL DEFAULT 6,
  day_of_week TINYINT NULL COMMENT '1 Monday to 7 Sunday, weekly only',
  day_of_month TINYINT NULL COMMENT 'monthly only',
  format VARCHAR(8) NOT NULL DEFAULT 'csv' COMMENT 'csv | json',
  recipients LONGTEXT NULL COMMENT 'recorded, never contacted by this service',
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  last_run_at DATETIME NULL,
  next_run_at DATETIME NULL,
  KEY k_rs_due (enabled, next_run_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS report_outbox (
  uuid CHAR(36) NOT NULL PRIMARY KEY,
  schedule_uuid CHAR(36) NULL,
  report_key VARCHAR(48) NOT NULL,
  format VARCHAR(8) NOT NULL DEFAULT 'csv',
  rendered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  data_as_of DATETIME(3) NULL,
  row_count INT NOT NULL DEFAULT 0,
  body MEDIUMTEXT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'rendered' COMMENT 'rendered | failed',
  error VARCHAR(500) NULL,
  delivered_at DATETIME NULL COMMENT 'always NULL. Nothing in this service delivers anything',
  KEY k_ro_schedule (schedule_uuid, rendered_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4

-- migrate:down

DROP TABLE IF EXISTS report_outbox;
DROP TABLE IF EXISTS report_schedule;
DROP TABLE IF EXISTS report_saved_view;
