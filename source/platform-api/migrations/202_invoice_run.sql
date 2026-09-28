-- migrate:up
-- PA-7 / pack L4 and F1. Month end is the peak nobody tests, and the stress
-- scenario is "kill it mid-run". A run is keyed by period and carries one row
-- per company, so a resume knows exactly which companies were finished.

CREATE TABLE invoice_run (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  status ENUM('pending','running','complete','failed') NOT NULL DEFAULT 'pending',
  concurrency INT NOT NULL DEFAULT 4,
  company_total INT NOT NULL DEFAULT 0,
  company_built INT NOT NULL DEFAULT 0,
  company_skipped INT NOT NULL DEFAULT 0,
  company_failed INT NOT NULL DEFAULT 0,
  requested_by CHAR(36) NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  note VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_run_uuid (uuid),
  UNIQUE KEY uq_invoice_run_period (period_start, period_end),
  KEY ix_invoice_run_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Per-company step state. 'building' is a progress marker only: the invoice and
-- the move to 'built' are written in one transaction, so a kill can never leave
-- an invoice behind a state that says it was not built.
CREATE TABLE invoice_run_company (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  state ENUM('pending','building','built','skipped','failed') NOT NULL DEFAULT 'pending',
  invoice_uuid CHAR(36) NULL,
  attempt INT NOT NULL DEFAULT 0,
  skip_reason VARCHAR(255) NULL,
  error VARCHAR(500) NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_run_company (run_uuid, company_uuid),
  KEY ix_run_company_state (run_uuid, state)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE invoice_run_company;
DROP TABLE invoice_run;
