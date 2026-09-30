"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

const L = require(path.join(process.env.BUILD_DIR, "identityProfileEvent.js"));
const root = path.resolve(__dirname, "..");
const migration = require(path.join(process.env.BUILD_DIR, "centralIdentityMigration.cjs"));

const before = {
  uuid: "11111111-1111-4111-8111-111111111111",
  first_name: "SK3",
  last_name: "Developer",
  job_title: null,
  pronouns: null,
  interface_language: "en",
  profile_version: 4,
};

test("diff includes only asked fields whose normalized value changed", () => {
  assert.deepEqual(L.changedProfileFields(before, { first_name: "Sajid", last_name: "Developer" }), ["first_name"]);
  assert.deepEqual(L.changedProfileFields(before, { job_title: "" }), []);
  assert.deepEqual(L.changedProfileFields(before, { pronouns: "he/him", role: "ADMIN" }), ["pronouns"]);
});

test("snapshot normalizes nullable fields and version", () => {
  assert.deepEqual(L.toProfileSnapshot({ ...before, job_title: "", profile_version: "5" }), {
    ...before,
    job_title: null,
    profile_version: 5,
  });
});

test("event has immutable identity, version, actor and correlation contract", () => {
  const event = L.buildIdentityProfileEvent({
    eventId: "22222222-2222-4222-8222-222222222222",
    tenantId: "33333333-3333-4333-8333-333333333333",
    actorId: before.uuid,
    correlationId: "44444444-4444-4444-8444-444444444444",
    changedFields: ["first_name", "last_name"],
    after: { ...before, first_name: "Sajid", last_name: "Kapadia", profile_version: 5 },
    occurredAt: "2026-09-16T12:00:00.000Z",
  });
  assert.equal(event.event_type, "identity.profile.updated.v1");
  assert.equal(event.aggregate_type, "user_profile");
  assert.equal(event.aggregate_id, before.uuid);
  assert.equal(event.aggregate_version, 5);
  assert.equal(event.actor.type, "user");
  assert.equal(event.data.first_name, "Sajid");
});

test("only UUID correlation IDs are accepted from callers", () => {
  const fallback = "55555555-5555-4555-8555-555555555555";
  assert.equal(L.acceptedCorrelationId("44444444-4444-4444-8444-444444444444", fallback), "44444444-4444-4444-8444-444444444444");
  assert.equal(L.acceptedCorrelationId("customer-email@example.com", fallback), fallback);
  assert.equal(L.acceptedCorrelationId("", fallback), fallback);
});

test("write service keeps update, audit and outbox inside one transaction", () => {
  const source = fs.readFileSync(path.join(root, "default-api/src/services/ProfileSelfService.ts"), "utf8");
  assert.match(source, /sequelize\.transaction\(async \(transaction\)/);
  assert.match(source, /for update/);
  assert.match(source, /identity_profile_history/);
  assert.match(source, /domain_outbox/);
  assert.match(source, /transaction,/g);
  assert.match(source, /profile_version` = `profile_version` \+ 1/);
});

test("write service tenant-scopes lock, update and read-back", () => {
  const source = fs.readFileSync(path.join(root, "default-api/src/services/ProfileSelfService.ts"), "utf8");
  assert.match(source, /where uuid = \? and company_uuid = \? and deleted_at is null/);
  assert.match(source, /replacements: \[input\.userUuid, input\.tenantId\]/);
  assert.match(source, /replacements\.push\(input\.tenantId\)/);
});

test("future user creation records version one in the caller transaction", () => {
  const source = fs.readFileSync(path.join(root, "default-api/src/services/ProfileSelfService.ts"), "utf8");
  assert.match(source, /recordInitialProfile/);
  assert.match(source, /CENTRAL_PROFILE_FIELDS/);
  assert.match(source, /input\.transaction/);
  assert.match(source, /identity_profile_history/);
  assert.match(source, /domain_outbox/);
});

test("migration creates owner version, audit and generic outbox", () => {
  const source = fs.readFileSync(path.join(root, "default-api/migrations/20260916120000-central-identity-profile-outbox.js"), "utf8");
  assert.match(source, /profile_version/);
  assert.match(source, /identity_profile_history/);
  assert.match(source, /domain_outbox/);
  assert.match(source, /domain_outbox_aggregate_version_type_uq/);
});

test("migration is repeatable and its rollback removes only its structures", async () => {
  const tables = [];
  const columns = new Set(["uuid", "first_name"]);
  const calls = [];
  const queryInterface = {
    showAllTables: async () => [...tables],
    describeTable: async () => Object.fromEntries([...columns].map((name) => [name, {}])),
    addColumn: async (_table, name) => { columns.add(name); calls.push(["addColumn", name]); },
    removeColumn: async (_table, name) => { columns.delete(name); calls.push(["removeColumn", name]); },
    createTable: async (name) => { tables.push(name); calls.push(["createTable", name]); },
    dropTable: async (name) => { tables.splice(tables.indexOf(name), 1); calls.push(["dropTable", name]); },
    addIndex: async (name, fields, options) => calls.push(["addIndex", name, fields, options.name]),
  };
  const scalar = (size) => ({ size });
  scalar.UNSIGNED = { unsigned: true };
  const Sequelize = {
    BIGINT: { UNSIGNED: { kind: "bigint-unsigned" } },
    INTEGER: { UNSIGNED: { kind: "integer-unsigned" } },
    STRING: scalar,
    JSON: { kind: "json" },
    DATE: { kind: "date" },
    TEXT: { kind: "text" },
  };

  await migration.up(queryInterface, Sequelize);
  assert.equal(columns.has("profile_version"), true);
  assert.deepEqual(tables.sort(), ["domain_outbox", "identity_profile_history"]);
  const firstCount = calls.length;
  await migration.up(queryInterface, Sequelize);
  assert.equal(calls.length, firstCount, "second up is a no-op");

  await migration.down(queryInterface);
  assert.equal(columns.has("profile_version"), false);
  assert.deepEqual(tables, []);
});
