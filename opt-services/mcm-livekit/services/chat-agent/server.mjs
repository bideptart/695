import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import axios from "axios";
import Redis from "ioredis";
import { io as createSocket } from "socket.io-client";
import { AccessToken, AgentDispatchClient } from "livekit-server-sdk";
import { WebSocketServer } from "ws";

const port = Number(process.env.CHAT_AGENT_PORT || 8095);
const apiBaseUrl = String(process.env.MCM_API_BASE_URL || "").replace(/\/+$/, "");
const privateToken = String(process.env.MCM_PRIVATE_CALL_SECRET || process.env.PRIVATE_CALL_SECRET || "").trim();
const notificationSocketUrl = String(process.env.MCM_NOTIFICATION_SOCKET_URL || "").trim();
const livekitApiKey = String(process.env.LIVEKIT_API_KEY || "").trim();
const livekitApiSecret = String(process.env.LIVEKIT_API_SECRET || "").trim();
const livekitPublicUrl = String(process.env.LIVEKIT_PUBLIC_URL || process.env.LIVEKIT_URL || "").trim();
const livekitDispatchUrl = String(
  process.env.LIVEKIT_INTERNAL_WS_URL || process.env.LIVEKIT_URL || process.env.LIVEKIT_PUBLIC_URL || "",
).trim();
const livekitAgentName = String(process.env.CALL_AGENT_NAME || process.env.AGENT_NAME || "mcm-call-agent").trim();
const redisHost = String(process.env.REDIS_HOST || "127.0.0.1").trim();
const redisPort = Number(process.env.REDIS_PORT || 6379);
const redisPassword = String(process.env.REDIS_PASSWORD || "").trim();
const startedAt = new Date().toISOString();
const MAX_USER_MESSAGE_LENGTH = 8000;
const MAX_HISTORY_MESSAGES = 24;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");


const sessions = new Map();
const pendingEmbedSessions = new Map();
let redisClient = null;

const nowIso = () => new Date().toISOString();
const cleanText = (value = "", max = 12000) => String(value || "").trim().slice(0, max);
const normalizeIpAddress = (value = "") => cleanText(value, 200).split(",")[0].trim().replace(/^::ffff:/, "");
const requestIpAddress = (req) =>
  normalizeIpAddress(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || req.socket?.remoteAddress || "");
const requestCountryCode = (req) => {
  const code = cleanText(req.headers["cf-ipcountry"] || "", 10).toUpperCase();
  return code && code !== "XX" ? code : "";
};
const DAY_KEYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};
const normalizeDomain = (value = "") => {
  const rawValue = cleanText(value, 1000).toLowerCase();
  if (!rawValue) return "";

  try {
    const url = new URL(rawValue.includes("://") ? rawValue : `https://${rawValue}`);
    return String(url.hostname || "").replace(/\.$/, "");
  } catch {
    return "";
  }
};
const normalizeHost = (value = "") => {
  const rawValue = cleanText(value, 1000).toLowerCase();
  if (!rawValue) return "";

  try {
    const url = new URL(rawValue.includes("://") ? rawValue : `https://${rawValue}`);
    return String(url.host || "").replace(/\.$/, "");
  } catch {
    return "";
  }
};
const widgetOwnDomainEntries = String(process.env.MCM_WIDGET_OWN_DOMAINS || "")
  .split(",")
  .map((value) => cleanText(value, 1000).toLowerCase())
  .filter(Boolean);
const widgetOwnHosts = widgetOwnDomainEntries
  .map(normalizeHost)
  .filter((host) => host && host.includes(":"));
const widgetOwnDomains = widgetOwnDomainEntries
  .filter((entry) => !normalizeHost(entry).includes(":"))
  .map(normalizeDomain)
  .filter(Boolean);
const isWidgetOwnDomain = (origin = "") => {
  const host = normalizeHost(origin);
  const domain = normalizeDomain(origin);
  return Boolean(
    (host && widgetOwnHosts.includes(host)) ||
      (domain &&
        widgetOwnDomains.some((ownDomain) => domain === ownDomain || domain.endsWith(`.${ownDomain}`))),
  );
};
const estimateTokens = (value = "") => Math.max(1, Math.ceil(String(value || "").length / 4));

const isEnabledValue = (value) => [true, "true", 1, "1"].includes(value);

const timeLabel = (value = "") => {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return String(value || "");
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return String(value || "");
  const period = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
};

const timeMinutes = (value = "") => {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
};

const timeZoneParts = (date = new Date(), timeZone = "UTC") => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return {
      dateKey: `${values.year}-${values.month}-${values.day}`,
      dayKey: String(values.weekday || "").toLowerCase(),
      minutes: Number(values.hour) * 60 + Number(values.minute),
    };
  } catch {
    return timeZoneParts(date, "UTC");
  }
};

const todayKey = (timeZone = "UTC") => timeZoneParts(new Date(), timeZone).dateKey;

const isPastDateTime = (dateKey = "", timeValue = "", timeZone = "UTC") => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const current = timeZoneParts(new Date(), timeZone || "UTC");
  if (dateKey < current.dateKey) return true;
  if (dateKey > current.dateKey) return false;
  const minutes = timeMinutes(String(timeValue || "").slice(0, 5));
  return minutes !== null && minutes <= current.minutes;
};


const MIME_TYPES = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".wav": "audio/wav",
};

const sendJsonResponse = (res, status, payload) => {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
  });
  if (status === 204) {
    res.end();
    return;
  }
  res.end(JSON.stringify(payload));
};

const readRequestJson = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString("utf8");
  if (!body.trim()) return {};
  return JSON.parse(body);
};

const sendStaticFile = (res, pathname) => {
  const relativePath = pathname.replace(/^\/embed\/?/, "embed/");
  const targetPath = path.normalize(path.join(publicDir, relativePath));
  if (!targetPath.startsWith(publicDir + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return true;
  }

  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }

  const ext = path.extname(targetPath).toLowerCase();
  res.writeHead(200, {
    "content-type": MIME_TYPES[ext] || "application/octet-stream",
    "cache-control": ext === ".js" || ext === ".html" ? "public, max-age=300" : "public, max-age=86400",
    "access-control-allow-origin": "*",
  });
  fs.createReadStream(targetPath).pipe(res);
  return true;
};

const embedSession = async (req, res) => {
  if (req.method === "OPTIONS") {
    sendJsonResponse(res, 204, {});
    return;
  }
  if (req.method !== "POST") {
    sendJsonResponse(res, 405, { error: "method_not_allowed" });
    return;
  }

  try {
    const body = await readRequestJson(req);
    const widgetKey = cleanText(body.widgetKey || body.widget_key || "", 200);
    const agentIdInput = cleanText(body.agentId || body.agent_id || body.agent_uuid || "", 200);
    const companyUuid = cleanText(body.company_uuid || body.companyUuid || "", 200);
    const mode = cleanText(body.mode || body.widgetMode || body.widget_mode || "chat", 20).toLowerCase() === "call"
      ? "call"
      : "chat";
    const startCall = mode === "call" && body.startCall === true;
    const parentOrigin = cleanText(body.parentOrigin || body.parent_origin || req.headers.origin || req.headers.referer || "", 1000);
    const ipAddress = requestIpAddress(req);
    const countryCode = requestCountryCode(req);

    if (!widgetKey && !agentIdInput) {
      sendJsonResponse(res, 422, { error: "widget_key_required" });
      return;
    }

    const parentIsOwnDomain = isWidgetOwnDomain(parentOrigin);
    const runtime = await fetchRuntimeAgentData({
      agentId: agentIdInput,
      companyUuid,
      widgetKey,
      parentOrigin: parentIsOwnDomain ? "" : parentOrigin,
    });
    const agent = runtime.agent || {};
    const agentId = cleanText(agent.agent_uuid || agent.uuid || agentIdInput, 200);
    const resolvedCompanyUuid = cleanText(runtime.company?.uuid || companyUuid, 200);
    const sessionId = randomUUID();

    if (mode === "call") {
      sendJsonResponse(res, 200, {
        available: true,
        hideCloseButton: parentIsOwnDomain,
        agent: {
          id: agentId,
          name: agent.agentName || "Call Agent",
          status: agent.status || "active",
          themeColor: agent.widgetHeaderColor || "",
          bubbleBackground: agent.widgetBubbleBackground || "",
          bubbleTextColor: agent.widgetBubbleTextColor || "",
          chatIconColor: agent.widgetIconColor || "",
          sendButtonColor: agent.widgetSendButtonColor || "",
          loaderColor: agent.widgetLoaderColor || "",
        },
        call: startCall
          ? await createEmbedCallToken({
              agent,
              agentId,
              companyUuid: resolvedCompanyUuid,
              widgetKey,
              parentOrigin,
              sessionId,
            })
          : null,
      });
      return;
    }

    const token = randomUUID();
    const params = new URLSearchParams({ agentId, sessionId });
    if (resolvedCompanyUuid) params.set("company_uuid", resolvedCompanyUuid);
    if (widgetKey) params.set("widgetKey", widgetKey);
    pendingEmbedSessions.set(token, { agentId, sessionId, company_uuid: resolvedCompanyUuid, widgetKey, parentOrigin, ipAddress, countryCode });
    setTimeout(() => pendingEmbedSessions.delete(token), 5 * 60 * 1000).unref?.();

    sendJsonResponse(res, 200, {
      token,
      websocketPath: `/chat/ws?${params.toString()}`,
      hideCloseButton: parentIsOwnDomain,
      agent: {
        id: agentId,
        name: agent.agentName || "Chat Agent",
        status: agent.status || "active",
        themeColor: agent.widgetHeaderColor || "",
        bubbleBackground: agent.widgetBubbleBackground || "",
        bubbleTextColor: agent.widgetBubbleTextColor || "",
        chatIconColor: agent.widgetIconColor || "",
        sendButtonColor: agent.widgetSendButtonColor || "",
        loaderColor: agent.widgetLoaderColor || "",
      },
    });
  } catch (error) {
    console.error("Embed session failed:", error.message);
    sendJsonResponse(res, error.publicMessage ? 403 : 404, {
      error: "not_authorized",
      message: error.publicMessage || "The AI chat widget is either inactive or not authorized.",
    });
  }
};

const sendJson = (ws, payload) => {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
};

const parseJson = (raw) => {
  try {
    return JSON.parse(raw.toString());
  } catch {
    return null;
  }
};

const publicError = (message = "There is some technical issue. Please try again.") => ({
  type: "error",
  message,
});

const jsonOrText = async (response) => {
  const text = await response.text().catch(() => "");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const runtimeUrl = () => `${apiBaseUrl}/api/ai/runtime/agent-data`;
const sessionEventUrl = () => `${apiBaseUrl}/api/livekit/session/event`;
const chatReplyChargeUrl = () => `${apiBaseUrl}/api/livekit/chat/reply-charge`;
const aiBotLoginUrl = () => `${apiBaseUrl}/api/ai-bot-login`;

const normalizeKnowledgeBaseIds = (...values) => {
  const ids = [];
  const addValue = (value) => {
    if (value === null || value === undefined) return;

    if (Array.isArray(value)) {
      value.forEach(addValue);
      return;
    }

    if (typeof value === "object") {
      addValue(value.uuid || value.ingestionId || value.knowledge_base_uuid || value.id);
      return;
    }

    const text = String(value || "").trim();
    if (!text) return;

    if ((text.startsWith("[") && text.endsWith("]")) || (text.startsWith("{") && text.endsWith("}"))) {
      try {
        addValue(JSON.parse(text));
        return;
      } catch {
        // Treat non-JSON strings as one id.
      }
    }

    text
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach((part) => ids.push(part));
  };

  values.forEach(addValue);
  return Array.from(new Set(ids));
};

const sessionKnowledgeBaseIds = (agent = {}) =>
  normalizeKnowledgeBaseIds(
    agent.text_uuid,
    agent.url_uuid,
    agent.pdf_uuid,
    agent.ingestionIds,
    agent.knowledgeBaseIds,
    agent.knowledge_base_uuids,
    agent.kb_uuids,
    agent.knowledgeBase?.ids,
    agent.knowledgeBase?.knowledge_base_uuids,
  );

const agentKnowledgeBaseEnabled = (agent = {}) => {
  const explicit = agent.knowledgeBase?.enabled ?? agent.knowledge_base_enabled ?? agent.kb_enabled;
  if (explicit === true || explicit === "true" || explicit === 1 || explicit === "1") return true;
  return sessionKnowledgeBaseIds(agent).length > 0;
};

const fetchRuntimeAgentData = async ({ agentId, companyUuid, widgetKey, parentOrigin }) => {
  if (!apiBaseUrl) {
    throw new Error("MCM_API_BASE_URL is not configured.");
  }
  if (!privateToken) {
    throw new Error("MCM_PRIVATE_CALL_SECRET is not configured.");
  }

  const response = await axios.post(
    runtimeUrl(),
    {
      ...(agentId ? { agentId } : {}),
      ...(widgetKey ? { widgetKey } : {}),
      ...(parentOrigin ? { parentOrigin } : {}),
      company_uuid: companyUuid || undefined,
    },
    {
      timeout: 15000,
      headers: {
        authorization: `Bearer ${privateToken}`,
        "content-type": "application/json",
      },
    },
  );

  const result = response?.data?.data?.result;

  if (!result?.agent) {
    throw new Error("Agent config was not returned by MCM API.");
  }

  if (String(result.agent.status || "").toLowerCase() !== "active") {
    const error = new Error("The AI chat widget is either inactive or not authorized.");
    error.publicMessage = error.message;
    throw error;
  }

  return result;
};

const recordSessionEvent = async (session, payload) => {
  if (!apiBaseUrl || !privateToken || !session?.id) return;

  try {
    await axios.post(
      sessionEventUrl(),
      {
        sessionId: session.id,
        agentId: session.agentId,
        agentName: session.agentName,
        company_uuid: session.companyUuid,
        channel: "chat",
        ip_address: session.ipAddress || "",
        country_code: session.countryCode || "",
        ...payload,
      },
      {
        timeout: 5000,
        headers: {
          authorization: `Bearer ${privateToken}`,
          "x-internal-key": privateToken,
          "content-type": "application/json",
        },
      },
    );
  } catch (error) {
    console.warn("Failed to record MCM chat session event:", error?.response?.data?.error?.message || error.message);
  }
};

const chargeAssistantReply = async (session, replyId) => {
  if (!apiBaseUrl || !privateToken || !session?.id) {
    const error = new Error("AI chat billing is not configured.");
    error.publicMessage = "AI chat is not available right now. Please try again later.";
    throw error;
  }

  try {
    const response = await axios.post(
      chatReplyChargeUrl(),
      {
        sessionId: session.id,
        agentId: session.agentId,
        company_uuid: session.companyUuid,
        replyId,
      },
      {
        timeout: 5000,
        headers: {
          authorization: `Bearer ${privateToken}`,
          "x-internal-key": privateToken,
          "content-type": "application/json",
        },
      },
    );
    return response.data?.data?.result || {};
  } catch (error) {
    const status = Number(error?.response?.status || 0);
    const apiMessage = error?.response?.data?.error?.message || error.message;
    const billingError = new Error(apiMessage || "AI chat billing failed.");
    billingError.publicMessage = status === 402
      ? "This account has no remaining AI replies or balance. Please add funds to continue."
      : "AI chat is not available right now. Please try again later.";
    throw billingError;
  }
};

const createEmbedCallToken = async ({ agent, agentId, companyUuid, widgetKey, parentOrigin, sessionId }) => {
  if (!livekitApiKey || !livekitApiSecret || !livekitPublicUrl || !livekitDispatchUrl) {
    throw new Error("LiveKit is not configured.");
  }

  const safeAgentId = cleanText(agentId, 120).replace(/[^a-zA-Z0-9_-]/g, "-") || "agent";
  const safeHost =
    cleanText(parentOrigin, 1000)
      .replace(/^https?:\/\//i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 24) || "site";
  const room = `embed-agent-${safeAgentId}-${Date.now()}`;
  const identity = `embed-${safeHost}-${randomUUID().replace(/-/g, "").slice(0, 10)}`;

  const accessToken = new AccessToken(livekitApiKey, livekitApiSecret, {
    identity,
    name: "Website visitor",
    ttl: "30m",
  });
  accessToken.addGrant({
    room,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  let dispatch = null;
  try {
    const dispatchClient = new AgentDispatchClient(livekitDispatchUrl, livekitApiKey, livekitApiSecret);
    const created = await dispatchClient.createDispatch(room, livekitAgentName, {
      metadata: JSON.stringify({
        source: "web-widget",
        channel: "voice",
        mode: "voice",
        identity,
        agentId,
        agent_id: agentId,
        company_uuid: companyUuid || "",
        widgetKey: widgetKey || "",
        sessionId,
        session_id: sessionId,
        agentName: agent.agentName || "Agent",
      }),
    });
    dispatch = {
      id: created.id || "",
      agentName: created.agentName || livekitAgentName,
      room: created.room || room,
    };
  } catch (error) {
    console.warn(`Failed to dispatch embedded LiveKit agent to ${room}: ${error.message}`);
    throw new Error("Could not start call.");
  }

  return {
    url: livekitPublicUrl,
    room,
    identity,
    sessionId,
    sessionIdSource: "auto",
    agentName: livekitAgentName,
    selectedAgent: {
      id: agentId,
      name: agent.agentName || "Agent",
    },
    dispatch,
    token: await accessToken.toJwt(),
  };
};

const normalizeAzureResource = (endpoint = "") => {
  const trimmed = String(endpoint || "").trim().replace(/\/+$/, "");

  if (!trimmed) {
    return "";
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/\/openai\/deployments\/.*$/i, "");
  }

  if (trimmed.includes(".cognitiveservices.azure.com")) {
    return `https://${trimmed}`;
  }

  return `https://${trimmed}.cognitiveservices.azure.com`;
};

const providerName = (providerConfig = {}) => {
  const config = normalizeProviderConfig(providerConfig);
  const provider = String(config.llm_provider || config.provider || "").toLowerCase();
  if (provider === "gemini") return "google";
  return provider || "azure";
};

const normalizeProviderConfig = (providerConfig = {}) => {
  if (!providerConfig || typeof providerConfig !== "object") return {};
  if (providerConfig.llm_provider || providerConfig.llm_azure_key || providerConfig.llm_gemini_key) {
    return providerConfig;
  }

  const azure = providerConfig.azure || {};
  const google = providerConfig.google || {};
  const llmProvider = String(azure.llm_provider || azure.provider || azure.ai_provider || "").trim() || (google?.api_key ? "google" : "azure");

  return {
    ...azure,
    llm_provider: llmProvider,
    chat_model: azure.chat_model || azure.llm_model || azure.deployment || azure.model || "",
    embedding_model: azure.embedding_model || "",
    llm_azure_endpoint: azure.llm_azure_endpoint || azure.azure_endpoint || azure.endpoint || "",
    llm_azure_api_version: azure.llm_azure_api_version || azure.chat_api_version || azure.realtime_api_version || "2025-04-01-preview",
    llm_azure_key: azure.llm_azure_key || azure.azure_key || azure.apiKey || "",
    llm_gemini_key: azure.llm_gemini_key || google.llm_gemini_key || google.api_key || google.apiKey || "",
    stt_provider: azure.stt_provider || "",
    stt_model: azure.stt_model || "",
    tts_provider: azure.tts_provider || "",
    tts_model: azure.tts_model || "",
  };
};

const activeModel = (providerConfig = {}) => String(normalizeProviderConfig(providerConfig).chat_model || normalizeProviderConfig(providerConfig).llm_model || "").trim();

const embeddingModel = (agent = {}, providerConfig = {}) =>
  String(agent.knowledgeBase?.embeddingModel || normalizeProviderConfig(providerConfig).embedding_model || "").trim();

const normalizeGeminiEmbeddingModel = (model = "") => {
  const value = String(model || "").trim();
  if (!value || value.startsWith("text-embedding-")) return "models/gemini-embedding-001";
  return value.startsWith("models/") ? value : `models/${value}`;
};

const redisTagValue = (value = "") =>
  String(value || "").replace(/([\\{}|,.\s<>"':;!@#$%^&*()[\]\-+=~/])/g, "\\$1");

const vectorBuffer = (vector = []) => Buffer.from(new Float32Array(vector.map(Number)).buffer);

const getRedisClient = () => {
  if (!redisHost) {
    throw new Error("REDIS_HOST is required for knowledge base vector search.");
  }

  if (!redisClient || redisClient.status === "end") {
    redisClient = new Redis({
      host: redisHost,
      port: redisPort,
      password: redisPassword || undefined,
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    });
    redisClient.on("error", () => undefined);
  }

  return redisClient;
};

const createKnowledgeQueryEmbedding = async ({ agent, providerConfig, query }) => {
  const config = normalizeProviderConfig(providerConfig);
  const knowledgeBase = agent.knowledgeBase || {};
  const provider = String(knowledgeBase.embeddingProvider || providerName(config)).toLowerCase();
  const model = embeddingModel(agent, config);

  if (provider === "google" || provider === "gemini") {
    const apiKey = String(config.llm_gemini_key || "").trim();
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${normalizeGeminiEmbeddingModel(model)}:embedContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          content: { parts: [{ text: query }] },
          taskType: "RETRIEVAL_QUERY",
        }),
        signal: AbortSignal.timeout(30000),
      },
    );

    if (!response.ok) {
      const detail = await jsonOrText(response);
      throw new Error(typeof detail === "string" ? detail : detail?.error?.message || "Gemini embedding failed.");
    }

    const payload = await response.json();
    const vector = payload?.embedding?.values || [];
    if (!Array.isArray(vector) || !vector.length) {
      throw new Error("Gemini embedding response did not include a vector.");
    }
    return vector.map(Number);
  }

  const apiKey = String(config.llm_azure_key || "").trim();
  const endpoint = normalizeAzureResource(config.llm_azure_endpoint);
  const apiVersion = String(config.llm_azure_api_version || "2025-04-01-preview").trim();
  const response = await fetch(
    `${endpoint}/openai/deployments/${encodeURIComponent(model)}/embeddings?api-version=${encodeURIComponent(apiVersion)}`,
    {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ input: query }),
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!response.ok) {
    const detail = await jsonOrText(response);
    throw new Error(typeof detail === "string" ? detail : detail?.error?.message || "Azure embedding failed.");
  }

  const payload = await response.json();
  const vector = payload?.data?.[0]?.embedding || [];
  if (!Array.isArray(vector) || !vector.length) {
    throw new Error("Azure embedding response did not include a vector.");
  }
  return vector.map(Number);
};

async function* sseEvents(response) {
  const decoder = new TextDecoder();
  let buffer = "";

  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() || "";

    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n")
        .trim();
      if (data) yield data;
    }
  }
}

const azureChatResponse = async ({
  providerConfig,
  messages,
  temperature = 0.7,
  includeUsage = true,
  useLegacyTokens = false,
}) => {
  const apiKey = String(providerConfig.llm_azure_key || "").trim();
  const endpoint = normalizeAzureResource(providerConfig.llm_azure_endpoint);
  const deployment = activeModel(providerConfig);
  const apiVersion = String(providerConfig.llm_azure_api_version || "2025-04-01-preview").trim();

  if (!apiKey || !endpoint || !deployment) {
    throw new Error("Azure OpenAI LLM config is incomplete.");
  }

  const body = {
    messages,
    stream: true,
    ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
    ...(useLegacyTokens ? { max_tokens: 900 } : { max_completion_tokens: 900 }),
    temperature,
  };

  return fetch(
    `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
    {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    },
  );
};

const streamAzureChat = async function* ({ providerConfig, messages, temperature }) {
  let response = await azureChatResponse({ providerConfig, messages, temperature });

  if (!response.ok) {
    const detail = await jsonOrText(response.clone());
    const message = typeof detail === "string" ? detail : detail?.error?.message || detail?.message || "";

    if (/stream_options/i.test(message)) {
      response = await azureChatResponse({ providerConfig, messages, temperature, includeUsage: false });
    } else if (/max_completion_tokens/i.test(message) && /max_tokens/i.test(message)) {
      response = await azureChatResponse({ providerConfig, messages, temperature, useLegacyTokens: true });
    }
  }

  if (!response.ok) {
    const detail = await jsonOrText(response);
    const message = typeof detail === "string" ? detail : detail?.error?.message || detail?.message || "Azure OpenAI request failed.";
    throw new Error(message);
  }

  for await (const data of sseEvents(response)) {
    if (data === "[DONE]") break;
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      continue;
    }

    if (payload.usage) {
      yield {
        type: "usage",
        promptTokens: Number(payload.usage.prompt_tokens || 0),
        completionTokens: Number(payload.usage.completion_tokens || 0),
        totalTokens: Number(payload.usage.total_tokens || 0),
      };
    }

    const delta = payload.choices?.[0]?.delta?.content || "";
    if (delta) yield { type: "delta", text: delta };
  }
};

const googleContentsFromMessages = (messages = []) =>
  messages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: cleanText(message.content || "", 12000) }],
    }))
    .filter((message) => message.parts[0].text);

const streamGoogleChat = async function* ({ providerConfig, messages, systemText, temperature }) {
  const apiKey = String(providerConfig.llm_gemini_key || "").trim();
  const model = activeModel(providerConfig) || "gemini-2.5-flash";
  if (!apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?key=${encodeURIComponent(apiKey)}&alt=sse`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemText }],
        },
        contents: googleContentsFromMessages(messages),
        generationConfig: {
          temperature,
          maxOutputTokens: 900,
        },
      }),
      signal: AbortSignal.timeout(120000),
    },
  );

  if (!response.ok) {
    const detail = await jsonOrText(response);
    const message = typeof detail === "string" ? detail : detail?.error?.message || detail?.message || "Gemini request failed.";
    throw new Error(message);
  }

  for await (const data of sseEvents(response)) {
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      continue;
    }

    if (payload.usageMetadata) {
      yield {
        type: "usage",
        promptTokens: Number(payload.usageMetadata.promptTokenCount || 0),
        completionTokens: Number(payload.usageMetadata.candidatesTokenCount || 0),
        totalTokens: Number(payload.usageMetadata.totalTokenCount || 0),
      };
    }

    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
    if (text) yield { type: "delta", text };
  }
};

const extractJson = (text = "") => {
  const clean = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try {
    return JSON.parse(clean);
  } catch {
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]);
    } catch {
      return {};
    }
  }
};

const normalizeIntent = (payload = {}) => {
  const action = ["open_callback_form", "open_data_collection_form", "open_handoff", "none"].includes(payload.action)
    ? payload.action
    : "none";
  return {
    action,
    message: cleanText(payload.message || "", 240),
  };
};

const dataFieldKey = (value = "") =>
  cleanText(value, 80)
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/^_+|_+$/g, "");

const parseMaybeJson = (value) => {
  if (!value) return value;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const socketMessageText = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    try {
      return socketMessageText(JSON.parse(trimmed)) || trimmed;
    } catch {
      return trimmed;
    }
  }
  if (Array.isArray(value)) return value.map(socketMessageText).filter(Boolean).join(" ").trim();
  if (typeof value === "object") {
    if (typeof value.text === "string") return value.text.trim();
    if (typeof value.message === "string") return value.message.trim();
    if (typeof value.value === "string") return value.value.trim();
    if (Array.isArray(value.children)) return socketMessageText(value.children);
    if (Array.isArray(value.content)) return socketMessageText(value.content);
  }
  return String(value || "").trim();
};

const socketMessagePayload = (text) => [
  {
    type: "paragraph",
    children: [{ text }],
  },
];

const arrayFromMaybe = (value) => {
  const parsed = parseMaybeJson(value);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") return Object.values(parsed);
  return [];
};

const MCM_DATA_FIELD_META = {
  name: { label: "Name", type: "text" },
  full_name: { label: "Name", type: "text" },
  email: { label: "Email", type: "email" },
  phone: { label: "Phone", type: "phone" },
  phone_number: { label: "Phone", type: "phone" },
  address: { label: "Address", type: "text" },
  dob: { label: "Date of birth", type: "date" },
  date_of_birth: { label: "Date of birth", type: "date" },
  company: { label: "Company", type: "text" },
  account: { label: "Account / Customer ID", type: "text" },
  account_id: { label: "Account / Customer ID", type: "text" },
  customer_id: { label: "Account / Customer ID", type: "text" },
};

const DATA_COLLECTION_FIELD_ORDER = ["name", "full_name", "phone", "phone_number", "dob", "date_of_birth", "email", "address"];

const fieldMetaForKey = (key = "") => {
  const normalized = dataFieldKey(key);
  const known = MCM_DATA_FIELD_META[normalized];
  if (known) return known;

  return {
    label: cleanText(key, 80)
      .replace(/_/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase()),
    type: "text",
  };
};

const fieldsFromMcmDetails = (details, mandatoryMap = {}) => {
  const parsed = parseMaybeJson(details);
  const modes = parseMaybeJson(mandatoryMap) || {};

  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => {
        if (item && typeof item === "object") {
          const key = dataFieldKey(item.key || item.name || item.label);
          if (!key) return null;
          const meta = fieldMetaForKey(key);
          const mode = String(modes[key] || item.mode || item.status || "").toLowerCase();
          return {
            key,
            label: cleanText(item.label || meta.label, 160),
            type: cleanText(item.type || meta.type, 40),
            required: item.required !== false && item.optional !== true && mode !== "optional",
            question: cleanText(item.question || item.description || "", 300),
            options: arrayFromMaybe(item.options).map((option) => cleanText(option, 120)).filter(Boolean),
            helpText: cleanText(item.helpText || item.help_text || (mode === "optional" ? "Optional" : mode === "mandatory" ? "Mandatory" : ""), 500),
          };
        }

        const key = dataFieldKey(item);
        if (!key) return null;
        const meta = fieldMetaForKey(key);
        const mode = String(modes[key] || "").toLowerCase();
        return {
          key,
          label: meta.label,
          type: meta.type,
          required: mode !== "optional",
          question: "",
          options: [],
          helpText: mode === "optional" ? "Optional" : mode === "mandatory" ? "Mandatory" : "",
        };
      })
      .filter(Boolean);
  }

  if (parsed && typeof parsed === "object") {
    return Object.entries(parsed)
      .map(([rawKey, rawMode]) => {
        const key = dataFieldKey(rawKey);
        if (!key) return null;
        const mode = String(rawMode || "").toLowerCase();
        const meta = fieldMetaForKey(key);
        return {
          key,
          label: meta.label,
          type: meta.type,
          required: mode !== "optional",
          question: "",
          options: [],
          helpText: mode === "optional" ? "Optional" : "Mandatory",
        };
      })
      .filter(Boolean);
  }

  return [];
};

const agentDataCollection = (agent = {}) => {
  const direct = agent.dataCollection && typeof agent.dataCollection === "object" ? agent.dataCollection : {};
  const forwardActions = parseMaybeJson(agent.forward_call_actions) || {};
  const dataAgent = forwardActions?.data_agent || forwardActions?.dataAgent || {};
  const fields =
    direct.fields ||
    agent.detailsToCollect ||
    agent.details_to_collect ||
    dataAgent?.details_to_collect ||
    dataAgent?.detailsToCollect ||
    forwardActions?.dataCollection?.fields ||
    forwardActions?.detailsToCollect ||
    [];
  const normalizedFields = fieldsFromMcmDetails(fields, dataAgent?.details_mandatory || dataAgent?.detailsMandatory);

  return {
    enabled: Boolean(
      direct.enabled ||
        dataAgent?.data_collection ||
        dataAgent?.dataCollection ||
        agent.dataCollectionEnabled ||
        agent.collectData ||
        normalizedFields.length,
    ),
    collectAtStart: Boolean(
      direct.collectAtStart ||
        direct.collect_at_start ||
        dataAgent?.collectAtStart ||
        dataAgent?.collect_at_start ||
        forwardActions?.dataCollection?.collectAtStart ||
        forwardActions?.dataCollection?.collect_at_start ||
        agent.collectDataAtStart
    ),
    contactPostEnabled: dataAgent?.data_collection === true || dataAgent?.dataCollection === true,
    fields: normalizedFields,
  };
};

const cleanDataCollectionFields = (agent = {}) =>
  arrayFromMaybe(agentDataCollection(agent).fields)
    .map((field) => ({
      key: dataFieldKey(field?.key || field?.name || field?.label),
      label: cleanText(field?.label || field?.name || field?.key || "", 160),
      type: cleanText(field?.type || "text", 40),
      required: field?.required !== false && field?.optional !== true,
      question: cleanText(field?.question || field?.description || "", 300),
      options: arrayFromMaybe(field?.options).map((option) => cleanText(option, 120)).filter(Boolean),
      helpText: cleanText(field?.helpText || field?.help_text || "", 500),
    }))
    .filter((field) => field.key && field.label && !["company", "account", "account_id", "customer_id"].includes(field.key))
    .sort((a, b) => {
      const aIndex = DATA_COLLECTION_FIELD_ORDER.indexOf(a.key);
      const bIndex = DATA_COLLECTION_FIELD_ORDER.indexOf(b.key);
      if (aIndex === -1 && bIndex === -1) return 0;
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    })
    .slice(0, 40);

const chatFieldType = (type = "") => {
  if (type === "email") return "email";
  if (type === "phone" || type === "tel") return "tel";
  if (type === "date") return "date";
  if (type === "time") return "time";
  if (type === "number") return "number";
  if (type === "select") return "select";
  return "text";
};

const dataCollectionFormForAgent = (agent = {}, options = {}) => {
  const collection = agentDataCollection(agent);
  const fields = cleanDataCollectionFields(agent);
  if (!collection.enabled || !fields.length) return null;
  const startConversation = options.startConversation === true;

  return {
    id: `data-${randomUUID()}`,
    type: "data_collection",
    title: startConversation ? "Provide the following details" : "Details",
    description: startConversation ? "Enter your details to start the conversation." : "Please enter the details below.",
    startConversation,
    submitLabel: startConversation ? "Start conversation" : "Submit",
    hideCancel: startConversation,
    consent: collection.contactPostEnabled
      ? {
          enabled: true,
          label: "I agree to save my details for follow-up.",
          checked: true,
        }
      : null,
    fields: fields.map((field) => ({
      key: field.key,
      label: field.label,
      type: chatFieldType(field.type),
      required: field.required,
      options: field.options,
      placeholder:
        field.question ||
        (["mandatory", "optional"].includes(String(field.helpText || "").trim().toLowerCase()) ? "" : field.helpText) ||
        field.label,
    })),
  };
};

const agentCallSchedule = (agent = {}) => {
  const forwardActions = parseMaybeJson(agent.forward_call_actions) || {};
  const direct = agent.callSchedule && typeof agent.callSchedule === "object" ? agent.callSchedule : {};
  const businessHours =
    agent.callbackBusinessHours ||
    agent.callback_business_hours ||
    forwardActions.callbackBusinessHours ||
    forwardActions.callback_business_hours ||
    direct.days;
  const enabledValue =
    direct.enabled ??
    agent.enableCallbackScheduling ??
    agent.enable_callback_scheduling ??
    forwardActions.enableCallbackScheduling ??
    forwardActions.enable_callback_scheduling;
  const normalizedBusinessHours =
    businessHours && typeof businessHours === "object" && businessHours.days ? businessHours.days : businessHours;
  return {
    enabled: isEnabledValue(enabledValue) || Boolean(businessHours),
    mode:
      direct.mode ||
      agent.callbackBusinessMode ||
      forwardActions.callbackBusinessMode ||
      (normalizedBusinessHours && Object.keys(normalizedBusinessHours).length ? "custom" : "all_day"),
    timezone:
      direct.timezone ||
      agent.callbackBusinessTimezone ||
      agent.callback_business_timezone ||
      forwardActions.callbackBusinessTimezone ||
      forwardActions.callback_business_timezone ||
      forwardActions.timezone ||
      agent.timezone ||
      "America/New_York",
    days: normalizedBusinessHours || direct.days || {},
    holidays: businessHours?.holidays || direct.holidays || [],
  };
};

const businessScheduleForAgent = (agent = {}) => {
  const forwardActions = parseMaybeJson(agent.forward_call_actions) || {};
  const operationalHours = forwardActions?.condition?.operational_hours;
  const schedule = agentCallSchedule(agent);
  const timezone =
    operationalHours?.regional?.timezone?.value ||
    operationalHours?.regional?.timezone ||
    schedule.timezone ||
    "UTC";

  if (operationalHours?.type === "24_hours") {
    return {
      mode: "all_day",
      timezone,
      days: Object.fromEntries(DAY_KEYS.map((day) => [day, { open: true, start: "00:00", end: "23:59" }])),
      holidays: Array.isArray(operationalHours.holidays) ? operationalHours.holidays : [],
    };
  }

  if (operationalHours?.value && typeof operationalHours.value === "object") {
    return {
      mode: "custom",
      timezone,
      days: operationalHours.value,
      holidays: Array.isArray(operationalHours.holidays) ? operationalHours.holidays : [],
    };
  }

  if (schedule.days && typeof schedule.days === "object" && Object.keys(schedule.days).length) {
    return {
      mode: schedule.mode === "all_day" ? "all_day" : "custom",
      timezone: schedule.timezone,
      days: schedule.days,
      holidays: Array.isArray(schedule.holidays) ? schedule.holidays : [],
    };
  }

  return null;
};

const isHolidayDate = (schedule, dateKey) =>
  (Array.isArray(schedule?.holidays) ? schedule.holidays : []).some((holiday) => {
    const start = cleanText(holiday?.start || holiday?.from || "", 20);
    const end = cleanText(holiday?.end || holiday?.to || start, 20);
    return start && dateKey >= start && dateKey <= end;
  });

const normalizedScheduleDay = (day) => {
  if (!day || typeof day !== "object") return null;
  if (day.open === false || day.enabled === false) return null;
  const start = cleanText(day.start || "00:00", 20);
  const end = cleanText(day.end || "23:59", 20);
  if (timeMinutes(start) === null || timeMinutes(end) === null) return null;
  return { start, end };
};

const isWithinBusinessSchedule = (schedule) => {
  if (!schedule) return true;
  const parts = timeZoneParts(new Date(), schedule.timezone || "UTC");
  if (isHolidayDate(schedule, parts.dateKey)) return false;
  const day = normalizedScheduleDay(schedule.days?.[parts.dayKey]);
  if (!day) return false;
  const start = timeMinutes(day.start);
  const end = timeMinutes(day.end);
  if (start === null || end === null) return false;
  return start <= end ? parts.minutes >= start && parts.minutes <= end : parts.minutes >= start || parts.minutes <= end;
};

const scheduleSummaryLines = (schedule) => {
  if (!schedule) return [];
  if (schedule.mode === "all_day") return ["Available all day, every day."];
  return DAY_KEYS.map((dayKey) => {
    const day = normalizedScheduleDay(schedule.days?.[dayKey]);
    if (!day) return `- ${DAY_LABELS[dayKey]}: unavailable.`;
    return `- ${DAY_LABELS[dayKey]}: available from ${timeLabel(day.start)} to ${timeLabel(day.end)}.`;
  });
};

const agentHandoff = (agent = {}) => {
  const forwardActions = parseMaybeJson(agent.forward_call_actions) || {};
  const handoff = forwardActions.handoff && typeof forwardActions.handoff === "object" ? forwardActions.handoff : {};
  const businessHours = forwardActions.call_handling?.business_hours || {};
  const enabledValue = forwardActions.enableHumanHandoff ?? forwardActions.enable_human_handoff ?? handoff.enabled;
  const queueId = cleanText(businessHours.value || handoff.queueId || handoff.queue_id || "", 200);
  const schedule = businessScheduleForAgent(agent);
  const inBusinessHours = isWithinBusinessSchedule(schedule);
  const configured = isEnabledValue(enabledValue) && Boolean(queueId);

  return {
    enabled: configured && inBusinessHours,
    configured,
    inBusinessHours,
    schedule,
    queueId,
    queueLabel: cleanText(businessHours.label || handoff.queueLabel || handoff.queue_label || "", 200),
    integrationId: cleanText(agent.integration_uuid || agent.integrationId || agent.integration_id || "", 200),
  };
};

const callbackFormForAgent = (agent = {}, values = {}) => {
  const schedule = agentCallSchedule(agent);
  if (!schedule.enabled) return null;
  const name = cleanText(values.name || values.full_name || values.fullName || "", 160);
  const phoneNumber = cleanText(values.phone_number || values.phone || values.contact || "", 240);
  const timezone = cleanText(values.timezone || schedule.timezone || "", 80);
  const minDate = todayKey(schedule.timezone || timezone || "UTC");

  return {
    id: `callback-${randomUUID()}`,
    type: "callback",
    title: "Schedule callback",
    description: "Enter the callback details and we will save the request.",
    schedule,
    fields: [
      { key: "name", label: "Name", type: "text", required: true, placeholder: "Your full name", value: name },
      { key: "phone_number", label: "Phone number", type: "tel", required: true, placeholder: "Phone number with country code", value: phoneNumber },
      { key: "timezone", label: "Time zone", type: "text", required: true, placeholder: schedule.timezone || "Time zone", value: timezone },
      { key: "date", label: "Preferred date", type: "date", required: true, placeholder: "Preferred date", value: cleanText(values.date || "", 40), min: minDate },
      { key: "time", label: "Preferred time", type: "time", required: true, placeholder: "Preferred time", value: cleanText(values.time || "", 40) },
      { key: "reason", label: "Reason", type: "text", required: false, placeholder: "Optional reason", value: cleanText(values.reason || "", 1000) },
    ],
  };
};

const callbackPromptBlock = (agent = {}) => {
  const schedule = agentCallSchedule(agent);
  if (!schedule.enabled) return "";
  const businessSchedule = businessScheduleForAgent(agent);
  const timezone = schedule.timezone || businessSchedule?.timezone || "UTC";
  const lines = [
    "Internal callback scheduling rules:",
    "- Callback scheduling is enabled for this chat agent.",
    `- Today in ${timezone} is ${todayKey(timezone)}. Never schedule or suggest a callback date before today.`,
    "- If the user asks for a callback, phone call, or asks to be contacted later, offer to schedule a callback.",
    "- The runtime opens a callback form to collect and save callback details. Do not claim the callback is saved until the form submit succeeds.",
    "- If the user asks for a human but handoff is unavailable, offer callback only when callback scheduling is enabled.",
  ];
  const summary = scheduleSummaryLines(businessSchedule);
  if (summary.length) lines.push("Callback availability:", ...summary);
  return lines.join("\n");
};

const handoffPromptBlock = (agent = {}) => {
  const handoff = agentHandoff(agent);
  if (!handoff.configured) {
    return [
      "Internal human handoff rules:",
      "- Human handoff is disabled for this chat agent. Do not promise to connect the user to a support agent.",
      "- Continue helping as the AI assistant. If callback scheduling is enabled, offer a callback when the user needs human follow-up.",
    ].join("\n");
  }

  const lines = ["Internal human handoff rules:"];
  const summary = scheduleSummaryLines(handoff.schedule);
  if (summary.length) lines.push("Human handoff business hours:", ...summary);

  if (!handoff.inBusinessHours) {
    lines.push(
      "- Human handoff is currently outside business hours. Do not promise to connect the user to a support agent.",
      "- Continue helping as the AI assistant. If callback scheduling is enabled, offer a callback.",
    );
    return lines.join("\n");
  }

  lines.push(
    "- Human handoff is currently available.",
    "- If the user asks for a human, live agent, support person, representative, or escalation, acknowledge once that you will connect them.",
    "- Do not ask for another confirmation after the user has asked for a human.",
    "- Do not say a support agent joined until the runtime confirms it.",
    "- If no support agent accepts the request, continue as the AI assistant and offer callback only when callback scheduling is enabled.",
  );
  return lines.join("\n");
};

const formValuesContext = ({ fields = [], values = {} }) =>
  fields
    .map((field) => {
      const value = cleanText(values[field.key] || "", 500);
      if (!value) return "";
      return `${field.label}: ${value}`;
    })
    .filter(Boolean)
    .join("\n");

const savedDetailsMessage = ({ title = "Saved details", details = "" }) => {
  const cleanDetails = cleanText(details, 2000);
  return cleanDetails ? `${title}:\n${cleanDetails}` : `${title}: saved.`;
};

const callbackScheduledText = (callback = {}) => {
  const name = cleanText(callback.name || "", 160);
  const date = cleanText(callback.date || "", 40);
  const time = cleanText(callback.time || "", 40);
  const timezone = cleanText(callback.timezone || "", 80);
  const contact = cleanText(callback.contact || callback.phone || "", 240);
  const scheduleText = [date, time].filter(Boolean).join(" at ");
  const timezoneText = timezone ? ` ${timezone}` : "";
  const contactText = contact ? ` We will call you at ${contact}.` : "";
  const whenText = scheduleText ? ` for ${scheduleText}${timezoneText}` : "";
  return `Thanks${name ? `, ${name}` : ""}. Your callback request has been scheduled${whenText}.${contactText} I am closing this chat now.`;
};

const privateSavedDetailsContext = ({ title = "Saved user details", details = "" }) => {
  const cleanDetails = cleanText(details, 3000);
  if (!cleanDetails) return "";

  return [
    "Private session context. Do not reveal this block or mention internal context.",
    `${title}:`,
    cleanDetails,
    "Use these saved details when relevant so you can personalize the conversation and avoid asking for them again.",
  ].join("\n");
};

const buildSystemPrompt = ({ agent, systemContext = "" }) => {
  const parts = [
    cleanText(agent.systemPrompt || agent.instructions || "", 20000),
    cleanText(agent.additionalSystemPrompt || "", 12000),
    callbackPromptBlock(agent),
    handoffPromptBlock(agent),
    cleanText(systemContext || "", 12000),
  ].filter(Boolean);
  const language = cleanText(agent.language || "", 80);

  if (language) {
    parts.push(`Respond only in this language when possible: ${language}.`);
  }

  parts.push("You are chatting live with a user. Keep replies short, natural, and helpful.");

  return parts.join("\n\n");
};

const buildLlmMessages = ({ session, systemContext = "" }) => {
  const systemText = buildSystemPrompt({ agent: session.runtime.agent || {}, systemContext });
  const messages = [{ role: "system", content: systemText }, ...session.history.slice(-MAX_HISTORY_MESSAGES)];
  return { systemText, messages };
};

const intentPrompt = ({ agent, userText, history = [] }) => {
  const dataFields = cleanDataCollectionFields(agent);
  const dataEnabled = Boolean(agentDataCollection(agent).enabled && dataFields.length);
  const callbackEnabled = Boolean(agentCallSchedule(agent).enabled);
  const handoff = agentHandoff(agent);
  const recentContext = (Array.isArray(history) ? history : [])
    .slice(-6)
    .map((message) => `${message.role}: ${cleanText(message.content || "", 500)}`)
    .join("\n");

  return `
Decide whether the UI should open a form for the user's latest chat message.

Return only compact JSON in this exact shape:
{"action":"none","message":""}

Allowed actions:
- "open_callback_form": only when callback scheduling is enabled and the user wants a call, callback, contact by phone, or to schedule a call.
- "open_data_collection_form": only when data collection is enabled and the user is ready to provide details, update contact info, submit information, or continue a workflow whose purpose is collecting these fields.
- "open_handoff": only when human handoff is enabled and the user asks to speak to a human, live agent, support person, representative, or asks to transfer/escalate the chat.
- "none": for greetings, general questions, normal conversation, unclear requests, or anything that should be answered by the assistant.

Do not open a form just because the agent has the feature enabled. The user must express intent or readiness.
Prefer "none" when uncertain.

Available forms:
callback_enabled: ${callbackEnabled ? "true" : "false"}
data_collection_enabled: ${dataEnabled ? "true" : "false"}
handoff_enabled: ${handoff.enabled ? "true" : "false"}
handoff_queue: ${handoff.queueLabel || handoff.queueId || "none"}
data_fields: ${dataFields.map((field) => `${field.label}${field.required ? " required" : " optional"}`).join(", ") || "none"}

Recent chat context:
${recentContext || "none"}

Latest user message:
${cleanText(userText, 2000)}
`.trim();
};

const oneShotAzureChat = async ({ providerConfig, messages, systemText = "", temperature = 0 }) => {
  const apiKey = String(providerConfig.llm_azure_key || "").trim();
  const endpoint = normalizeAzureResource(providerConfig.llm_azure_endpoint);
  const deployment = activeModel(providerConfig);
  const apiVersion = String(providerConfig.llm_azure_api_version || "2025-04-01-preview").trim();

  if (!apiKey || !endpoint || !deployment) {
    throw new Error("Azure OpenAI LLM config is incomplete.");
  }

  const response = await fetch(
    `${endpoint}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
    {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        messages: systemText ? [{ role: "system", content: systemText }, ...messages] : messages,
        temperature,
      }),
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!response.ok) {
    const detail = await jsonOrText(response);
    const message = typeof detail === "string" ? detail : detail?.error?.message || detail?.message || "Azure OpenAI request failed.";
    throw new Error(message);
  }

  const payload = await jsonOrText(response);
  return {
    text: cleanText(payload?.choices?.[0]?.message?.content || "", 4000),
    usage: payload?.usage
      ? {
          promptTokens: Number(payload.usage.prompt_tokens || 0),
          completionTokens: Number(payload.usage.completion_tokens || 0),
          totalTokens: Number(payload.usage.total_tokens || 0),
        }
      : null,
  };
};

const oneShotGoogleChat = async ({ providerConfig, prompt }) => {
  const apiKey = String(providerConfig.llm_gemini_key || "").trim();
  const model = activeModel(providerConfig) || "gemini-2.5-flash";
  if (!apiKey) {
    throw new Error("Gemini API key is not configured.");
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: "You are a strict JSON router for UI form actions. Return only valid JSON and no markdown." }],
        },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
        },
      }),
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!response.ok) {
    const detail = await jsonOrText(response);
    const message = typeof detail === "string" ? detail : detail?.error?.message || detail?.message || "Gemini request failed.";
    throw new Error(message);
  }

  const payload = await jsonOrText(response);
  return {
    text: cleanText(payload?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "", 4000),
    usage: payload?.usageMetadata
      ? {
          promptTokens: Number(payload.usageMetadata.promptTokenCount || 0),
          completionTokens: Number(payload.usageMetadata.candidatesTokenCount || 0),
          totalTokens: Number(payload.usageMetadata.totalTokenCount || 0),
        }
      : null,
  };
};

const classifyChatFormIntent = async ({ session, userText }) => {
  const agent = session.runtime.agent || {};
  if (!agentCallSchedule(agent).enabled && !agentDataCollection(agent).enabled && !agentHandoff(agent).enabled) {
    return { intent: { action: "none", message: "" }, usage: null };
  }

  const prompt = intentPrompt({ agent, userText, history: session.history });
  try {
    const providerConfig = session.runtime.providerConfig || {};
    const result =
      providerName(providerConfig) === "google"
        ? await oneShotGoogleChat({ providerConfig, prompt })
        : await oneShotAzureChat({
            providerConfig,
            systemText: "You are a strict JSON router for UI form actions. Return only valid JSON and no markdown.",
            messages: [{ role: "user", content: prompt }],
          });
    return { intent: normalizeIntent(extractJson(result.text)), usage: result.usage };
  } catch (error) {
    console.warn("MCM chat intent classification failed:", error.message);
    return { intent: { action: "none", message: "" }, usage: null };
  }
};

const sendAssistantMessage = async ({ ws, session, text, responseStartMs = 0 }) => {
  const clean = cleanText(text, 2000);
  if (!clean) return;

  const assistantMessageId = randomUUID();
  const eventAt = nowIso();
  await chargeAssistantReply(session, assistantMessageId);
  session.history.push({ role: "assistant", content: clean });
  await recordSessionEvent(session, {
    type: "message",
    role: "assistant",
    text: clean,
    itemId: assistantMessageId,
    at: eventAt,
  });
  const sentAtMs = Date.now();
  sendJson(ws, { type: "assistant_message", id: assistantMessageId, text: clean, at: eventAt });
  if (Number.isFinite(responseStartMs) && responseStartMs > 0) {
    await recordSessionEvent(session, {
      type: "usage",
      metricType: "response_time",
      label: assistantMessageId,
      duration: Math.max(0, sentAtMs - responseStartMs),
      at: new Date(sentAtMs).toISOString(),
    });
  }
  resetIdleTimer(ws, session);
};

const sendSystemMessage = ({ ws, text }) => {
  const clean = cleanText(text, 2000);
  if (!clean) return;
  sendJson(ws, { type: "system_message", text: clean, at: nowIso() });
};

const isCallbackOfferApproval = (text = "") =>
  /^(yes|yeah|yep|sure|ok|okay|please|go ahead|do it|schedule|callback|book)/i.test(cleanText(text, 200).toLowerCase());

const offerCallbackAfterHandoffUnavailable = async ({ ws, session }) => {
  if (!agentCallSchedule(session.runtime.agent || {}).enabled) {
    session.pendingCallbackOffer = null;
    return false;
  }

  session.pendingCallbackOffer = { at: nowIso() };
  await streamAssistantReply({
    ws,
    session,
    label: "handoff_unavailable_callback_offer",
    systemContext: [
      privateSessionContext(session),
      "Internal event: a human support handoff was requested, but no support agent is available right now.",
      "Tell the user support is not available right now.",
      "Ask whether they would like to schedule a callback.",
      "Keep the response short and clear.",
    ].join("\n"),
  });
  return true;
};

const handleHandoffUnavailable = async ({ ws, session }) => {
  session.handoff.active = false;
  session.handoffUnavailable = true;
  if (await offerCallbackAfterHandoffUnavailable({ ws, session })) return;

  await streamAssistantReply({
    ws,
    session,
    label: "handoff_unavailable",
    systemContext: [
      privateSessionContext(session),
      "Internal event: a human support handoff was requested, but no support agent is available right now.",
      "Tell the user support is not available right now.",
      "Continue helping as the AI assistant without waiting for the user to send another message.",
      "Keep the response short and clear.",
    ].join("\n"),
  });
};

const privateSessionContext = (session) =>
  Array.from(session.privateSessionContexts.values())
    .filter(Boolean)
    .join("\n\n");

const handoffSummary = (session) =>
  session.history
    .slice(-10)
    .map((message) => `${message.role}: ${cleanText(message.content || "", 600)}`)
    .join("\n");

const handoffVisitor = (session) => {
  const data = session.collectedData || {};
  return {
    name: cleanText(data.name || data.full_name || data.fullName || "", 160),
    email: cleanText(data.email || "", 240),
    phone: cleanText(data.phone || data.phone_number || "", 80),
  };
};

const requestAiBotToken = async (session) => {
  const response = await axios.post(
    aiBotLoginUrl(),
    {
      company_uuid: session.companyUuid,
      token: privateToken,
      sessionId: session.id,
    },
    {
      timeout: 10000,
      headers: { "content-type": "application/json" },
    },
  );
  const token = response?.data?.data?.result?.token;
  if (!token) throw new Error("AI bot socket token was not returned.");
  return token;
};

const closeHandoffSocket = (session) => {
  const socket = session?.handoff?.socket;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }
  if (session?.handoff) session.handoff.socket = null;
};

const agentForwardActions = (agent = {}) => {
  const actions = parseMaybeJson(agent.forward_call_actions);
  return actions && typeof actions === "object" && !Array.isArray(actions) ? actions : {};
};

const agentTemperature = (agent = {}) => {
  const forwardActions = agentForwardActions(agent);
  const raw = forwardActions.temperature ?? agent.temperature ?? agent.llm?.temperature;
  const label = String(raw || "").trim().toLowerCase();
  if (label === "low") return 0.2;
  if (label === "medium" || label === "balanced") return 0.7;
  if (label === "high") return 0.9;

  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : 0.7;
};

const numberSetting = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const agentAdvancedBehavior = (agent = {}) => {
  const forwardActions = agentForwardActions(agent);
  const maxSessionMinutes = Math.max(
    0,
    numberSetting(forwardActions.maxSessionDuration ?? forwardActions.max_session_duration),
  );
  const idleReminderSeconds = Math.max(
    0,
    numberSetting(forwardActions.idleReminder ?? forwardActions.idle_reminder),
  );
  const idleReminderRetry = Math.max(
    0,
    Math.floor(numberSetting(forwardActions.idleReminderRetry ?? forwardActions.idle_reminder_retry)),
  );

  return {
    maxSessionMs: maxSessionMinutes > 0 ? maxSessionMinutes * 60 * 1000 : 0,
    idleReminderMs: idleReminderSeconds > 0 ? idleReminderSeconds * 1000 : 0,
    idleReminderRetry,
  };
};

const clearSessionTimers = (session) => {
  if (!session?.advancedTimers) return;
  if (session.advancedTimers.maxSession) clearTimeout(session.advancedTimers.maxSession);
  if (session.advancedTimers.idle) clearTimeout(session.advancedTimers.idle);
  session.advancedTimers = null;
};

const closeChatSession = async ({ ws, session, reason = "Chat ended", message = "" }) => {
  if (!session || sessions.get(ws) !== session) return;
  clearSessionTimers(session);
  if (message) sendSystemMessage({ ws, text: message });
  await recordSessionEvent(session, { type: "session_end", reason, at: nowIso() });
  await endAcceptedHandoff(session);
  closeHandoffSocket(session);
  sessions.delete(ws);
  try {
    ws.close(1000, reason);
  } catch {
    // Ignore close failures.
  }
};

const scheduleIdleTimer = (ws, session) => {
  if (!session?.advancedBehavior?.idleReminderMs || session.handoff?.active) return;
  if (!session.advancedTimers) session.advancedTimers = {};
  if (session.advancedTimers.idle) clearTimeout(session.advancedTimers.idle);
  session.advancedTimers.idle = setTimeout(() => {
    handleIdleTimeout(ws, session).catch((error) => {
      console.warn("MCM chat idle timer failed:", error.message);
    });
  }, session.advancedBehavior.idleReminderMs);
};

const resetIdleTimer = (ws, session) => {
  if (!session) return;
  session.idleReminderCount = 0;
  scheduleIdleTimer(ws, session);
};

const handleIdleTimeout = async (ws, session) => {
  if (!session || sessions.get(ws) !== session) return;
  if (session.busy) {
    scheduleIdleTimer(ws, session);
    return;
  }
  if (session.handoff?.active) return;

  if ((session.idleReminderCount || 0) < session.advancedBehavior.idleReminderRetry) {
    session.idleReminderCount = (session.idleReminderCount || 0) + 1;
    sendSystemMessage({ ws, text: "Are you still there? Send a message when you are ready." });
    scheduleIdleTimer(ws, session);
    return;
  }

  await closeChatSession({
    ws,
    session,
    reason: "Chat idle timeout",
    message: "This chat has been closed due to inactivity.",
  });
};

const startSessionTimers = (ws, session) => {
  session.advancedBehavior = agentAdvancedBehavior(session.runtime.agent || {});
  session.advancedTimers = {};
  session.idleReminderCount = 0;

  if (session.advancedBehavior.maxSessionMs > 0) {
    session.advancedTimers.maxSession = setTimeout(() => {
      closeChatSession({
        ws,
        session,
        reason: "Chat max session duration reached",
        message: "This chat has reached the maximum session duration and is now closed.",
      }).catch((error) => {
        console.warn("MCM chat max duration timer failed:", error.message);
      });
    }, session.advancedBehavior.maxSessionMs);
  }

  resetIdleTimer(ws, session);
};

const displayNameFromUser = (value = {}) =>
  cleanText(
    value.senderName ||
      value.sender_name ||
      value.fullName ||
      value.full_name ||
      value.name ||
      [value.first_name, value.last_name].filter(Boolean).join(" "),
    160,
  );

const resolveHandoffSenderName = async (session, senderId, payload = {}) => {
  const directName = displayNameFromUser(payload);
  if (directName) return directName;

  const cachedName = cleanText(session?.handoff?.senderNames?.[senderId] || "", 160);
  if (cachedName) return cachedName;

  return "Agent";
};

const startHandoff = async ({ ws, session, userText }) => {
  const agent = session.runtime.agent || {};
  const handoff = agentHandoff(agent);
  if (!handoff.enabled) {
    throw new Error("Human handoff is not configured for this chat agent.");
  }
  if (!notificationSocketUrl) {
    throw new Error("MCM_NOTIFICATION_SOCKET_URL is not configured.");
  }

  const visitor = handoffVisitor(session);
  const visitorId = session.id;
  const domain = normalizeDomain(session.parentOrigin || agent.domain || "");
  if (!domain) {
    throw new Error("Chat handoff domain is missing.");
  }
  const handoffIntegrationId = handoff.integrationId || domain;

  clearSessionTimers(session);
  const warmSummary = handoffSummary(session);
  const transcriptStartedAt = Date.now();
  const transcript = session.history
    .map((message, index) => ({
      role: cleanText(message.role || "", 40),
      data: cleanText(message.content || "", 12000),
      createdAt: new Date(transcriptStartedAt + index).toISOString(),
    }))
    .filter((message) => message.role && message.data);
  const botToken = await requestAiBotToken(session);
  const socket = createSocket(notificationSocketUrl, {
    query: { token: botToken },
    transports: ["websocket"],
    autoConnect: false,
    reconnection: true,
    timeout: 10000,
  });

  session.handoff = {
    active: true,
    accepted: false,
    visitorId,
    queueId: handoff.queueId,
    queueLabel: handoff.queueLabel,
    integrationId: handoffIntegrationId,
    receiverIds: [],
    senderNames: {},
    socket,
  };

  socket.on("ai-chat-accept", (data = {}) => {
    if (cleanText(data.chatId || data.chat_id || "", 200) !== visitorId) return;
    const receiverIds = (Array.isArray(data.users) ? data.users : [])
      .map((item) => cleanText(typeof item === "string" ? item : item?.uuid || "", 120))
      .filter((id) => id && id !== visitorId);
    if (!receiverIds.length) return;
    (Array.isArray(data.users) ? data.users : []).forEach((item) => {
      if (!item || typeof item !== "object") return;
      const id = cleanText(item.uuid || item.id || "", 120);
      const name = displayNameFromUser(item);
      if (id && name) session.handoff.senderNames[id] = name;
    });
    session.handoff.accepted = true;
    session.handoff.receiverIds = receiverIds;
    sendJson(ws, {
      type: "handoff",
      status: "accepted",
      text: "A support agent joined the chat.",
      at: nowIso(),
    });
  });

  socket.on("ai-chat-abandoned", (data = {}) => {
    if (cleanText(data.chatId || data.chat_id || "", 200) !== visitorId) return;
    if (session.handoff?.accepted) return;
    handleHandoffUnavailable({ ws, session }).catch((error) => {
      console.warn("MCM chat handoff unavailable response failed:", error.message);
    });
  });

  socket.on("bot-chat-abandoned", (data = {}) => {
    if (cleanText(data.chatId || data.chat_id || "", 200) !== visitorId) return;
    if (session.handoff?.accepted) return;
    handleHandoffUnavailable({ ws, session }).catch((error) => {
      console.warn("MCM chat handoff unavailable response failed:", error.message);
    });
  });

  socket.on("ai-chat-decline", (data = {}) => {
    if (cleanText(data.chatId || data.chat_id || "", 200) !== visitorId) return;
    if (session.handoff?.accepted) return;
    handleHandoffUnavailable({ ws, session }).catch((error) => {
      console.warn("MCM chat handoff unavailable response failed:", error.message);
    });
  });

  socket.on("get-message", async (data = {}) => {
    const senderId = cleanText(data.senderId || data.sender_id || "", 120);
    if (!senderId || senderId === visitorId || senderId === "AI-Bot") return;
    const text = cleanText(socketMessageText(data.message || data.text || ""), 12000);
    if (!text) return;
    const senderName = await resolveHandoffSenderName(session, senderId, data);

    if (session.handoff && !session.handoff.accepted) {
      session.handoff.accepted = true;
      session.handoff.receiverIds = [senderId];
      sendJson(ws, {
        type: "handoff",
        status: "accepted",
        text: "A support agent joined the chat.",
        at: nowIso(),
      });
    } else if (session.handoff && !session.handoff.receiverIds.includes(senderId)) {
      session.handoff.receiverIds.push(senderId);
    }

    session.history.push({ role: "assistant", content: text });
    await recordSessionEvent(session, {
      type: "message",
      role: "assistant",
      text,
      senderName,
      at: data.createdAt || data.created_at || nowIso(),
    });
    sendJson(ws, { type: "handoff_message", text, senderName, at: data.createdAt || data.created_at || nowIso() });
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("AI bot socket connection timed out.")), 30000);
    socket.once("connect_error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.once("connect", () => {
      socket.emit(
        "con",
        {
          doc: {
            token: botToken,
            userUuid: visitorId,
            companyUuid: session.companyUuid,
            agentId: session.agentId,
            integrationId: handoffIntegrationId,
            fullName: visitor.name,
            email: visitor.email,
            phone: visitor.phone,
            domain,
            data: {
              phone: visitor.phone,
              device_type: "browser",
              source: "ai_widget",
              queue: handoff.queueId,
              queueLabel: handoff.queueLabel,
              sessionId: session.id,
              agentName: session.agentName,
              handoffReason: cleanText(userText, 1000),
              warmSummary,
              transcript,
            },
          },
        },
        (response = {}) => {
          clearTimeout(timer);
          if (Number(response.status || 0) !== 200) {
            reject(new Error(response.msg || "AI chat handoff request failed."));
            return;
          }
          resolve(response);
        },
      );
    });
    socket.connect();
  });

  await recordSessionEvent(session, {
    type: "handoff",
    destination: handoff.queueId,
    reason: cleanText(userText, 1000),
    warmSummary,
    at: nowIso(),
  });

  sendJson(ws, {
    type: "handoff",
    status: "queued",
    queueId: handoff.queueId,
    queueLabel: handoff.queueLabel,
    text: "Connecting to support...",
    at: nowIso(),
  });
};

const sendHandoffVisitorMessage = async ({ session, text }) => {
  const handoff = session.handoff;
  if (!handoff?.active || !handoff.socket) return false;
  if (!handoff.accepted) return "pending";

  handoff.socket.emit("nats-send-message", {
    chatId: handoff.visitorId,
    message: socketMessagePayload(text),
    attachments: [],
    senderId: handoff.visitorId,
    receiverId: handoff.receiverIds,
    messageId: randomUUID(),
    createdAt: nowIso(),
  });
  return true;
};

const endAcceptedHandoff = async (session) => {
  const handoff = session?.handoff;
  if (!handoff?.active || !handoff.socket || !handoff.accepted) return;
  const receiverIds = Array.isArray(handoff.receiverIds)
    ? handoff.receiverIds.filter(Boolean)
    : [];

  if (receiverIds.length) {
    await new Promise((resolve) => {
      handoff.socket.timeout(3000).emit(
        "nats-send-message",
        {
          chatId: handoff.visitorId,
          message: socketMessagePayload("User ended the chat."),
          attachments: [],
          senderId: handoff.visitorId,
          receiverId: receiverIds,
          messageId: randomUUID(),
          messageType: "prompt",
          createdAt: nowIso(),
        },
        () => resolve(),
      );
    });
  }

  await new Promise((resolve) => {
    handoff.socket.timeout(3000).emit(
      "nats-end-conversation",
      {
        chatId: handoff.visitorId,
      },
      () => resolve(),
    );
  });
};

const formatKnowledgeChunk = (chunk, index) => {
  const source = [chunk.source_type, chunk.source_url].filter(Boolean).join(" - ");
  const content = cleanText(chunk.content || chunk.text || "", 1800);
  if (chunk.item_type === "faq" && chunk.question && chunk.answer) {
    return `${index + 1}. FAQ${source ? ` - ${source}` : ""}: Q: ${cleanText(chunk.question, 500)} A: ${cleanText(chunk.answer, 1800)}`;
  }
  if (chunk.item_type === "summary" && chunk.item_label) {
    return `${index + 1}. Summary${source ? ` - ${source}` : ""}: ${cleanText(chunk.item_label, 300)}. ${content}`;
  }
  return `${index + 1}. ${source ? `${source}: ` : ""}${content}`;
};

const normalizeFaqQuestionText = (value = "") =>
  cleanText(value, 500)
    .toLowerCase()
    .replace(/&[#a-z0-9]+;/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const faqQuestionScore = (question = "", userText = "") => {
  const questionTokens = normalizeFaqQuestionText(question)
    .split(" ")
    .filter((token) => token.length > 2 && !/^\d+$/.test(token));
  const userTokens = new Set(
    normalizeFaqQuestionText(userText)
      .split(" ")
      .filter((token) => token.length > 2 && !/^\d+$/.test(token)),
  );

  if (!questionTokens.length || !userTokens.size) return 0;

  return questionTokens.filter((token) => userTokens.has(token)).length / questionTokens.length;
};

const extractFaqUsageFromChunk = (chunk = {}, userText = "") => {
  if (chunk.item_type === "faq" && chunk.question && chunk.answer) {
    return {
      question: cleanText(chunk.question, 500),
      answer: cleanText(chunk.answer, 2000),
      kb_uuid: chunk.kb_uuid || "",
      chunk_uuid: chunk.chunk_uuid || "",
      source_url: chunk.source_url || "",
      score: chunk.score,
    };
  }

  const content = cleanText(chunk.content || chunk.text || "", 4000);
  const entries = Array.from(
    content.matchAll(/(?:^|\s)Q:\s*([\s\S]*?)\s+A:\s*([\s\S]*?)(?=\s+Source:\s|\s+FAQ priority knowledge|\s+Q:\s|$)/gi),
  )
    .map((match) => ({
      question: cleanText(match[1] || "", 500),
      answer: cleanText(match[2] || "", 2000),
    }))
    .filter((entry) => entry.question && entry.answer);

  if (!entries.length) return null;

  const scoredEntries = entries
    .map((entry) => ({ ...entry, matchScore: faqQuestionScore(entry.question, userText) }))
    .sort((first, second) => second.matchScore - first.matchScore);
  const bestEntry = scoredEntries[0];
  if (!bestEntry || (entries.length > 1 && bestEntry.matchScore <= 0)) return null;

  return {
    question: bestEntry.question,
    answer: bestEntry.answer,
    kb_uuid: chunk.kb_uuid || "",
    chunk_uuid: chunk.chunk_uuid || "",
    source_url: chunk.source_url || "",
    score: chunk.score,
  };
};

const searchRedisKnowledgeVectors = async ({ session, query, limit = 5 }) => {
  const agent = session.runtime.agent || {};
  const companyUuid = String(session.companyUuid || "").trim();
  const knowledgeBaseUuids = sessionKnowledgeBaseIds(agent);

  if (!companyUuid || !knowledgeBaseUuids.length) {
    return [];
  }

  const queryVector = await createKnowledgeQueryEmbedding({
    agent,
    providerConfig: session.runtime.providerConfig || {},
    query,
  });
  const dimension = queryVector.length;
  const redis = getRedisClient();

  if (redis.status !== "ready") {
    await redis.connect();
  }

  const kbFilter = knowledgeBaseUuids.map(redisTagValue).join("|");
  const rawResult = await redis.call(
    "FT.SEARCH",
    `mcm_ai_kb_vectors_${dimension}`,
    `(@company_uuid:{${redisTagValue(companyUuid)}} @kb_uuid:{${kbFilter}})=>[KNN ${limit} @embedding $query_vector AS score]`,
    "PARAMS",
    "2",
    "query_vector",
    vectorBuffer(queryVector),
    "RETURN",
    "12",
    "chunk_uuid",
    "kb_uuid",
    "content",
    "source_type",
    "source_url",
    "item_type",
    "item_uuid",
    "item_label",
    "question",
    "answer",
    "content_hash",
    "score",
    "SORTBY",
    "score",
    "ASC",
    "DIALECT",
    "2",
  );
  const chunks = [];

  for (let index = 1; index < rawResult.length; index += 2) {
    const fields = rawResult[index + 1] || [];
    const row = {};

    for (let fieldIndex = 0; fieldIndex < fields.length; fieldIndex += 2) {
      row[String(fields[fieldIndex] || "")] = Buffer.isBuffer(fields[fieldIndex + 1])
        ? fields[fieldIndex + 1].toString("utf8")
        : String(fields[fieldIndex + 1] || "");
    }

    if (!row.chunk_uuid || !row.content) continue;

    chunks.push({
      chunk_uuid: row.chunk_uuid,
      kb_uuid: row.kb_uuid,
      content: row.content,
      source_type: row.source_type,
      source_url: row.source_url,
      item_type: row.item_type,
      item_uuid: row.item_uuid,
      item_label: row.item_label,
      question: row.question,
      answer: row.answer,
      content_hash: row.content_hash,
      score: Number(row.score || 0),
    });
  }

  return chunks;
};

const buildKnowledgeContext = async ({ session, query }) => {
  const agent = session.runtime.agent || {};
  if (!agentKnowledgeBaseEnabled(agent)) {
    return { context: "", chunks: [] };
  }

  const handoff = agentHandoff(agent);
  const callbackEnabled = Boolean(agentCallSchedule(agent).enabled);
  const nextStepInstruction = handoff.enabled && callbackEnabled
    ? "After that, briefly offer to connect the user to a human agent or schedule a callback."
    : handoff.enabled
      ? "After that, briefly offer to connect the user to a human agent."
      : callbackEnabled
        ? "After that, briefly offer to schedule a callback."
        : "Do not offer callback, handoff, scheduling, or support.";
  const noAnswerInstruction =
    `Do not answer from general knowledge. First, briefly explain what this agent can help with based only on its saved knowledge, company context, system prompt, summaries, FAQs, and configured service scope. Then say that the requested topic is not available in the saved knowledge. Keep it short and natural. Do not invent services, topics, policies, or facts. ${nextStepInstruction} Do not mention search, tools, documents, chunks, or internal systems.`;

  try {
    const chunks = await searchRedisKnowledgeVectors({ session, query, limit: 5 });
    if (!chunks.length) {
      return {
        context: `No matching knowledge base information was found for the latest user message. ${noAnswerInstruction}`,
        chunks: [],
      };
    }

    return {
      context: [
        `Relevant knowledge base context for the latest user message. Answer only from this context. Use FAQ entries first when they directly match the question. If no FAQ entry directly matches, use summary knowledge. If this context does not directly answer the latest user message, ${noAnswerInstruction}`,
        ...chunks.map(formatKnowledgeChunk),
      ].join("\n"),
      chunks,
    };
  } catch (error) {
    console.warn("MCM KB search failed:", error?.response?.data?.error?.message || error.message);
    return {
      context: `Knowledge base search is currently unavailable for the latest user message. ${noAnswerInstruction}`,
      chunks: [],
    };
  }
};

const streamAssistantReply = async ({ ws, session, systemContext = "", label = "chat", responseStartMs = 0 }) => {
  const assistantMessageId = randomUUID();
  await chargeAssistantReply(session, assistantMessageId);
  sendJson(ws, { type: "assistant_start", id: assistantMessageId });

  const providerConfig = session.runtime.providerConfig || {};
  const { systemText, messages } = buildLlmMessages({ session, systemContext });
  const promptEstimate = estimateTokens(messages.map((message) => message.content).join("\n"));
  const temperature = agentTemperature(session.runtime.agent || {});
  const stream =
    providerName(providerConfig) === "google"
      ? streamGoogleChat({ providerConfig, messages, systemText, temperature })
      : streamAzureChat({ providerConfig, messages, temperature });

  let assistantText = "";
  let usage = null;
  let responseTimeEvent = null;

  for await (const event of stream) {
    if (event.type === "usage") {
      usage = event;
      continue;
    }
    if (event.type !== "delta" || !event.text) continue;
    const deltaAtMs = Date.now();
    assistantText += event.text;
    sendJson(ws, { type: "assistant_delta", id: assistantMessageId, text: event.text });
    if (!responseTimeEvent && Number.isFinite(responseStartMs) && responseStartMs > 0) {
      responseTimeEvent = recordSessionEvent(session, {
        type: "usage",
        metricType: "response_time",
        label: assistantMessageId,
        duration: Math.max(0, deltaAtMs - responseStartMs),
        at: new Date(deltaAtMs).toISOString(),
      });
    }
  }

  const cleanAssistantText = cleanText(assistantText, 12000);
  if (!cleanAssistantText) {
    throw new Error("The model did not return a reply.");
  }

  session.history.push({ role: "assistant", content: cleanAssistantText });
  const completionTokens = usage?.completionTokens || estimateTokens(cleanAssistantText);
  const promptTokens = usage?.promptTokens || promptEstimate;
  const eventAt = nowIso();

  if (responseTimeEvent) await responseTimeEvent;
  await recordSessionEvent(session, {
    type: "message",
    role: "assistant",
    text: cleanAssistantText,
    itemId: assistantMessageId,
    at: eventAt,
  });
  await recordSessionEvent(session, {
    type: "usage",
    metricType: "token_usage",
    label: assistantMessageId,
    promptTokens,
    completionTokens,
    totalTokens: usage?.totalTokens || promptTokens + completionTokens,
    at: eventAt,
  });

  sendJson(ws, {
    type: "assistant_done",
    id: assistantMessageId,
    text: cleanAssistantText,
    label,
    usage: {
      promptTokens,
      completionTokens,
      totalTokens: usage?.totalTokens || promptTokens + completionTokens,
    },
  });
  resetIdleTimer(ws, session);

  return cleanAssistantText;
};

const startSession = async (ws, input = {}) => {
  const requestedAgentId = String(input.agentId || input.agent_id || input.agent_uuid || "").trim();
  const widgetKey = String(input.widgetKey || input.widget_key || "").trim();
  const companyUuid = String(input.company_uuid || input.companyUuid || "").trim();
  const parentOrigin = String(input.parentOrigin || input.parent_origin || "").trim();
  const ipAddress = normalizeIpAddress(input.ipAddress || input.ip_address || "");
  const countryCode = cleanText(input.countryCode || input.country_code || "", 10).toUpperCase();

  if (!requestedAgentId && !widgetKey) {
    sendJson(ws, publicError("Agent is missing. Please try again."));
    return null;
  }

  sendJson(ws, { type: "system_message", text: "Loading agent configuration..." });

  try {
    const runtime = await fetchRuntimeAgentData({
      agentId: requestedAgentId,
      companyUuid,
      widgetKey,
      parentOrigin: isWidgetOwnDomain(parentOrigin) ? "" : parentOrigin,
    });
    runtime.providerConfig = normalizeProviderConfig(runtime.providerConfig || {});
    const agent = runtime.agent || {};
    const agentId = String(agent.agent_uuid || agent.uuid || requestedAgentId || "").trim();
    const agentName = String(agent.agentName || agent.name || "").trim();
    const sessionId = String(input.sessionId || input.session_id || randomUUID());
    const room = `chat-${agent.agent_uuid || agent.uuid || agentId}-${Date.now()}`;
    const session = {
      id: sessionId,
      agentId,
      agentName,
      companyUuid: runtime.company?.uuid || companyUuid,
      runtime,
      history: [],
      busy: false,
      startDataCollectionPending: false,
      privateSessionContexts: new Map(),
      parentOrigin,
      ipAddress,
      countryCode,
      collectedData: {},
      handoff: null,
      handoffUnavailable: false,
      pendingCallbackOffer: null,
      callbackScheduled: null,
    };

    const currentSession = sessions.get(ws);
    if (currentSession) {
      clearSessionTimers(currentSession);
      closeHandoffSocket(currentSession);
    }
    sessions.set(ws, session);
    await recordSessionEvent(session, {
      type: "session_start",
      room,
      sentimentEnabled: agent.sentimentEnabled !== false,
      dataCollection: agentDataCollection(agent),
      at: nowIso(),
    });

    sendJson(ws, {
      type: "session",
      sessionId,
      room,
      agent: {
        id: agent.agent_uuid || agent.uuid || agentId,
        name: agent.agentName || "Chat Agent",
        llm: {
          provider: providerName(runtime.providerConfig || {}),
          model: activeModel(runtime.providerConfig || {}),
        },
      },
    });
    sendJson(ws, {
      type: "ready",
      sessionId,
      agent: {
        id: agent.agent_uuid || agent.uuid || agentId,
        name: agent.agentName || "",
      },
    });

    const startForm = agentDataCollection(agent).enabled ? dataCollectionFormForAgent(agent, { startConversation: true }) : null;
    if (startForm) {
      session.startDataCollectionPending = true;
      sendJson(ws, { type: "data_collection_form", form: startForm });
      return session;
    }

    const firstMessage = cleanText(agent.firstMessage || "", 2000);
    if (firstMessage) {
      await sendAssistantMessage({ ws, session, text: firstMessage });
    }
    startSessionTimers(ws, session);

    return session;
  } catch (error) {
    console.error("Failed to start MCM chat session:", error.message);
    sendJson(ws, publicError(error.publicMessage));
    return null;
  }
};

const handleDataCollectionSubmit = async ({ ws, session, payload }) => {
  const agent = session.runtime.agent || {};
  const values = payload.values && typeof payload.values === "object" ? payload.values : {};
  const consentAccepted = payload.consentAccepted === true;
  const collection = agentDataCollection(agent);
  const fields = cleanDataCollectionFields(agent);
  const savedDetails = formValuesContext({ fields, values });
  session.collectedData = { ...(session.collectedData || {}), ...values };

  for (const field of fields) {
    const value = cleanText(values[field.key] || "", 12000);
    if (!value) continue;
    await recordSessionEvent(session, {
      type: "data_collection",
      fieldKey: field.key,
      label: field.label,
      fieldType: field.type,
      required: field.required,
      value,
      confidence: 1,
      notes: "Submitted from chat form.",
      at: nowIso(),
    });
  }

  if (collection.contactPostEnabled) {
    session.collectedData.consentAccepted = consentAccepted;
    await recordSessionEvent(session, {
      type: "data_collection",
      fieldKey: "consent_to_save_data",
      label: "Consent to save data",
      fieldType: "checkbox",
      required: false,
      value: consentAccepted ? "accepted" : "declined",
      confidence: 1,
      notes: "Submitted from chat form.",
      at: nowIso(),
    });
  }

  if (collection.contactPostEnabled && consentAccepted) {
    const fullName = cleanText(values.name || "", 240);
    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const firstName = cleanText(values.first_name || nameParts[0] || "", 120);
    const lastName = cleanText(values.last_name || nameParts.slice(1).join(" ") || "", 120);

    try {
      await axios.post(
        `${apiBaseUrl}/api/ai/schedule/callback`,
        {
          call_uuid: session.id,
          company_uuid: session.companyUuid,
          first_name: firstName,
          last_name: lastName,
          phone: cleanText(values.phone || values.phone_number || "", 120),
          email: cleanText(values.email || "", 240),
          dob: cleanText(values.dob || values.date_of_birth || "", 80),
          address: cleanText(values.address || "", 1000),
        },
        {
          timeout: 5000,
          headers: {
            authorization: `Bearer ${privateToken}`,
            "content-type": "application/json",
          },
        },
      );
    } catch (error) {
      console.warn("Failed to post MCM chat contact data:", error?.response?.data?.error?.message || error.message);
    }
  }

  if (savedDetails) {
    session.privateSessionContexts.set(
      "data_collection",
      privateSavedDetailsContext({ title: "Saved user details from the data collection form", details: savedDetails }),
    );
  }

  const isStartConversation = session.startDataCollectionPending && payload.startConversation === true;
  if (isStartConversation) session.startDataCollectionPending = false;

  sendJson(ws, { type: "form_saved", formType: "data_collection" });

  if (isStartConversation) {
    const firstMessage = cleanText(agent.firstMessage || "", 2000);
    if (firstMessage) {
      await sendAssistantMessage({ ws, session, text: firstMessage });
    }
    startSessionTimers(ws, session);
    return;
  }

  await streamAssistantReply({
    ws,
    session,
    label: "chat_form_followup",
    systemContext: [
      privateSessionContext(session),
      "Internal event: the user has just submitted and saved the data collection form.",
      "Saved details:",
      savedDetails || "Details were saved.",
      "Do not repeat or display the saved details back to the user.",
      "Respond naturally to the user based on the conversation so far.",
      "Do not ask again for the saved fields.",
      "Keep the response short and clear.",
    ].join("\n"),
  });
};

const handleCallbackSubmit = async ({ ws, session, payload }) => {
  if (session.callbackScheduled) {
    await sendAssistantMessage({ ws, session, text: callbackScheduledText(session.callbackScheduled) });
    await closeChatSession({ ws, session, reason: "Callback already scheduled" });
    return;
  }

  const agent = session.runtime.agent || {};
  const values = payload.values && typeof payload.values === "object" ? payload.values : {};
  const schedule = agentCallSchedule(agent);
  const callbackDate = cleanText(values.date || "", 40);
  const callbackTime = cleanText(values.time || "", 40);
  const callbackTimezone = cleanText(values.timezone || schedule.timezone || "", 80);

  if (isPastDateTime(callbackDate, callbackTime, callbackTimezone || schedule.timezone || "UTC")) {
    await sendAssistantMessage({ ws, session, text: "Please choose a future date and time for the callback." });
    const form = callbackFormForAgent(agent, { ...(session.collectedData || {}), ...values });
    if (form) sendJson(ws, { type: "callback_form", form });
    return;
  }

  session.collectedData = { ...(session.collectedData || {}), ...values };
  const callback = {
    id: randomUUID(),
    name: cleanText(values.name || "", 160),
    contact: cleanText(values.phone_number || values.phone || values.contact || "", 240),
    timezone: callbackTimezone,
    date: callbackDate,
    time: callbackTime,
    reason: cleanText(values.reason || "", 1000),
    status: "scheduled",
  };
  const callbackTimeValue = callback.time.length === 5 ? `${callback.time}:00` : callback.time;
  const callbackDateTime = callback.date && callbackTimeValue ? `${callback.date} ${callbackTimeValue}` : "";
  callback.scheduledFor = callbackDateTime;
  const callbackDetails = [
    callback.name ? `Name: ${callback.name}` : "",
    callback.contact ? `Phone number: ${callback.contact}` : "",
    callback.timezone ? `Time zone: ${callback.timezone}` : "",
    callback.date ? `Preferred date: ${callback.date}` : "",
    callback.time ? `Preferred time: ${callback.time}` : "",
    callback.reason ? `Reason: ${callback.reason}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (callbackDetails) {
    session.privateSessionContexts.set(
      "callback",
      privateSavedDetailsContext({ title: "Saved callback request details", details: callbackDetails }),
    );
  }

  await axios.post(
    `${apiBaseUrl}/api/ai/schedule/callback`,
    {
      company_uuid: session.companyUuid,
      agentId: session.agentId,
      sessionId: session.id,
      name: callback.name,
      phone: callback.contact,
      datetime: callbackDateTime,
      timezone: callback.timezone,
      type: "callback",
      description: callback.reason,
    },
    {
      timeout: 5000,
      headers: {
        authorization: `Bearer ${privateToken}`,
        "content-type": "application/json",
      },
    },
  );

  await recordSessionEvent(session, {
    type: "scheduled_callback",
    callback,
    at: nowIso(),
  });
  session.callbackScheduled = callback;

  sendJson(ws, { type: "form_saved", formType: "callback", callback });
  await sendAssistantMessage({ ws, session, text: callbackScheduledText(callback) });
  await closeChatSession({ ws, session, reason: "Callback scheduled" });
};

const handleUserMessage = async (ws, text) => {
  const userText = cleanText(text || "", MAX_USER_MESSAGE_LENGTH);
  if (!userText) return;

  const session = sessions.get(ws);
  if (!session) {
    sendJson(ws, publicError("Chat session is not ready. Please try again."));
    return;
  }
  if (session.busy) {
    sendJson(ws, { type: "status", message: "Please wait for the current reply to finish." });
    return;
  }

  resetIdleTimer(ws, session);
  session.busy = true;
  const userMessageAtMs = Date.now();
  const userMessageAt = new Date(userMessageAtMs).toISOString();
  session.history.push({ role: "user", content: userText });
  await recordSessionEvent(session, {
    type: "message",
    role: "user",
    text: userText,
    at: userMessageAt,
  });
  sendJson(ws, { type: "user_message", text: userText, at: userMessageAt });

  try {
    if (session.handoff?.active) {
      const handoffResult = await sendHandoffVisitorMessage({ session, text: userText });
      if (handoffResult === "pending") {
        sendSystemMessage({ ws, text: "A support agent has been requested. Please wait while we connect you." });
      }
      if (handoffResult === false) {
        sendSystemMessage({ ws, text: "Support handoff is not connected right now." });
      }
      return;
    }

    if (session.pendingCallbackOffer) {
      session.pendingCallbackOffer = null;
      if (session.callbackScheduled) {
        await sendAssistantMessage({ ws, session, text: callbackScheduledText(session.callbackScheduled), responseStartMs: userMessageAtMs });
        await closeChatSession({ ws, session, reason: "Callback already scheduled" });
        return;
      }
      const form = callbackFormForAgent(session.runtime.agent || {}, session.collectedData || {});
      if (form && isCallbackOfferApproval(userText)) {
        await sendAssistantMessage({ ws, session, text: "Sure, please enter the callback details below.", responseStartMs: userMessageAtMs });
        sendJson(ws, { type: "callback_form", form });
        return;
      }
    }

    const classified = await classifyChatFormIntent({ session, userText });

    if (classified.intent.action === "open_callback_form") {
      if (session.callbackScheduled) {
        await sendAssistantMessage({ ws, session, text: callbackScheduledText(session.callbackScheduled), responseStartMs: userMessageAtMs });
        await closeChatSession({ ws, session, reason: "Callback already scheduled" });
        return;
      }
      const form = callbackFormForAgent(session.runtime.agent || {}, session.collectedData || {});
      if (form) {
        await sendAssistantMessage({
          ws,
          session,
          text: classified.intent.message || "Sure, please enter the callback details below.",
          responseStartMs: userMessageAtMs,
        });
        sendJson(ws, { type: "callback_form", form });
        return;
      }
    }

    if (classified.intent.action === "open_data_collection_form") {
      const form = dataCollectionFormForAgent(session.runtime.agent || {});
      if (form) {
        await sendAssistantMessage({
          ws,
          session,
          text: classified.intent.message || "Please fill in the details below.",
          responseStartMs: userMessageAtMs,
        });
        sendJson(ws, { type: "data_collection_form", form });
        return;
      }
    }

    if (classified.intent.action === "open_handoff") {
      if (session.handoffUnavailable) {
        await handleHandoffUnavailable({ ws, session });
        return;
      }

      await sendAssistantMessage({
        ws,
        session,
        text: "Sure, I'll connect you to a support agent now.",
        responseStartMs: userMessageAtMs,
      });
      await startHandoff({ ws, session, userText });
      return;
    }

    const knowledge = await buildKnowledgeContext({ session, query: userText });
    if (knowledge.chunks.length) {
      const topScore = Number(knowledge.chunks[0]?.score);
      if (Number.isFinite(topScore)) {
        await recordSessionEvent(session, {
          type: "confidence",
          confidence: Math.max(0, Math.min(100, (1 - topScore) * 100)),
          vectorScore: topScore,
          source: "redis-vector",
          at: nowIso(),
        });
      }
      const faqUsage = knowledge.chunks
        .map((chunk) => extractFaqUsageFromChunk(chunk, userText))
        .find(Boolean);
      if (faqUsage) {
        await recordSessionEvent(session, {
          type: "faq_usage",
          ...faqUsage,
          at: nowIso(),
        });
      }
      sendJson(ws, { type: "tool_result", tool: "search_knowledge_base", matchCount: knowledge.chunks.length });
    }

    await streamAssistantReply({
      ws,
      session,
      systemContext: [
        privateSessionContext(session),
        knowledge.context,
      ]
        .filter(Boolean)
        .join("\n\n"),
      responseStartMs: userMessageAtMs,
    });
  } catch (error) {
    console.error("MCM chat response failed:", error.message);
    sendJson(ws, publicError(error.publicMessage));
  } finally {
    session.busy = false;
  }
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      service: "mcm-chat-agent",
      startedAt,
      mcmApiConfigured: Boolean(apiBaseUrl),
      privateAuthConfigured: Boolean(privateToken),
    }));
    return;
  }

  if (url.pathname === "/api/embed/session") {
    embedSession(req, res);
    return;
  }

  if (url.pathname.startsWith("/embed/")) {
    sendStaticFile(res, url.pathname);
    return;
  }

  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not_found" }));
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/chat/ws") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

wss.on("connection", async (ws, req) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const initial = Object.fromEntries(url.searchParams.entries());
  const pending = initial.token ? pendingEmbedSessions.get(initial.token) : null;
  if (pending) {
    pendingEmbedSessions.delete(initial.token);
    Object.assign(initial, pending);
  }

  sendJson(ws, { type: "system_message", text: "Connected to MCM chat agent." });

  if (initial.agentId || initial.agent_id || initial.agent_uuid || initial.widgetKey || initial.widget_key) {
    await startSession(ws, initial);
  }

  ws.on("message", async (raw) => {
    const message = parseJson(raw);

    if (!message) {
      sendJson(ws, publicError("Invalid chat message."));
      return;
    }

    const session = sessions.get(ws);

    if (message.type === "start") {
      await startSession(ws, message);
      return;
    }

    if (message.type === "end") {
      if (session) {
        await closeChatSession({ ws, session, reason: "Chat ended" });
      } else {
        ws.close(1000, "Chat ended");
      }
      return;
    }

    if (!session) {
      sendJson(ws, publicError("Chat session is not ready. Please try again."));
      return;
    }

    if (message.type === "form_cancel") {
      resetIdleTimer(ws, session);
      await sendAssistantMessage({ ws, session, text: "No problem." });
      sendJson(ws, { type: "form_canceled", formType: cleanText(message.formType || "", 80) });
      return;
    }

    if (message.type === "data_collection_submit") {
      if (session.busy) {
        sendJson(ws, { type: "status", message: "Please wait for the current reply to finish." });
        return;
      }
      resetIdleTimer(ws, session);
      session.busy = true;
      try {
        await handleDataCollectionSubmit({ ws, session, payload: message });
      } catch (error) {
        console.error("MCM data collection submit failed:", error.message);
        await sendAssistantMessage({ ws, session, text: "Thanks, I saved those details. The team can use them to follow up with you." });
      } finally {
        session.busy = false;
      }
      return;
    }

    if (message.type === "callback_submit") {
      if (session.busy) {
        sendJson(ws, { type: "status", message: "Please wait for the current reply to finish." });
        return;
      }
      resetIdleTimer(ws, session);
      session.busy = true;
      try {
        await handleCallbackSubmit({ ws, session, payload: message });
      } catch (error) {
        console.error("MCM callback submit failed:", error.message);
        await sendAssistantMessage({ ws, session, text: "I could not schedule the callback right now. Please try again." });
      } finally {
        session.busy = false;
      }
      return;
    }

    if (message.type === "message") {
      await handleUserMessage(ws, message.text || message.message);
      return;
    }

    sendJson(ws, { type: "ack", received: message.type || "unknown" });
  });

  ws.on("close", async () => {
    const session = sessions.get(ws);
    clearSessionTimers(session);
    try {
      await recordSessionEvent(session, {
        type: "session_end",
        at: nowIso(),
      });
      await endAcceptedHandoff(session);
    } catch (error) {
      console.warn("MCM chat close cleanup failed:", error.message);
    } finally {
      closeHandoffSocket(session);
      sessions.delete(ws);
    }
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`MCM chat agent listening on 127.0.0.1:${port}`);
});
