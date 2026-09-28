-- 001 up: keep the carrier that carried each leg (pack D2, contract 3.7)
--
-- Main database (mycountrymobile_db) only. Deliberately NOT a column on the
-- tenants' call_history: that would be a migration across 83 databases, and
-- cost is a platform-side concern, not a tenant-visible one.
--
-- Reversible: 001-call-carrier-attribution.down.sql drops this table and
-- nothing else. No existing table is altered by this migration.

CREATE TABLE IF NOT EXISTS call_carrier_attribution (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  xml_cdr_uuid VARCHAR(36) NULL,
  provider_uuid VARCHAR(36) NULL COMMENT 'NULL when no single active provider owns the host',
  carrier_host VARCHAR(100) NULL COMMENT 'the SIP host on the carrier-facing leg',
  carrier_label VARCHAR(40) NULL COMMENT 'fallback name from the ingester CARRIER_HOSTS set',
  resolution VARCHAR(12) NOT NULL DEFAULT 'unmapped' COMMENT 'provider | ambiguous | unmapped | unknown_host',
  direction VARCHAR(10) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_attribution (db_name, call_history_id),
  KEY k_provider (provider_uuid),
  KEY k_host (carrier_host)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
