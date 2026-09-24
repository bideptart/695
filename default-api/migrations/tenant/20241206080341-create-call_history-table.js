"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("call_history", {
      id: {
        type: Sequelize.BIGINT.UNSIGNED,
        allowNull: false,
        primaryKey: true,
        autoIncrement: true,
      },
      xml_cdr_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      domain_name: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      accountcode: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      site_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      context: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      direction: {
        type: Sequelize.STRING(10),
        allowNull: true,
      },
      contact_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      contact_name: {
        type: Sequelize.STRING(30),
        allowNull: true,
      },
      caller_id_number: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      display_caller_number: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      caller_destination: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      destination_number: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      forward_type: {
        type: Sequelize.ENUM(
          "IVR",
          "EXTENSION",
          "PHONE",
          "NUMBER",
          "GROUP",
          "DEPARTMENT",
          "VOICEMAIL",
          "CAMPAIGN",
          "QUEUE",
          "HANGUP",
          "CONFERENCE",
          "MESSAGE",
          "VOICEMAILGROUP",
          "AI"
        ),
        allowNull: true,
      },
      forward_value: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      forward_name: {
        type: Sequelize.STRING(25),
        allowNull: true,
      },
      sipcall_id: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      campaign_number_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      campaign_type: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      crm: {
        type: Sequelize.STRING(15),
        allowNull: true,
      },
      extension: {
        type: Sequelize.STRING(16),
        allowNull: true,
      },
      did_name: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      members: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      is_voicemail: {
        type: Sequelize.TINYINT,
        allowNull: false,
        defaultValue: 0,
        comment: "0 - NO | 1 - YES",
      },
      start_stamp: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      answer_stamp: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      end_stamp: {
        type: Sequelize.DATE,
        allowNull: true,
      },
      duration: {
        type: Sequelize.BIGINT,
        allowNull: false,
        defaultValue: 0,
      },
      recording_duration: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      is_missed: {
        type: Sequelize.TINYINT,
        allowNull: false,
        defaultValue: 0,
      },
      billsec: {
        type: Sequelize.INTEGER,
        allowNull: true,
        defaultValue: 0,
      },
      bridge_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      remote_media_ip: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      waitsec: {
        type: Sequelize.STRING(10),
        allowNull: true,
      },
      digits_dialed: {
        type: Sequelize.STRING(10),
        allowNull: true,
      },
      hangup_cause: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      cost: {
        type: Sequelize.DECIMAL(15, 3),
        allowNull: false,
        defaultValue: "0.000",
      },
      charge: {
        type: Sequelize.DECIMAL(15, 3),
        allowNull: false,
        defaultValue: "0.000",
      },
      destination_name: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      recording_file: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      ai_session_id: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      ai_agent_id: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      sentiment: {
        type: Sequelize.STRING(15),
        allowNull: true,
      },
      sentiment_score: {
        type: Sequelize.DECIMAL(6, 2),
        allowNull: false,
        defaultValue: 0,
      },
      csat: {
        type: Sequelize.DECIMAL(15, 4),
        allowNull: true,
      },
      keywords: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      contact_type: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      hold_time: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      b_leg_uuid: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      context_path: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      wrap_up_start_time: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      wrap_up_end_time: {
        type: Sequelize.STRING(50),
        allowNull: true,
      },
      size: {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: "0",
      },
      is_deleted: {
        type: Sequelize.ENUM("Y", "N"),
        allowNull: false,
        defaultValue: "N",
      },
      push_status: {
        type: Sequelize.ENUM("Y", "N"),
        allowNull: false,
        defaultValue: "N",
      },
      status: {
        type: Sequelize.STRING(30),
        allowNull: true,
      },
      call_flow: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      transcript_file: {
        type: Sequelize.STRING(52),
        allowNull: true,
      },
      seen_at: {
        type: Sequelize.DATE,
        allowNull: true,
      },
    }, {
      engine: "InnoDB",
      charset: "utf8mb4",
      collate: "utf8mb4_unicode_ci",
    });
  },
  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable("call_history");
  },
};
