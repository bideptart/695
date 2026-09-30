"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("crypto");
const logic = require("../src/videoIdentityLogic");

const event = () => ({ event_id: randomUUID(), event_type: logic.EVENT_TYPE, tenant_id: randomUUID(), aggregate_type: "user_profile", aggregate_id: randomUUID(), aggregate_version: 3, correlation_id: randomUUID(), changed_fields: ["first_name"], data: { uuid: "", profile_version: 3, first_name: "Sajid", last_name: "Kapadia" } });
test("video identity parser is signed, tenant aware and builds scoped mutations", () => {
  const body = event(); body.data.uuid = body.aggregate_id; const raw = Buffer.from(JSON.stringify(body)); const secret = "0123456789abcdef0123456789abcdef";
  const headers = { "x-unified-event-id": body.event_id, "x-unified-event-type": body.event_type, "x-unified-delivery-consumer": "video" };
  assert.equal(logic.verifySignature(raw, `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`, secret), true);
  const parsed = logic.parseIdentityEvent(raw, headers); const plan = logic.videoMutationPlan(parsed);
  assert.equal(parsed.displayName, "Sajid Kapadia"); assert.equal(plan.meetingFilter.companyId, body.tenant_id); assert.equal(plan.inviteArrayFilter["person.source"], "INTERNAL");
});
test("video parser rejects a consumer mismatch", () => {
  const body = event(); body.data.uuid = body.aggregate_id; const raw = Buffer.from(JSON.stringify(body));
  assert.throws(() => logic.parseIdentityEvent(raw, { "x-unified-event-id": body.event_id, "x-unified-event-type": body.event_type, "x-unified-delivery-consumer": "campaign" }), /consumer header mismatch/);
});
