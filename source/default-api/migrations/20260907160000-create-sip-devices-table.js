"use strict";

/* sip_devices: one row per physical desk phone (Yealink, Poly, later others).
 *
 * Main database. Holds the phone's own SIP secret (never the person's login
 * password) and the HTTP Basic secret it presents to the provisioning server.
 * mac_address is 12 bare lowercase hex digits and is unique across every
 * company: a phone can belong to one account at a time, which is also what
 * every vendor's redirect service enforces.
 *
 * Text columns instead of ENUM on purpose: this MySQL runs with ANSI_QUOTES.
 * Mirrored by SipDeviceService.CREATE_TABLE_SQL, which creates the table on
 * first use so a box that never runs migrations still works. Idempotent.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (names.includes("sip_devices")) return;

    await queryInterface.createTable(
      "sip_devices",
      {
        id: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.STRING(36), allowNull: false },
        company_uuid: { type: Sequelize.STRING(36), allowNull: false },
        user_uuid: { type: Sequelize.STRING(36), allowNull: true },
        site_uuid: { type: Sequelize.STRING(36), allowNull: true },
        mac_address: { type: Sequelize.STRING(12), allowNull: false },
        serial_number: { type: Sequelize.STRING(64), allowNull: true },
        vendor: { type: Sequelize.STRING(20), allowNull: false },
        model: { type: Sequelize.STRING(40), allowNull: false },
        label: { type: Sequelize.STRING(100), allowNull: true },
        sip_username: { type: Sequelize.STRING(40), allowNull: true },
        sip_password: { type: Sequelize.STRING(64), allowNull: false },
        prov_username: { type: Sequelize.STRING(40), allowNull: false },
        prov_password: { type: Sequelize.STRING(64), allowNull: false },
        status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "pending" },
        last_seen_at: { type: Sequelize.DATE, allowNull: true },
        last_user_agent: { type: Sequelize.STRING(120), allowNull: true },
        last_ip: { type: Sequelize.STRING(45), allowNull: true },
        provisioned_at: { type: Sequelize.DATE, allowNull: true },
        rps_pushed_at: { type: Sequelize.DATE, allowNull: true },
        rps_error: { type: Sequelize.STRING(255), allowNull: true },
        created_by: { type: Sequelize.STRING(36), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
        },
        deleted_at: { type: Sequelize.DATE, allowNull: true },
      },
      { engine: "InnoDB", charset: "utf8mb4", collate: "utf8mb4_unicode_ci" },
    );
    await queryInterface.addIndex("sip_devices", ["uuid"], { unique: true, name: "sip_devices_uuid" });
    await queryInterface.addIndex("sip_devices", ["mac_address"], { unique: true, name: "sip_devices_mac_address" });
    await queryInterface.addIndex("sip_devices", ["company_uuid", "deleted_at"], { name: "sip_devices_company" });
    await queryInterface.addIndex("sip_devices", ["user_uuid"], { name: "sip_devices_user" });
    await queryInterface.addIndex("sip_devices", ["prov_username"], { name: "sip_devices_prov_username" });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("sip_devices");
  },
};
