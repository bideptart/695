"use strict";

const { createHmac, timingSafeEqual } = require("crypto");

const EVENT_TYPE = "company.profile.updated.v1";
const AGGREGATE_TYPE = "company_profile";
const PROFILE_FIELDS = ["name", "address", "city", "state", "country", "postal_code"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuid = (value, field) => {
  const cleaned = String(value || "").trim().toLowerCase();
  if (!UUID.test(cleaned)) throw new Error(`${field} must be a UUID`);
  return cleaned;
};

const positiveVersion = (value, field) => {
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error(`${field} must be a positive integer`);
  return version;
};

const text = (value, field, max, nullable = false) => {
  if ((value === null || value === undefined || value === "") && nullable) return null;
  if (typeof value !== "string") throw new Error(`${field} must be a string${nullable ? " or null" : ""}`);
  const cleaned = value.trim();
  if (!nullable && !cleaned) throw new Error(`${field} is required`);
  if (cleaned.length > max) throw new Error(`${field} is too long`);
  return cleaned || null;
};

const header = (headers, name) => {
  const value = headers?.[name];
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

const parseCompanyEvent = (rawBody, headers, consumerKey) => {
  let body;
  try { body = JSON.parse(rawBody.toString("utf8")); } catch { throw new Error("request body must be valid JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("request body must be an object");
  const eventId = uuid(body.event_id, "event_id");
  const tenantId = uuid(body.tenant_id, "tenant_id");
  if (body.event_type !== EVENT_TYPE) throw new Error("unsupported event_type");
  if (body.aggregate_type !== AGGREGATE_TYPE) throw new Error(`aggregate_type must be ${AGGREGATE_TYPE}`);
  if (uuid(body.aggregate_id, "aggregate_id") !== tenantId) throw new Error("aggregate tenant mismatch");
  if (header(headers, "x-unified-event-id") !== eventId) throw new Error("event id header mismatch");
  if (header(headers, "x-unified-event-type") !== EVENT_TYPE) throw new Error("event type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== consumerKey) throw new Error("consumer header mismatch");
  const version = positiveVersion(body.aggregate_version, "aggregate_version");
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) throw new Error("data must be an object");
  if (uuid(body.data.uuid, "data.uuid") !== tenantId) throw new Error("data tenant mismatch");
  if (positiveVersion(body.data.company_profile_version, "company_profile_version") !== version) throw new Error("profile version mismatch");
  const changedFields = Array.isArray(body.changed_fields) ? [...new Set(body.changed_fields.map(String))] : [];
  if (changedFields.some((field) => !PROFILE_FIELDS.includes(field))) throw new Error("changed_fields contains an unsupported field");
  return {
    eventId,
    tenantId,
    version,
    correlationId: uuid(body.correlation_id, "correlation_id"),
    changedFields,
    profile: {
      name: text(body.data.name, "name", 160),
      address: text(body.data.address, "address", 255, true),
      city: text(body.data.city, "city", 120, true),
      state: text(body.data.state, "state", 120, true),
      country: text(body.data.country, "country", 120, true),
      postal_code: text(body.data.postal_code, "postal_code", 40, true),
    },
  };
};

const versionDisposition = (stored, incoming) => {
  if (!Number.isSafeInteger(Number(stored))) return "new";
  if (Number(stored) > Number(incoming)) return "stale";
  if (Number(stored) === Number(incoming)) return "replay";
  return "new";
};

const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  return JSON.stringify(value === undefined ? null : value);
};

module.exports = { EVENT_TYPE, PROFILE_FIELDS, verifySignature, parseCompanyEvent, versionDisposition, canonicalJson };
