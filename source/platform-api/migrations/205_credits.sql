-- migrate:up
-- PA-7 / pack E5. An issued invoice is never edited and never deleted. A
-- correction is a credit note, which is its own document with its own number.

CREATE TABLE credit_note (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  credit_number VARCHAR(40) NULL COMMENT 'NULL until issued, from the same per-organisation sequence',
  company_uuid CHAR(36) NOT NULL,
  organisation_uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NULL COMMENT 'NULL when the credit goes to the wallet',
  destination ENUM('invoice','wallet') NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  subtotal_micros BIGINT NOT NULL DEFAULT 0,
  tax_micros BIGINT NOT NULL DEFAULT 0,
  total_micros BIGINT NOT NULL DEFAULT 0,
  status ENUM('draft','issued','void') NOT NULL DEFAULT 'draft',
  reason VARCHAR(500) NOT NULL,
  approval_uuid CHAR(36) NULL COMMENT 'set when the amount needed a second approver',
  two_person TINYINT(1) NOT NULL DEFAULT 0,
  wallet_idempotency_key VARCHAR(120) NULL,
  issued_by CHAR(36) NULL,
  issued_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_credit_note_uuid (uuid),
  UNIQUE KEY uq_credit_number (credit_number),
  KEY ix_credit_company (company_uuid, created_at),
  KEY ix_credit_invoice (invoice_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE credit_note_line (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  credit_note_uuid CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  description VARCHAR(255) NOT NULL,
  amount_micros BIGINT NOT NULL DEFAULT 0,
  tax_micros BIGINT NOT NULL DEFAULT 0,
  source_invoice_line_uuid CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_credit_line_uuid (uuid),
  UNIQUE KEY uq_credit_line_no (credit_note_uuid, line_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A refund leaves the building through a payment provider. In this lane the
-- only provider that runs is the deterministic fake.
CREATE TABLE refund_request (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NULL,
  payment_attempt_uuid CHAR(36) NULL,
  amount_micros BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status ENUM('requested','approved','rejected','succeeded','failed') NOT NULL DEFAULT 'requested',
  provider VARCHAR(32) NOT NULL DEFAULT 'fake',
  provider_ref VARCHAR(190) NULL,
  idempotency_key VARCHAR(120) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  failure_code VARCHAR(64) NULL,
  requested_by CHAR(36) NULL,
  decided_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_refund_uuid (uuid),
  UNIQUE KEY uq_refund_idempotency (idempotency_key),
  KEY ix_refund_company (company_uuid, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE invoice_write_off (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NOT NULL,
  company_uuid CHAR(36) NOT NULL,
  amount_micros BIGINT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  reason VARCHAR(500) NOT NULL,
  approval_uuid CHAR(36) NULL,
  journal_uuid CHAR(36) NULL,
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_write_off_uuid (uuid),
  UNIQUE KEY uq_write_off_invoice (invoice_uuid),
  KEY ix_write_off_company (company_uuid, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE invoice_write_off;
DROP TABLE refund_request;
DROP TABLE credit_note_line;
DROP TABLE credit_note;
