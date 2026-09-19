"use strict";

const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const test = require("node:test");
const {
  EVENT_TYPE,
  RECONCILE_TYPE,
  verifySignature,
  parseIdentityEvent,
  parseReconcileRequest,
  summarizeDevices,
  versionDisposition,
} = require("../src/aiIdentityLogic");

const secret = "ai-test-secret-which-is-long-enough";
const tenantId = randomUUID();
const userUuid = randomUUID();
const eventId = randomUUID();
const event = {
  event_id: eventId,
  event_type: EVENT_TYPE,
  tenant_id: tenantId,
  aggregate_type: "user_profile",
  aggregate_id: userUuid,
  aggregate_version: 3,
  data: { uuid: userUuid, profile_version: 3, first_name: "Sajid", last_name: "Kapadia" },
};
const headers = {
  "x-unified-event-id": eventId,
  "x-unified-event-type": EVENT_TYPE,
  "x-unified-delivery-consumer": "ai",
};

test("validates a AI identity event without copying profile fields", () => {
  assert.deepEqual(parseIdentityEvent(Buffer.from(JSON.stringify(event)), headers), {
    eventId,
    tenantId,
    userUuid,
    version: 3,
  });
});

test("rejects a non-AI delivery header", () => {
  assert.throws(
    () => parseIdentityEvent(Buffer.from(JSON.stringify(event)), { ...headers, "x-unified-delivery-consumer": "campaign" }),
    /consumer header mismatch/,
  );
});

test("verifies the exact raw request body", () => {
  const raw = Buffer.from(JSON.stringify(event));
  const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  assert.equal(verifySignature(raw, signature, secret), true);
  assert.equal(verifySignature(Buffer.from(`${raw} `), signature, secret), false);
});

test("summarizes clean multi-device extension assignments", () => {
  assert.deepEqual(
    summarizeDevices(
      { company_uuid: tenantId, extension: "1000" },
      [
        { company_uuid: tenantId, sip_username: "1000" },
        { company_uuid: tenantId, sip_username: "1000_p2" },
      ],
    ),
    { devices: 2, wrong_company: 0, wrong_extension: 0, integrity_status: "ok" },
  );
});

test("reports tenant and extension drift without mutating device ownership", () => {
  const result = summarizeDevices(
    { company_uuid: tenantId, extension: "1000" },
    [
      { company_uuid: randomUUID(), sip_username: "1000_p2" },
      { company_uuid: tenantId, sip_username: "2000" },
    ],
  );
  assert.deepEqual(result, { devices: 2, wrong_company: 1, wrong_extension: 1, integrity_status: "drift" });
});

test("accepts a historical event after the central user was deleted", () => {
  assert.deepEqual(summarizeDevices({ deleted_at: "2026-09-18 00:00:00" }, []), {
    devices: 0,
    wrong_company: 0,
    wrong_extension: 0,
    integrity_status: "deleted",
  });
});

test("uses monotonic version disposition", () => {
  assert.equal(versionDisposition(undefined, 2), "new");
  assert.equal(versionDisposition(2, 2), "replay");
  assert.equal(versionDisposition(3, 2), "stale");
  assert.equal(versionDisposition(1, 2), "new");
});

test("validates AI reconciliation requests", () => {
  const requestId = randomUUID();
  const body = Buffer.from(JSON.stringify({ request_id: requestId, tenant_id: tenantId, user_uuid: userUuid, profile_version: 3 }));
  assert.deepEqual(parseReconcileRequest(body, {
    "x-unified-event-id": requestId,
    "x-unified-event-type": RECONCILE_TYPE,
    "x-unified-delivery-consumer": "ai",
  }), { requestId, tenantId, userUuid, version: 3 });
});
