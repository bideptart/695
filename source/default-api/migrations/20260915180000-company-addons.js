"use strict";

/* company-addons: the add-ons a company has bought on top of its plan, and the
 * ledger type the purchase writes ('Add-on Purchase'). Written by the payment
 * webhook (PaymentController, triggered_by 'buy_addon'); read by
 * CompanyAddonController and the portal's Billing pages.
 * Same statements as backend-patches/plans-billing/addons/company-addons.sql.
 * The ENUM list names every value the live column already carried on 15 Sep
 * 2026 (including 'Campaign Brand' and 'Add Member', which models/Billing.ts
 * does not list) so nothing existing is lost. */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    if (!tables.map(String).includes("company_addons")) {
      await queryInterface.createTable("company_addons", {
        id: { type: Sequelize.INTEGER, autoIncrement: true, allowNull: false, unique: true },
        uuid: { type: Sequelize.STRING(36), allowNull: false, primaryKey: true },
        company_uuid: { type: Sequelize.STRING(36), allowNull: false },
        user_uuid: { type: Sequelize.STRING(36), allowNull: true },
        addon_id: { type: Sequelize.STRING(40), allowNull: false },
        name: { type: Sequelize.STRING(120), allowNull: false },
        qty: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
        unit_price: { type: Sequelize.DECIMAL(10, 4), allowNull: false, defaultValue: 0 },
        setup_fee: { type: Sequelize.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
        per: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "seat" },
        entitlement_key: { type: Sequelize.STRING(160), allowNull: true },
        status: { type: Sequelize.ENUM("ACTIVE", "CANCELLED", "ENDED"), allowNull: false, defaultValue: "ACTIVE" },
        starts_at: { type: Sequelize.DATEONLY, allowNull: true },
        ends_at: { type: Sequelize.DATEONLY, allowNull: true },
        charge_token: { type: Sequelize.STRING(80), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP") },
      });
      await queryInterface.addIndex("company_addons", ["company_uuid", "status"], { name: "company_addons_company" });
      await queryInterface.addIndex("company_addons", ["charge_token"], { name: "company_addons_charge" });
    }
    await queryInterface.sequelize.query(
      "ALTER TABLE `billings` MODIFY `type` ENUM(" +
        "'Account Refill','Monthly Charge','Balance Deduct','Credit Expire','Free Credit','Refund'," +
        "'DID Charges','DID Monthly Charges','TOPUP','Referral Amount','DID Renew','Plan Renew'," +
        "'Trial Plan','License Purchase','Plan Payment','Campaign Brand','Add Member','DID Purchase'," +
        "'Storage Payment','Add-on Purchase') NULL DEFAULT NULL",
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable("company_addons").catch(() => {});
    /* The ENUM value is left in place: removing it would fail while any row uses it. */
  },
};
