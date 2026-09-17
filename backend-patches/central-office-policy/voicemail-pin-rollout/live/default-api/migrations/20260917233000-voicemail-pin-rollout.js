"use strict";

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  return tables
    .map((value) => String(typeof value === "string" ? value : value.tableName || value.table_name || "").toLowerCase())
    .includes(tableName.toLowerCase());
}

async function up(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, "voicemail_pin_rollout_policies"))) {
    await queryInterface.createTable("voicemail_pin_rollout_policies", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      required: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      enforce_after: { type: Sequelize.DATE, allowNull: true },
      version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, defaultValue: 1 },
      updated_by: { type: Sequelize.STRING(36), allowNull: true },
      updated_by_name: { type: Sequelize.STRING(120), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    }, { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" });
    await queryInterface.addIndex("voicemail_pin_rollout_policies", ["company_uuid"], {
      unique: true,
      name: "voicemail_pin_rollout_company_uq",
    });
  }

  if (!(await tableExists(queryInterface, "voicemail_pin_rollout_history"))) {
    await queryInterface.createTable("voicemail_pin_rollout_history", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      event_id: { type: Sequelize.STRING(36), allowNull: false },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      version: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false },
      actor_uuid: { type: Sequelize.STRING(36), allowNull: true },
      actor_name: { type: Sequelize.STRING(120), allowNull: true },
      before_state: { type: Sequelize.JSON, allowNull: true },
      after_state: { type: Sequelize.JSON, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    }, { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" });
    await queryInterface.addIndex("voicemail_pin_rollout_history", ["company_uuid", "version"], {
      unique: true,
      name: "voicemail_pin_rollout_history_company_version_uq",
    });
    await queryInterface.addIndex("voicemail_pin_rollout_history", ["event_id"], {
      unique: true,
      name: "voicemail_pin_rollout_history_event_uq",
    });
  }

  if (!(await tableExists(queryInterface, "voicemail_pin_reminders"))) {
    await queryInterface.createTable("voicemail_pin_reminders", {
      id: { type: Sequelize.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      company_uuid: { type: Sequelize.STRING(36), allowNull: false },
      user_uuid: { type: Sequelize.STRING(36), allowNull: false },
      reminder_count: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      last_reminded_at: { type: Sequelize.DATE, allowNull: true },
      last_reminded_by: { type: Sequelize.STRING(36), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    }, { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" });
    await queryInterface.addIndex("voicemail_pin_reminders", ["company_uuid", "user_uuid"], {
      unique: true,
      name: "voicemail_pin_reminders_company_user_uq",
    });
    await queryInterface.addIndex("voicemail_pin_reminders", ["company_uuid", "last_reminded_at"], {
      name: "voicemail_pin_reminders_company_last_idx",
    });
  }
}

async function down(queryInterface) {
  if (await tableExists(queryInterface, "voicemail_pin_reminders")) {
    await queryInterface.dropTable("voicemail_pin_reminders");
  }
  if (await tableExists(queryInterface, "voicemail_pin_rollout_history")) {
    await queryInterface.dropTable("voicemail_pin_rollout_history");
  }
  if (await tableExists(queryInterface, "voicemail_pin_rollout_policies")) {
    await queryInterface.dropTable("voicemail_pin_rollout_policies");
  }
}

module.exports = { up, down, tableExists };
