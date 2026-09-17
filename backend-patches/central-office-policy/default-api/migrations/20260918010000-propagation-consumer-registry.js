"use strict";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables
    .map((value) => String(typeof value === "string" ? value : value.tableName || value.table_name || "").toLowerCase())
    .includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, "domain_outbox_consumer_registry")) return;
  await queryInterface.createTable("domain_outbox_consumer_registry", {
    id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    event_type: { type: Sequelize.STRING(128), allowNull: false },
    consumer_key: { type: Sequelize.STRING(64), allowNull: false },
    last_seen_at: { type: Sequelize.DATE, allowNull: false },
    created_at: { type: Sequelize.DATE, allowNull: false },
    updated_at: { type: Sequelize.DATE, allowNull: false },
  });
  await queryInterface.addIndex(
    "domain_outbox_consumer_registry",
    ["event_type", "consumer_key"],
    { unique: true, name: "domain_outbox_consumer_registry_event_consumer_uq" },
  );
  await queryInterface.addIndex(
    "domain_outbox_consumer_registry",
    ["last_seen_at"],
    { name: "domain_outbox_consumer_registry_seen_idx" },
  );
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "domain_outbox_consumer_registry")) {
    await queryInterface.dropTable("domain_outbox_consumer_registry");
  }
}

module.exports = { up, down, tableExists };
