"use strict";

const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: process.env.VIDEO_ENV_FILE || "/var/www/prod/video-api/.env" });
const express = require("express");
const mongoose = require("mongoose");
const identity = require("./videoIdentityLogic");
const company = require("./companyProfileLogic");
const verification = require("./projectionVerification");

const HOST = process.env.IDENTITY_CONSUMER_HOST || "127.0.0.1";
const PORT = Math.max(1024, Math.min(65535, Number(process.env.IDENTITY_CONSUMER_PORT || 3034)));
const SECRET = process.env.IDENTITY_CONSUMER_SECRET || "";
if (SECRET.length < 16) throw new Error("IDENTITY_CONSUMER_SECRET must be at least 16 characters");
if (!process.env.DB_CONNECTION_STR || !process.env.DB_NAME) throw new Error("Video MongoDB configuration is missing");

let connection;
let c;
const locks = new Map();
const serial = (key, task) => {
  const previous = locks.get(key) || Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  locks.set(key, current);
  return current.finally(() => { if (locks.get(key) === current) locks.delete(key); });
};

const summary = (result) => ({ matched: Number(result?.matchedCount || 0), modified: Number(result?.modifiedCount || 0) });

const applyIdentity = (event) => serial(`identity:${event.tenantId}:${event.userUuid}`, async () => {
  const existing = await c.identity.findOne({ tenant_id: event.tenantId, user_uuid: event.userUuid }, { projection: { profile_version: 1 } });
  const disposition = identity.versionDisposition(existing?.profile_version, event.version);
  if (disposition === "stale") return { outcome: "stale", profile_version: Number(existing.profile_version) };
  const plan = identity.videoMutationPlan(event);
  const [meetings, invites, recordings] = await Promise.all([
    c.meetings.updateMany(plan.meetingFilter, { $set: { hostName: event.displayName } }),
    c.invites.updateMany(plan.inviteFilter, { $set: { "user_detail.$[person].name": event.displayName } }, { arrayFilters: [plan.inviteArrayFilter] }),
    c.recordings.updateMany(plan.recordingFilter, { $set: { "videoSharedBy.firstName": event.firstName, "videoSharedBy.lastName": event.lastName } }),
  ]);
  const counts = { meetings: summary(meetings), meeting_invites: summary(invites), video_recordings: summary(recordings) };
  const now = new Date();
  await c.identity.updateOne(
    { tenant_id: event.tenantId, user_uuid: event.userUuid },
    { $set: { profile_version: event.version, event_id: event.eventId, correlation_id: event.correlationId, display_name: event.displayName, first_name: event.firstName, last_name: event.lastName, changed_fields: event.changedFields, counts, applied_at: now, updated_at: now }, $setOnInsert: { created_at: now } },
    { upsert: true },
  );
  return { outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied", profile_version: event.version, counts };
});

const applyCompany = (event) => serial(`company:${event.tenantId}`, async () => {
  const existing = await c.company.findOne({ tenant_id: event.tenantId }, { projection: { company_profile_version: 1 } });
  const disposition = company.versionDisposition(existing?.company_profile_version, event.version);
  if (disposition === "stale") return { outcome: "stale", company_profile_version: Number(existing.company_profile_version) };
  const now = new Date();
  await c.company.updateOne(
    { tenant_id: event.tenantId },
    { $set: { tenant_id: event.tenantId, company_profile_version: event.version, event_id: event.eventId, correlation_id: event.correlationId, changed_fields: event.changedFields, profile: event.profile, applied_at: now, updated_at: now }, $setOnInsert: { created_at: now } },
    { upsert: true },
  );
  return { outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied", company_profile_version: event.version, projection: true };
});

const signed = (label, parser, handler) => async (req, res) => {
  try {
    if (!identity.verifySignature(req.body, req.get("x-unified-signature"), SECRET)) return res.status(401).json({ error: "invalid signature" });
    return res.status(200).json(await handler(parser(req.body, req.headers)));
  } catch (error) {
    const message = String(error?.message || error || "request failed").slice(0, 300);
    console.warn(`[video-central] ${label} rejected: ${message}`);
    return res.status(400).json({ error: message });
  }
};

const start = async () => {
  connection = await mongoose.createConnection(process.env.DB_CONNECTION_STR, { dbName: process.env.DB_NAME, maxPoolSize: 5, minPoolSize: 1, serverSelectionTimeoutMS: 10000 }).asPromise();
  c = {
    meetings: connection.collection("meetings"), invites: connection.collection("meeting_invites"), recordings: connection.collection("video_recordings"),
    identity: connection.collection("video_identity_profile_projections"), company: connection.collection("video_company_profile_projections"),
  };
  await c.identity.createIndex({ tenant_id: 1, user_uuid: 1 }, { unique: true, name: "video_identity_tenant_user_uq" });
  await c.identity.createIndex({ event_id: 1 }, { unique: true, sparse: true, name: "video_identity_event_uq" });
  await c.company.createIndex({ tenant_id: 1 }, { unique: true, name: "video_company_tenant_uq" });
  await c.company.createIndex({ event_id: 1 }, { unique: true, sparse: true, name: "video_company_event_uq" });
  const app = express();
  const raw = express.raw({ type: "application/json", limit: "128kb" });
  app.disable("x-powered-by");
  app.get("/health", (_req, res) => res.status(connection.readyState === 1 ? 200 : 503).json({ service: "video-central-consumer", status: connection.readyState === 1 ? "ok" : "degraded", event_types: [identity.EVENT_TYPE, company.EVENT_TYPE] }));
  app.post("/events/identity-profile", raw, signed("identity", identity.parseIdentityEvent, applyIdentity));
  let verifying = false;
  app.post("/verify/identity-projections", raw, signed("verification", (body, headers) => verification.parseRequest(body, headers, "video"), async (request) => {
    if (verifying) throw new Error("verification busy; retry later");
    verifying = true;
    try { return await verification.verify("video", c, request); } finally { verifying = false; }
  }));
  app.post("/events/company-profile", raw, signed("company", (body, headers) => company.parseCompanyEvent(body, headers, "video"), applyCompany));
  const server = app.listen(PORT, HOST, () => console.log(`[video-central] listening on http://${HOST}:${PORT}`));
  const stop = (signal) => server.close(async () => { console.log(`[video-central] stopping on ${signal}`); await connection.close(false).catch(() => undefined); process.exit(0); });
  process.on("SIGINT", () => stop("SIGINT")); process.on("SIGTERM", () => stop("SIGTERM"));
};
start().catch(async (error) => { console.error("[video-central] fatal", error); await connection?.close(false).catch(() => undefined); process.exit(1); });
