/**
 * espocrm-connector — standalone companion service for the EspoCRM integration.
 *
 * WHY A SEPARATE SERVICE: crm-integration-api is a single 684KB webpack bundle
 * on the live server (not per-file compiled output), which is too risky to
 * hand-patch directly. This service plugs into the SAME MongoDB collections
 * (crm_tokens / crm_integrations) that crm-integration-api already uses, so
 * the existing generic "isConnected" aggregation and the settings drawer work
 * for EspoCRM automatically with zero changes to the existing bundle.
 *
 * default-api routes only the "espocrm/*" endpoints here (see CRMApiService
 * patch); every other CRM keeps going to crm-integration-api exactly as before.
 */
require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const axios = require("axios");

const PORT = process.env.PORT || 3013;
const DB_CONNECTION_STR = process.env.DB_CONNECTION_STR;

if (!DB_CONNECTION_STR) {
  console.error("DB_CONNECTION_STR is required");
  process.exit(1);
}

mongoose
  .connect(DB_CONNECTION_STR)
  .then(() => console.log("espocrm-connector: connected to MongoDB"))
  .catch((err) => {
    console.error("espocrm-connector: MongoDB connection failed", err.message);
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

const TYPE = "ESPOCRM";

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

async function getEspoToken(userId) {
  return CrmTokenModel.findOne({ userId, type: TYPE });
}

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => res.status(200).send("ok"));

// POST /api/v1/espocrm/connect  { instance_url, api_key }
// api_key comes from an EspoCRM "API User" (Administration > Users > Create User,
// type=Api User, Authentication Method=API Key) - no username/password needed,
// which is EspoCRM's documented, correct way to authorize an external integration.
app.post("/api/v1/espocrm/connect", crmAuth, async (req, res) => {
  try {
    const instanceUrl = String(req.body?.instance_url || "").trim().replace(/\/+$/, "");
    const apiKey = String(req.body?.api_key || "").trim();

    if (!instanceUrl || !apiKey) {
      return fail(res, 400, "instance_url and api_key are both required.");
    }
    if (!/^https?:\/\//i.test(instanceUrl)) {
      return fail(res, 400, "instance_url must start with http:// or https://");
    }

    let espoUser;
    try {
      const testResp = await axios.get(`${instanceUrl}/api/v1/App/user`, {
        headers: { "X-Api-Key": apiKey },
        timeout: 10000,
      });
      espoUser = testResp.data?.user;
    } catch (e) {
      return fail(res, 401, "Could not authenticate with that EspoCRM URL/API key. Double-check them and try again.");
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
        refreshToken: "N/A", // EspoCRM API keys don't expire/refresh like OAuth tokens
        expiredAt: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
        type: TYPE,
        tokenInfo: { espoUserId: espoUser?.id || null, espoUserName: espoUser?.userName || null },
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
    console.error("espocrm connect error", error?.message);
    return fail(res, 500, error?.message || "Failed to connect to EspoCRM.");
  }
});

// POST /api/v1/espocrm/create-contact
app.post("/api/v1/espocrm/create-contact", crmAuth, async (req, res) => {
  try {
    const token = await getEspoToken(req.user.userUuid);
    if (!token) return fail(res, 401, "EspoCRM is not connected.");

    const c = req.body?.data || req.body?.contact || req.body || {};
    const payload = {
      firstName: c.firstName || "",
      lastName: c.lastName || (c.firstName ? "" : "Unknown"),
      emailAddress: c.email || undefined,
      phoneNumber: c.phone || undefined,
      accountName: c.company || undefined,
    };

    const response = await axios.post(`${token.domain}/api/v1/Contact`, payload, {
      headers: { "X-Api-Key": token.accessToken, "Content-Type": "application/json" },
      timeout: 10000,
    });

    return success(res, { id: response.data?.id, createdAt: response.data?.createdAt });
  } catch (error) {
    console.error("espocrm createContact error", error?.response?.data || error?.message);
    return fail(res, 502, "EspoCRM create contact error.");
  }
});

// POST /api/v1/espocrm/update-contact
// contact-api calls this instead of create-contact once a contact is already
// linked to this CRM, sending the CRM-side id as contactId / crmContactId.
app.post("/api/v1/espocrm/update-contact", crmAuth, async (req, res) => {
  try {
    const token = await getEspoToken(req.user.userUuid);
    if (!token) return fail(res, 401, "EspoCRM is not connected.");

    const c = req.body?.data || req.body?.contact || req.body || {};
    const contactId = String(c.contactId || c.crmContactId || c.id || "").trim();
    if (!contactId) return fail(res, 400, "contactId is required to update a contact.");

    const payload = {};
    if (c.firstName !== undefined) payload.firstName = c.firstName || "";
    if (c.lastName !== undefined) payload.lastName = c.lastName || "";
    if (c.email !== undefined) payload.emailAddress = c.email || null;
    if (c.phone !== undefined) payload.phoneNumber = c.phone || null;
    if (c.company !== undefined) payload.accountName = c.company || null;

    const response = await axios.put(`${token.domain}/api/v1/Contact/${contactId}`, payload, {
      headers: { "X-Api-Key": token.accessToken, "Content-Type": "application/json" },
      timeout: 10000,
    });

    return success(res, { id: response.data?.id || contactId, updated: true });
  } catch (error) {
    console.error("espocrm updateContact error", error?.response?.data || error?.message);
    return fail(res, 502, "EspoCRM update contact error.");
  }
});

// POST /api/v1/espocrm/create-call-log
app.post("/api/v1/espocrm/create-call-log", crmAuth, async (req, res) => {
  try {
    const token = await getEspoToken(req.user.userUuid);
    if (!token) return fail(res, 401, "EspoCRM is not connected.");

    const callData = req.body?.callData || req.body || {};
    const phone = String(callData.phone || callData.value || "").trim();

    let parentId = null;
    if (phone) {
      try {
        const searchResp = await axios.get(`${token.domain}/api/v1/Contact`, {
          headers: { "X-Api-Key": token.accessToken },
          params: {
            select: "id",
            maxSize: 1,
            "where[0][type]": "equals",
            "where[0][attribute]": "phoneNumber",
            "where[0][value]": phone,
          },
          timeout: 10000,
        });
        parentId = searchResp.data?.list?.[0]?.id || null;
      } catch (_e) {
        parentId = null;
      }
    }

    const direction = String(callData.direction || "").toLowerCase();
    const espoDirection = direction === "inbound" ? "Inbound" : "Outbound";
    const duration = Number(callData.billsec ?? callData.duration ?? 0) || 0;

    // EspoCRM requires "Y-m-d H:i:s" (space, no T/Z) and rejects ISO 8601.
    const toEspoDateTime = (d) => new Date(d).toISOString().slice(0, 19).replace("T", " ");
    // CDR "time" fields commonly arrive as epoch seconds (10 digits); Date expects ms.
    const rawTime = Number(callData.time);
    const callTimeMs = rawTime ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : Date.now();

    const payload = {
      name: `${espoDirection} call - ${phone || "unknown"}`,
      direction: espoDirection,
      status: "Held",
      dateStart: toEspoDateTime(callTimeMs),
      duration,
      description: `Status: ${callData.status || ""}\nDirection: ${espoDirection}\nPhone: ${phone}\nDID: ${callData.didNumber || ""}\nExtension: ${callData.extension || ""}\nCall ID: ${callData.callID || ""}`,
      parentType: parentId ? "Contact" : undefined,
      parentId: parentId || undefined,
      // EspoCRM requires assignedUserId on Call; use the connected integration's own Espo user.
      assignedUserId: token.tokenInfo?.espoUserId || undefined,
    };

    const response = await axios.post(`${token.domain}/api/v1/Call`, payload, {
      headers: { "X-Api-Key": token.accessToken, "Content-Type": "application/json" },
      timeout: 10000,
    });

    return success(res, { id: response.data?.id, linkedContact: !!parentId });
  } catch (error) {
    console.error("espocrm createCallLog error", error?.response?.data || error?.message);
    return success(res, { success: false, message: error?.message || "Failed to create call log." });
  }
});

// POST /api/v1/espocrm/settings  { settings, id? }
// Mirrors crm-integration-api's generic CRMRepository.settings() for our own
// CRMModel rows, since the main bundle's own type-validator doesn't know ESPOCRM.
app.post("/api/v1/espocrm/settings", crmAuth, async (req, res) => {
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
    console.error("espocrm settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to save EspoCRM settings.");
  }
});

// GET /api/v1/espocrm/get-settings
app.get("/api/v1/espocrm/get-settings", crmAuth, async (req, res) => {
  try {
    const { companyUuid, userUuid } = req.user;
    const crmSettings = await CRMModel.findOne({
      companyId: companyUuid,
      createdById: userUuid,
      type: TYPE,
    }).lean();
    return success(res, { crmSettings, email: null });
  } catch (error) {
    console.error("espocrm get-settings error", error?.message);
    return fail(res, 500, error?.message || "Failed to fetch EspoCRM settings.");
  }
});

// POST /api/v1/espocrm/disconnect
app.post("/api/v1/espocrm/disconnect", crmAuth, async (req, res) => {
  try {
    const { companyUuid, userUuid } = req.user;
    await CrmTokenModel.deleteOne({ userId: userUuid, type: TYPE });
    await CRMModel.deleteOne({ companyId: companyUuid, createdById: userUuid, type: TYPE });
    return success(res, "App disconnected successfully");
  } catch (error) {
    console.error("espocrm disconnect error", error?.message);
    return fail(res, 500, error?.message || "Failed to disconnect EspoCRM.");
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`espocrm-connector listening on 127.0.0.1:${PORT}`);
});
