"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("ai_receptionists", {
      id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: Sequelize.STRING(36),
        allowNull: false,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn("now"),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn("now"),
        onUpdate: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      deleted_at: {
        type: Sequelize.DATE,
        allowNull: true,
        defaultValue: null,
      },
      status: {
        type: Sequelize.ENUM("active", "inactive"),
        allowNull: false,
        defaultValue: "active",
      },
      company_uuid: {
        type: Sequelize.STRING(36),
        allowNull: false,
      },
      agent_uuid: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      did_uuid: {
        type: Sequelize.JSON(),
        allowNull: true,
      },
      agentName: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      agentType: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      company: {
        type: Sequelize.STRING(100),
        allowNull: true,
        defaultValue: null,
      },
      role: {
        type: Sequelize.STRING(100),
        allowNull: true,
        defaultValue: null,
      },
      description: {
        type: Sequelize.STRING(255),
        allowNull: true,
        defaultValue: null,
      },
      systemPrompt: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      additionalSystemPrompt: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      firstMessage: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      language: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      agentVoice: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      useMessageExactly: {
        type: Sequelize.TINYINT,
        allowNull: false,
        defaultValue: 1,
      },
      text_uuid: {
        type: Sequelize.JSON(),
        allowNull: true,
      },
      url_uuid: {
        type: Sequelize.JSON(),
        allowNull: true,
      },
      pdf_uuid: {
        type: Sequelize.JSON(),
        allowNull: true,
      },
      site_uuid: {
        type: Sequelize.STRING(36),
        allowNull: false,
      },
      forward_call_actions: {
        type: Sequelize.JSON,
        allowNull: true,
      },
    }, {
      engine: "InnoDB",
      charset: "utf8mb4",
      collate: "utf8mb4_unicode_ci",
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("ai_receptionists");
  },
};
