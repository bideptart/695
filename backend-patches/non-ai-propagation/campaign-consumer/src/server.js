"use strict";

const path = require("path");
const dotenv = require("dotenv");
const express = require("express");
const mongoose = require("mongoose");
const {
  EVENT_TYPE,
  RECONCILE_TYPE,
  verifySignature,
  parseIdentityEvent,
  parseReconcileRequest,
  projectionFields,
  isDuplicateOrOlder,
  versionDisposition,
} = require("./identityConsumerLogic");
const companyProfile = require("./companyProfileLogic");
const verification = require("./projectionVerification");

dotenv.config({ path: process.env.CAMPAIGN_ENV_FILE || path.resolve(process.cwd(), ".env") });

const HOST = process.env.IDENTITY_CONSUMER_HOST || "127.0.0.1";
const PORT = Math.max(1024, Math.min(65535, Number(process.env.IDENTITY_CONSUMER_PORT || 3031)));
const SECRET = process.env.IDENTITY_CONSUMER_SECRET || "";
const MONGO_URI = process.env.DB_CONNECTION_STR || "";
const MONGO_DB = process.env.DB_NAME || "";

if (SECRET.length < 16) throw new Error("IDENTITY_CONSUMER_SECRET must be at least 16 characters");
if (!MONGO_URI || !MONGO_DB) throw new Error("campaign MongoDB configuration is missing");

let connection;
let collections;

const olderProjection = (pathName, version) => ({
  $or: [{ [pathName]: { $exists: false } }, { [pathName]: { $lt: version } }],
});

const prefix = (name, values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`${name}.${key}`, value]));

const projectionSummary = (result) => ({
  matched: Number(result?.matchedCount || 0),
  modified: Number(result?.modifiedCount || 0),
});

const applyIdentityEvent = async (event) => {
  const existing = await collections.projections.findOne(
    { tenant_id: event.tenantId, user_uuid: event.userUuid },
    { projection: { profile_version: 1, event_id: 1 } },
  );
  const disposition = versionDisposition(existing?.profile_version, event.version);
  if (disposition === "stale") {
    return { outcome: "stale", profile_version: Number(existing.profile_version), counts: {} };
  }

  const queueFilter = {
    company_uuid: event.tenantId,
    $or: [{ "members.user_uuid": event.userUuid }, { "manager.user_uuid": event.userUuid }],
  };
  const queueIds = (await collections.queues.find(queueFilter, { projection: { _id: 1 } }).toArray()).map((row) => row._id);
  const fields = projectionFields(event);

  const members = await collections.queues.updateMany(
    { company_uuid: event.tenantId, "members.user_uuid": event.userUuid },
    { $set: prefix("members.$[member]", fields) },
    {
      arrayFilters: [{
        "member.user_uuid": event.userUuid,
        $or: [
          { "member.profile_version": { $exists: false } },
          { "member.profile_version": { $lt: event.version } },
        ],
      }],
    },
  );
  const manager = await collections.queues.updateMany(
    {
      company_uuid: event.tenantId,
      "manager.user_uuid": event.userUuid,
      ...olderProjection("manager.profile_version", event.version),
    },
    { $set: prefix("manager", fields) },
  );
  const agents = queueIds.length
    ? await collections.agents.updateMany(
      {
        queue_uuid: { $in: queueIds },
        "user_detail.user_uuid": event.userUuid,
        ...olderProjection("user_detail.profile_version", event.version),
      },
      { $set: prefix("user_detail", fields) },
    )
    : { matchedCount: 0, modifiedCount: 0 };

  const counts = {
    queues_members: projectionSummary(members),
    queues_manager: projectionSummary(manager),
    agents: projectionSummary(agents),
  };
  if (disposition === "replay") {
    return { outcome: "replayed_for_reconciliation", profile_version: event.version, counts };
  }
  const appliedAt = new Date();
  try {
    await collections.projections.updateOne(
      {
        tenant_id: event.tenantId,
        user_uuid: event.userUuid,
        ...olderProjection("profile_version", event.version),
      },
      {
        $set: {
          tenant_id: event.tenantId,
          user_uuid: event.userUuid,
          profile_version: event.version,
          event_id: event.eventId,
          correlation_id: event.correlationId,
          changed_fields: event.changedFields,
          profile: event.profile,
          counts,
          applied_at: appliedAt,
          updated_at: appliedAt,
        },
        $setOnInsert: { created_at: appliedAt },
      },
      { upsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const winner = await collections.projections.findOne({ tenant_id: event.tenantId, user_uuid: event.userUuid });
    if (!isDuplicateOrOlder(winner?.profile_version, event.version)) throw error;
    return { outcome: "concurrent_newer_version", profile_version: Number(winner.profile_version), counts };
  }
  return { outcome: "applied", profile_version: event.version, counts };
};

const reconcileIdentity = async (request) => {
  const queueFilter = {
    company_uuid: request.tenantId,
    $or: [{ "members.user_uuid": request.userUuid }, { "manager.user_uuid": request.userUuid }],
  };
  const queueIds = (await collections.queues.find(queueFilter, { projection: { _id: 1 } }).toArray()).map((row) => row._id);
  const [projection, memberBehind, managerBehind, agentBehind] = await Promise.all([
    collections.projections.findOne(
      { tenant_id: request.tenantId, user_uuid: request.userUuid },
      { projection: { profile_version: 1, event_id: 1, applied_at: 1 } },
    ),
    collections.queues.countDocuments({
      company_uuid: request.tenantId,
      members: { $elemMatch: { user_uuid: request.userUuid, ...olderProjection("profile_version", request.version) } },
    }),
    collections.queues.countDocuments({
      company_uuid: request.tenantId,
      "manager.user_uuid": request.userUuid,
      ...olderProjection("manager.profile_version", request.version),
    }),
    queueIds.length
      ? collections.agents.countDocuments({
        queue_uuid: { $in: queueIds },
        "user_detail.user_uuid": request.userUuid,
        ...olderProjection("user_detail.profile_version", request.version),
      })
      : 0,
  ]);
  const storedVersion = Number(projection?.profile_version || 0);
  const behind = { queues_members: memberBehind, queues_manager: managerBehind, agents: agentBehind };
  return {
    request_id: request.requestId,
    expected_version: request.version,
    stored_version: storedVersion,
    event_id: projection?.event_id || null,
    applied_at: projection?.applied_at || null,
    behind,
    in_sync: storedVersion >= request.version && Object.values(behind).every((value) => Number(value) === 0),
  };
};

const applyCompanyEvent = async (event) => {
  const existing = await collections.companyProjections.findOne(
    { tenant_id: event.tenantId },
    { projection: { company_profile_version: 1 } },
  );
  const disposition = companyProfile.versionDisposition(existing?.company_profile_version, event.version);
  if (disposition === "stale") {
    return { outcome: "stale", company_profile_version: Number(existing.company_profile_version) };
  }
  const now = new Date();
  await collections.companyProjections.updateOne(
    { tenant_id: event.tenantId },
    {
      $set: {
        tenant_id: event.tenantId,
        company_profile_version: event.version,
        event_id: event.eventId,
        correlation_id: event.correlationId,
        changed_fields: event.changedFields,
        profile: event.profile,
        applied_at: now,
        updated_at: now,
      },
      $setOnInsert: { created_at: now },
    },
    { upsert: true },
  );
  return {
    outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied",
    company_profile_version: event.version,
    projection: true,
  };
};

const signedJson = (type, parser, handler) => async (req, res) => {
  try {
    if (!verifySignature(req.body, req.get("x-unified-signature"), SECRET)) {
      return res.status(401).json({ error: "invalid signature" });
    }
    const parsed = parser(req.body, req.headers);
    const result = await handler(parsed);
    return res.status(200).json(result);
  } catch (error) {
    const message = String(error?.message || error || "request failed").slice(0, 300);
    console.warn(`[campaign-identity] ${type} rejected: ${message}`);
    return res.status(400).json({ error: message });
  }
};

const start = async () => {
  connection = await mongoose.createConnection(MONGO_URI, {
    dbName: MONGO_DB,
    maxPoolSize: 5,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 10000,
  }).asPromise();
  collections = {
    queues: connection.collection("queues"),
    agents: connection.collection("agents"),
    projections: connection.collection("identity_profile_projections"),
    companyProjections: connection.collection("campaign_company_profile_projections"),
  };
  await collections.projections.createIndex({ tenant_id: 1, user_uuid: 1 }, { unique: true, name: "identity_projection_tenant_user_uq" });
  await collections.projections.createIndex({ event_id: 1 }, { unique: true, sparse: true, name: "identity_projection_event_uq" });
  await collections.companyProjections.createIndex({ tenant_id: 1 }, { unique: true, name: "campaign_company_tenant_uq" });
  await collections.companyProjections.createIndex({ event_id: 1 }, { unique: true, sparse: true, name: "campaign_company_event_uq" });

  const app = express();
  const rawJson = express.raw({ type: "application/json", limit: "128kb" });
  app.disable("x-powered-by");
  app.get("/health", (_req, res) => res.status(connection.readyState === 1 ? 200 : 503).json({
    service: "campaign-identity-consumer",
    status: connection.readyState === 1 ? "ok" : "degraded",
    event_types: [EVENT_TYPE, companyProfile.EVENT_TYPE],
    reconciliation_type: RECONCILE_TYPE,
  }));
  app.post("/events/identity-profile", rawJson, signedJson("event", parseIdentityEvent, applyIdentityEvent));
  app.post("/events/company-profile", rawJson, signedJson(
    "company event",
    (body, headers) => companyProfile.parseCompanyEvent(body, headers, "campaign"),
    applyCompanyEvent,
  ));
  app.post("/reconcile/identity-profile", rawJson, signedJson("reconciliation", parseReconcileRequest, reconcileIdentity));
  let verifying = false;
  app.post("/verify/identity-projections", rawJson, signedJson("verification", (body, headers) => verification.parseRequest(body, headers, "campaign"), async (request) => {
    if (verifying) throw new Error("verification busy; retry later");
    verifying = true;
    try { return await verification.verify("campaign", { ...collections, identity: collections.projections }, request); } finally { verifying = false; }
  }));
  const server = app.listen(PORT, HOST, () => console.log(`[campaign-identity] listening on http://${HOST}:${PORT}`));

  const stop = async (signal) => {
    console.log(`[campaign-identity] stopping on ${signal}`);
    server.close(async () => {
      await connection.close(false).catch(() => undefined);
      process.exit(0);
    });
  };
  process.on("SIGINT", () => void stop("SIGINT"));
  process.on("SIGTERM", () => void stop("SIGTERM"));
};

start().catch(async (error) => {
  console.error("[campaign-identity] fatal", error);
  await connection?.close(false).catch(() => undefined);
  process.exit(1);
});
