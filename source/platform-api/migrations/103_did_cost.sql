-- 103: what a number actually costs us, per country and type (pack D3)
--
-- did_countries_package_cost holds 56 countries of placeholders - local 1,
-- mobile 0, tollfree 1 - while the Number Stock screen prints "$39.90 per
-- month, before margin" on top of them. That table keeps its job (it is what
-- the ordering screens read). This one is the COST side, it is dated, and
-- every row says out loud whether it is a real figure or an inherited
-- placeholder, so a console can label it and nobody mistakes 1 for a price.

-- migrate:up

CREATE TABLE IF NOT EXISTS did_cost (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  country_iso2 VARCHAR(10) NOT NULL,
  country_name VARCHAR(60) NULL,
  dial_code VARCHAR(8) NULL,
  did_type ENUM('LOCAL','MOBILE','TOLLFREE','NATIONAL') NOT NULL,
  monthly_cost_micros BIGINT NOT NULL DEFAULT 0,
  setup_cost_micros BIGINT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  is_placeholder TINYINT(1) NOT NULL DEFAULT 0
    COMMENT '1 = inherited from did_countries_package_cost and not a real vendor price. Surfaced in the API.',
  source VARCHAR(40) NOT NULL DEFAULT 'manual'
    COMMENT 'manual | did_countries_package_cost | vendor_invoice',
  note VARCHAR(255) NULL,
  created_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_did_cost_uuid (uuid),
  UNIQUE KEY uq_did_cost_dated (country_iso2, did_type, effective_from),
  KEY k_did_cost_in_force (country_iso2, did_type, effective_from)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- migrate:down

DROP TABLE IF EXISTS did_cost;
