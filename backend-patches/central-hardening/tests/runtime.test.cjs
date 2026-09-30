"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = process.env.HARDENING_DIST;
if (!root) throw new Error("HARDENING_DIST must point to the reviewed bundle");

function load(relative, stubs) {
    const filename = path.join(root, relative);
    const exports = {};
    const module = { exports };
    vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
        exports, module, console, process, Buffer, setTimeout,
        require: (name) => {
            if (Object.hasOwn(stubs, name)) return stubs[name];
            if (name.startsWith(".")) return require(path.resolve(path.dirname(filename), name));
            throw new Error(`Unexpected dependency ${name}`);
        },
    }, { filename });
    return module.exports;
}
const plain = (v) => JSON.parse(JSON.stringify(v));
const TYPES = ["identity.profile.updated.v1", "company.profile.updated.v1", "office.policy.updated.v1"];
const fresh = (key, age = 5) => ({ event_type: TYPES[0], consumer_key: key, heartbeat_age_seconds: age, last_seen_at: new Date() });
const event = (consumer, status = "published") => ({
    id: 1, event_id: "synthetic-event", event_type: TYPES[0], aggregate_version: 2,
    payload: { data: { first_name: "Synthetic", last_name: "User" } },
    created_at: new Date(Date.now() - 60000), consumer_key: consumer,
    delivery_status: status, delivery_attempts: 1, response_code: 200,
});

async function dashboard(rows, registrations, limit = 100) {
    const calls = [];
    const results = [rows, registrations, []];
    const service = load("services/PropagationAuditService.js", {
        sequelize: { QueryTypes: { SELECT: "SELECT" } },
        "./ProjectionVerificationService": { __esModule: true, default: { dashboard: async () => ({ systems: [], runtime_verified: false, state: "unavailable" }) } },
        "../config/database": { sequelize: { query: async (sql, options) => {
            calls.push({ sql, options }); return results[calls.length - 1];
        } } },
    }).default;
    return { result: await service.dashboard("tenant-a", limit), calls };
}

test("historical receipts remain delivered but cannot prove a live connection", async () => {
    const { result, calls } = await dashboard([event("pbx")], [fresh("pbx", 301)], 2.9);
    assert.equal(result.events[0].targets[0].state, "delivered");
    assert.equal(result.events[0].targets[0].dispatcher_state, "stale");
    assert.deepEqual(plain(result.systems[0].connected_event_types), []);
    assert.equal(result.evidence_contract.runtime_verified, false);
    assert.match(calls[0].sql, /where tenant_id = \?/);
    assert.equal(calls[0].options.replacements[0], "tenant-a");
    assert.match(calls[0].sql, /limit 2\s/);
    assert.doesNotMatch(calls[1].sql, /union|domain_outbox_deliveries/i);
    assert.equal(calls[2].options.replacements[0], "tenant-a");
});

test("all four non-AI receipts complete delivery while AI is explicitly deferred", async () => {
    const systems = ["pbx", "video", "campaign", "billing"];
    const { result } = await dashboard(systems.map((key) => event(key)), systems.map((key) => fresh(key)));
    assert.equal(result.summary.delivered, 1);
    assert.equal(result.summary.coverage_gaps, 0);
    const ai = result.events[0].targets.find((t) => t.system === "ai");
    assert.equal(ai.deferred, true);
    assert.equal(ai.required, false);
    assert.equal(ai.state, "not_required");
    assert.deepEqual(plain(result.coverage[0].deferred), ["ai"]);
    assert.equal(result.coverage[0].expected.includes("ai"), false);
});

test("fresh dispatcher without receipt stays pending, stale absence is a gap", async () => {
    const { result } = await dashboard([event(null)], [fresh("pbx"), fresh("video", 800)]);
    assert.equal(result.events[0].targets.find((t) => t.system === "pbx").state, "pending");
    assert.equal(result.events[0].targets.find((t) => t.system === "video").state, "not_connected");
    assert.equal(result.events[0].status, "coverage_gap");
});

test("dead-letter non-AI receipt remains failed", async () => {
    const { result } = await dashboard([event("billing", "dead_letter")], []);
    assert.equal(result.events[0].status, "failed");
});

test("limit and heartbeat validation handle non-finite and skewed inputs", () => {
    const health = require(path.join(root, "services/propagationHealth.js"));
    for (const limit of [Infinity, NaN, "unsafe", -1, 0]) assert.equal(health.safeDashboardLimit(limit), 100);
    assert.equal(health.safeDashboardLimit(500), 250);
    assert.equal(health.safeDashboardLimit(1.5), 1);
    assert.equal(health.registrationState(null), "unknown");
    assert.equal(health.registrationState(-100), "unknown");
    assert.equal(health.registrationState(300), "fresh");
    assert.equal(health.registrationState(301), "stale");
});

test("audit service redacts direct writes and historical reads without mutating history", async () => {
    let saved, where;
    const historic = { changes: JSON.stringify({ settings: { from: null, to: '{"pin":"PRIVATE"}' } }) };
    const original = JSON.stringify(historic);
    const service = load("services/AuditLogService.js", {
        uuid: { v4: () => "synthetic-uuid" }, sequelize: { Op: {} },
        "../config/database": { sequelize: { query: async () => [] } },
        "../models/CompanyAuditLog": { default: {
            create: async (row) => { saved = row; },
            findAndCountAll: async (options) => { where = options.where; return { rows: [historic], count: 1 }; },
        }, __esModule: true },
    }).default;
    await service.record({ company_uuid: "tenant-a" }, { action: "settings.update", changes: { password: { from: "PRIVATE", to: "PRIVATE" } } });
    assert.equal(saved.changes.includes("PRIVATE"), false);
    const read = await service.list("tenant-a");
    assert.equal(read.rows[0].changes.includes("PRIVATE"), false);
    assert.equal(JSON.stringify(historic), original);
    assert.equal(where.company_uuid, "tenant-a");
});

test("hierarchy service is tenant-scoped and returns no private voicemail values", async () => {
    let query;
    const service = load("services/SettingsHierarchyService.js", {
        "../models/User": { __esModule: true, default: { findOne: async (q) => {
            query = q; return { uuid: "user-a", company_uuid: "tenant-a", site_uuid: "office-a",
                settings: { voicemail_pin: { pin: "PRIVATE", voicemail_to_text: "NO" } } };
        } } },
        "./CompanyPolicyService": { __esModule: true, default: { readPolicy: async () => ({ source: "none" }) } },
        "./SitePolicyService": { __esModule: true, default: { effective: async () => ({ source: "none", versions: {} }) } },
    }).default;
    const result = await service.resolveForUser({ company_uuid: "tenant-a" }, "user-a");
    assert.deepEqual(plain(query.where), { uuid: "user-a", company_uuid: "tenant-a" });
    assert.equal(result.policy_registry_version, 2);
    assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
    assert.deepEqual(plain(result.fields.voicemail.value), { voicemail_to_text: "NO" });
});
