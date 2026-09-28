"use strict";

/* sip_devices.supplied_by: "customer" (they brought the handset, the default)
 * or "us" (we supplied it). Text, not ENUM: this MySQL runs with ANSI_QUOTES.
 * Mirrored by SipDeviceService.ensureSuppliedByColumn, which adds the column
 * on first use so a box that never runs migrations still works. Idempotent. */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable("sip_devices");
    if (columns.supplied_by) return;
    await queryInterface.addColumn("sip_devices", "supplied_by", {
      type: Sequelize.STRING(12),
      allowNull: false,
      defaultValue: "customer",
    });
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable("sip_devices");
    if (!columns.supplied_by) return;
    await queryInterface.removeColumn("sip_devices", "supplied_by");
  },
};
