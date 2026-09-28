"use strict";

/* did_numbers.owner_type / owner_uuid: who a number belongs to, as columns
 * (audit row 1.11). Derived from forward_call_actions / user_uuid by the model
 * hooks on every write; backfilled once by backend-patches/default-api/
 * backfill_number_owner.js. Mirrored by DIDNumber.ensureOwnerColumns. */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const columns = await queryInterface.describeTable("did_numbers");
    if (!columns.owner_type) {
      await queryInterface.addColumn("did_numbers", "owner_type", { type: Sequelize.STRING(16), allowNull: true });
    }
    if (!columns.owner_uuid) {
      await queryInterface.addColumn("did_numbers", "owner_uuid", { type: Sequelize.STRING(36), allowNull: true });
    }
  },
  down: async (queryInterface) => {
    const columns = await queryInterface.describeTable("did_numbers");
    if (columns.owner_uuid) await queryInterface.removeColumn("did_numbers", "owner_uuid");
    if (columns.owner_type) await queryInterface.removeColumn("did_numbers", "owner_type");
  },
};
