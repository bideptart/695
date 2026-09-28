-- 104: plan versions, entitlements and rate bindings (pack B2, W3.2)
--
-- Editing a plan today re-prices every existing customer retroactively. A
-- published plan version is a fixed offer: a price, a set of allowances and
-- features, and a binding to specific RATE CARD VERSIONS - not to a card whose
-- rates somebody may edit tomorrow. Publishing v2 leaves every subscription on
-- v1 until somebody deliberately migrates it.
--
-- `plans` keeps its meaning and its rows. Nothing here changes what the running
-- system reads. See HANDOVER-PA6.md, "the legacy row".
--
-- This file names DELIMITER $$ as its statement separator: the trigger bodies contain
-- semicolons.

-- migrate:up

DELIMITER $$

CREATE TABLE IF NOT EXISTS plan_version (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  plan_uuid VARCHAR(36) NOT NULL COMMENT 'mycountrymobile_db.plans.uuid',
  version_no INT NOT NULL,
  status ENUM('draft','published','retired') NOT NULL DEFAULT 'draft',
  name VARCHAR(80) NULL,
  effective_from DATETIME NULL,
  price_micros BIGINT NOT NULL DEFAULT 0 COMMENT 'the monthly price actually charged, after any enabled discount',
  price_terms LONGTEXT NULL COMMENT 'canonical JSON of the whole term table: MONTHLY, QUARTERLY, SIX_MONTH, YEARLY',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  billing_model ENUM('PER_SEAT','POOL','QUOTE') NOT NULL DEFAULT 'PER_SEAT',
  min_seats INT NOT NULL DEFAULT 1,
  pool_size INT NULL,
  trial_days INT NULL,
  is_private TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'a quote: visible to one company only (pack B8)',
  private_company_uuid VARCHAR(36) NULL,
  base_version_uuid CHAR(36) NULL COMMENT 'the version this was copied from',
  checksum CHAR(64) NULL,
  note VARCHAR(255) NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'manual' COMMENT 'manual | snapshot | quote',
  created_by VARCHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  published_by VARCHAR(36) NULL,
  approved_by VARCHAR(36) NULL,
  published_at DATETIME(3) NULL,
  retired_at DATETIME(3) NULL,
  UNIQUE KEY uq_pv_uuid (uuid),
  UNIQUE KEY uq_pv_plan_version (plan_uuid, version_no),
  KEY k_pv_status (plan_uuid, status, effective_from),
  KEY k_pv_private (private_company_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TABLE IF NOT EXISTS plan_entitlement (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  plan_version_uuid CHAR(36) NOT NULL,
  code VARCHAR(64) NOT NULL COMMENT 'free_calls | intl_pool_minutes | licenses | feature:call_recording',
  kind ENUM('allowance','feature','limit') NOT NULL DEFAULT 'allowance',
  value_numeric BIGINT NULL,
  value_text VARCHAR(190) NULL,
  unit VARCHAR(24) NULL COMMENT 'minute | message | seat | page | NULL',
  UNIQUE KEY uq_pe_uuid (uuid),
  UNIQUE KEY uq_pe_code (plan_version_uuid, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TABLE IF NOT EXISTS plan_rate_binding (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  plan_version_uuid CHAR(36) NOT NULL,
  service ENUM('CALL_OUT','CALL_IN','SMS','MMS','FAX','DID') NOT NULL,
  rate_card_version_uuid CHAR(36) NULL COMMENT 'a specific VERSION, not a card whose rates can move',
  card_uuid VARCHAR(36) NULL COMMENT 'kept for readability and for the legacy columns',
  UNIQUE KEY uq_prb_uuid (uuid),
  UNIQUE KEY uq_prb_service (plan_version_uuid, service),
  KEY k_prb_version (rate_card_version_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci$$

CREATE TRIGGER trg_pv_immutable_update BEFORE UPDATE ON plan_version FOR EACH ROW
BEGIN
  IF OLD.status = 'retired' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_version: a retired version cannot be changed';
  END IF;
  IF OLD.status = 'published' THEN
    IF NEW.status <> 'retired'
       OR NOT (NEW.uuid <=> OLD.uuid AND NEW.plan_uuid <=> OLD.plan_uuid
           AND NEW.version_no <=> OLD.version_no AND NEW.name <=> OLD.name
           AND NEW.effective_from <=> OLD.effective_from
           AND NEW.price_micros <=> OLD.price_micros AND NEW.price_terms <=> OLD.price_terms
           AND NEW.currency <=> OLD.currency
           AND NEW.billing_model <=> OLD.billing_model AND NEW.min_seats <=> OLD.min_seats
           AND NEW.pool_size <=> OLD.pool_size AND NEW.trial_days <=> OLD.trial_days
           AND NEW.is_private <=> OLD.is_private
           AND NEW.private_company_uuid <=> OLD.private_company_uuid
           AND NEW.checksum <=> OLD.checksum AND NEW.note <=> OLD.note
           AND NEW.published_by <=> OLD.published_by AND NEW.approved_by <=> OLD.approved_by
           AND NEW.published_at <=> OLD.published_at) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'plan_version: a published version is immutable; retiring it is the only permitted change';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_pv_immutable_delete BEFORE DELETE ON plan_version FOR EACH ROW
BEGIN
  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_version: a published version cannot be deleted';
  END IF;
END$$

CREATE TRIGGER trg_pe_draft_only_insert BEFORE INSERT ON plan_entitlement FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = NEW.plan_version_uuid;
  IF parent_status IS NULL OR parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_entitlement: a published plan version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_pe_draft_only_update BEFORE UPDATE ON plan_entitlement FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = OLD.plan_version_uuid;
  IF parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_entitlement: a published plan version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_pe_draft_only_delete BEFORE DELETE ON plan_entitlement FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = OLD.plan_version_uuid;
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_entitlement: a published plan version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_prb_draft_only_insert BEFORE INSERT ON plan_rate_binding FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = NEW.plan_version_uuid;
  IF parent_status IS NULL OR parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_rate_binding: a published plan version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_prb_draft_only_update BEFORE UPDATE ON plan_rate_binding FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = OLD.plan_version_uuid;
  IF parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_rate_binding: a published plan version is immutable';
  END IF;
END$$

CREATE TRIGGER trg_prb_draft_only_delete BEFORE DELETE ON plan_rate_binding FOR EACH ROW
BEGIN
  DECLARE parent_status VARCHAR(16) DEFAULT NULL;
  SELECT status INTO parent_status FROM plan_version WHERE uuid = OLD.plan_version_uuid;
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'plan_rate_binding: a published plan version is immutable';
  END IF;
END$$

-- migrate:down

DELIMITER $$

DROP TRIGGER IF EXISTS trg_prb_draft_only_delete$$
DROP TRIGGER IF EXISTS trg_prb_draft_only_update$$
DROP TRIGGER IF EXISTS trg_prb_draft_only_insert$$
DROP TRIGGER IF EXISTS trg_pe_draft_only_delete$$
DROP TRIGGER IF EXISTS trg_pe_draft_only_update$$
DROP TRIGGER IF EXISTS trg_pe_draft_only_insert$$
DROP TRIGGER IF EXISTS trg_pv_immutable_delete$$
DROP TRIGGER IF EXISTS trg_pv_immutable_update$$
DROP TABLE IF EXISTS plan_rate_binding$$
DROP TABLE IF EXISTS plan_entitlement$$
DROP TABLE IF EXISTS plan_version$$
