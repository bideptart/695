"use strict";

const {
  verifySignature,
  versionDisposition,
} = require("./pbxIdentityLogic");

const EVENT_TYPE = "office.policy.updated.v1";
const RECONCILE_TYPE = "office.policy.reconcile.v1";
const AGGREGATE_TYPE = "site_policy_section";
const SECTIONS = new Set([
  "voicemail_pin",
  "recording",
  "transcription",
  "ai_call_monitoring",
  "display_number",
  "operational_hours",
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const uuid = (value, field) => {
  const cleaned = String(value || "").trim();
  if (!UUID_PATTERN.test(cleaned)) throw new Error(`${field} must be a UUID`);
  return cleaned.toLowerCase();
};

const positiveVersion = (value, field = "policy_version") => {
  const version = Number(value);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error(`${field} must be a positive integer`);
  return version;
};

const section = (value) => {
  const cleaned = String(value || "").trim();
  if (!SECTIONS.has(cleaned)) throw new Error("section is not an allowed office policy section");
  return cleaned;
};

const header = (headers, name) => {
  const value = headers && headers[name];
  return Array.isArray(value) ? String(value[0] || "") : String(value || "");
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

const parseOfficePolicyEvent = (rawBody, headers) => {
  const body = parseObject(rawBody);
  const eventId = uuid(body.event_id, "event_id");
  const tenantId = uuid(body.tenant_id, "tenant_id");
  const sectionUuid = uuid(body.aggregate_id, "aggregate_id");
  if (body.event_type !== EVENT_TYPE) throw new Error("unsupported event_type");
  if (body.aggregate_type !== AGGREGATE_TYPE) throw new Error(`aggregate_type must be ${AGGREGATE_TYPE}`);
  if (header(headers, "x-unified-event-id") !== eventId) throw new Error("event id header mismatch");
  if (header(headers, "x-unified-event-type") !== EVENT_TYPE) throw new Error("event type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "pbx") throw new Error("consumer header mismatch");
  const version = positiveVersion(body.aggregate_version, "aggregate_version");
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) throw new Error("data must be an object");
  if (uuid(body.data.uuid, "data.uuid") !== sectionUuid) throw new Error("data UUID mismatch");
  if (uuid(body.data.company_uuid, "data.company_uuid") !== tenantId) throw new Error("data company mismatch");
  if (positiveVersion(body.data.version, "data.version") !== version) throw new Error("policy version mismatch");
  if (body.data.settings === null || typeof body.data.settings !== "object") throw new Error("data.settings must be an object or array");
  return {
    eventId,
    tenantId,
    sectionUuid,
    siteUuid: uuid(body.data.site_uuid, "data.site_uuid"),
    section: section(body.data.section),
    settings: body.data.settings,
    version,
  };
};

const parseOfficePolicyReconcileRequest = (rawBody, headers) => {
  const body = parseObject(rawBody);
  if (header(headers, "x-unified-event-type") !== RECONCILE_TYPE) throw new Error("reconciliation type header mismatch");
  if (header(headers, "x-unified-delivery-consumer") !== "pbx") throw new Error("consumer header mismatch");
  const requestId = uuid(body.request_id, "request_id");
  if (header(headers, "x-unified-event-id") !== requestId) throw new Error("request id header mismatch");
  return {
    requestId,
    tenantId: uuid(body.tenant_id, "tenant_id"),
    siteUuid: uuid(body.site_uuid, "site_uuid"),
    section: section(body.section),
    version: positiveVersion(body.policy_version),
  };
};

const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

const compareCentralPolicy = (event, centralRow) => {
  if (!centralRow) throw new Error("central office policy row was not found");
  const centralVersion = positiveVersion(centralRow.version, "central version");
  if (String(centralRow.uuid || "").toLowerCase() !== event.sectionUuid) throw new Error("central section UUID mismatch");
  if (String(centralRow.company_uuid || "").toLowerCase() !== event.tenantId) throw new Error("central company mismatch");
  if (String(centralRow.site_uuid || "").toLowerCase() !== event.siteUuid) throw new Error("central site mismatch");
  if (String(centralRow.section || "") !== event.section) throw new Error("central section mismatch");
  if (centralVersion < event.version) throw new Error("central office policy version is behind the event");
  if (centralVersion === event.version && canonicalJson(centralRow.settings) !== canonicalJson(event.settings)) {
    throw new Error("central office policy settings do not match the event");
  }
  return {
    central_version: centralVersion,
    integrity_status: centralVersion === event.version ? "ok" : "superseded",
  };
};

module.exports = {
  EVENT_TYPE,
  RECONCILE_TYPE,
  AGGREGATE_TYPE,
  SECTIONS,
  verifySignature,
  versionDisposition,
  parseOfficePolicyEvent,
  parseOfficePolicyReconcileRequest,
  canonicalJson,
  compareCentralPolicy,
};
