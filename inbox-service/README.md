# inbox-api

UCASS's Channel / Inbox / Conversation / Message / Label / Custom Filter /
Team service — a **trimmed copy of `Floatchat-web-app`** (a Chatwoot fork),
pruned to just these concerns and rebuilt as a standalone Rails API
service, structured like every other backend in `mcm-repos/` (`contact-api`,
`chat-api`, `tenant-api`, ...) even though — deliberately, per the plan
doc §1a — it's the one Rails service among Node/Python/Go siblings.

Full design context — decisions, data model, the WhatsApp/Facebook/
Instagram/Telegram cutover plan, credentials handling — lives in the
project plan doc (`ucass-inbox-service-plan.md`), not duplicated here.

## Scope of this scaffold (Phase 1 + Phase 2)

**Phase 1** ships `Inbox`, `Conversation`, `Message`, `ContactInbox`,
`Label`, `CustomFilter`, `Team`/`TeamMember`, and three channel types —
**Web Widget**, **Email**, and the generic **API** channel. Conversations
can be assigned to a Team (`conversations.team_id`, a real FK); team
membership is stored as `user_uuid` strings (default-api User uuids), not
validated against default-api at write time — same trust boundary as
`assignee_uuid`/`contact_uuid` elsewhere in this schema.

**Phase 2** adds `Channel::Whatsapp`, `Channel::FacebookPage`,
`Channel::Instagram`, `Channel::Telegram` — models, migrations, inbox
creation, inbound webhook parsing, and outbound delivery service classes
(`WhatsappCloudApiService`, `FacebookMessengerService`,
`InstagramMessengerService`, `TelegramBotApiService`), all real code. **It
is a code scaffold with placeholder credentials, not a live integration**
(plan §9 decision) — nothing has been registered with Meta or Telegram,
no webhook has been repointed, and none of this has been exercised
against a real provider. Specifically still open before this is
live-ready:
- Reusing `default-api`'s real Meta App ID/Secret/webhook verify token
  (plan §6a) — `META_APP_ID`/`META_APP_SECRET`/`META_WEBHOOK_VERIFY_TOKEN`
  are blank placeholders here.
- The one-time `OmniChannel` → `inbox-api` data migration script (plan
  §6) — not written yet; needs a decision on how `inbox-api` reads
  `default-api`'s existing `OmniChannel` rows (admin API call vs. direct
  export), which hasn't been investigated.
- Registering webhook subscriptions with Meta/Telegram for real channels
  (`Channel::FacebookPage`/`Channel::Instagram`'s subscribe/unsubscribe,
  `Channel::Telegram`'s `setWebhook`) — deliberately not automatic model
  callbacks here (see model comments), so they don't block channel
  creation with placeholder credentials. **Telegram's `setWebhook` (and
  a live `getMe` token check) is no longer open** — see "Telegram real
  integration (Phase 8)" below; Facebook/Instagram's subscribe/unsubscribe
  still is.
- The actual webhook cutover window (plan §6/§9) — repointing Meta's App
  dashboard and the Telegram Bot API's webhook URL away from
  `default-api` and onto `inbox-api`.

**Phase 3** adds `Channel::Sms` (generic/Bandwidth), `Channel::TwilioSms`
(doubles as Twilio SMS and Twilio WhatsApp via `medium`),
`Channel::WhatsappInfobip`, and `Channel::RcsInfobip` — models,
migrations, inbox creation, inbound webhook parsing (including provider
delivery-status/read-receipt updates to `Message#status`), and outbound
delivery service classes (`BandwidthSmsService`, `TwilioSmsService`,
`InfobipWhatsappService`, `InfobipRcsService`). Same placeholder-
credentials-scaffold caveat as Phase 2. This pass is deliberately **core
channel plumbing only** — model/config columns, inbound message webhook
-> `Message` creation, outbound `Message` -> provider API call, and
provider delivery receipts feeding `Message#status` (reusing
`MessageStatusUpdateService`, same as Phase 2's WhatsApp/Messenger status
handling). Explicitly out of scope for this pass, each a real chunk of
Chatwoot's actual behavior that wasn't ported here:
- Lago usage-billing/metering and any `Billing::UsageGuard`-style quota
  enforcement or segment-based billing events.
- A2P 10DLC compliance (brand/campaign registration, `Sms10dlc::*`) —
  `Inbox` already carries `has_one :sms_10dlc_brand`/
  `has_one :sms_10dlc_campaign` per the feature inventory, but those
  tables/models aren't built; a delivery-receipt handler updates
  `Message#status` without any billing-refund/broadcast-notify side
  effect a real DLR would also trigger in Chatwoot.
- The SMPP gateway / bulk-SMS load-balancer.
- Twilio's Content Template (WhatsApp HSM) sync/management, CSAT
  template stuff, and the 10DLC webhook-signature sub-system — the
  *regular* messaging webhook still gets real signature verification
  (`TwilioSmsService.verify_signature?`, Twilio's standard
  `X-Twilio-Signature` HMAC-SHA1 scheme), since that's core webhook
  security, not billing/compliance. GSM-7/UCS-2 segment billing counting
  is dropped too (billing-adjacent).
- Infobip WhatsApp/RCS template component-based param building/HSM sync
  — outbound is a plain text/media send for this pass.
- `Channel::RcsInfobip`'s multi-step brand-setup wizard (brand asset
  upload + Super-Admin review) — a channel is created directly with its
  sender info, `status` defaulting to `pending`, no wizard steps in
  between. Also dropped: the keyword auto-responder
  (STOP/UNSUBSCRIBE/HELP/INFO) and the scheduled carrier-status polling
  job (no job queue exists in this build anyway). Outbound RCS sends
  plain text only — rich-card attachment building is a noted future
  enhancement, not built here.
- Any AI/voice-agent concepts.

Deferred to Phase 4 (plan doc §8): Voice, Line, TikTok, Twitter — each
needs decisions this scaffold doesn't make for you.

## What was kept vs. rewritten from Floatchat-web-app

Kept, as a real port (not retyped from the schema comments): the column
sets and core validations of `Inbox`, `Conversation`, `Message`, `Label`,
`CustomFilter`, `ContactInbox`, `Team`, `TeamMember`, `Channel::WebWidget`,
`Channel::Email`, `Channel::Api`, `Channel::Whatsapp`,
`Channel::FacebookPage`, `Channel::Instagram`, `Channel::Telegram`,
`Channel::Sms`, `Channel::TwilioSms`, `Channel::WhatsappInfobip`,
`Channel::RcsInfobip` — `account_id` → `company_uuid` and `user_id` →
`user_uuid` throughout (plan §3a). For the Phase 2 channels specifically,
dropped: Chatwoot's Lago billing usage tracking, the
`facebook-messenger`/`HTTParty` gem calls for webhook subscription
management, live credential-validation calls on create (e.g. Telegram's
`getMe`), and Markdown→provider-HTML content conversion. For the Phase 3
channels, dropped: billing/A2P-10DLC/SMPP/rich-cards/keyword
auto-responder/brand-setup-wizard — see "Exact backend functionality"
below and each model's own header comment for the exact reasoning.

Deliberately **not** carried over, and why:
- **Auth** — Chatwoot's Devise/Pundit/`Account`/`User` stack is replaced
  entirely by `ApplicationController#authenticate_request!`, which calls
  `default-api`'s `/v2/verify-token` (plan §3a) via `AuthenticationService`.
  There is no local user/session table.
- **Heavy model concerns** — `Reportable`, `Avatarable`,
  `AccountCacheRevalidator`, `Auditable::Inbox`, `LlmFormattable`, full
  `AutoAssignmentHandler` routing-policy logic, `acts-as-taggable-on`-based
  label tagging, Elasticsearch (`searchkick`) — each ties into a Chatwoot
  feature (reporting, avatars, Redis account caching, the `audited` gem,
  Captain AI, complex auto-assignment, generic tagging, full-text search
  infra) that isn't part of the six concerns in scope. Add back
  deliberately if a later phase actually needs the feature, rather than
  inheriting the coupling by default.
- **Migrations** — written fresh (`db/migrate/`) rather than copied from
  Floatchat's actual migration files, which are deeply interdependent with
  hundreds of unrelated tables. The column types/defaults in each fresh
  migration are transcribed from Floatchat's real, current schema, though.

## "Exact backend functionality" push (Phase 1 + Phase 2 + parity pass)

After Phase 1/2 shipped, a gap audit (`ucass-inbox-service-plan.md`'s
companion doc, `inbox-api-gap-audit.md`) compared this scaffold against
Floatchat-web-app's real Channel/Inbox/Conversation/Message backend
behavior and found real, expected-to-exist functionality missing —
attachments, conversation assignment (manual and auto), read/unread
tracking, custom filter execution, snooze/priority, and a longer tail in
gap-audit §2. All of it has since been ported, as faithfully to
Floatchat-web-app's actual behavior as this service's cross-service
architecture allows:

- **Attachments** — `ActiveStorage`-backed (local disk in dev/prod,
  `config/storage.yml`), `Attachment` model matching Chatwoot's file-type
  enum, served via a custom `Api::AttachmentsController#download` (not
  Rails' `rails_blob_url`, which needs a full `ActionController::Base`
  stack this `api_only` app doesn't load). No `image_processing`/
  variants/thumbnails — `file_url`/`download_url` serve the original only.
- **Redis** — added as a real dependency (`redis` gem, `$redis` global,
  `RedisAlfred` wrapper mirroring Chatwoot's `Redis::Alfred`) to back
  round-robin auto-assignment and agent presence, matching Chatwoot's
  actual implementation rather than a Postgres-only reimplementation.
- **Manual + auto conversation assignment** — `Conversation#assign_agent!`/
  `#assign_team!` (+ activity messages) inlined from Chatwoot's
  `AssignmentHandler`/`AssigneeActivityMessageHandler`; `inbox_members`
  (agent access control + eligible-agent pool); `InboxRoundRobinService`/
  `AgentAssignmentService`/`PresenceTracker` inlined from Chatwoot's
  `AutoAssignment::*`/`OnlineStatusTracker` (legacy round-robin path
  only — Assignment V2's account-feature-flag path isn't ported).
  Presence has no ActionCable to hook into here, so it's an explicit
  ping endpoint (`POST /api/presence/ping`) instead of an implicit
  websocket heartbeat — see `PresenceTracker`'s header comment for why
  neither `socket-api` nor `socket-presence-api` could be reused for this.
- **Read/unread tracking, snooze, priority, mute/unmute,
  custom_attributes, message status/retry/soft-delete, conversation
  reopening + `waiting_since` + provider delivery receipts, custom filter
  execution, conversation participants + mentions** — see
  `inbox-api-gap-audit.md` and each model/controller/service's own header
  comment for what was ported as-is vs. adapted and why. The one
  functionality genuinely un-portable as-is: Chatwoot's `mute!` blocks the
  *Contact* (`contact.update(blocked: true)`) — Contact/blocking is owned
  by `contact-api`, not this service, so mute here is a local
  per-conversation `muted_at` flag instead (see `Conversation#mute!`'s
  comment).

No Sidekiq/background job queue was added — everything Chatwoot does via
`perform_later` (activity messages, mentions, delivery-status sweeps)
runs synchronously here instead; each affected file's comment says so
explicitly. This is a deliberate, documented trade, not an oversight.

**Caught after the fact:** the channel greeting message. `Inbox#greeting_enabled`/
`#greeting_message` were settable via the API from Phase 1 onward, but
nothing ever sent one — fixed in `Message#send_greeting_message!`, which
fires once on the very first message from a contact on a conversation
(Chatwoot: `MessageTemplates::Template::Greeting`/`HookExecutionService`).

**Out-of-office auto-reply is now also built**, as a direct follow-up once
the greeting gap above was found. It needed a full per-inbox weekly
schedule Chatwoot didn't have a table for here, so this pass added:
- A `working_hours` table/model (`WorkingHour`) — one row per (inbox,
  day_of_week 0=Sun..6=Sat), with `closed_all_day`/`open_all_day` flags
  and `open_hour`/`open_minutes`/`close_hour`/`close_minutes`, matching
  Chatwoot's real column set (`account_id` -> `company_uuid`, same
  substitution as everywhere else). `Inbox#create_default_working_hours`
  seeds all 7 rows on inbox creation (Sun/Sat closed, Mon-Fri 9-5),
  mirroring Chatwoot's `OutOfOffisable` concern — inlined onto `Inbox`
  directly rather than kept as a separate concern module (same choice
  already made for the assignment-handler logic living on `Conversation`).
- `Inbox#out_of_office?`/`#working_now?`/`#weekly_schedule`/
  `#update_working_hours` — the `working_hours_enabled` flag now actually
  does something; a `WorkingHour.today(inbox)` lookup, timezone-aware via
  `Inbox#timezone`, decides whether the inbox is currently closed.
- `Message#send_out_of_office_message!`, mirroring Chatwoot's
  `MessageTemplates::HookExecutionService#should_send_out_of_office_message?`
  (skipping the campaign/tweet checks Chatwoot does first — neither concept
  exists in this build): fires on an incoming message only when no agent
  has sent a non-private reply in the last 5 minutes, the inbox is
  `out_of_office?`, no template message has gone out today on the
  conversation already (shared with the greeting cooldown, via the new
  `Message.today` scope), and `out_of_office_message` is present.
- `PATCH /api/inboxes/:id` now also accepts a `working_hours:` array to
  bulk-replace the week (Chatwoot: `InboxesController#update_inbox_working_hours`),
  and `GET /api/inboxes/:id/weekly_schedule` reads it back. Chatwoot's
  separate single-day `PATCH /working_hours/:id` endpoint isn't ported —
  the bulk path covers the same ground.

**email-collect** was, for a while, the one genuinely unported hook (Web
Widget only) — see the Phase 4 section right below for how it was
finally adapted rather than dropped.

## Phase 4

Five more previously-missing or previously-inert pieces, in the same
"port what Chatwoot actually does, adapt what this service's
architecture can't do as-is, document the rest" spirit as everything
above:

- **CSAT surveys** — `CsatSurveyService` (Chatwoot:
  `Csat::SurveySendService`) sends a rating-request template message
  when a conversation resolves (`Conversation#trigger_csat_survey`,
  gated by `inbox.csat_survey_enabled?`, a not-already-sent check, and
  an optional label-based `csat_config['survey_rules']` filter — see the
  service's header comment for the exact operator semantics), and
  `POST /api/conversations/:conversation_id/csat_response`
  (`Api::CsatResponsesController`) records the customer's rating.
  **Known auth gap, documented in-code, not silently solved**: that
  endpoint can't require the usual default-api bearer token (the caller
  is an end-customer, not a UCASS agent — Contacts have no session/token
  concept in this build, plan §3a), so for now it's reachable
  unauthenticated with only a guessable sequential `conversation_id` as
  the lookup key — same trust tier as `Api::WebhooksController`. The
  right fix (a non-guessable per-survey token minted when the survey
  message is sent, mirroring Chatwoot's own `widget_response_token`) is
  out of scope for this pass; see the controller's header comment for
  the full writeup.
- **Email collect** — `Message#send_email_collect_message!` (Chatwoot:
  `MessageTemplates::Template::EmailCollect`) fires once per Web Widget
  conversation, asking the contact for their email address. Chatwoot's
  real gate is `contact.email.blank?` — this service has no local
  Contact model to check (`contact-api` owns Contacts, plan §3a), so
  that check is dropped and replaced with a new per-inbox
  `enable_email_collect` toggle instead (default `true`; off switches the
  prompt off entirely): a real, accepted behavioral difference — a
  contact who already gave their email on an earlier conversation WILL
  be asked again on a new one. See the column's migration and the
  method's header comment for the full adaptation writeup.
- **Auto-resolve** — `lib/tasks/auto_resolve.rake` (`bin/rails
  auto_resolve:run`), a rake task rather than a job: this build
  deliberately has no Sidekiq/ActiveJob (the same documented deviation
  called out throughout this README), so there's no in-process scheduler
  to fire Chatwoot's `Account::ConversationsResolutionSchedulerJob`/
  `Conversations::ResolutionJob` pair periodically. The rake task folds
  both steps into one pass instead — for every `Inbox` with
  `auto_resolve_after` set (minutes; Chatwoot's own
  `accounts.auto_resolve_duration` is account-level and day-granularity,
  this is per-inbox and minute-granularity, matching this build's other
  working-hours columns — see the migration's header comment for the
  full account-vs-inbox rationale), every `open`/`pending` conversation
  idle past that window gets an optional `auto_resolve_message` template
  message, an optional `auto_resolve_label_id` label, and then
  `resolved!`. Meant to be invoked by an external cron in deployment
  (e.g. every 5 minutes); each conversation is individually rescued so
  one bad row can't abort the sweep.
- **WhatsApp 24-hour messaging-window enforcement** —
  `MessageWindowService#can_reply?` checks, for
  `Channel::Whatsapp`/`Channel::WhatsappInfobip` inboxes only, whether
  the conversation has had an incoming message in the last 24 hours
  (WhatsApp's own customer-service-window rule; every other channel type
  is unrestricted). Wired into
  `Api::Conversations::MessagesController#deliver_to_channel!`: outside
  the window, the agent's message is still created (never silently
  dropped) but immediately marked `failed` via the existing
  `MessageStatusUpdateService`, with an explanatory `external_error`,
  instead of being sent to the provider — where it would fail anyway,
  since this build doesn't manage the pre-approved template/HSM sends
  WhatsApp requires outside the window.
- **Outbound email + sender-name formatting** — `Channel::Email` had no
  outbound send at all until now (Chatwoot delivers via a full
  ActionMailer stack this app deliberately doesn't load — see
  `config/application.rb`'s header comment). `EmailSmtpService` sends a
  plain-text SMTP email straight from the channel's own `smtp_*` columns
  (the `mail` gem — already on the load path transitively via
  `actionmailer`, itself a `rails` dependency, just never auto-required —
  is `require`d explicitly), and `Channel::Email#deliver_message!` wires
  it into the same `deliver_to_channel!` path every other
  outbound-capable channel already uses. This also finally wires up
  `Inbox#sender_name_type` (settable via the API since Phase 1, never
  enforced anywhere until now): `"friendly"` builds a From header like
  `"<agent> from <business name>" <channel email>`, `"professional"` is
  business-name-only, and `business_name` falls back to the inbox's own
  `name` when blank. `agent` reuses `Current.user_name` (the same
  request-scoped fallback `Conversation`'s own activity-message
  callbacks already rely on — no local Users table to resolve
  `sender_uuid` to a display name, plan §3a).
- **Conversation-thread reuse now honors `lock_to_single_conversation`/
  `allow_messages_after_resolved`** — both settable via the API since
  Phase 1, neither ever enforced. Fixed in the one shared helper every
  inbound-channel webhook action already funnels through,
  `Api::WebhooksController#find_or_create_conversation!`
  (`#reuse_conversation?`): a `lock_to_single_conversation` inbox always
  reuses the contact's most recent conversation regardless of status; an
  `allow_messages_after_resolved: false` inbox never reopens a resolved
  conversation off a fresh inbound message, starting a new one instead;
  everything else keeps the original reuse-if-open fallback. Not to be
  confused with `Message#reopen_conversation!` — a separate, later
  mechanism that decides how the conversation *this* method picks
  transitions off resolved/snoozed once a message actually lands on it.

**Not yet re-verified via a real boot** — see Verification status below.

## SLA policies (Phase 5)

Chatwoot's real SLA subsystem, adapted the same "port what Chatwoot
actually does, adapt what this service's architecture can't do as-is,
document the rest" way as everything above. `conversations.sla_policy_id`
existed as an inert nullable column from Phase 1 onward (see
`Conversation`'s own header comment) specifically so this could be wired
up later without a schema change — this is that follow-up.

- **`SlaPolicy`** (`sla_policies`) — a named, company-scoped policy with
  three independently-nullable duration thresholds (seconds):
  `first_response_time_threshold`, `next_response_time_threshold`,
  `resolution_time_threshold`. At least one must be set or the policy
  tracks nothing at all (validated). `only_during_business_hours`
  exists on the policy and is settable via the API, matching Chatwoot's
  real column, but **the business-hours-aware duration math it implies
  is not built in this pass** — `bin/rails sla:evaluate` always measures
  plain wall-clock elapsed time regardless of this flag. A real,
  deliberate simplification, flagged in the model's own header comment
  too, not a silent gap.
- **Inbox-default SLA policy inheritance** — `inboxes.sla_policy_id`
  (new column) lets an inbox declare a default policy; a conversation
  created on that inbox without an explicit `sla_policy_id` inherits it
  (`Conversation#set_default_sla_policy_from_inbox`), matching Chatwoot's
  real behavior. This was a judgment call (the task brief left it
  optional) made in favor of parity, since the lift was small and the
  alternative — requiring every conversation to set `sla_policy_id`
  explicitly — is a real behavioral gap from Chatwoot most integrators
  would trip over. An explicit `sla_policy_id` always wins over the
  inbox default.
- **`SlaSession`** (`sla_sessions`) — one row per conversation-with-an-
  SLA-policy (unique index on `conversation_id`), `session_status` enum
  (`active`/`active_with_breaches`/`fulfilled`/`missed`). Created by
  `Conversation#handle_sla_policy_assignment`, an `after_commit ...
  if: :saved_change_to_sla_policy_id?` hook — same trigger name and
  timing as Chatwoot's real one — the moment a conversation's
  `sla_policy_id` becomes non-blank (whether via inheritance above or an
  explicit `PATCH /api/conversations/:id/sla_policy`). Finalized to
  `fulfilled` or `missed` by `Conversation#finalize_sla_session_on_resolve`,
  a new `after_commit ... if: -> { saved_change_to_status? && resolved? }`
  hook alongside the existing `clear_waiting_since_on_resolve`/
  `trigger_csat_survey` ones — chosen over doing finalization only in the
  rake sweep because it's immediate (a conversation resolved by an agent
  doesn't sit "active" until the next cron tick) and this model already
  has the exact callback shape for it. `bin/rails sla:evaluate` still
  carries a small safety-net finalization branch of its own for any
  session left active by some path that bypassed the hook (e.g.
  pre-existing data) — see the rake task's own comment.
- **`SlaMetricLog`** (`sla_metric_logs`) — one row per breach event,
  `metric_type` enum (`frt`/`nrt`/`rt`). References `sla_session_id`
  rather than `conversation_id` directly: the session already carries
  `conversation_id`/`sla_policy_id`/`company_uuid`, so a breach naturally
  hangs off the session that breached rather than duplicating those FKs
  — see the model's header comment for the full reasoning. Chatwoot's
  real breach handling also notifies the assignee + account admins; that
  side effect is **not built here** (no local Users/notifications system
  to notify against, plan §3a, and no job queue to fire it from anyway)
  — this just records that the breach happened.
- **`bin/rails sla:evaluate`** (`lib/tasks/sla.rake`) — a rake task, not
  a job, same reasoning as `auto_resolve.rake`: this build has no
  Sidekiq/ActiveJob, so there's no in-process scheduler. Meant to be
  invoked by an external cron (e.g. every 5 minutes). Sweeps `SlaSession`
  rows still `active`/`active_with_breaches` (not every `Conversation` —
  a conversation with no SLA policy never gets a session at all) and
  checks each of the three thresholds independently, skipping any that
  are nil on the policy: FRT breaches once if no agent has ever replied
  and the threshold has elapsed since creation; RT breaches once if the
  threshold has elapsed since creation and the conversation still isn't
  resolved; NRT breaches per `waiting_since` "window" (de-duped against
  breaches logged since the *current* `waiting_since`, since that
  timestamp resets every time the contact goes back to waiting on a
  reply — gap-audit's existing `waiting_since` mechanics, see
  `Message#update_waiting_since`), unlike FRT/RT which are each a
  once-per-conversation event. Each session is individually rescued so
  one bad row can't abort the sweep, matching `auto_resolve.rake`'s
  established style.
- **`GET/POST /api/sla-policies`, `GET/PUT/DELETE /api/sla-policies/:id`**
  (`Api::SlaPoliciesController`) — full CRUD, company-scoped, matching
  `Api::TeamsController`'s exact shape.
  `PATCH /api/conversations/:id/sla_policy` (body: `sla_policy_id`,
  blank clears it) assigns/reassigns/removes a conversation's SLA
  policy after creation — mirrors `PATCH .../priority`'s shape; there's
  no generic conversation update endpoint to fold this into. `POST
  /api/conversations` also now accepts an optional `sla_policy_id`, and
  `PUT /api/inboxes/:id` accepts the new `sla_policy_id` (inbox default).

## Message-layer depth (Phase 6)

Eight more pieces on top of the Message model/API surface, ported/adapted
the same way as every phase above — task numbers below match the
brief this phase shipped against, not a Chatwoot feature list.

- **Structured content_attributes shape validation** —
  `ContentAttributesShapeValidator`, invoked from a new
  `Message#content_attributes_shape` validation
  (`validate :content_attributes_shape, if: -> {
  SHAPE_VALIDATED_CONTENT_TYPES.include?(content_type) }`). Only
  `input_select`/`cards`/`form`/`input_csat` are covered — `article`/
  `voice_call`/`widget`/`sticker` are Chatwoot content_types this repo
  has no subsystem for and are deliberately skipped; plain `text` (the
  overwhelming majority of messages) never runs through this at all.
  `input_csat` is intentionally loose: CsatSurveyService's real survey
  message never sets content_attributes (the rating lives on the
  separate `CsatSurveyResponse` row), so validating a stricter shape
  there would have been validating a shape nothing in this codebase
  actually produces — see the validator's own header comment.
- **Quoted replies / reply-to threading** — a real column,
  `messages.in_reply_to_message_id` (bigint, nullable, self-referential
  FK — see its migration's header comment for why a column over a
  content_attributes slot), plus `Message#in_reply_to_message`
  (`belongs_to`) and a `#in_reply_to_same_conversation` validation.
  `POST .../messages` accepts either `in_reply_to_message_id` or the
  friendlier `in_reply_to` alias in its body; both surface as
  `in_reply_to_message_id` in the message JSON (a plain column, so no
  extra `as_json` `include`/`methods` needed).
- **Liquid templating in outbound content** — `MessageLiquidRendererService`,
  wired in via `Message#render_liquid_content!` (`before_create`,
  outgoing/template message types only). Requires the `liquid` gem —
  **new Gemfile dependency, `bundle install` needs to run for real**
  (see Stack/Running-locally below). Drops: `contact` and `agent` are
  explicitly best-effort and narrower than Chatwoot's real
  `contact.name`/`contact.email`/etc — this service has no local Contact
  model (`contact-api` owns Contacts, plan §3a) and no local Users table
  (default-api owns Users, same plan §3a) — `contact` only exposes
  `id`/`identifier` off the conversation's own `ContactInbox`
  (`contact_uuid`/`source_id`), and `agent` only exposes `id` (the
  message's `sender_uuid`) and `name` (`Current.user_name`, populated
  only for the agent making the *current* request — blank for a
  template rendered outside that request's context). `conversation`
  (id/display_id/custom_attributes) and `inbox` (name/business_name)
  are the two drops with real, complete local data behind them. Any
  `Liquid::Error` (bad template syntax, etc.) is rescued inside the
  service and leaves `content` unprocessed — never raises, never blocks
  message creation, matching Chatwoot's own tolerant `Liquidable`
  behavior.
- **Message search** — `Api::ConversationsController#index`'s `q` param
  (conversation-level, ILIKE against `messages.content`) already existed
  from an earlier phase; this adds the message-level equivalent instead
  of duplicating it: `GET /api/conversations/:conversation_id/messages?q=...`
  (`Api::Conversations::MessagesController#index`), same
  `idx_messages_content_trgm`-backed ILIKE approach, scoped to one
  conversation's own messages.
- **Outbound content rendering (Markdown -> per-channel formatting)** —
  `MessageContentRendererService`. Full Markdown -> HTML for
  Email/Web Widget (`Channel::Email`/`Channel::WebWidget`), Markdown
  stripped down to plain text for SMS-family channels
  (`Channel::Sms`/`Channel::TwilioSms`), pass-through as-is for
  everything else (WhatsApp/WhatsappInfobip/Telegram/Facebook/Instagram/
  RcsInfobip — no per-provider formatting-tag mapping built, per this
  task's own scope). Requires the `commonmarker` gem for the
  Markdown->HTML path — **new Gemfile dependency, `bundle install`
  needs to run for real**. Wired into `EmailSmtpService` (the outbound
  email body is now real HTML, `text/html` content type) and
  `BandwidthSmsService`/`TwilioSmsService` (plain-text-stripped body).
  **Not wired into an actual send path for Web Widget** — Web Widget has
  no `#deliver_message!`/outbound push at all in this build (the widget
  client pulls raw message content via `GET .../messages` instead, see
  the API surface below); the renderer supports
  `Channel::WebWidget` as a channel_type for whenever a server-rendered
  Web Widget content path exists, but nothing calls it yet — this is a
  real, deliberate gap, not an oversight, and matches this task's own
  "don't over-build" instruction.
- **Message translation** — `POST
  /api/conversations/:conversation_id/messages/:id/translate` (body:
  `target_language`), `Api::Conversations::MessagesController#translate`.
  `GoogleTranslateService` calls Google Cloud Translate's v2 REST API
  (API-key auth, `faraday`, matching every other outbound HTTP call in
  this codebase). Caches the result in
  `content_attributes['translations'][target_language]` — a repeat
  request for the same language returns the cached value with no second
  API call. **Untested / placeholder credentials**, same caveat as every
  Phase 2/3 provider integration: `GOOGLE_TRANSLATE_API_KEY` is a blank
  placeholder in `.env.example`, nothing has been registered with Google
  Cloud, this has never been exercised against the real API.
- **Instagram story mentions/replies** — `Api::WebhooksController`'s
  existing `process_messenger_event!` (shared by Facebook Messenger and
  Instagram DMs) now also recognizes Instagram's story-mention
  (`message.attachments[].type == "story_mention"`) and story-reply
  (`message.reply_to.story`) payload shapes. Stores `story_sender`/
  `story_id` (+ `story_reply` when it's a reply rather than a mention)
  in the new incoming message's `content_attributes`, and — when the
  payload carries a story media URL — builds a synthetic attachment
  using `Attachment`'s existing `story_mention` file_type (already in
  the enum, previously unused), same already-hosted-CDN-URL pattern
  regular Instagram DM attachments already use. No-op for ordinary DMs
  and for Facebook Messenger events (neither payload shape appears
  there), so this is purely additive to the existing shared method.
- **Telegram genuine-edit** — `Api::WebhooksController#telegram` now
  branches on `params[:edited_message]` (Telegram's Bot API sends this
  key, not `message`, when a user edits a previously-sent message):
  `#process_telegram_edit!` looks up the existing `Message` by
  `source_id` scoped to the inbox and updates its `content` in place,
  rather than creating a new row. This also fixes a latent gap in
  inbound Telegram message creation itself: messages created via the
  normal `message` path previously never stamped `source_id` at all, so
  there was nothing for an edit to correlate against — inbound Telegram
  messages now get `source_id` set to `"<chat_id>:<message_id>"`
  (composite, not bare `message_id`: Telegram's `message_id` is only
  unique *within* a chat, not globally per bot, so a bare `message_id`
  risked colliding with the `(inbox_id, source_id)` unique index the
  first time two different chats on the same bot both had, say, a
  "message #5").

## Cross-channel & inbox infrastructure (Phase 7)

The seventh and last build phase, cutting across every channel/inbox
concern shipped so far rather than adding a new one. Eight pieces, same
"port what Chatwoot actually does, adapt what this service's
architecture can't do as-is, document the rest" spirit as every phase
above.

1. **`Reauthorizable`, scoped down** — `app/models/concerns/`
   (previously empty; this is the first file in it) now has
   `Reauthorizable`, mixed into the four Phase 2 OAuth/token-based
   channels (`Channel::Whatsapp`/`Channel::FacebookPage`/
   `Channel::Instagram`/`Channel::Telegram`). `authorization_error!`
   counts consecutive provider-auth failures in Redis (via
   `RedisAlfred`, which gained `incr`/`expire` for this) and flips a new
   `reauthorization_required` column (migration
   `20260909000006_add_reauthorization_required_to_channels.rb`) once a
   per-class-overridable `authorization_error_threshold` (`class_attribute`,
   default 5) is hit; `authorization_error_count_reset!` clears both on
   a successful call. Chatwoot's real version also sends an admin
   notification once the flag flips — **not built here**, same
   "no local Users table, no notification/mailer system" reasoning as
   everywhere else in this README (plan §3a) — this is the counting +
   flag half only, documented in the concern's own header comment as
   the deliberately scoped-down version. Nothing yet calls
   `authorization_error!` from a real provider response (that wiring —
   deciding which HTTP statuses/error shapes per provider mean
   "reauthorize", vs. a transient failure — is its own follow-up, not
   built in this pass); the mechanism is in place for a later phase to
   call into.
2. **`BaseChannelSendService`** (`app/services/base_channel_send_service.rb`)
   — a shared template method (`#send_text!`, calling a subclass's
   `#send!`) extracted from the near-identical guard/rescue code every
   outbound *Service duplicated. Refactored onto it:
   `WhatsappCloudApiService`, `TelegramBotApiService`,
   `FacebookMessengerService`, `InstagramMessengerService`,
   `BandwidthSmsService`, `TwilioSmsService`, `InfobipWhatsappService`,
   `InfobipRcsService` — every external interface is unchanged (`Channel::Xxx#deliver_message!`
   still calls `.new(channel: self).send_text!(message)` exactly as
   before). **`EmailSmtpService` was deliberately left un-refactored** —
   its constructor takes `message:` at initialization rather than at
   send time, and its public entrypoint is `#perform`, not
   `#send_text!`; reshaping that one outlier's call shape to fit a
   template built around the other eight wasn't worth it. A real bug
   was found and fixed while extracting this: `Api::Conversations::
   MessagesController#deliver_to_channel!` was pushing **private/
   internal notes out to the outside provider** — it never checked
   `message.private?` before calling `channel.deliver_message!`. Fixed
   in two places: the authoritative fix, in `#deliver_to_channel!`
   itself (covers every channel, `EmailSmtpService` included), plus a
   defensive `#deliverable?` guard inside `BaseChannelSendService` for
   any future direct caller of the eight refactored services.
   `EmailSmtpService` also picked up its own explicit private-note guard
   and a rescue-to-failed-status handler (it previously had **no**
   failure handling at all — an SMTP error raised straight out with
   nothing recorded on the message).
3. **WhatsApp dual-provider support** — `Channel::Whatsapp` gained a
   `provider` column (`"whatsapp_cloud"` default, or
   `"whatsapp_360dialog"`; migration
   `20260909000007_add_provider_to_channel_whatsapp.rb`, which also adds
   an encrypted `d360_api_key`) and `#provider_service`, resolving to
   `WhatsappCloudApiService` or the new `Whatsapp360DialogService`
   (`app/services/whatsapp_360dialog_service.rb` — same
   `send_text!`/`media_url` interface, `D360-API-KEY` header auth
   instead of a Bearer token, hitting 360dialog's Cloud-API-compatible
   v2 product). `#deliver_message!` now calls `provider_service.new(...)`
   instead of hardcoding the Cloud API service. **Inbound webhook
   parsing was NOT changed**, and that's a deliberate, documented
   deferral, not an oversight: `Api::WebhooksController#whatsapp_receive`
   assumes a `entry[].changes[].value.metadata.phone_number_id` envelope,
   which 360dialog's v2 product mirrors — but 360dialog's classic/
   on-premise API sends a completely different flat
   `{"messages": [...], "contacts": [...]}` shape with no
   `phone_number_id` to resolve the channel by at all. Which shape a
   real 360dialog account actually sends depends on which 360dialog
   product tier it's provisioned on — unknown and unverifiable without a
   real account (same placeholder-credentials-scaffold caveat as every
   provider integration in this README) — so provider-aware inbound
   branching is left as a followup, flagged in `whatsapp_receive`'s own
   header comment.
4. **WhatsApp Embedded Signup + template sync scaffold** — matches
   Phase 2's "real code calling real Meta endpoints, but only works once
   real credentials replace the `.env.example` placeholders" framing
   exactly. `MetaEmbeddedSignupService` exchanges an Embedded-Signup
   OAuth `code` for an access token via `GET /oauth/access_token`, then
   resolves the connected phone number's display info — surfaced as
   `POST /api/inboxes/whatsapp_embedded_signup` (collection-level; it
   deliberately doesn't create the `Inbox`/`Channel::Whatsapp` itself —
   the frontend feeds the result into a normal `POST /api/inboxes` call
   afterward). `WhatsappMessageTemplate` (migration
   `20260909000008_create_whatsapp_message_templates.rb`:
   `company_uuid`, `channel_whatsapp_id`, `name`, `category`,
   `language`, `status`, `components` jsonb) + `WhatsappTemplateSyncService`
   pull a WABA's templates from `GET /{business_account_id}/message_templates`
   and upsert them, via `POST /api/inboxes/:id/sync_whatsapp_templates`.
   Both untestable without real `META_APP_ID`/`META_APP_SECRET` — same
   caveat as every Phase 2 integration.
5. **Email OAuth fetch + IMAP polling + threading strategies** —
   `lib/tasks/fetch_imap_emails.rake` (`bin/rails email:fetch_imap`),
   same rake-not-job pattern as `auto_resolve.rake`/`sla.rake`: for every
   `Channel::Email` with `imap_enabled`, connects via `Net::IMAP`
   (**new Gemfile dependency, `gem "net-imap"`** — removed from Ruby's
   default gems as of 3.4, this Gemfile pins `ruby '3.4.4'`; `bundle
   install` needs to run for real, same as `liquid`/`commonmarker`/
   `redis` before it), fetches `UNSEEN` messages, and builds an inbound
   Message from each one. That last part reuses, rather than
   duplicates, `Api::WebhooksController#email`'s own logic: its private
   `find_or_create_conversation!`/`create_incoming_message!`/
   `reuse_conversation?` methods are now thin delegators to a new
   `InboundMessageBuilder` service (`app/services/inbound_message_builder.rb`)
   the rake task calls directly — every existing webhook call site is
   unchanged. **Email-OAuth (Microsoft/Google) fetch is explicitly NOT
   built.** `Channel::Email#provider` already existed as a real column
   (confirmed against `db/schema.rb`); the rake task checks it and, for
   `"google"`/`"microsoft"`, logs `"OAuth fetch not implemented,
   skipping"` and moves on rather than attempting raw IMAP against an
   account that has very likely disabled password auth entirely once
   OAuth is configured. Building real Google/Microsoft OAuth token-
   refresh + Gmail/Graph API fetch is a large scope addition, deliberately
   deferred — **this is a real, standing gap**, not a solved problem,
   flagged here and in the rake task's own header comment; a
   `Channel::Email` configured for Google/Microsoft workspace mail gets
   NO inbound fetch at all from this build today (only genuinely inbound
   push-based providers hitting `POST /api/webhooks/email/:email`
   directly still work). Threading strategies: `Api::WebhooksController#email`
   used a single flat contact-based conversation lookup before this;
   `InboundMessageBuilder#find_or_create_email_conversation!` now tries,
   in order, an In-Reply-To-header lookup, then a References-header
   lookup (both matched against a new `external_source_ids["email_message_id"]`
   value stamped on each inbound email `Message` — the `messages.
   external_source_ids` jsonb column already existed, just unused for
   email), before falling back to the original contact-based lookup
   unchanged.
6. **Inbox-level configurable outbound webhooks** — `Webhook` (migration
   `20260909000009_create_webhooks.rb`: `company_uuid`, nullable
   `inbox_id` — null means account-wide — `url`, `subscriptions` jsonb
   array of event names) + full CRUD via `Api::WebhooksConfigController`
   (`GET/POST /api/webhook-configs`, `PUT/DELETE /api/webhook-configs/:id`).
   **This is a different feature from `Api::WebhooksController`**, which
   handles INBOUND provider webhooks (WhatsApp/Facebook/Telegram/SMS/
   Twilio/Infobip delivering messages INTO this app) — the naming was
   deliberately kept apart (`WebhooksConfigController`, a distinct
   `/api/webhook-configs` path) specifically because of that collision
   risk; see both controllers' header comments and the `Webhook`
   model's for the full three-way distinction, which also covers
   `EventPublisher` (the always-on internal NATS pipe to `socket-api` —
   not configurable per company, a third unrelated "webhook-ish"
   concern in this codebase). Delivery is `WebhookDeliveryService`
   (`app/services/webhook_delivery_service.rb`): given an event name +
   payload, finds matching company-wide + inbox-specific `Webhook` rows
   and `POST`s the payload via Faraday with a 5-second timeout,
   fire-and-forget in a `Thread.new` block — mirrors `EventPublisher`'s
   own pattern and error-handling style exactly, on purpose. Wired in
   alongside every existing `EventPublisher.xxx` call (never replacing
   it — the two are independent side effects): `Conversation`'s
   assignment-activity callback, `Api::ConversationsController#create`/
   `#update_status`, `Api::Conversations::MessagesController#create`,
   `Api::BulkActionsController#apply_status!`, and
   `InboundMessageBuilder#find_or_create_conversation!`/
   `#create_incoming_message!` (covering every inbound-webhook-created
   conversation/message too, Phase 7 task #5's extraction above).
7. **Inbox avatar** — `has_one_attached :avatar` on `Inbox` (same
   ActiveStorage/local-disk mechanism `Attachment` already uses, no new
   migration needed — it's the existing polymorphic
   `active_storage_attachments` table). Validated content-type allowlist
   (`image/jpeg`/`image/png`/`image/gif`) and a 15MB size cap — Chatwoot's
   real per-account-logo limit wasn't confirmable without a live
   Chatwoot instance to check against, so 15MB is a documented judgment
   call, not a ported value (see `Inbox::AVATAR_MAX_SIZE_MB`'s comment).
   `Inbox#avatar_url` follows `Attachment#file_url`'s exact "own
   controller action instead of `rails_blob_url`" pattern (this
   `api_only` app doesn't load the full `ActionController::Base` stack
   ActiveStorage's own file-serving controllers need). Three new
   `Api::InboxesController` actions, all on `/api/inboxes/:id/avatar`:
   `GET` streams the file (`#avatar`), `POST` attaches/replaces it
   (`#upload_avatar`, multipart body key `avatar`; runs the content-type/
   size validation explicitly via `#valid?` since `ActiveStorage#attach`
   persists independent of the parent record's own save, and purges the
   just-attached blob again on a rejection), `DELETE` removes it
   (`#destroy_avatar`).
8. **`Macro`** — Chatwoot's canned-response-and-more mechanic: a named,
   saved list of actions an agent runs against a conversation in one
   click. `Macro` (migration `20260909000010_create_macros.rb`:
   `company_uuid`, `name`, `actions` jsonb array of
   `{"action_name":, "action_params": {...}}`) + full CRUD via
   `Api::MacrosController` (`GET/POST /api/macros`,
   `PUT/DELETE /api/macros/:id`), matching `Api::CustomFiltersController`'s
   exact shape — unlike `CustomFilter`, a `Macro` isn't scoped to the
   creating agent, matching Chatwoot's own account-wide Macro visibility.
   `MacroExecutionService#perform(conversation)` dispatches each action:
   `add_private_note`/`send_message` build a `Message` directly
   (`conversation.messages.create!`, no `Api::Conversations::
   MessagesController` round-trip — attachments/reply-to/translation
   aren't macro-action concerns) and, for a non-private `send_message`,
   also attempt outbound channel delivery (a deliberately minimal
   version of `#deliver_to_channel!` that skips `MessageWindowService`'s
   24-hour WhatsApp check — a macro send outside that window still just
   ends up `failed` via `MessageStatusUpdateService`, same end state);
   `add_label` reuses `ConversationLabel.find_or_create_by!`, the same
   pattern `Api::BulkActionsController#apply_labels!` already
   established; `assign_agent` calls `Conversation#assign_agent!`
   directly. Execution is `POST /api/conversations/:conversation_id/
   macros/:id/execute` (`Api::Conversations::MacrosController`) —
   nested under conversations rather than a flat `POST /api/macros/:id/
   execute` with a `conversation_id` body param, matching this repo's
   existing precedent for a conversation-scoped action on an otherwise
   independent resource (`Api::Conversations::AssignmentsController`/
   `ParticipantsController`); `Macro` CRUD itself stays flat, matching
   `CustomFilter`.

**A pre-existing issue surfaced while doing this phase, not caused by
it:** `db/schema.rb` (checked in at `version: 2026_09_08_000010`) is
stale relative to `db/migrate/` — every migration from Phase 2's
WhatsApp/Facebook/Instagram/Telegram tables onward, through all of SLA
policies (Phase 5) and message threading (Phase 6), is missing from it.
This didn't block writing Phase 7's migrations (they're plain
`add_column`/`create_table` calls against table names confirmed by
reading the actual migration files, not `db/schema.rb`), but
`bin/rails db:schema:load` against the checked-in `schema.rb` today
would NOT produce a database matching current `db/migrate/` — only
`bin/rails db:migrate` (replaying every migration from scratch) would.
Regenerating `db/schema.rb` needs the same real Ruby/bundler boot this
README has flagged as missing since Phase 2 (see Verification status
below) — `bin/rails db:schema:dump` after a real `bin/rails db:migrate`
run. Flagging this explicitly rather than silently leaving it for
whoever runs this next.

**Not yet re-verified via a real boot** — see Verification status
below, unchanged from every phase before this one.

## Real contact-api integration (Phase 7 follow-up)

A real gap found by directly comparing this repo's behavior against
what it claimed: every inbound webhook was storing the raw provider
address — a phone number, a Telegram chat id, whatever the provider
sent — directly as `contact_uuid`, without ever calling contact-api.
`contact_uuid` looked like it meant "a real contact-api contact id" but
never was one.

Fixed for the channels where it's actually fixable: `ContactApiService`
calls contact-api the same way default-api's own
`src/services/ContactApiService.ts` does (same `X-Tenant-company_uuid`/
`X-User-uuid`/`X-db-name` headers contact-api's `ContactAuth` middleware
requires), looking up by phone (`contact/info`) and creating
(`contact/upsert`) when no contact exists yet. Wired into
`InboundMessageBuilder#find_or_create_conversation!` via a new
`identifier_type: :phone` flag, set on the actual call sites for
WhatsApp (Meta Cloud API — including resolving the sender's display
name from the webhook's `contacts[].profile.name`), WhatsApp Infobip,
RCS Infobip, SMS (Bandwidth), and Twilio SMS. A contact-api failure
(unreachable, misconfigured `CONTACT_API_URL`) falls back to the old
raw-address behavior with a logged warning, rather than turning a
webhook delivery into a 5xx over a secondary enrichment call.

**Real, checked-against-the-source constraint, not a shortcut taken
here:** every contact-CREATING endpoint on contact-api
(`contact/upsert`, `contact/sync`, `contact/add/ai`) hard-requires a
phone number (`src/schemas/Contact.ts`'s Joi validators). There is no
contact-api endpoint that creates a contact from an email address or an
opaque per-provider id alone. So Facebook/Instagram/Telegram (PSID/
IGSID/chat id — not phone numbers) and Email (an address, not a phone)
deliberately keep the pre-existing raw-passthrough `contact_uuid`
behavior — stuffing a non-phone identifier into contact-api's phone
field to force a match would be worse than the honest gap. Fixing this
for real needs a new contact-api endpoint; it's called out in the
gap-list doc, not silently worked around here.

**Web Widget** got the one piece of this that was completely missing
before: Chatwoot-parity anonymous contact creation. There was no
anonymous-contact path at all — the message-send action simply demanded
the caller already had a `contact_uuid`. Now there's
`POST /api/webhooks/web-widget/:website_token/contacts`, meant to be
called once per browser session before the first message: given a
`phone` (from the widget's pre-chat "collect" form), it resolves a real
contact-api contact the same way every other phone-keyed channel does;
otherwise it returns a random local id (`SecureRandom.uuid`), matching
Chatwoot's own random `pubsub_token` for anonymous visitors — not a
contact-api record, for the same phone-required reason above. The
existing message-send action (`POST /api/webhooks/web-widget/
:website_token`) now treats `contact_uuid` as optional and bootstraps
one inline if it's missing, so a simpler one-call integration still
works; `email`/`name` from the collect form, if given without a phone,
are kept on the incoming message's `additional_attributes` rather than
silently dropped. The widget SDK persisting the returned `contact_uuid`
client-side (localStorage) and resending it on every message —
Chatwoot's own real flow — is frontend work and out of scope here (plan
§1/§3).

Two small pieces of plumbing this needed, since inbound webhooks run
with no authenticated `Current` at all (no bearer token — see each
controller's own header comment) and contact-api's own `ContactAuth`
hard-requires a tenant `db_name`: `Current` gained a `:db_name`
attribute (set in `ApplicationController#authenticate_request!` from
the verify-token response, same trust already placed in every other
field there — see `Current`'s own comment on why this is an
assumption, not a confirmed fact, given the broader auth caveat below),
and `inboxes` gained `db_name`/`created_by_user_uuid` columns, captured
once at inbox-creation time (`Api::InboxesController#create`, an
authenticated request) and read back by later, unauthenticated inbound
webhooks for that inbox.

**Worth flagging plainly, found while wiring this up, not something
this fix caused:** `/v2/verify-token` — the endpoint `inbox-api`'s
entire auth chain (`AuthenticationService`) and `chat-api`'s
`AuthVerifier` both call — could not be found implemented anywhere in
`default-api`'s actual routes (checked directly: no `/v2/*` mount
exists there besides `/api/v2/ai`). Either it lives behind a
differently-configured `AUTHENTICATION_API_URL` this pass didn't have
visibility into, or this whole auth chain has never actually worked.
Worth confirming before relying on any of this — including this
feature's own `Current.db_name` — against a live environment.

**Untested**, same as everything since Phase 2: `ruby -c` (clean sweep)
plus manual review against contact-api's real source
(`ContactController.ts`/`ContactRepository.ts`/`ContactAuth.ts`/
`Contact.ts` schemas, read directly, not guessed), no real
`bundle install`/boot, no real call ever made to a running contact-api.

## Telegram real integration (Phase 8)

Phase 2 shipped `Channel::Telegram` as a placeholder-credentials
scaffold, deliberately: no live `getMe` validation on create, no
`setWebhook` registration (see that Phase's own section above and
`Channel::Telegram`'s pre-Phase-8 header comment, kept in git history).
This phase closes that gap for Telegram specifically — WhatsApp got the
same treatment earlier (Phase 7, task #4's Embedded Signup); Telegram is
simpler (no OAuth, one static bot token) so it's one small service
instead of a whole popup/token-exchange flow.

`TelegramChannelSetupService` (`app/services/telegram_channel_setup_service.rb`)
runs inside `Api::InboxesController#create_channel!`, before the
`Channel::Telegram` row is ever saved: `GET /getMe` verifies the token
is real and reads back the bot's own `@username` (raises `SetupError` ->
`create` action rescues it into a 422 with Telegram's own error
description, same shape as every other validation failure this API
returns); `POST /setWebhook` then registers
`POST /api/webhooks/telegram/:bot_token` (`Api::WebhooksController#telegram`,
already real since Phase 2 — only the registration step was missing)
with Telegram, non-fatal on failure (logged, doesn't block channel
creation — same reasoning as `MetaEmbeddedSignupService#subscribe_app!`).
The webhook URL is built via
`Rails.application.routes.url_helpers.api_webhooks_telegram_url`, using
`FRONTEND_URL` as the host — same "public host this service is
reachable at" env var `Inbox#avatar_url`/`Attachment#file_url`/
`TwilioSmsService`'s status-callback URL already use, despite the name
(see `.env.example`'s comment on it); it needs to be a real internet-
reachable URL for Telegram's `setWebhook` call to succeed and for
Telegram to ever be able to actually deliver a webhook back, which
`http://localhost:3002` (the `.env.example` default) is not — same
untested-without-real-infra caveat as every provider integration in this
README.

The returned `@username` becomes `Channel::Telegram#bot_name` (a column
that existed since Phase 2 but was unused until now) and, since
`telegram-step.tsx` (the frontend's dedicated Telegram create-step, no
Inbox Name field by design — matches the reference UI it was built
against) never sends one, the `Inbox#name` itself too
(`Api::InboxesController#default_inbox_name`, `"Telegram (@username)"`,
falling back to plain `"Telegram"` if Telegram's `getMe` didn't return a
username) — every other channel type's create flow is unchanged, still
requires the client to supply a name.

**Untested**, same as every provider integration in this README:
`ruby -c` (clean sweep) plus manual review against Telegram's own Bot
API docs (`getMe`/`setWebhook` request & response shapes), no real
`bundle install`/boot, no real bot token, no real call ever made to
Telegram's API.

## SMPP Gateway management (Phase 9)

Bulk-SMS SMPP bind management (`smpp-gateway-management-implementation-plan.md`),
built per its three architecture-decision answers (confirmed with the
user before this build): `SmppGateway` is platform-wide, not tenant-scoped
(no `company_uuid` -- matches `mcm-repos/smpp-gateway`'s own Node code,
which has no tenant concept anywhere, and admin-portal's other global-infra
resources like Carrier/Plan/Rate); admin-portal reaches this service only
through default-api's thin `Admin::SmppGatewayController` proxy, never
directly (same `PRIVATE_CALL_SECRET` service-to-service tier
`Api::Internal::ProvisioningController` already uses); and the DLR/
submit-outcome webhook is plumbing only -- events are logged generically
(`SmppGatewayEvent`), deliberately NOT resolving the `recipientId` a real
event carries to any recipient/campaign table, since this app has
excluded that heavy bulk-SMS infra since Phase 3.

Three new auth-bearing endpoints, each on its own tier because each
caller is different:

- `Api::Internal::SmppGatewaysController` (`/api/internal/smpp_gateways`,
  full CRUD + collection `test`/`status` actions) -- the
  `InternalServiceAuthenticatable` concern (Bearer `PRIVATE_CALL_SECRET`),
  same tier `Api::Internal::ProvisioningController` uses. That controller
  was refactored onto the same concern in this phase (no behavior change --
  it's the same fail-closed check, just shared instead of duplicated).
  Every create/update pushes the row's config to `mcm-repos/smpp-gateway`
  (`SmppGatewayConfigPushService#push`, `POST /config` on that service);
  every destroy calls `#remove` (`DELETE /config/:id`) FIRST and aborts
  the destroy if that fails, so a row never disappears out from under a
  still-live bind. A push failure does not fail the create/update itself
  -- `sync_status`/`last_sync_error` on the row surface it instead of
  losing the admin's form input.
- `Api::Internal::SmppGatewayConfigsController` (`GET
  /api/internal/smpp/gateway/config`) -- the endpoint `mcm-repos/smpp-gateway`
  itself pulls at boot (its `src/services/chatwoot.js#fetchConfig`,
  `CHATWOOT_CONFIG_URL`). NOT the `InternalServiceAuthenticatable` tier --
  confirmed against that service's real client code, this pull sends a
  bare `Api-Access-Token` header with no `Bearer` scheme, so this
  controller checks that header against its own `SMPP_GATEWAY_BOOT_TOKEN`
  directly. Returns every gateway including disabled ones (`enabled:
  false` still gets sent -- `manager.js#applyConfig` reads that flag
  itself to decide whether to keep a session bound; filtering disabled
  rows out here would make "disable" indistinguishable from "delete" on
  the Node side).
- `Api::SmppGatewayWebhookController` (`POST /api/webhooks/smpp_gateway`)
  -- DLR/submit-outcome events from that same service's
  `src/services/outcome_reporter.js` (`CHATWOOT_WEBHOOK_URL`). Same
  standalone-controller shape as `Api::FacebookWebhookController`/
  `Api::InstagramWebhookController`, own bare-header auth
  (`api-access-token` against `INTERNAL_SERVICE_SECRET`) for the same
  reason as the config-pull endpoint above. Backgrounds each event via
  `Webhooks::SmppGatewayEventsJob` -> `SmppGatewayEvent.record!` -- a flat
  audit log, not a real recipient/campaign resolution (see that
  migration's own header comment for why).

All three routes live inside the existing `namespace :api, path: "api"`
block in `config/routes.rb` -- so the real paths carry the `/api` prefix
that this app's `Api::WebhooksController` etc. already use, which the
plan doc's own first draft had gotten wrong (`smpp-gateway`'s `.env` was
also fixed to match: `CHATWOOT_CONFIG_URL`/`CHATWOOT_WEBHOOK_URL` now
point at `http://host.docker.internal:3002/api/...`, not the stale
`:3000` / no-`/api` values it shipped with).

`SmppGateway` (`app/models/smpp_gateway.rb`) encrypts `password` at rest
(`encrypts :password`, this app's existing per-tenant channel-secret
convention) and mirrors the exact payload shape
`mcm-repos/smpp-gateway`'s own `manager.js#applyConfig` reads
(`id/host/port/systemId/password/systemType/bindType/enabled`) via
`#gateway_config_payload`. Load-balancing columns (`weight`,
`traffic_percentage`, `window_size`, from
`floatchat-feature-inventory.md`'s "weighted-random gateway picker,
traffic-percentage rebalancer") are persisted but not yet consumed by
`mcm-repos/smpp-gateway`'s own Node side -- that service doesn't read
them anywhere today.

**Untested**, same as every provider integration in this README:
`ruby -c` (clean sweep) on every new/changed file plus manual review
against `mcm-repos/smpp-gateway`'s own real client code and its real
dev `.env` secrets; no `bundle install`/boot available in this
environment (no `bundle`/`docker` on this machine), so `db/schema.rb`
was hand-updated to match the new migrations rather than generated by a
real `rails db:migrate` run -- worth a real migrate-and-boot pass before
relying on this in an actual environment.

## Stack

Rails 7.1 (API-only, `config.api_only = true`), PostgreSQL 16, Redis 7,
Puma. `ActiveStorage` is loaded (attachments only — local disk service);
no ActionCable/ActionMailer beyond that — realtime goes over NATS to
`socket-api` (plan §5), not Rails' own websocket layer, and agent
presence is an explicit ping endpoint rather than a websocket heartbeat
(see above).

## Running locally

```bash
cp .env.example .env   # fill in AUTHENTICATION_API_URL at minimum;
                        # META_APP_ID/SECRET/WEBHOOK_VERIFY_TOKEN only
                        # matter once Phase 2 channels go live (plan §6a)
docker compose up --build
```

Or without Docker (needs Ruby 3.4.4 + a local Postgres):

```bash
bundle install
bin/rails db:prepare
bin/rails server -p 3002
```

`.env` is auto-loaded here via `dotenv-rails` (dev/test group only --
the Docker path above doesn't need it, `docker-compose.yml` already
does `env_file: .env`), so there's no separate `export $(cat .env |
xargs)` step -- just `cp .env.example .env`, fill it in, and the
values above will resolve.

**Phase 6 also adds two new Gemfile dependencies** (`liquid`,
`commonmarker` — see the Phase 6 section above) that were never
resolved by `bundle install` in this environment either, for the same
"no working Ruby 3.4.4/bundler available" reason as everything else
below — a real `bundle install` needs to pull them in before Phase 6's
Liquid templating / Markdown rendering paths can load at all.

**Phase 7 adds one more new Gemfile dependency** (`net-imap` — see the
Phase 7 section's task #5 above), same unresolved-by-a-real-`bundle
install` caveat. Same again for `dotenv-rails`, added this pass purely
for local-dev convenience (see "Running locally" above) — not resolved
by a real `bundle install` either. `Gemfile.lock`, notably, is stale even relative to
Phase 1/2 — its `DEPENDENCIES` list is missing `redis`/`liquid`/
`commonmarker` already (added in Phases "exact functionality" and 6
respectively) despite `net-imap` itself already appearing in the
locked `GEM` specs section (pulled in transitively via `mail`/
`actionmailer`, at whatever version bundler resolved for THIS
Gemfile's dependency tree the last time the lockfile was actually
regenerated) — one more sign this lockfile needs a real `bundle
install`/`bundle lock` pass before this ships, not just a Gemfile edit.

**Verification status:** the Phase 1 scaffold (+ Teams) has been booted
for real via `docker compose up --build` against a live Postgres —
`bundle install`, `bin/rails db:prepare`, and `puma` all come up clean.
Everything since then — Phase 2 (WhatsApp/Facebook/Instagram/Telegram)
through Phase 7 (cross-channel/inbox infrastructure) — has only been
verified with `ruby -c` (every `.rb`/`.rake` file in this repo passes)
plus manual code review against Floatchat-web-app's real source, not a
real boot. No Ruby 3.4.4/bundler was available to actually run `bundle
install`/`bin/rails db:prepare`/boot the server in the environment this
was built in, across all seven phases. **`docker compose up --build`
against a live Postgres + Redis is the real next test** — in
particular: the new `redis` gem resolves and connects, the
ActiveStorage migration + local disk service work end-to-end (upload →
`file_url` → download, now exercised by the inbox avatar too), the
new `conversations`/`messages` columns (`muted_at`, `external_error`,
`assignee_last_seen_at`, `waiting_since` already existed) migrate
cleanly, the round-robin/presence Redis keys behave as expected under
concurrent requests, and — Phase 7 specifically — `db/schema.rb` gets
regenerated for real (see that phase's own flagged staleness issue
above) and every new migration (`reauthorization_required`, WhatsApp
`provider`/`d360_api_key`, `whatsapp_message_templates`, `webhooks`,
`macros`) actually applies cleanly against a live Postgres, none of
which has been possible to confirm without that boot.

## Auth

Every route except `/health` requires a bearer token issued by
`default-api`. `ApplicationController#authenticate_request!` forwards it
to `default-api`'s `/v2/verify-token` and sets `Current.company_uuid` /
`Current.user_uuid` / `Current.site_uuid` for the request — see
`app/models/current.rb` and `app/services/authentication_service.rb`.

## API documentation (Swagger / OpenAPI)

A complete, hand-authored OpenAPI 3.0 spec lives at
`public/swagger/v1/swagger.yaml` — every route in `config/routes.rb` (all
~35 authenticated `/api/*` actions and all ~15 public inbound-webhook/CSAT
routes), written directly from each controller's real params/response
shape rather than generated from a running server or a test suite (no
working Ruby/bundler in the environment this was built in, same
limitation as everything else — see Verification status below).
Validated with `openapi-spec-validator`; every `$ref` resolves.

Served two ways, matching `default-api`'s own `/api-docs`
(`swagger-ui-express`) convention as closely as this app can without
adding an unverifiable Gemfile dependency:

- `GET /api-docs` — a small static HTML page (`public/api-docs/index.html`)
  loading Swagger UI from cdnjs and pointing it at the spec below. A plain
  `proc` route (`config/routes.rb`), same pattern as this app's own
  `/health` check — no `rswag`/`swagger-ui-express`-equivalent gem added,
  since neither could be installed/verified in this environment.
- `GET /swagger/v1/swagger.yaml` — the raw spec file, served by Rails'
  own static-file middleware (`public/`). `config.public_file_server.enabled`
  is now set explicitly in `config/environments/production.rb`, since this
  app's Docker setup runs Puma directly with no nginx/static-file sidecar
  in front of it to serve `public/` otherwise.

**Not yet verified against a real boot** (same caveat as everything since
Phase 2): the YAML itself is confirmed valid OpenAPI, but whether Rails
actually serves both routes as written — particularly whether
`config.public_file_server.enabled`'s framework default would have been
enough without the explicit line above — hasn't been checked against a
running server.

## API surface (Phase 1 + Phase 2 + exact-functionality pass)

**Inboxes**
- `GET/POST /api/inboxes`, `PUT/DELETE /api/inboxes/:id`,
  `POST /api/inboxes/:id/regenerate_token` — `channel_type` now also
  accepts `Channel::Whatsapp`/`Channel::FacebookPage`/`Channel::Instagram`/
  `Channel::Telegram`/`Channel::Sms`/`Channel::TwilioSms`/
  `Channel::WhatsappInfobip`/`Channel::RcsInfobip`
- `GET /api/inboxes/:inbox_id/members`,
  `POST/PUT/DELETE /api/inboxes/:inbox_id/members` (body: `user_uuids: []`)
  — agent access control; membership also drives the round-robin
  auto-assignment queue (`InboxMember`'s `after_create`/`after_destroy`)
- `PUT /api/inboxes/:id` with a `working_hours: [{day_of_week:, closed_all_day:,
  open_all_day:, open_hour:, open_minutes:, close_hour:, close_minutes:}, ...]`
  array bulk-replaces the week; `GET /api/inboxes/:id/weekly_schedule` reads
  it back — backs the `working_hours_enabled`/`out_of_office_message` fields
  that now actually drive the out-of-office auto-reply
- `PUT /api/inboxes/:id` (Phase 4) now also accepts `enable_email_collect`
  (Web Widget email-collect on/off), and `auto_resolve_after` (minutes),
  `auto_resolve_message`, `auto_resolve_label_id` — consumed by
  `bin/rails auto_resolve:run` (`lib/tasks/auto_resolve.rake`), an
  external-cron-invoked rake task, not an endpoint — see the Phase 4
  section above
- `PUT /api/inboxes/:id` (Phase 5) now also accepts `sla_policy_id` —
  this inbox's default SLA policy, inherited by a conversation created on
  it that doesn't set one explicitly — see the SLA policies section above
- `POST /api/inboxes/whatsapp_embedded_signup` (Phase 7, task #4;
  collection-level, body: `code`, `phone_number_id`) — WhatsApp Embedded
  Signup token-exchange scaffold (`MetaEmbeddedSignupService`); doesn't
  create the inbox itself, see the Phase 7 section above
- `POST /api/inboxes/:id/sync_whatsapp_templates` (Phase 7, task #4) —
  pulls a `Channel::Whatsapp` inbox's approved templates from Meta's
  Graph API into `WhatsappMessageTemplate` rows
  (`WhatsappTemplateSyncService`); both this and
  `whatsapp_embedded_signup` above are real code, untestable without
  real Meta credentials, same Phase 2 caveat
- `GET/POST/DELETE /api/inboxes/:id/avatar` (Phase 7, task #7) — inbox
  avatar upload (multipart body key `avatar`)/fetch/removal,
  ActiveStorage-backed, same "own controller action, not
  `rails_blob_url`" pattern as `Api::AttachmentsController#download`

**Conversations**
- `GET /api/conversations` — `ConversationFinder`-parity list view.
  Filters: `inbox_id`, `team_id`, `status`, `assignee_uuid`,
  `assignee_type` (`me`/`unassigned`/`assigned`, alongside the raw
  `assignee_uuid` filter), `mentioned=true` ("conversations I'm mentioned
  in"), `q` (free-text, ILIKE against `messages.content`, index-backed by
  the existing `idx_messages_content_trgm` GIN trigram index),
  `conversation_type=unattended` (most-recent message on the conversation
  is still incoming/from-the-contact) or `=participating` (caller is a
  `ConversationParticipant`). `sort_by`: `last_activity_at` (default),
  `created_at`, `priority`, `waiting_since` (NULLS LAST where either can
  be null). Response `meta` now also carries `mine_count`/
  `unassigned_count`/`assigned_count`/`all_count`, computed off every
  active filter except the assignee ones (see
  `Api::ConversationsController#index` for the exact semantics). `#filter`
  (below) is untouched by any of this.
  `GET /api/conversations/:id`,
  `POST /api/conversations/filter` (body: `payload: [...]`, the same
  condition-list shape a saved `CustomFilter#query` holds — see
  `ConversationFilterService`)
- `POST /api/conversations` — agent/API-initiated conversation creation
  (as opposed to the contact-initiated path every
  `Api::WebhooksController` inbound handler already covers). Body:
  `inbox_id` (required), either `contact_inbox_id` or `contact_uuid` (+
  optional `source_id`, defaulting to `contact_uuid`) to find-or-create
  the `ContactInbox` — same lookup `Api::WebhooksController#find_or_create_conversation!`
  already uses — plus optional `assignee_uuid`, `team_id`, `sla_policy_id`
  (Phase 5; falls back to the inbox's default if omitted), `additional_attributes`,
  `custom_attributes`. No initial-message param:
  send the first outgoing message via the existing
  `POST .../messages` endpoint on the created conversation instead of
  duplicating that endpoint's attachment/delivery/messaging-window logic
  here.
- `PATCH /api/conversations/:id/status` (body: `status`, optional
  `snoozed_until`; omitting `status` toggles open↔resolved) — reopening to
  `open` as an agent self-assigns, matching Chatwoot exactly (no
  blank-assignee guard). Every status change now also posts an activity
  message (`Conversation#create_status_change_activity`), matching the
  existing assignee/team/priority/mute activity messages.
- `PATCH /api/conversations/:id/priority` (body: `priority`, blank clears it)
- `PATCH /api/conversations/:id/sla_policy` (Phase 5; body: `sla_policy_id`,
  blank clears it) — assigns/reassigns/removes a conversation's SLA
  policy after creation, posting an SLA-policy-change activity message
  and creating/leaving alone its `SlaSession` — see the SLA policies
  section above
- `POST /api/conversations/:id/labels/:label_id`,
  `DELETE /api/conversations/:id/labels/:label_id` — each add/remove now
  also posts an activity message (`ConversationLabel`'s
  `after_create_commit`/`after_destroy_commit` hooks), one per call
  (Chatwoot's own diff-batched version doesn't fit this one-label-at-a-time
  endpoint shape)
- `POST /api/conversations/:id/update_last_seen`,
  `POST /api/conversations/:id/unread` — read/unread watermarks
  (`agent_last_seen_at`/`assignee_last_seen_at`); every conversation JSON
  response includes `unread_count`
- `POST /api/conversations/:id/mute`, `POST /api/conversations/:id/unmute`
  — local per-conversation flag, not a contact-wide block (see above)
- `POST /api/conversations/:id/custom_attributes` (body:
  `custom_attributes: {...}`, replaces the whole hash)
- `POST /api/conversations/:conversation_id/assignments` (body:
  `assignee_uuid` + optional `assignee_name` to word the activity message,
  or `team_id`) — manual assignment
- `GET/POST/PUT/DELETE /api/conversations/:conversation_id/participants`
  (body: `user_uuids: []`)
- `POST /api/conversations/:conversation_id/macros/:id/execute` (Phase
  7, task #8) — runs a saved `Macro`'s actions against this conversation
  (`MacroExecutionService`); nested under conversations rather than
  flat, matching the `assignments`/`participants` precedent just above
  — see the Phase 7 section above and `Api::Conversations::
  MacrosController`'s header comment for why
- `POST /api/bulk_actions` — bulk status/assignee/team/snooze/label
  update across many conversations at once (Chatwoot:
  `POST /accounts/:id/bulk_actions`). Body:
  `{ conversation_ids: [...], fields: { status:, snoozed_until:,
  assignee_uuid:, assignee_name:, team_id: }, add_labels: [...],
  remove_labels: [...] }` — `conversation_ids` are this service's own
  `id` (not `display_id`), `add_labels`/`remove_labels` are label ids.
  Every field is independent/optional; every update is scoped to the
  caller's company (an id outside it is silently skipped, not a 404) and
  reuses the exact same model calls the single-conversation endpoints use
  (`Conversation#assign_agent!`/`#assign_team!`,
  `ConversationLabel.find_or_create_by!`/`.destroy_all`), so the same
  activity messages fire for free. Looped synchronously server-side, same
  as everywhere else in this build (no job queue) — see
  `Api::BulkActionsController` for the full param-shape writeup.
- `POST /api/conversations/:conversation_id/csat_response` (Phase 4;
  body: `rating`, optional `feedback_message`) — records a customer's
  CSAT rating for a survey `CsatSurveyService` sent on resolve.
  **Unauthenticated, same trust tier as the Webhooks routes below** — see
  the Phase 4 section above and `Api::CsatResponsesController`'s header
  comment for the documented gap

**Messages**
- `GET/POST /api/conversations/:conversation_id/messages` — for a Phase 2
  channel's conversation, `POST` also attempts outbound delivery via the
  channel's own `#deliver_message!` (fire-and-forget; failures are
  recorded on the message, not raised to the caller); private-note
  content containing `(mention://user/<uuid>/<name>)` or
  `(mention://team/<id>/<name>)` creates `Mention`s and adds those agents
  as conversation participants. `Channel::Email` now also delivers
  outbound (Phase 4, `EmailSmtpService`); `Channel::Whatsapp`/
  `Channel::WhatsappInfobip` sends outside the 24-hour messaging window
  are short-circuited to a `failed` status instead of hitting the
  provider (Phase 4, `MessageWindowService`) — see the Phase 4 section
  above for both
- `PATCH /api/conversations/:conversation_id/messages/:id` (body:
  `status`, optional `external_error`) — **API-channel inboxes only**,
  matching Chatwoot's restriction
- `DELETE /api/conversations/:conversation_id/messages/:id` — soft
  delete (content replaced, `content_attributes.deleted = true`,
  attachments destroyed; the row and its id survive)
- `POST /api/conversations/:conversation_id/messages/:id/retry` — resets
  a failed outgoing message to `sent` and re-attempts delivery
  synchronously (no `SendReplyJob`/Sidekiq here)
- `GET /api/conversations/:conversation_id/messages?q=...` (Phase 6) —
  free-text search, ILIKE against `content`, scoped to this
  conversation's own messages (index-backed by the same
  `idx_messages_content_trgm` GIN trigram index the conversation-level
  `q` filter above already uses)
- `POST /api/conversations/:conversation_id/messages/:id/translate`
  (Phase 6; body: `target_language`) — `GoogleTranslateService`, cached
  in `content_attributes['translations'][target_language]`; untested/
  placeholder `GOOGLE_TRANSLATE_API_KEY`, see the Phase 6 section above
- `POST .../messages` (Phase 6) also now accepts `in_reply_to_message_id`
  (or the `in_reply_to` alias) — quoted replies/reply-to threading;
  validated to reference a message in the same conversation

**Presence** (feeds auto-assignment's online-agent filter)
- `POST /api/presence/ping` — call periodically while an agent has the
  inbox open; there's no ActionCable connection to infer this from

**Labels / Custom filters / Teams**
- `GET/POST /api/labels`, `PUT/DELETE /api/labels/:id`
- `GET/POST /api/custom-filters`, `PUT/DELETE /api/custom-filters/:id` —
  stores a named filter's `query` payload; `POST /api/conversations/filter`
  above is what actually executes one
- `GET/POST /api/teams`, `GET/PUT/DELETE /api/teams/:id`
- `GET /api/teams/:team_id/members`,
  `POST/PUT/DELETE /api/teams/:team_id/members` (body: `user_uuids: []`)
- `GET/POST /api/macros`, `PUT/DELETE /api/macros/:id` (Phase 7, task
  #8) — CRUD for saved `Macro`s, matching `custom-filters`'s shape;
  `POST /api/conversations/:conversation_id/macros/:id/execute` above
  is what actually runs one

**SLA policies** (Phase 5)
- `GET/POST /api/sla-policies`, `GET/PUT/DELETE /api/sla-policies/:id` —
  see the SLA policies section above for the full model/workflow writeup
- `bin/rails sla:evaluate` (`lib/tasks/sla.rake`) — external-cron-invoked
  rake task, not an endpoint, same shape as `bin/rails auto_resolve:run`

**Attachments**
- `GET /api/attachments/:id/download` — streams the ActiveStorage-backed
  original (no thumbnail/variant URLs)

**Webhooks** — not authenticated the same way as the routes above (see
`Api::WebhooksController`)
- `POST /api/webhooks/web-widget/:website_token`,
  `POST /api/webhooks/email/:email`,
  `POST /api/webhooks/api/:identifier` — inbound message intake for the
  three Phase 1 channels; all three now also accept `attachments: [...]`
  (multipart uploads)
- `GET/POST /api/webhooks/whatsapp`, `GET/POST /api/webhooks/facebook`,
  `GET/POST /api/webhooks/instagram` — `GET` is Meta's App-level
  challenge/response verification (checks `META_WEBHOOK_VERIFY_TOKEN`),
  `POST` is inbound message delivery *and* delivery/read-receipt
  processing (WhatsApp's `statuses[]`, Messenger/Instagram's
  `delivery`/`read` watermark events), shared across every connected
  channel of that type (one Meta App subscription serves all of them)
- `POST /api/webhooks/telegram/:bot_token` — inbound message delivery;
  the bot's own token is the URL secret, no separate verification step
  (Telegram's Bot API has no delivery/read receipt concept, so nothing to
  process there beyond inbound messages)
- `POST /api/webhooks/sms` — Bandwidth Messaging API v2 webhook for
  `Channel::Sms`; one URL receives inbound SMS/MMS and delivery/failure
  events as a JSON array, channel resolved from each event's own `to`
  number
- `POST /api/webhooks/twilio` — `Channel::TwilioSms` inbound message
  webhook (configured per Twilio phone number/messaging service); channel
  resolved from the posted `To`/`MessagingServiceSid`, then the request
  is signature-verified (`X-Twilio-Signature`) against that channel's
  `auth_token` before being trusted
- `POST /api/webhooks/twilio/status` — `Channel::TwilioSms` delivery
  status callback, set automatically as `StatusCallback` on every
  outbound send (`TwilioSmsService#send_text!`); also signature-verified
- `POST /api/webhooks/whatsapp-infobip`, `POST /api/webhooks/rcs-infobip`
  — one unified webhook per channel type for `Channel::WhatsappInfobip`/
  `Channel::RcsInfobip`: inbound messages, delivery reports, and read
  (seen) receipts all arrive as `results[]` entries, distinguished by
  shape (a `message` key vs. a `status` key)

**Outbound webhook configuration** (Phase 7, task #6) — NOT the inbound
provider webhooks just above; see the Phase 7 section's task #6 writeup
for the full three-way distinction from `Api::WebhooksController`
(inbound) and `EventPublisher` (internal NATS)
- `GET/POST /api/webhook-configs`, `PUT/DELETE /api/webhook-configs/:id`
  (`Api::WebhooksConfigController`) — CRUD for `Webhook` rows
  (`company_uuid`, optional `inbox_id`, `url`, `subscriptions: []`).
  Delivery (`WebhookDeliveryService`, fire-and-forget) isn't an
  endpoint — it fires automatically alongside `EventPublisher` at every
  wired call site, see the Phase 7 section above.

**Email** (Phase 7, task #5)
- `bin/rails email:fetch_imap` (`lib/tasks/fetch_imap_emails.rake`) —
  external-cron-invoked rake task, not an endpoint, same shape as
  `bin/rails auto_resolve:run`/`bin/rails sla:evaluate`. Polls every
  IMAP-enabled `Channel::Email` for unseen messages; skips (logs, does
  not error) any channel whose `provider` is `"google"`/`"microsoft"` —
  OAuth token-refresh + Gmail/Graph API fetch is a known, documented gap,
  not built in this pass, see the Phase 7 section above.
