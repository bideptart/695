"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable(
      "ai_chat_agents_new",
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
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
          defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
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
        integration_uuid: {
          type: Sequelize.STRING(36),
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
        widgetHeaderColor: {
          type: Sequelize.STRING(100),
          allowNull: true,
        },
        widgetBubbleBackground: {
          type: Sequelize.STRING(50),
          allowNull: true,
        },
        widgetBubbleTextColor: {
          type: Sequelize.STRING(50),
          allowNull: true,
        },
        widgetIconColor: {
          type: Sequelize.STRING(50),
          allowNull: true,
        },
        widgetSendButtonColor: {
          type: Sequelize.STRING(50),
          allowNull: true,
        },
        widgetLoaderColor: {
          type: Sequelize.STRING(50),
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
          allowNull: true,
        },
        did_uuid: {
          type: Sequelize.JSON(),
          allowNull: true,
        },
        useMessageExactly: {
          type: Sequelize.TINYINT(1),
          allowNull: true,
          defaultValue: 0,
        },
        forward_call_actions: {
          type: Sequelize.JSON,
          allowNull: true,
        },
      },
      {
        engine: "InnoDB",
        charset: "utf8mb4",
        collate: "utf8mb4_unicode_ci",
      },
    );
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("ai_chat_agents_new");
  },
};
