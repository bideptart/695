"use strict";

const PROFILE_VERSION = "profile_version";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables.map((v) => String(typeof v === "string" ? v : v.tableName || v.table_name || "").toLowerCase()).includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  const users = await queryInterface.describeTable("users");
  if (!Object.keys(users).some((name) => name.toLowerCase() === PROFILE_VERSION)) {
    await queryInterface.addColumn("users", PROFILE_VERSION, {
      type: Sequelize.BIGINT.UNSIGNED,
      allowNull: false,
      defaultValue: 1,
    });
  }

  if (!(await tableExists(queryInterface, "identity_profile_history"))) {
    await queryInterface.createTable("identity_profile_history", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      tenant_id: { type: Sequelize.STRING(36), allowNull: false },
      user_uuid: { type: Sequelize.STRING(36), allowNull: false },
      profile_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      actor_type: { type: Sequelize.STRING(32), allowNull: false },
      actor_uuid: { type: Sequelize.STRING(36), allowNull: true },
      correlation_id: { type: Sequelize.STRING(36), allowNull: false },
      changed_fields: { type: Sequelize.JSON, allowNull: false },
      before_state: { type: Sequelize.JSON, allowNull: false },
      after_state: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("identity_profile_history", ["tenant_id", "user_uuid", "profile_version"], {
      unique: true,
      name: "identity_profile_history_tenant_user_version_uq",
    });
  }

  if (!(await tableExists(queryInterface, "domain_outbox"))) {
    await queryInterface.createTable("domain_outbox", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false, unique: true },
      event_type: { type: Sequelize.STRING(128), allowNull: false },
      tenant_id: { type: Sequelize.STRING(36), allowNull: false },
      aggregate_type: { type: Sequelize.STRING(64), allowNull: false },
      aggregate_id: { type: Sequelize.STRING(36), allowNull: false },
      aggregate_version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      correlation_id: { type: Sequelize.STRING(36), allowNull: false },
      payload: { type: Sequelize.JSON, allowNull: false },
      status: { type: Sequelize.STRING(24), allowNull: false, defaultValue: "pending" },
      attempts: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      available_at: { type: Sequelize.DATE, allowNull: false },
      locked_at: { type: Sequelize.DATE, allowNull: true },
      published_at: { type: Sequelize.DATE, allowNull: true },
      last_error: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("domain_outbox", ["status", "available_at", "id"], {
      name: "domain_outbox_dispatch_idx",
    });
    await queryInterface.addIndex("domain_outbox", ["aggregate_type", "aggregate_id", "aggregate_version", "event_type"], {
      unique: true,
      name: "domain_outbox_aggregate_version_type_uq",
    });
    await queryInterface.addIndex("domain_outbox", ["tenant_id", "created_at"], {
      name: "domain_outbox_tenant_created_idx",
    });
  }
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "domain_outbox")) await queryInterface.dropTable("domain_outbox");
  if (await tableExists(queryInterface, "identity_profile_history")) await queryInterface.dropTable("identity_profile_history");
  const users = await queryInterface.describeTable("users");
  if (Object.keys(users).some((name) => name.toLowerCase() === PROFILE_VERSION)) {
    await queryInterface.removeColumn("users", PROFILE_VERSION);
  }
}

module.exports = { up, down, tableExists, PROFILE_VERSION };
