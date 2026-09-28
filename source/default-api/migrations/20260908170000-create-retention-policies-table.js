"use strict";

/* retention_policies: how long a company keeps what, and who may not have it deleted.
 *
 * WHY THIS EXISTS AT ALL
 *
 * Until now there was no retention model anywhere in the product - no table, no
 * service, no legal-hold flag. "How long do we keep call recordings" had no
 * answer a customer could set or an auditor could read, and there was no way to
 * stop a deletion for a case under investigation. Both reference products treat
 * retention as core; we had none of it.
 *
 * THE TWO THINGS PEOPLE CONFLATE, KEPT APART HERE
 *
 * `retain_days`  - how long the data EXISTS.
 * `access_days`  - how long it is REACHABLE from the product.
 * They are not the same and a customer may legitimately want 7 years of the
 * first and 45 days of the second. One column each, and neither defaults to
 * the other.
 *
 * SCOPE: NARROWEST WINS
 *
 * A policy is written against one scope - the company, one site, one group, or
 * one person - and the narrowest policy that covers a piece of data decides it.
 * `scope_type` + `scope_uuid` say which; scope_uuid is NULL for a company-level
 * policy because the company is already the row's owner.
 *
 * LEGAL HOLD BEATS EVERYTHING
 *
 * `legal_hold` on a row means nothing matching it is deleted, whatever any
 * policy says, until somebody clears the flag. It is deliberately a separate
 * column and not an action value: a hold has to survive a policy being edited,
 * and has to be visible as a hold rather than inferred from a long number.
 *
 * NOTHING DELETES YET
 *
 * There is no purge job in this change and no scheduler entry. The service can
 * only report what a policy WOULD affect. Deleting a customer's call recordings
 * is not a thing to get right on the second attempt, so the numbers get looked
 * at on real data before anything is wired to act on them.
 *
 * Text columns instead of ENUM: this MySQL runs with ANSI_QUOTES, same reason
 * as sip_devices. Mirrored by RetentionPolicyService.CREATE_TABLE_SQL so a box
 * that never runs migrations still works - tenant migrations are not re-applied
 * on this platform, so a table that only exists in a migration only exists on
 * the tenants that happened to be created after it. Idempotent.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (names.includes("retention_policies")) return;

    await queryInterface.createTable(
      "retention_policies",
      {
        id: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.STRING(36), allowNull: false },
        company_uuid: { type: Sequelize.STRING(36), allowNull: false },

        /* company | site | group | user. Text, not ENUM (ANSI_QUOTES). */
        scope_type: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "company" },
        /* NULL for a company-level policy: company_uuid already says whose it is. */
        scope_uuid: { type: Sequelize.STRING(36), allowNull: true },

        /* recording | transcript | voicemail | message | call_record.
           One row per data type, so a company can keep recordings for years and
           messages for a month without one setting dragging the other. */
        data_type: { type: Sequelize.STRING(30), allowNull: false },

        /* How long the data exists. NULL = keep indefinitely (the default the
           product has had by accident until now, now written down). */
        retain_days: { type: Sequelize.INTEGER.UNSIGNED, allowNull: true },
        /* How long it stays reachable in the product. NULL = same as retain. */
        access_days: { type: Sequelize.INTEGER.UNSIGNED, allowNull: true },

        /* delete | mask. `mask` hides it from user-facing search while leaving
           it readable to an administrator and to reporting - the "cleanup and
           archive" behaviour, which is genuinely useful and must never be
           confused with deletion. */
        action: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "delete" },

        /* Blocks deletion of anything this policy covers, whatever retain_days
           says. Survives edits to the rest of the row. */
        legal_hold: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
        legal_hold_reason: { type: Sequelize.STRING(255), allowNull: true },
        legal_hold_set_by: { type: Sequelize.STRING(36), allowNull: true },
        legal_hold_set_at: { type: Sequelize.DATE, allowNull: true },

        /* Who last changed the row. A retention change is an audited act. */
        updated_by: { type: Sequelize.STRING(36), allowNull: true },

        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
      },
      { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" },
    );

    await queryInterface.addIndex("retention_policies", ["uuid"], {
      name: "retention_policies_uuid", unique: true,
    });
    /* The lookup the resolver actually makes: everything for one company, then
       narrowed in memory. One index, not four. */
    await queryInterface.addIndex("retention_policies", ["company_uuid", "data_type"], {
      name: "retention_policies_company_data",
    });
    /* One policy per (scope, data type) - a second row for the same pair is a
       bug, not a feature, and the resolver would have to guess between them. */
    await queryInterface.addIndex(
      "retention_policies",
      ["company_uuid", "scope_type", "scope_uuid", "data_type"],
      { name: "retention_policies_scope_unique", unique: true },
    );
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("retention_policies");
  },
};
