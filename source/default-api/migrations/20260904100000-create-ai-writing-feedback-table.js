"use strict";

/* ai_writing_feedback: one row per thumbs up/down on an AI Writing rewrite.
 *
 * Main database. DELIBERATELY STORES NO MESSAGE TEXT - only which preset was
 * rated and whether it was liked. The composer says "Rate this suggestion",
 * and a rating that went nowhere would make that a lie; but keeping the draft
 * would turn a feedback table into a store of customers' private messages,
 * which is a far worse trade than losing some analytical detail.
 *
 * `rating` is a VARCHAR rather than an ENUM on purpose: this platform's MySQL
 * runs with ANSI_QUOTES, which parses the double-quoted literals in an
 * ENUM("up","down") declaration as identifiers and fails.
 *
 * Idempotent: a database that already has the table is left alone. The table
 * was first created by hand on the production database on 2026-09-03; this
 * migration exists so a fresh deploy or a clone gets it too.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (names.includes("ai_writing_feedback")) {
      return;
    }

    await queryInterface.createTable(
      "ai_writing_feedback",
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          autoIncrement: true,
          primaryKey: true,
        },
        company_uuid: {
          type: Sequelize.STRING(36),
          allowNull: true,
        },
        user_uuid: {
          type: Sequelize.STRING(36),
          allowNull: true,
        },
        mode: {
          type: Sequelize.STRING(20),
          allowNull: false,
        },
        rating: {
          type: Sequelize.STRING(4),
          allowNull: false,
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
        },
      },
      {
        engine: "InnoDB",
        charset: "utf8mb4",
      },
    );

    await queryInterface.addIndex("ai_writing_feedback", ["mode", "rating"], {
      name: "ai_writing_feedback_mode_rating",
    });
    await queryInterface.addIndex("ai_writing_feedback", ["created_at"], {
      name: "ai_writing_feedback_created_at",
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("ai_writing_feedback");
  },
};
