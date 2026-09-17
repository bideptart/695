"use strict";

const path = require("path");
const dotenv = require("dotenv");

const DEFAULT_API_ROOT = process.env.DEFAULT_API_ROOT || "/var/www/prod/default-api";
dotenv.config({ path: process.env.DEFAULT_API_ENV_FILE || path.join(DEFAULT_API_ROOT, ".env") });
dotenv.config({ path: process.env.IDENTITY_OUTBOX_ENV_FILE || "/etc/unified/identity-outbox.env", override: true });

const express = require("express");
const { QueryTypes, Transaction } = require("sequelize");
const { sequelize } = require(path.join(DEFAULT_API_ROOT, "dist/config/database"));
const {
  EVENT_TYPE,
  RECONCILE_TYPE,
  verifySignature,
  parseIdentityEvent,
  parseReconcileRequest,
  summarizeTransactions,
  versionDisposition,
} = require("./billingIdentityLogic");
const companyProfile = require("./companyProfileLogic");

const HOST = process.env.BILLING_IDENTITY_CONSUMER_HOST || "127.0.0.1";
const PORT = Math.max(1024, Math.min(65535, Number(process.env.BILLING_IDENTITY_CONSUMER_PORT || 3033)));
const SECRET = process.env.IDENTITY_CONSUMER_SECRET_BILLING || "";

if (SECRET.length < 16) throw new Error("IDENTITY_CONSUMER_SECRET_BILLING must be at least 16 characters");

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS billing_identity_receipts (
  tenant_id VARCHAR(36) NOT NULL,
  user_uuid VARCHAR(36) NOT NULL,
  profile_version BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) NOT NULL,
  transaction_count INT UNSIGNED NOT NULL DEFAULT 0,
  wrong_company_count INT UNSIGNED NOT NULL DEFAULT 0,
  integrity_status VARCHAR(16) NOT NULL DEFAULT 'ok',
  verified_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_uuid),
  UNIQUE KEY billing_identity_receipts_event_uq (event_id),
  KEY billing_identity_receipts_status (integrity_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const CREATE_COMPANY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS billing_company_profile_receipts (
  tenant_id VARCHAR(36) NOT NULL PRIMARY KEY,
  company_profile_version BIGINT UNSIGNED NOT NULL,
  central_version BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) NOT NULL,
  integrity_status VARCHAR(16) NOT NULL DEFAULT 'ok',
  verified_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY billing_company_profile_event_uq (event_id),
  KEY billing_company_profile_status (integrity_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const readOwnerAndTransactions = async (tenantId, userUuid, transaction) => {
  const owners = await sequelize.query(
    `select uuid, company_uuid, profile_version
       from users
      where deleted_at is null
        and binary uuid = binary ?
        and binary company_uuid = binary ?
      limit 1`,
    { replacements: [userUuid, tenantId], type: QueryTypes.SELECT, transaction },
  );
  const owner = owners[0];
  if (!owner) throw new Error("central profile owner was not found for this tenant");
  const transactions = await sequelize.query(
    `select uuid, company_uuid
       from billings
      where binary user_uuid = binary ?`,
    { replacements: [userUuid], type: QueryTypes.SELECT, transaction },
  );
  return { owner, summary: summarizeTransactions(owner, transactions) };
};

const applyIdentityEvent = async (event) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
}, async (transaction) => {
  const existingRows = await sequelize.query(
    `select profile_version from billing_identity_receipts
      where binary tenant_id = binary ? and binary user_uuid = binary ?
      limit 1`,
    { replacements: [event.tenantId, event.userUuid], type: QueryTypes.SELECT, transaction },
  );
  const disposition = versionDisposition(existingRows[0]?.profile_version, event.version);
  if (disposition === "stale") {
    return { outcome: "stale", profile_version: Number(existingRows[0].profile_version), immutable_history: true };
  }
  const { owner, summary } = await readOwnerAndTransactions(event.tenantId, event.userUuid, transaction);
  if (Number(owner.profile_version) < event.version) throw new Error("central owner version is behind the event");
  await sequelize.query(
    `insert into billing_identity_receipts
       (tenant_id, user_uuid, profile_version, event_id, transaction_count,
        wrong_company_count, integrity_status, verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, now(), now(), now())
     on duplicate key update
       profile_version = if(profile_version <= values(profile_version), values(profile_version), profile_version),
       event_id = if(profile_version <= values(profile_version), values(event_id), event_id),
       transaction_count = values(transaction_count),
       wrong_company_count = values(wrong_company_count),
       integrity_status = values(integrity_status),
       verified_at = now(), updated_at = now()`,
    {
      replacements: [
        event.tenantId,
        event.userUuid,
        event.version,
        event.eventId,
        summary.transactions,
        summary.wrong_company,
        summary.integrity_status,
      ],
      transaction,
    },
  );
  return {
    outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied",
    profile_version: event.version,
    immutable_history: true,
    ...summary,
  };
});

const reconcileIdentity = async (request) => {
  const receiptRows = await sequelize.query(
    `select profile_version, event_id, verified_at
       from billing_identity_receipts
      where binary tenant_id = binary ? and binary user_uuid = binary ?
      limit 1`,
    { replacements: [request.tenantId, request.userUuid], type: QueryTypes.SELECT },
  );
  const { summary } = await readOwnerAndTransactions(request.tenantId, request.userUuid);
  const receipt = receiptRows[0];
  const storedVersion = Number(receipt?.profile_version || 0);
  return {
    request_id: request.requestId,
    expected_version: request.version,
    stored_version: storedVersion,
    event_id: receipt?.event_id || null,
    verified_at: receipt?.verified_at || null,
    immutable_history: true,
    ...summary,
    in_sync: storedVersion >= request.version && summary.integrity_status === "ok",
  };
};

const readCentralCompany = async (event, transaction) => {
  const rows = await sequelize.query(
    `select uuid, name, address, city, state, country, postal_code, company_profile_version
       from companies where deleted_at is null and binary uuid = binary ? limit 1`,
    { replacements: [event.tenantId], type: QueryTypes.SELECT, transaction },
  );
  const central = rows[0];
  if (!central) throw new Error("central company profile was not found");
  const centralVersion = Number(central.company_profile_version || 0);
  if (centralVersion < event.version) throw new Error("central company profile is behind the event");
  const centralProfile = {
    name: String(central.name || "").trim(),
    address: central.address || null,
    city: central.city || null,
    state: central.state || null,
    country: central.country || null,
    postal_code: central.postal_code || null,
  };
  if (centralVersion === event.version && companyProfile.canonicalJson(centralProfile) !== companyProfile.canonicalJson(event.profile)) {
    throw new Error("central company profile does not match the event");
  }
  return { centralVersion, integrity: centralVersion === event.version ? "ok" : "superseded" };
};

const applyCompanyEvent = async (event) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
}, async (transaction) => {
  const existing = await sequelize.query(
    `select company_profile_version from billing_company_profile_receipts where binary tenant_id = binary ? limit 1`,
    { replacements: [event.tenantId], type: QueryTypes.SELECT, transaction },
  );
  const disposition = companyProfile.versionDisposition(existing[0]?.company_profile_version, event.version);
  if (disposition === "stale") return { outcome: "stale", company_profile_version: Number(existing[0].company_profile_version), direct_read: true };
  const checked = await readCentralCompany(event, transaction);
  await sequelize.query(
    `insert into billing_company_profile_receipts
       (tenant_id, company_profile_version, central_version, event_id, integrity_status, verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, now(), now(), now())
     on duplicate key update
       event_id = if(company_profile_version <= values(company_profile_version), values(event_id), event_id),
       integrity_status = if(company_profile_version <= values(company_profile_version), values(integrity_status), integrity_status),
       company_profile_version = greatest(company_profile_version, values(company_profile_version)),
       central_version = greatest(central_version, values(central_version)), verified_at = now(), updated_at = now()`,
    { replacements: [event.tenantId, event.version, checked.centralVersion, event.eventId, checked.integrity], transaction },
  );
  return { outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied", company_profile_version: event.version, central_version: checked.centralVersion, integrity_status: checked.integrity, direct_read: true };
});

const signedJson = (type, parser, handler) => async (req, res) => {
  try {
    if (!verifySignature(req.body, req.get("x-unified-signature"), SECRET)) {
      return res.status(401).json({ error: "invalid signature" });
    }
    return res.status(200).json(await handler(parser(req.body, req.headers)));
  } catch (error) {
    const message = String(error?.message || error || "request failed").slice(0, 300);
    console.warn(`[billing-identity] ${type} rejected: ${message}`);
    return res.status(400).json({ error: message });
  }
};

const start = async () => {
  await sequelize.authenticate();
  await sequelize.query(CREATE_TABLE_SQL);
  await sequelize.query(CREATE_COMPANY_TABLE_SQL);
  const app = express();
  const rawJson = express.raw({ type: "application/json", limit: "128kb" });
  app.disable("x-powered-by");
  app.get("/health", async (_req, res) => {
    try {
      await sequelize.query("select 1");
      return res.status(200).json({ service: "billing-central-consumer", status: "ok", event_types: [EVENT_TYPE, companyProfile.EVENT_TYPE], reconciliation_type: RECONCILE_TYPE, identity_storage: "version_receipt_only", company_storage: "version_receipt_only", history: "immutable" });
    } catch {
      return res.status(503).json({ service: "billing-identity-consumer", status: "degraded" });
    }
  });
  app.post("/events/identity-profile", rawJson, signedJson("event", parseIdentityEvent, applyIdentityEvent));
  app.post("/events/company-profile", rawJson, signedJson("company event", (body, headers) => companyProfile.parseCompanyEvent(body, headers, "billing"), applyCompanyEvent));
  app.post("/reconcile/identity-profile", rawJson, signedJson("reconciliation", parseReconcileRequest, reconcileIdentity));
  const server = app.listen(PORT, HOST, () => console.log(`[billing-identity] listening on http://${HOST}:${PORT}`));
  const stop = (signal) => {
    console.log(`[billing-identity] stopping on ${signal}`);
    server.close(async () => {
      await sequelize.close().catch(() => undefined);
      process.exit(0);
    });
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
};

start().catch(async (error) => {
  console.error("[billing-identity] fatal", error);
  await sequelize.close().catch(() => undefined);
  process.exit(1);
});
