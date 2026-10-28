-- 695 per-seat licensing (MCM_LICENSING_V1). docs/LICENSING-CONTRACT.md §3.
--
-- ADDITIVE AND IDEMPOTENT: new tables are CREATE TABLE IF NOT EXISTS; new
-- columns and indexes go through the two helper procedures below, which check
-- information_schema first. Nothing is dropped, renamed, retyped or rewritten.
-- Running this twice changes nothing the second time.
--
-- Run with the mysql client (it needs DELIMITER), against default-api's
-- master database:   mysql --defaults-extra-file=<creds> <DB_NAME> < 001_licensing.sql
-- apply-licensing.sh --apply does exactly that.
--
-- Reused, not duplicated (justified in the contract):
--   sites                 = locations          (2 columns added)
--   tenant ring_groups    = groups             (read only, through tenant-api)
--   company_licenses      = seats              (plan + status/invite columns added)
--   company_addons        = add-ons held       (unchanged)
--   companies.amount      = the wallet balance (unchanged; ledger added beside it)
--   company_audit_logs    = activity log       (unchanged; entity_type 'licensing')
--   billings              = a mirror row per paid licensing payment (unchanged)

-- ------------------------------------------- plan-expiry lifecycle
-- per company: super-admin grace extension and exempt (invoice-billed)
CREATE TABLE IF NOT EXISTS licensing_lifecycle (
  company_uuid         VARCHAR(36) NOT NULL PRIMARY KEY,
  exempt               TINYINT(1)  NOT NULL DEFAULT 0,
  grace_extension_days INT         NOT NULL DEFAULT 0,
  updated_by           VARCHAR(36) NULL,
  updated_at           DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- every state move (undoable by a super admin)
CREATE TABLE IF NOT EXISTS licensing_lifecycle_moves (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid         VARCHAR(36)  NOT NULL,
  company_uuid VARCHAR(36)  NOT NULL,
  from_state   VARCHAR(16)  NOT NULL,
  to_state     VARCHAR(16)  NOT NULL,
  reason       VARCHAR(255) NULL,
  actor        VARCHAR(120) NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  undone_at    DATETIME     NULL,
  UNIQUE KEY uq_llm_uuid (uuid),
  KEY idx_llm_company (company_uuid, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- everything a lifecycle job touched (users, numbers, marks), with the value
-- before, so a payment restores exactly those and nothing else
CREATE TABLE IF NOT EXISTS licensing_lifecycle_touches (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid         VARCHAR(36)  NOT NULL,
  company_uuid VARCHAR(36)  NOT NULL,
  kind         VARCHAR(10)  NOT NULL,
  ref_uuid     VARCHAR(36)  NOT NULL,
  action       VARCHAR(30)  NOT NULL,
  prev_value   VARCHAR(40)  NULL,
  reason       VARCHAR(255) NULL,
  restorable   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  restored_at  DATETIME     NULL,
  UNIQUE KEY uq_llt_uuid (uuid),
  KEY idx_llt_company (company_uuid, restored_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- notices sent (once per kind per day)
CREATE TABLE IF NOT EXISTS licensing_notices (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  kind         VARCHAR(30) NOT NULL,
  for_date     DATE        NOT NULL,
  created_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ln (company_uuid, kind, for_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP PROCEDURE IF EXISTS mcm_lic_add_column;
DROP PROCEDURE IF EXISTS mcm_lic_add_index;
DELIMITER //
CREATE PROCEDURE mcm_lic_add_column(IN t VARCHAR(64), IN c VARCHAR(64), IN ddl TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND COLUMN_NAME = c) THEN
    SET @mcm_sql = CONCAT('ALTER TABLE `', t, '` ADD COLUMN `', c, '` ', ddl);
    PREPARE mcm_stmt FROM @mcm_sql; EXECUTE mcm_stmt; DEALLOCATE PREPARE mcm_stmt;
  END IF;
END //
CREATE PROCEDURE mcm_lic_add_index(IN t VARCHAR(64), IN i VARCHAR(64), IN ddl TEXT)
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t AND INDEX_NAME = i) THEN
    SET @mcm_sql = CONCAT('ALTER TABLE `', t, '` ADD ', ddl);
    PREPARE mcm_stmt FROM @mcm_sql; EXECUTE mcm_stmt; DEALLOCATE PREPARE mcm_stmt;
  END IF;
END //
DELIMITER ;

-- ---------------------------------------------------------------- seats
-- seat_status NULL = a row written by the existing code; read as revoked /
-- assigned / unassigned from is_license_revoked and user_uuid.
CALL mcm_lic_add_column('company_licenses', 'plan_uuid',             'VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'seat_status',           'VARCHAR(12) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'bought_on',             'DATE NULL');
CALL mcm_lic_add_column('company_licenses', 'assigned_at',           'DATETIME NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_email',         'VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_name',          'VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_role',          'VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_location_uuid', 'VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_group_uuid',    'VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'invited_at',            'DATETIME NULL');
CALL mcm_lic_add_column('company_licenses', 'order_uuid',            'VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');
CALL mcm_lic_add_column('company_licenses', 'history',               'JSON NULL');
CALL mcm_lic_add_index('company_licenses', 'idx_cl_company_plan',    'INDEX `idx_cl_company_plan` (`company_uuid`, `plan_uuid`)');

-- ------------------------------------------------------------ locations
CALL mcm_lic_add_column('sites', 'is_active',       'TINYINT(1) NOT NULL DEFAULT 1');
CALL mcm_lic_add_column('sites', 'admin_user_uuid', 'VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');

-- ----------------------------------------- one subscription per organization
-- renewal_date is THE renewal day of every seat (co-termed).
CREATE TABLE IF NOT EXISTS licensing_subscriptions (
  company_uuid      VARCHAR(36)  NOT NULL PRIMARY KEY,
  cycle             VARCHAR(8)   NOT NULL DEFAULT 'MONTHLY',
  renewal_date      DATE         NOT NULL,
  state             VARCHAR(12)  NOT NULL DEFAULT 'active',
  main_plan_uuid    VARCHAR(36)  NULL,
  trial_start       DATE         NULL,
  trial_end         DATE         NULL,
  cancel_at_renewal TINYINT(1)   NOT NULL DEFAULT 0,
  pending_cycle     VARCHAR(8)   NULL,
  renewal_attempts  INT          NOT NULL DEFAULT 0,
  last_renewed_on   DATE         NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ls_due (renewal_date, state)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------- organization settings
-- The defaults ARE the owner decisions (renewal by card, the rest from credits,
-- full-price immediate upgrades, 14-day trial). Edited per organization.
CREATE TABLE IF NOT EXISTS licensing_settings (
  company_uuid           VARCHAR(36)  NOT NULL PRIMARY KEY,
  upgrade_charge         VARCHAR(24)  NOT NULL DEFAULT 'full_price',
  pay_renewal            VARCHAR(20)  NOT NULL DEFAULT 'card',
  pay_seat               VARCHAR(20)  NOT NULL DEFAULT 'credits',
  pay_plan_change        VARCHAR(20)  NOT NULL DEFAULT 'credits',
  pay_addon              VARCHAR(20)  NOT NULL DEFAULT 'credits',
  trial_days             INT          NOT NULL DEFAULT 14,
  tax_rate               DECIMAL(7,5) NOT NULL DEFAULT 0,
  hold_grace_days        INT          NOT NULL DEFAULT 7,
  auto_topup_on          TINYINT(1)   NOT NULL DEFAULT 0,
  auto_topup_below_cents INT          NOT NULL DEFAULT 0,
  auto_topup_add_cents   INT          NOT NULL DEFAULT 10000,
  topup_steps            JSON         NULL,
  created_at             DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- for a table created by an earlier cut of this file
CALL mcm_lic_add_column('licensing_settings', 'hold_grace_days', 'INT NOT NULL DEFAULT 7');
-- plan-expiry lifecycle day counts (hold_grace_days = the past-due grace = restricted day)
CALL mcm_lic_add_column('licensing_settings', 'suspend_day',          'INT NOT NULL DEFAULT 30');
CALL mcm_lic_add_column('licensing_settings', 'close_day',            'INT NOT NULL DEFAULT 60');
CALL mcm_lic_add_column('licensing_settings', 'release_day',          'INT NOT NULL DEFAULT 90');
CALL mcm_lic_add_column('licensing_settings', 'final_notice_days',    'INT NOT NULL DEFAULT 7');
CALL mcm_lic_add_column('licensing_settings', 'trial_numbers_day',    'INT NOT NULL DEFAULT 14');
CALL mcm_lic_add_column('licensing_settings', 'trial_data_day',       'INT NOT NULL DEFAULT 30');
CALL mcm_lic_add_column('licensing_settings', 'notice_days',          'JSON NULL');
CALL mcm_lic_add_column('licensing_settings', 'past_due_notice_days', 'JSON NULL');

-- ------------------------------------------------ scheduled plan changes
-- One live ('scheduled') change per seat: active_license is the seat only
-- while scheduled, and it is UNIQUE (NULLs do not collide).
CREATE TABLE IF NOT EXISTS license_plan_changes (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid           VARCHAR(36)  NOT NULL,
  company_uuid   VARCHAR(36)  NOT NULL,
  license_uuid   VARCHAR(36)  NOT NULL,
  from_plan_uuid VARCHAR(36)  NULL,
  to_plan_uuid   VARCHAR(36)  NOT NULL,
  effective_date DATE         NOT NULL,
  status         VARCHAR(12)  NOT NULL DEFAULT 'scheduled',
  kind           VARCHAR(8)   NOT NULL DEFAULT 'person',
  requested_by   VARCHAR(36)  NULL,
  requested_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  applied_at     DATETIME     NULL,
  active_license VARCHAR(36)  AS (IF(status = 'scheduled', license_uuid, NULL)) STORED,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lpc_uuid (uuid),
  UNIQUE KEY uq_lpc_one_live (active_license),
  KEY idx_lpc_due (company_uuid, status, effective_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------- credits ledger
-- companies.amount stays the balance of record (usage billing draws on it);
-- every licensing movement of it is one row here, once per key.
CREATE TABLE IF NOT EXISTS wallet_entries (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid                VARCHAR(36)  NOT NULL,
  company_uuid        VARCHAR(36)  NOT NULL,
  kind                VARCHAR(10)  NOT NULL,
  amount_cents        BIGINT       NOT NULL,
  balance_after_cents BIGINT       NOT NULL,
  note                VARCHAR(255) NULL,
  idempotency_key     VARCHAR(140) NOT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_we_uuid (uuid),
  UNIQUE KEY uq_we_key (company_uuid, idempotency_key),
  KEY idx_we_company (company_uuid, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------- orders, payments, invoices
CREATE TABLE IF NOT EXISTS licensing_orders (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid            VARCHAR(36)  NOT NULL,
  company_uuid    VARCHAR(36)  NOT NULL,
  idempotency_key VARCHAR(140) NOT NULL,
  kind            VARCHAR(16)  NOT NULL,
  summary         VARCHAR(255) NOT NULL,
  amount_cents    BIGINT       NULL,
  status          VARCHAR(12)  NOT NULL,
  created_by      VARCHAR(36)  NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lo_uuid (uuid),
  UNIQUE KEY uq_lo_key (company_uuid, idempotency_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS licensing_payments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid            VARCHAR(36)  NOT NULL,
  company_uuid    VARCHAR(36)  NOT NULL,
  idempotency_key VARCHAR(140) NOT NULL,
  kind            VARCHAR(16)  NOT NULL,
  method          VARCHAR(20)  NOT NULL,
  card_last4      VARCHAR(4)   NULL,
  amount_cents    BIGINT       NOT NULL,
  credits_cents   BIGINT       NOT NULL DEFAULT 0,
  card_cents      BIGINT       NOT NULL DEFAULT 0,
  status          VARCHAR(12)  NOT NULL,
  fail_code       VARCHAR(20)  NULL,
  order_uuid      VARCHAR(36)  NULL,
  invoice_uuid    VARCHAR(36)  NULL,
  gateway         VARCHAR(20)  NULL,
  gateway_ref     VARCHAR(80)  NULL,
  note            VARCHAR(255) NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lp_uuid (uuid),
  UNIQUE KEY uq_lp_key (company_uuid, idempotency_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS licensing_invoices (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid           VARCHAR(36)  NOT NULL,
  number         VARCHAR(24)  NOT NULL,
  company_uuid   VARCHAR(36)  NOT NULL,
  period         VARCHAR(40)  NOT NULL,
  `lines`        JSON         NOT NULL,
  subtotal_cents BIGINT       NOT NULL,
  tax_cents      BIGINT       NOT NULL DEFAULT 0,
  total_cents    BIGINT       NOT NULL,
  status         VARCHAR(8)   NOT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_li_uuid (uuid),
  UNIQUE KEY uq_li_number (number),
  KEY idx_li_company (company_uuid, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------- talk to sales
CREATE TABLE IF NOT EXISTS licensing_sales_requests (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid         VARCHAR(36)  NOT NULL,
  company_uuid VARCHAR(36)  NOT NULL,
  plan_uuid    VARCHAR(36)  NOT NULL,
  note         TEXT         NULL,
  status       VARCHAR(12)  NOT NULL DEFAULT 'requested',
  requested_by VARCHAR(36)  NULL,
  replied_at   DATETIME     NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lsr_uuid (uuid),
  KEY idx_lsr_company (company_uuid, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------ who holds which add-on
CREATE TABLE IF NOT EXISTS licensing_addon_assignments (
  company_uuid VARCHAR(36) NOT NULL,
  addon_key    VARCHAR(40) NOT NULL,
  user_uuid    VARCHAR(36) NOT NULL,
  created_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (company_uuid, addon_key, user_uuid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------- plan-expiry lifecycle
-- per company: super-admin grace extension and exempt (invoice-billed)
CREATE TABLE IF NOT EXISTS licensing_lifecycle (
  company_uuid         VARCHAR(36) NOT NULL PRIMARY KEY,
  exempt               TINYINT(1)  NOT NULL DEFAULT 0,
  grace_extension_days INT         NOT NULL DEFAULT 0,
  updated_by           VARCHAR(36) NULL,
  updated_at           DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- every state move (undoable by a super admin)
CREATE TABLE IF NOT EXISTS licensing_lifecycle_moves (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid         VARCHAR(36)  NOT NULL,
  company_uuid VARCHAR(36)  NOT NULL,
  from_state   VARCHAR(16)  NOT NULL,
  to_state     VARCHAR(16)  NOT NULL,
  reason       VARCHAR(255) NULL,
  actor        VARCHAR(120) NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  undone_at    DATETIME     NULL,
  UNIQUE KEY uq_llm_uuid (uuid),
  KEY idx_llm_company (company_uuid, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- everything a lifecycle job touched (users, numbers, marks), with the value
-- before, so a payment restores exactly those and nothing else
CREATE TABLE IF NOT EXISTS licensing_lifecycle_touches (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uuid         VARCHAR(36)  NOT NULL,
  company_uuid VARCHAR(36)  NOT NULL,
  kind         VARCHAR(10)  NOT NULL,
  ref_uuid     VARCHAR(36)  NOT NULL,
  action       VARCHAR(30)  NOT NULL,
  prev_value   VARCHAR(40)  NULL,
  reason       VARCHAR(255) NULL,
  restorable   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  restored_at  DATETIME     NULL,
  UNIQUE KEY uq_llt_uuid (uuid),
  KEY idx_llt_company (company_uuid, restored_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- notices sent (once per kind per day)
CREATE TABLE IF NOT EXISTS licensing_notices (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  company_uuid VARCHAR(36) NOT NULL,
  kind         VARCHAR(30) NOT NULL,
  for_date     DATE        NOT NULL,
  created_at   DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ln (company_uuid, kind, for_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- e-mail delivery of the notices (LICENSING_NOTICES_EMAIL)
CALL mcm_lic_add_column('licensing_notices', 'sent_at',    'DATETIME NULL');
CALL mcm_lic_add_column('licensing_notices', 'attempts',   'INT NOT NULL DEFAULT 0');
CALL mcm_lic_add_column('licensing_notices', 'last_error', 'VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL');

-- ------------------------------------------------ collation (28 Oct 2026)
-- The existing tables (companies, users, company_licenses, billings ...) are
-- utf8mb4_unicode_ci; MySQL 8's default is utf8mb4_0900_ai_ci, which an earlier
-- run of this file gave the new tables, so any comparison between the two
-- failed ("Illegal mix of collations"). Every licensing table is converted;
-- one already in utf8mb4_unicode_ci is left alone. Small, new tables only.
DROP PROCEDURE IF EXISTS mcm_lic_collate;
DELIMITER //
CREATE PROCEDURE mcm_lic_collate(IN t VARCHAR(64))
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = t
             AND TABLE_COLLATION <> 'utf8mb4_unicode_ci') THEN
    SET @mcm_sql = CONCAT('ALTER TABLE `', t, '` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    PREPARE mcm_stmt FROM @mcm_sql; EXECUTE mcm_stmt; DEALLOCATE PREPARE mcm_stmt;
  END IF;
END //
DELIMITER ;
CALL mcm_lic_collate('licensing_subscriptions');
CALL mcm_lic_collate('licensing_settings');
CALL mcm_lic_collate('license_plan_changes');
CALL mcm_lic_collate('wallet_entries');
CALL mcm_lic_collate('licensing_orders');
CALL mcm_lic_collate('licensing_payments');
CALL mcm_lic_collate('licensing_invoices');
CALL mcm_lic_collate('licensing_sales_requests');
CALL mcm_lic_collate('licensing_addon_assignments');
CALL mcm_lic_collate('licensing_lifecycle');
CALL mcm_lic_collate('licensing_lifecycle_moves');
CALL mcm_lic_collate('licensing_lifecycle_touches');
CALL mcm_lic_collate('licensing_notices');
DROP PROCEDURE IF EXISTS mcm_lic_collate;

DROP PROCEDURE IF EXISTS mcm_lic_add_column;
DROP PROCEDURE IF EXISTS mcm_lic_add_index;
