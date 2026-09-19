"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("crypto");
const logic = require("../src/companyProfileLogic");

const makeEvent = () => {
  const tenant = randomUUID();
  return { event_id: randomUUID(), event_type: logic.EVENT_TYPE, tenant_id: tenant, aggregate_type: "company_profile", aggregate_id: tenant, aggregate_version: 4, correlation_id: randomUUID(), changed_fields: ["name"], data: { uuid: tenant, name: "MCM", address: null, city: "Dubai", state: null, country: "UAE", postal_code: null, company_profile_version: 4 } };
};
test("company parser enforces signed consumer-specific tenant contract", () => {
  const event = makeEvent(); const raw = Buffer.from(JSON.stringify(event)); const secret = "0123456789abcdef0123456789abcdef";
  const headers = { "x-unified-event-id": event.event_id, "x-unified-event-type": event.event_type, "x-unified-delivery-consumer": "ai" };
  const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  assert.equal(logic.verifySignature(raw, signature, secret), true);
  const parsed = logic.parseCompanyEvent(raw, headers, "ai");
  assert.equal(parsed.tenantId, event.tenant_id); assert.equal(parsed.version, 4); assert.equal(parsed.profile.name, "MCM");
});
test("company parser rejects cross-consumer delivery", () => {
  const event = makeEvent(); const raw = Buffer.from(JSON.stringify(event));
  assert.throws(() => logic.parseCompanyEvent(raw, { "x-unified-event-id": event.event_id, "x-unified-event-type": event.event_type, "x-unified-delivery-consumer": "video" }, "billing"), /consumer header mismatch/);
});
test("version disposition prevents stale overwrite", () => {
  assert.equal(logic.versionDisposition(5, 4), "stale"); assert.equal(logic.versionDisposition(4, 4), "replay"); assert.equal(logic.versionDisposition(3, 4), "new");
});
