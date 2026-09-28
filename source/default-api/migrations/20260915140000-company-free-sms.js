"use strict";

/* plan-sms-allowance: the company's remaining free texts / picture messages this cycle.
 * Filled from the plan at sign-up, plan change and renewal (CommonHelper.getPlanAiFreeMinutes),
 * consumed one per delivered message (helpers/SmsAllowanceHelper). NULL = never granted.
 * The one-time backfill gives every existing company this cycle's allowance from its plan,
 * because the plan promised it all along. Same statements as backend-patches/plans-billing/company-free-sms.sql. */
module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.describeTable("companies");
    if (!t.free_sms) await queryInterface.addColumn("companies", "free_sms", { type: Sequelize.INTEGER, allowNull: true, defaultValue: null, after: "ai_call_free_minutes" });
    if (!t.free_mms) await queryInterface.addColumn("companies", "free_mms", { type: Sequelize.INTEGER, allowNull: true, defaultValue: null, after: "free_sms" });
    await queryInterface.sequelize.query(
      "UPDATE companies c JOIN plans p ON p.uuid = c.plan_uuid " +
      "SET c.free_sms = COALESCE(p.free_sms, 0) * IF(c.plan_duration = 12, 12, 1), " +
      "    c.free_mms = COALESCE(p.free_outbound_mms, 0) * IF(c.plan_duration = 12, 12, 1) " +
      "WHERE c.free_sms IS NULL AND c.deleted_at IS NULL");
  },
  async down(queryInterface) {
    for (const c of ["free_mms", "free_sms"]) {
      await queryInterface.removeColumn("companies", c).catch(() => {});
    }
  },
};
