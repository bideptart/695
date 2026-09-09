# Cloud PBX feature reference — summary

**Workbook:** `cloud-pbx-feature-reference.xlsx` — 13 sheets (an index plus one per module), columns A–R on every module sheet.
**Compiled:** 8 September 2026. All pricing captured from live sources that day.

---

## 1. Counts

| Measure | Count |
|---|---|
| Feature rows documented | **138** |
| Module sheets | 12 (+1 consolidated index) |
| Cells populated (138 × 18) | 2,484 |
| Cells marked wholly `NOT DOCUMENTED` | 167 (6.7%) |
| Rows where **charges** are wholly `NOT DOCUMENTED` | **5** |
| Rows where **charges** are partly `NOT DOCUMENTED` (a price exists but one figure is unpublished) | **28** |
| Rows with **no documented charge gap** | 105 |
| Rows where Genesys behaviour is wholly `NOT DOCUMENTED` | 15 |
| Rows where no live/real-time view is documented | 65 |
| Confidence: High / Medium-High / Medium | 126 / 6 / 6 |

Rows against the original brief: 7 of the 12 modules gained leaves found in the sources that the brief did not list — 30 added leaves in total, including relay/shadow numbers, number labels, the reserved-number pool, last-agent routing, queue priority, voicemail management, coaching teams, per-user feature permissions, metric-definition governance and websocket event delivery.

### The 5 features with no documented charge at all
1. **Branded calling** (Numbers) — delivered by TNS and Hiya; Dialpad publishes no price because it does not resell it.
2. **Vanity numbers** (Numbers) — support-request only; no price published.
3. **Account / authorization codes** (Admin) — the feature itself is not documented in either vendor's corpus.
4. **Marketplace / publishing an app** (Integrations) — no listing fee, revenue share or app pricing published.
5. **BYOC** (Billing) — no price because no BYOC option exists.

### The most consequential partial gaps
Every one of Dialpad's ~two dozen **add-on licences is marked `$$` or "Optional Add-on" with no published price** — including fax, room phones, Dialpad BI, Dialpad WFM, Global Unlimited Calling, agent screen capture, skills-based routing, wrap-up time, call waiting and call parking. Also unpublished: the price of an additional local or toll-free number, the reserved-pool holding fee, the recording-access-window extension, and office set-up fees. A headline seat-price comparison will materially understate Dialpad's cost without these.

---

## 2. The ten biggest Genesys-vs-Dialpad differences found

Ordered by how much the difference would change a buying or design decision.

**1 — BYOC and media control (Billing / Devices).** Genesys models customer carriage as first-class: Trunks, Trunk Base Settings, `OutboundRoute.externalTrunkBases` for `trunkType: EXTERNAL`, and `Site.mediaModel` with enum `['Premises','Cloud']`. Dialpad has no trunk, carrier or interconnect object anywhere in its help centre or its OpenAPI spec — numbers can be ported in, carriage cannot. That forecloses keeping an existing carrier contract, keeping media on premises, or using regional carriers for cost or regulatory reasons.

**2 — Skills-based routing (Queue).** Genesys assigns named ACD skills and languages to agents with proficiency levels, evaluated per interaction via `Queue.skillEvaluationMethod` (`NONE`/`BEST`/`ALL`), and can relax requirements as a call ages (`removedSkillId` is a reported dimension). Dialpad's equivalent is a **single 0–100 rating per agent per contact centre, defaulting to 100 for everyone**, with longest-idle as the tie-break. It cannot express "Spanish AND billing", cannot degrade requirements over time, and produces no skill-level reporting — and it is a paid add-on on two Support tiers.

**3 — Call-path trace (Analytics).** Genesys keeps one `conversationId` through transfers, consults and queue changes; `GET /analytics/conversations/{conversationId}/details` returns the whole interaction. Dialpad's model is call legs joined on `call_id`, `entry_point_call_id` and `master_call_id` — and `master_call_id` is **conditionally absent**: "If a call goes directly to a Dialpad User, it isn't created … a call placed directly to a Contact Center or a Department may not have a master_call_id." Some paths cannot be stitched end to end without falling back to `entry_point_call_id`.

**4 — Permission granularity (Admin).** Genesys roles are arbitrary collections of permission strings granted **per Division**, with each API operation declaring what it needs (`routing:queue:edit`, `conversation:call:barge`, `audits:audit:view`). Dialpad has six fixed admin tiers plus five predefined RBAC roles — and RBAC is **Enterprise-only**, so mid-tier customers must over-grant Office Admin to give someone analytics or QA access.

**5 — Class of service / dial plan (Admin).** Genesys classifies every dialled string per site (`NumberPlan`: match, classification, digitLength, priority) and maps classifications to trunks via `OutboundRoute.classificationTypes` — so "national and toll-free yes, international no" is expressible per site. Dialpad's control is **binary**: international on or off, per office and per user, with finer control held by Dialpad support as a written-request allowlist of high-cost jurisdictions.

**6 — Recording governance (Voicemail & recording).** Genesys drives recording from versioned **media retention policy** objects (`recording:retentionPolicy:*`) and supports **customer-managed encryption keys** with a rotation schedule (`recording/recordingkeys/rotationschedule`, `localkeys`, `keyconfigurations/validate`). Dialpad has per-entity checkboxes, no retention API, and no customer-managed keys. Offsetting this, Dialpad's separation of *retention* from *access window* and its area-code-driven two-party-consent greeting are both genuinely ahead of Genesys.

**7 — Omnichannel architecture (Messaging / Queue).** Genesys routes every media type through one Queue object, with `QueueMediaSettings` carrying separate `alertingTimeoutSeconds` and `serviceLevel` per channel and one agent-utilisation model across all of them. Dialpad separates **Voice and Digital Contact Centers** as distinct objects with distinct dashboards, and sells digital channels as add-ons ("Single Digital Channel", "All Digital Channels"). Blended-media staffing and per-channel SLAs are correspondingly harder.

**8 — Team object model (Routing / Queue).** Dialpad splits teams three ways — **Department** (25 seats, basic queue, no dashboard, no dispositions, no wrap-up), **Contact Center** (500 seats, everything), **Coaching Team** — and publishes a feature-by-feature comparison between them. Genesys has one construct: everything is a Queue. Dialpad's split keeps small deployments simple but forces a migration when a department outgrows 25 seats or needs dispositions.

**9 — API scope and gating (Integrations).** Genesys: 2,179 paths, 3,216 operations, 98 domains, per-operation permission declarations. Dialpad: 152 paths, 244 operations, and **API access is gated to Connect Pro and above**, authorised largely by a company-admin key. Dialpad's call-control API notably omits hold, resume, mute, listen, whisper and barge — decisive if you are building a custom agent desktop. Conversely Dialpad offers both webhooks (JWT-signed, per-subscription secrets) and websockets, where Genesys offers only notification channels.

**10 — Enforcement of after-call work (Queue).** Genesys `AcwSettings.wrapupPrompt` supports `MANDATORY`, `MANDATORY_TIMEOUT`, `MANDATORY_FORCED_TIMEOUT` and `AGENT_REQUESTED` (up to 60 minutes). Dialpad offers a single on/off timer (10 s – 20 min, default 60 s) with **no way to require a disposition code before releasing the agent**. For quality regimes that depend on every call being coded, completeness rests on agent discipline.

### Honourable mentions — where Dialpad is ahead
Voicemail transcription included free on every tier and reused in spam screening; voicemail management as a ticketed assign/resolve workflow with four dedicated reports (no Genesys counterpart); area-code-driven two-party-consent greetings with a verification badge; a published KPI dictionary including the exact AHT formula; a fully published A2P/TCR fee schedule; the 65-country international overage rate table; and calendar-driven Auto DND.

---

## 3. Sources used, and how to reproduce

| Source | Nature | Where |
|---|---|---|
| Dialpad Help Center | 918 articles, offline mirror | `/root/dialpad-kb/articles/` |
| **Dialpad OpenAPI 3.1 spec** | 152 paths / 244 operations | `_research/dialpad-openapi-platform-v1.0.json` — from `https://dialpad.com/static/openapi/platform-v1.0.json` |
| Dialpad developer docs index | 246 API reference entries | `_research/dialpad-api-index.txt` — from `https://developers.dialpad.com/llms.txt` |
| Dialpad pricing + rates | Per-seat prices, plan matrices, metered rates | `_research/dialpad-pricing-2026-09-08.md` — decoded from the Next.js payloads of `dialpad.com/pricing` and `/rates` |
| Genesys Cloud Platform API | 2,179 paths, 3,216 operations, embedded permission strings | `https://api.mypurecloud.com/api/v2/docs/swagger` (22.9 MB, follow the 302) |
| help.genesys.cloud | Per-page; rendered for phone-addresses, extension-pools, voice-services, interaction-routing | WebFetch |
| Webex Calling curriculum | Topic-level industry cross-check | `elearning.voicebootcamp.com/slides/cisco-webex-calling-training-videos-1024-04-6` |
| RingCentral / Zoom Phone support | Third-vendor cross-check for column P | `support.ringcentral.com`, `support.zoom.com` |

Every filled cell carries its citation in column Q. Cells with no supporting source say `NOT DOCUMENTED` rather than inferring.

---

## 4. Ambiguities flagged rather than resolved

These are places where two Dialpad sources disagree. Both readings are cited in the relevant rows; neither was treated as authoritative.

1. **Connect tier names** — the Feature Comparison article says Essentials / Advanced / Premium; the live pricing page says Standard / Pro / Enterprise.
2. **Contact Center default ring duration** — 30 seconds in *Set a Custom Ring Duration*, 10 seconds in *Set Call Routing Rules for Contact Centers*.
3. **Service level and greeting time** — the Analytics Glossary excludes greeting time from the measurement; *Manage Contact Center Alerts* explicitly includes it ("If there's a welcome greeting, the length of the greeting will be included").
4. **Scheduled reports plan gate** — the Feature Comparison marks it ✔ on all nine tiers; the Scheduled Reports article restricts it to Connect Pro/Enterprise and Support/Sell Advanced/Premium.
5. **SSO plan gate** — the pricing-page matrix shows SSO on Connect Enterprise only; the Feature Comparison shows Single sign-on as included more broadly.
