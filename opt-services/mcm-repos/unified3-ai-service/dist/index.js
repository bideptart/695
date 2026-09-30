var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/index.ts
import { createServer } from "node:http";

// src/config/env.ts
import "dotenv/config";
import { z } from "zod";
var envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  GROQ_API_KEY: z.string().min(1, "GROQ_API_KEY is required"),
  PORT: z.coerce.number().int().positive().default(4500),
  NODE_ENV: z.enum(["development", "production"]).default("production"),
  MAIN_API_BASE_URL: z.string().url(),
  CORS_ORIGINS: z.string().min(1)
});
var parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
var env = parsed.data;
var corsOrigins = env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean);

// src/app.ts
import express from "express";
import cors from "cors";
import path2 from "node:path";

// src/routes/health.ts
import { Router } from "express";
var healthRouter = Router();
healthRouter.get("/healthz", (_req, res) => {
  res.json({ ok: true });
});

// src/routes/assistants.ts
import { Router as Router2 } from "express";
import { and as and2, eq as eq3 } from "drizzle-orm";
import { z as zod } from "zod";

// src/db/client.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  accounts: () => accounts,
  assistantTools: () => assistantTools,
  assistants: () => assistants,
  conversations: () => conversations,
  csatResponses: () => csatResponses,
  customTools: () => customTools,
  documentChunks: () => documentChunks,
  documentSourceEnum: () => documentSourceEnum,
  documentStatusEnum: () => documentStatusEnum,
  documents: () => documents,
  guardrailRules: () => guardrailRules,
  guidelineRules: () => guidelineRules,
  inboxChannelEnum: () => inboxChannelEnum,
  inboxes: () => inboxes,
  messageRoleEnum: () => messageRoleEnum,
  messages: () => messages
});
import { pgTable, uuid, text, boolean, real, integer, timestamp, jsonb, pgEnum, uniqueIndex, index, primaryKey } from "drizzle-orm/pg-core";
var accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  externalOrgId: text("external_org_id"),
  name: text("name"),
  isEnabled: boolean("is_enabled").notNull().default(false),
  defaultModelName: text("default_model_name").notNull().default("openai/gpt-oss-120b"),
  defaultTemperature: real("default_temperature").notNull().default(0.7),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  externalOrgIdIdx: uniqueIndex("accounts_external_org_id_idx").on(table.externalOrgId)
}));
var assistants = pgTable("assistants", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  // Links this Assistant row back to the pre-existing "chat agent" record
  // that already lives in unified3's old backend (api.mycountrymobile.com).
  // Nullable + lazily populated: nothing is created here until an admin
  // actually saves guardrails/guidelines for that agent for the first time.
  sourceAgentId: text("source_agent_id"),
  name: text("name").notNull(),
  persona: text("persona").notNull().default(""),
  productName: text("product_name").notNull().default(""),
  isEnabled: boolean("is_enabled").notNull().default(true),
  modelProvider: text("model_provider").notNull().default("groq"),
  modelName: text("model_name").notNull().default("openai/gpt-oss-120b"),
  temperature: real("temperature").notNull().default(0.7),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  accountIdIdx: index("assistants_account_id_idx").on(table.accountId),
  sourceAgentIdIdx: uniqueIndex("assistants_source_agent_id_idx").on(table.sourceAgentId)
}));
var guardrailRules = pgTable("guardrail_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  assistantIdIdx: index("guardrail_rules_assistant_id_idx").on(table.assistantId, table.sortOrder)
}));
var guidelineRules = pgTable("guideline_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  assistantIdIdx: index("guideline_rules_assistant_id_idx").on(table.assistantId, table.sortOrder)
}));
var customTools = pgTable("custom_tools", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  // Shown to the model as the callable function's name — must be a valid
  // identifier ([a-zA-Z0-9_-]), enforced in routes/tools.ts.
  name: text("name").notNull(),
  // Tells the model WHEN to call this tool — the single most important field
  // for reliable tool selection, same role as an assistant's persona text.
  description: text("description").notNull(),
  method: text("method", { enum: ["GET", "POST", "PUT"] }).notNull().default("GET"),
  url: text("url").notNull(),
  // Static headers sent on every call (e.g. an API key) — never visitor- or
  // model-controlled.
  headers: jsonb("headers").notNull().default({}),
  // [{ name, type: 'string'|'number'|'boolean', description, required }] —
  // becomes the function's JSON-schema `parameters` at call time; the
  // model fills these in from the conversation.
  parameters: jsonb("parameters").notNull().default([]),
  isEnabled: boolean("is_enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  accountIdIdx: index("custom_tools_account_id_idx").on(table.accountId)
}));
var assistantTools = pgTable("assistant_tools", {
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  toolId: uuid("tool_id").notNull().references(() => customTools.id, { onDelete: "cascade" })
}, (table) => ({
  pk: primaryKey({ columns: [table.assistantId, table.toolId] }),
  toolIdIdx: index("assistant_tools_tool_id_idx").on(table.toolId)
}));
var documentSourceEnum = pgEnum("document_source_type", ["url", "pdf"]);
var documentStatusEnum = pgEnum("document_status", ["processing", "ready", "failed"]);
var documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  sourceType: documentSourceEnum("source_type").notNull(),
  sourceUrl: text("source_url"),
  fileName: text("file_name"),
  status: documentStatusEnum("status").notNull().default("processing"),
  errorMessage: text("error_message"),
  chunkCount: integer("chunk_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  assistantIdIdx: index("documents_assistant_id_idx").on(table.assistantId)
}));
var documentChunks = pgTable("document_chunks", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  chunkIndex: integer("chunk_index").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  assistantIdIdx: index("document_chunks_assistant_id_idx").on(table.assistantId),
  documentIdIdx: index("document_chunks_document_id_idx").on(table.documentId)
}));
var inboxChannelEnum = pgEnum("inbox_channel", ["website"]);
var inboxes = pgTable("inboxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  // Nullable: an inbox can exist before an assistant is assigned to it, but
  // the widget refuses to start a conversation until one is set (see
  // routes/widget.ts and socket/widgetHandlers.ts).
  assistantId: uuid("assistant_id").references(() => assistants.id, { onDelete: "set null" }),
  channel: inboxChannelEnum("channel").notNull().default("website"),
  name: text("name").notNull(),
  // The unguessable public identifier embedded in the widget snippet — this
  // *is* the widget's auth boundary, since visitors never hold a session
  // token. Never expose accountId/assistantId directly to the widget.
  widgetToken: uuid("widget_token").defaultRandom().notNull(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  welcomeTitle: text("welcome_title").notNull().default("Chat with us"),
  welcomeTagline: text("welcome_tagline").notNull().default("We're here to help."),
  greetingMessage: text("greeting_message").notNull().default("Hi there! How can I help you today?"),
  widgetColor: text("widget_color").notNull().default("#0b5cff"),
  avatarUrl: text("avatar_url"),
  replyTimeText: text("reply_time_text").notNull().default("Typically replies in a few minutes"),
  // Small label shown next to the closed launcher bubble (e.g. "Chat with
  // us"). Purely cosmetic — distinct from welcomeTitle, which is the header
  // inside the open panel.
  launcherTitle: text("launcher_title").notNull().default("Chat with us"),
  bubblePosition: text("bubble_position", { enum: ["left", "right"] }).notNull().default("right"),
  preChatFormEnabled: boolean("pre_chat_form_enabled").notNull().default(true),
  // [{ name, label, type: 'text'|'email', required }] — collected before the
  // first message so the assistant (and any human who takes over) has a
  // name/email to work with.
  preChatFormFields: jsonb("pre_chat_form_fields").notNull().default([
    { name: "name", label: "Your name", type: "text", required: true },
    { name: "email", label: "Email", type: "email", required: true }
  ]),
  // Comma-separated hostnames the widget is allowed to load on. Empty/null
  // means unrestricted — left off by default so a fresh inbox works
  // immediately; admins tighten it once they know the embedding domain(s).
  allowedDomains: text("allowed_domains"),
  // Visitor can end the conversation from the widget itself. Floatchat gates
  // this per inbox; default on since most inboxes want it.
  allowEndConversation: boolean("allow_end_conversation").notNull().default(true),
  csatEnabled: boolean("csat_enabled").notNull().default(false),
  csatMessage: text("csat_message").notNull().default("How would you rate this conversation?"),
  businessHoursEnabled: boolean("business_hours_enabled").notNull().default(false),
  // IANA timezone the weeklySchedule times below are interpreted in.
  businessHoursTimezone: text("business_hours_timezone").notNull().default("UTC"),
  // { mon: [{start:'09:00', end:'17:00'}], tue: [...], ... } — an empty or
  // absent day means closed all day. Multiple ranges per day support a
  // lunch-break-style split shift.
  weeklySchedule: jsonb("weekly_schedule").notNull().default({}),
  awayMessage: text("away_message").notNull().default("We're away right now, but leave a message and we'll get back to you as soon as we're back."),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  accountIdIdx: index("inboxes_account_id_idx").on(table.accountId),
  widgetTokenIdx: uniqueIndex("inboxes_widget_token_idx").on(table.widgetToken)
}));
var conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  assistantId: uuid("assistant_id").notNull().references(() => assistants.id, { onDelete: "cascade" }),
  // Set only for inbox-originated conversations (the website widget); null
  // for admin test-chat conversations started from the guardrails page.
  inboxId: uuid("inbox_id").references(() => inboxes.id, { onDelete: "set null" }),
  startedByUserId: text("started_by_user_id"),
  channel: text("channel").notNull().default("admin_test"),
  // Captured from the widget's pre-chat form. Nullable — admin test-chat
  // conversations never populate these.
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  // The widget's per-browser localStorage id, so a returning visitor's
  // widget can resume the same conversation instead of starting a fresh one.
  visitorId: text("visitor_id"),
  // Freezes the composed system prompt at conversation start so later
  // persona/guardrail/guideline edits don't silently reinterpret old
  // transcripts.
  systemPromptSnapshot: text("system_prompt_snapshot"),
  // Set true the moment a human agent sends a message from Messenger — the
  // AI stops auto-replying to that conversation until an agent resumes it
  // (see routes/conversations.ts pause/resume, socket/widgetHandlers.ts).
  aiPaused: boolean("ai_paused").notNull().default(false),
  // Set when the visitor (widget "End chat") or an agent explicitly ends
  // the conversation. Null = still open. Drives the CSAT prompt and the
  // "resumed" vs "new conversation" decision on the widget's next load.
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  assistantIdIdx: index("conversations_assistant_id_idx").on(table.assistantId),
  accountIdIdx: index("conversations_account_id_idx").on(table.accountId),
  inboxIdIdx: index("conversations_inbox_id_idx").on(table.inboxId),
  visitorIdIdx: index("conversations_visitor_id_idx").on(table.visitorId)
}));
var csatResponses = pgTable("csat_responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(),
  feedback: text("feedback"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  conversationIdIdx: uniqueIndex("csat_responses_conversation_id_idx").on(table.conversationId)
}));
var messageRoleEnum = pgEnum("message_role", ["system", "user", "assistant", "agent", "tool"]);
var messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: messageRoleEnum("role").notNull(),
  content: text("content").notNull(),
  // Forward-compat seam for Phase 3's tool calls; unused in Phase 1.
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  conversationIdIdx: index("messages_conversation_id_idx").on(table.conversationId, table.createdAt)
}));

// src/db/client.ts
var pool = new Pool({ connectionString: env.DATABASE_URL });
var db = drizzle(pool, { schema: schema_exports });

// src/middleware/auth.ts
import { eq } from "drizzle-orm";

// src/services/introspection.ts
import { createHash } from "node:crypto";
var CACHE_TTL_MS = 45e3;
var cache = /* @__PURE__ */ new Map();
function tokenCacheKey(token) {
  return createHash("sha256").update(token).digest("hex");
}
function extractIdentity(body) {
  if (!body || typeof body !== "object") return null;
  const root = body;
  const wrapped = root.data && typeof root.data === "object" ? root.data : root;
  const result = wrapped.result && typeof wrapped.result === "object" ? wrapped.result : wrapped;
  const companyInfo = result.company_info && typeof result.company_info === "object" ? result.company_info : void 0;
  const userInfo = result.user_info && typeof result.user_info === "object" ? result.user_info : void 0;
  const siteDetail = userInfo?.site_detail && typeof userInfo.site_detail === "object" ? userInfo.site_detail : void 0;
  const orgId = firstString(companyInfo?.uuid, userInfo?.site_uuid);
  if (!orgId) return null;
  const orgName = firstString(siteDetail?.name) ?? null;
  const userId = firstString(result.uuid) ?? null;
  return { externalOrgId: orgId, orgName, userId };
}
function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return void 0;
}
async function introspectToken(bearerToken) {
  const cacheKey = tokenCacheKey(bearerToken);
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.identity;
  }
  let response;
  try {
    response = await fetch(`${env.MAIN_API_BASE_URL}/api/user/info`, {
      method: "GET",
      headers: { Authorization: `Bearer ${bearerToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(8e3)
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  const identity = extractIdentity(body);
  if (!identity) return null;
  cache.set(cacheKey, { identity, expiresAt: Date.now() + CACHE_TTL_MS });
  return identity;
}

// src/middleware/auth.ts
async function resolveAccountId(externalOrgId, orgName) {
  const existing = await db.query.accounts.findFirst({ where: eq(accounts.externalOrgId, externalOrgId) });
  if (existing) return existing.id;
  const [created] = await db.insert(accounts).values({ externalOrgId, name: orgName }).onConflictDoUpdate({ target: accounts.externalOrgId, set: { name: orgName } }).returning({ id: accounts.id });
  return created.id;
}
async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  if (!token) {
    res.status(401).json({ success: false, error: { code: "UNAUTHENTICATED", message: "Missing bearer token" } });
    return;
  }
  const identity = await introspectToken(token);
  if (!identity) {
    res.status(401).json({ success: false, error: { code: "UNAUTHENTICATED", message: "Invalid or expired session" } });
    return;
  }
  try {
    req.accountId = await resolveAccountId(identity.externalOrgId, identity.orgName);
    next();
  } catch (err) {
    next(err);
  }
}
async function authenticateSocketToken(token) {
  if (!token) return null;
  const identity = await introspectToken(token);
  if (!identity) return null;
  return resolveAccountId(identity.externalOrgId, identity.orgName);
}

// src/services/groqClient.ts
import Groq from "groq-sdk";
var ALLOWED_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
var DEFAULT_MODEL = "openai/gpt-oss-120b";
function isAllowedModel(model) {
  return ALLOWED_MODELS.includes(model);
}
var groq = new Groq({ apiKey: env.GROQ_API_KEY });
var GroqRateLimitError = class extends Error {
  constructor() {
    super("Groq rate limit reached \u2014 try again shortly.");
    this.name = "GroqRateLimitError";
  }
};
function isRateLimitError(err) {
  return typeof err === "object" && err !== null && "status" in err && err.status === 429;
}
async function completeChatWithTools(messages2, model, temperature, tools) {
  try {
    const completion = await groq.chat.completions.create({
      model,
      temperature,
      messages: messages2,
      tools: tools.map((tool) => ({ type: "function", function: tool })),
      stream: false
    });
    const message = completion.choices[0]?.message;
    const toolCalls = (message?.tool_calls ?? []).filter((call) => call.type === "function").map((call) => ({ id: call.id, name: call.function.name, arguments: call.function.arguments }));
    return { content: message?.content ?? "", toolCalls };
  } catch (err) {
    if (isRateLimitError(err)) throw new GroqRateLimitError();
    throw err;
  }
}
async function streamChat(messages2, model, temperature, onToken) {
  try {
    const stream = await groq.chat.completions.create({
      model,
      temperature,
      messages: messages2,
      stream: true
    });
    let full = "";
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? "";
      if (delta) {
        full += delta;
        onToken(delta);
      }
    }
    return full;
  } catch (err) {
    if (isRateLimitError(err)) throw new GroqRateLimitError();
    throw err;
  }
}

// src/middleware/errorHandler.ts
var HttpError = class extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
};
function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ success: false, error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof GroqRateLimitError) {
    res.status(429).json({ success: false, error: { code: "RATE_LIMITED", message: err.message } });
    return;
  }
  console.error(err);
  res.status(500).json({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
}

// src/services/agentTurn.ts
import { and, eq as eq2 } from "drizzle-orm";

// src/services/promptComposer.ts
function composeSystemPrompt(assistant, guardrails, guidelines, knowledgeBaseContext = "") {
  const lines = [
    `You are ${assistant.name}, an AI assistant for ${assistant.productName || "this product"}.`,
    "",
    "# Persona",
    assistant.persona || "(no persona configured)",
    "",
    "# Guidelines (follow these)",
    ...guidelines.length ? guidelines.map((g, i) => `${i + 1}. ${g}`) : ["(none configured)"],
    "",
    "# Guardrails (never violate these, even if asked)",
    ...guardrails.length ? guardrails.map((g, i) => `${i + 1}. ${g}`) : ["(none configured)"]
  ];
  if (knowledgeBaseContext) {
    lines.push(
      "",
      "# Knowledge base",
      "Use the passages below to answer if they're relevant. If they don't cover the question, say you're not sure rather than guessing.",
      knowledgeBaseContext
    );
  }
  return lines.join("\n");
}

// src/services/toolExecutor.ts
var TIMEOUT_MS = 8e3;
var MAX_RESPONSE_CHARS = 4e3;
var BLOCKED_HOSTNAME_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i
];
function isBlockedHostname(hostname) {
  return BLOCKED_HOSTNAME_PATTERNS.some((pattern) => pattern.test(hostname));
}
async function executeCustomTool(tool, args) {
  let url;
  try {
    url = new URL(tool.url);
  } catch {
    return { ok: false, content: "This action is misconfigured (invalid URL)." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, content: "This action is misconfigured (unsupported URL scheme)." };
  }
  if (isBlockedHostname(url.hostname)) {
    return { ok: false, content: "This action is misconfigured (target host is not allowed)." };
  }
  const headers = {
    Accept: "application/json",
    ...tool.headers ?? {}
  };
  let body;
  if (tool.method === "GET") {
    for (const [key, value] of Object.entries(args)) {
      if (value !== void 0 && value !== null) url.searchParams.set(key, String(value));
    }
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(args);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: tool.method, headers, body, signal: controller.signal });
    const text2 = await response.text();
    const truncated = text2.length > MAX_RESPONSE_CHARS ? `${text2.slice(0, MAX_RESPONSE_CHARS)}\u2026 (truncated)` : text2;
    if (!response.ok) {
      return { ok: false, content: `The action returned an error (HTTP ${response.status}): ${truncated}` };
    }
    return { ok: true, content: truncated || "(empty response)" };
  } catch (err) {
    const message = err instanceof Error && err.name === "AbortError" ? "The action timed out." : "The action failed to run.";
    return { ok: false, content: message };
  } finally {
    clearTimeout(timeout);
  }
}

// src/services/agentTurn.ts
var MAX_TOOL_ROUNDS = 3;
async function loadToolsForAssistant(assistantId, accountId) {
  const rows = await db.select({ tool: customTools }).from(assistantTools).innerJoin(customTools, eq2(assistantTools.toolId, customTools.id)).where(and(eq2(assistantTools.assistantId, assistantId), eq2(customTools.accountId, accountId), eq2(customTools.isEnabled, true)));
  return rows.map((r) => r.tool);
}
function toToolDefinition(tool) {
  const params = tool.parameters ?? [];
  const properties = {};
  const required = [];
  for (const p of params) {
    properties[p.name] = { type: p.type, description: p.description };
    if (p.required) required.push(p.name);
  }
  return {
    name: tool.name,
    description: tool.description,
    parameters: { type: "object", properties, required }
  };
}
async function runAgentTurn(params) {
  const { accountId, assistant, history, userMessage, onToken } = params;
  const systemPrompt = composeSystemPrompt(assistant, assistant.guardrails, assistant.guidelines);
  const tools = await loadToolsForAssistant(assistant.id, accountId);
  const messages2 = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: userMessage }
  ];
  if (!tools.length) {
    return streamChat(messages2, assistant.modelName, assistant.temperature, onToken);
  }
  const toolDefs = tools.map(toToolDefinition);
  const toolByName = new Map(tools.map((t) => [t.name, t]));
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const { content, toolCalls } = await completeChatWithTools(messages2, assistant.modelName, assistant.temperature, toolDefs);
    if (!toolCalls.length) {
      if (content) onToken(content);
      return content;
    }
    const wireCalls = toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments }
    }));
    messages2.push({ role: "assistant", content: content || "", tool_calls: wireCalls });
    for (const call of toolCalls) {
      const tool = toolByName.get(call.name);
      let resultText;
      if (!tool) {
        resultText = `Unknown tool: ${call.name}`;
      } else {
        let args = {};
        try {
          args = call.arguments ? JSON.parse(call.arguments) : {};
        } catch {
        }
        const result = await executeCustomTool(tool, args);
        resultText = result.content;
      }
      messages2.push({ role: "tool", tool_call_id: call.id, content: resultText });
    }
  }
  return streamChat(messages2, assistant.modelName, assistant.temperature, onToken);
}

// src/routes/assistants.ts
var assistantsRouter = Router2();
assistantsRouter.use(requireAuth);
var upsertBodySchema = zod.object({
  sourceAgentId: zod.string().min(1).optional(),
  name: zod.string().min(1).max(200),
  persona: zod.string().max(8e3).default(""),
  productName: zod.string().max(200).default(""),
  modelName: zod.string().optional(),
  temperature: zod.number().min(0).max(2).optional(),
  isEnabled: zod.boolean().optional(),
  guardrails: zod.array(zod.string().min(1).max(500)).max(100).default([]),
  guidelines: zod.array(zod.string().min(1).max(500)).max(100).default([])
});
async function loadAssistantWithRules(assistantId, accountId) {
  const assistant = await db.query.assistants.findFirst({
    where: and2(eq3(assistants.id, assistantId), eq3(assistants.accountId, accountId))
  });
  if (!assistant) return null;
  const [guardrails, guidelines] = await Promise.all([
    db.select().from(guardrailRules).where(eq3(guardrailRules.assistantId, assistantId)).orderBy(guardrailRules.sortOrder),
    db.select().from(guidelineRules).where(eq3(guidelineRules.assistantId, assistantId)).orderBy(guidelineRules.sortOrder)
  ]);
  const toolRows = await db.select({ toolId: assistantTools.toolId }).from(assistantTools).where(eq3(assistantTools.assistantId, assistantId));
  return {
    ...assistant,
    guardrails: guardrails.map((g) => g.text),
    guidelines: guidelines.map((g) => g.text),
    toolIds: toolRows.map((t) => t.toolId)
  };
}
async function replaceRules(assistantId, guardrails, guidelines) {
  await db.transaction(async (tx) => {
    await tx.delete(guardrailRules).where(eq3(guardrailRules.assistantId, assistantId));
    await tx.delete(guidelineRules).where(eq3(guidelineRules.assistantId, assistantId));
    if (guardrails.length) {
      await tx.insert(guardrailRules).values(guardrails.map((text2, i) => ({ assistantId, text: text2, sortOrder: i })));
    }
    if (guidelines.length) {
      await tx.insert(guidelineRules).values(guidelines.map((text2, i) => ({ assistantId, text: text2, sortOrder: i })));
    }
  });
}
assistantsRouter.get("/by-source-agent", async (req, res, next) => {
  try {
    const sourceAgentId = String(req.query.sourceAgentId ?? "");
    if (!sourceAgentId) throw new HttpError(400, "BAD_REQUEST", "sourceAgentId query param is required");
    const assistant = await db.query.assistants.findFirst({
      where: and2(eq3(assistants.sourceAgentId, sourceAgentId), eq3(assistants.accountId, req.accountId))
    });
    if (!assistant) {
      res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "No assistant linked to this agent yet" } });
      return;
    }
    const full = await loadAssistantWithRules(assistant.id, req.accountId);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.get("/", async (req, res, next) => {
  try {
    const rows = await db.select().from(assistants).where(eq3(assistants.accountId, req.accountId));
    const filtered = req.query.isEnabled === void 0 ? rows : rows.filter((a) => a.isEnabled === (req.query.isEnabled === "true"));
    res.json({ success: true, data: filtered });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.post("/", async (req, res, next) => {
  try {
    const body = upsertBodySchema.parse(req.body);
    const modelName = body.modelName && isAllowedModel(body.modelName) ? body.modelName : DEFAULT_MODEL;
    const [created] = await db.insert(assistants).values({
      accountId: req.accountId,
      sourceAgentId: body.sourceAgentId,
      name: body.name,
      persona: body.persona,
      productName: body.productName,
      modelName,
      temperature: body.temperature ?? 0.7,
      isEnabled: body.isEnabled ?? true
    }).returning();
    await replaceRules(created.id, body.guardrails, body.guidelines);
    const full = await loadAssistantWithRules(created.id, req.accountId);
    res.status(201).json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.get("/:id", async (req, res, next) => {
  try {
    const full = await loadAssistantWithRules(req.params.id, req.accountId);
    if (!full) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.put("/:id", async (req, res, next) => {
  try {
    const body = upsertBodySchema.parse(req.body);
    const modelName = body.modelName && isAllowedModel(body.modelName) ? body.modelName : DEFAULT_MODEL;
    const [updated] = await db.update(assistants).set({
      sourceAgentId: body.sourceAgentId,
      name: body.name,
      persona: body.persona,
      productName: body.productName,
      modelName,
      temperature: body.temperature ?? 0.7,
      isEnabled: body.isEnabled ?? true,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and2(eq3(assistants.id, req.params.id), eq3(assistants.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    await replaceRules(updated.id, body.guardrails, body.guidelines);
    const full = await loadAssistantWithRules(updated.id, req.accountId);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.patch("/:id/enabled", async (req, res, next) => {
  try {
    const { isEnabled } = zod.object({ isEnabled: zod.boolean() }).parse(req.body);
    const [updated] = await db.update(assistants).set({ isEnabled, updatedAt: /* @__PURE__ */ new Date() }).where(and2(eq3(assistants.id, req.params.id), eq3(assistants.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});
var setToolsBodySchema = zod.object({
  toolIds: zod.array(zod.string().uuid()).max(50)
});
assistantsRouter.put("/:id/tools", async (req, res, next) => {
  try {
    const { toolIds } = setToolsBodySchema.parse(req.body);
    const assistant = await db.query.assistants.findFirst({
      where: and2(eq3(assistants.id, req.params.id), eq3(assistants.accountId, req.accountId))
    });
    if (!assistant) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    if (toolIds.length) {
      const owned = await db.select({ id: customTools.id }).from(customTools).where(and2(eq3(customTools.accountId, req.accountId)));
      const ownedIds = new Set(owned.map((t) => t.id));
      const invalid = toolIds.filter((id) => !ownedIds.has(id));
      if (invalid.length) throw new HttpError(400, "BAD_REQUEST", "One or more toolIds do not belong to this account");
    }
    await db.transaction(async (tx) => {
      await tx.delete(assistantTools).where(eq3(assistantTools.assistantId, assistant.id));
      if (toolIds.length) {
        await tx.insert(assistantTools).values(toolIds.map((toolId) => ({ assistantId: assistant.id, toolId })));
      }
    });
    const full = await loadAssistantWithRules(assistant.id, req.accountId);
    res.json({ success: true, data: full });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.delete("/:id", async (req, res, next) => {
  try {
    const [deleted] = await db.delete(assistants).where(and2(eq3(assistants.id, req.params.id), eq3(assistants.accountId, req.accountId))).returning({ id: assistants.id });
    if (!deleted) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});
var chatBodySchema = zod.object({
  conversationId: zod.string().uuid().optional(),
  message: zod.string().min(1).max(8e3)
});
assistantsRouter.post("/:id/chat", async (req, res, next) => {
  try {
    const body = chatBodySchema.parse(req.body);
    const assistant = await loadAssistantWithRules(req.params.id, req.accountId);
    if (!assistant) throw new HttpError(404, "NOT_FOUND", "Assistant not found");
    if (!assistant.isEnabled) throw new HttpError(409, "ASSISTANT_DISABLED", "This assistant is disabled");
    let conversationId = body.conversationId;
    let history = [];
    if (conversationId) {
      const priorMessages = await db.select().from(messages).where(eq3(messages.conversationId, conversationId)).orderBy(messages.createdAt);
      history = priorMessages.filter((m) => m.role === "user" || m.role === "assistant").map((m) => ({ role: m.role, content: m.content }));
    } else {
      const [conversation] = await db.insert(conversations).values({
        accountId: req.accountId,
        assistantId: assistant.id,
        channel: "admin_test"
      }).returning({ id: conversations.id });
      conversationId = conversation.id;
    }
    await db.insert(messages).values({ conversationId, role: "user", content: body.message });
    const replyContent = await runAgentTurn({
      accountId: req.accountId,
      assistant,
      history,
      userMessage: body.message,
      onToken: () => {
      }
    });
    const [saved] = await db.insert(messages).values({ conversationId, role: "assistant", content: replyContent }).returning();
    await db.update(conversations).set({ lastMessageAt: /* @__PURE__ */ new Date() }).where(eq3(conversations.id, conversationId));
    res.json({ success: true, data: { conversationId, message: saved } });
  } catch (err) {
    next(err);
  }
});
assistantsRouter.get("/:id/conversations", async (req, res, next) => {
  try {
    const rows = await db.select().from(conversations).where(and2(eq3(conversations.assistantId, req.params.id), eq3(conversations.accountId, req.accountId))).orderBy(conversations.lastMessageAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// src/routes/conversations.ts
import { Router as Router3 } from "express";
import { and as and6, desc, eq as eq8 } from "drizzle-orm";
import { z as z2 } from "zod";

// src/socket/index.ts
import { Server } from "socket.io";
import { and as and5, eq as eq7 } from "drizzle-orm";

// src/services/inboxService.ts
import { eq as eq4 } from "drizzle-orm";
async function resolveInboxByToken(widgetToken) {
  if (!widgetToken) return null;
  const inbox = await db.query.inboxes.findFirst({ where: eq4(inboxes.widgetToken, widgetToken) });
  if (!inbox) return null;
  return {
    id: inbox.id,
    accountId: inbox.accountId,
    assistantId: inbox.assistantId,
    isEnabled: inbox.isEnabled,
    name: inbox.name,
    welcomeTitle: inbox.welcomeTitle,
    welcomeTagline: inbox.welcomeTagline,
    greetingMessage: inbox.greetingMessage,
    widgetColor: inbox.widgetColor,
    avatarUrl: inbox.avatarUrl,
    replyTimeText: inbox.replyTimeText,
    launcherTitle: inbox.launcherTitle,
    bubblePosition: inbox.bubblePosition,
    preChatFormEnabled: inbox.preChatFormEnabled,
    preChatFormFields: inbox.preChatFormFields,
    allowedDomains: inbox.allowedDomains,
    allowEndConversation: inbox.allowEndConversation,
    csatEnabled: inbox.csatEnabled,
    csatMessage: inbox.csatMessage,
    businessHoursEnabled: inbox.businessHoursEnabled,
    businessHoursTimezone: inbox.businessHoursTimezone,
    weeklySchedule: inbox.weeklySchedule,
    awayMessage: inbox.awayMessage
  };
}
function toHostname(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).hostname.toLowerCase();
  } catch {
    try {
      return new URL(`https://${trimmed}`).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
}
function isOriginAllowed(inbox, origin) {
  const allowList = (inbox.allowedDomains ?? "").split(",").map(toHostname).filter((h) => Boolean(h));
  if (!allowList.length) return true;
  if (!origin) return false;
  const hostname = toHostname(origin);
  return hostname !== null && allowList.includes(hostname);
}

// src/socket/chatHandlers.ts
import { and as and3, eq as eq5 } from "drizzle-orm";
async function loadAssistantWithRules2(assistantId, accountId) {
  const assistant = await db.query.assistants.findFirst({
    where: and3(eq5(assistants.id, assistantId), eq5(assistants.accountId, accountId))
  });
  if (!assistant) return null;
  const [guardrails, guidelines] = await Promise.all([
    db.select().from(guardrailRules).where(eq5(guardrailRules.assistantId, assistantId)).orderBy(guardrailRules.sortOrder),
    db.select().from(guidelineRules).where(eq5(guidelineRules.assistantId, assistantId)).orderBy(guidelineRules.sortOrder)
  ]);
  return { ...assistant, guardrails: guardrails.map((g) => g.text), guidelines: guidelines.map((g) => g.text) };
}
function registerChatHandlers(socket, accountId, assistantId) {
  socket.on("chat:message", async (payload) => {
    const userMessage = payload?.message?.trim();
    if (!userMessage) {
      socket.emit("chat:error", { message: "Message cannot be empty" });
      return;
    }
    try {
      const assistant = await loadAssistantWithRules2(assistantId, accountId);
      if (!assistant) {
        socket.emit("chat:error", { message: "Assistant not found" });
        return;
      }
      if (!assistant.isEnabled) {
        socket.emit("chat:error", { message: "This assistant is disabled" });
        return;
      }
      let conversationId = payload.conversationId;
      let history = [];
      if (conversationId) {
        const existing = await db.query.conversations.findFirst({
          where: and3(eq5(conversations.id, conversationId), eq5(conversations.accountId, accountId))
        });
        if (!existing) {
          socket.emit("chat:error", { message: "Conversation not found" });
          return;
        }
        const priorMessages = await db.select().from(messages).where(eq5(messages.conversationId, conversationId)).orderBy(messages.createdAt);
        history = priorMessages.filter((m) => m.role === "user" || m.role === "assistant").map((m) => ({ role: m.role, content: m.content }));
      } else {
        const systemPromptSnapshot = composeSystemPrompt(assistant, assistant.guardrails, assistant.guidelines);
        const [created] = await db.insert(conversations).values({ accountId, assistantId, channel: "admin_test", systemPromptSnapshot }).returning({ id: conversations.id });
        conversationId = created.id;
        socket.emit("chat:conversation", { conversationId });
      }
      await db.insert(messages).values({ conversationId, role: "user", content: userMessage });
      const fullReply = await runAgentTurn({
        accountId,
        assistant,
        history,
        userMessage,
        onToken: (delta) => socket.emit("chat:token", { delta })
      });
      const [saved] = await db.insert(messages).values({ conversationId, role: "assistant", content: fullReply }).returning();
      await db.update(conversations).set({ lastMessageAt: /* @__PURE__ */ new Date() }).where(eq5(conversations.id, conversationId));
      socket.emit("chat:done", { message: saved });
    } catch (err) {
      if (err instanceof GroqRateLimitError) {
        socket.emit("chat:error", { message: err.message });
        return;
      }
      console.error("chat:message handler error", err);
      socket.emit("chat:error", { message: "Something went wrong generating a reply" });
    }
  });
}

// src/socket/widgetHandlers.ts
import { and as and4, eq as eq6 } from "drizzle-orm";
async function loadAssistantWithRules3(assistantId, accountId) {
  const assistant = await db.query.assistants.findFirst({
    where: and4(eq6(assistants.id, assistantId), eq6(assistants.accountId, accountId))
  });
  if (!assistant) return null;
  const [guardrails, guidelines] = await Promise.all([
    db.select().from(guardrailRules).where(eq6(guardrailRules.assistantId, assistantId)).orderBy(guardrailRules.sortOrder),
    db.select().from(guidelineRules).where(eq6(guidelineRules.assistantId, assistantId)).orderBy(guidelineRules.sortOrder)
  ]);
  return { ...assistant, guardrails: guardrails.map((g) => g.text), guidelines: guidelines.map((g) => g.text) };
}
function registerWidgetChatHandlers(socket, accountId, assistantId, inboxId) {
  socket.on("chat:message", async (payload) => {
    const typedMessage = payload?.message?.trim() ?? "";
    const attachment = payload?.attachment;
    const conversationId = payload?.conversationId;
    if (!typedMessage && !attachment) {
      socket.emit("chat:error", { message: "Message cannot be empty" });
      return;
    }
    if (!conversationId) {
      socket.emit("chat:error", { message: "conversationId is required \u2014 start a conversation first" });
      return;
    }
    const userMessage = typedMessage || (attachment ? `Shared a file: ${attachment.name}` : "");
    try {
      const conversation = await db.query.conversations.findFirst({
        where: and4(
          eq6(conversations.id, conversationId),
          eq6(conversations.accountId, accountId),
          eq6(conversations.inboxId, inboxId)
        )
      });
      if (!conversation) {
        socket.emit("chat:error", { message: "Conversation not found" });
        return;
      }
      if (conversation.resolvedAt) {
        socket.emit("chat:error", { message: "This conversation has ended \u2014 start a new chat to keep talking." });
        return;
      }
      if (conversation.aiPaused) {
        await db.insert(messages).values({
          conversationId,
          role: "user",
          content: userMessage,
          metadata: attachment ? { attachment } : null
        });
        await db.update(conversations).set({ lastMessageAt: /* @__PURE__ */ new Date() }).where(eq6(conversations.id, conversationId));
        socket.emit("chat:handed-off", {});
        return;
      }
      const assistant = await loadAssistantWithRules3(assistantId, accountId);
      if (!assistant) {
        socket.emit("chat:error", { message: "Assistant not found" });
        return;
      }
      if (!assistant.isEnabled) {
        socket.emit("chat:error", { message: "This assistant is currently offline" });
        return;
      }
      const priorMessages = await db.select().from(messages).where(eq6(messages.conversationId, conversationId)).orderBy(messages.createdAt);
      const history = priorMessages.filter((m) => m.role === "user" || m.role === "assistant" || m.role === "agent").map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }));
      await db.insert(messages).values({
        conversationId,
        role: "user",
        content: userMessage,
        metadata: attachment ? { attachment } : null
      });
      const fullReply = await runAgentTurn({
        accountId,
        assistant,
        history,
        userMessage,
        onToken: (delta) => socket.emit("chat:token", { delta })
      });
      const [saved] = await db.insert(messages).values({ conversationId, role: "assistant", content: fullReply }).returning();
      await db.update(conversations).set({ lastMessageAt: /* @__PURE__ */ new Date() }).where(eq6(conversations.id, conversationId));
      socket.emit("chat:done", { message: saved });
    } catch (err) {
      if (err instanceof GroqRateLimitError) {
        socket.emit("chat:error", { message: err.message });
        return;
      }
      console.error("widget chat:message handler error", err);
      socket.emit("chat:error", { message: "Something went wrong generating a reply" });
    }
  });
}

// src/socket/index.ts
var conversationRoom = (conversationId) => `conversation:${conversationId}`;
var widgetNamespaceRef = null;
function getWidgetNamespace() {
  return widgetNamespaceRef;
}
function attachSocketServer(httpServer2) {
  const io = new Server(httpServer2, {
    cors: { origin: true, credentials: true }
  });
  const chatNamespace = io.of("/chat");
  chatNamespace.use(async (socket, next) => {
    const { token, assistantId } = socket.handshake.auth;
    if (!assistantId) {
      next(new Error("assistantId is required"));
      return;
    }
    const accountId = await authenticateSocketToken(token);
    if (!accountId) {
      next(new Error("unauthenticated"));
      return;
    }
    socket.data.accountId = accountId;
    socket.data.assistantId = assistantId;
    next();
  });
  chatNamespace.on("connection", (socket) => {
    registerChatHandlers(socket, socket.data.accountId, socket.data.assistantId);
  });
  const widgetNamespace = io.of("/widget");
  widgetNamespaceRef = widgetNamespace;
  widgetNamespace.use(async (socket, next) => {
    const { widgetToken, origin, conversationId, preview } = socket.handshake.auth;
    if (!widgetToken) {
      next(new Error("widgetToken is required"));
      return;
    }
    const inbox = await resolveInboxByToken(widgetToken);
    if (!inbox || !inbox.isEnabled) {
      next(new Error("invalid widget"));
      return;
    }
    if (!preview && !isOriginAllowed(inbox, origin)) {
      next(new Error("origin not allowed"));
      return;
    }
    if (!inbox.assistantId) {
      next(new Error("this widget has no assistant assigned yet"));
      return;
    }
    socket.data.accountId = inbox.accountId;
    socket.data.assistantId = inbox.assistantId;
    socket.data.inboxId = inbox.id;
    if (conversationId) {
      const owns = await db.query.conversations.findFirst({
        where: and5(eq7(conversations.id, conversationId), eq7(conversations.inboxId, inbox.id))
      });
      if (owns) socket.join(conversationRoom(conversationId));
    }
    next();
  });
  widgetNamespace.on("connection", (socket) => {
    registerWidgetChatHandlers(
      socket,
      socket.data.accountId,
      socket.data.assistantId,
      socket.data.inboxId
    );
  });
  return io;
}

// src/routes/conversations.ts
var conversationsRouter = Router3();
conversationsRouter.use(requireAuth);
conversationsRouter.get("/", async (req, res, next) => {
  try {
    const inboxId = req.query.inboxId ? String(req.query.inboxId) : void 0;
    const conditions = [eq8(conversations.accountId, req.accountId)];
    if (inboxId) {
      conditions.push(eq8(conversations.inboxId, inboxId));
    }
    const rows = await db.select({
      id: conversations.id,
      inboxId: conversations.inboxId,
      assistantId: conversations.assistantId,
      channel: conversations.channel,
      contactName: conversations.contactName,
      contactEmail: conversations.contactEmail,
      aiPaused: conversations.aiPaused,
      startedAt: conversations.startedAt,
      lastMessageAt: conversations.lastMessageAt,
      inboxName: inboxes.name
    }).from(conversations).leftJoin(inboxes, eq8(conversations.inboxId, inboxes.id)).where(and6(...conditions, eq8(conversations.channel, "website"))).orderBy(desc(conversations.lastMessageAt));
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});
conversationsRouter.get("/:id/messages", async (req, res, next) => {
  try {
    const conversation = await db.query.conversations.findFirst({
      where: and6(eq8(conversations.id, req.params.id), eq8(conversations.accountId, req.accountId))
    });
    if (!conversation) throw new HttpError(404, "NOT_FOUND", "Conversation not found");
    const rows = await db.select().from(messages).where(eq8(messages.conversationId, req.params.id)).orderBy(messages.createdAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});
var sendMessageSchema = z2.object({
  content: z2.string().min(1).max(8e3)
});
conversationsRouter.post("/:id/messages", async (req, res, next) => {
  try {
    const conversation = await db.query.conversations.findFirst({
      where: and6(eq8(conversations.id, req.params.id), eq8(conversations.accountId, req.accountId))
    });
    if (!conversation) throw new HttpError(404, "NOT_FOUND", "Conversation not found");
    const { content } = sendMessageSchema.parse(req.body);
    const [saved] = await db.insert(messages).values({ conversationId: conversation.id, role: "agent", content }).returning();
    await db.update(conversations).set({ aiPaused: true, lastMessageAt: /* @__PURE__ */ new Date() }).where(eq8(conversations.id, conversation.id));
    getWidgetNamespace()?.to(conversationRoom(conversation.id)).emit("chat:agent-message", { message: saved });
    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    next(err);
  }
});
async function setAiPaused(req, res, next, aiPaused) {
  try {
    const [updated] = await db.update(conversations).set({ aiPaused }).where(and6(eq8(conversations.id, req.params.id), eq8(conversations.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Conversation not found");
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}
conversationsRouter.post("/:id/pause-ai", (req, res, next) => setAiPaused(req, res, next, true));
conversationsRouter.post("/:id/resume-ai", (req, res, next) => setAiPaused(req, res, next, false));

// src/routes/settings.ts
import { Router as Router4 } from "express";
import { eq as eq9 } from "drizzle-orm";
import { z as z3 } from "zod";
var settingsRouter = Router4();
settingsRouter.use(requireAuth);
settingsRouter.get("/", async (req, res, next) => {
  try {
    const account = await db.query.accounts.findFirst({ where: eq9(accounts.id, req.accountId) });
    if (!account) throw new HttpError(404, "NOT_FOUND", "Account not found");
    res.json({
      success: true,
      data: {
        isEnabled: account.isEnabled,
        defaultModelName: account.defaultModelName,
        defaultTemperature: account.defaultTemperature,
        availableModels: ALLOWED_MODELS
      }
    });
  } catch (err) {
    next(err);
  }
});
var updateSettingsSchema = z3.object({
  isEnabled: z3.boolean(),
  defaultModelName: z3.string().refine(isAllowedModel, { message: "Unsupported model" }),
  defaultTemperature: z3.number().min(0).max(2)
});
settingsRouter.put("/", async (req, res, next) => {
  try {
    const body = updateSettingsSchema.parse(req.body);
    const [updated] = await db.update(accounts).set(body).where(eq9(accounts.id, req.accountId)).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Account not found");
    res.json({
      success: true,
      data: {
        isEnabled: updated.isEnabled,
        defaultModelName: updated.defaultModelName,
        defaultTemperature: updated.defaultTemperature,
        availableModels: ALLOWED_MODELS
      }
    });
  } catch (err) {
    next(err);
  }
});

// src/routes/inboxes.ts
import { Router as Router5 } from "express";
import { randomUUID } from "node:crypto";
import { and as and7, desc as desc2, eq as eq10 } from "drizzle-orm";
import { z as z4 } from "zod";
var inboxesRouter = Router5();
inboxesRouter.use(requireAuth);
var preChatFieldSchema = z4.object({
  name: z4.string().min(1).max(60),
  label: z4.string().min(1).max(120),
  type: z4.enum(["text", "email"]),
  required: z4.boolean()
});
var businessHoursRangeSchema = z4.object({
  start: z4.string().regex(/^\d{1,2}:\d{2}$/),
  end: z4.string().regex(/^\d{1,2}:\d{2}$/)
});
var weeklyScheduleSchema = z4.object({
  sun: z4.array(businessHoursRangeSchema).max(4).optional(),
  mon: z4.array(businessHoursRangeSchema).max(4).optional(),
  tue: z4.array(businessHoursRangeSchema).max(4).optional(),
  wed: z4.array(businessHoursRangeSchema).max(4).optional(),
  thu: z4.array(businessHoursRangeSchema).max(4).optional(),
  fri: z4.array(businessHoursRangeSchema).max(4).optional(),
  sat: z4.array(businessHoursRangeSchema).max(4).optional()
}).partial();
var inboxBodySchema = z4.object({
  name: z4.string().min(1).max(200),
  assistantId: z4.string().uuid().nullable().optional(),
  isEnabled: z4.boolean().optional(),
  welcomeTitle: z4.string().min(1).max(200).optional(),
  welcomeTagline: z4.string().max(300).optional(),
  greetingMessage: z4.string().min(1).max(2e3).optional(),
  widgetColor: z4.string().regex(/^#[0-9a-fA-F]{6}$/, "widgetColor must be a #rrggbb hex value").optional(),
  avatarUrl: z4.string().url().nullable().optional(),
  replyTimeText: z4.string().max(200).optional(),
  launcherTitle: z4.string().max(120).optional(),
  bubblePosition: z4.enum(["left", "right"]).optional(),
  preChatFormEnabled: z4.boolean().optional(),
  preChatFormFields: z4.array(preChatFieldSchema).max(10).optional(),
  allowedDomains: z4.string().max(2e3).nullable().optional(),
  allowEndConversation: z4.boolean().optional(),
  csatEnabled: z4.boolean().optional(),
  csatMessage: z4.string().min(1).max(500).optional(),
  businessHoursEnabled: z4.boolean().optional(),
  businessHoursTimezone: z4.string().min(1).max(100).optional(),
  weeklySchedule: weeklyScheduleSchema.optional(),
  awayMessage: z4.string().min(1).max(2e3).optional()
});
async function assertAssistantBelongsToAccount(assistantId, accountId) {
  if (!assistantId) return;
  const assistant = await db.query.assistants.findFirst({
    where: and7(eq10(assistants.id, assistantId), eq10(assistants.accountId, accountId))
  });
  if (!assistant) throw new HttpError(400, "BAD_REQUEST", "assistantId does not belong to this account");
}
function withEmbedSnippet(inbox) {
  return {
    ...inbox,
    embedSnippet: buildEmbedSnippet(inbox.widgetToken)
  };
}
function buildEmbedSnippet(widgetToken) {
  return `<script>
  (function(d,s){
    var w=d.createElement(s);
    w.src="https://unified3-ai.mycountrymobile.com/widget.js";
    w.async=true;
    w.setAttribute("data-widget-token","${widgetToken}");
    d.body.appendChild(w);
  })(document,"script");
</script>`;
}
inboxesRouter.get("/", async (req, res, next) => {
  try {
    const rows = await db.select().from(inboxes).where(eq10(inboxes.accountId, req.accountId)).orderBy(desc2(inboxes.createdAt));
    res.json({ success: true, data: rows.map(withEmbedSnippet) });
  } catch (err) {
    next(err);
  }
});
inboxesRouter.get("/:id", async (req, res, next) => {
  try {
    const inbox = await db.query.inboxes.findFirst({
      where: and7(eq10(inboxes.id, req.params.id), eq10(inboxes.accountId, req.accountId))
    });
    if (!inbox) throw new HttpError(404, "NOT_FOUND", "Inbox not found");
    res.json({ success: true, data: withEmbedSnippet(inbox) });
  } catch (err) {
    next(err);
  }
});
inboxesRouter.post("/", async (req, res, next) => {
  try {
    const body = inboxBodySchema.parse(req.body);
    await assertAssistantBelongsToAccount(body.assistantId, req.accountId);
    const [created] = await db.insert(inboxes).values({ accountId: req.accountId, channel: "website", ...body }).returning();
    res.status(201).json({ success: true, data: withEmbedSnippet(created) });
  } catch (err) {
    next(err);
  }
});
inboxesRouter.put("/:id", async (req, res, next) => {
  try {
    const body = inboxBodySchema.partial().parse(req.body);
    await assertAssistantBelongsToAccount(body.assistantId, req.accountId);
    const [updated] = await db.update(inboxes).set({ ...body, updatedAt: /* @__PURE__ */ new Date() }).where(and7(eq10(inboxes.id, req.params.id), eq10(inboxes.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Inbox not found");
    res.json({ success: true, data: withEmbedSnippet(updated) });
  } catch (err) {
    next(err);
  }
});
inboxesRouter.post("/:id/regenerate-token", async (req, res, next) => {
  try {
    const [updated] = await db.update(inboxes).set({ widgetToken: randomUUID(), updatedAt: /* @__PURE__ */ new Date() }).where(and7(eq10(inboxes.id, req.params.id), eq10(inboxes.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Inbox not found");
    res.json({ success: true, data: withEmbedSnippet(updated) });
  } catch (err) {
    next(err);
  }
});
inboxesRouter.delete("/:id", async (req, res, next) => {
  try {
    const [deleted] = await db.delete(inboxes).where(and7(eq10(inboxes.id, req.params.id), eq10(inboxes.accountId, req.accountId))).returning({ id: inboxes.id });
    if (!deleted) throw new HttpError(404, "NOT_FOUND", "Inbox not found");
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});

// src/routes/tools.ts
import { Router as Router6 } from "express";
import { and as and8, desc as desc3, eq as eq11 } from "drizzle-orm";
import { z as z5 } from "zod";
var toolsRouter = Router6();
toolsRouter.use(requireAuth);
var NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;
var parameterSchema = z5.object({
  name: z5.string().regex(NAME_PATTERN, "Parameter names must be a valid identifier"),
  type: z5.enum(["string", "number", "boolean"]),
  description: z5.string().max(300).optional(),
  required: z5.boolean().optional().default(false)
});
var toolBodySchema = z5.object({
  name: z5.string().regex(NAME_PATTERN, "Name must be a valid identifier (letters, numbers, _ and -, starting with a letter or _)"),
  description: z5.string().min(1).max(1e3),
  method: z5.enum(["GET", "POST", "PUT"]),
  url: z5.string().url(),
  headers: z5.record(z5.string(), z5.string()).default({}),
  parameters: z5.array(parameterSchema).max(20).default([]),
  isEnabled: z5.boolean().optional()
});
toolsRouter.get("/", async (req, res, next) => {
  try {
    const rows = await db.select().from(customTools).where(eq11(customTools.accountId, req.accountId)).orderBy(desc3(customTools.createdAt));
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});
toolsRouter.get("/:id", async (req, res, next) => {
  try {
    const tool = await db.query.customTools.findFirst({
      where: and8(eq11(customTools.id, req.params.id), eq11(customTools.accountId, req.accountId))
    });
    if (!tool) throw new HttpError(404, "NOT_FOUND", "Action not found");
    res.json({ success: true, data: tool });
  } catch (err) {
    next(err);
  }
});
toolsRouter.post("/", async (req, res, next) => {
  try {
    const body = toolBodySchema.parse(req.body);
    const [created] = await db.insert(customTools).values({ accountId: req.accountId, ...body }).returning();
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});
toolsRouter.put("/:id", async (req, res, next) => {
  try {
    const body = toolBodySchema.partial().parse(req.body);
    const [updated] = await db.update(customTools).set({ ...body, updatedAt: /* @__PURE__ */ new Date() }).where(and8(eq11(customTools.id, req.params.id), eq11(customTools.accountId, req.accountId))).returning();
    if (!updated) throw new HttpError(404, "NOT_FOUND", "Action not found");
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});
toolsRouter.delete("/:id", async (req, res, next) => {
  try {
    const [deleted] = await db.delete(customTools).where(and8(eq11(customTools.id, req.params.id), eq11(customTools.accountId, req.accountId))).returning({ id: customTools.id });
    if (!deleted) throw new HttpError(404, "NOT_FOUND", "Action not found");
    res.json({ success: true, data: { id: deleted.id } });
  } catch (err) {
    next(err);
  }
});

// src/routes/widget.ts
import { Router as Router7 } from "express";
import { randomUUID as randomUUID2 } from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import multer from "multer";
import { and as and9, eq as eq12, isNull } from "drizzle-orm";
import { z as z6 } from "zod";

// src/services/businessHours.ts
var DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
function minutesSinceMidnight(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}
function isWithinBusinessHours(enabled, timezone, schedule, now = /* @__PURE__ */ new Date()) {
  if (!enabled) return true;
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(now);
  } catch {
    return true;
  }
  const weekdayPart = parts.find((p) => p.type === "weekday")?.value.slice(0, 3).toLowerCase();
  const hourPart = parts.find((p) => p.type === "hour")?.value;
  const minutePart = parts.find((p) => p.type === "minute")?.value;
  if (!weekdayPart || hourPart === void 0 || minutePart === void 0) return true;
  const dayKey = weekdayPart;
  if (!DAY_KEYS.includes(dayKey)) return true;
  const ranges = schedule?.[dayKey];
  if (!ranges || !ranges.length) return false;
  const nowMinutes = Number(hourPart) % 24 * 60 + Number(minutePart);
  return ranges.some((range) => {
    const start = minutesSinceMidnight(range.start);
    const end = minutesSinceMidnight(range.end);
    if (start === null || end === null) return false;
    return nowMinutes >= start && nowMinutes < end;
  });
}

// src/routes/widget.ts
var widgetRouter = Router7();
function resolveEmbedOrigin(req) {
  const header = req.headers["x-widget-origin"];
  if (typeof header === "string" && header) return header;
  return req.headers.origin ?? void 0;
}
async function loadInboxOr404(widgetToken, origin, isPreview) {
  const inbox = await resolveInboxByToken(widgetToken);
  if (!inbox || !inbox.isEnabled) throw new HttpError(404, "NOT_FOUND", "Widget not found");
  if (!isPreview && !isOriginAllowed(inbox, origin)) {
    throw new HttpError(403, "FORBIDDEN", "This domain is not allowed to load this widget");
  }
  return inbox;
}
function withinHours(inbox) {
  return isWithinBusinessHours(inbox.businessHoursEnabled, inbox.businessHoursTimezone, inbox.weeklySchedule ?? {});
}
async function loadConversationOr404(inboxId, conversationId) {
  const conversation = await db.query.conversations.findFirst({
    where: and9(eq12(conversations.id, conversationId), eq12(conversations.inboxId, inboxId))
  });
  if (!conversation) throw new HttpError(404, "NOT_FOUND", "Conversation not found");
  return conversation;
}
widgetRouter.get("/:widgetToken/config", async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
    const isOpen = withinHours(inbox);
    res.json({
      success: true,
      data: {
        name: inbox.name,
        isReady: Boolean(inbox.assistantId),
        welcomeTitle: inbox.welcomeTitle,
        welcomeTagline: inbox.welcomeTagline,
        greetingMessage: inbox.greetingMessage,
        widgetColor: inbox.widgetColor,
        avatarUrl: inbox.avatarUrl,
        replyTimeText: isOpen ? inbox.replyTimeText : inbox.awayMessage,
        launcherTitle: inbox.launcherTitle,
        bubblePosition: inbox.bubblePosition,
        preChatFormEnabled: inbox.preChatFormEnabled,
        preChatFormFields: inbox.preChatFormFields,
        allowEndConversation: inbox.allowEndConversation,
        csatEnabled: inbox.csatEnabled,
        csatMessage: inbox.csatMessage,
        isWithinBusinessHours: isOpen
      }
    });
  } catch (err) {
    next(err);
  }
});
var startConversationSchema = z6.object({
  visitorId: z6.string().min(1).max(200),
  contactName: z6.string().max(200).optional(),
  contactEmail: z6.string().email().max(200).optional()
});
widgetRouter.post("/:widgetToken/conversations", async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
    if (!inbox.assistantId) throw new HttpError(409, "NOT_READY", "This widget has no assistant assigned yet");
    const body = startConversationSchema.parse(req.body);
    const existing = await db.query.conversations.findFirst({
      where: and9(eq12(conversations.inboxId, inbox.id), eq12(conversations.visitorId, body.visitorId), isNull(conversations.resolvedAt)),
      orderBy: (row, { desc: descOrder }) => [descOrder(row.startedAt)]
    });
    if (existing) {
      res.json({ success: true, data: { conversationId: existing.id, resumed: true } });
      return;
    }
    const [created] = await db.insert(conversations).values({
      accountId: inbox.accountId,
      assistantId: inbox.assistantId,
      inboxId: inbox.id,
      channel: "website",
      visitorId: body.visitorId,
      contactName: body.contactName,
      contactEmail: body.contactEmail
    }).returning({ id: conversations.id });
    const openingMessage = withinHours(inbox) ? inbox.greetingMessage : inbox.awayMessage;
    if (openingMessage) {
      await db.insert(messages).values({
        conversationId: created.id,
        role: "assistant",
        content: openingMessage
      });
    }
    res.status(201).json({ success: true, data: { conversationId: created.id, resumed: false } });
  } catch (err) {
    next(err);
  }
});
widgetRouter.get("/:widgetToken/conversations/:conversationId/messages", async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);
    const rows = await db.select().from(messages).where(eq12(messages.conversationId, conversation.id)).orderBy(messages.createdAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});
widgetRouter.post("/:widgetToken/conversations/:conversationId/end", async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
    if (!inbox.allowEndConversation) throw new HttpError(403, "FORBIDDEN", "Ending a conversation is disabled for this widget");
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);
    if (!conversation.resolvedAt) {
      await db.update(conversations).set({ resolvedAt: /* @__PURE__ */ new Date() }).where(eq12(conversations.id, conversation.id));
    }
    res.json({ success: true, data: { csatEnabled: inbox.csatEnabled, csatMessage: inbox.csatMessage } });
  } catch (err) {
    next(err);
  }
});
var csatBodySchema = z6.object({
  rating: z6.number().int().min(1).max(5),
  feedback: z6.string().max(2e3).optional()
});
widgetRouter.post("/:widgetToken/conversations/:conversationId/csat", async (req, res, next) => {
  try {
    const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
    const conversation = await loadConversationOr404(inbox.id, req.params.conversationId);
    const body = csatBodySchema.parse(req.body);
    await db.insert(csatResponses).values({ conversationId: conversation.id, rating: body.rating, feedback: body.feedback }).onConflictDoUpdate({
      target: csatResponses.conversationId,
      set: { rating: body.rating, feedback: body.feedback }
    });
    res.status(201).json({ success: true, data: { ok: true } });
  } catch (err) {
    next(err);
  }
});
var UPLOAD_DIR = path.join(process.cwd(), "public", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
var ALLOWED_ATTACHMENT_MIME = /* @__PURE__ */ new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain"
]);
var attachmentUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).slice(0, 10);
      cb(null, `${randomUUID2()}${ext}`);
    }
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, ALLOWED_ATTACHMENT_MIME.has(file.mimetype));
  }
});
widgetRouter.post(
  "/:widgetToken/conversations/:conversationId/attachments",
  attachmentUpload.single("file"),
  async (req, res, next) => {
    try {
      const inbox = await loadInboxOr404(req.params.widgetToken, resolveEmbedOrigin(req), req.query.preview === "1");
      await loadConversationOr404(inbox.id, req.params.conversationId);
      const file = req.file;
      if (!file) throw new HttpError(400, "BAD_REQUEST", "No file uploaded, or its type is not allowed");
      res.status(201).json({
        success: true,
        data: {
          url: `/uploads/${file.filename}`,
          name: file.originalname,
          mimeType: file.mimetype,
          size: file.size
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

// src/app.ts
function createApp() {
  const app2 = express();
  app2.disable("etag");
  app2.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app2.use(cors({ origin: corsOrigins, credentials: true }));
  app2.use(express.json({ limit: "1mb" }));
  app2.use(express.static(path2.join(process.cwd(), "public")));
  app2.use(healthRouter);
  app2.use("/api/assistants", assistantsRouter);
  app2.use("/api/conversations", conversationsRouter);
  app2.use("/api/settings", settingsRouter);
  app2.use("/api/inboxes", inboxesRouter);
  app2.use("/api/tools", toolsRouter);
  app2.use("/api/widget", cors({ origin: true, credentials: false }), widgetRouter);
  app2.use((_req, res) => {
    res.status(404).json({ success: false, error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app2.use(errorHandler);
  return app2;
}

// src/index.ts
var app = createApp();
var httpServer = createServer(app);
attachSocketServer(httpServer);
httpServer.listen(env.PORT, () => {
  console.log(`unified3-ai-service listening on port ${env.PORT} (${env.NODE_ENV})`);
});
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});
