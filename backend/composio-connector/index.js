/**
 * composio-connector — companion service that fronts Composio (composio.dev) so
 * MANY CRMs (HubSpot, Salesforce, Zoho, Pipedrive, ...) become connectable through
 * one hosted aggregator, using the same crm_tokens / crm_integrations MongoDB
 * collections as the self-hosted connectors (espocrm/odoo), so isConnected +
 * settings keep working for free.
 *
 * Composio is a HOSTED dependency: it needs COMPOSIO_API_KEY (from the Composio
 * dashboard) and, per CRM, an auth_config_id (also created in the dashboard,
 * ideally backed by our OWN OAuth app so connections stay free/unlimited).
 *
 * v3.1 REST API: base https://backend.composio.dev/api/v3.1 , header x-api-key.
 *   - initiate connection:  POST /connected_accounts  { user_id, auth_config_id, config:{callback_url} } -> { redirect_url, id }
 *   - connection status:    GET  /connected_accounts/{id}
 *   - execute a tool:       POST /tools/execute/{TOOL_SLUG}  { user_id, arguments }
 * NOTE: exact request/response field names are finalized against a live key on
 * first real test (marked VERIFY below) — the shape follows the current docs.
 */
require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const axios = require("axios");

const PORT = process.env.PORT || 3016;
const DB_CONNECTION_STR = process.env.DB_CONNECTION_STR;
const COMPOSIO_API_KEY = process.env.COMPOSIO_API_KEY || "";
const COMPOSIO_BASE = process.env.COMPOSIO_BASE || "https://backend.composio.dev/api/v3.1";
// Public URL Composio redirects the end-user back to after OAuth. Must be reachable
// by the user's browser; the frontend integration page reads the returned params.
const COMPOSIO_CALLBACK_URL =
  process.env.COMPOSIO_CALLBACK_URL || "https://unified.mycountrymobile.com/integration";

if (!DB_CONNECTION_STR) {
  console.error("DB_CONNECTION_STR is required");
  process.exit(1);
}
if (!COMPOSIO_API_KEY) {
  console.warn("composio-connector: COMPOSIO_API_KEY not set yet — endpoints will return 'not configured' until it is.");
}

mongoose
  .connect(DB_CONNECTION_STR)
  .then(() => console.log("composio-connector: connected to MongoDB"))
  .catch((err) => {
    console.error("composio-connector: MongoDB connection failed", err.message);
    process.exit(1);
  });

// ---- shared schemas (same collections as the other connectors) ----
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

// ---- CRM catalog powered by Composio. `type` is what we store in Mongo; `slugs`
// are Composio tool slugs; authConfigEnv names the env var holding that CRM's
// auth_config_id (created in the Composio dashboard). Add a row per CRM. ----
const COMPOSIO_CRMS = {
  HUBSPOT: {
    toolkit: "hubspot",
    authConfigEnv: "COMPOSIO_AUTHCFG_HUBSPOT",
    createContact: "HUBSPOT_CREATE_CONTACT",
    searchContactByPhone: "HUBSPOT_SEARCH_CONTACTS", // VERIFY exact slug/args on live test
    createCallLog: "HUBSPOT_CREATE_ENGAGEMENT",       // VERIFY exact slug/args on live test
  },
  SALESFORCE: {
    toolkit: "salesforce",
    authConfigEnv: "COMPOSIO_AUTHCFG_SALESFORCE",
    createContact: "SALESFORCE_CREATE_CONTACT",
    searchContactByPhone: "SALESFORCE_SEARCH",        // VERIFY
    createCallLog: "SALESFORCE_CREATE_TASK",          // VERIFY
  },
};

const TYPE_PREFIX = "COMPOSIO_"; // stored crm type e.g. COMPOSIO_HUBSPOT

function crmAuth(req, res, next) {
  const companyUuid = req.headers["x-tenant-company_uuid"];
  const userUuid = req.headers["x-user-uuid"];
  const siteUuid = req.headers["x-site-uuid"];
  const domain = req.headers["x-user-domain"];
  if (!companyUuid || !userUuid || !domain) {
    return res.status(401).json({ success: false, error: { message: "Missing required headers" } });
  }
  req.user = { companyUuid, userUuid, siteUuid, domain };
  next();
}
function success(res, result) {
  return res.status(200).json({ success: true, data: { message: "Success", result } });
}
function fail(res, status, message) {
  return res.status(status).json({ success: false, error: { message } });
}
function requireConfigured(res) {
  if (!COMPOSIO_API_KEY) {
    fail(res, 503, "Composio is not configured yet (missing COMPOSIO_API_KEY).");
    return false;
  }
  return true;
}
function composioClient() {
  return axios.create({
    baseURL: COMPOSIO_BASE,
    headers: { "x-api-key": COMPOSIO_API_KEY, "Content-Type": "application/json" },
    timeout: 20000,
  });
}
function crmConfigFor(app) {
  const key = String(app || "").toUpperCase();
  const cfg = COMPOSIO_CRMS[key];
  if (!cfg) return null;
  const authConfigId = process.env[cfg.authConfigEnv] || "";
  return { key, cfg, authConfigId };
}

async function getToken(userId, type) {
  return CrmTokenModel.findOne({ userId, type });
}

// Execute a Composio tool for a user. VERIFY body shape on first live test.
async function executeTool(userId, toolSlug, args) {
  const client = composioClient();
  const resp = await client.post(`/tools/execute/${toolSlug}`, {
    user_id: userId,
    arguments: args,
  });
  return resp.data;
}

const app = express();
app.use(express.json({ limit: "2mb" }));
app.get("/health", (_req, res) => res.status(200).send("ok"));

// GET /api/v1/composio/catalog — which Composio CRMs are wired + whether each has an auth config
app.get("/api/v1/composio/catalog", (_req, res) => {
  const catalog = Object.keys(COMPOSIO_CRMS).map((key) => ({
    app: key,
    toolkit: COMPOSIO_CRMS[key].toolkit,
    ready: !!(COMPOSIO_API_KEY && process.env[COMPOSIO_CRMS[key].authConfigEnv]),
  }));
  return success(res, { configured: !!COMPOSIO_API_KEY, catalog });
});

// POST /api/v1/composio/initiate { app }  -> { redirect_url } for the OAuth popup
app.post("/api/v1/composio/initiate", crmAuth, async (req, res) => {
  try {
    if (!requireConfigured(res)) return;
    const info = crmConfigFor(req.body?.app);
    if (!info) return fail(res, 400, `Unsupported or unknown Composio app: ${req.body?.app}`);
    if (!info.authConfigId) return fail(res, 503, `No Composio auth config set for ${info.key} (set ${info.cfg.authConfigEnv}).`);

    const client = composioClient();
    // VERIFY exact field names against live API on first test.
    const resp = await client.post("/connected_accounts", {
      user_id: req.user.userUuid,
      auth_config_id: info.authConfigId,
      config: { callback_url: `${COMPOSIO_CALLBACK_URL}?composio_app=${info.toolkit}` },
    });
    const redirectUrl = resp.data?.redirect_url || resp.data?.redirectUrl || resp.data?.data?.redirect_url;
    const connectionId = resp.data?.id || resp.data?.connected_account_id || resp.data?.data?.id;
    if (!redirectUrl) return fail(res, 502, "Composio did not return a redirect URL.");
    return success(res, { redirect_url: redirectUrl, connection_id: connectionId, app: info.key });
  } catch (error) {
    console.error("composio initiate error", error?.response?.data || error?.message);
    return fail(res, 502, "Failed to start Composio connection.");
  }
});

// POST /api/v1/composio/finalize { app, connected_account_id }  — store the connection
app.post("/api/v1/composio/finalize", crmAuth, async (req, res) => {
  try {
    if (!requireConfigured(res)) return;
    const info = crmConfigFor(req.body?.app);
    if (!info) return fail(res, 400, `Unsupported Composio app: ${req.body?.app}`);
    const connectedAccountId = String(req.body?.connected_account_id || "").trim();
    if (!connectedAccountId) return fail(res, 400, "connected_account_id is required.");

    // Confirm it is ACTIVE before storing. VERIFY status field on live test.
    const client = composioClient();
    const statusResp = await client.get(`/connected_accounts/${connectedAccountId}`);
    const status = String(statusResp.data?.status || statusResp.data?.data?.status || "").toUpperCase();
    if (status && status !== "ACTIVE") {
      return fail(res, 400, `Connection is not active yet (status: ${status}).`);
    }

    const type = TYPE_PREFIX + info.key;
    const { companyUuid, userUuid, siteUuid } = req.user;
    await CrmTokenModel.findOneAndUpdate(
      { userId: userUuid, type },
      {
        companyId: companyUuid,
        siteId: siteUuid || null,
        userId: userUuid,
        domain: `composio:${info.toolkit}`,
        accessToken: connectedAccountId, // Composio holds the real token; we store its handle
        refreshToken: "N/A",
        expiredAt: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
        type,
        tokenInfo: { provider: "composio", app: info.key, toolkit: info.toolkit, connectedAccountId },
      },
      { upsert: true, new: true },
    );
    await CRMModel.findOneAndUpdate(
      { companyId: companyUuid, createdById: userUuid, type },
      { companyId: companyUuid, siteId: siteUuid || null, createdById: userUuid, type },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return success(res, { connected: true, app: info.key });
  } catch (error) {
    console.error("composio finalize error", error?.response?.data || error?.message);
    return fail(res, 502, "Failed to finalize Composio connection.");
  }
});

// POST /api/v1/composio/create-contact { app, data }
app.post("/api/v1/composio/create-contact", crmAuth, async (req, res) => {
  try {
    if (!requireConfigured(res)) return;
    const info = crmConfigFor(req.body?.app);
    if (!info) return fail(res, 400, `Unsupported Composio app: ${req.body?.app}`);
    const type = TYPE_PREFIX + info.key;
    const token = await getToken(req.user.userUuid, type);
    if (!token) return fail(res, 401, `${info.key} is not connected.`);

    const c = req.body?.data || req.body?.contact || {};
    // Generic argument shape; per-CRM arg mapping finalized on live test.
    const args = {
      firstname: c.firstName || c.name || "",
      lastname: c.lastName || "",
      email: c.email || undefined,
      phone: c.phone || undefined,
      company: c.company || undefined,
    };
    const result = await executeTool(req.user.userUuid, info.cfg.createContact, args);
    return success(res, { app: info.key, result: result?.data ?? result });
  } catch (error) {
    console.error("composio createContact error", error?.response?.data || error?.message);
    return fail(res, 502, "Composio create contact error.");
  }
});

// POST /api/v1/composio/create-call-log { app, callData }
app.post("/api/v1/composio/create-call-log", crmAuth, async (req, res) => {
  try {
    if (!requireConfigured(res)) return;
    const info = crmConfigFor(req.body?.app);
    if (!info) return fail(res, 400, `Unsupported Composio app: ${req.body?.app}`);
    const type = TYPE_PREFIX + info.key;
    const token = await getToken(req.user.userUuid, type);
    if (!token) return fail(res, 401, `${info.key} is not connected.`);

    const callData = req.body?.callData || {};
    const direction = String(callData.direction || "").toLowerCase() === "inbound" ? "Inbound" : "Outbound";
    const args = {
      phone: String(callData.phone || "").trim(),
      subject: `${direction} call`,
      notes: `Duration: ${callData.billsec ?? callData.duration ?? 0}s | Status: ${callData.status || ""} | DID: ${callData.didNumber || ""} | Call ID: ${callData.callID || ""}`,
      direction,
    };
    const result = await executeTool(req.user.userUuid, info.cfg.createCallLog, args);
    return success(res, { app: info.key, result: result?.data ?? result });
  } catch (error) {
    console.error("composio createCallLog error", error?.response?.data || error?.message);
    return success(res, { success: false, message: error?.message || "Failed to create call log." });
  }
});

// settings / get-settings (per stored type, e.g. COMPOSIO_HUBSPOT)
app.post("/api/v1/composio/settings", crmAuth, async (req, res) => {
  try {
    const info = crmConfigFor(req.body?.app || (req.body?.type || "").replace(TYPE_PREFIX, ""));
    const type = info ? TYPE_PREFIX + info.key : String(req.body?.type || "").toUpperCase();
    const { settings, id } = req.body || {};
    const { companyUuid, userUuid, siteUuid } = req.user;
    if (id) {
      const existing = await CRMModel.findOne({ _id: id, type });
      if (!existing) return fail(res, 404, "CRM settings record not found with given id.");
      const updated = await CRMModel.findOneAndUpdate({ _id: id, type }, { $set: { settings, type } }, { new: true, lean: true });
      return success(res, updated);
    }
    const created = await CRMModel.create({ companyId: companyUuid, siteId: siteUuid || null, createdById: userUuid, type, settings });
    return success(res, created);
  } catch (error) {
    console.error("composio settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to save settings.");
  }
});
app.get("/api/v1/composio/get-settings", crmAuth, async (req, res) => {
  try {
    const rawType = String(req.query?.type || "").toUpperCase();
    const { companyUuid, userUuid } = req.user;
    const crmSettings = await CRMModel.findOne({ companyId: companyUuid, createdById: userUuid, type: rawType }).lean();
    return success(res, { crmSettings, email: null });
  } catch (error) {
    console.error("composio get-settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to fetch settings.");
  }
});

// POST /api/v1/composio/disconnect { app }
app.post("/api/v1/composio/disconnect", crmAuth, async (req, res) => {
  try {
    const info = crmConfigFor(req.body?.app);
    const type = info ? TYPE_PREFIX + info.key : String(req.body?.type || "").toUpperCase();
    const { companyUuid, userUuid } = req.user;
    const token = await getToken(userUuid, type);
    // Best-effort: also delete the connected account on Composio's side.
    if (token?.tokenInfo?.connectedAccountId && COMPOSIO_API_KEY) {
      try {
        await composioClient().delete(`/connected_accounts/${token.tokenInfo.connectedAccountId}`);
      } catch (_e) { /* ignore remote delete failure */ }
    }
    await CrmTokenModel.deleteOne({ userId: userUuid, type });
    await CRMModel.deleteOne({ companyId: companyUuid, createdById: userUuid, type });
    return success(res, "App disconnected successfully");
  } catch (error) {
    console.error("composio disconnect error", error?.message);
    return fail(res, 500, error?.message || "Failed to disconnect.");
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`composio-connector listening on 127.0.0.1:${PORT}`);
});
