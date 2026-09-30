"use strict";

const { createHmac, timingSafeEqual } = require("crypto");

const EVENT_TYPE = "identity.profile.updated.v1";
const RECONCILE_TYPE = "identity.profile.reconcile.v1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuid = (value, field) => {
  const cleaned = String(value || "").trim();
  if (!UUID_PATTERN.test(cleaned)) throw new Error(`${field} must be a UUID`);
  return cleaned.toLowerCase();
};

const positiveVersion = (value, field = "profile_version") => {
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error(`${field} must be a positive integer`);
  return version;
};

const header = (headers, name) => {
  const value = headers && headers[name];
  return Array.isArray(value) ? String(value[0] || "") : String(value || "");
};

const verifySignature = (rawBody, supplied, secret) => {
  if (!Buffer.isBuffer(rawBody)) throw new Error("raw request body is required");
  if (typeof secret !== "string" || secret.length < 16) throw new Error("consumer secret is not configured");
  const received = String(supplied || "").trim().toLowerCase();
  if (!/^sha256=[a-f0-9]{64}$/.test(received)) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
};

const parseObject = (rawBody) => {
  let parsed;
  try {
    parsed = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new Error("request body must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("request body must be an object");
  return parsed;
};

const parseIdentityEvent = (rawBody, headers) => {
  const body = parseObject(rawBody);
  const eventId = uuid(body.event_id, "event_id");
  const tenantId = uuid(body.tenant_id, "tenant_id");
  const userUuid = uuid(body.aggregate_id, "aggregate_id");
  if (body.event_type !== EVENT_TYPE) throw new Error("unsupported event_type");
  if (body.aggregate_type !== "user_profile") throw new Error("aggregate_type must be user_profile");
  if (header(headers, "x-unified-event-id") !== eventId) throw new Error("event id header mismatch");
  if (header(headers, "x-unified-event-type") !== EVENT_TYPE) throw new Error("event type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "ai") throw new Error("consumer header mismatch");
  const version = positiveVersion(body.aggregate_version, "aggregate_version");
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) throw new Error("data must be an object");
  if (uuid(body.data.uuid, "data.uuid") !== userUuid) throw new Error("data UUID mismatch");
  if (positiveVersion(body.data.profile_version) !== version) throw new Error("profile version mismatch");
  return { eventId, tenantId, userUuid, version };
};

const parseReconcileRequest = (rawBody, headers) => {
  const body = parseObject(rawBody);
  if (header(headers, "x-unified-event-type") !== RECONCILE_TYPE) throw new Error("reconciliation type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "ai") throw new Error("consumer header mismatch");
  const requestId = uuid(body.request_id, "request_id");
  if (header(headers, "x-unified-event-id") !== requestId) throw new Error("request id header mismatch");
  return {
    requestId,
    tenantId: uuid(body.tenant_id, "tenant_id"),
    userUuid: uuid(body.user_uuid, "user_uuid"),
    version: positiveVersion(body.profile_version),
  };
};

const summarizeDevices = (owner, devices) => {
  /* Historical backfill may arrive after a user was deleted. The immutable
     event is still valid, but no live AI path should resolve that identity. */
  if (owner?.deleted_at) {
    return {
      devices: 0,
      wrong_company: 0,
      wrong_extension: 0,
      integrity_status: "deleted",
    };
  }
  const expectedExtension = String(owner?.extension || "").trim();
  const expectedTenant = String(owner?.company_uuid || "").toLowerCase();
  let wrongCompany = 0;
  let wrongExtension = 0;
  for (const device of devices || []) {
    if (String(device?.company_uuid || "").toLowerCase() !== expectedTenant) wrongCompany += 1;
    const login = String(device?.sip_username || "").trim();
    const matches = login === expectedExtension || new RegExp(`^${expectedExtension}_p[0-9]+$`).test(login);
    if (!matches) wrongExtension += 1;
  }
  return {
    devices: Array.isArray(devices) ? devices.length : 0,
    wrong_company: wrongCompany,
    wrong_extension: wrongExtension,
    integrity_status: wrongCompany || wrongExtension ? "drift" : "ok",
  };
};

const versionDisposition = (storedVersion, incomingVersion) => {
  if (!Number.isSafeInteger(Number(storedVersion))) return "new";
  if (Number(storedVersion) > Number(incomingVersion)) return "stale";
  if (Number(storedVersion) === Number(incomingVersion)) return "replay";
  return "new";
};

module.exports = {
  EVENT_TYPE,
  RECONCILE_TYPE,
  verifySignature,
  parseIdentityEvent,
  parseReconcileRequest,
  summarizeDevices,
  versionDisposition,
};
