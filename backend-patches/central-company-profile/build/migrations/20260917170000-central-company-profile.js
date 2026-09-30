"use strict";

const VERSION_COLUMN = "company_profile_version";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables
    .map((value) => String(typeof value === "string" ? value : value.tableName || value.table_name || "").toLowerCase())
    .includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  const companies = await queryInterface.describeTable("companies");
  if (!Object.keys(companies).some((name) => name.toLowerCase() === VERSION_COLUMN)) {
    await queryInterface.addColumn("companies", VERSION_COLUMN, {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    });
  }

  if (!(await tableExists(queryInterface, "company_profile_history"))) {
    await queryInterface.createTable("company_profile_history", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      company_profile_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      actor_type: { type: Sequelize.STRING(32), allowNull: false },
      actor_uuid: { type: Sequelize.STRING(36), allowNull: true },
      correlation_id: { type: Sequelize.STRING(36), allowNull: false },
      changed_fields: { type: Sequelize.JSON, allowNull: false },
      before_state: { type: Sequelize.JSON, allowNull: false },
      after_state: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex(
      "company_profile_history",
      ["company_uuid", "company_profile_version"],
      { unique: true, name: "company_profile_history_company_version_uq" },
    );
  }

  if (!(await tableExists(queryInterface, "domain_outbox"))) {
    throw new Error("central company profile requires the existing domain_outbox migration");
  }
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "company_profile_history")) {
    await queryInterface.dropTable("company_profile_history");
  }
  const companies = await queryInterface.describeTable("companies");
  if (Object.keys(companies).some((name) => name.toLowerCase() === VERSION_COLUMN)) {
    await queryInterface.removeColumn("companies", VERSION_COLUMN);
  }
}

module.exports = { up, down, tableExists, VERSION_COLUMN };
