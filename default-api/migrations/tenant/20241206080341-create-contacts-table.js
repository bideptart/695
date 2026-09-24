"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable("contacts", {
      id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: Sequelize.STRING(36),
        allowNull: false,
        unique: true
      },
      user_uuid: {
        type: Sequelize.STRING(36),
        allowNull: false,
      },
      name: {
        type: Sequelize.STRING(50),
        allowNull: false,
      },
      email: {
        type: Sequelize.STRING(50),
        allowNull: true,
        unique: true
      },
      phone: {
        type: Sequelize.STRING(15),
        allowNull: false,
        unique: true
      },
      address: {
        type: Sequelize.STRING(255),
        allowNull: true,
      },
      country: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      state: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      city: {
        type: Sequelize.STRING(40),
        allowNull: true,
      },
      zip: {
        type: Sequelize.STRING(10),
        allowNull: true,
      },
      profile: {
        type: Sequelize.STRING(150),
        allowNull: true,
      },
      favourite: {
        type: Sequelize.TINYINT,
        defaultValue: 0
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
    await queryInterface.dropTable("contacts");
  },
};
