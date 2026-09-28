// The shapes of the existing tables this lane reads, for the throwaway container.
//
// EVERY definition below is the DDL measured on 104.194.8.181 ("181") on
// 21 September 2026 with SHOW CREATE TABLE, read-only, trimmed to the columns
// this lane touches and keeping the real names, types and COLLATIONS. No
// customer row was copied. The handful of rate rows seeded by the tests are
// dial prefixes and country names, which are reference data, not anybody's.
//
// The collations matter and are not tidied: usage_meter is utf8mb4_0900_ai_ci
// and companies is utf8mb4_unicode_ci on 181, which is why every join in
// src/modules/cost/margin.ts names a collation. The fixture reproduces the
// mismatch on purpose, so a join that forgets fails here too.

import type { Connection } from 'mysql2/promise';

export const RATECARDS_SQL = `
CREATE TABLE ratecards (
  id INT NOT NULL AUTO_INCREMENT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  uuid VARCHAR(36) DEFAULT NULL,
  name VARCHAR(40) DEFAULT NULL,
  service ENUM('SMS','CALL','DID','FAX','MMS') NOT NULL DEFAULT 'CALL',
  type ENUM('Buy','Sell') NOT NULL DEFAULT 'Buy',
  total_rates INT NOT NULL DEFAULT 0,
  created_by VARCHAR(36) DEFAULT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const CALL_RATES_SQL = `
CREATE TABLE call_rates (
  id BIGINT NOT NULL AUTO_INCREMENT,
  uuid VARCHAR(36) NOT NULL,
  ratecard_uuid VARCHAR(36) DEFAULT NULL,
  destination VARCHAR(100) DEFAULT NULL,
  dialprefix VARCHAR(100) DEFAULT NULL,
  country_prefix VARCHAR(36) DEFAULT NULL,
  rate DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
  billingblock INT DEFAULT NULL,
  progressiveblock INT NOT NULL DEFAULT 60,
  description VARCHAR(100) DEFAULT NULL,
  status ENUM('A','D') NOT NULL DEFAULT 'A',
  type ENUM('Landline','Mobile') DEFAULT NULL,
  alpha2code VARCHAR(10) DEFAULT NULL,
  country_name TEXT,
  service ENUM('CALL','DID','BUNDLE','SMS') NOT NULL DEFAULT 'CALL',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY destination (destination(50)),
  KEY buyrate (rate, status, ratecard_uuid, dialprefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const SMS_RATES_SQL = `
CREATE TABLE sms_rates (
  id INT NOT NULL AUTO_INCREMENT,
  uuid VARCHAR(36) NOT NULL,
  ratecard_uuid VARCHAR(36) DEFAULT NULL,
  destination VARCHAR(100) DEFAULT NULL,
  dialprefix VARCHAR(100) DEFAULT NULL,
  country_prefix VARCHAR(36) DEFAULT NULL,
  rate DECIMAL(15,4) NOT NULL,
  billingblock INT DEFAULT 60,
  progressiveblock INT NOT NULL DEFAULT 60,
  description VARCHAR(100) DEFAULT NULL,
  status ENUM('A','D') NOT NULL DEFAULT 'A',
  type ENUM('Landline','Mobile') DEFAULT NULL,
  alpha2code VARCHAR(10) DEFAULT NULL,
  country_name TEXT,
  service ENUM('SMS','FAX','MMS') DEFAULT 'SMS',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const PROVIDERS_SQL = `
CREATE TABLE providers (
  providerID INT NOT NULL AUTO_INCREMENT,
  uuid VARCHAR(36) DEFAULT NULL,
  name VARCHAR(50) DEFAULT NULL,
  ratecard_uuid VARCHAR(36) DEFAULT NULL,
  failover_provider VARCHAR(36) DEFAULT NULL,
  domain VARCHAR(50) DEFAULT NULL,
  type ENUM('CALL','SMS') DEFAULT 'CALL',
  status ENUM('A','D') NOT NULL DEFAULT 'A',
  calllimit INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (providerID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const PLANS_SQL = `
CREATE TABLE plans (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid VARCHAR(36) DEFAULT NULL,
  plan_name VARCHAR(50) DEFAULT NULL,
  description TEXT,
  is_default TINYINT(1) NOT NULL DEFAULT 0,
  is_trial TINYINT(1) DEFAULT 0,
  trial_period INT DEFAULT NULL,
  number_of_agents INT UNSIGNED NOT NULL DEFAULT 0,
  free_storage DECIMAL(15,2) DEFAULT 0.00,
  tollfree_rates DECIMAL(10,4) NOT NULL DEFAULT 0.0000,
  did_count INT NOT NULL DEFAULT 0,
  tollfree_did_count INT UNSIGNED NOT NULL DEFAULT 0,
  inbound_ratecard_uuid VARCHAR(36) DEFAULT NULL,
  outbound_ratecard_uuid VARCHAR(36) DEFAULT NULL,
  sms_rate_card_uuid VARCHAR(36) DEFAULT NULL,
  mms_rate_card_uuid VARCHAR(36) DEFAULT NULL,
  fax_rate_card_uuid VARCHAR(36) DEFAULT NULL,
  credits DECIMAL(10,4) DEFAULT 0.0000,
  cost JSON DEFAULT NULL,
  free_calls INT DEFAULT 0,
  intl_pool_minutes INT DEFAULT NULL,
  free_sms INT DEFAULT 0,
  licenses INT DEFAULT NULL,
  ai_message_free_reply INT DEFAULT 0,
  ai_call_free_minutes INT DEFAULT 0,
  free_outbound_mms INT DEFAULT 0,
  free_outbound_fax INT DEFAULT 0,
  features JSON DEFAULT NULL,
  custom_plan ENUM('Yes','No') NOT NULL DEFAULT 'No',
  status ENUM('A','D') NOT NULL DEFAULT 'A',
  created_at DATETIME DEFAULT NULL,
  updated_at DATETIME DEFAULT NULL,
  deleted_at DATETIME DEFAULT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  product_line ENUM('BUSINESS','SUPPORT','SELL','AI') NOT NULL DEFAULT 'BUSINESS',
  tier VARCHAR(40) DEFAULT NULL,
  tier_rank INT NOT NULL DEFAULT 0,
  billing_model ENUM('PER_SEAT','POOL','QUOTE') NOT NULL DEFAULT 'PER_SEAT',
  pool_size INT DEFAULT NULL,
  min_seats INT NOT NULL DEFAULT 1,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

export const DID_PACKAGE_COST_SQL = `
CREATE TABLE did_countries_package_cost (
  id INT NOT NULL AUTO_INCREMENT,
  uuid VARCHAR(36) DEFAULT NULL,
  countryId VARCHAR(36) DEFAULT NULL,
  country_code_iso3 VARCHAR(30) DEFAULT NULL,
  country_code_iso2 VARCHAR(30) DEFAULT NULL,
  country_name VARCHAR(30) DEFAULT NULL,
  dial_code VARCHAR(5) DEFAULT NULL,
  packages_cost JSON DEFAULT NULL,
  \`local\` JSON NOT NULL,
  toll_free JSON NOT NULL,
  is_top_country TINYINT(1) NOT NULL DEFAULT 0,
  display_order INT UNSIGNED NOT NULL DEFAULT 0,
  region VARCHAR(36) DEFAULT NULL,
  status TINYINT NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

/** Note the collation: 0900_ai_ci here against unicode_ci on companies, exactly as on 181. */
export const USAGE_METER_SQL = `
CREATE TABLE usage_meter (
  id BIGINT NOT NULL AUTO_INCREMENT,
  db_name VARCHAR(64) NOT NULL,
  call_history_id BIGINT NOT NULL,
  xml_cdr_uuid VARCHAR(36) DEFAULT NULL,
  company_uuid VARCHAR(36) DEFAULT NULL,
  plan_uuid VARCHAR(36) DEFAULT NULL,
  start_stamp DATETIME DEFAULT NULL,
  direction VARCHAR(10) DEFAULT NULL,
  destination VARCHAR(32) DEFAULT NULL,
  iso2 VARCHAR(4) DEFAULT NULL,
  dest_type VARCHAR(10) DEFAULT NULL,
  klass VARCHAR(14) NOT NULL,
  billsec INT NOT NULL DEFAULT 0,
  billed_sec INT NOT NULL DEFAULT 0,
  minutes DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  rate DECIMAL(10,4) DEFAULT NULL,
  covered_min DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  would_charge DECIMAL(10,4) DEFAULT NULL,
  mode VARCHAR(8) NOT NULL DEFAULT 'report',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_call (db_name, call_history_id),
  KEY k_company_cycle (company_uuid, start_stamp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`;

export const ALL_MAIN_TABLES: readonly string[] = [
  RATECARDS_SQL,
  CALL_RATES_SQL,
  SMS_RATES_SQL,
  PROVIDERS_SQL,
  PLANS_SQL,
  DID_PACKAGE_COST_SQL,
  USAGE_METER_SQL,
];

/**
 * Makes the harness's `companies` table carry the collation it carries on 181,
 * so a join that does not name one fails here exactly as it would there.
 */
export const COMPANIES_COLLATION_SQL = [
  'ALTER TABLE companies MODIFY COLUMN uuid CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL',
  'ALTER TABLE companies MODIFY COLUMN name VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL',
  'ALTER TABLE companies ADD COLUMN plan_uuid VARCHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL',
  `ALTER TABLE companies ADD COLUMN plan_status ENUM('ACTIVE','EXPIRED','INACTIVE') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT 'ACTIVE'`,
  'ALTER TABLE companies ADD COLUMN plan_start_date DATETIME NULL',
  'ALTER TABLE companies ADD COLUMN plan_expiration_date DATE NULL',
];

export async function createMainFixtures(conn: Connection, database: string): Promise<void> {
  await conn.query(`USE \`${database}\``);
  for (const sql of ALL_MAIN_TABLES) await conn.query(sql);
  for (const sql of COMPANIES_COLLATION_SQL) await conn.query(sql);
}
