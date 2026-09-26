"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable(
      "ai_knowledge_bases",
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
          unique: true,
        },
        company_uuid: {
          type: Sequelize.STRING(36),
          allowNull: false,
        },
        name: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        source_type: {
          type: Sequelize.ENUM("text", "url", "pdf", "website"),
          allowNull: false,
        },
        source_url: {
          type: Sequelize.TEXT,
          allowNull: true,
        },
        file_name: {
          type: Sequelize.STRING(255),
          allowNull: true,
        },
        raw_text: {
          type: Sequelize.TEXT("long"),
          allowNull: true,
        },
        metadata: {
          type: Sequelize.JSON,
          allowNull: true,
        },
        status: {
          type: Sequelize.ENUM("processing", "ready", "failed"),
          allowNull: false,
          defaultValue: "ready",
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
      },
      {
        engine: "InnoDB",
        charset: "utf8mb4",
        collate: "utf8mb4_unicode_ci",
      },
    );

    await queryInterface.createTable(
      "ai_knowledge_chunks",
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
          unique: true,
        },
        company_uuid: {
          type: Sequelize.STRING(36),
          allowNull: false,
        },
        knowledge_base_uuid: {
          type: Sequelize.STRING(36),
          allowNull: false,
        },
        chunk_index: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
        },
        content: {
          type: Sequelize.TEXT("long"),
          allowNull: false,
        },
        metadata: {
          type: Sequelize.JSON,
          allowNull: true,
        },
        token_count: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
        },
        embedding_status: {
          type: Sequelize.ENUM("pending", "indexed", "failed"),
          allowNull: false,
          defaultValue: "pending",
        },
        vector_key: {
          type: Sequelize.STRING(255),
          allowNull: true,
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
      },
      {
        engine: "InnoDB",
        charset: "utf8mb4",
        collate: "utf8mb4_unicode_ci",
      },
    );

    // Non-unique helper indexes are intentionally not added here because the
    // deployed tenant DB user does not have INDEX privilege.
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("ai_knowledge_chunks");
    await queryInterface.dropTable("ai_knowledge_bases");
  },
};
