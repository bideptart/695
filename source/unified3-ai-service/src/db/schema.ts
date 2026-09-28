import { pgTable, uuid, text, boolean, real, integer, timestamp, jsonb, pgEnum, uniqueIndex, index, primaryKey } from 'drizzle-orm/pg-core';

// Tenant boundary. Phase 1 only ever populates one row per real unified3 org,
// but it's a real FK target now (not a bare string column) so multi-tenant
// growth is a data change, not a schema migration.
// Also carries the "Agentic AI" company-wide defaults shown on the new
// /admin-settings/knowledge/agentic-ai settings page.
export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  externalOrgId: text('external_org_id'),
  name: text('name'),
  isEnabled: boolean('is_enabled').notNull().default(false),
  defaultModelName: text('default_model_name').notNull().default('openai/gpt-oss-120b'),
  defaultTemperature: real('default_temperature').notNull().default(0.7),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  externalOrgIdIdx: uniqueIndex('accounts_external_org_id_idx').on(table.externalOrgId),
}));

export const assistants = pgTable('assistants', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  // Links this Assistant row back to the pre-existing "chat agent" record
  // that already lives in unified3's old backend (api.mycountrymobile.com).
  // Nullable + lazily populated: nothing is created here until an admin
  // actually saves guardrails/guidelines for that agent for the first time.
  sourceAgentId: text('source_agent_id'),
  name: text('name').notNull(),
  persona: text('persona').notNull().default(''),
  productName: text('product_name').notNull().default(''),
  isEnabled: boolean('is_enabled').notNull().default(true),
  modelProvider: text('model_provider').notNull().default('groq'),
  modelName: text('model_name').notNull().default('openai/gpt-oss-120b'),
  temperature: real('temperature').notNull().default(0.7),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  accountIdIdx: index('assistants_account_id_idx').on(table.accountId),
  sourceAgentIdIdx: uniqueIndex('assistants_source_agent_id_idx').on(table.sourceAgentId),
}));

export const guardrailRules = pgTable('guardrail_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  assistantIdIdx: index('guardrail_rules_assistant_id_idx').on(table.assistantId, table.sortOrder),
}));

export const guidelineRules = pgTable('guideline_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  assistantIdIdx: index('guideline_rules_assistant_id_idx').on(table.assistantId, table.sortOrder),
}));

const toolParameterTypeEnum = ['string', 'number', 'boolean'] as const;
export type ToolParameterType = (typeof toolParameterTypeEnum)[number];

// An admin-defined webhook the agentic engine can call mid-conversation
// (Groq/OpenAI-style function calling — see services/agentTurn.ts). Account-
// scoped and reusable: an assistant opts in via assistantTools below rather
// than owning a private copy, so the same "look up an order" action can back
// several agents.
export const customTools = pgTable('custom_tools', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  // Shown to the model as the callable function's name — must be a valid
  // identifier ([a-zA-Z0-9_-]), enforced in routes/tools.ts.
  name: text('name').notNull(),
  // Tells the model WHEN to call this tool — the single most important field
  // for reliable tool selection, same role as an assistant's persona text.
  description: text('description').notNull(),
  method: text('method', { enum: ['GET', 'POST', 'PUT'] }).notNull().default('GET'),
  url: text('url').notNull(),
  // Static headers sent on every call (e.g. an API key) — never visitor- or
  // model-controlled.
  headers: jsonb('headers').notNull().default({}),
  // [{ name, type: 'string'|'number'|'boolean', description, required }] —
  // becomes the function's JSON-schema `parameters` at call time; the
  // model fills these in from the conversation.
  parameters: jsonb('parameters').notNull().default([]),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  accountIdIdx: index('custom_tools_account_id_idx').on(table.accountId),
}));

// Which tools a given assistant is allowed to call. Deliberately a join
// table rather than a jsonb array on `assistants` — cascades cleanly when a
// tool is deleted, and is straightforward to query from either direction.
export const assistantTools = pgTable('assistant_tools', {
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  toolId: uuid('tool_id').notNull().references(() => customTools.id, { onDelete: 'cascade' }),
}, (table) => ({
  pk: primaryKey({ columns: [table.assistantId, table.toolId] }),
  toolIdIdx: index('assistant_tools_tool_id_idx').on(table.toolId),
}));

export const documentSourceEnum = pgEnum('document_source_type', ['url', 'pdf']);
export const documentStatusEnum = pgEnum('document_status', ['processing', 'ready', 'failed']);

// A knowledge-base source (a scraped URL or an uploaded PDF) an assistant
// draws context from. The uploaded/fetched content itself is never stored —
// only its extracted, chunked text (documentChunks below) — so there's no
// blob storage to manage.
export const documents = pgTable('documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  sourceType: documentSourceEnum('source_type').notNull(),
  sourceUrl: text('source_url'),
  fileName: text('file_name'),
  status: documentStatusEnum('status').notNull().default('processing'),
  errorMessage: text('error_message'),
  chunkCount: integer('chunk_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  assistantIdIdx: index('documents_assistant_id_idx').on(table.assistantId),
}));

// A document's extracted text, split into retrieval-sized pieces. Retrieval
// is Postgres full-text search (to_tsvector/plainto_tsquery at query time in
// services/knowledgeBase.ts) rather than vector embeddings — no pgvector
// extension or embeddings API dependency required, and plenty accurate for
// a per-assistant knowledge base at this scale. assistantId is denormalized
// here (not just reachable via documentId → documents.assistantId) so the
// hot-path retrieval query needs no join.
export const documentChunks = pgTable('document_chunks', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  assistantIdIdx: index('document_chunks_assistant_id_idx').on(table.assistantId),
  documentIdIdx: index('document_chunks_document_id_idx').on(table.documentId),
}));

// A public-facing channel an assistant answers through. Phase 2 only ever
// creates 'website' inboxes (the embeddable chat widget); the enum leaves
// room for future channel types without a column migration.
export const inboxChannelEnum = pgEnum('inbox_channel', ['website']);

export const inboxes = pgTable('inboxes', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  // Nullable: an inbox can exist before an assistant is assigned to it, but
  // the widget refuses to start a conversation until one is set (see
  // routes/widget.ts and socket/widgetHandlers.ts).
  assistantId: uuid('assistant_id').references(() => assistants.id, { onDelete: 'set null' }),
  channel: inboxChannelEnum('channel').notNull().default('website'),
  name: text('name').notNull(),
  // The unguessable public identifier embedded in the widget snippet — this
  // *is* the widget's auth boundary, since visitors never hold a session
  // token. Never expose accountId/assistantId directly to the widget.
  widgetToken: uuid('widget_token').defaultRandom().notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  welcomeTitle: text('welcome_title').notNull().default('Chat with us'),
  welcomeTagline: text('welcome_tagline').notNull().default("We're here to help."),
  greetingMessage: text('greeting_message').notNull().default('Hi there! How can I help you today?'),
  widgetColor: text('widget_color').notNull().default('#0b5cff'),
  avatarUrl: text('avatar_url'),
  replyTimeText: text('reply_time_text').notNull().default('Typically replies in a few minutes'),
  // Small label shown next to the closed launcher bubble (e.g. "Chat with
  // us"). Purely cosmetic — distinct from welcomeTitle, which is the header
  // inside the open panel.
  launcherTitle: text('launcher_title').notNull().default('Chat with us'),
  bubblePosition: text('bubble_position', { enum: ['left', 'right'] }).notNull().default('right'),
  preChatFormEnabled: boolean('pre_chat_form_enabled').notNull().default(true),
  // [{ name, label, type: 'text'|'email', required }] — collected before the
  // first message so the assistant (and any human who takes over) has a
  // name/email to work with.
  preChatFormFields: jsonb('pre_chat_form_fields')
    .notNull()
    .default([
      { name: 'name', label: 'Your name', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'email', required: true },
    ]),
  // Comma-separated hostnames the widget is allowed to load on. Empty/null
  // means unrestricted — left off by default so a fresh inbox works
  // immediately; admins tighten it once they know the embedding domain(s).
  allowedDomains: text('allowed_domains'),
  // Visitor can end the conversation from the widget itself. Floatchat gates
  // this per inbox; default on since most inboxes want it.
  allowEndConversation: boolean('allow_end_conversation').notNull().default(true),
  csatEnabled: boolean('csat_enabled').notNull().default(false),
  csatMessage: text('csat_message').notNull().default('How would you rate this conversation?'),
  businessHoursEnabled: boolean('business_hours_enabled').notNull().default(false),
  // IANA timezone the weeklySchedule times below are interpreted in.
  businessHoursTimezone: text('business_hours_timezone').notNull().default('UTC'),
  // { mon: [{start:'09:00', end:'17:00'}], tue: [...], ... } — an empty or
  // absent day means closed all day. Multiple ranges per day support a
  // lunch-break-style split shift.
  weeklySchedule: jsonb('weekly_schedule').notNull().default({}),
  awayMessage: text('away_message').notNull().default("We're away right now, but leave a message and we'll get back to you as soon as we're back."),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  accountIdIdx: index('inboxes_account_id_idx').on(table.accountId),
  widgetTokenIdx: uniqueIndex('inboxes_widget_token_idx').on(table.widgetToken),
}));

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  assistantId: uuid('assistant_id').notNull().references(() => assistants.id, { onDelete: 'cascade' }),
  // Set only for inbox-originated conversations (the website widget); null
  // for admin test-chat conversations started from the guardrails page.
  inboxId: uuid('inbox_id').references(() => inboxes.id, { onDelete: 'set null' }),
  startedByUserId: text('started_by_user_id'),
  channel: text('channel').notNull().default('admin_test'),
  // Captured from the widget's pre-chat form. Nullable — admin test-chat
  // conversations never populate these.
  contactName: text('contact_name'),
  contactEmail: text('contact_email'),
  // The widget's per-browser localStorage id, so a returning visitor's
  // widget can resume the same conversation instead of starting a fresh one.
  visitorId: text('visitor_id'),
  // Freezes the composed system prompt at conversation start so later
  // persona/guardrail/guideline edits don't silently reinterpret old
  // transcripts.
  systemPromptSnapshot: text('system_prompt_snapshot'),
  // Set true the moment a human agent sends a message from Messenger — the
  // AI stops auto-replying to that conversation until an agent resumes it
  // (see routes/conversations.ts pause/resume, socket/widgetHandlers.ts).
  aiPaused: boolean('ai_paused').notNull().default(false),
  // Set when the visitor (widget "End chat") or an agent explicitly ends
  // the conversation. Null = still open. Drives the CSAT prompt and the
  // "resumed" vs "new conversation" decision on the widget's next load.
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  assistantIdIdx: index('conversations_assistant_id_idx').on(table.assistantId),
  accountIdIdx: index('conversations_account_id_idx').on(table.accountId),
  inboxIdIdx: index('conversations_inbox_id_idx').on(table.inboxId),
  visitorIdIdx: index('conversations_visitor_id_idx').on(table.visitorId),
}));

// One visitor-submitted satisfaction rating per (resolved) conversation.
export const csatResponses = pgTable('csat_responses', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull(),
  feedback: text('feedback'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  conversationIdIdx: uniqueIndex('csat_responses_conversation_id_idx').on(table.conversationId),
}));

// 'agent' — a human reply sent from Messenger, distinct from the AI's own
// 'assistant' replies so the transcript can show who actually said what.
export const messageRoleEnum = pgEnum('message_role', ['system', 'user', 'assistant', 'agent', 'tool']);

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  role: messageRoleEnum('role').notNull(),
  content: text('content').notNull(),
  // Forward-compat seam for Phase 3's tool calls; unused in Phase 1.
  metadata: jsonb('metadata'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  conversationIdIdx: index('messages_conversation_id_idx').on(table.conversationId, table.createdAt),
}));
