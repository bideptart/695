"use strict";

/* plan-status-active-default: the plans table's own DEFAULT for `status` was
 * "D" (Inactive) - a plan inserted without naming a status was born hidden
 * from the pricing page and from Change plan, whatever show_on_pricing said.
 * The admin UI now always sends status explicitly (admin-portal
 * Plans/AddPlanDrawer.tsx), but the column default is the backstop for any
 * other path that creates a plan without one - the way Stripe's Products and
 * Chargebee's Plans both default to active. This changes only the default
 * for future inserts; it does not touch a single existing row's status.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn("plans", "status", {
      type: Sequelize.ENUM("A", "D"),
      allowNull: false,
      defaultValue: "A",
    });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn("plans", "status", {
      type: Sequelize.ENUM("A", "D"),
      allowNull: false,
      defaultValue: "D",
    });
  },
};
