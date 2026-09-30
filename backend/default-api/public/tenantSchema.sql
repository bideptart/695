-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Feb 05, 2025 at 06:33 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

CREATE TABLE IF NOT EXISTS `ai_chat_agents_new` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `uuid` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `company_uuid` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `agent_uuid` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `agentName` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `agentType` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `systemPrompt` text COLLATE utf8mb4_unicode_ci,
  `additionalSystemPrompt` text COLLATE utf8mb4_unicode_ci,
  `firstMessage` text COLLATE utf8mb4_unicode_ci,
  `widgetHeaderColor` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `widgetBubbleBackground` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `widgetBubbleTextColor` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `widgetIconColor` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `widgetSendButtonColor` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `widgetLoaderColor` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `language` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `agentVoice` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `text_uuid` json DEFAULT NULL,
  `url_uuid` json DEFAULT NULL,
  `pdf_uuid` json DEFAULT NULL,
  `site_uuid` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `did_uuid` json DEFAULT NULL,
  `useMessageExactly` tinyint(1) DEFAULT '0',
  `forward_call_actions` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=1 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `ai_receptionists` DROP `text_uuid`, DROP `url_uuid`, DROP `pdf_uuid`, DROP `did_uuid`;
ALTER TABLE `ai_receptionists` ADD `text_uuid` JSON NULL DEFAULT NULL AFTER `useMessageExactly`, ADD `url_uuid` JSON NULL DEFAULT NULL AFTER `text_uuid`, ADD `pdf_uuid` JSON NULL DEFAULT NULL AFTER `url_uuid`;
ALTER TABLE `ai_receptionists` ADD `did_uuid` JSON NULL AFTER `agent_uuid`;

ALTER TABLE `ai_chat_agents_new` DROP `text_uuid`, DROP `url_uuid`, DROP `pdf_uuid`, DROP `did_uuid`;
ALTER TABLE `ai_chat_agents_new` ADD `text_uuid` JSON NULL DEFAULT NULL AFTER `useMessageExactly`, ADD `url_uuid` JSON NULL DEFAULT NULL AFTER `text_uuid`, ADD `pdf_uuid` JSON NULL DEFAULT NULL AFTER `url_uuid`;
ALTER TABLE `ai_chat_agents_new` ADD `did_uuid` JSON NULL AFTER `agent_uuid`;

COMMIT;
