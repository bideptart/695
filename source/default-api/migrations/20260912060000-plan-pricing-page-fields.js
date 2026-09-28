"use strict";

/* Pricing-page controls on the plan record, so the super-admin decides what
 * the public pricing page shows without a code change:
 *   show_on_pricing     1 = listed on /pricing; 0 = sold by link only
 *   sort_order          position on the page, low first (ties: cheapest first)
 *   is_popular          the "Most popular" badge (first one wins)
 *   trial_requires_card Y = the trial asks for a card (default); N = no card
 *   pricing_bullets     JSON array of short lines shown on the card; empty =
 *                       the card writes bullets from the allowances
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable("plans");
    if (!t.show_on_pricing) await queryInterface.addColumn("plans", "show_on_pricing", { type: Sequelize.TINYINT, allowNull: false, defaultValue: 1 });
    if (!t.sort_order) await queryInterface.addColumn("plans", "sort_order", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    if (!t.is_popular) await queryInterface.addColumn("plans", "is_popular", { type: Sequelize.TINYINT, allowNull: false, defaultValue: 0 });
    if (!t.trial_requires_card) await queryInterface.addColumn("plans", "trial_requires_card", { type: Sequelize.ENUM("Y", "N"), allowNull: false, defaultValue: "Y" });
    if (!t.pricing_bullets) await queryInterface.addColumn("plans", "pricing_bullets", { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    for (const c of ["show_on_pricing", "sort_order", "is_popular", "trial_requires_card", "pricing_bullets"]) {
      await queryInterface.removeColumn("plans", c).catch(() => {});
    }
  },
};
