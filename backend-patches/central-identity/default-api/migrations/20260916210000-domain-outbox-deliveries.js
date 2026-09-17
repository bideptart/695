"use strict";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables
    .map((value) => String(typeof value === "string" ? value : value.tableName || value.table_name || "").toLowerCase())
    .includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, "domain_outbox_deliveries")) return;
  await queryInterface.createTable("domain_outbox_deliveries", {
    id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
    event_id: { type: Sequelize.STRING(36), allowNull: false },
    consumer_key: { type: Sequelize.STRING(64), allowNull: false },
    status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "pending" },
    attempts: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    available_at: { type: Sequelize.DATE, allowNull: false },
    locked_at: { type: Sequelize.DATE, allowNull: true },
    lock_token: { type: Sequelize.STRING(36), allowNull: true },
    delivered_at: { type: Sequelize.DATE, allowNull: true },
    response_code: { type: Sequelize.INTEGER.UNSIGNED, allowNull: true },
    last_error: { type: Sequelize.TEXT, allowNull: true },
    created_at: { type: Sequelize.DATE, allowNull: false },
    updated_at: { type: Sequelize.DATE, allowNull: false },
  });
  await queryInterface.addIndex("domain_outbox_deliveries", ["event_id", "consumer_key"], {
    unique: true,
    name: "domain_outbox_delivery_event_consumer_uq",
  });
  await queryInterface.addIndex("domain_outbox_deliveries", ["status", "available_at", "id"], {
    name: "domain_outbox_delivery_dispatch_idx",
  });
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "domain_outbox_deliveries")) {
    await queryInterface.dropTable("domain_outbox_deliveries");
  }
}

module.exports = { up, down, tableExists };
