"use strict";

/* Product lines on the plan record, so one price list can sell four separate
 * products instead of one ladder:
 *   product_line  which product the plan belongs to. BUSINESS = "Business phone",
 *                 SUPPORT = "Contact centre", SELL = "Sales dialer", AI = "AI agent"
 *   tier          the rung's name inside its own product ('Basic', 'Essentials',
 *                 'Advanced', 'Premium', 'Enterprise', ...)
 *   tier_rank     position inside its own product ladder, low first
 *   billing_model PER_SEAT = cost[] rows are per user per month (min_seats applies)
 *                 POOL     = the MONTHLY row is the price of the whole pool and
 *                            pool_size is the conversations it includes
 *                 QUOTE    = no price is shown; the card says "Talk to sales"
 *   pool_size     POOL only: conversations included per month
 *   min_seats     PER_SEAT only: the fewest seats that can be bought
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable("plans");
    if (!t.product_line) await queryInterface.addColumn("plans", "product_line", { type: Sequelize.ENUM("BUSINESS", "SUPPORT", "SELL", "AI"), allowNull: false, defaultValue: "BUSINESS" });
    if (!t.tier) await queryInterface.addColumn("plans", "tier", { type: Sequelize.STRING(40), allowNull: true });
    if (!t.tier_rank) await queryInterface.addColumn("plans", "tier_rank", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    if (!t.billing_model) await queryInterface.addColumn("plans", "billing_model", { type: Sequelize.ENUM("PER_SEAT", "POOL", "QUOTE"), allowNull: false, defaultValue: "PER_SEAT" });
    if (!t.pool_size) await queryInterface.addColumn("plans", "pool_size", { type: Sequelize.INTEGER, allowNull: true });
    if (!t.min_seats) await queryInterface.addColumn("plans", "min_seats", { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 });
  },
  async down(queryInterface) {
    for (const c of ["product_line", "tier", "tier_rank", "billing_model", "pool_size", "min_seats"]) {
      await queryInterface.removeColumn("plans", c).catch(() => {});
    }
  },
};
