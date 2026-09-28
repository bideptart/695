"use strict";

module.exports = {
  up: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      // Tenant DB without call_history table - skip safely.
      return;
    }

    const hasSentiment = Boolean(table.sentiment);
    const hasRecordingFile = Boolean(table.recording_file);
    const hasAiSessionId = Boolean(table.ai_session_id);
    const hasAiAgentId = Boolean(table.ai_agent_id);
    const hasConversationalSessionId = Boolean(table.conversational_session_id);
    const hasDataSessionId = Boolean(table.data_session_id);
    const hasSentimentScore = Boolean(table.sentiment_score);
    const hasCost = Boolean(table.cost);
    const hasCharge = Boolean(table.charge);
    const hasCsat = Boolean(table.csat);
    const hasCrm = Boolean(table.crm);
    const hasDisplayCallerNumber = Boolean(table.display_caller_number);
    const hasKeywords = Boolean(table.keywords);
    const hasContactType = Boolean(table.contact_type);

    if (!hasCrm) {
      if (table.campaign_type) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `crm` VARCHAR(15) NULL AFTER `campaign_type`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `crm` VARCHAR(15) NULL"
        );
      }
    }

    if (!hasDisplayCallerNumber) {
      if (table.caller_id_number) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `display_caller_number` VARCHAR(16) NULL AFTER `caller_id_number`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `display_caller_number` VARCHAR(16) NULL"
        );
      }
    }

    // Rename legacy columns to new names when present.
    if (!hasAiSessionId && hasConversationalSessionId) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `conversational_session_id` `ai_session_id` VARCHAR(100) NULL"
      );
    }

    if (!hasAiAgentId && hasDataSessionId) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `data_session_id` `ai_agent_id` VARCHAR(100) NULL"
      );
    }

    const tableAfterLegacyRename = await queryInterface.describeTable("call_history");
    const hasAiSessionIdAfterRename = Boolean(tableAfterLegacyRename.ai_session_id);
    const hasAiAgentIdAfterRename = Boolean(tableAfterLegacyRename.ai_agent_id);

    // Ensure ai_session_id exists (expected after recording_file).
    if (!hasAiSessionIdAfterRename) {
      if (hasRecordingFile) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `ai_session_id` VARCHAR(100) NULL AFTER `recording_file`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `ai_session_id` VARCHAR(100) NULL"
        );
      }
    }

    // Ensure ai_agent_id exists (expected after ai_session_id).
    if (!hasAiAgentIdAfterRename) {
      const tableAfterAiSessionAdd = await queryInterface.describeTable("call_history");
      if (tableAfterAiSessionAdd.ai_session_id) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `ai_agent_id` VARCHAR(100) NULL AFTER `ai_session_id`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `ai_agent_id` VARCHAR(100) NULL"
        );
      }
    }

    if (!hasSentiment) {
      const tableAfterAiAgentAdd = await queryInterface.describeTable("call_history");
      if (tableAfterAiAgentAdd.ai_agent_id) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `sentiment` VARCHAR(15) NULL AFTER `ai_agent_id`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `sentiment` VARCHAR(15) NULL"
        );
      }
    }

    const tableAfterSentimentAdd = await queryInterface.describeTable("call_history");
    if (!hasKeywords) {
      // Keep keywords grouped with the AI analysis fields.
      if (tableAfterSentimentAdd.sentiment_score) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `keywords` VARCHAR(100) NULL AFTER `sentiment_score`"
        );
      } else if (tableAfterSentimentAdd.sentiment) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `keywords` VARCHAR(100) NULL AFTER `sentiment`"
        );
      } else if (tableAfterSentimentAdd.ai_agent_id) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `keywords` VARCHAR(100) NULL AFTER `ai_agent_id`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `keywords` VARCHAR(100) NULL"
        );
      }
    }

    const tableAfterKeywordsAdd = await queryInterface.describeTable("call_history");
    if (!hasContactType) {
      // Keep contact_type immediately after keywords.
      if (tableAfterKeywordsAdd.keywords) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `contact_type` VARCHAR(100) NULL AFTER `keywords`"
        );
      } else if (tableAfterKeywordsAdd.sentiment_score) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `contact_type` VARCHAR(100) NULL AFTER `sentiment_score`"
        );
      } else if (tableAfterKeywordsAdd.sentiment) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `contact_type` VARCHAR(100) NULL AFTER `sentiment`"
        );
      } else if (tableAfterKeywordsAdd.ai_agent_id) {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `contact_type` VARCHAR(100) NULL AFTER `ai_agent_id`"
        );
      } else {
        await queryInterface.sequelize.query(
          "ALTER TABLE `call_history` ADD COLUMN `contact_type` VARCHAR(100) NULL"
        );
      }
    }

    // Keep sentiment_score immediately after sentiment with normalized type/default/nullability.
    if (hasSentimentScore) {
      // Some tenants have legacy zero datetime values that fail ALTER under strict SQL modes.
      if (table.answer_stamp) {
        await queryInterface.sequelize.query(
          "UPDATE IGNORE `call_history` SET `answer_stamp` = NULL WHERE CAST(`answer_stamp` AS CHAR(19)) = '0000-00-00 00:00:00'"
        );
      }

      if (table.end_stamp) {
        await queryInterface.sequelize.query(
          "UPDATE IGNORE `call_history` SET `end_stamp` = NULL WHERE CAST(`end_stamp` AS CHAR(19)) = '0000-00-00 00:00:00'"
        );
      }

      if (table.seen_at) {
        await queryInterface.sequelize.query(
          "UPDATE IGNORE `call_history` SET `seen_at` = NULL WHERE CAST(`seen_at` AS CHAR(19)) = '0000-00-00 00:00:00'"
        );
      }

      // Normalize invalid / non-numeric score values to 0 first.
      await queryInterface.sequelize.query(
        "UPDATE IGNORE `call_history` SET `sentiment_score` = 0 WHERE `sentiment_score` IS NULL OR TRIM(CAST(`sentiment_score` AS CHAR)) = '' OR LOWER(TRIM(CAST(`sentiment_score` AS CHAR))) IN ('nan','inf','-inf','infinity','-infinity') OR TRIM(CAST(`sentiment_score` AS CHAR)) NOT REGEXP '^-?[0-9]+(\\\\.[0-9]+)?$'"
      );

      // Round to 2 decimals and clamp to DECIMAL(6,2) range before column type change.
      await queryInterface.sequelize.query(
        "UPDATE IGNORE `call_history` SET `sentiment_score` = LEAST(9999.99, GREATEST(-9999.99, ROUND(CAST(TRIM(CAST(`sentiment_score` AS CHAR)) AS DECIMAL(20,8)), 2))) WHERE TRIM(CAST(`sentiment_score` AS CHAR)) REGEXP '^-?[0-9]+(\\\\.[0-9]+)?$'"
      );

      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` MODIFY COLUMN `sentiment_score` DECIMAL(6,2) NOT NULL DEFAULT 0 AFTER `sentiment`"
      );
    }

    if (hasCost) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `cost` `cost` DECIMAL(15,3) NOT NULL DEFAULT '0.000'"
      );
    }

    if (hasCharge) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `charge` `charge` DECIMAL(15,3) NOT NULL DEFAULT '0.000'"
      );
    }

    if (!hasCsat) {
      const tableAfterCallHistoryUpdates = await queryInterface.describeTable("call_history");
      const position = tableAfterCallHistoryUpdates.sentiment_score
        ? " AFTER `sentiment_score`"
        : tableAfterCallHistoryUpdates.keywords
          ? " AFTER `keywords`"
          : "";

      await queryInterface.sequelize.query(
        `ALTER TABLE \`call_history\` ADD COLUMN \`csat\` DECIMAL(15,4) NULL${position}`
      );
    }
  },

  down: async (queryInterface) => {
    let table;
    try {
      table = await queryInterface.describeTable("call_history");
    } catch (error) {
      return;
    }

    if (table.contact_type) {
      await queryInterface.removeColumn("call_history", "contact_type");
    }

    if (table.csat) {
      await queryInterface.removeColumn("call_history", "csat");
    }

    if (table.keywords) {
      await queryInterface.removeColumn("call_history", "keywords");
    }

    if (table.sentiment) {
      await queryInterface.removeColumn("call_history", "sentiment");
    }

    if (table.cost) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `cost` `cost` DECIMAL(15,4) NOT NULL DEFAULT '0.0000'"
      );
    }

    if (table.charge) {
      await queryInterface.sequelize.query(
        "ALTER TABLE `call_history` CHANGE COLUMN `charge` `charge` DECIMAL(15,2) NOT NULL DEFAULT '0.00'"
      );
    }
  },
};
