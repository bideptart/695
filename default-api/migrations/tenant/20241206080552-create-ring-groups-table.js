"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("ring_groups", {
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
      site: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      name: {
        type: Sequelize.STRING(30),
        allowNull: true,
      },
      created_by: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      manager: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      members: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      description: {
        type: Sequelize.TEXT(),
        allowNull: true,
      },
      caller_id: {
        type: Sequelize.TEXT(),
        allowNull: true,
      },
      extension: {
        type: Sequelize.STRING(6),
        allowNull: true,
      },
      forward_call_actions: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      missed_call_sms_settings: {
        type: Sequelize.TEXT,
        allowNull: true,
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
        onUpdate: Sequelize.literal("CURRENT_TIMESTAMP")
      },
    }, {
      engine: "InnoDB",
      charset: "utf8mb4",
      collate: "utf8mb4_unicode_ci",
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable("ring_groups");
  },
};
