"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const test = require("node:test");
const {
  EVENT_TYPE,
  RECONCILE_TYPE,
  parseOfficePolicyEvent,
  parseOfficePolicyReconcileRequest,
  canonicalJson,
  compareCentralPolicy,
} = require("../src/pbxOfficePolicyLogic");

const tenantId = randomUUID();
const siteUuid = randomUUID();
const sectionUuid = randomUUID();
const eventId = randomUUID();
const event = {
  event_id: eventId,
  event_type: EVENT_TYPE,
  tenant_id: tenantId,
  aggregate_type: "site_policy_section",
  aggregate_id: sectionUuid,
  aggregate_version: 4,
  data: {
    uuid: sectionUuid,
    company_uuid: tenantId,
    site_uuid: siteUuid,
    section: "recording",
    settings: { locked: true, automatic: { enabled: true, value: "all" } },
    version: 4,
  },
};
const headers = {
  "x-unified-event-id": eventId,
  "x-unified-event-type": EVENT_TYPE,
  "x-unified-delivery-consumer": "pbx",
};

test("validates a central office-policy event", () => {
  assert.deepEqual(parseOfficePolicyEvent(Buffer.from(JSON.stringify(event)), headers), {
    eventId,
    tenantId,
    sectionUuid,
    siteUuid,
    section: "recording",
    settings: event.data.settings,
    version: 4,
  });
});

test("rejects an office-policy event for a forbidden section", () => {
  const invalid = structuredClone(event);
  invalid.data.section = "billing";
  assert.throws(() => parseOfficePolicyEvent(Buffer.from(JSON.stringify(invalid)), headers), /not an allowed/);
});

test("rejects cross-tenant policy data", () => {
  const invalid = structuredClone(event);
  invalid.data.company_uuid = randomUUID();
  assert.throws(() => parseOfficePolicyEvent(Buffer.from(JSON.stringify(invalid)), headers), /company mismatch/);
});

test("compares settings independent of object key order", () => {
  assert.equal(canonicalJson({ b: 2, a: { y: 2, x: 1 } }), canonicalJson({ a: { x: 1, y: 2 }, b: 2 }));
});

test("accepts the matching central source row", () => {
  assert.deepEqual(compareCentralPolicy(parseOfficePolicyEvent(Buffer.from(JSON.stringify(event)), headers), {
    uuid: sectionUuid,
    company_uuid: tenantId,
    site_uuid: siteUuid,
    section: "recording",
    settings: { automatic: { value: "all", enabled: true }, locked: true },
    version: 4,
  }), { central_version: 4, integrity_status: "ok" });
});

test("marks an older delivered event as superseded by the central source", () => {
  assert.deepEqual(compareCentralPolicy(parseOfficePolicyEvent(Buffer.from(JSON.stringify(event)), headers), {
    uuid: sectionUuid,
    company_uuid: tenantId,
    site_uuid: siteUuid,
    section: "recording",
    settings: { automatic: { enabled: false } },
    version: 5,
  }), { central_version: 5, integrity_status: "superseded" });
});

test("rejects central content that disagrees at the same version", () => {
  assert.throws(() => compareCentralPolicy(parseOfficePolicyEvent(Buffer.from(JSON.stringify(event)), headers), {
    uuid: sectionUuid,
    company_uuid: tenantId,
    site_uuid: siteUuid,
    section: "recording",
    settings: { automatic: { enabled: false } },
    version: 4,
  }), /settings do not match/);
});

test("validates office-policy reconciliation requests", () => {
  const requestId = randomUUID();
  const body = Buffer.from(JSON.stringify({
    request_id: requestId,
    tenant_id: tenantId,
    site_uuid: siteUuid,
    section: "recording",
    policy_version: 4,
  }));
  assert.deepEqual(parseOfficePolicyReconcileRequest(body, {
    "x-unified-event-id": requestId,
    "x-unified-event-type": RECONCILE_TYPE,
    "x-unified-delivery-consumer": "pbx",
  }), { requestId, tenantId, siteUuid, section: "recording", version: 4 });
});
