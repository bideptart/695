"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const buildDir = process.env.BUILD_DIR;
if (!buildDir) throw new Error("BUILD_DIR is required");

const event = require(path.join(buildDir, "companyProfileEvent.js"));

test("company profile snapshot has one immutable version and only central fields", () => {
  assert.deepEqual(
    event.toCompanyProfileSnapshot({
      uuid: "company-1",
      name: "MCM",
      address: "",
      city: null,
      state: "MH",
      country: "IN",
      postal_code: "400001",
      company_profile_version: "7",
      stripe_token: "must-not-leak",
    }),
    {
      uuid: "company-1",
      name: "MCM",
      address: null,
      city: null,
      state: "MH",
      country: "IN",
      postal_code: "400001",
      company_profile_version: 7,
    },
  );
});

test("company event carries aggregate ordering and no billing credentials", () => {
  const after = event.toCompanyProfileSnapshot({
    uuid: "company-1",
    name: "New name",
    company_profile_version: 2,
  });
  const built = event.buildCompanyProfileEvent({
    eventId: "event-1",
    tenantId: "company-1",
    actorId: "user-1",
    correlationId: "correlation-1",
    changedFields: ["name"],
    after,
    occurredAt: "2026-09-17T00:00:00.000Z",
  });
  assert.equal(built.event_type, "company.profile.updated.v1");
  assert.equal(built.aggregate_type, "company_profile");
  assert.equal(built.aggregate_id, "company-1");
  assert.equal(built.aggregate_version, 2);
  assert.deepEqual(built.changed_fields, ["name"]);
  assert.equal("stripe_token" in built.data, false);
});

test("only UUID correlation IDs are accepted", () => {
  const fallback = "11111111-1111-4111-8111-111111111111";
  const valid = "22222222-2222-4222-8222-222222222222";
  assert.equal(event.acceptedCompanyCorrelationId(valid, fallback), valid);
  assert.equal(event.acceptedCompanyCorrelationId("not-a-uuid", fallback), fallback);
});
