/**
 * odoo-connector — standalone companion service for the Odoo CRM integration.
 *
 * Same pattern as espocrm-connector: plugs into the SAME MongoDB collections
 * (crm_tokens / crm_integrations) that crm-integration-api already uses, so the
 * existing generic "isConnected" aggregation and the settings drawer work for
 * Odoo automatically with zero changes to the main webpack bundle.
 *
 * Odoo has no bearer-token API; every call needs (database, uid, credential),
 * so those are stored in tokenInfo and replayed on each JSON-RPC request.
 * default-api routes "odoo/*" endpoints here (see CRMApiService patch).
 */
require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const axios = require("axios");

const PORT = process.env.PORT || 3014;
const DB_CONNECTION_STR = process.env.DB_CONNECTION_STR;

if (!DB_CONNECTION_STR) {
  console.error("DB_CONNECTION_STR is required");
  process.exit(1);
}

mongoose
  .connect(DB_CONNECTION_STR)
  .then(() => console.log("odoo-connector: connected to MongoDB"))
  .catch((err) => {
    console.error("odoo-connector: MongoDB connection failed", err.message);
    process.exit(1);
  });

// ---- Schemas mirror crm-integration-api's CRMModel / CrmTokenModel exactly,
// same collection names, so both services share the same rows. ----
const SettingsSchema = new mongoose.Schema(
  {
    createNewContacts: { type: Boolean, default: false },
    contacts2WaySync: { type: Boolean, default: false },
    notesLogging: { type: Boolean, default: false },
    phoneAsContactName: { type: Boolean, default: false },
    syncCallLogs: { type: Boolean, default: false },
    outgoingCalls: { type: Boolean, default: false },
    incomingCalls: { type: Boolean, default: false },
    voicemail: { type: Boolean, default: false },
    log_calls_numbers: { type: [String], default: [] },
  },
  { _id: false },
);

const CRMModel = mongoose.model(
  "crm_integrations",
  new mongoose.Schema(
    {
      companyId: { type: String, required: true },
      siteId: { type: String, default: null },
      createdById: { type: String, required: true },
      type: { type: String, required: true },
      settings: { type: SettingsSchema, default: () => ({}) },
    },
    { timestamps: true },
  ),
);

const CrmTokenModel = mongoose.model(
  "crm_tokens",
  new mongoose.Schema(
    {
      companyId: { type: String, required: false },
      siteId: { type: String, default: null },
      userId: { type: String, required: true },
      domain: { type: String, default: null },
      accessToken: { type: String, required: true },
      refreshToken: { type: String, required: true },
      expiredAt: { type: Date, required: true },
      type: { type: String, required: true },
      tokenInfo: { type: mongoose.Schema.Types.Mixed, required: true },
      subscription: { type: mongoose.Schema.Types.Mixed },
      lastSyncedAt: { type: Date, default: null },
    },
    { timestamps: true },
  ),
);

const TYPE = "ODOO";

// ---- CRMAuth-equivalent middleware (identical header contract to crm-integration-api) ----
function crmAuth(req, res, next) {
  const companyUuid = req.headers["x-tenant-company_uuid"];
  const userUuid = req.headers["x-user-uuid"];
  const extension = req.headers["x-user-extension"];
  const userCallerId = req.headers["x-user-caller_id"];
  const siteUuid = req.headers["x-site-uuid"];
  const domain = req.headers["x-user-domain"];

  if (!companyUuid || !userUuid || !domain) {
    return res.status(401).json({ success: false, error: { message: "Missing required headers" } });
  }
  req.user = { companyUuid, userUuid, extension, userCallerId, siteUuid, domain };
  next();
}

function success(res, result) {
  return res.status(200).json({ success: true, data: { message: "Success", result } });
}
function fail(res, status, message) {
  return res.status(status).json({ success: false, error: { message } });
}

async function getOdooToken(userId) {
  return CrmTokenModel.findOne({ userId, type: TYPE });
}

// ---- Odoo JSON-RPC helpers ----
// POST {instanceUrl}/jsonrpc  { service, method, args } -> result (throws on Odoo error)
async function odooRpc(instanceUrl, service, method, args) {
  const resp = await axios.post(
    `${instanceUrl}/jsonrpc`,
    { jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() },
    { headers: { "Content-Type": "application/json" }, timeout: 15000 },
  );
  if (resp.data?.error) {
    const e = resp.data.error;
    const msg = e?.data?.message || e?.message || "Odoo RPC error";
    throw new Error(msg);
  }
  return resp.data?.result;
}

async function odooAuthenticate(instanceUrl, db, username, credential) {
  return odooRpc(instanceUrl, "common", "authenticate", [db, username, credential, {}]);
}

async function odooExecuteKw(instanceUrl, db, uid, credential, model, apiMethod, args, kwargs = {}) {
  return odooRpc(instanceUrl, "object", "execute_kw", [db, uid, credential, model, apiMethod, args, kwargs]);
}

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => res.status(200).send("ok"));

// POST /api/v1/odoo/connect  { instance_url, database, username, api_key }
// api_key is an Odoo API Key (My Profile > Account Security > New API Key) OR the
// user's password - Odoo treats them interchangeably as the credential.
app.post("/api/v1/odoo/connect", crmAuth, async (req, res) => {
  try {
    const instanceUrl = String(req.body?.instance_url || "").trim().replace(/\/+$/, "");
    const database = String(req.body?.database || "").trim();
    const username = String(req.body?.username || "").trim();
    const apiKey = String(req.body?.api_key || "").trim();

    if (!instanceUrl || !database || !username || !apiKey) {
      return fail(res, 400, "instance_url, database, username and api_key are all required.");
    }
    if (!/^https?:\/\//i.test(instanceUrl)) {
      return fail(res, 400, "instance_url must start with http:// or https://");
    }

    let uid;
    try {
      uid = await odooAuthenticate(instanceUrl, database, username, apiKey);
    } catch (e) {
      return fail(res, 401, "Could not authenticate with Odoo. Check the URL, database, username and API key.");
    }
    if (!uid) {
      return fail(res, 401, "Odoo rejected those credentials (wrong database, username or API key).");
    }

    const { companyUuid, userUuid, siteUuid } = req.user;

    await CrmTokenModel.findOneAndUpdate(
      { userId: userUuid, type: TYPE },
      {
        companyId: companyUuid,
        siteId: siteUuid || null,
        userId: userUuid,
        domain: instanceUrl,
        accessToken: apiKey,
        refreshToken: "N/A", // Odoo API keys don't expire/refresh like OAuth tokens
        expiredAt: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
        type: TYPE,
        tokenInfo: { database, username, uid },
      },
      { upsert: true, new: true },
    );

    await CRMModel.findOneAndUpdate(
      { companyId: companyUuid, createdById: userUuid, type: TYPE },
      { companyId: companyUuid, siteId: siteUuid || null, createdById: userUuid, type: TYPE },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    return success(res, { connected: true, instance_url: instanceUrl });
  } catch (error) {
    console.error("odoo connect error", error?.message);
    return fail(res, 500, error?.message || "Failed to connect to Odoo.");
  }
});

// POST /api/v1/odoo/create-contact
app.post("/api/v1/odoo/create-contact", crmAuth, async (req, res) => {
  try {
    const token = await getOdooToken(req.user.userUuid);
    if (!token) return fail(res, 401, "Odoo is not connected.");
    const { database, uid } = token.tokenInfo || {};

    const c = req.body?.data || req.body?.contact || req.body || {};
    const name =
      [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.name || c.company || "Unknown";
    const payload = {
      name,
      email: c.email || false,
      phone: c.phone || false,
      function: c.title || false,
    };
    if (c.company) payload.company_name = c.company;

    const pid = await odooExecuteKw(
      token.domain, database, uid, token.accessToken,
      "res.partner", "create", [payload],
    );

    return success(res, { id: pid });
  } catch (error) {
    console.error("odoo createContact error", error?.response?.data || error?.message);
    return fail(res, 502, "Odoo create contact error.");
  }
});

// POST /api/v1/odoo/update-contact
// contact-api calls this instead of create-contact once a contact is already
// linked to this CRM, sending the CRM-side id as contactId / crmContactId.
app.post("/api/v1/odoo/update-contact", crmAuth, async (req, res) => {
  try {
    const token = await getOdooToken(req.user.userUuid);
    if (!token) return fail(res, 401, "Odoo is not connected.");
    const { database, uid } = token.tokenInfo || {};

    const c = req.body?.data || req.body?.contact || req.body || {};
    const rawId = String(c.contactId || c.crmContactId || c.id || "").trim();
    const partnerId = Number(rawId);
    if (!partnerId) return fail(res, 400, "A numeric contactId is required to update a contact.");

    const payload = {};
    const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
    if (name) payload.name = name;
    if (c.email !== undefined) payload.email = c.email || false;
    if (c.phone !== undefined) payload.phone = c.phone || false;
    if (c.company !== undefined) payload.company_name = c.company || false;

    if (!Object.keys(payload).length) {
      return success(res, { id: partnerId, updated: false, message: "Nothing to update." });
    }

    await odooExecuteKw(
      token.domain, database, uid, token.accessToken,
      "res.partner", "write", [[partnerId], payload],
    );

    return success(res, { id: partnerId, updated: true });
  } catch (error) {
    console.error("odoo updateContact error", error?.response?.data || error?.message);
    return fail(res, 502, "Odoo update contact error.");
  }
});

// POST /api/v1/odoo/create-call-log
// Odoo has no native "Call" object; the natural equivalent is a chatter note
// logged on the matching contact (res.partner), which shows in its activity history.
app.post("/api/v1/odoo/create-call-log", crmAuth, async (req, res) => {
  try {
    const token = await getOdooToken(req.user.userUuid);
    if (!token) return fail(res, 401, "Odoo is not connected.");
    const { database, uid } = token.tokenInfo || {};

    const callData = req.body?.callData || req.body || {};
    const phone = String(callData.phone || callData.value || "").trim();

    let pid = null;
    if (phone) {
      try {
        const ids = await odooExecuteKw(
          token.domain, database, uid, token.accessToken,
          "res.partner", "search", [[["phone", "=", phone]]], { limit: 1 },
        );
        pid = Array.isArray(ids) && ids.length ? ids[0] : null;
      } catch (_e) {
        pid = null;
      }
    }

    if (!pid) {
      // No matching contact to attach the note to.
      return success(res, { success: false, message: "No matching Odoo contact for that phone number." });
    }

    const direction = String(callData.direction || "").toLowerCase();
    const dirLabel = direction === "inbound" ? "Inbound" : "Outbound";
    const duration = Number(callData.billsec ?? callData.duration ?? 0) || 0;
    const body =
      `<b>${dirLabel} call</b><br/>` +
      `Phone: ${phone}<br/>` +
      `Duration: ${duration}s<br/>` +
      `Status: ${callData.status || ""}<br/>` +
      `DID: ${callData.didNumber || ""}<br/>` +
      `Extension: ${callData.extension || ""}<br/>` +
      `Call ID: ${callData.callID || ""}`;

    const msgId = await odooExecuteKw(
      token.domain, database, uid, token.accessToken,
      "res.partner", "message_post", [pid], { body, subject: `Call log - ${phone || "unknown"}` },
    );

    return success(res, { id: msgId, linkedContact: true });
  } catch (error) {
    console.error("odoo createCallLog error", error?.response?.data || error?.message);
    return success(res, { success: false, message: error?.message || "Failed to create call log." });
  }
});

// POST /api/v1/odoo/settings  { settings, id? }
app.post("/api/v1/odoo/settings", crmAuth, async (req, res) => {
  try {
    const { settings, id } = req.body || {};
    const { companyUuid, userUuid, siteUuid } = req.user;

    if (id) {
      const existing = await CRMModel.findOne({ _id: id, type: TYPE });
      if (!existing) return fail(res, 404, "CRM settings record not found with given id.");
      const updated = await CRMModel.findOneAndUpdate(
        { _id: id, type: TYPE },
        { $set: { settings, type: TYPE } },
        { new: true, lean: true },
      );
      return success(res, updated);
    }

    const created = await CRMModel.create({
      companyId: companyUuid,
      siteId: siteUuid || null,
      createdById: userUuid,
      type: TYPE,
      settings,
    });
    return success(res, created);
  } catch (error) {
    console.error("odoo settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to save Odoo settings.");
  }
});

// GET /api/v1/odoo/get-settings
app.get("/api/v1/odoo/get-settings", crmAuth, async (req, res) => {
  try {
    const { companyUuid, userUuid } = req.user;
    const crmSettings = await CRMModel.findOne({
      companyId: companyUuid,
      createdById: userUuid,
      type: TYPE,
    }).lean();
    return success(res, { crmSettings, email: null });
  } catch (error) {
    console.error("odoo get-settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to fetch Odoo settings.");
  }
});

// POST /api/v1/odoo/disconnect
app.post("/api/v1/odoo/disconnect", crmAuth, async (req, res) => {
  try {
    const { companyUuid, userUuid } = req.user;
    await CrmTokenModel.deleteOne({ userId: userUuid, type: TYPE });
    await CRMModel.deleteOne({ companyId: companyUuid, createdById: userUuid, type: TYPE });
    return success(res, "App disconnected successfully");
  } catch (error) {
    console.error("odoo disconnect error", error?.message);
    return fail(res, 500, error?.message || "Failed to disconnect Odoo.");
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`odoo-connector listening on 127.0.0.1:${PORT}`);
});
