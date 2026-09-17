"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = (await queryInterface.showAllTables()).map(String);
    if (tables.includes("pbx_identity_receipts")) return;
    await queryInterface.createTable("pbx_identity_receipts", {
      tenant_id: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
      user_uuid: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
      profile_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      event_id: { type: Sequelize.CHAR(36), allowNull: false, unique: true },
      device_count: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      wrong_company_count: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      wrong_extension_count: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      integrity_status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: "ok" },
      verified_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
    });
    await queryInterface.addIndex("pbx_identity_receipts", ["integrity_status", "updated_at"], { name: "pbx_identity_receipts_status" });
  },

  async down(queryInterface) {
    const tables = (await queryInterface.showAllTables()).map(String);
    if (tables.includes("pbx_identity_receipts")) await queryInterface.dropTable("pbx_identity_receipts");
  },
};
