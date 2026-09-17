"use strict";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables
    .map((value) => String(typeof value === "string" ? value : value.tableName || value.table_name || "").toLowerCase())
    .includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, "site_policy_sections"))) {
    await queryInterface.createTable("site_policy_sections", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      uuid: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      site_uuid: { type: Sequelize.STRING(36), allowNull: false },
      section: { type: Sequelize.STRING(64), allowNull: false },
      settings: { type: Sequelize.JSON, allowNull: false },
      version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, defaultValue: 1 },
      updated_by: { type: Sequelize.STRING(36), allowNull: true },
      updated_by_name: { type: Sequelize.STRING(120), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    }, { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" });
    await queryInterface.addIndex("site_policy_sections", ["site_uuid", "section"], {
      unique: true,
      name: "site_policy_sections_site_section_uq",
    });
    await queryInterface.addIndex("site_policy_sections", ["company_uuid", "site_uuid"], {
      name: "site_policy_sections_company_site_idx",
    });
  }

  if (!(await tableExists(queryInterface, "site_policy_history"))) {
    await queryInterface.createTable("site_policy_history", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      section_uuid: { type: Sequelize.STRING(36), allowNull: false },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      site_uuid: { type: Sequelize.STRING(36), allowNull: false },
      section: { type: Sequelize.STRING(64), allowNull: false },
      version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      actor_uuid: { type: Sequelize.STRING(36), allowNull: true },
      actor_name: { type: Sequelize.STRING(120), allowNull: true },
      correlation_id: { type: Sequelize.STRING(36), allowNull: false },
      before_state: { type: Sequelize.JSON, allowNull: true },
      after_state: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    }, { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" });
    await queryInterface.addIndex("site_policy_history", ["site_uuid", "section", "version"], {
      unique: true,
      name: "site_policy_history_site_section_version_uq",
    });
  }

  if (!(await tableExists(queryInterface, "domain_outbox"))) {
    throw new Error("central office policy requires the existing domain_outbox migration");
  }
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "site_policy_history")) {
    await queryInterface.dropTable("site_policy_history");
  }
  if (await tableExists(queryInterface, "site_policy_sections")) {
    await queryInterface.dropTable("site_policy_sections");
  }
}

module.exports = { up, down, tableExists };
