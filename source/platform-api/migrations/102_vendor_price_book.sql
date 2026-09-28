-- 102: the vendor price book (pack D4, section 7)
--
-- MongoDB already writes livekit_agent_daily_analytics.total_cost_usd every
-- day. The price behind that figure is configurable nowhere, so it cannot be
-- re-derived, audited or corrected. This is that price.
--
-- A price is DATED and is never edited in place: a correction is a new row
-- with a later effective_from. Past rows are immutable, enforced here as well
-- as in the service, so a historical recomputation cannot move under anybody.
--
-- This file names DELIMITER $$ as its statement separator: the trigger bodies contain
-- semicolons.

-- migrate:up

DELIMITER $$

CREATE TABLE IF NOT EXISTS vendor_price_book (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  vendor VARCHAR(40) NOT NULL COMMENT 'openai | livekit | deepgram | elevenlabs ...',
  sku VARCHAR(80) NOT NULL COMMENT 'gpt-4o:input | tts:per_1k_chars | stt:per_minute',
  unit VARCHAR(24) NOT NULL COMMENT 'token | 1k_tokens | 1k_chars | minute | second | request',
  price_micros BIGINT NOT NULL COMMENT 'millionths of one unit of currency, per `unit`',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  effective_from DATE NOT NULL,
  effective_to DATE NULL COMMENT 'set once, when a price is deliberately ended',
  note VARCHAR(255) NULL,
  supersedes_uuid CHAR(36) NULL COMMENT 'the row this correction replaces going forward',
  created_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_vpb_uuid (uuid),
  UNIQUE KEY uq_vpb_dated (vendor, sku, effective_from),
  KEY k_vpb_in_force (vendor, sku, effective_from, effective_to)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TRIGGER trg_vpb_no_edit BEFORE UPDATE ON vendor_price_book FOR EACH ROW
BEGIN
  IF NOT (NEW.uuid <=> OLD.uuid AND NEW.vendor <=> OLD.vendor AND NEW.sku <=> OLD.sku
      AND NEW.unit <=> OLD.unit AND NEW.price_micros <=> OLD.price_micros
      AND NEW.currency <=> OLD.currency AND NEW.effective_from <=> OLD.effective_from
      AND NEW.created_by <=> OLD.created_by AND NEW.created_at <=> OLD.created_at) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'vendor_price_book: a price is never edited in place; add a new dated row';
  END IF;
  IF OLD.effective_to IS NOT NULL AND NOT (NEW.effective_to <=> OLD.effective_to) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'vendor_price_book: effective_to is set once and cannot be moved';
  END IF;
END$$

CREATE TRIGGER trg_vpb_no_delete BEFORE DELETE ON vendor_price_book FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'vendor_price_book: a price row is never deleted; end it with effective_to';
END$$

-- migrate:down

DELIMITER $$

DROP TRIGGER IF EXISTS trg_vpb_no_delete$$
DROP TRIGGER IF EXISTS trg_vpb_no_edit$$
DROP TABLE IF EXISTS vendor_price_book$$
