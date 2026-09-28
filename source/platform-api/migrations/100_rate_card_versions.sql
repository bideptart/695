-- 100: rate card versions (pack B6, D1, contract 3.7)
--
-- Today's rates are edited in place, so re-rating yesterday's call gives a
-- different answer after every edit. A version is a dated, published snapshot;
-- once published it cannot change, and the database enforces that as well as
-- the service, because the service is not the only thing with a connection.
--
-- Amounts are integer micros (millionths of one unit of `currency`). The
-- existing decimal columns in mycountrymobile_db are left exactly as they are.
--
-- This file names DELIMITER $$ as its statement separator: the trigger bodies contain
-- semicolons.

-- migrate:up

DELIMITER $$

CREATE TABLE IF NOT EXISTS rate_card_version (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  card_uuid VARCHAR(36) NOT NULL COMMENT 'mycountrymobile_db.ratecards.uuid',
  card_type ENUM('Buy','Sell') NOT NULL DEFAULT 'Sell',
  service VARCHAR(8) NOT NULL DEFAULT 'CALL' COMMENT 'CALL | SMS | MMS | FAX | DID',
  provider_uuid VARCHAR(36) NULL COMMENT 'set on a Buy card: the carrier it prices',
  version_no INT NOT NULL,
  status ENUM('draft','published','retired') NOT NULL DEFAULT 'draft',
  effective_from DATETIME NULL COMMENT 'required to publish; a call rates against the version in force at its start_stamp',
  first_block_sec INT NOT NULL DEFAULT 60 COMMENT 'rounding rule, printed on the invoice',
  next_block_sec INT NOT NULL DEFAULT 60,
  rounding ENUM('up','nearest') NOT NULL DEFAULT 'up',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  rate_count INT NOT NULL DEFAULT 0,
  checksum CHAR(64) NULL COMMENT 'SHA-256 over the published rates, so a silent edit is detectable',
  note VARCHAR(255) NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'manual' COMMENT 'manual | snapshot | import',
  created_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  published_by VARCHAR(36) NULL,
  approved_by VARCHAR(36) NULL COMMENT 'the second person; publishing is two-person',
  published_at DATETIME(3) NULL,
  retired_at DATETIME(3) NULL,
  UNIQUE KEY uq_rcv_uuid (uuid),
  UNIQUE KEY uq_rcv_card_version (card_uuid, version_no),
  KEY k_rcv_in_force (card_uuid, status, effective_from),
  KEY k_rcv_provider (provider_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TABLE IF NOT EXISTS rate_card_version_rate (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  version_uuid CHAR(36) NOT NULL,
  dialprefix VARCHAR(32) NOT NULL,
  destination VARCHAR(100) NULL,
  country_prefix VARCHAR(16) NULL,
  alpha2code VARCHAR(10) NULL,
  dest_type VARCHAR(16) NULL COMMENT 'Landline | Mobile | NULL',
  rate_micros BIGINT NOT NULL COMMENT 'per minute for CALL, per segment for SMS/MMS, per page for FAX',
  first_block_sec INT NULL COMMENT 'NULL means the card version rule applies',
  next_block_sec INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_rcvr_prefix (version_uuid, dialprefix),
  KEY k_rcvr_lookup (version_uuid, dialprefix, rate_micros)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TRIGGER trg_rcv_immutable_update BEFORE UPDATE ON rate_card_version FOR EACH ROW
BEGIN
  IF OLD.status = 'retired' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version: a retired version cannot be changed';
  END IF;
  IF OLD.status = 'published' THEN
    IF NEW.status <> 'retired'
       OR NOT (NEW.uuid <=> OLD.uuid AND NEW.card_uuid <=> OLD.card_uuid
           AND NEW.card_type <=> OLD.card_type AND NEW.service <=> OLD.service
           AND NEW.provider_uuid <=> OLD.provider_uuid AND NEW.version_no <=> OLD.version_no
           AND NEW.effective_from <=> OLD.effective_from
           AND NEW.first_block_sec <=> OLD.first_block_sec
           AND NEW.next_block_sec <=> OLD.next_block_sec AND NEW.rounding <=> OLD.rounding
           AND NEW.currency <=> OLD.currency AND NEW.rate_count <=> OLD.rate_count
           AND NEW.checksum <=> OLD.checksum AND NEW.note <=> OLD.note
           AND NEW.source <=> OLD.source AND NEW.created_by <=> OLD.created_by
           AND NEW.published_by <=> OLD.published_by AND NEW.approved_by <=> OLD.approved_by
           AND NEW.published_at <=> OLD.published_at) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'rate_card_version: a published version is immutable; retiring it is the only permitted change';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_rcv_immutable_delete BEFORE DELETE ON rate_card_version FOR EACH ROW
BEGIN
  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version: a published version cannot be deleted';
  END IF;
END$$

CREATE TRIGGER trg_rcvr_insert_draft_only BEFORE INSERT ON rate_card_version_rate FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM rate_card_version WHERE uuid = NEW.version_uuid;
  IF parent_status IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version_rate: no such rate card version';
  END IF;
  IF parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version_rate: a published rate card version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_rcvr_update_draft_only BEFORE UPDATE ON rate_card_version_rate FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM rate_card_version WHERE uuid = OLD.version_uuid;
  IF parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version_rate: a published rate card version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_rcvr_delete_draft_only BEFORE DELETE ON rate_card_version_rate FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM rate_card_version WHERE uuid = OLD.version_uuid;
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rate_card_version_rate: a published rate card version is immutable';
  END IF;
END$$

-- migrate:down

DELIMITER $$

DROP TRIGGER IF EXISTS trg_rcvr_delete_draft_only$$
DROP TRIGGER IF EXISTS trg_rcvr_update_draft_only$$
DROP TRIGGER IF EXISTS trg_rcvr_insert_draft_only$$
DROP TRIGGER IF EXISTS trg_rcv_immutable_delete$$
DROP TRIGGER IF EXISTS trg_rcv_immutable_update$$
DROP TABLE IF EXISTS rate_card_version_rate$$
DROP TABLE IF EXISTS rate_card_version$$
