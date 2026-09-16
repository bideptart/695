-- usage-meter (report mode): the plan's international landline pool, and the ledger.
-- Guarded so it can run twice. Single quotes only (this server runs ANSI_QUOTES).

-- 1. The pool lives on the plan: how many landline minutes a month (per seat) and to which countries.
SET @have := (SELECT COUNT(*) FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plans' AND COLUMN_NAME = 'intl_pool_minutes');
SET @ddl := IF(@have = 0,
  'ALTER TABLE plans ADD COLUMN intl_pool_minutes INT NULL DEFAULT NULL AFTER free_calls, ADD COLUMN intl_pool_countries JSON NULL DEFAULT NULL AFTER intl_pool_minutes',
  'SELECT ''intl_pool columns already present'' AS note');
PREPARE ddl FROM @ddl; EXECUTE ddl; DEALLOCATE PREPARE ddl;

-- 2. The owner's 20 countries, landline only, on every plan that includes a Business phone
--    Standard seat or above: Standard, Pro, and the three Contact centre tiers. 2,000 a seat.
UPDATE plans
SET intl_pool_minutes = 2000,
    intl_pool_countries = JSON_ARRAY('GB','IE','FR','DE','NL','BE','LU','ES','PT','IT','AT','CH','DK','SE','NO','FI','IS','GR','PL','CZ')
WHERE status = 'A' AND show_on_pricing = 1
  AND ((product_line = 'BUSINESS' AND tier IN ('Standard','Pro')) OR product_line = 'SUPPORT')
  AND intl_pool_minutes IS NULL;

-- 2b. One-time repair. 12 of 67 companies (created 7-29 Aug, before the allowance was copied
--     at sign-up) carry call_duration = 0 while their plan says unlimited. The meter reads the
--     company record, so on the first dry run their domestic minutes showed as chargeable.
--     Give them what their plan grants. Companies already holding an allowance are untouched.
UPDATE companies c
JOIN plans p ON p.uuid = c.plan_uuid
SET c.call_duration = p.free_calls
WHERE COALESCE(c.call_duration, 0) = 0 AND COALESCE(p.free_calls, 0) > 0 AND c.deleted_at IS NULL;

-- 3. The ledger. Created by the meter itself too (CREATE TABLE IF NOT EXISTS); here so the
--    schema is reviewable before the first run.
CREATE TABLE IF NOT EXISTS usage_meter (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  xml_cdr_uuid VARCHAR(36) NULL,
  company_uuid VARCHAR(36) NULL,
  plan_uuid VARCHAR(36) NULL,
  start_stamp DATETIME NULL,
  direction VARCHAR(10) NULL,
  destination VARCHAR(32) NULL,
  iso2 VARCHAR(4) NULL,
  dest_type VARCHAR(10) NULL,
  klass VARCHAR(14) NOT NULL,
  billsec INT NOT NULL DEFAULT 0,
  billed_sec INT NOT NULL DEFAULT 0,
  minutes DECIMAL(10,2) NOT NULL DEFAULT 0,
  rate DECIMAL(10,4) NULL,
  covered_min DECIMAL(10,2) NOT NULL DEFAULT 0,
  would_charge DECIMAL(10,4) NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'report',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_call (db_name, call_history_id),
  KEY k_company_cycle (company_uuid, start_stamp),
  KEY k_klass (klass)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SELECT plan_name, intl_pool_minutes, JSON_LENGTH(intl_pool_countries) AS pool_countries
FROM plans WHERE intl_pool_minutes IS NOT NULL ORDER BY product_line, tier_rank;
