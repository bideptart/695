"use strict";

const path = require("path");
const fs = require("fs");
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
  summarizeDevices,
  versionDisposition,
} = require("./aiIdentityLogic");
const {
  EVENT_TYPE: OFFICE_POLICY_EVENT_TYPE,
  RECONCILE_TYPE: OFFICE_POLICY_RECONCILE_TYPE,
  parseOfficePolicyEvent,
  parseOfficePolicyReconcileRequest,
  compareCentralPolicy,
} = require("./aiOfficePolicyLogic");
const companyProfile = require("./companyProfileLogic");

const HOST = process.env.AI_CENTRAL_CONSUMER_HOST || "127.0.0.1";
const PORT = Math.max(1024, Math.min(65535, Number(process.env.AI_CENTRAL_CONSUMER_PORT || 3035)));
const SECRET = process.env.IDENTITY_CONSUMER_SECRET_AI || "";

if (SECRET.length < 16) throw new Error("IDENTITY_CONSUMER_SECRET_AI must be at least 16 characters");

/* This is a receipt/verification consumer, not a second profile or policy
   owner. Refuse to start (and therefore refuse acknowledgements) unless the
   production AI paths still read the central hierarchy directly. */
const AI_RUNTIME_CONTRACTS = [
  {
    file: path.join(DEFAULT_API_ROOT, "dist/controllers/CallTranscribe/index.js"),
    patterns: ["SettingsHierarchyService", "centralToggle", "transcription", "ai_call_monitoring"],
  },
  {
    file: path.join(DEFAULT_API_ROOT, "dist/controllers/VoicemailProcess/index.js"),
    patterns: ["SitePolicyService", ".effective(", "voicemail_to_text"],
  },
];

const verifyAiRuntimeContracts = () => {
  for (const contract of AI_RUNTIME_CONTRACTS) {
    const source = fs.readFileSync(contract.file, "utf8");
    const missing = contract.patterns.filter((pattern) => !source.includes(pattern));
    if (missing.length) throw new Error(`AI runtime contract missing in ${contract.file}: ${missing.join(", ")}`);
  }
  return { call_transcription: "central_hierarchy", voicemail_transcription: "central_office_policy" };
};

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS ai_identity_receipts (
  tenant_id VARCHAR(36) NOT NULL,
  user_uuid VARCHAR(36) NOT NULL,
  profile_version BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) NOT NULL,
  device_count INT UNSIGNED NOT NULL DEFAULT 0,
  wrong_company_count INT UNSIGNED NOT NULL DEFAULT 0,
  wrong_extension_count INT UNSIGNED NOT NULL DEFAULT 0,
  integrity_status VARCHAR(16) NOT NULL DEFAULT 'ok',
  verified_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_uuid),
  UNIQUE KEY ai_identity_receipts_event_uq (event_id),
  KEY ai_identity_receipts_status (integrity_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const CREATE_OFFICE_POLICY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS ai_office_policy_receipts (
  tenant_id VARCHAR(36) NOT NULL,
  site_uuid VARCHAR(36) NOT NULL,
  section VARCHAR(40) NOT NULL,
  section_uuid VARCHAR(36) NOT NULL,
  policy_version BIGINT UNSIGNED NOT NULL,
  central_version BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) NOT NULL,
  integrity_status VARCHAR(16) NOT NULL DEFAULT 'ok',
  verified_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, site_uuid, section),
  UNIQUE KEY ai_office_policy_receipts_event_uq (event_id),
  KEY ai_office_policy_receipts_status (integrity_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const CREATE_COMPANY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS ai_company_profile_receipts (
  tenant_id VARCHAR(36) NOT NULL PRIMARY KEY,
  company_profile_version BIGINT UNSIGNED NOT NULL,
  central_version BIGINT UNSIGNED NOT NULL,
  event_id CHAR(36) NOT NULL,
  integrity_status VARCHAR(16) NOT NULL DEFAULT 'ok',
  verified_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY ai_company_profile_event_uq (event_id),
  KEY ai_company_profile_status (integrity_status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const readOwnerAndDevices = async (tenantId, userUuid, transaction) => {
  const owners = await sequelize.query(
    `select uuid, company_uuid, extension, profile_version, deleted_at
       from users
      where binary uuid = binary ?
        and binary company_uuid = binary ?
      limit 1`,
    { replacements: [userUuid, tenantId], type: QueryTypes.SELECT, transaction },
  );
  const owner = owners[0];
  if (!owner) throw new Error("central profile owner was not found for this tenant");
  const devices = owner.deleted_at ? [] : await sequelize.query(
    `select uuid, company_uuid, sip_username
       from sip_devices
      where deleted_at is null and binary user_uuid = binary ?`,
    { replacements: [userUuid], type: QueryTypes.SELECT, transaction },
  );
  return { owner, devices, summary: summarizeDevices(owner, devices) };
};

const applyIdentityEvent = async (event) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
}, async (transaction) => {
  const existingRows = await sequelize.query(
    `select profile_version from ai_identity_receipts
      where binary tenant_id = binary ? and binary user_uuid = binary ?
      limit 1`,
    { replacements: [event.tenantId, event.userUuid], type: QueryTypes.SELECT, transaction },
  );
  const disposition = versionDisposition(existingRows[0]?.profile_version, event.version);
  if (disposition === "stale") {
    return { outcome: "stale", profile_version: Number(existingRows[0].profile_version), direct_read: true };
  }
  const { owner, summary } = await readOwnerAndDevices(event.tenantId, event.userUuid, transaction);
  if (Number(owner.profile_version) < event.version) throw new Error("central owner version is behind the event");
  await sequelize.query(
    `insert into ai_identity_receipts
       (tenant_id, user_uuid, profile_version, event_id, device_count,
        wrong_company_count, wrong_extension_count, integrity_status,
        verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, now(), now(), now())
     on duplicate key update
       profile_version = if(profile_version <= values(profile_version), values(profile_version), profile_version),
       event_id = if(profile_version <= values(profile_version), values(event_id), event_id),
       device_count = values(device_count),
       wrong_company_count = values(wrong_company_count),
       wrong_extension_count = values(wrong_extension_count),
       integrity_status = values(integrity_status),
       verified_at = now(), updated_at = now()`,
    {
      replacements: [
        event.tenantId,
        event.userUuid,
        event.version,
        event.eventId,
        summary.devices,
        summary.wrong_company,
        summary.wrong_extension,
        summary.integrity_status,
      ],
      transaction,
    },
  );
  return {
    outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied",
    profile_version: event.version,
    direct_read: true,
    ...summary,
  };
});

const reconcileIdentity = async (request) => {
  const receiptRows = await sequelize.query(
    `select profile_version, event_id, verified_at
       from ai_identity_receipts
      where binary tenant_id = binary ? and binary user_uuid = binary ?
      limit 1`,
    { replacements: [request.tenantId, request.userUuid], type: QueryTypes.SELECT },
  );
  const { summary } = await readOwnerAndDevices(request.tenantId, request.userUuid);
  const receipt = receiptRows[0];
  const storedVersion = Number(receipt?.profile_version || 0);
  return {
    request_id: request.requestId,
    expected_version: request.version,
    stored_version: storedVersion,
    event_id: receipt?.event_id || null,
    verified_at: receipt?.verified_at || null,
    direct_read: true,
    ...summary,
    in_sync: storedVersion >= request.version && summary.integrity_status === "ok",
  };
};

const readCentralOfficePolicy = async (input, transaction) => {
  const rows = await sequelize.query(
    `select p.uuid, p.company_uuid, p.site_uuid, p.section, p.settings, p.version
       from site_policy_sections p
       join sites s on s.uuid = p.site_uuid and s.company_uuid = p.company_uuid and s.deleted_at is null
      where binary p.company_uuid = binary ?
        and binary p.site_uuid = binary ?
        and p.section = ?
      limit 1`,
    {
      replacements: [input.tenantId, input.siteUuid, input.section],
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  if (rows[0] && typeof rows[0].settings === "string") {
    try { rows[0].settings = JSON.parse(rows[0].settings); } catch { /* comparison will reject malformed data */ }
  }
  return rows[0] || null;
};

const applyOfficePolicyEvent = async (event) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
}, async (transaction) => {
  const existingRows = await sequelize.query(
    `select policy_version from ai_office_policy_receipts
      where binary tenant_id = binary ? and binary site_uuid = binary ? and section = ?
      limit 1`,
    { replacements: [event.tenantId, event.siteUuid, event.section], type: QueryTypes.SELECT, transaction },
  );
  const disposition = versionDisposition(existingRows[0]?.policy_version, event.version);
  if (disposition === "stale") {
    return { outcome: "stale", policy_version: Number(existingRows[0].policy_version), direct_read: true };
  }

  const central = await readCentralOfficePolicy(event, transaction);
  const integrity = compareCentralPolicy(event, central);
  await sequelize.query(
    `insert into ai_office_policy_receipts
       (tenant_id, site_uuid, section, section_uuid, policy_version, central_version,
        event_id, integrity_status, verified_at, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, now(), now(), now())
     on duplicate key update
       section_uuid = if(policy_version <= values(policy_version), values(section_uuid), section_uuid),
       event_id = if(policy_version <= values(policy_version), values(event_id), event_id),
       central_version = greatest(central_version, values(central_version)),
       integrity_status = if(policy_version <= values(policy_version), values(integrity_status), integrity_status),
       policy_version = greatest(policy_version, values(policy_version)),
       verified_at = now(), updated_at = now()`,
    {
      replacements: [
        event.tenantId,
        event.siteUuid,
        event.section,
        event.sectionUuid,
        event.version,
        integrity.central_version,
        event.eventId,
        integrity.integrity_status,
      ],
      transaction,
    },
  );
  return {
    outcome: disposition === "replay" ? "replayed_for_reconciliation" : "applied",
    policy_version: event.version,
    direct_read: true,
    ...integrity,
  };
});

const reconcileOfficePolicy = async (request) => {
  const receiptRows = await sequelize.query(
    `select policy_version, central_version, event_id, integrity_status, verified_at
       from ai_office_policy_receipts
      where binary tenant_id = binary ? and binary site_uuid = binary ? and section = ?
      limit 1`,
    { replacements: [request.tenantId, request.siteUuid, request.section], type: QueryTypes.SELECT },
  );
  const central = await readCentralOfficePolicy(request);
  const centralVersion = Number(central?.version || 0);
  const receipt = receiptRows[0];
  const storedVersion = Number(receipt?.policy_version || 0);
  return {
    request_id: request.requestId,
    expected_version: request.version,
    stored_version: storedVersion,
    central_version: centralVersion,
    event_id: receipt?.event_id || null,
    integrity_status: receipt?.integrity_status || null,
    verified_at: receipt?.verified_at || null,
    direct_read: true,
    in_sync: storedVersion >= request.version && centralVersion >= request.version && receipt?.integrity_status === "ok",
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
  const centralProfile = { name: String(central.name || "").trim(), address: central.address || null, city: central.city || null, state: central.state || null, country: central.country || null, postal_code: central.postal_code || null };
  if (centralVersion === event.version && companyProfile.canonicalJson(centralProfile) !== companyProfile.canonicalJson(event.profile)) throw new Error("central company profile does not match the event");
  return { centralVersion, integrity: centralVersion === event.version ? "ok" : "superseded" };
};

const applyCompanyEvent = async (event) => sequelize.transaction({
  isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED,
}, async (transaction) => {
  const existing = await sequelize.query(
    `select company_profile_version from ai_company_profile_receipts where binary tenant_id = binary ? limit 1`,
    { replacements: [event.tenantId], type: QueryTypes.SELECT, transaction },
  );
  const disposition = companyProfile.versionDisposition(existing[0]?.company_profile_version, event.version);
  if (disposition === "stale") return { outcome: "stale", company_profile_version: Number(existing[0].company_profile_version), direct_read: true };
  const checked = await readCentralCompany(event, transaction);
  await sequelize.query(
    `insert into ai_company_profile_receipts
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
    const parsed = parser(req.body, req.headers);
    return res.status(200).json(await handler(parsed));
  } catch (error) {
    const message = String(error?.message || error || "request failed").slice(0, 300);
    console.warn(`[ai-central] ${type} rejected: ${message}`);
    return res.status(400).json({ error: message });
  }
};

const start = async () => {
  const runtimeContracts = verifyAiRuntimeContracts();
  await sequelize.authenticate();
  await sequelize.query(CREATE_TABLE_SQL);
  await sequelize.query(CREATE_OFFICE_POLICY_TABLE_SQL);
  await sequelize.query(CREATE_COMPANY_TABLE_SQL);
  const app = express();
  const rawJson = express.raw({ type: "application/json", limit: "128kb" });
  app.disable("x-powered-by");
  app.get("/health", async (_req, res) => {
    try {
      await sequelize.query("select 1");
      return res.status(200).json({
        service: "ai-central-consumer",
        status: "ok",
        event_types: [EVENT_TYPE, OFFICE_POLICY_EVENT_TYPE, companyProfile.EVENT_TYPE],
        reconciliation_types: [RECONCILE_TYPE, OFFICE_POLICY_RECONCILE_TYPE],
        identity_storage: "version_receipt_only",
        office_policy_storage: "version_receipt_only",
        company_storage: "version_receipt_only",
        runtime_contracts: runtimeContracts,
      });
    } catch {
      return res.status(503).json({ service: "ai-central-consumer", status: "degraded" });
    }
  });
  app.post("/events/identity-profile", rawJson, signedJson("event", parseIdentityEvent, applyIdentityEvent));
  app.post("/reconcile/identity-profile", rawJson, signedJson("reconciliation", parseReconcileRequest, reconcileIdentity));
  app.post("/events/office-policy", rawJson, signedJson("office policy event", parseOfficePolicyEvent, applyOfficePolicyEvent));
  app.post("/events/company-profile", rawJson, signedJson("company event", (body, headers) => companyProfile.parseCompanyEvent(body, headers, "ai"), applyCompanyEvent));
  app.post("/reconcile/office-policy", rawJson, signedJson("office policy reconciliation", parseOfficePolicyReconcileRequest, reconcileOfficePolicy));
  const server = app.listen(PORT, HOST, () => console.log(`[ai-central] listening on http://${HOST}:${PORT}`));

  const stop = (signal) => {
    console.log(`[ai-central] stopping on ${signal}`);
    server.close(async () => {
      await sequelize.close().catch(() => undefined);
      process.exit(0);
    });
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
};

start().catch(async (error) => {
  console.error("[ai-central] fatal", error);
  await sequelize.close().catch(() => undefined);
  process.exit(1);
});
