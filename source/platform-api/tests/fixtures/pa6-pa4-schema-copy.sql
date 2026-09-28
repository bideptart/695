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

-- 003 up: the cost sibling of a usage_meter row (contract 3.7, pack section 7)
--
-- "The largest single gap on the platform, and the reason no margin figure on
-- any screen can be trusted." Sell has a ledger; cost has nothing.
--
-- Integer micros, never a float: cost_micros is millionths of one unit of
-- `currency`, so 0.0040 USD is 4000. Existing decimal columns elsewhere are
-- left exactly as they are.

CREATE TABLE IF NOT EXISTS usage_cost (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  usage_meter_id BIGINT NOT NULL,
  cost_type VARCHAR(20) NOT NULL COMMENT 'carrier_call | carrier_sms | did_rental | llm_token | tts | stt | storage | infra',
  vendor VARCHAR(36) NULL COMMENT 'providers.uuid',
  cost_micros BIGINT NOT NULL DEFAULT 0 COMMENT 'millionths of one unit of currency',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  source VARCHAR(16) NOT NULL DEFAULT 'estimated' COMMENT 'estimated | vendor_invoice',
  buy_rate_ref VARCHAR(36) NULL COMMENT 'the call_rates row this was priced from',
  reconciled_at DATETIME NULL COMMENT 'when a real vendor invoice confirmed it',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_usage_cost (usage_meter_id, cost_type),
  KEY k_vendor (vendor),
  KEY k_source (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 004 up: the charging switch and the wallet ledger (contract 3.7, pack W4.1)
--
-- Stage 4 of the pipeline: turning would_charge into did_charge. The script's
-- own header prescribes the gate - the ledger read against real calls for a
-- week - and decision 3 in pack section 14 says per company, after that week.
-- So the switch is PER COMPANY and an absent row means 'report'. There is no
-- global switch and there is deliberately no way to write one.

CREATE TABLE IF NOT EXISTS company_billing_mode (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'report' COMMENT 'report | charge',
  enabled_by VARCHAR(36) NULL COMMENT 'the admin who asked',
  approved_by VARCHAR(36) NULL COMMENT 'a DIFFERENT admin who agreed - two-person',
  enabled_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_company_billing_mode (company_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Append-only. Nothing in this repository updates or deletes a row here; a
-- mistake is corrected by a compensating row, never by an edit, so the history
-- of a wallet is always the sum of its rows.
CREATE TABLE IF NOT EXISTS wallet_transaction (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  kind VARCHAR(16) NOT NULL COMMENT 'usage_debit | reversal | topup | credit | adjustment',
  amount_micros BIGINT NOT NULL COMMENT 'negative debits the wallet, positive credits it',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  idempotency_key VARCHAR(64) NOT NULL COMMENT 'usage:<usage_meter.id> for a usage debit',
  ref VARCHAR(64) NULL,
  reason VARCHAR(255) NULL,
  created_by VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_idempotency (idempotency_key),
  KEY k_company (company_uuid, created_at),
  KEY k_kind (kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
