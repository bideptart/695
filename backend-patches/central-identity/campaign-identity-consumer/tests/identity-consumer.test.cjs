"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("crypto");
const logic = require("../src/identityConsumerLogic");

const event = {
  event_id: "11111111-1111-4111-8111-111111111111",
  event_type: logic.EVENT_TYPE,
  tenant_id: "22222222-2222-4222-8222-222222222222",
  aggregate_type: "user_profile",
  aggregate_id: "33333333-3333-4333-8333-333333333333",
  aggregate_version: 7,
  correlation_id: "44444444-4444-4444-8444-444444444444",
  changed_fields: ["first_name", "last_name"],
  data: {
    uuid: "33333333-3333-4333-8333-333333333333",
    first_name: "Sajid",
    last_name: "Kapadia",
    job_title: null,
    pronouns: null,
    interface_language: "en",
    profile_version: 7,
  },
};

const headers = {
  "x-unified-event-id": event.event_id,
  "x-unified-event-type": event.event_type,
  "x-unified-delivery-consumer": "campaign",
};

test("validates the event envelope and derives projection fields", () => {
  const parsed = logic.parseIdentityEvent(Buffer.from(JSON.stringify(event)), headers);
  assert.equal(parsed.version, 7);
  assert.equal(parsed.userUuid, event.aggregate_id);
  assert.deepEqual(logic.projectionFields(parsed), {
    first_name: "Sajid",
    last_name: "Kapadia",
    job_title: null,
    pronouns: null,
    interface_language: "en",
    display_name: "Sajid Kapadia",
    profile_version: 7,
    identity_event_id: event.event_id,
  });
});

test("rejects tenant, aggregate and header mismatches", () => {
  assert.throws(() => logic.parseIdentityEvent(Buffer.from(JSON.stringify({ ...event, aggregate_id: event.tenant_id })), headers), /data UUID mismatch/);
  assert.throws(() => logic.parseIdentityEvent(Buffer.from(JSON.stringify(event)), { ...headers, "x-unified-delivery-consumer": "billing" }), /consumer header mismatch/);
});

test("accepts legacy profiles whose last name is an empty string", () => {
  const legacy = { ...event, data: { ...event.data, last_name: "" } };
  const parsed = logic.parseIdentityEvent(Buffer.from(JSON.stringify(legacy)), headers);
  assert.equal(parsed.profile.last_name, "");
  assert.equal(logic.projectionFields(parsed).display_name, "Sajid");
});

test("verifies the exact raw body signature", () => {
  const body = Buffer.from(JSON.stringify(event));
  const secret = "1234567890abcdef1234567890abcdef";
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  assert.equal(logic.verifySignature(body, signature, secret), true);
  assert.equal(logic.verifySignature(Buffer.from(`${body.toString()} `), signature, secret), false);
});

test("older and duplicate versions are ignored", () => {
  assert.equal(logic.isDuplicateOrOlder(7, 7), true);
  assert.equal(logic.isDuplicateOrOlder(8, 7), true);
  assert.equal(logic.isDuplicateOrOlder(6, 7), false);
  assert.equal(logic.isDuplicateOrOlder(undefined, 7), false);
  assert.equal(logic.versionDisposition(8, 7), "stale");
  assert.equal(logic.versionDisposition(7, 7), "replay");
  assert.equal(logic.versionDisposition(6, 7), "new");
});

test("validates reconciliation requests", () => {
  const body = Buffer.from(JSON.stringify({
    request_id: "55555555-5555-4555-8555-555555555555",
    tenant_id: event.tenant_id,
    user_uuid: event.aggregate_id,
    profile_version: 7,
  }));
  const parsed = logic.parseReconcileRequest(body, {
    "x-unified-event-id": "55555555-5555-4555-8555-555555555555",
    "x-unified-event-type": logic.RECONCILE_TYPE,
    "x-unified-delivery-consumer": "campaign",
  });
  assert.equal(parsed.version, 7);
});
