"use strict";

/* company_audit_logs: who changed what configuration, and when.
 *
 * WHY A SECOND TABLE AND NOT MORE EVENT TYPES ON THE FIRST
 *
 * company_security_audit_logs already exists, but it records one thing: the
 * decision the IP allowlist made at sign-in. Its columns say so - client_ip,
 * email_attempted, matched_cidr. Bending it to also carry "somebody changed the
 * retention policy" would mean three columns that are null on most rows and a
 * table whose name stops describing it. This is the configuration-change log;
 * that one stays the sign-in-decision log. A reader can show both.
 *
 * WHAT THE REFERENCE PRODUCTS DO, AND WHAT WE ARE COPYING
 *
 * One of them has a full audit viewer - filter by date, service, entity, user -
 * with an event stream for everything beyond a 14-day window. The other
 * documents no configuration audit log at all across its entire help centre.
 * We sat between the two: a real table, written by exactly one feature. This
 * closes that by giving every admin action somewhere to go.
 *
 * THE ACTOR MUST SURVIVE IMPERSONATION
 *
 * `actor_uuid` is who really made the request. `acting_for_uuid` is the person
 * they were impersonating, when they were. Support tooling that lets an admin
 * act as a customer is exactly where an audit log usually starts lying, so the
 * two are separate columns and the admin's identity is never the one that gets
 * overwritten.
 *
 * `changes` is a JSON string in a TEXT column, not a JSON column: this MySQL
 * runs with ANSI_QUOTES and the rest of the schema stays on plain text types
 * for the same reason. Read it with JSON.parse, expect it to be null.
 *
 * Mirrored by AuditLogService.CREATE_TABLE_SQL - tenant migrations are not
 * re-applied on this platform, so a table that exists only in a migration
 * exists only on tenants created after it. Idempotent.
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const existing = await queryInterface.showAllTables();
    const names = existing.map((t) => (typeof t === "string" ? t : t.tableName));
    if (names.includes("company_audit_logs")) return;

    await queryInterface.createTable(
      "company_audit_logs",
      {
        id: { type: Sequelize.BIGINT.UNSIGNED, allowNull: false, autoIncrement: true, primaryKey: true },
        uuid: { type: Sequelize.STRING(36), allowNull: false },
        company_uuid: { type: Sequelize.STRING(36), allowNull: false },

        /* Who actually sent the request. Never the impersonated person. */
        actor_uuid: { type: Sequelize.STRING(36), allowNull: true },
        /* Their resolved system role at the time, so a later role change does
           not rewrite history. */
        actor_role: { type: Sequelize.STRING(20), allowNull: true },
        /* Set only when the actor was acting as somebody else. */
        acting_for_uuid: { type: Sequelize.STRING(36), allowNull: true },

        /* Dotted key, e.g. "retention.policy.upsert". A string so a new action
           never needs a migration before it can be recorded. */
        action: { type: Sequelize.STRING(60), allowNull: false },
        entity_type: { type: Sequelize.STRING(40), allowNull: true },
        entity_uuid: { type: Sequelize.STRING(36), allowNull: true },

        /* One sentence a person can read without decoding the JSON. */
        summary: { type: Sequelize.STRING(255), allowNull: true },
        /* JSON string: { field: { from, to } }. Null when there is nothing
           field-level to say. */
        changes: { type: Sequelize.TEXT, allowNull: true },

        client_ip: { type: Sequelize.STRING(45), allowNull: true },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal("CURRENT_TIMESTAMP") },
      },
      { charset: "utf8mb4", collate: "utf8mb4_unicode_ci" },
    );

    await queryInterface.addIndex("company_audit_logs", ["uuid"], {
      name: "company_audit_logs_uuid", unique: true,
    });
    /* The reader's default view: one company, newest first. */
    await queryInterface.addIndex("company_audit_logs", ["company_uuid", "created_at"], {
      name: "company_audit_logs_company_time",
    });
    /* "What happened to this thing" and "what did this person do" - the two
       questions an investigation actually asks. */
    await queryInterface.addIndex("company_audit_logs", ["company_uuid", "entity_type", "entity_uuid"], {
      name: "company_audit_logs_entity",
    });
    await queryInterface.addIndex("company_audit_logs", ["company_uuid", "actor_uuid"], {
      name: "company_audit_logs_actor",
    });
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("company_audit_logs");
  },
};
