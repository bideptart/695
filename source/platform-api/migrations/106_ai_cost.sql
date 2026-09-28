-- 106: recomputed AI cost, beside the figure the vendor reported (pack W3.1)
--
-- MongoDB's livekit_agent_daily_analytics carries total_tokens and
-- total_cost_usd per company, per agent, per channel, per day. We keep the
-- vendor's figure, put our own recomputation from the price book next to it,
-- and record the difference. Neither overwrites the other; the variance is the
-- thing worth looking at.
--
-- The measured document carries ONE total_tokens with no input/output split,
-- so the sku used is recorded on every row and `token_split_known` is 0 until
-- the source starts telling us.

-- migrate:up

CREATE TABLE IF NOT EXISTS ai_cost_recompute (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  company_uuid VARCHAR(36) NOT NULL,
  usage_date DATE NOT NULL,
  agent_id VARCHAR(64) NOT NULL DEFAULT '' COMMENT 'empty means every agent, rolled up',
  channel VARCHAR(24) NOT NULL DEFAULT '',
  total_tokens BIGINT NOT NULL DEFAULT 0,
  total_sessions INT NOT NULL DEFAULT 0,
  total_duration_seconds BIGINT NOT NULL DEFAULT 0,
  recomputed_cost_micros BIGINT NOT NULL DEFAULT 0,
  vendor_cost_micros BIGINT NULL COMMENT 'total_cost_usd as the vendor reported it',
  variance_micros BIGINT NULL COMMENT 'recomputed minus vendor, NULL when the vendor reported nothing',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  token_sku VARCHAR(80) NULL COMMENT 'the price book sku the recomputation used',
  token_price_micros BIGINT NULL COMMENT 'the price in force on usage_date, per unit',
  token_price_unit VARCHAR(24) NULL,
  token_price_uuid CHAR(36) NULL COMMENT 'the exact vendor_price_book row used',
  token_split_known TINYINT(1) NOT NULL DEFAULT 0
    COMMENT '0 = the source gives one total_tokens, so input and output are priced the same',
  priced TINYINT(1) NOT NULL DEFAULT 0 COMMENT '0 = no price in force on that day, and nothing was invented',
  unpriced_reason VARCHAR(120) NULL,
  computed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  computed_by VARCHAR(36) NULL,
  UNIQUE KEY uq_acr_uuid (uuid),
  UNIQUE KEY uq_acr_day (company_uuid, usage_date, agent_id, channel),
  KEY k_acr_company_day (company_uuid, usage_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- migrate:down

DROP TABLE IF EXISTS ai_cost_recompute;
