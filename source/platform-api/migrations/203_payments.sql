-- migrate:up
-- PA-7 / pack E3 and defect D-4. Auto-recharge fired three times in nine
-- minutes for one company because nothing keyed the attempt. Here the key is
-- UNIQUE, so a replay finds the first attempt and returns it.

CREATE TABLE payment_attempt (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NULL,
  legacy_billing_uuid CHAR(36) NULL COMMENT 'the billings row this retries, when it came from there',
  amount_micros BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  provider VARCHAR(32) NOT NULL DEFAULT 'fake',
  provider_ref VARCHAR(190) NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  status ENUM('pending','succeeded','failed','cancelled') NOT NULL DEFAULT 'pending',
  failure_code VARCHAR(64) NULL,
  failure_category ENUM('card_declined','insufficient_funds','expired_card','authentication_required','processing_error','configuration','unknown') NULL,
  attempt_no INT NOT NULL DEFAULT 1,
  retry_of CHAR(36) NULL,
  requested_by CHAR(36) NULL,
  result_detail JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_attempt_uuid (uuid),
  UNIQUE KEY uq_payment_idempotency (idempotency_key),
  KEY ix_payment_company (company_uuid, created_at),
  KEY ix_payment_invoice (invoice_uuid),
  KEY ix_payment_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The live webhook stays in default-api. This service only reads what that
-- webhook already wrote and reports what disagrees. Dry run is the default.
CREATE TABLE payment_reconcile_run (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  source ENUM('billings','payment_webhooks') NOT NULL,
  dry_run TINYINT(1) NOT NULL DEFAULT 1,
  window_from DATETIME NOT NULL,
  window_to DATETIME NOT NULL,
  rows_read INT NOT NULL DEFAULT 0,
  rows_matched INT NOT NULL DEFAULT 0,
  rows_unmatched INT NOT NULL DEFAULT 0,
  rows_applied INT NOT NULL DEFAULT 0,
  report JSON NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reconcile_run_uuid (uuid),
  KEY ix_reconcile_window (source, window_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE payment_reconcile_run;
DROP TABLE payment_attempt;
