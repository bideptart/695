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
  summarizeTransactions,
  versionDisposition,
} = require("../src/billingIdentityLogic");

const secret = "billing-test-secret-which-is-long-enough";
const tenantId = randomUUID();
const userUuid = randomUUID();
const eventId = randomUUID();
const event = {
  event_id: eventId,
  event_type: EVENT_TYPE,
  tenant_id: tenantId,
  aggregate_type: "user_profile",
  aggregate_id: userUuid,
  aggregate_version: 4,
  data: { uuid: userUuid, profile_version: 4, first_name: "Sajid", last_name: "Kapadia" },
};
const headers = {
  "x-unified-event-id": eventId,
  "x-unified-event-type": EVENT_TYPE,
  "x-unified-delivery-consumer": "billing",
};

test("validates a billing identity event without copying profile fields", () => {
  assert.deepEqual(parseIdentityEvent(Buffer.from(JSON.stringify(event)), headers), {
    eventId,
    tenantId,
    userUuid,
    version: 4,
  });
});

test("rejects a non-billing delivery header", () => {
  assert.throws(
    () => parseIdentityEvent(Buffer.from(JSON.stringify(event)), { ...headers, "x-unified-delivery-consumer": "pbx" }),
    /consumer header mismatch/,
  );
});

test("verifies the exact raw request body", () => {
  const raw = Buffer.from(JSON.stringify(event));
  const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  assert.equal(verifySignature(raw, signature, secret), true);
  assert.equal(verifySignature(Buffer.from(`${raw} `), signature, secret), false);
});

test("summarizes same-company historical transactions", () => {
  assert.deepEqual(
    summarizeTransactions(
      { company_uuid: tenantId },
      [{ company_uuid: tenantId }, { company_uuid: tenantId }],
    ),
    { transactions: 2, wrong_company: 0, integrity_status: "ok" },
  );
});

test("reports cross-company drift without rewriting billing history", () => {
  assert.deepEqual(
    summarizeTransactions(
      { company_uuid: tenantId },
      [{ company_uuid: tenantId }, { company_uuid: randomUUID() }],
    ),
    { transactions: 2, wrong_company: 1, integrity_status: "drift" },
  );
});

test("uses monotonic version disposition", () => {
  assert.equal(versionDisposition(undefined, 2), "new");
  assert.equal(versionDisposition(2, 2), "replay");
  assert.equal(versionDisposition(3, 2), "stale");
  assert.equal(versionDisposition(1, 2), "new");
});

test("validates billing reconciliation requests", () => {
  const requestId = randomUUID();
  const body = Buffer.from(JSON.stringify({ request_id: requestId, tenant_id: tenantId, user_uuid: userUuid, profile_version: 4 }));
  assert.deepEqual(parseReconcileRequest(body, {
    "x-unified-event-id": requestId,
    "x-unified-event-type": RECONCILE_TYPE,
    "x-unified-delivery-consumer": "billing",
  }), { requestId, tenantId, userUuid, version: 4 });
});
