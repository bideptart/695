"use strict";

/* c12-manager-and-caller-id-name: two nullable columns that had to be added
 * now rather than later.
 *
 * users.manager_uuid — the reporting line. One nullable self-reference. Read
 * and written by src/lib/c12/managerLine.ts and the People screens; grouped on
 * by the "By manager" report. It is added now because adding it later means
 * asking an admin to set it by hand on every person they already have.
 *
 * NO FOREIGN KEY, deliberately. `users` is paranoid (soft delete) and the rest
 * of this schema uses uuid strings without constraints throughout; a real FK
 * here would be the only one on the table and would turn "the manager left"
 * into a failed delete. The reports become Unassigned instead — cleared by
 * the service, never cascaded. See managerLine.orphanedReports.
 *
 * companies.caller_id_name — the business name sent on outbound calls, the
 * default beneath every number. VARCHAR(15) to match sites.caller_id_name,
 * which already exists and which the switch already reads
 * (dialplan_service.py, site_caller_id_rule, verified on 181 21 Sep 2026).
 *
 * did_numbers.caller_id_name — the per-number override, same width.
 *
 * Additive and idempotent. A second run does nothing.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const users = await queryInterface.describeTable("users");
    if (!users.manager_uuid) {
      await queryInterface.addColumn("users", "manager_uuid", {
        type: Sequelize.STRING(36), allowNull: true, defaultValue: null, after: "site_uuid",
      });
      await queryInterface.addIndex("users", ["company_uuid", "manager_uuid"], {
        name: "users_company_manager",
      }).catch(() => {});
    }

    const companies = await queryInterface.describeTable("companies");
    if (!companies.caller_id_name) {
      await queryInterface.addColumn("companies", "caller_id_name", {
        type: Sequelize.STRING(15), allowNull: true, defaultValue: null, after: "name",
      });
    }

    const dids = await queryInterface.describeTable("did_numbers");
    if (!dids.caller_id_name) {
      await queryInterface.addColumn("did_numbers", "caller_id_name", {
        type: Sequelize.STRING(15), allowNull: true, defaultValue: null, after: "did_name",
      });
    }
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("did_numbers", "caller_id_name").catch(() => {});
    await queryInterface.removeColumn("companies", "caller_id_name").catch(() => {});
    await queryInterface.removeIndex("users", "users_company_manager").catch(() => {});
    await queryInterface.removeColumn("users", "manager_uuid").catch(() => {});
  },
};
