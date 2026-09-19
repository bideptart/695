"use strict";
const assert = require("node:assert/strict");
const runtime = "/var/www/prod/default-api";
process.chdir(runtime);
require(runtime + "/node_modules/dotenv").config({ path: runtime + "/.env" });
const { sequelize } = require(runtime + "/dist/config/database");
const { QueryTypes } = require(runtime + "/node_modules/sequelize");
const hierarchy = require(runtime + "/dist/services/SettingsHierarchyService").default;
const propagation = require(runtime + "/dist/services/PropagationAuditService").default;
const q = (sql, replacements = []) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
(async () => {
    const users = await q(`select u.uuid, u.company_uuid, u.site_uuid, u.role, c.db_name
        from users u join companies c on c.uuid=u.company_uuid and c.deleted_at is null
        where u.deleted_at is null order by u.id limit 250`);
    const sample = [];
    for (const user of users) if (!sample.some((item) => item.company_uuid === user.company_uuid)) sample.push(user);
    assert.ok(sample.length >= 2, "Need two distinct tenants for the isolation check");
    for (const user of sample.slice(0, 3)) {
        const result = await hierarchy.resolveForUser(user, user.uuid);
        assert.ok(result);
        assert.equal(result.company_uuid, user.company_uuid);
        assert.equal(result.policy_registry_version, 2);
        assert.equal(Object.keys(result.fields).length, 8);
        assert.ok(Object.keys(result.fields.voicemail.value || {}).every((key) => key === "voicemail_to_text"));
        const forbiddenOffice = result.fields.role.office;
        assert.equal(forbiddenOffice.has_value, false);
        assert.equal(forbiddenOffice.locked, false);
    }
    const forbidden = await hierarchy.resolveForUser(sample[0], sample[1].uuid);
    assert.equal(forbidden, null, "Cross-tenant user must not resolve");
    const dashboard = await propagation.dashboard(sample[0].company_uuid, 10);
    assert.equal(dashboard.evidence_contract.connected, "dispatcher_heartbeat");
    assert.equal(dashboard.evidence_contract.runtime_verified, false);
    assert.deepEqual(dashboard.evidence_contract.deferred_systems, ["ai"]);
    assert.ok(dashboard.coverage.every((item) => !item.missing.includes("ai")));
    // Print readiness counts only, never customer names, settings or credentials.
    console.log(JSON.stringify({
        tenant_samples: Math.min(sample.length, 3), private_pin_response: "redacted",
        cross_tenant_user: "denied", registry_version: 2,
        propagation_summary: dashboard.summary,
        systems: dashboard.systems.map((s) => ({ key: s.key, deferred: s.deferred,
            fresh_registrations: s.connected_event_types.length,
            states: s.registrations.map((r) => r.state) })),
    }));
})().catch((error) => { console.error(error.message); process.exitCode = 1; })
    .finally(async () => { await sequelize.close(); });
