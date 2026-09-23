# Superadmin / Control Plane — Architecture and Build Scope

**For:** an external development company building this for MyCountryMobile
**Written:** 21 September 2026 · **Author:** Claude (lead agent), server 215
**Status of this document:** DRAFT FOR OWNER APPROVAL. Nothing here is CONFIRMED.
**Governing rules:** `docs/WORKING-AGREEMENT.md`, `docs/PLATFORM-MAP.md`,
`.claude/agents/_SHARED_RULES.md`. Section 14 of this document repeats the parts
the vendor must obey.

---

## 0. The one-page version, in plain English

We already have a superadmin website. It is called `admin-portal`, it has about
thirty screens, and it is live at `https://admin-unified.mycountrymobile.com`.
So this job is **not "build superadmin from nothing"**. It is three jobs:

1. **Finish and secure what exists.** The screens are there. The permission
   checks, the audit trail and the honest labels are not.
2. **Add the money brain.** Today the platform can tell you what it *charged*.
   It cannot tell you what anything *cost*, so it cannot tell you whether we
   make money. There is no buy-rate, no margin, no revenue report.
3. **Add one place to read numbers.** Each of the 82 customers has its own
   separate database. Nothing adds them up. "How many companies do we have and
   how much did we earn?" cannot be answered by a query today.

Everything the owner asked for — custom plans, reports, pricing, cost, LLM cost,
total companies, total revenue — lands in jobs 2 and 3.

**The one number that decides whether we launch:** can a brand-new customer sign
up and make a phone call with nobody on our side touching anything? That is item
A6 in `docs/launch-briefs/PART-05-superadmin.md` and it stays the top priority.

---

## 1. What exists today — measured, with the evidence

Everything in this section was read from source on server 215 on 21 September
2026. Where I did not check something, section 15 says so.

### 1.1 The application

| Fact | Value | How I know |
|---|---|---|
| Location | `/home/ucaas/UCAAS/mcm-repos/admin-portal` on **215** | `git remote -v` in that directory |
| Remote | `git@bitbucket.org:mycountry/admin-portal.git` — **Bitbucket, not GitHub** | same |
| History | **3 commits.** Latest `81a413a` "Add-ons: super-admin catalogue screen" | `git log --oneline` |
| Size | **274** `.ts`/`.tsx` files | `find src -name "*.ts*" \| wc -l` |
| Stack | React 19 + Vite + Tailwind, React Router v7, Redux Toolkit, Axios | `package.json`, `src/router/index.tsx` |
| Live URL | `https://admin-unified.mycountrymobile.com` | owner |
| API it calls | `https://api2.mycountrymobile.com/api/` | `.env`, `src/services/axios/apiInstance.tsx` |

Three commits for 274 files means **there is effectively no history**. Nobody can
see who changed what or roll a change back. Fixing that is item P1 below.

### 1.2 The screens that exist (read from the router)

| Area | Routes |
|---|---|
| Customers | `/companies`, `/organisations`, `/upsert-organisation-setting`, `/company-info/:id` with 13 sub-pages (dashboard, profile, members, virtual-number, plan-details, calls, sms, meetings, top-up-billing, did-billing, plan-billing, site, settings) |
| Money | `/billing`, `/plans`, `/add-ons`, `/rates`, `/rates/call-details/:uuid`, `/custom-plan-request`, `/company-plan-details/:id` |
| Numbers | `/did-numbers`, `/did-inventory`, `/did-package-list`, `/did-country`, `/carrier` |
| Operations | `/dashboard`, `/call-history`, `/sms-history`, `/company-meetings` |
| Control | `/master-otp`, `/alerts`, `/rules`, `/alert-recipients`, `/notifications`, `/dnc`, `/ai-management` |

That is **35 addressable routes**. A `Roles` component folder exists but is not
routed.

### 1.3 The API behind it

`default-api` on **181** (`/var/www/prod/default-api`, source on 215) exposes
**128 routes under `/api/admin`** across 20 router files. The portal calls about
110 of them. Full list in `src/routers/Admin/`.

Authentication is applied where it matters. `src/routers/Admin/index.ts` mounts
`adminAuth` at the router level for `customer`, `rate`, `plan`, `addon`, `did`,
`meeting`, `billing`, `dashboard`, `carrier`, `sms`, `user`, `site` and
`notifications`; `company`, `campaign`, `organisation`, `ai`, `alerts` and `otp`
apply it per-route instead. **One route has no check at all:**
`POST /api/admin/organisation/get-meta-data` (rate-limited only).

### 1.4 The control plane behind that

Deployed in September, documented in `backend-patches/`: `central-identity`
(profile ownership, version, immutable history, transactional outbox — 146 users
synchronised across three consumers), `central-company-profile` (returns **409**
on a stale write instead of overwriting), `central-office-policy`,
`ai-central-consumer` (HMAC + version contract, port 3035),
`propagation-dashboard`, `plans-billing`.

**Do not rebuild any of this.** Extend it.

### 1.5 Where the data lives

From `docs/PLATFORM-MAP.md`, verified 18 September:

- **MySQL 8.4.11** on `127.0.0.1:3306` on 181 — **87 databases, one per tenant,
  82 tenants.** Resolved at runtime by `tenantDb(database)` in
  `src/config/database.ts`, which opens a **new Sequelize pool per call**.
- **MongoDB 8.0.30** — AI sessions and analytics, 557 MB.
- Postgres and Redis also on 181.
- **No managed or external database exists.** Not one database connection leaves
  the box.

Two consequences the vendor must design around:

1. **There is no cross-tenant query.** "Total minutes last month across all
   customers" means touching 82 databases.
2. **`tenantDb()` creates a connection pool per invocation.** Any reporting job
   that loops over tenants using it will exhaust connections. This is the single
   biggest technical trap in this scope.

### 1.6 What the money model can and cannot do

Read from the models in `default-api/src/models/`:

| Thing | State |
|---|---|
| Plans | `Plan.ts` — flat row: `plan_name`, `number_of_agents`, `free_storage`, `per_gb_price`, `did_count`, `tollfree_did_count`, `inbound_ratecard_uuid`, `outbound_ratecard_uuid`, `sms_rate_card_uuid`, `mms_rate_card_uuid`, `fax_rate_card_uuid`, `call_countries`, `is_trial`, `trial_period`, `is_default` |
| Plan versioning | **None.** Editing a plan changes it for every customer already on it, retroactively |
| Rate cards | `RateCard.ts` — `service` is one of `SMS \| CALL \| DID \| FAX \| MMS`; rows in `CallRate.ts` / `SmsRate.ts` carry `dialprefix`, `destination`, `rate`, `billingblock`, `progressiveblock` |
| **Cost / buy rate** | **Does not exist.** A rate card has one `rate` and it is the *sell* price. `DIDPackageCost.cost` is the only cost figure anywhere. A grep for `buy_rate`, `cost_rate`, `carrier_cost` finds nothing in the models |
| Invoices / charges | `Billing.ts` — `bill_no`, `amount`, `total_amount`, `tax_amount`, `promo_discount`, `refund_amount`, `status`, `renewal_date`, `payment_method_id`, `charge_token` |
| Revenue reporting | **None.** No MRR, no ARR, no churn, no recognised revenue, no ledger |
| Add-ons | `AddonCatalogueEntry.ts`, `AddonPlanOverride.ts`, `CompanyAddon.ts` — exists, recent |
| Tax | `plan/calculate-tax` endpoint, `tax_calculation_id`/`tax_detail` on Billing |

**So: we can bill a customer. We cannot say whether that bill was profitable.**

### 1.7 AI / LLM cost — better than expected

`LiveKitAgentDailyAnalytics` (MongoDB, collection `livekit_agent_daily_analytics`)
already stores per company, per agent, per channel, per day: `total_sessions`,
`total_duration_seconds`, `total_tokens`, **`total_cost_usd`**, plus sentiment,
intent, CSAT, confidence, response time, language and country breakdowns.
`AIController.liveKitSessionCost()` computes it and `admin/ai/company-usages`
reads it.

So an LLM cost report has a real foundation. What is missing is the **price book**
— there is no configurable per-model token price in source, so the figure cannot
be re-derived or corrected if a vendor changes prices.

### 1.8 Admin identity and permissions

`Admin.ts` has `role: "AD" | "SA"` and a free-form `access_permissions` column.
`AdminMiddleware.ts` verifies the JWT with `process.env.JWT_SECRET` and looks the
`uuid` up in the `admins` table.

Three structural problems:

1. **Authentication without authorisation.** Every authenticated admin reaches
   every admin route. Nothing checks `role` or `access_permissions` per route. A
   support person and the finance owner have identical power.
2. **The tenant selector is a client header.** `X-ORG-ID` is taken straight from
   the request (`AdminMiddleware.ts:13`) and attached as `org_id`. Controllers
   check the organisation *exists*; I found no check that **this admin is
   entitled to it**.
3. **One secret for two audiences.** Admin tokens and customer tokens are signed
   with the same `JWT_SECRET`. Separation rests entirely on the `admins` table
   lookup.

There is a much better model already written for the *customer* side —
`src/helpers/adminScope.ts` — company/location/group scope with a documented
fail-closed decision order. **Superadmin should adopt the same shape.**

### 1.9 Useful things already built that the vendor should reuse, not rewrite

`ScheduledReportService` + `scheduledReportCore` (cron, per-tenant
`report_schedules`, CSV, email), `AuditLogService` + `CompanyAuditLog` /
`CompanySecurityAuditLog` (actor, action, entity, changes, client_ip, outcome),
`IpAllowlistService`, `ScimService`, `RetentionPolicyService` /
`RetentionSweepService`, `ProvisioningService` (desk-phone config),
`CaptchaService`, `PermissionTreeService`, `RoleResolverService`.

### 1.10 The drift problem — read this before trusting any file

The portal calls `admin/otp/master` and `admin/otp/portal-access`. Neither string
exists anywhere in the `default-api` checkout on 215. **Control:** the same search
for `"/countries"`, a route I know is in `otpRoute.ts`, returns two hits. So the
absence is real, not a broken search.

Meaning: **some code running on 181 is not in the repository on 215.** Master OTP
part 1 is live; part 2 sits in a patch bundle under `patches/`. Board row **P0-1 /
R3** covers this and is **CLAIMED, not CONFIRMED**.

> **Vendor rule: before you change any `central-*` service or any admin route,
> require written confirmation that R3 is done.** Otherwise your change may be
> silently overwritten by, or may silently overwrite, production code.

---

## 2. Benchmark — what an enterprise UCaaS control plane is expected to have

The owner asked for parity with Dialpad- and Genesys-class platforms. These names
appear **in this table only**; they must never appear in product UI text, code or
code comments (`_SHARED_RULES.md`).

Ratings are of *our* platform, from section 1.

| # | Capability an enterprise buyer expects | Us today | Gap |
|---|---|---|---|
| 1 | Self-serve sign-up to working phone, no human touch | Partly — known captcha failure at final step | **Blocker** |
| 2 | Plan catalogue with versions, effective dates, grandfathering | Flat, unversioned, retroactive | **Critical** |
| 3 | Entitlements enforced at runtime (seats, features, concurrency) | Partly — `CompanyLicense`, `RoleFeature` exist | High |
| 4 | Usage metering with an immutable event store | No | **Critical** |
| 5 | Rating engine: sell rates, billing blocks, rounding, minimums | Yes, sell side only | Medium |
| 6 | **Cost of goods: carrier buy rates, DID cost, LLM cost, margin** | **Only DID cost exists** | **Critical** |
| 7 | Revenue reporting: MRR, ARR, ARPU, churn, expansion, cohorts | No | **Critical** |
| 8 | Invoice lifecycle: draft, issue, dunning, credit note, write-off | Part — charges only | High |
| 9 | Payment orchestration, retries, disputes | Stripe fields + `PaymentDispute`, `PaymentWebhook` | Medium |
| 10 | Tax engine per jurisdiction | `calculate-tax` exists | Medium |
| 11 | Executive dashboard across all tenants | Per-organisation yearly graphs only | High |
| 12 | Per-customer 360 view (usage, health, tickets, invoices, risk) | 13 sub-pages, unaudited | Medium |
| 13 | Service quality analytics: MOS, jitter, ASR, ACD, PDD per carrier | No | High |
| 14 | Admin RBAC: finance / support / NOC / read-only, least privilege | No — one admin level | **Critical** |
| 15 | Immutable audit of every admin action | Customer-side only | **Critical** |
| 16 | Support impersonation with consent, time limit and audit | `login-with-token` exists, ungoverned | **Critical** |
| 17 | Suspension that actually stops calls | **Unknown — never resolved** | **Blocker** |
| 18 | Fraud and toll-fraud detection, velocity limits, spend caps | No | High |
| 19 | Number lifecycle: order, port, assign, release, quarantine, E911 | Partly | High |
| 20 | Carrier management: LCR, failover, health, reconciliation | `Provider` model, manual | High |
| 21 | Compliance: 10DLC, STIR/SHAKEN, DNC, KYC, data residency | DNC screen; 10DLC real | High |
| 22 | Recording governance: retention, legal hold, access audit | `RetentionPolicy` exists; playback not protected | **Critical** |
| 23 | SLOs, status page, incident tooling | External `status-monitor` app | Medium |
| 24 | Reseller / white-label hierarchy | 2 unaudited screens | Deferred (owner) |
| 25 | Public admin API + webhooks for the business's own systems | No | Medium |
| 26 | CI, automated tests, staged environments | **None** — no `.github/workflows`, no e2e | **Critical** |

**Nine criticals and two blockers.** None of them is a screen. They are all model,
enforcement or evidence problems — which is why this scope is written as data and
services first, screens second.

---

## 3. Target architecture

### 3.1 Principles the vendor must follow

1. **One writer per fact.** Extend `central-identity` and
   `central-company-profile`; never add a second writer of the same field.
2. **Money is append-only.** A charge, a credit, a rated usage row and a ledger
   entry are never updated or deleted. Corrections are new rows.
3. **Separate the write path from the read path.** Operational writes stay in the
   tenant databases. Every report reads from a purpose-built read store. No
   report ever fans out across 82 live tenant databases on request.
4. **Metering before billing.** Nothing is billed that was not first metered as an
   immutable event with an idempotency key.
5. **Authorise every route, not every screen.** Hiding a menu item is not access
   control.
6. **Fail closed.** Copy the decision order in `helpers/adminScope.ts`.
7. **Honest labels.** A control that does nothing yet says so on the screen. This
   is a hard rule on this project, not a nicety.
8. **Evidence with every claim.** See section 14.

### 3.2 System shape

```
                     ┌──────────────────────────────────────────┐
                     │  admin-portal  (React, 215 → built)      │
                     │  permission-aware nav · saved views      │
                     └───────────────┬──────────────────────────┘
                                     │  HTTPS, admin JWT + scope
                     ┌───────────────▼──────────────────────────┐
                     │  admin-bff  (NEW)                        │
                     │  authN · authZ per route · audit · rate  │
                     │  limit · idempotency · aggregation        │
                     └───┬──────────┬──────────┬────────────┬───┘
                         │          │          │            │
         ┌───────────────▼┐ ┌───────▼──────┐ ┌─▼──────────┐ ┌▼────────────┐
         │ default-api    │ │ billing-core │ │ reporting  │ │ central-*   │
         │ (existing)     │ │   (NEW)      │ │  (NEW)     │ │ (existing)  │
         │ tenant ops     │ │ plans        │ │ read store │ │ identity    │
         │ numbers        │ │ metering     │ │ rollups    │ │ company     │
         │ provisioning   │ │ rating       │ │ exports    │ │ policy      │
         │                │ │ ledger       │ │ scheduled  │ │ outbox      │
         └───────┬────────┘ │ invoicing    │ │  reports   │ └──────┬──────┘
                 │          └──────┬───────┘ └─────┬──────┘        │
                 │                 │               │               │
   ┌─────────────▼─────────────────▼───────────────▼───────────────▼──────┐
   │  Data on 181                                                          │
   │  MySQL: 82 tenant DBs (unchanged) + NEW control DB `mcm_control`      │
   │  MongoDB: AI sessions + livekit_agent_daily_analytics (unchanged)     │
   │  NEW read store: rollup tables in `mcm_control` (see 3.5)             │
   │  Redis: queues, idempotency keys, rate limits                         │
   └──────────────────────────────┬────────────────────────────────────────┘
                                  │
   ┌──────────────────────────────▼────────────────────────────────────────┐
   │  Event ingest (NEW) — one collector, many producers                   │
   │  FreeSWITCH CDR (181) · SMS · DID orders · LiveKit/AI sessions        │
   │  · carrier invoices (file drop) · Stripe webhooks                     │
   └───────────────────────────────────────────────────────────────────────┘
```

**Three new services, one new database.** Nothing existing is replaced.

### 3.3 Why an `admin-bff` and not more routes on `default-api`

- It gives one place to enforce per-route authorisation, admin audit and
  idempotency, instead of retro-fitting 128 existing routes.
- `default-api` is the customer API. Keeping admin traffic on a separate process
  means a superadmin report cannot exhaust the connection pool that customers'
  calls depend on. Today `tenantDb()` makes that a live risk.
- It lets the new billing and reporting work proceed while R3 (source control of
  the central services) is still being confirmed, without touching those files.

The existing 128 admin routes keep working. `admin-bff` proxies them unchanged
for one release so nothing breaks, then they migrate one screen at a time.

### 3.4 The new control database — `mcm_control`

A single shared MySQL schema on 181. Not per-tenant: these are business-wide
facts. Every table carries `created_at` and, where money is involved, is
append-only.

**Plans and entitlements**

| Table | Key columns |
|---|---|
| `plan` | `uuid`, `code`, `name`, `family`, `is_public`, `archived_at` |
| `plan_version` | `uuid`, `plan_uuid`, `version`, `effective_from`, `effective_to`, `status` (draft/active/retired), `published_by`, `published_at`, `currency`, `billing_period`, `base_price`, `commitment_months`, `notes` |
| `plan_entitlement` | `plan_version_uuid`, `key`, `limit_type` (hard/soft/unlimited), `included_qty`, `overage_price`, `unit` |
| `plan_rate_binding` | `plan_version_uuid`, `service` (CALL/SMS/MMS/FAX/DID), `direction`, `ratecard_uuid` |
| `addon` / `addon_version` | same version shape as plans |
| `subscription` | `uuid`, `company_uuid`, `plan_version_uuid`, `quantity`, `status` (trial/active/past_due/suspended/cancelled), `started_at`, `current_period_start/end`, `cancel_at`, `trial_ends_at` |
| `subscription_item` | `subscription_uuid`, `addon_version_uuid`, `quantity` |
| `subscription_change` | append-only log of every plan move, with actor and reason |

*Why versions:* today editing a plan silently re-prices every existing customer.
With `plan_version`, a customer stays bound to the version they bought. That is
grandfathering, and no enterprise deal closes without it.

**Metering and rating**

| Table | Key columns |
|---|---|
| `usage_event` | `uuid`, `company_uuid`, `service`, `event_time`, `quantity`, `unit`, `source` (freeswitch/sms-api/ai/did), `source_ref` (call UUID, message id, session id), `idempotency_key` UNIQUE, `raw` JSON. **Append-only** |
| `rated_usage` | `uuid`, `usage_event_uuid`, `subscription_uuid`, `ratecard_uuid`, `rate_applied`, `billable_qty`, `sell_amount`, `currency`, `rated_at`, `rating_version`. **Append-only** |
| `cogs_event` | `uuid`, `usage_event_uuid` (nullable), `company_uuid` (nullable), `cost_type` (carrier_call/carrier_sms/did_rental/llm_token/tts/stt/infra), `vendor`, `cost_amount`, `currency`, `period`, `source` (estimated/vendor_invoice), `reconciled_at`. **Append-only** |
| `cost_rate_card` / `cost_rate` | the buy-side mirror of `RateCard`/`CallRate`: `vendor`, `dialprefix`, `destination`, `cost`, `billing_increment`, `effective_from` |
| `vendor_price_book` | `vendor`, `sku` (e.g. `gpt-4o:input`), `unit`, `unit_price`, `effective_from`. **This is what makes LLM cost auditable** |
| `vendor_invoice` / `vendor_invoice_line` | the carrier's own bill, imported, so estimate vs actual can be reconciled |

**Finance**

| Table | Key columns |
|---|---|
| `invoice` | `uuid`, `company_uuid`, `number`, `status` (draft/issued/paid/part_paid/overdue/void), `period_start/end`, `subtotal`, `tax`, `total`, `currency`, `due_at`, `issued_at` |
| `invoice_line` | `invoice_uuid`, `type` (subscription/usage/addon/did/one_off/credit), `description`, `qty`, `unit_price`, `amount`, `rated_usage_ref` |
| `ledger_entry` | double-entry: `uuid`, `account`, `company_uuid`, `debit`, `credit`, `currency`, `ref_type`, `ref_uuid`, `posted_at`. **Append-only, never edited** |
| `credit_note` | `uuid`, `invoice_uuid`, `amount`, `reason`, `approved_by` |
| `dunning_state` | `company_uuid`, `stage`, `attempts`, `next_action_at`, `suspended_at` |
| `wallet_transaction` | prepaid balance movements, append-only |

**Governance**

| Table | Key columns |
|---|---|
| `admin_user` | `uuid`, `email`, `status`, `mfa_enrolled_at`, `last_login_at` |
| `admin_role` | `uuid`, `code`, `name`, `is_system` |
| `admin_permission` | `role_uuid`, `permission_key`, `effect` (allow/deny) |
| `admin_grant` | `admin_uuid`, `role_uuid`, `org_scope` (JSON: all / list of `website_uuid`), `granted_by`, `expires_at` |
| `admin_action_audit` | `uuid`, `admin_uuid`, `permission_key`, `route`, `method`, `target_type`, `target_uuid`, `company_uuid`, `request_hash`, `before` JSON, `after` JSON, `outcome`, `status_code`, `client_ip`, `user_agent`, `created_at`. **Append-only, retained 7 years** |
| `impersonation_session` | `uuid`, `admin_uuid`, `company_uuid`, `user_uuid`, `reason`, `ticket_ref`, `consent_ref`, `started_at`, `expires_at`, `ended_at`, `actions_count` |
| `approval_request` | two-person rule for dangerous acts: `uuid`, `kind`, `payload`, `requested_by`, `approved_by`, `state` |

### 3.5 How cross-tenant reporting actually works

This is the part most likely to be got wrong, so it is prescribed, not suggested.

**Forbidden:** a report endpoint that loops over tenant databases at request time.
`tenantDb()` opens a pool per call; 82 pools of 10 will take the box down.

**Required — three layers:**

1. **Collect.** Producers write `usage_event` rows into `mcm_control` through the
   ingest API, with an `idempotency_key` derived from the natural key (call UUID +
   leg, message id, AI session id). Re-delivery is therefore free and safe. For
   FreeSWITCH, read the CDRs already landing on 181; do not add a synchronous
   call to the switch's hot path.
2. **Roll up.** Scheduled jobs build `fact_daily_company_usage`,
   `fact_daily_company_revenue`, `fact_daily_company_cost`,
   `fact_daily_platform_summary`, `fact_daily_carrier_quality`,
   `fact_daily_ai_usage`. Grain: one row per company per day per service. Every
   rollup is **idempotent for a given day** — re-running a day replaces that day.
   Keep a `rollup_run` table with watermark, row counts and duration.
3. **Serve.** Every report endpoint reads only `fact_*` tables. Target: p95 under
   800 ms for any dashboard tile over a 13-month window.

**Real time where it is genuinely needed** (live calls, live registrations, spend
against cap): read Redis counters updated by the ingest path, not the facts.

**Scale check:** 12,008 calls in 7 days across 45 tenants
(`docs/PLATFORM-MAP.md`) is roughly **1,700 calls a day**. MySQL rollup tables
handle this comfortably for years. **Do not introduce ClickHouse, Snowflake,
Kafka or a data lake for this volume.** If sustained ingest passes ~50 events per
second, revisit — and say so in writing before building it.

### 3.6 API conventions the vendor must apply to everything new

- `/api/v1/...`, versioned from day one. Never change a response shape in place.
- Every list endpoint: `page`, `limit` (max 200), `sort`, and cursor pagination
  where the set can exceed 10,000 rows.
- Every mutating endpoint accepts `Idempotency-Key` and honours it for 24 hours.
- Every endpoint declares exactly one `permission_key`, checked in middleware
  before the handler. A handler with no declared key must fail to start the
  service — a missing check should break the build, not leak.
- **`X-ORG-ID` stops being trusted.** The organisation scope comes from
  `admin_grant`. A header asking for an organisation the admin has no grant for
  returns **403**, and the attempt is audited.
- Errors: RFC 7807 problem+json, with a stable `code`, plus `trace_id`.
- Money: integer minor units plus an explicit ISO currency. Never a float.
- Time: UTC in storage and on the wire; the viewer's zone only at render.

### 3.7 Frontend architecture

Keep React + Vite + Tailwind. Add:

- **Permission-aware shell.** Nav and actions render from the permissions the API
  returned for this admin. No hard-coded menus.
- **One table primitive** used by every list: server-side paging, sort,
  column-chooser, saved views, and CSV/XLSX export that goes through the async
  export API (never the browser assembling a 200k-row file).
- **Design tokens and dark mode**, one component library, Storybook.
- **Honesty component.** A single `<NotYetActive reason="...">` badge, so an inert
  control is visibly inert. Every inert control found by the A1 audit gets one
  until it works.
- **Global company switcher** with recent list and keyboard access.
- Route-level code splitting; first contentful paint under 2 s on a cold cache.
- Accessibility: WCAG 2.1 AA, keyboard-complete, since support staff live in this
  tool all day.

### 3.8 Non-functional requirements

| Area | Requirement |
|---|---|
| Availability | Admin console 99.5%. It must be possible to **suspend a customer while the console is degraded** — the enforcement path cannot depend on the UI |
| Performance | Dashboard p95 < 800 ms; any list p95 < 1.5 s; export of 1 M rows async with progress |
| Data retention | `usage_event` 25 months hot then archived; `admin_action_audit` 7 years; recordings per `RetentionPolicy` |
| Backup / recovery | `mcm_control` joins the existing nightly dump path (21:30 UTC to `/home/mysql` on 181, copied to 215) — RPO 24 h, RTO 4 h, **restore tested once per quarter and the test recorded** |
| Security | Admin MFA mandatory; IP allowlist on the admin console (reuse `IpAllowlistService`); **separate signing key** from customer tokens; 30-minute idle session; no PII in logs or URLs |
| Observability | Structured JSON logs with `trace_id`; RED metrics per route; alert on rollup lag, ingest gap, failed payments, and any 403 spike |
| Compliance posture | Every control listed in section 3.4 "Governance" exists to make a future SOC 2 / ISO 27001 audit possible. Design for it now; do not certify now |
| Environments | dev → staging → production, with a **staging that is not 181** before this goes anywhere near customers |

---

## 4. The scope, module by module

Each module below is a deliverable the vendor can quote, build and be judged on.
The **Proof** column is not a suggestion: it is how the item gets accepted, and it
is run by our auditor, not by the builder (section 14).

Priority: **P0** = required for the 1 October launch · **P1** = within 90 days ·
**P2** = roadmap.

---

### M0 · Baseline audit *(P0 — must be first, 3 days)*

Nothing else in this document is trustworthy until this is done. It is item **A1**
of `docs/launch-briefs/PART-05-superadmin.md`.

- Open all 35 routes of the live console signed in as a superadmin, against 181.
- For each route record: **works / partly works / inert / errors**, naming the
  exact control clicked and the exact result.
- For each of the 128 admin API routes record: does it exist, does it enforce
  auth, does it enforce authorisation, what does it return.
- Publish one table. **This table may contradict this document, and where it does,
  the table wins.**

**Proof:** the table, one row per route, with a control row — one route known to
work and one known to fail — so a page of "works" cannot be a broken test harness.

---

### M1 · Admin identity, roles and audit *(P0, ~3 weeks)*

The single biggest enterprise gap. Today any admin can do anything, and no record
is kept.

**Build**
- `admin_user`, `admin_role`, `admin_permission`, `admin_grant`,
  `admin_action_audit`, `impersonation_session`, `approval_request` (3.4).
- A permission key per capability, e.g. `company.suspend`, `plan.publish`,
  `rate.edit`, `invoice.void`, `recording.play`, `impersonate.start`.
- **Six system roles**, least privilege: `super_admin`, `finance`, `support_l1`,
  `support_l2`, `noc`, `read_only`. Plus custom roles built from permission keys.
- Middleware in `admin-bff`: resolve admin → grants → permissions → decide, fail
  closed. Log every decision, allow and deny.
- Mandatory MFA (TOTP), IP allowlist, 30-minute idle timeout, forced re-auth for
  any permission marked `sensitive`.
- **Governed impersonation** replacing raw `admin/login-with-token/:uuid`:
  requires a reason and a ticket reference, expires in 30 minutes, is banner-
  visible to the customer's own users, writes every action to
  `admin_action_audit`, and is listed in a screen the owner can read.
- **Two-person rule** on: voiding an invoice, issuing a credit over a threshold,
  bulk suspension, changing a live rate card, deleting a company.
- Fix `POST /api/admin/organisation/get-meta-data` — the one unauthenticated admin
  route (1.3).
- Stop trusting `X-ORG-ID`; derive scope from `admin_grant` (3.6).

**Screens:** Admins list · role editor · grant editor · audit log (filter by
admin, company, action, date; CSV export) · active impersonations · pending
approvals.

**Proof** *(this is brief item A4, extended)*: a `support_l1` token calling
`plan/upsert`, `rate/insert` and `invoice/void` gets **403** on each. **Controls:**
a `super_admin` token gets 200 on the same three, an invented route returns 404,
and a customer token gets 401/403. Every one of those attempts appears in
`admin_action_audit` with the right actor and outcome. Then: no admin route in
`admin-bff` lacks a declared permission key — proven by a startup check that fails
the service if one is missing.

---

### M2 · Company lifecycle and zero-touch provisioning *(P0, ~3 weeks)*

This is **A6, the launch blocker.**

**Build**
- Write down every step from "signed up" to "can make a call". Then automate or
  delete each manual one: tenant database creation, SIP credentials, default site,
  default IVR, default queue, default user, number assignment, plan assignment,
  wallet opening, welcome email.
- A **provisioning state machine** with one row per company:
  `pending → provisioning → active → suspended → cancelled → purged`, each step
  idempotent and retryable, each failure visible with the reason.
- Fix **A2**: sign-up's final step fails on a stale one-use captcha token.
- A **"Provisioning" screen**: every in-flight and failed sign-up, the step it is
  stuck on, and a retry button.
- Lifecycle actions with real effects: suspend, reactivate, cancel, purge (purge
  honours retention policy and is two-person).

**Proof:** a brand-new company created through the **public** sign-up makes a
successful outbound call, with nobody on our side touching anything, and the call
is visible in the switch log on 181. **Control:** the same run before the fix,
recorded failing, with the captcha reason named. Run it three times; three
successes, or it is not done.

---

### M3 · Plan builder — custom plans *(P0 for build + publish, ~4 weeks)*

Directly the owner's "custom build plans".

**Build**
- `plan`, `plan_version`, `plan_entitlement`, `plan_rate_binding`, `addon`,
  `addon_version`, `subscription`, `subscription_item`, `subscription_change`.
- **A plan builder wizard**: identity → billing period and base price and currency
  → seats and commitment → entitlements (minutes, SMS, storage GB, AI minutes,
  AI tokens, recording months, concurrent calls, numbers included) with
  included quantity, overage price and hard/soft/unlimited → feature toggles →
  rate card bindings per service and direction → trial terms → visibility
  (public / private / quote-only).
- **Draft → preview → publish.** A draft is invisible to customers. Publishing
  stamps `effective_from` and is audited. **An active version is never edited** —
  you publish version 2, and existing subscribers stay on version 1 until moved.
- **Migration tool**: move a named set of companies from version 1 to version 2,
  with a preview of what each one's bill becomes, and a record of who approved it.
- **Quote / custom plan**: extend the existing `/custom-plan-request` flow into a
  proper quote object — a private `plan_version` for one company, with an approver
  and an expiry.
- **Entitlement enforcement API** — `GET /v1/entitlements/:company_uuid` returning
  resolved limits, so `default-api`, `campaign-api` and the switch all read the
  same answer. Cache in Redis, invalidate on change.
- Migrate the 82 existing companies onto version rows without changing what any of
  them currently pays.

**Screens:** plan catalogue with version history · builder wizard · comparison
matrix · add-on catalogue · quotes · subscribers of a version · migration
planner.

**Proof:** create plan "Test Growth v1", put a disposable company on it, publish
v2 with a higher price. The disposable company's next invoice still uses v1
pricing. **Control:** after running the migration tool it uses v2, and
`subscription_change` names the approver. Then: exceeding a hard seat entitlement
is refused by the API, not only greyed out in the UI.

---

### M4 · Pricing and rating *(P0 for correctness, ~3 weeks)*

**Build**
- Keep the existing sell-side `RateCard` / `CallRate` / `SmsRate`. Add:
  `effective_from`, `effective_to` and a `rate_card_version`, so a rate change is
  dated and a historical call can still be re-rated correctly.
- **Bulk rate card import/export** (CSV, with a dry-run diff: how many
  destinations change, and the biggest movers) — replacing the current
  row-at-a-time editing and the blunt `increase-decrease` endpoint.
- A **rating engine** as one testable module: prefix longest-match, billing
  increments, minimum duration, connection fee, rounding rule, currency, per-plan
  free allowance consumption, then overage.
- **A rate simulator screen**: enter destination, duration and plan, see the exact
  charge and the rule path that produced it.
- Tax: keep `calculate-tax`; record `tax_calculation_id` on every invoice line.

**Proof:** a golden-file test suite of at least 200 rating cases (prefix overlap,
1-second call with 60-second minimum, 61-second call on 6/6 billing, free
allowance partly consumed, zero-rated destination, unknown prefix). All pass in
CI. **Control:** the suite catches a deliberately wrong increment.

---

### M5 · Cost and margin — including LLM cost *(P0 for LLM + DID, ~4 weeks)*

The owner asked for "cost" and "LLM cost". Today neither can be answered. This
module is the one that turns a billing system into a business.

**Build**
- `cost_rate_card` / `cost_rate` — the **buy-side** mirror of the sell rate cards,
  per vendor, dated.
- `cogs_event` — a cost row for every billable thing: carrier minutes, carrier
  SMS, DID monthly rental, LLM tokens, TTS, STT, recording storage, and an
  allocated share of infrastructure.
- **`vendor_price_book`** — per-model token prices (`gpt-4o:input`,
  `gpt-4o:output`, `tts:per_1k_chars`, `stt:per_minute`, …) with effective dates.
  **This is the missing piece:** `total_cost_usd` already exists on
  `livekit_agent_daily_analytics` (1.7), but the price that produced it is not
  configurable, so the figure cannot be audited or corrected. Recompute cost from
  `total_tokens` × price book, and keep both figures side by side until they agree.
- **Vendor invoice reconciliation**: import the carrier's and the AI vendor's own
  monthly bill, match to `cogs_event`, and show the variance. Estimated cost that
  is never checked against a real invoice is a guess.
- **Margin reporting**: gross margin by company, by plan, by destination, by
  service, by carrier, by AI agent. Flag every company and every destination
  where margin is negative.
- **Spend caps and alerts** on AI usage per company, since AI cost is the one
  cost a single customer can run away with.

**Screens:** cost rate cards · vendor price book · **AI & LLM cost** (tokens,
cost, cost per session, cost per resolved session, by company, by agent, by
model, by day) · margin explorer · vendor invoice reconciliation · negative-margin
alerts.

**Proof:** for one named disposable company over one named day, the platform's
stated cost of one AI session equals a hand calculation from
`livekit_agent_daily_analytics.total_tokens` × the price book, to 4 decimal
places, and the margin report for that company equals sell minus cost from the
same two tables. **Control:** change one price in the price book and the
recomputed figure moves by the expected amount, and the historical figure does not.

---

### M6 · Revenue and finance *(P0 for the exec numbers, ~4 weeks)*

Directly the owner's "total revenues".

**Build**
- `invoice`, `invoice_line`, `ledger_entry` (double entry, append-only),
  `credit_note`, `dunning_state`, `wallet_transaction`.
- **Invoice run**: monthly, per company — subscription + rated usage + add-ons +
  DID rentals + overage − credits, with tax, as a **draft** the finance role
  reviews before issue.
- **Revenue metrics, defined once and written down**: MRR, ARR, ARPU, new /
  expansion / contraction / churned MRR, logo churn, net revenue retention,
  collections rate, DSO, wallet float. Each metric gets a documented formula in
  the repo; a number nobody can define is a number nobody can trust.
- **Dunning**: a configurable ladder — reminder, warning, restrict outbound,
  suspend — with every step recorded, and a manual override that requires a reason.
- Credit notes and refunds, both two-person above a threshold.
- Payment orchestration: Stripe retries, failed-payment reasons, `PaymentDispute`
  surfaced in the console.

**Screens:** revenue dashboard (MRR waterfall, cohort retention, ARPU trend) ·
invoices list and detail · invoice run control · dunning queue · credits and
refunds · disputes · wallet balances and float.

**Proof:** for one closed month, `SUM(invoice.total)` equals the revenue
dashboard's figure for that month, equals the sum of `ledger_entry` credits to
the revenue account. Three independent paths, one number. **Control:** issue a
credit note on a disposable company's invoice and watch all three move together
and by the same amount.

---

### M7 · Reporting and analytics *(P0 for the exec view, ~4 weeks)*

Directly the owner's "reports", "total companies", "total revenues".

**Build**
- The ingest + rollup + serve pipeline of 3.5, with `rollup_run` watermarks and an
  alert when a rollup falls behind.
- **Executive dashboard** — all tenants, one screen: total companies (active,
  trial, suspended, churned this month), total users and seats, total revenue this
  month and MRR, gross margin, total minutes in and out, ASR and ACD, total SMS,
  total DIDs and their cost, AI sessions and AI cost, failed payments, sign-ups
  in funnel. Every tile has a defined formula and a drill-down.
- **Standard report pack**: usage by company, usage by destination, revenue by
  plan, margin by company, call quality by carrier, AI usage and cost, number
  inventory and utilisation, agent and queue performance across tenants, sign-up
  funnel, churn reasons, top 20 by spend, top 20 by cost.
- **Report builder**: pick facts, dimensions, filters, date range; save; share;
  schedule. Extend the existing `ScheduledReportService` rather than writing a
  second scheduler.
- **Async export service**: CSV and XLSX, queued, progress, signed download link,
  expiring. Exports of PII are themselves audited.
- Row counts and "data as of" timestamp on every report, so nobody presents a
  half-built rollup as fact.

**Proof:** total companies on the dashboard equals `SELECT COUNT(*) FROM companies`
with the same filter, run by hand on 181; total minutes for one named day equals
the same day summed from the tenant CDRs by hand for three named tenants.
**Control:** a deliberately excluded suspended company changes both numbers in the
expected direction.

---

### M8 · Numbers, carriers and quality *(P1, ~3 weeks)*

**Build**
- Number lifecycle end to end: search, order, port in and out with status
  tracking, assign, release, **quarantine** before re-issue, E911/emergency
  address per number where required.
- Inventory health: purchased vs assigned vs idle, cost of idle numbers, expiring
  numbers. **Never renew an expired number automatically** — the owner's standing
  rule.
- Carrier management on the existing `Provider` model: least-cost routing table,
  failover, per-carrier capacity (the `INBOUND-STAN` group cap is real and caused
  486-busy responses), per-carrier ASR/ACD/PDD/MOS, and cost reconciliation.
- A carrier scorecard screen the business can use in a negotiation.

**Proof:** order one number on a disposable company, release it, confirm it enters
quarantine and cannot be re-assigned before the window ends. **Control:** a number
outside quarantine can be. Carrier ASR figures match a hand count from the switch
log on 181 for one named hour.

---

### M9 · Enforcement — suspension must actually stop calls *(P0, ~1 week)*

This is **A5**, and it has been an open question on the board and was never
resolved. It is a fraud and revenue hole.

**Build**
- One authoritative enforcement decision — company status + wallet balance +
  entitlement — read by `default-api`, `campaign-api`, `call-manager-api` and the
  switch through the same API, with a Redis cache and immediate invalidation.
- Block at the **switch**, not only in the UI: a suspended or zero-credit company
  gets a defined SIP rejection and a log line naming the reason.
- Emergency calls are **never** blocked. Say so explicitly in the dialplan.
- Spend caps: a company hitting its cap restricts outbound but keeps inbound.

**Proof:** with the owner's agreement, suspend a **named disposable** company,
attempt an outbound call, and read the rejection from the switch log on 181.
**Control:** the same call succeeds before suspension. Repeat for zero wallet
balance, and separately confirm an emergency number still connects.

---

### M10 · Support console *(P0 for the basics, ~2 weeks)*

This is **A8**.

**Build**
- Per-company 360 page: plan and entitlements, wallet and invoices, numbers,
  users and their registration state, last 20 calls with outcome, open alerts,
  AI usage, recent admin actions on this company.
- Guided troubleshooting: "cannot sign in" (OTP state, lockout, IP allowlist,
  MFA), "call did not connect" (CDR + SIP cause + carrier + rate lookup),
  "invoice query" (invoice, lines, payments, credits).
- Live call trace: pick a call UUID, see legs, timings, cause codes, recording
  link — access to the recording being itself audited.
- `/master-otp` finished and governed under M1's permissions.
- Internal notes per company, and a ticket reference field.

**Proof:** a support person with only a `support_l1` login resolves three scripted
scenarios — cannot sign in, call did not connect, invoice query — using only the
console, with no database access. Timed, observed, written up. **Control:** the
same person cannot reach a rate card or void an invoice.

---

### M11 · Trust, safety and compliance *(P1, ~3 weeks)*

**Build**
- Fraud detection: velocity limits per company, sudden destination-mix change,
  premium-rate and high-cost destination alerts, concurrent-call anomalies,
  auto-throttle with human review. Toll fraud is the fastest way a platform like
  this loses real money.
- KYC on sign-up: business verification tier, document capture, risk score,
  manual review queue.
- Compliance registry per company: 10DLC brand and campaign status, STIR/SHAKEN
  attestation, DNC list state (the `/dnc` screens already exist), recording-consent
  configuration per jurisdiction, data-residency flag.
- **Recording governance**: retention per `RetentionPolicy`, legal hold, and an
  access audit on every playback. Note that *Working Agreement item 3* — one
  customer reaching another's recordings — is an existing open risk; recording
  access control must be proven, not assumed.
- GDPR/DPDP: data subject export and erasure as a tracked request.

**Proof:** a cross-tenant recording access attempt returns 403 and is audited.
**Control:** the owning tenant gets 200 and that access is also audited. A
deliberate spike of 50 calls to a high-cost destination on a disposable company
raises an alert within 5 minutes.

---

### M12 · Alerts, SLOs and status *(P1, ~1 week)*

Extend the existing `/alerts`, `/rules`, `/alert-recipients` screens; integrate
the existing `status-monitor` app on 181 rather than building a second one.
Alert on: rollup lag, ingest gap, failed payment rate, negative margin, carrier
ASR drop, registration drop, suspension enforcement failures, and any 403 spike on
admin routes.

**Proof:** trigger each alert class once deliberately; each fires within its
stated window and reaches the stated recipient. **Control:** a silenced rule does
not fire.

---

### M13 · Reseller and white-label *(P2 — owner's decision, deferred)*

Recommendation, unchanged from **A7**: **out of version one.** Two unaudited
screens exist at `src/pages/admin-settings/compliance/reseller/` in the customer
app. If it is deferred, label those screens honestly as not active. If it stays,
it needs its own brief — a reseller hierarchy touches pricing, invoicing,
branding, support routing and data isolation all at once, and is a project, not a
feature.

---

### M14 · Platform engineering — the part with no screen *(P0, continuous)*

We have **no CI, no end-to-end tests and 54 worktrees**
(`docs/WORKING-AGREEMENT.md` §9). A vendor cannot deliver enterprise software into
that and neither can we.

**Build**
- GitHub Actions (or Bitbucket Pipelines, matching where the repo lives): build,
  lint, typecheck, unit, integration and a security scan on every pull request.
- End-to-end tests (Playwright) for: admin login, create company, publish a plan,
  suspend a company, issue an invoice, run a report, impersonate and exit.
- A **staging environment that is not 181**.
- Database migrations as versioned, reversible files. No hand-edited schemas.
- One deployment path with a lock, so two deploys cannot overwrite each other.
- Seed and fixture data so a developer can run the whole console locally.
- `admin-portal` moved into a repository with real history, and **pushed to a
  named branch on day one** — backup comes before testing on this project.

**Proof:** a pull request with a deliberately broken test cannot be merged.
**Control:** the same pull request with the test fixed can.

---

## 5. Delivery plan

### 5.1 The honest arithmetic first

The launch plan targets **1 October 2026 — nine days away.** The modules above add
up to roughly **35 developer-weeks**. Those two facts do not fit, and no amount of
planning makes them fit.

So this scope is split into two things, and they must not be confused:

| | What it is | When |
|---|---|---|
| **Launch-critical slice** | The minimum that lets a customer sign up, pay, call, and be stopped when they do not pay | by 1 October |
| **The build** | Everything the owner asked for — plans, cost, LLM cost, revenue, reports, enterprise governance | 6 to 8 months with the team in 5.3 |

**Launch-critical slice (in this order):** M0 baseline audit → M2 zero-touch
provisioning (A6) → M9 suspension enforcement (A5) → M1 the authorisation
middleware and audit log only (not the full role editor) → M7 one executive tile
set built on a simple nightly rollup (total companies, total revenue, total
minutes, sign-ups).

Everything else is after launch. If the owner wants more than that by 1 October,
something on the list has to be named and dropped, in writing.

### 5.2 Phases for the vendor

| Phase | Weeks | Contents | Exit condition |
|---|---|---|---|
| **0 · Discovery** | 1–2 | M0 audit; read the six central services; confirm **R3**; agree the API contract and permission key list; set up CI and staging (M14 start) | The route table is published and the owner has signed off the permission list |
| **1 · Foundations** | 3–6 | `admin-bff`; `mcm_control` schema; M1 identity, roles, audit, impersonation; M14 CI and e2e skeleton | A `support_l1` token is provably refused on three privileged routes, with controls |
| **2 · Get Started** | 5–8 | M2 provisioning state machine; A2 captcha fix; M9 enforcement | A public sign-up reaches a working call three times, unattended |
| **3 · Money in** | 8–13 | M3 plan builder and versions; M4 rating engine and rate card import; entitlement API | 200-case golden rating suite green; a published v2 does not re-price v1 subscribers |
| **4 · Money out** | 12–18 | M5 cost, price book, LLM cost, margin, vendor reconciliation | One AI session's cost matches a hand calculation to 4 decimal places |
| **5 · Books and reports** | 16–22 | M6 invoicing, ledger, dunning, revenue metrics; M7 pipeline, exec dashboard, report pack, exports | One month's revenue agrees across three independent paths |
| **6 · Operate** | 20–26 | M8 numbers and carriers; M10 support console; M12 alerts | A support_l1 resolves three scripted scenarios with no database access |
| **7 · Enterprise hardening** | 24–32 | M11 fraud, KYC, compliance, recording governance; performance; penetration test; SOC 2 readiness gap report | Cross-tenant recording access returns 403 and is audited, with a positive control |

Phases overlap deliberately. Phase 3 onwards can run two streams: money
(M3→M4→M5→M6) and operations (M7→M8→M10→M12).

### 5.3 Team shape

| Role | Count | Why |
|---|---|---|
| Tech lead / architect | 1 | Owns the contract between `admin-bff`, `default-api` and the central services |
| Backend (Node + TypeScript, MySQL) | 3 | One on identity and audit, two on billing, metering and rating |
| Data / reporting engineer | 1 | The ingest and rollup pipeline; the single most under-estimated piece |
| Frontend (React) | 2 | 35 existing routes plus roughly 25 new screens |
| QA / automation | 1 | Playwright suite, the golden rating suite, the proof runs |
| Designer | 0.5 | Design system, the report and dashboard patterns |
| DevOps | 0.5 | CI, staging, migrations, the deployment lock |
| **Total** | **9 (≈8 FTE)** | |

A smaller team can do it; it takes proportionally longer. What cannot be cut is
the **data/reporting engineer** and the **QA engineer** — those two roles are
exactly what this project has been missing, and it is why numbers have had to be
thrown away.

### 5.4 Definition of done — per item, no exceptions

An item is done when **all** of these are true:

1. Code is on a **named branch pushed to the remote** — this happens before
   testing, not after.
2. Unit and integration tests pass in CI, and the e2e test for the item passes.
3. A migration exists, is reversible, and has been run on staging.
4. The item's **Proof** from section 4 has been run, **with its control**, and the
   evidence names the host it came from.
5. Our independent auditor — **not the builder** — has reproduced the proof and
   marked the row **CONFIRMED**.
6. Any control on a screen that does not yet work carries an honest label.
7. The owner has a plain-English note saying what changed for a customer.

The vendor's own status may go as far as **CLAIMED** or **TESTED**. **The vendor
never writes CONFIRMED, MERGED, DEPLOYED or LIVE VERIFIED.** Those words belong to
our auditor and to the owner's developer.

---

## 6. Risks, stated plainly

| Risk | Why it matters | What we do about it |
|---|---|---|
| **Source drift** — code on 181 is not all in the repo on 215 (1.10) | A vendor change can be silently lost or can silently overwrite production | Block all work on `central-*` until **R3** is CONFIRMED. Require a file-hash comparison between 215 source and 181 runtime before any admin route change |
| **`tenantDb()` connection exhaustion** (1.5) | A single reporting job can take the phone system down, because the API and the switch share the box | The rollup design in 3.5 is mandatory. Load-test the ingest path before it goes near production |
| **Retroactive plan edits** (1.6) | Editing a live plan silently re-prices existing customers | `plan_version`, and an active version is immutable |
| **Cost figures that no one can check** (1.7) | An unauditable margin number is worse than no margin number | `vendor_price_book` plus vendor invoice reconciliation. Show estimate and actual side by side |
| **One admin level** (1.8) | Any admin, including a new support hire, can change rates or void invoices today | M1 first, before any new capability is added |
| **Nine days to launch, 35 weeks of scope** (5.1) | Pretending otherwise is how this project has misled itself before | The two-list split in 5.1, agreed in writing by the owner |
| **No CI, no e2e, 54 worktrees** | Nothing proves a change did not break something else | M14 runs from week 1 and is not optional |
| **Staging is also production-ish** | 82 tenants placed 12,008 calls in 7 days on the same box; DIDs are really billed and SMS really arrives | Destructive proofs only on a **named disposable** company agreed in advance, cleaned up after |
| **Vendor deploys** | The owner's developer performs every deploy on this project | The vendor finishes at a pushed branch plus a written handover. Never a deploy |

### Explicit non-goals

- Not replacing `central-identity` or `central-company-profile`.
- Not migrating off MySQL, and not introducing Kafka, ClickHouse or a data lake at
  1,700 calls a day (3.5).
- Not building reseller in version one (M13).
- Not deploying the rewritten sign-up flow — that is the owner's decision (A3).
- Not touching customer-app roles (Part 6) or customer billing screens (Part 9).

---

## 7. What the vendor must deliver besides code

1. The M0 route table, published, with controls.
2. An OpenAPI specification for every new endpoint, kept current in the repo.
3. The `mcm_control` ERD and the migration set.
4. The written formula for every metric on the revenue and exec dashboards.
5. The permission key catalogue, mapped to the six system roles.
6. Runbooks: invoice run, rollup re-run for a day, suspension, impersonation
   review, incident response for a billing error.
7. A threat model for the admin surface, and the penetration test report.
8. Handover: architecture decision records, a local-development guide, and a
   recorded walkthrough per module.
9. For every item, the proof and its control, naming the host the evidence came
   from.

---

## 8. Rules the vendor works under

These come from `docs/WORKING-AGREEMENT.md` and are binding.

1. **Commit, push, pull request, merge, deploy and live-verified are six different
   things.** Never use one word to mean another. Only *deploy* reaches customers.
2. **Push to a named branch early.** Backup comes before testing.
3. **You never mark your own work CONFIRMED.**
4. **Never deploy.** The owner's developer deploys, with the owner's explicit
   approval, and never while another deploy is running.
5. **One builder per area.** If the vendor builds it, we review it, and the reverse.
6. **A zero proves nothing** until the same test finds a control you know is there.
7. **Name the host every piece of evidence came from.** Five findings on this
   project had to be thrown away because they were measured on a retired machine.
8. **Plain English to the owner.** Simple enough for a twelve-year-old, and end by
   asking.
9. **No rival product name** in any product UI text, code or code comment.

---

## 9. What I did not verify — read this before relying on the document

Stated plainly, because the discipline on this project is that unchecked things
are labelled unchecked.

- **I did not sign in to the live console.** The owner supplied credentials; the
  API login at `POST /api/admin/login` requires a Cloudflare Turnstile token and
  returned `422 Captcha token is required` to a scripted call, so I could not log
  in from the command line. **Every screen-level statement here comes from reading
  the router, not from clicking.** That is exactly why **M0 comes first**, and M0's
  table outranks this document wherever they disagree.
- I did not test a single admin API route against 181. The authorisation findings
  in 1.3 and 1.8 are read from source, not from a live 403.
- I read `admin-portal`'s router, its `.env`, its API route constants and its
  Axios layer. I did not read all 274 of its files.
- I read the models and route wiring in `default-api`. I did not read the
  controller bodies except where named.
- **The tenant, call and revenue figures are quoted from `docs/PLATFORM-MAP.md`**
  (82 tenants, 87 databases, 12,008 calls in 7 days, verified 18 September). I did
  not re-measure them today.
- The effort estimates in section 5 are my judgement, not a quote. Treat them as a
  sanity check on whatever the vendor proposes, not as the budget.

---

## 10. What I need from the owner

1. **Approve the two-list split in 5.1** — the small slice for 1 October, and the
   real build after it. This is the most important decision in the document.
2. **Confirm R3 is done** (source control of the six central services) before any
   vendor touches a `central-*` service.
3. **Name a disposable company** we may suspend, bill and clean up, for the M9 and
   M3 proofs.
4. **Decide on reseller** (M13). My recommendation is to defer it and label the two
   screens honestly.
5. **Confirm the team shape and budget envelope** in 5.3, or tell me the envelope
   and I will cut the scope to fit and say what was cut.
6. **Say whether I should now run M0 myself** — sign in to the live console and
   produce the route-by-route table. It needs a browser session, so I will ask you
   to pick which Chrome to use.
