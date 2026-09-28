-- 400: why a company is not ACTIVE, one row per reason (contract 3.5, amended).
--
-- companies.service_status is one column with one value. Two things write it:
-- the dunning ladder and the fraud engine. With one column they fight. A
-- customer restricted for suspected toll fraud, who then pays their overdue
-- invoice, had the fraud restriction lifted by the dunning reversal — because
-- the reversal only ever asked "is the column still what I set it to", and
-- RESTRICTED looks the same whoever wrote it.
--
-- So the REASONS are held here, one row per source, and the column becomes
-- derived: the most severe hold still standing, or ACTIVE when there are none.
-- Releasing one hold re-evaluates; it does not set ACTIVE.
--
-- The column itself does not change shape. The switch keeps reading exactly
-- what contract 3.5 says it reads, and this table is the platform's record of
-- why it says that. Reversible: dropping this table leaves the column at
-- whatever it last held, which is the value the old code would have left.
--
-- `held` is a generated column that is 1 while the hold stands and NULL once it
-- is released. MySQL allows duplicate NULLs in a UNIQUE key, so this is how
-- "at most one active hold per source, any number of released ones" is said.

-- migrate:up

CREATE TABLE IF NOT EXISTS company_service_hold (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  source ENUM('dunning','fraud','spend_cap','manual','compliance') NOT NULL,
  status ENUM('RESTRICTED','SUSPENDED','CANCELLED') NOT NULL,
  reason VARCHAR(255) NULL,
  ref_type VARCHAR(32) NULL COMMENT 'invoice | fraud_alert | approval | NULL',
  ref_id VARCHAR(190) NULL COMMENT 'not always a uuid: the fraud engine names its dedupe key',
  placed_by VARCHAR(36) NULL COMMENT 'admin_user.uuid, or NULL for a job',
  placed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  released_by VARCHAR(36) NULL,
  released_at DATETIME(3) NULL,
  release_reason VARCHAR(255) NULL,
  held TINYINT GENERATED ALWAYS AS (CASE WHEN released_at IS NULL THEN 1 ELSE NULL END) STORED,
  UNIQUE KEY uq_csh_uuid (uuid),
  UNIQUE KEY uq_csh_active (company_uuid, source, held),
  KEY k_csh_company (company_uuid, released_at),
  KEY k_csh_source (source, released_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- migrate:down

DROP TABLE IF EXISTS company_service_hold;
