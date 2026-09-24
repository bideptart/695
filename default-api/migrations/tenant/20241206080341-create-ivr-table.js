"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("ivrs", {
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
      created_by: {
        type: Sequelize.STRING(36),
        allowNull: true,
      },
      name: {
        type: Sequelize.STRING(30),
        allowNull: true,
      },
      greetings: {
        type: Sequelize.TEXT(),
        allowNull: true,
      },
      settings: {
        type: Sequelize.TEXT(),
        allowNull: true,
      },
      greeting_short: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      invalid_sound: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      no_input_sound: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      exit_sound: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      confirm_macro: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      confirm_key: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      confirm_attempts: {
        type: Sequelize.STRING(20),
        allowNull: true,
      },
      inter_digit_timeout: {
        type: Sequelize.INTEGER,
        allowNull: true,
        defaultValue: 0,
      },
      max_failures: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      max_timeouts: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      exec_on_max_failures: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      exec_on_max_timeouts: {
        type: Sequelize.STRING(100),
        allowNull: true,
      },
      timeout_limit: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      ivr_option: {
        type: Sequelize.JSON,
        allowNull: true,
      },
      generic_keys: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      language: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      site: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      did_number: {
        type: Sequelize.STRING(15),
        allowNull: true,
      },
      extension: {
        type: Sequelize.STRING(6),
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: true,
        defaultValue: Sequelize.fn("now"),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: true,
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
    await queryInterface.dropTable("ivrs");
  },
};
