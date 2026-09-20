"use strict";

/* company_audit_logs: what happened, not just that something did.
 *
 * WHY THIS COMES FIRST, AND ON ITS OWN
 *
 * `middlewares/AuditTrail.ts` recorded 2xx and nothing else, so the table held
 * successes only. The fix lets it record redirects, refusals and server
 * errors. These two columns must land BEFORE that fix does: a denial written
 * into a table with no outcome column is indistinguishable from a success,
 * which is worse than not recording it at all.
 *
 * WHY `outcome` DEFAULTS TO 'succeeded'
 *
 * Every one of the rows already in the table was written under the old rule,
 * which recorded a 2xx and nothing else. So for existing rows "succeeded" is
 * not a guess - it is the only thing they could have been, and the default
 * states that rather than leaving 527 rows unreadable. New rows always set the
 * column explicitly.
 *
 * `status_code` is nullable for the opposite reason: no existing row can be
 * given one honestly, and NULL says "not recorded" where 200 would be a lie.
 *
 * WHY NOT AN ENUM
 *
 * VARCHAR(12), not ENUM, matching `action` above it: a new outcome word should
 * never need a migration before the trail can record it. The allowed set is
 * enforced in helpers/auditOutcome.ts, where it can be tested.
 *
 * SCOPE
 *
 * Central only. `company_audit_logs` exists in exactly one schema -
 * `mycountrymobile_db` - confirmed on 104.194.8.181 on 20 Sep 2026 by
 * `SELECT table_schema FROM information_schema.tables WHERE
 * table_name='company_audit_logs'`, which returned one row. This is not a
 * per-tenant table and this migration is not a tenant migration.
 *
 * Mirrored by AuditLogService.CREATE_TABLE_SQL, which creates the table on
 * first use, for the same reason the create migration is mirrored there.
 * Idempotent: safe to run twice.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const table = "company_audit_logs";

    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(table)) return;

    const columns = await queryInterface.describeTable(table);

    if (!columns.outcome) {
      await queryInterface.addColumn(table, "outcome", {
        type: Sequelize.STRING(12),
        allowNull: false,
        defaultValue: "succeeded",
        /* After client_ip, before created_at, so the row reads in the order a
           person would tell the story. */
        after: "client_ip",
      });
    }

    if (!columns.status_code) {
      await queryInterface.addColumn(table, "status_code", {
        type: Sequelize.SMALLINT.UNSIGNED,
        allowNull: true,
        after: "outcome",
      });
    }

    /* "Show me every refusal in this company, newest first" is the question
       this whole change exists to answer. Without an index it is a table scan
       over every row the company ever wrote. */
    const indexes = await queryInterface.showIndex(table);
    const indexNames = indexes.map((i) => i.name);
    if (!indexNames.includes("company_audit_logs_company_outcome_time")) {
      await queryInterface.addIndex(table, ["company_uuid", "outcome", "created_at"], {
        name: "company_audit_logs_company_outcome_time",
      });
    }
  },

  down: async (queryInterface) => {
    const table = "company_audit_logs";

    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (!names.includes(table)) return;

    const indexes = await queryInterface.showIndex(table);
    if (indexes.map((i) => i.name).includes("company_audit_logs_company_outcome_time")) {
      await queryInterface.removeIndex(table, "company_audit_logs_company_outcome_time");
    }

    const columns = await queryInterface.describeTable(table);
    /* Dropping these loses the recorded outcome of every row written since the
       middleware change. Reversible in shape, not in evidence - which is why
       the rollback instructions say to restore the dump, not to run this. */
    if (columns.status_code) await queryInterface.removeColumn(table, "status_code");
    if (columns.outcome) await queryInterface.removeColumn(table, "outcome");
  },
};
