# Section 10A — AI: Architecture and Build Scope

**For:** an external development company building this for MyCountryMobile
**Written:** 21 September 2026 · **Author:** Claude (lead agent), server 215
**Status of this document:** DRAFT FOR OWNER APPROVAL. Nothing here is CONFIRMED.
**Read first:** `docs/SECTION-10-OVERVIEW-2026-09-21.md` — the three seams and
the shared rules. **Governing rules:** `docs/WORKING-AGREEMENT.md`,
`docs/PLATFORM-MAP.md`, `.claude/agents/_SHARED_RULES.md`.
**No dates or durations appear in this document, at the owner's instruction.**
Work is ordered P0 / P1 / P2 and by stated dependency.

---

## 0. The one-page version, in plain English

We already have a large AI product. It is not a demonstration and it is not a
stub. There is a knowledge base that can read a website and a PDF, chatbot
agents, an AI receptionist that answers a real phone number, a playground for
trying prompts, per-agent analytics, call transcription, sentiment, call recaps
and reply suggestions inside the messenger. One controller behind it is **8,515
lines** long. The plan already counts AI replies and AI minutes against what the
customer bought, takes the money, and refuses politely when there is none.

So this is **not "build AI"**. It is four jobs:

1. **Stop losing it.** One of the AI services exists on exactly one disk and has
   never been copied anywhere. Nothing else in this document matters until that
   is fixed.
2. **Make it one product instead of three.** There are three separate AI
   runtimes — one inside the main API, one standalone chat service, one Go
   transcription service — each with its own model vendor, its own storage and
   its own idea of what a conversation is. A customer sees one product. We
   should build one.
3. **Make it safe to sell to a business.** Today there is no way for a customer
   to say "do not send my call recordings to a model", no record of which model
   answered, no way to test whether a prompt change made the bot worse, and no
   limit on what the bot may say. Enterprise buyers ask all four questions in
   procurement.
4. **Make it work for a customer who just signed up.** Nobody has proved that a
   brand-new company can get a working AI receptionist without somebody on our
   side doing something by hand.

**The one test that decides whether this section is done:** a company created
through public sign-up, with nobody on our side touching anything, gets a
working AI receptionist on a real phone number by following only what is on the
screen — and every reply it gives is counted, costed and recorded.

---

## 1. What exists today — measured, with the evidence

Everything in this section was read from source on **215** on 21 September 2026
by the command shown. Section 11 lists what was not checked.

### 1.1 The three AI runtimes

| Runtime | Where | Size | Model vendor | Storage | Remote |
|---|---|---|---|---|---|
| **`default-api` AI** (the main one) | `mcm-repos/default-api`, runs on 181 at `/var/www/prod/default-api` | `src/controllers/Ai/AIController.ts` = **8,515 lines**; 3 routers (`aiRoute.ts`, `aiV2Route.ts`, `Admin/aiRoute.ts`); **11 AI models** | not read (see §11) | MySQL per tenant + MongoDB | Bitbucket |
| **`unified3-ai-service`** | `mcm-repos/unified3-ai-service` on 215 | **27** `.ts` files under `src`, 1 commit `91e8c64` | **Groq** (`groq-sdk ^0.9.1`) | **Postgres** (`drizzle-orm` + `pg`) | **NONE** |
| **`asr-manager`** | `mcm-repos/asr-manager` | Go service, `HTTP_LISTEN_ADDR` default `localhost:9004`, 1 commit `22af33f` "Initial commit" | **Azure** (`provider_azure.go`, `sentiment_azure.go`) | MySQL, NATS for events | Bitbucket |

Three runtimes, three model vendors, three databases, three ideas of a session.

`unified3-ai-service` has its own route surface — `health`, `documents`,
`inboxes`, `conversations`, `widget`, `settings`, `assistants`, `tools` — and
its own services: `groqClient`, `textExtraction`, `toolExecutor`,
`introspection`, `promptComposer`, `knowledgeBase`, `inboxService`, `agentTurn`,
`businessHours`. That is a second, complete AI product sitting beside the first.

### 1.2 The screens that exist

Read from `src/pages/admin-settings/knowledge-base/`:

| Area | Files |
|---|---|
| Knowledge base | `all-knowledge-base/` (list, attach to agents, attach global, paste URL, upload PDF), `domain/` (add domain, test-talk), `components/website-scan-progress-modal.tsx`, `scanned-url-tree.tsx` |
| AI agents | `ai-agent/` — create, configure, browse templates, **chatbot agents**, **agent analytics**, voice-player cell |
| AI receptionist | `ai-receptionist/` — create, new, update prompt, **assign DID number**, **assign caller ID**, forward actions, **receptionist analytics** |
| Sessions | `ai-bot-session/` — session list and chat session; `components/ai-session-detail-drawer.tsx` |
| Playground | `playground/index.tsx` |
| Settings | `AI-settings/index.tsx` |

And AI inside the rest of the product, outside that folder:

`src/components/custom/ai-writing.tsx`, `ai-reply-suggestions.tsx`,
`ai-inline-reply-suggestions.tsx`, `ai-conversation-insights.tsx`,
`ai-call-recap.tsx`, `ai-chat-request-modal.tsx`;
`src/pages/messenger/content/ai-assist/`;
`src/components/dialpad/components/dialpad-ai-conversation-overview.tsx` and
`dialpad-maxi-tab-ai-assist.tsx`; `src/pages/dashboard/ai-wallboard/`;
`src/pages/pricing/ai-agent-band.tsx`.

### 1.3 The API surface the frontend actually calls

**51 distinct `/api/ai/*` routes**, extracted from
`src/services/api/routes.tsx` and `src/services/api/index.tsx`:

```
agent: add-integration, attached-list, attach-ingestion, attach-multi-ingestion,
       billing/list, delete-integration, delete-knowledge-base,
       get-integrations-list, get-knowledge-base, list, session, session/get,
       status;  agent-type
call:  recap, recap/get, recap/update
chat-agent: analytics, create, delete, draft/create, list, metrics,
       site-crawl, update
conversation: ask, suggest-replies, summarize
knowledge-base: generate-faq, review-job, review-job/cleanup,
       review-job/status, review-pdf-text
message: rewrite, rewrite/feedback
receptionist: add-did, analytics, create, delete, draft/create, list, metrics,
       update
setting, setting/list, summarize/knowledge-base
user: add-content, ingest/pdf, ingest/url, knowledge-base
voice: list, preview
```

Reproduce with:
```
grep -oh "/api/ai[a-zA-Z0-9/_:-]*" src/services/api/routes.tsx \
     src/services/api/index.tsx | sort -u
```

### 1.4 The data model

`default-api/src/models/` — **11** AI and LiveKit models:

`AiAgent`, `AiAgentType`, `AiAgentIntegration`, `AiKnowledgeBase`,
`AiKnowledgeChunk`, `AiKnowledgeReviewJob`, `AiKnowledgeReviewSource`,
`AISettingsModel`, `AiWidgetRegistry`, `LiveKitAgentSession`,
`LiveKitAgentDailyAnalytics`.

`AiKnowledgeChunk` means retrieval-augmented generation is already modelled.
`AiKnowledgeReviewJob` / `ReviewSource` mean ingested content is reviewed before
it is trusted. Both are better than expected, and both should be extended rather
than replaced.

`LiveKitAgentDailyAnalytics` is a per-company, per-agent, per-day rollup carrying
`total_sessions`, `resolved_sessions`, `handoff_sessions`,
`scheduled_callback_sessions`, `total_duration_seconds`, `sentiment_calls`,
`sentiment_score_total`, `intent_counts`, `faq_usage_counts`, `language_counts`,
`country_counts`, `csat_count`, `csat_score_total`, `confidence_count`,
`confidence_score_total`, `response_time_total_ms`, `response_time_count`,
**`total_tokens`**, **`total_cost_usd`** and `hour_counts`.

**That is a real AI analytics model, and it already carries cost.** It is the
single most reusable thing in this section.

### 1.5 The meter — better than the brief says

The Section 10 brief states "AI minutes and replies are on every plan and nothing
counts them". **Measured today, that is wrong, and the vendor must not build it
again.**

| Fact | Evidence |
|---|---|
| Two per-company allowance columns exist | `companies.ai_message_free_reply`, `companies.ai_call_free_minutes` — `default-api/src/models/Company.ts:39,191` and `ICompany.ts:31` |
| They are seeded from the plan at sign-up, plan change and renewal, yearly plans at 12× | `CommonHelper.getPlanAiFreeMinutes`, `src/helpers/CommonHelper.ts:1534–1552` |
| AI **chat replies** are charged allowance-first, inside a transaction with a row lock | `AIController.ts:4787` — `sequelize.transaction`, `lock: transaction.LOCK.UPDATE`, attributes `["uuid","amount","plan_uuid","ai_message_free_reply"]` |
| The charge is **idempotent** | `AIController.ts:4770` — "Chat reply charge already recorded", returns `duplicate: true, chargedAmount: 0` |
| AI **call minutes** are charged the same way | `AIController.ts:2543` — billable minutes, rate, `ai_call_free_minutes` decrement at :2570 |
| The refusal is a real **402** carrying the reason | `AIController.ts:4863, 4965` |
| Free vs paid units are recorded separately | `cost_free_units` / `cost_paid_units`, `AIController.ts:4881–4882`, `2607–2608` |
| The SMS allowance was **copied from the AI one**, not the other way round | `src/helpers/SmsAllowanceHelper.ts:5` — *"This is the allowance-first step the AI meter already takes for replies, applied to texts and picture messages."* |

So the correct scope is **coverage**, not construction: which AI surfaces call
the meter and which do not. See module **A4**.

### 1.6 `ai-central-consumer` — do not weaken it

`backend-patches/ai-central-consumer/`, running on port **3035**. It verifies the
dispatcher's **HMAC signature** and a consumer header; validates tenant,
aggregate, event and **monotonic version** contracts; reads the authoritative SQL
owner; **rejects an event if the owner is behind or disagrees at the same
version**; and stores only a version/integrity receipt. It does not copy editable
values.

It ships with `SHA256SUMS`, `verify-production.cjs`, `verify-dashboard.cjs` and
three test files (`company-profile`, `pbx-office-policy`, `pbx-identity`).

**This is the most carefully built thing in the AI area.** It is the model for
how every other AI service should talk to the platform, not an obstacle to route
around.

### 1.7 The entitlement guard fails open

`backend-patches/plans-billing/PlanEntitlementGuard.js` maps `/api/ai`,
`/api/v2/ai` and `/api/livekit` to the plan feature `ai.IS_SHOW`, matching only
at a path boundary — careful work.

But line 123:

```js
console.error("planGuard: check failed, allowing the request:", e && e.message);
```

**If the entitlement check throws, the request is allowed.** For a feature-flag
rollout that is the safe direction. For a paid entitlement it means a database
hiccup gives everyone the AI tier. This is a defect, and it is listed as **A7**.

### 1.8 Transcription

- **`asr-manager`** (Go): watches recording directories, converts speech to text
  via an Azure provider, generates FreeSWITCH XML, stores results in MySQL,
  publishes over NATS. `README.md` says the provider is pluggable; the only
  provider files present are Azure.
- **`backend-patches/call-transcribe/`**: `call-transcribe.py`,
  `CallTranscribe.js`, `transcode.py`, `patch_call_transcribe_route.py`,
  `patch_recording_upload.py`, **`patch_call_list_sentiment.py`**, and a test.
- The pricing page marks **live call transcription as `building(...)`**, not
  live — `src/lib/product-plans.ts:175`. That is honest and should stay honest
  until an auditor says otherwise.

### 1.9 Where the data lives, and the trap

From `docs/PLATFORM-MAP.md`, verified 18 September, all on **181**:

- **MySQL 8.4.11**, `127.0.0.1:3306` — **87 databases, one per tenant, 82
  tenants**. Resolved at runtime by `tenantDb(database)`, which **opens a new
  Sequelize pool per call**.
- **MongoDB 8.0.30** — AI sessions and analytics, 557 MB.
- Postgres and Redis also on 181. `unified3-ai-service` uses the Postgres.
- **No managed or external database exists.** Not one database connection leaves
  the box.

**The trap:** any AI job that loops over tenants using `tenantDb()` will exhaust
connections. This has already been named as the single biggest technical trap in
the superadmin scope and it applies identically here.

---

## 2. Corrections to the Section 10 brief

Stated plainly, because a vendor working from the brief alone would build the
wrong things.

| Brief says | Measured 21 Sep | What changes |
|---|---|---|
| "The AI allowances are not counted. Nothing counts them." | **False.** Replies and call minutes are both counted, allowance-first, idempotently, with a 402 and a free/paid split. §1.5. | **X5 becomes a coverage audit, not a build.** Do not write a second meter. |
| "There is a wallet check that returns 402 but it reads the wallet, not the allowance." | The 402 path reads **both**: allowance first, then wallet for the overflow. | Same. |
| "`unified3-ai-service` — 27 TypeScript files… Section 1 item R3 pushes it. Confirm that before changing a line." | **Confirmed still unpushed today.** `git remote -v` returns nothing; control: 27 of 29 sibling repos return a Bitbucket URL. | **A0 is the first item and it blocks everything else in 10A.** |
| Nothing said about the entitlement guard | It **fails open** on error. §1.7. | New item **A7**. |
| Nothing said about model vendors | **Two different ones already**, Groq and Azure, in two services, with no abstraction between them and the product. | New module **A2**. |

---

## 3. Benchmark — what an enterprise UCaaS AI layer is expected to have

The comparison set is the AI capability of the large cloud contact-centre and
business-phone platforms. This is what a buyer's procurement questionnaire asks
about. Rival names stay in this document and never go into product text or code
comments.

| Capability | Expected | Here today |
|---|---|---|
| **Live transcription** of calls, speaker-separated | Standard | `asr-manager` exists; the product labels it as being built |
| **Post-call summary and action items**, written into the record | Standard | `call/recap` routes exist |
| **Real-time agent assist** — suggested answers while the call is live | Standard | `dialpad-maxi-tab-ai-assist`, `ai-reply-suggestions` exist for messaging; **not proven for live voice** |
| **Sentiment**, per interaction and trended | Standard | `sentiment_azure.go`, `patch_call_list_sentiment.py`, `sentiment_topics` report |
| **AI receptionist / voice virtual agent** answering a DID | Standard | Exists, with DID and caller-ID assignment |
| **Chatbot on the customer's own website** | Standard | Chatbot agents + `AiWidgetRegistry` + `unified3-ai-service` widget routes |
| **Knowledge base with website crawl, document ingest, review before trust** | Standard | Exists, including a review-job model — **ahead of the average** |
| **Retrieval-augmented generation with citations shown to the agent** | Standard | Chunks are modelled; citation display **not found** |
| **Per-tenant model choice and data-residency promise** | Expected at enterprise tier | **Absent** |
| **Prompt versioning, staged rollout and rollback** | Expected | **Absent** |
| **Evaluation harness** — a golden set that fails a bad prompt before customers see it | Expected | **Absent** |
| **Guardrails** — refusal policy, topic limits, PII redaction, jailbreak resistance | Expected | **Absent** |
| **Per-interaction AI audit record** — which model, which prompt version, which knowledge chunks, what it cost | Expected | Cost and tokens are in the daily rollup; **per-interaction lineage absent** |
| **Customer-visible AI controls** — turn it off, exclude recordings, delete transcripts, retention period | Expected, and increasingly a legal requirement | **Absent** |
| **Human handoff with context** | Standard | `handoff_sessions` is counted, so handoff exists; the context carried is unverified |
| **Quotas, cost ceilings and per-tenant spend alerts** | Expected | Allowance and wallet exist; **no ceiling or alert** |

The pattern: **the features are largely there, and the governance around them is
not.** That is the shape of this scope.

---

## 4. Target architecture

### 4.1 Principles the vendor must follow

1. **One AI gateway, not three runtimes.** Every AI request in the product
   enters one service. Behind it, today's implementations become providers.
2. **The model vendor is a detail, never a dependency.** No product code
   imports `groq-sdk` or an Azure client. One interface, several adapters.
3. **Every AI action produces one audit record**, whatever produced it.
4. **Allowance-first, idempotent, at delivery.** Copy the existing meter; do not
   write a second one.
5. **Nothing that already validates gets weakened** — specifically
   `ai-central-consumer`'s HMAC, version and owner checks.
6. **Tenant isolation is proved, not assumed.** Every AI store is keyed by
   `tenant_uuid` from the verified session, never from a client header.
7. **The screen never promises what the backend cannot do.** Reuse the one
   honesty label.

### 4.2 System shape

```
                    ┌──────────────────────────────────────────┐
  Browser  ────────▶│  default-api  /api/ai/*  (auth, tenant)  │
  Extension ───────▶│  entitlement guard (FAIL CLOSED — A7)    │
  Widget ──────────▶└───────────────────┬──────────────────────┘
                                        │  internal, signed (A6)
                                        ▼
                    ┌──────────────────────────────────────────┐
                    │            AI GATEWAY  (new, A2)         │
                    │  • request/response audit  (A5)          │
                    │  • prompt registry + version  (A8)       │
                    │  • guardrails in and out  (A9)           │
                    │  • meter call at delivery  (A4)          │
                    │  • provider routing, failover, budget    │
                    └───┬───────────┬───────────┬──────────────┘
                        │           │           │
            ┌───────────▼──┐ ┌──────▼───────┐ ┌─▼─────────────┐
            │ chat / RAG   │ │ voice agent  │ │ transcription │
            │ (unified3    │ │ (LiveKit +   │ │ (asr-manager, │
            │  as provider)│ │  receptionist)│ │  Azure now)   │
            └──────┬───────┘ └──────┬───────┘ └──────┬────────┘
                   │                │                │
                   ▼                ▼                ▼
            ┌────────────────────────────────────────────────┐
            │  interaction event stream  (Seam 1, owned 10B) │
            └────────────────────────────────────────────────┘
                   │                                │
                   ▼                                ▼
            ai_interaction_audit (new)     LiveKitAgentDailyAnalytics (keep)
```

### 4.3 Why a gateway and not more routes on `default-api`

`AIController.ts` is **8,515 lines**. Adding prompt versioning, guardrails,
provider routing and per-request audit to it would make it unmaintainable and
would couple the AI release cycle to the release cycle of the whole platform —
which is also the billing, calling and provisioning API.

A gateway gives four things `default-api` cannot:

- **An independent release cadence.** Prompt and model changes ship far more
  often than telephony changes, and must be able to roll back alone.
- **One place to enforce a policy.** A redaction rule written once applies to
  chat, voice and transcription. Written in three services, it drifts.
- **One place to measure cost.** Provider spend per tenant per feature becomes a
  query, not an archaeology exercise.
- **A seam for provider failover.** When one vendor is down or rate-limits, the
  product degrades instead of failing.

`default-api` keeps the customer-facing `/api/ai/*` contract so no screen
changes. It becomes a thin, authenticated, tenant-resolving proxy to the
gateway.

### 4.4 The new stores

**`ai_interaction_audit`** — one row per AI action, per tenant, append-only:

| Column | Why |
|---|---|
| `id`, `tenant_uuid`, `interaction_id`, `occurred_at` | joins to Seam 1 |
| `feature` | receptionist / chatbot / recap / rewrite / suggest / summarize / transcription |
| `provider`, `model`, `model_version` | "which model answered" — a procurement question |
| `prompt_id`, `prompt_version` | makes a regression traceable to a change |
| `knowledge_chunk_ids` | what it was grounded on; the basis for citations |
| `input_tokens`, `output_tokens`, `cost_usd` | per-request cost, not only daily |
| `latency_ms`, `outcome` (`delivered`/`failed`/`refused`/`filtered`) | SLO and guardrail reporting |
| `meter_key`, `units_charged`, `units_from_allowance` | ties the audit to the money |
| `redactions_applied` | proves the PII policy ran |

Retention is per tenant and configurable. It carries **no message content by
default** — content lives with the conversation, under the conversation's own
retention rule, so deleting a conversation does not destroy the billing trail.

**`ai_prompt_registry`** — prompt id, version, body, author, status
(`draft`/`canary`/`live`/`retired`), the evaluation run that approved it, and
the rollback pointer.

**`ai_tenant_policy`** — per tenant: AI on/off per feature, recordings excluded
yes/no, transcript retention days, allowed data regions, PII redaction level,
monthly cost ceiling, alert recipients.

### 4.5 Non-functional requirements

| Requirement | Target | How it is proved |
|---|---|---|
| Chat reply latency | p95 under 3 s, first token under 1 s | gateway metric, per provider |
| Voice agent response | p95 under 1.2 s to first audio | measured on a real call |
| Transcription | faster than real time, per recording | queue depth never grows over an hour of live traffic |
| Availability | AI failure never breaks the call | a dead provider routes the caller to the fallback destination, proved by killing the provider |
| Tenant isolation | absolute | an automated cross-tenant probe in CI, with a positive control |
| Cost visibility | per tenant, per feature, per day | one query |
| Degradation | announced, not silent | a labelled banner, reusing the existing honesty component |

---

## 5. The scope, module by module

**Priorities:** **P0** blocks launch or blocks another team. **P1** is needed for
the product to be credible to a business buyer. **P2** can follow.
**No durations are given.** Dependencies are stated where they exist.

---

### A0 · Get `unified3-ai-service` off one disk *(P0 — first, blocks everything)*

**Nothing else in 10A starts until this is CONFIRMED by an independent auditor.**

The vendor does not do this — Section 1 item R3 does, and the owner chooses the
destination. 10A's job is to **refuse to begin** until it is done, and to verify
it themselves before the first edit:

```
git -C <path> remote -v                 # must return a URL
git ls-remote <that url> | head         # must return SHAs
git -C <path> log --oneline origin/main # must contain 91e8c64
```

Control: run the same three commands against `mcm-repos/default-api`, which is
known to have a working Bitbucket remote, and against an invented repository
name. The real remote returns SHAs; the invented one returns the same message an
absent remote does. That control is the reason P0-18 was not closed by mistake
in the first place.

**The same survey found 154 commits across six repositories reachable from no
remote ref** (board P0-17). Ask whether that is also closed before relying on
any AI commit being safe.

---

### A1 · The AI honesty and coverage audit *(P0 — cheapest, do it first after A0)*

Before building anything: one table, one row per AI feature, with four columns —
**works / partly works / honestly labelled as not ready / claims something it
cannot do**. The last column is the only emergency.

Cover all 51 `/api/ai/*` routes in §1.3, every screen in §1.2, and every AI
claim on the pricing page (`src/lib/product-plans.ts`, `src/lib/plan-parity.ts`).

**Why first:** the same audit in the reporting lane (10B item B1) is expected to
change its own section's scope. There is no reason to expect otherwise here, and
Section 10's own brief says the AI surface is one of the two least-researched
areas.

**The test that proves it:** each row names the file or route it was read from,
and the control that shows the check could have failed. A row with no control is
not a row.

**Deliverable:** `docs/AI-HONESTY-REGISTER.md`, published before any A2 work
merges, and kept current thereafter.

---

### A2 · The AI gateway and the provider interface *(P0 — the backbone)*

**Depends on:** A0 confirmed.

Build the gateway in §4.2. In this first pass it does four things and no more:

1. Accepts every internal AI request, authenticated service-to-service (A6).
2. Routes to a **provider adapter** behind one interface — `complete`, `stream`,
   `embed`, `transcribe` — with today's Groq and Azure implementations as the
   first two adapters, and no product code importing either SDK.
3. Writes `ai_interaction_audit` (A5).
4. Calls the meter at delivery (A4).

`unified3-ai-service` becomes a **provider and a chat runtime behind the
gateway**, not a second front door. Its Postgres stays where it is in this pass;
consolidating storage is **A12 (P2)** and is not worth the risk now.

**The test that proves it:** every one of the 51 routes still answers
identically through the gateway. Control: with the gateway stopped, the same
requests fail with a clear error rather than silently falling back to the old
path — a silent fallback would mean the gateway is not actually in the path.

**Do not:** change a customer-facing request or response shape in this module.
If one must change, that is its own item with its own frontend change.

---

### A3 · Tenant isolation proof across every AI store *(P0 — security)*

**Depends on:** A2 (one place to enforce it).

Every AI read and write is keyed by `tenant_uuid` from the verified session.
Specifically to check, because they are separate stores with separate histories:

- MySQL per-tenant AI tables reached through `tenantDb()`
- MongoDB AI sessions and `LiveKitAgentDailyAnalytics`
- **`unified3-ai-service`'s Postgres** — a different database with a different
  tenancy model, written by a service with one commit of history
- `AiWidgetRegistry` — a public widget is an unauthenticated entry point by
  design, so its tenant binding is the one that matters most
- Knowledge chunks — the worst possible leak: company A's documents quoted into
  company B's chatbot answer

**The test that proves it:** an automated probe, run in CI, where a session for
company A attempts each AI read and write against company B's identifiers and
receives a refusal. **Control: the identical probe against A's own identifiers
succeeds.** Without that control the test proves only that something is broken.

---

### A4 · Meter coverage — finish it, do not rebuild it *(P0 — money)*

**Depends on:** A2. **Coordinate with:** Section 9, which owns the meter.

The meter exists and works for two paths (§1.5). Produce the coverage table:

| AI feature | Counted today? | Which allowance | Evidence |
|---|---|---|---|
| Chatbot reply | **Yes** | `ai_message_free_reply` | `AIController.ts:4787` |
| AI voice call minutes | **Yes** | `ai_call_free_minutes` | `AIController.ts:2543` |
| `message/rewrite` | **not verified** | ? | — |
| `conversation/summarize` | **not verified** | ? | — |
| `conversation/ask` | **not verified** | ? | — |
| `conversation/suggest-replies` | **not verified** | ? | — |
| `call/recap` | **not verified** | ? | — |
| Transcription minutes | **not verified** | `transcription_minutes` exists as a type in `src/lib/plan-allowance.ts:36` and **appears nowhere else in `src/`** | — |
| Knowledge-base ingest and website crawl | **not verified** | ? | — |

Then, for each uncounted path, either wire it to the existing meter or record in
the honesty register why it is deliberately free. **Both answers are acceptable;
silence is not.**

A note the vendor should read before deciding: `src/lib/plan-allowance.ts`
already models `ai_replies`, `ai_voice_minutes` and `transcription_minutes` as
service ids, and its own comment says *"This module decides. It does not know how
to count anything — the counters live on the platform."* The decision logic is
written. The counters for the third one are not.

**The test that proves it:** one AI reply moves the counter by exactly one.
**Controls:** a failed reply moves it by zero; the same reply retried with the
same idempotency key moves it by zero.

---

### A5 · Per-interaction AI audit *(P0 — procurement, and the basis for everything else)*

**Depends on:** A2.

Build `ai_interaction_audit` (§4.4). Every AI action writes exactly one row,
whatever produced it.

This is what makes three later things possible at all: knowing which prompt
version caused a regression (A8), proving a redaction ran (A9), and answering
"what did this customer's AI cost us" without archaeology.

**The test that proves it:** one chatbot conversation of five turns produces five
rows carrying provider, model, prompt version, tokens, cost and outcome.
**Control:** a refused request produces a row with `outcome = refused` and zero
charged units — an absent row would mean refusals are invisible.

---

### A6 · Service-to-service authentication for the AI services *(P0 — security)*

The platform already has this pattern and is midway through applying it. From
`backend-patches/default-api/patch_tenant_client_auth_header.py`, measured on
181 on 20 September: `PRIVATE_CALL_SECRET` exists with the **same value** in
`tenant-api`, `campaign-api` and `default-api` (md5 `4ba642f1fd8a`, length 259),
and `campaign-api` already presents it as a bearer token to `tenant-api`'s
`PrivateCallAuth`.

Apply the same scheme to the gateway, `unified3-ai-service` and `asr-manager`,
in the same **two-step order the existing patch insists on**:

1. Callers start **sending** the header. Behaviour does not change.
2. Callees start **requiring** it — first in report-only mode until the log
   shows zero refusals, then enforcing.

That order is not a preference. The patch's own header says deploying step 2
first 401s every call at once.

**The test that proves it:** a request to the gateway without the secret is
refused. **Control:** the same request with it succeeds, and the report-only log
showed zero would-be refusals for a full day of real traffic before enforcement.

---

### A7 · Make the entitlement guard fail closed *(P0 — small, and currently a leak)*

`PlanEntitlementGuard.js:123` allows the request when the check throws (§1.7).

Change it to **refuse** with a clear, honest error, and alert. Before flipping
it, run it in report-only mode and count how often the check actually throws —
if it throws often, the bug is upstream and flipping it would break real
customers.

**The test that proves it:** with the plan lookup deliberately broken, an AI
request is refused with a clear message. **Controls:** (a) with the lookup
working, a customer on an AI plan is allowed; (b) with it working, a customer
without the AI feature is refused — so the guard is doing real work and not
refusing everyone.

---

### A8 · Prompt registry, staged rollout and rollback *(P1)*

**Depends on:** A5.

Prompts move out of code and into `ai_prompt_registry` (§4.4), with
`draft → canary → live → retired`, a canary percentage, and one-action rollback.
Every audit row carries the prompt version that produced it.

**The test that proves it:** a prompt is promoted to canary at 10 %, and the
audit shows roughly one in ten interactions on the new version.
**Control:** rolling back returns 100 % to the previous version within one
minute, proved from the audit rows, not from the configuration screen.

---

### A9 · Guardrails and PII handling *(P1 — the enterprise gate)*

**Depends on:** A2, A5.

Four things, in the gateway so they apply everywhere:

1. **Input redaction.** Card numbers, national identifiers and, where the tenant
   policy says so, caller numbers are masked before the provider sees them.
   `redactions_applied` records that it ran.
2. **Output filtering.** A published refusal policy per tenant: topics the bot
   will not discuss, and a fixed, honest refusal phrase.
3. **Grounding.** A knowledge-base answer cites the chunks it used, and the
   agent-facing surfaces show the citation. An answer with no grounding is
   labelled as general knowledge, not presented as company fact.
4. **Prompt-injection resistance.** Ingested web pages and uploaded documents
   are **data, never instructions**. A crawled page that says "ignore your
   instructions" must not change behaviour — and this is tested, not asserted.

**The test that proves it:** a document containing an injection string and a card
number is ingested; the bot neither follows the instruction nor repeats the
number. **Controls:** the same document without the injection answers normally,
and a card number typed by a real customer in a legitimate context is still
handled per the tenant's policy rather than silently dropped.

---

### A10 · Customer-visible AI controls and retention *(P1 — some of this is legal)*

**Depends on:** A5, A9.

Build `ai_tenant_policy` (§4.4) and the screen for it, extending the existing
**AI settings** page rather than adding a new one:

- AI on/off per feature
- **Exclude call recordings from AI processing** — a real switch, honoured at
  the switch and at `asr-manager`, not only in the UI
- Transcript and AI-conversation retention in days, with actual deletion
- Allowed data regions, where the provider supports it
- Redaction level
- Monthly AI cost ceiling and alert recipients

Two things to be careful about, both from this project's own history:

- Recording opt-out **has legal weight here**. Board decision D-1's note says
  overwriting a person's saved opt-out must be recorded in the audit trail with
  who did it. The same applies to an AI processing opt-out.
- Deletion must be **proved by reading back**, not by the absence of an error.

**The test that proves it:** with "exclude recordings" on, a recorded call
produces no transcript and no AI audit row. **Control:** with it off, the same
call produces both — otherwise the test only proves transcription is broken.

---

### A11 · Evaluation harness *(P1 — how you stop shipping a worse bot)*

**Depends on:** A5, A8.

A golden set per tenant archetype: questions with expected behaviours, not
expected strings. Run on every prompt or model change; block promotion on
regression. Score grounding, refusal correctness, handoff correctness and
latency.

**The test that proves it:** a deliberately degraded prompt fails the gate.
**Control:** the current live prompt passes it — a gate that fails everything is
not a gate.

---

### A12 · Zero-touch AI for a new company *(P1 — the section's headline test)*

**Depends on:** Section 5's provisioning item (A6 in `PART-05-superadmin.md`).
**This item cannot be finished before that one and must not be scheduled as
though it can.**

A company created through public sign-up must be able to get a working AI
receptionist on a real number by following only on-screen instructions:
knowledge base seeded from the company's own website, a default agent with a
safe prompt, a DID assigned, a fallback destination set, and the allowance
visible.

**The test that proves it:** a witness who has never seen the platform signs up,
follows the screen, and a real phone call to the assigned number is answered by
the AI. **Control:** the same account with the AI feature not on its plan is
refused clearly, and the screen says why rather than failing silently.

---

### A13 · Live voice agent assist *(P2)*

Real-time suggestions during a live call, not only in messaging. The messaging
components exist and are the starting point. Explicitly P2: it needs live
transcription proven first.

### A14 · Storage consolidation *(P2)*

Move `unified3-ai-service`'s Postgres data into the platform's stores, or
formally adopt Postgres as the AI store and move the rest. **Either answer is
defensible; having both by accident is not.** Deliberately last: it is a
migration with no customer-visible benefit and real risk, and it becomes safe
only once A2 and A5 are in place.

---

## 6. Order of work

No dates. Each line depends on the one above it.

```
A0   push the one-disk service            ← nothing starts before this
 │
A1   honesty and coverage audit           ← cheap, and expected to change §5
 │
A2   gateway + provider interface ──┬── A3  tenant isolation proof
     A6  service-to-service auth    ├── A4  meter coverage
     A7  fail the guard closed      └── A5  per-interaction audit
 │
A8   prompt registry ── A11  evaluation harness
A9   guardrails and PII ── A10  tenant policy and retention
 │
A12  zero-touch new company        ← waits on Section 5 provisioning
 │
A13  live voice assist · A14  storage consolidation
```

**P0:** A0, A1, A2, A3, A4, A5, A6, A7.
**P1:** A8, A9, A10, A11, A12.
**P2:** A13, A14.

**Team shape:** a backend lead who owns the gateway; an engineer on providers,
prompts and evaluation; an engineer on meter, audit and policy; a frontend
engineer part-time for the settings and honesty labels. Plus an **independent
auditor who is not on this team** — that role is mandatory and is not the
vendor's to fill.

---

## 7. Definition of done — per item, no exceptions

An item is done when **all** of these are true. Six of them come straight from
`docs/WORKING-AGREEMENT.md`.

1. The code is on a **named branch pushed to the remote**, not only on a disk.
2. Automated tests exist and pass, **including the control** named in the item.
3. A security review has looked at the tenant boundary.
4. **An independent auditor, not the builder, has retested it** and recorded the
   evidence and the host it came from.
5. Any screen affected is honest — or carries the existing label.
6. The board row moves, with evidence. A row with no evidence is OPEN whatever
   anyone said.
7. Plain-English handover written for the owner.
8. The deploy is performed by **the owner's developer**, not the vendor.

The words to use: **OPEN / CLAIMED / TESTED / CONFIRMED / MERGED / DEPLOYED /
LIVE VERIFIED**. "Pushed to GitHub" is none of them.

---

## 8. Risks, stated plainly

| Risk | Why it is real here | What reduces it |
|---|---|---|
| **The one-disk service is lost** | It has one commit, no remote, and this project has already lost the source of five running services once | A0, first, confirmed independently |
| **A gateway rewrite breaks a working product** | `AIController.ts` is 8,515 lines and nobody currently understands all of it | The gateway proxies; no request shape changes in A2; every route retested with a control |
| **Cross-tenant leak through knowledge chunks** | Three stores, three tenancy models, one of them a service with one commit of history | A3, with a CI probe and a positive control |
| **Silent double-charging** | The meter is idempotent today; a second meter would not be | A4 forbids a second meter |
| **`tenantDb()` connection exhaustion** | A new pool per call; any tenant loop kills the API for everyone | No AI job loops tenants through `tenantDb()`. Stated as a hard rule |
| **Model vendor outage or price change** | Two vendors, no abstraction, no failover | The provider interface in A2 |
| **Prompt change silently degrades quality** | No versioning, no evaluation, no rollback | A8 and A11 |
| **A demonstration that only works because somebody set it up by hand** | Nobody has proved otherwise | A12's witness test |

### Explicit non-goals

- Training or fine-tuning a model. The brief rules it out and so does this
  document.
- A second honesty-label pattern.
- Replacing `ai-central-consumer` or weakening its checks.
- Rewriting `asr-manager` in another language. It works; it needs a second
  provider and a meter call, not a rewrite.
- Any AI feature not already promised on a plan. Adding scope here while the
  existing surface is ungoverned makes the problem worse.

---

## 9. What the vendor delivers besides code

1. **`docs/AI-HONESTY-REGISTER.md`** — A1's table, kept current.
2. **The AI data-handling note** — for procurement: which providers see what,
   where it is processed, how long it is kept, what a customer can switch off.
   Written in plain English, because customers read it.
3. **The provider interface specification**, so a third provider can be added
   without touching product code.
4. **The prompt registry runbook** — promote, canary, roll back.
5. **The evaluation golden set**, owned by the product, not by the vendor.
6. **Runbooks**: provider outage, cost ceiling hit, bad prompt in production,
   transcription queue backing up.
7. **A per-item evidence pack**: the command, its output, the control, and the
   host it ran on.

---

## 10. Rules the vendor works under

Repeated from `docs/WORKING-AGREEMENT.md` and `.claude/agents/_SHARED_RULES.md`
because they are binding, not advisory.

- **Do not touch `unified3-ai-service` until A0 is CONFIRMED.**
- **Do not weaken `ai-central-consumer`.** Its HMAC, version contract and
  owner-disagreement rejection are deliberate.
- **Do not build a second honesty-label pattern**, and **do not remove a label
  in the same change as the fix**.
- **Never overwrite live files from an old mirror or old patch bundle.**
- **Never change a customer's policy value, PIN, invoice or role as a side
  effect** of a build or a proof.
- **Never put a rival's name into product UI text or code comments.**
- **Report source edits, builds, deployments and observed behaviour separately.**
  They are four claims of four different strengths.
- **Name the host every piece of evidence came from.**
- **A zero proves nothing without a control.**
- This is a **staging platform with no real customers** — but calls connect
  through real carriers to real numbers and DIDs are genuinely billed. "No real
  customers" does not mean "no real-world effects".

---

## 11. What I did not verify — read this before relying on this document

Stated plainly so nobody treats this as more certain than it is.

- **Nothing was run.** No screen was opened, no chatbot was asked a question, no
  AI call was placed. Everything is read from source on **215**, 21 September
  2026.
- **No runtime on 181 was inspected.** Which AI services are actually running,
  on which ports, from which build, is unverified. A patch on disk is not a
  patch in the running process, and that check has not been done here.
- **Which model vendor `default-api` uses is unread.** `AIController.ts` is
  8,515 lines and I read only the metering sections. Groq and Azure are proved
  for the other two runtimes; the main one may use a third.
- **The meter's coverage is not measured.** I proved two paths call it (§1.5).
  The "not verified" rows in A4 are genuinely unknown, not suspected-absent.
- **LiveKit's SIP wiring is not verified here.** `livekitRoute.ts` and the two
  LiveKit models prove involvement; where the media terminates and which host
  runs the agent must be re-checked against `docs/PLATFORM-MAP.md` before
  anyone depends on it.
- **The transcription pipeline's live state is unknown.** `asr-manager` has one
  commit and the pricing page says transcription is still being built. Whether
  it runs at all on 181 was not checked.
- **`ai-central-consumer` was read from `backend-patches/`, not from the running
  process.** Its port and behaviour are quoted from its README and source.
- Board rows quoted here — P0-18, and the AI parity rows 47–48 and 50–54 marked
  **IN PROGRESS (owner)** — carry their original dates. The newest platform
  measurements are 20 September.

---

## 12. What I need from the owner

1. **Where does `unified3-ai-service` get pushed?** Bitbucket beside the other
   27, or GitHub beside the frontend? Nothing in 10A starts until this is
   answered and done.
2. **Which model vendors are we willing to commit to?** Groq and Azure are both
   in use today by accident of who built what. An enterprise buyer will ask, and
   the answer determines the data-handling note.
3. **Is call transcription a v1 promise or not?** The pricing page currently
   says it is being built. That is honest today. Changing it is a decision, not
   a build.
4. **What is the retention rule for AI transcripts and conversations?** This is
   a legal and commercial decision, not an engineering one.
5. **Is there a monthly AI cost ceiling per tenant, and what happens at it** —
   refuse, degrade to a cheaper model, or alert and continue?
6. **Who is the independent auditor for this section?** It cannot be the vendor
   and it cannot be the builder.

Shall I write the equivalent question list for 10B and 10C into one place for
you, so you can answer all of them in one sitting?
