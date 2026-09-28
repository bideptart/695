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
