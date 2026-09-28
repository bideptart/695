-- Fixture schema for the PA-4 test suite.
-- DDL only, taken with mysqldump --no-data from 104.194.8.181 (reliablesite)
-- on 21 September 2026. No customer data is in this file and none may be added.
-- Main database tables: mycountrymobile_db

/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `companies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `db_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `plan_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `website_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `plan_duration` int NOT NULL DEFAULT '0',
  `plan_start_date` datetime DEFAULT NULL,
  `plan_expiration_date` date DEFAULT NULL,
  `is_trial` enum('Y','N') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'N',
  `plan_status` enum('ACTIVE','EXPIRED','INACTIVE') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `amount` decimal(15,3) DEFAULT '0.000',
  `address` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(35) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(35) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country` varchar(35) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `postal_code` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `address_proofs` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `identity_proofs` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `licenses` int NOT NULL DEFAULT '0',
  `call_duration` int unsigned NOT NULL DEFAULT '0' COMMENT 'in secs',
  `call_duration_used` int unsigned NOT NULL DEFAULT '0' COMMENT 'in secs',
  `toll_free_duration` int unsigned NOT NULL DEFAULT '0',
  `toll_free_duration_used` int unsigned NOT NULL DEFAULT '0',
  `extra_storage_space` decimal(10,2) unsigned NOT NULL DEFAULT '0.00' COMMENT 'in GB',
  `extra_storage_renew_at` date DEFAULT NULL,
  `used_storage` decimal(10,2) unsigned NOT NULL DEFAULT '0.00' COMMENT '(in GB) Not real time, update in a specific time span.',
  `credits` decimal(10,4) DEFAULT '0.0000',
  `ai_message_free_reply` int unsigned DEFAULT '0',
  `ai_call_free_minutes` int unsigned DEFAULT '0',
  `free_sms` int DEFAULT NULL,
  `free_mms` int DEFAULT NULL,
  `allow_country` json DEFAULT NULL,
  `allow_sms_countries` json DEFAULT NULL,
  `allow_fax_countries` json DEFAULT NULL,
  `allow_did_countries` json DEFAULT NULL,
  `purchase_plan_detail` json DEFAULT NULL,
  `plan_features` json DEFAULT NULL,
  `stripe_token` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `payment_status` int DEFAULT NULL,
  `db_status` tinyint(1) NOT NULL DEFAULT '0',
  `email_verified` tinyint(1) NOT NULL DEFAULT '0',
  `payment_verified` tinyint(1) NOT NULL DEFAULT '0',
  `free_did` tinyint(1) NOT NULL DEFAULT '0',
  `plan_features_temp` json DEFAULT NULL,
  `tax_calculation_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tax_detail` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` datetime DEFAULT NULL,
  `company_profile_version` bigint unsigned NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=85 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `plans` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `plan_name` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `description` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `is_default` tinyint(1) NOT NULL DEFAULT '0',
  `is_trial` tinyint(1) DEFAULT '0' COMMENT '1 - Trial | 0 - Normal Plan',
  `trial_period` int DEFAULT NULL,
  `number_of_agents` int unsigned NOT NULL DEFAULT '0',
  `free_storage` decimal(15,2) DEFAULT '0.00',
  `per_gb_price` decimal(10,2) DEFAULT '0.00',
  `tollfree_rates` decimal(10,4) NOT NULL DEFAULT '0.0000',
  `did_count` int NOT NULL DEFAULT '0',
  `tollfree_did_count` int unsigned NOT NULL DEFAULT '0',
  `inbound_ratecard_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outbound_ratecard_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sms_rate_card_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mms_rate_card_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fax_rate_card_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `call_countries` json DEFAULT NULL,
  `sms_countries` json DEFAULT NULL,
  `fax_countries` json DEFAULT NULL,
  `did_countries` json DEFAULT NULL,
  `did_number_type` json DEFAULT NULL,
  `credits` decimal(10,4) DEFAULT '0.0000',
  `cost` json DEFAULT NULL,
  `free_calls` int DEFAULT '0',
  `intl_pool_minutes` int DEFAULT NULL,
  `intl_pool_countries` json DEFAULT NULL,
  `free_sms` int DEFAULT '0',
  `licenses` int DEFAULT NULL,
  `ai_message_rate` decimal(10,3) NOT NULL DEFAULT '0.000' COMMENT 'Per message reply rate',
  `ai_call_rate` decimal(10,3) NOT NULL DEFAULT '0.000' COMMENT 'Per minute rate	',
  `ai_message_free_reply` int DEFAULT '0',
  `ai_call_free_minutes` int DEFAULT '0',
  `free_outbound_mms` int DEFAULT '0',
  `free_outbound_fax` int DEFAULT '0',
  `features` json DEFAULT NULL,
  `custom_plan` enum('Yes','No') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'No',
  `status` enum('A','D') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'A',
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  `deleted_at` datetime DEFAULT NULL,
  `show_on_pricing` tinyint NOT NULL DEFAULT '1',
  `sort_order` int NOT NULL DEFAULT '0',
  `is_popular` tinyint NOT NULL DEFAULT '0',
  `trial_requires_card` enum('Y','N') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Y',
  `pricing_bullets` json DEFAULT NULL,
  `product_line` enum('BUSINESS','SUPPORT','SELL','AI') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BUSINESS',
  `tier` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tier_rank` int NOT NULL DEFAULT '0',
  `billing_model` enum('PER_SEAT','POOL','QUOTE') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PER_SEAT',
  `pool_size` int DEFAULT NULL,
  `min_seats` int NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=26 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `call_rates` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `ratecard_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `destination` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dialprefix` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country_prefix` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rate` decimal(15,4) NOT NULL DEFAULT '0.0000',
  `billingblock` int DEFAULT NULL,
  `progressiveblock` int NOT NULL DEFAULT '60',
  `description` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('A','D') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'A',
  `type` enum('Landline','Mobile') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `alpha2code` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country_name` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `service` enum('CALL','DID','BUNDLE','SMS') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CALL',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `destination` (`destination`(50)),
  KEY `buyrate` (`rate`,`status`,`ratecard_uuid`,`dialprefix`)
) ENGINE=InnoDB AUTO_INCREMENT=392103 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sms_rates` (
  `id` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `ratecard_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `destination` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dialprefix` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country_prefix` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `rate` decimal(15,4) NOT NULL,
  `billingblock` int DEFAULT '60',
  `progressiveblock` int NOT NULL DEFAULT '60',
  `description` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('A','D') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'A',
  `type` enum('Landline','Mobile') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `alpha2code` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `country_name` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `service` enum('SMS','FAX','MMS') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'SMS',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `destination` (`destination`(50)),
  KEY `buyrate` (`rate`,`status`,`ratecard_uuid`,`dialprefix`)
) ENGINE=InnoDB AUTO_INCREMENT=652 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ratecards` (
  `id` int NOT NULL AUTO_INCREMENT,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `service` enum('SMS','CALL','DID','FAX','MMS') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CALL',
  `type` enum('Buy','Sell') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Buy',
  `total_rates` int NOT NULL DEFAULT '0',
  `created_by` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `providers` (
  `providerID` int NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `ratecard_uuid` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `failover_provider` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `domain` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type` enum('CALL','SMS') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'CALL',
  `status` enum('A','D') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'A' COMMENT 'A-Activated | D-Deactivated\r\n',
  `add_prefix` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `remove_prefix` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `request_mode` enum('SMPP','HTTP') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HTTP',
  `host_ip_outbound` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `host_ip_inbound` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `provider_tech` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `allow_codecs` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `calllimit` int NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`providerID`)
) ENGINE=InnoDB AUTO_INCREMENT=27 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `usage_meter` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `db_name` varchar(64) NOT NULL,
  `call_history_id` bigint NOT NULL,
  `xml_cdr_uuid` varchar(36) DEFAULT NULL,
  `company_uuid` varchar(36) DEFAULT NULL,
  `plan_uuid` varchar(36) DEFAULT NULL,
  `start_stamp` datetime DEFAULT NULL,
  `direction` varchar(10) DEFAULT NULL,
  `destination` varchar(32) DEFAULT NULL,
  `iso2` varchar(4) DEFAULT NULL,
  `dest_type` varchar(10) DEFAULT NULL,
  `klass` varchar(14) NOT NULL,
  `billsec` int NOT NULL DEFAULT '0',
  `billed_sec` int NOT NULL DEFAULT '0',
  `minutes` decimal(10,2) NOT NULL DEFAULT '0.00',
  `rate` decimal(10,4) DEFAULT NULL,
  `covered_min` decimal(10,2) NOT NULL DEFAULT '0.00',
  `would_charge` decimal(10,4) DEFAULT NULL,
  `mode` varchar(8) NOT NULL DEFAULT 'report',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_call` (`db_name`,`call_history_id`),
  KEY `k_company_cycle` (`company_uuid`,`start_stamp`),
  KEY `k_klass` (`klass`)
) ENGINE=InnoDB AUTO_INCREMENT=4753 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `usage_meter_rating_snapshots` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `db_name` varchar(64) NOT NULL,
  `call_history_id` bigint NOT NULL,
  `company_uuid` varchar(36) NOT NULL,
  `evidence_version` int NOT NULL,
  `snapshot_sha256` char(64) NOT NULL,
  `snapshot_json` longtext NOT NULL,
  `observed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_usage_rating_evidence` (`db_name`,`call_history_id`),
  KEY `k_usage_rating_company` (`company_uuid`,`observed_at`)
) ENGINE=InnoDB AUTO_INCREMENT=1589 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
