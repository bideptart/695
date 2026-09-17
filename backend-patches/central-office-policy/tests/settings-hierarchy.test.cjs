"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const buildDir = process.env.BUILD_DIR;
if (!buildDir) throw new Error("BUILD_DIR is required");
const hierarchy = require(path.join(buildDir, "settingsHierarchy.js"));
const event = require(path.join(buildDir, "sitePolicyEvent.js"));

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
