-- 105: subscriptions and their change log (pack B2, W3.2)
--
-- Today a company's whole "subscription" is companies.plan_uuid: one column,
-- no history, no period, no seat count, and no record of who moved it. This is
-- the object, and subscription_change is the answer to "who put them on that,
-- and who agreed to it".
--
-- One row per company, matching what the column can express today, so the two
-- can be kept in step exactly (see HANDOVER-PA6.md, "the legacy row").

-- migrate:up

CREATE TABLE IF NOT EXISTS subscription (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  plan_version_uuid CHAR(36) NOT NULL,
  status ENUM('trialing','active','suspended','cancelled') NOT NULL DEFAULT 'active',
  started_at DATETIME NULL,
  current_period_start DATETIME NULL,
  current_period_end DATETIME NULL,
  seats INT NOT NULL DEFAULT 1,
  source VARCHAR(32) NOT NULL DEFAULT 'manual' COMMENT 'manual | snapshot | migration',
  created_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sub_uuid (uuid),
  UNIQUE KEY uq_sub_company (company_uuid),
  KEY k_sub_version (plan_version_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_change (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  subscription_uuid CHAR(36) NULL,
  company_uuid VARCHAR(36) NOT NULL,
  from_plan_version_uuid CHAR(36) NULL,
  to_plan_version_uuid CHAR(36) NOT NULL,
  from_price_micros BIGINT NULL,
  to_price_micros BIGINT NULL,
  price_change_micros BIGINT NULL COMMENT 'positive means the customer pays more',
  changed_by VARCHAR(36) NULL,
  approved_by VARCHAR(36) NULL COMMENT 'the second person, required when the price rises',
  approval_uuid CHAR(36) NULL,
  reason VARCHAR(255) NULL,
  effective_at DATETIME NULL,
  batch_uuid CHAR(36) NULL COMMENT 'groups one run of the migration tool',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sc_uuid (uuid),
  KEY k_sc_company (company_uuid, created_at),
  KEY k_sc_batch (batch_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- migrate:down

DROP TABLE IF EXISTS subscription_change;
DROP TABLE IF EXISTS subscription;
