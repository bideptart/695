"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = (await queryInterface.showAllTables()).map(String);
    if (tables.includes("pbx_office_policy_receipts")) return;
    await queryInterface.createTable("pbx_office_policy_receipts", {
      tenant_id: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
      site_uuid: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
      section: { type: Sequelize.STRING(40), allowNull: false, primaryKey: true },
      section_uuid: { type: Sequelize.STRING(36), allowNull: false },
      policy_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      central_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      event_id: { type: Sequelize.CHAR(36), allowNull: false, unique: true },
      integrity_status: { type: Sequelize.STRING(16), allowNull: false, defaultValue: "ok" },
      verified_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
    });
    await queryInterface.addIndex("pbx_office_policy_receipts", ["integrity_status", "updated_at"], {
      name: "pbx_office_policy_receipts_status",
    });
  },

  async down(queryInterface) {
    const tables = (await queryInterface.showAllTables()).map(String);
    if (tables.includes("pbx_office_policy_receipts")) await queryInterface.dropTable("pbx_office_policy_receipts");
  },
};
