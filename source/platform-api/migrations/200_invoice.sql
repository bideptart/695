-- migrate:up
-- PA-7 / pack E2. The invoice object the platform has never had.
-- Money is integer micros (millionths of one unit of `currency`), never a float.
-- Existing decimal columns in mycountrymobile_db are left exactly as they are.

-- A gapless number sequence per organisation. A number is allocated ONLY at
-- issue; a draft has none, and a void invoice keeps the number it was given.
CREATE TABLE invoice_number_sequence (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  organisation_uuid VARCHAR(64) NOT NULL COMMENT 'the organisation, PLATFORM, or CN:<organisation> for credit notes',
  prefix VARCHAR(16) NOT NULL DEFAULT 'INV',
  next_value BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_seq_org (organisation_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE invoice (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  invoice_number VARCHAR(40) NULL COMMENT 'NULL until issued, never reused, never removed',
  company_uuid CHAR(36) NOT NULL,
  organisation_uuid CHAR(36) NOT NULL COMMENT 'the numbering scope, PLATFORM when a company has no brand',
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  status ENUM('draft','issued','paid','partially_paid','void','uncollectible') NOT NULL DEFAULT 'draft',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  subtotal_micros BIGINT NOT NULL DEFAULT 0,
  tax_micros BIGINT NOT NULL DEFAULT 0,
  total_micros BIGINT NOT NULL DEFAULT 0,
  amount_due_micros BIGINT NOT NULL DEFAULT 0,
  paid_micros BIGINT NOT NULL DEFAULT 0,
  credited_micros BIGINT NOT NULL DEFAULT 0,
  tax_mode VARCHAR(24) NOT NULL DEFAULT 'not_configured' COMMENT 'recorded_rate | not_configured | external',
  tax_note VARCHAR(255) NULL COMMENT 'printed on the invoice, never a silent zero',
  tax_breakdown JSON NULL,
  rounding_note VARCHAR(255) NULL COMMENT 'how fractions were resolved, printed on the invoice',
  issued_at DATETIME NULL,
  due_at DATETIME NULL,
  voided_at DATETIME NULL,
  void_reason VARCHAR(500) NULL,
  void_approval_uuid CHAR(36) NULL,
  run_uuid CHAR(36) NULL COMMENT 'the invoice run that built this draft',
  created_by CHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_uuid (uuid),
  UNIQUE KEY uq_invoice_number (invoice_number),
  UNIQUE KEY uq_invoice_run_company (run_uuid, company_uuid),
  KEY ix_invoice_company (company_uuid, period_start),
  KEY ix_invoice_status (status, issued_at),
  KEY ix_invoice_period (period_start, period_end)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every line traces back to the row it was built from, so an invoice can be
-- re-derived and argued with. source_kind says which table source_ref names.
CREATE TABLE invoice_line (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  invoice_uuid CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  kind ENUM('subscription','usage','addon','did_rental','adjustment','credit') NOT NULL,
  description VARCHAR(255) NOT NULL,
  quantity DECIMAL(18,6) NOT NULL DEFAULT 1,
  unit VARCHAR(16) NOT NULL DEFAULT 'item',
  unit_price_micros BIGINT NOT NULL DEFAULT 0,
  amount_micros BIGINT NOT NULL DEFAULT 0,
  tax_rate_bp INT NOT NULL DEFAULT 0 COMMENT 'basis points: 2000 = 20.00 per cent',
  tax_micros BIGINT NOT NULL DEFAULT 0,
  source_kind VARCHAR(32) NOT NULL COMMENT 'plan | billings | usage_meter | did_numbers | company_addons | credit_note',
  source_ref VARCHAR(190) NOT NULL COMMENT 'the identifier inside source_kind',
  source_detail JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_line_uuid (uuid),
  UNIQUE KEY uq_invoice_line_no (invoice_uuid, line_no),
  KEY ix_invoice_line_source (source_kind, source_ref)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE invoice_line;
DROP TABLE invoice;
DROP TABLE invoice_number_sequence;
