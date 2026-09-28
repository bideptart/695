-- 101: bulk rate import, staged, with a dry-run diff (pack B7)
--
-- An upload never touches a rate card. It lands here, is compared against the
-- version in force, and a draft version is created only when somebody confirms
-- the diff they were shown. The staged rows are kept so the diff can be
-- re-read, and so a confirmation can be shown to have used the file it claims.

-- migrate:up

CREATE TABLE IF NOT EXISTS rate_import_batch (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  card_uuid VARCHAR(36) NOT NULL,
  base_version_uuid CHAR(36) NULL COMMENT 'what the diff was taken against, NULL when the card has no version yet',
  created_version_uuid CHAR(36) NULL COMMENT 'the draft this batch produced, once confirmed',
  filename VARCHAR(190) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status ENUM('staged','confirmed','discarded','failed') NOT NULL DEFAULT 'staged',
  total_rows INT NOT NULL DEFAULT 0,
  valid_rows INT NOT NULL DEFAULT 0,
  invalid_rows INT NOT NULL DEFAULT 0,
  duplicate_rows INT NOT NULL DEFAULT 0,
  bytes_read BIGINT NOT NULL DEFAULT 0,
  parse_ms INT NOT NULL DEFAULT 0,
  peak_heap_bytes BIGINT NULL COMMENT 'measured during the parse, so a large file cannot quietly grow the process',
  diff_summary LONGTEXT NULL COMMENT 'canonical JSON: counts, percentage bands, largest increases',
  failure_reason VARCHAR(255) NULL,
  uploaded_by VARCHAR(36) NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  confirmed_by VARCHAR(36) NULL,
  confirmed_at DATETIME(3) NULL,
  UNIQUE KEY uq_rib_uuid (uuid),
  KEY k_rib_card (card_uuid, uploaded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS rate_import_row (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  batch_uuid CHAR(36) NOT NULL,
  line_no INT NOT NULL,
  dialprefix VARCHAR(32) NULL,
  destination VARCHAR(100) NULL,
  country_prefix VARCHAR(16) NULL,
  alpha2code VARCHAR(10) NULL,
  dest_type VARCHAR(16) NULL,
  rate_micros BIGINT NULL,
  first_block_sec INT NULL,
  next_block_sec INT NULL,
  is_valid TINYINT(1) NOT NULL DEFAULT 1,
  error VARCHAR(200) NULL COMMENT 'why this line was refused, in words',
  KEY k_rir_batch (batch_uuid, is_valid),
  KEY k_rir_prefix (batch_uuid, dialprefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- migrate:down

DROP TABLE IF EXISTS rate_import_row;
DROP TABLE IF EXISTS rate_import_batch;
