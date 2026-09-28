"use strict";

/* addon-plan-overrides: lets a super-admin say an add-on is INCLUDED free on
 * a specific plan, or NOT_AVAILABLE on it, instead of the catalogue's flat
 * ADD_ON price applying to every plan alike. No row for a given
 * (addon, plan) pair means the default: ADD_ON at the catalogue's own price.
 *
 * Foundation only: nothing reads this table yet.
 * CompanyAddonController.quote/buy still charge the flat catalogue price
 * regardless of the company's plan, and the public pricing page renders
 * nothing from it. Both are a deliberate later phase - see the plan at
 * backend-patches/addon-catalogue/README.md. This migration exists now so
 * the schema is right from the start rather than retrofitted once a super-
 * admin has already been using the catalogue screen for a while.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    if (tables.map(String).includes("addon_plan_overrides")) return;

    await queryInterface.createTable("addon_plan_overrides", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
      uuid: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
      addon_uuid: { type: Sequelize.STRING(36), allowNull: false },
      plan_uuid: { type: Sequelize.STRING(36), allowNull: false },
      state: { type: Sequelize.ENUM("INCLUDED", "ADD_ON", "NOT_AVAILABLE"), allowNull: false, defaultValue: "ADD_ON" },
      /* A plan-specific price different from the catalogue's own. Null
         (the common case) means: inherit whatever the catalogue charges. */
      override_price: { type: Sequelize.DECIMAL(10, 4), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP") },
    });
    await queryInterface.addIndex("addon_plan_overrides", ["addon_uuid", "plan_uuid"], { name: "addon_plan_overrides_pair", unique: true });
    await queryInterface.addIndex("addon_plan_overrides", ["plan_uuid"], { name: "addon_plan_overrides_plan" });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("addon_plan_overrides").catch(() => {});
  },
};
