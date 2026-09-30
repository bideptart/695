"use strict";

const { createHmac, timingSafeEqual } = require("crypto");

const EVENT_TYPE = "identity.profile.updated.v1";
const RECONCILE_TYPE = "identity.profile.reconcile.v1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROFILE_FIELDS = ["first_name", "last_name", "job_title", "pronouns", "interface_language"];

const text = (value, field, max, nullable = false, allowEmpty = false) => {
  if (value === null && nullable) return null;
  if (typeof value !== "string") throw new Error(`${field} must be a string${nullable ? " or null" : ""}`);
  const cleaned = value.trim();
  if (!nullable && !allowEmpty && !cleaned) throw new Error(`${field} is required`);
  if (cleaned.length > max) throw new Error(`${field} is too long`);
  return cleaned || (nullable ? null : cleaned);
};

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

const parseJsonObject = (rawBody) => {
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
  const body = parseJsonObject(rawBody);
  const eventId = uuid(body.event_id, "event_id");
  const tenantId = uuid(body.tenant_id, "tenant_id");
  const userUuid = uuid(body.aggregate_id, "aggregate_id");
  if (body.event_type !== EVENT_TYPE) throw new Error("unsupported event_type");
  if (body.aggregate_type !== "user_profile") throw new Error("aggregate_type must be user_profile");
  if (header(headers, "x-unified-event-id") !== eventId) throw new Error("event id header mismatch");
  if (header(headers, "x-unified-event-type") !== EVENT_TYPE) throw new Error("event type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "campaign") throw new Error("consumer header mismatch");
  const version = positiveVersion(body.aggregate_version, "aggregate_version");
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) throw new Error("data must be an object");
  if (uuid(body.data.uuid, "data.uuid") !== userUuid) throw new Error("data UUID mismatch");
  if (positiveVersion(body.data.profile_version) !== version) throw new Error("profile version mismatch");
  const changed = Array.isArray(body.changed_fields) ? body.changed_fields.map(String) : [];
  if (changed.some((field) => !PROFILE_FIELDS.includes(field))) throw new Error("changed_fields contains an unsupported field");
  return {
    eventId,
    tenantId,
    userUuid,
    version,
    correlationId: uuid(body.correlation_id, "correlation_id"),
    changedFields: [...new Set(changed)],
    profile: {
      first_name: text(body.data.first_name, "first_name", 80, false, true),
      last_name: text(body.data.last_name, "last_name", 80, false, true),
      job_title: text(body.data.job_title, "job_title", 120, true),
      pronouns: text(body.data.pronouns, "pronouns", 80, true),
      interface_language: text(body.data.interface_language, "interface_language", 20, true),
    },
  };
};

const parseReconcileRequest = (rawBody, headers) => {
  const body = parseJsonObject(rawBody);
  if (header(headers, "x-unified-event-type") !== RECONCILE_TYPE) throw new Error("reconciliation type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "campaign") throw new Error("consumer header mismatch");
  const requestId = uuid(body.request_id, "request_id");
  if (header(headers, "x-unified-event-id") !== requestId) throw new Error("request id header mismatch");
  return {
    requestId,
    tenantId: uuid(body.tenant_id, "tenant_id"),
    userUuid: uuid(body.user_uuid, "user_uuid"),
    version: positiveVersion(body.profile_version),
  };
};

const projectionFields = (event) => ({
  ...event.profile,
  display_name: [event.profile.first_name, event.profile.last_name].filter(Boolean).join(" ").trim(),
  profile_version: event.version,
  identity_event_id: event.eventId,
});

const isDuplicateOrOlder = (storedVersion, incomingVersion) =>
  Number.isSafeInteger(Number(storedVersion)) && Number(storedVersion) >= Number(incomingVersion);

const versionDisposition = (storedVersion, incomingVersion) => {
  if (!Number.isSafeInteger(Number(storedVersion))) return "new";
  if (Number(storedVersion) > Number(incomingVersion)) return "stale";
  if (Number(storedVersion) === Number(incomingVersion)) return "replay";
  return "new";
};

module.exports = {
  EVENT_TYPE,
  RECONCILE_TYPE,
  PROFILE_FIELDS,
  verifySignature,
  parseIdentityEvent,
  parseReconcileRequest,
  projectionFields,
  isDuplicateOrOlder,
  versionDisposition,
};
