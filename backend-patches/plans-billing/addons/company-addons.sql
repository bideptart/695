-- Add-on purchases: the table the webhook writes, and the ledger type it uses.
-- Safe to run twice: CREATE IF NOT EXISTS; the ENUM change lists every value
-- the live column already has (checked 15 Sep 2026, including 'Campaign Brand'
-- and 'Add Member' which the model file lacks) plus the one new value.

CREATE TABLE IF NOT EXISTS `company_addons` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `uuid` VARCHAR(36) NOT NULL,
  `company_uuid` VARCHAR(36) NOT NULL,
  `user_uuid` VARCHAR(36) NULL,
  `addon_id` VARCHAR(40) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `qty` INT NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(10,4) NOT NULL DEFAULT 0,
  `setup_fee` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `per` VARCHAR(40) NOT NULL DEFAULT 'seat',
  `entitlement_key` VARCHAR(160) NULL,
  `status` ENUM('ACTIVE','CANCELLED','ENDED') NOT NULL DEFAULT 'ACTIVE',
  `starts_at` DATE NULL,
  `ends_at` DATE NULL,
  `charge_token` VARCHAR(80) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`uuid`),
  UNIQUE KEY `company_addons_id` (`id`),
  KEY `company_addons_company` (`company_uuid`, `status`),
  KEY `company_addons_charge` (`charge_token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The ledger row a purchase writes. Adding a value to an ENUM keeps every
-- existing row as it is.
ALTER TABLE `billings` MODIFY `type` ENUM(
  'Account Refill','Monthly Charge','Balance Deduct','Credit Expire','Free Credit','Refund',
  'DID Charges','DID Monthly Charges','TOPUP','Referral Amount','DID Renew','Plan Renew',
  'Trial Plan','License Purchase','Plan Payment','Campaign Brand','Add Member','DID Purchase',
  'Storage Payment','Add-on Purchase'
) NULL DEFAULT NULL;
