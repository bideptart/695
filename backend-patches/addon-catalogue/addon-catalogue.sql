-- addon-catalogue: the add-on price list moves from a hard-coded array in
-- AddonCatalogue.ts into a real table (see migrations/20260918100000-addon-
-- catalogue.js for the equivalent sequelize-cli migration; this is the raw
-- SQL twin for a direct `mysql < file` deploy, same convention as
-- backend-patches/plan-status-default/plan-status-default.sql).
--
-- status DEFAULT 'A': an add-on a super-admin just built is meant to be
-- sold - see 20260917090000-plan-status-default-active.js for why a 'D'
-- default here would be the same bug again.
--
-- Safe to run twice: CREATE TABLE IF NOT EXISTS, and the seed INSERT only
-- runs when the table is empty.

CREATE TABLE IF NOT EXISTS `addon_catalogue` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `uuid` VARCHAR(36) NOT NULL,
  `addon_key` VARCHAR(40) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `price` DECIMAL(10,4) NOT NULL DEFAULT 0,
  `setup_fee` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `per` ENUM('seat','number','brand','device','account','GB') NOT NULL DEFAULT 'seat',
  `max_qty` INT NOT NULL DEFAULT 0,
  `purchasable` TINYINT NOT NULL DEFAULT 1,
  `reason` VARCHAR(255) NULL,
  `entitlement_key` VARCHAR(160) NULL,
  `grants` JSON NULL,
  `status` ENUM('A','D') NOT NULL DEFAULT 'A',
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`uuid`),
  UNIQUE KEY `addon_catalogue_id` (`id`),
  UNIQUE KEY `addon_catalogue_key` (`addon_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `addon_plan_overrides` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `uuid` VARCHAR(36) NOT NULL,
  `addon_uuid` VARCHAR(36) NOT NULL,
  `plan_uuid` VARCHAR(36) NOT NULL,
  `state` ENUM('INCLUDED','ADD_ON','NOT_AVAILABLE') NOT NULL DEFAULT 'ADD_ON',
  `override_price` DECIMAL(10,4) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`uuid`),
  UNIQUE KEY `addon_plan_overrides_id` (`id`),
  UNIQUE KEY `addon_plan_overrides_pair` (`addon_uuid`, `plan_uuid`),
  KEY `addon_plan_overrides_plan` (`plan_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed, once, from the 10 rows LEGACY_SEED_ADDON_CATALOGUE carries - nothing
-- already sold disappears the moment this ships. UUID() is MySQL's own
-- generator; every row gets a fresh one, matching what the Sequelize model's
-- own default (uuidv4) would produce for a row inserted through the app.
INSERT INTO `addon_catalogue` (`uuid`, `addon_key`, `name`, `price`, `setup_fee`, `per`, `max_qty`, `purchasable`, `reason`, `entitlement_key`, `grants`, `status`, `sort_order`)
SELECT * FROM (SELECT
    UUID() AS uuid, 'international' AS addon_key, 'International calling pool' AS name, 20 AS price, 0 AS setup_fee, 'seat' AS per, 500 AS max_qty, 1 AS purchasable, NULL AS reason, NULL AS entitlement_key, JSON_OBJECT('intl_pool_minutes', 2000) AS grants, 'A' AS status, 0 AS sort_order
  UNION ALL SELECT UUID(), 'ai-copilot', 'AI Copilot', 10, 0, 'seat', 500, 1, NULL, 'advance_call_management.access.TRANSCRIPTION', NULL, 'A', 1
  UNION ALL SELECT UUID(), 'screen-capture', 'Agent screen capture', 6, 0, 'seat', 500, 1, NULL, NULL, NULL, 'A', 2
  UNION ALL SELECT UUID(), 'spam-watch', 'Spam and robocall watch', 15, 0, 'number', 200, 1, NULL, NULL, NULL, 'A', 3
  UNION ALL SELECT UUID(), 'compliance', 'Messaging compliance pack', 10, 25, 'brand', 20, 1, NULL, NULL, NULL, 'A', 4
  UNION ALL SELECT UUID(), 'room-device', 'Room and desk devices', 8, 0, 'device', 200, 1, NULL, NULL, NULL, 'A', 5
  UNION ALL SELECT UUID(), 'large-meeting', 'Large meetings', 25, 0, 'account', 1, 1, NULL, NULL, NULL, 'A', 6
  UNION ALL SELECT UUID(), 'toll-free', 'Toll-free number', 12, 0, 'number', 0, 0, 'Bought on the Numbers page, where the number itself is chosen.', NULL, NULL, 'A', 7
  UNION ALL SELECT UUID(), 'extra-number', 'Extra local number', 3, 0, 'number', 0, 0, 'Bought on the Numbers page, where the number itself is chosen.', NULL, NULL, 'A', 8
  UNION ALL SELECT UUID(), 'storage', 'Extra storage', 0.5, 0, 'GB', 0, 0, 'Extra storage has its own purchase on Licences & resources.', NULL, NULL, 'A', 9
) seed
WHERE NOT EXISTS (SELECT 1 FROM `addon_catalogue` LIMIT 1);
