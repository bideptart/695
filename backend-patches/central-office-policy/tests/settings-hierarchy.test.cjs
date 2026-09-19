"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const buildDir = process.env.BUILD_DIR;
if (!buildDir) throw new Error("BUILD_DIR is required");
const hierarchy = require(path.join(buildDir, "settingsHierarchy.js"));
const event = require(path.join(buildDir, "sitePolicyEvent.js"));
const registry = require(path.join(buildDir, "policyRegistry.js"));
const response = require(path.join(buildDir, "policyResponse.js"));

const recording = (value, flags = {}) => ({
  recording: { automatic: { enabled: true, value }, ...flags },
});

test("user overrides office, and office overrides company when policies are open", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    recording("company", { apply: true, locked: false }),
    recording("office", { apply: true, locked: false }),
    recording("user"),
  );
  assert.equal(result.fields.recording.source, "user");
  assert.equal(result.fields.recording.value.automatic.value, "user");
  assert.equal(result.fields.recording.editable, true);
  assert.deepEqual(result.precedence, ["company", "office", "user"]);
  assert.equal(result.registry_version, 4);
  assert.equal(result.fields.recording.definition.office_section, "recording");
});

test("office lock stops the user override", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    recording("company", { apply: true }),
    recording("office", { apply: true, locked: true }),
    recording("user"),
  );
  assert.equal(result.fields.recording.source, "office");
  assert.equal(result.fields.recording.value.automatic.value, "office");
  assert.equal(result.fields.recording.locked_by, "office");
  assert.equal(result.fields.recording.editable, false);
});

test("company lock stops both office and user overrides", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    recording("company", { apply: true, locked: true }),
    recording("office", { apply: true, locked: true }),
    recording("user"),
  );
  assert.equal(result.fields.recording.source, "company");
  assert.equal(result.fields.recording.value.automatic.value, "company");
  assert.equal(result.fields.recording.locked_by, "company");
});

test("a lock without apply preserves the stored user value but makes it read-only", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    recording("company", { apply: false, locked: true }),
    null,
    recording("user"),
  );
  assert.equal(result.fields.recording.source, "user");
  assert.equal(result.fields.recording.value.automatic.value, "user");
  assert.equal(result.fields.recording.locked_by, "company");
  assert.equal(result.fields.recording.editable, false);
});

test("office allowlist excludes company-only and role sections", () => {
  assert.equal(event.isOfficePolicySection("recording"), true);
  assert.equal(event.isOfficePolicySection("operational_hours"), true);
  assert.equal(event.isOfficePolicySection("company_security"), false);
  assert.equal(event.isOfficePolicySection("role"), false);
  assert.equal(event.isOfficePolicySection("billing"), false);
});

test("one registry defines every governed key, scope and active AI consumer", () => {
  assert.deepEqual([...registry.POLICY_REGISTRY_KEYS].sort(), [
    "ai_call_monitoring",
    "business_hours",
    "display_number",
    "recording",
    "regional",
    "role",
    "transcription",
    "voicemail",
  ]);
  assert.deepEqual(registry.POLICY_REGISTRY.recording.scopes, ["company", "office", "user"]);
  assert.equal(registry.POLICY_REGISTRY.role.office_section, null);
  assert.deepEqual(registry.POLICY_REGISTRY.recording.owners, {
    company: "company_settings", office: "site_policy_sections", user: "users.settings",
  });
  assert.deepEqual(registry.POLICY_REGISTRY.recording.default_behavior, {
    apply: false, locked: false, unconfigured: "preserve_user",
  });
  assert.deepEqual(registry.POLICY_REGISTRY.regional.scopes, ["company", "user"]);
  assert.equal(registry.POLICY_REGISTRY.regional.office_section, null);
  assert.equal(registry.POLICY_REGISTRY.regional.owners.office, "sites.timezone");
  assert.equal(registry.POLICY_REGISTRY.role.owners.user, "authorization");
  assert.deepEqual(registry.POLICY_REGISTRY.ai_call_monitoring.deferred_consumers, []);
  assert.deepEqual(registry.OFFICE_POLICY_SECTIONS, event.OFFICE_POLICY_SECTIONS);
});

test("office event uses the section UUID as the independently versioned aggregate", () => {
  const after = event.toSitePolicySnapshot({
    uuid: "section-uuid",
    company_uuid: "company-uuid",
    site_uuid: "site-uuid",
    section: "recording",
    settings: recording("office"),
    version: 3,
  });
  const built = event.buildSitePolicyEvent({
    eventId: "event-uuid",
    correlationId: "correlation-uuid",
    after,
    before: null,
    occurredAt: "2026-09-17T00:00:00.000Z",
  });
  assert.equal(built.event_type, "office.policy.updated.v1");
  assert.equal(built.aggregate_id, "section-uuid");
  assert.equal(built.aggregate_version, 3);
});

test("office role values and locks are outside the declared policy scope", () => {
  const result = hierarchy.resolveSettingsHierarchy(null,
    { role: { label: "OWNER", apply: true, locked: true } },
    { role: { label: "AGENT" } });
  assert.deepEqual(result.fields.role.value, { label: "AGENT" });
  assert.equal(result.fields.role.locked_by, null);
  assert.deepEqual(result.fields.role.office, { apply: false, locked: false, has_value: false });
});

test("office regional data cannot become a second owner for the location clock", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    { operational_hours: { regional: { timezone: "UTC" } } },
    { operational_hours: { regional: { timezone: "Asia/Kolkata" }, apply: true } },
    { operational_hours: { regional: { timezone: "America/New_York" } } },
  );
  assert.equal(result.fields.regional.source, "user");
  assert.equal(result.fields.regional.value.timezone, "America/New_York");
  assert.deepEqual(result.fields.regional.office, { apply: false, locked: false, has_value: false });
});

test("office policy contracts accept current UI shapes and reject duplicate owners", () => {
  const valid = {
    voicemail_pin: { voicemail_to_text: "YES", apply: true, locked: false, override: true },
    recording: { automatic: { enabled: true, value: "incoming" }, on_demand: { enabled: false } },
    transcription: { enabled: true, apply: true },
    ai_call_monitoring: { enabled: false, locked: true },
    display_number: { incoming: { value: true }, masking: { type: { value: "N" }, value: "" } },
    operational_hours: { type: "24_hours", value: [], holidays: [], apply: true },
  };
  for (const [section, settings] of Object.entries(valid)) {
    assert.deepEqual(registry.validateOfficePolicySettings(section, settings), [], section);
  }
  assert.match(
    registry.validateOfficePolicySettings("operational_hours", { regional: { timezone: "UTC" } })[0],
    /not owned/,
  );
  assert.match(registry.validateOfficePolicySettings("voicemail_pin", { value: "1234" })[0], /not owned/);
  assert.match(registry.validateOfficePolicySettings("recording", [])[0], /JSON object/);
  assert.match(registry.validateOfficePolicySettings("transcription", { enabled: "true" })[0], /boolean/);
});

test("office policy catalogue is immutable output with one declared owner and default", () => {
  const catalogue = registry.officePolicySectionCatalog();
  assert.equal(catalogue.length, registry.OFFICE_POLICY_SECTIONS.length);
  const hours = catalogue.find((entry) => entry.section === "operational_hours");
  assert.deepEqual(hours.policy_keys, ["business_hours"]);
  assert.equal(hours.owner, "site_policy_sections");
  assert.equal(hours.allowed_root_keys.includes("regional"), false);
  catalogue[0].allowed_root_keys.push("mutated");
  assert.equal(registry.OFFICE_POLICY_CONTRACTS.voicemail_pin.allowed_root_keys.includes("mutated"), false);
});

test("absent policy roots are not reported as values or user overrides", () => {
  const result = hierarchy.resolveSettingsHierarchy(null, null, null);
  for (const field of Object.values(result.fields)) {
    assert.equal(field.source, "none");
    assert.equal(field.company.has_value, false);
    assert.equal(field.office.has_value, false);
    assert.equal(field.user_has_value, false);
  }
});

test("company role templates may lock but never assign a role", () => {
  const result = hierarchy.resolveSettingsHierarchy(
    { role: { label: "OWNER", apply: true, locked: true } }, null,
    { role: { label: "AGENT" } });
  assert.deepEqual(result.fields.role.value, { label: "AGENT" });
  assert.equal(result.fields.role.source, "user");
  assert.equal(result.fields.role.locked_by, "company");
  assert.equal(registry.POLICY_REGISTRY.role.inherit_value, false);
  assert.equal(hierarchy.resolveSettingsHierarchy(
    { role: { label: "OWNER", apply: true } }, null, {}).fields.role.value, null);
});

test("policy response excludes private voicemail data for all inheritance sources", () => {
  for (const source of ["company", "office", "user"]) {
    const settings = { voicemail_pin: {
      pin: "test-private-pin", pin_hash: "test-private-hash", password: "test-private-password",
      notify_email: "private@example.invalid", voicemail_to_text: "YES", apply: true,
    } };
    const resolved = hierarchy.resolveSettingsHierarchy(
      source === "company" ? settings : null,
      source === "office" ? settings : null,
      source === "user" ? settings : {});
    const original = JSON.stringify(resolved);
    const fields = response.policyFieldsForResponse(resolved);
    assert.deepEqual(fields.voicemail.value, { voicemail_to_text: "YES" });
    assert.equal(fields.voicemail.source, source);
    assert.equal(JSON.stringify(fields).includes("test-private"), false);
    assert.equal(JSON.stringify(resolved), original);
  }
});
