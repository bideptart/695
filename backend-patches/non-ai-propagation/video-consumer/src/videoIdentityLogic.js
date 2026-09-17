"use strict";

const { createHmac, timingSafeEqual } = require("crypto");
const EVENT_TYPE = "identity.profile.updated.v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuid = (value, field) => {
  const cleaned = String(value || "").trim().toLowerCase();
  if (!UUID.test(cleaned)) throw new Error(`${field} must be a UUID`);
  return cleaned;
};
const version = (value, field) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${field} must be a positive integer`);
  return parsed;
};
const header = (headers, name) => Array.isArray(headers?.[name]) ? String(headers[name][0] || "") : String(headers?.[name] || "");
const verifySignature = (raw, supplied, secret) => {
  if (!Buffer.isBuffer(raw)) throw new Error("raw request body is required");
  const received = String(supplied || "").trim().toLowerCase();
  if (secret.length < 16 || !/^sha256=[a-f0-9]{64}$/.test(received)) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
};
const clean = (value, max) => {
  if (typeof value !== "string") throw new Error("profile names must be strings");
  const out = value.trim();
  if (out.length > max) throw new Error("profile name is too long");
  return out;
};
const parseIdentityEvent = (raw, headers) => {
  let body;
  try { body = JSON.parse(raw.toString("utf8")); } catch { throw new Error("request body must be valid JSON"); }
  const eventId = uuid(body.event_id, "event_id");
  const tenantId = uuid(body.tenant_id, "tenant_id");
  const userUuid = uuid(body.aggregate_id, "aggregate_id");
  if (body.event_type !== EVENT_TYPE || body.aggregate_type !== "user_profile") throw new Error("unsupported identity event");
  if (header(headers, "x-unified-event-id") !== eventId || header(headers, "x-unified-event-type") !== EVENT_TYPE) throw new Error("event header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "video") throw new Error("consumer header mismatch");
  const profileVersion = version(body.aggregate_version, "aggregate_version");
  if (uuid(body.data?.uuid, "data.uuid") !== userUuid || version(body.data?.profile_version, "profile_version") !== profileVersion) throw new Error("profile identity mismatch");
  const firstName = clean(body.data.first_name, 80);
  const lastName = clean(body.data.last_name, 80);
  return {
    eventId, tenantId, userUuid, version: profileVersion,
    correlationId: uuid(body.correlation_id, "correlation_id"),
    changedFields: Array.isArray(body.changed_fields) ? body.changed_fields.map(String) : [],
    firstName, lastName, displayName: [firstName, lastName].filter(Boolean).join(" ").trim(),
  };
};
const versionDisposition = (stored, incoming) => !Number.isSafeInteger(Number(stored)) ? "new" : Number(stored) > incoming ? "stale" : Number(stored) === incoming ? "replay" : "new";
const videoMutationPlan = (event) => ({
  meetingFilter: { companyId: event.tenantId, createdById: event.userUuid },
  inviteFilter: { companyId: event.tenantId, user_detail: { $elemMatch: { userId: event.userUuid, source: "INTERNAL" } } },
  inviteArrayFilter: { "person.userId": event.userUuid, "person.source": "INTERNAL" },
  recordingFilter: { companyId: event.tenantId, "videoSharedBy.userId": event.userUuid },
});
module.exports = { EVENT_TYPE, verifySignature, parseIdentityEvent, versionDisposition, videoMutationPlan };
