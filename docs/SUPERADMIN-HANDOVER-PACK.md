# Developer handover pack — the platform account

**The complete pack.** How the platform side of this business should work, where
ours stands today measured on the server, every item with the test that proves
it, how the work gets done, and the decisions needed to start.

**21 September 2026** · For the development team · Seventeen sections, one
document · **Nothing here is CONFIRMED**

---

## Scope, in one paragraph

Everything in this document lives **above** the customer account. A customer gets
a company, offices, departments, contact centres and people, and hands out roles
among themselves; that is the customer-account pack and it is not repeated here. This pack
is the other side of the wall: **the business that sells those accounts.** Signing
a customer up, putting them on a plan, giving them numbers, metering what they
use, pricing it, knowing what it cost us, invoicing it, collecting it, stopping
them when they do not pay, answering their support call, and proving afterwards
who on our side did what.

### The vocabulary, fixed before anything else

|  |  |  |
|---|---|---|
| **Say** | **For** | **Never call it** |
| **Platform admin** | Someone who works for us. A handful of them. This application | "super admin" as a job title — see below |
| **Account owner** (stored as `ADMIN`) | The top person at one customer company. Eighty-three of them today | "admin", unqualified |
| **Organisation** | A reseller/brand boundary above companies — `website_settings`. One exists today | "tenant" |
| **Company** | One customer. Has its own MySQL database | "account", "tenant", "org" |

**Why this matters more here than anywhere else.** The reference platform sells
direct. It has nobody above the customer, so its most powerful role — Company
Admin — *is* the customer's own boss. Copying its role names one level up would
hand eighty-three customer bosses the powers that belong to us alone. Every role
name in Section 5 of this pack is ours and means our staff.

### A second warning, about this document's ancestor

An earlier version of this scope said the platform has **no usage metering and no
rating engine**. That was wrong. It has both, they run every sixty seconds, and
they are good. Section 2 is written from the running code. Where this pack
contradicts anything written before 21 September, this pack is the one measured
on the server.

---

# 1 · The story — a customer arrives, and what the business has to do about it

The fastest way to understand the platform side is to watch one customer move
through it, from sign-up to the day they leave, and ask at each moment: *what
must our business do, and can it?* Ten moments. Each names a mechanism, and says
plainly where ours stands.

### 1. The account is born

**How it should work.** Someone fills in a form on the website and, minutes
later, has a company, a database, a default site, a user, a number, a plan, a
wallet and a working softphone — with nobody on our side touching anything. The
platform records that this happened as a series of steps, each of which either
completed or failed with a reason.

**Where ours stands.** `TenantDatabaseService.createDatabase()` creates the
database, then loops through the tenant migration files applying them one at a
time, then the seeders. If any migration throws, it re-throws and stops. **There
is no state machine, no rollback and no retry.** A failure part-way leaves a
half-built database with no record of which step failed. Sign-up itself is
guarded by `signupCaptchaGuard`, `signupAttemptGuard` and
`signupIdentityValidationGuard`, and the captcha guard is where the known
final-step failure lives.

**The measurable consequence.** There are **83 tenant databases and 83 company
rows**, of which **72 are live** — deleting a company does not delete its
database. Nobody can currently say whether any of the 11 leftovers are
half-built failures or tidy remains of deletions.

### 2. The first call connects

**How it should work.** The call completes, and within a minute the business
knows it happened, who made it, where to, for how long, what we will charge for
it and what it cost us.

**Where ours stands.** Three of those five are true and two are not. FreeSWITCH
writes one `.cdr.xml` per **leg**; `/opt/cdr-ingest.py` runs on a **10-second**
timer and merges the pair into one honest row in the tenant's `call_history`.
`/opt/usage-meter.py` runs on a **60-second** timer, prices the call against the
company's plan and writes a row to `usage_meter`. **What we will charge is
computed. What it cost us is not recorded anywhere.**

### 3. The first bill is calculated

**How it should work.** At the end of the cycle the platform adds the
subscription, the metered usage, the add-ons and the number rentals, applies tax,
and produces an invoice the finance team reviews before it is issued.

**Where ours stands.** `usage_meter` runs in **report mode**. Its own header
says so: *"REPORT MODE ONLY… It touches no wallet, no counter and no
customer-facing screen. Charging is a later, separate switch, thrown only after
the ledger has been read against real calls for a week."* That is exactly right,
it was written on 18 September, and **the switch has never been thrown.** There
is a `billings` table of individual charges and **no invoice object at all**.

**The number that should stop the room.** In the seven weeks since 3 August, the
meter priced **4,575 calls across 46 companies** and arrived at a chargeable
total of **$27.16**. Everything domestic, internal and campaign was absorbed by
plan allowances. Only international priced above zero. Whatever this platform's
revenue model is, **metered voice is not currently part of it** — and nobody has
decided whether that is the intention.

### 4. The money does not arrive

**How it should work.** A failed card triggers a defined ladder — remind, warn,
restrict outbound, suspend — each step recorded, each reversible, with a human
able to override for a reason.

**Where ours stands.** There is no ladder. And the failures are not rare:

| Status | Bills | Value |
|---|---|---|
| Completed | 232 | $2,238.24 |
| **Failed** | **180** | **$4,929.28** |

**Sixty-nine per cent of all billed value failed to collect**, 176 of those being
plan payments. The executive dashboard tile reads **"0 — Payment not settled."**

### 5. The customer keeps calling anyway

**How it should work.** A suspended or out-of-credit company cannot place a
chargeable call. The refusal happens at the switch, is logged with a reason, and
never touches emergency numbers.

**Where ours stands.** **It does not happen at all**, and this is now settled
from the code rather than inferred. `call-manager-api` reads the company's
`credits`, `call_duration` and `call_duration_used` into a struct — and never
compares them with anything. A search of the whole Go repository for
`insufficient`, `forbidden`, `reject`, `blocked` or `deny` returns nothing, with
a working control. The strings `plan_status` and `suspend` do not appear in the
call path at all. **Country restriction *is* enforced** — `ratedata.go` sets
`AllowedCountriesFlag` and branches on it — so the mechanism for refusing a call
exists and is used for one purpose only.

### 6. Someone calls support

**How it should work.** A support person opens the customer, sees their plan,
wallet, numbers, people, last calls with outcomes and open alerts, and resolves
"I cannot sign in", "my call did not connect" and "what is this charge" without
touching a database.

**Where ours stands.** The per-company views exist. What does not exist is the
support person: **there is exactly one administrator row on the entire platform**
— `admin@ucaas.com`, role `SA`. The `admins.role` column accepts two values,
`AD` and `SA`. There is no finance role, no support role and no read-only role,
so there is nobody to give a smaller login to.

### 7. A rate changes

**How it should work.** A rate change is dated. A call made yesterday re-rates at
yesterday's rate. Publishing a new rate card is an event with an author.

**Where ours stands.** There are four rate cards — Call 92,622 rates, SMS 217,
MMS 217, Fax 217 — and they are edited in place. `ratecards` has a `type` column.
**Every row in it says `Sell`.** There is not one buy-side card on the platform.

### 8. A carrier starts failing

**How it should work.** The platform sees answer-seizure ratio per carrier, fails
over, and knows which carrier carried which minute so the bill can be checked.

**Where ours stands.** Three carriers exist. **All three carry a `ratecard_uuid`
that matches no row in `ratecards`** — a dangling reference in every case, from a
join that runs correctly against a four-row table. Worse, carrier selection is
not a decision at all: `plans.go` returns the carrier list as a **hard-coded JSON
literal** naming one carrier and one fixed UUID, inside the SQL query itself.

### 9. A customer's AI bill runs away

**How it should work.** AI usage is metered per company per day, priced from a
price book that can be corrected, capped, and alerted on.

**Where ours stands.** Better than expected and still short. MongoDB's
`livekit_agent_daily_analytics` already stores per company, per agent, per
channel, per day: sessions, duration, **`total_tokens`** and
**`total_cost_usd`**, plus sentiment, intent, CSAT and response time. The console
has an **AI Usage** screen with exactly the right columns. What is missing is the
**price book** — the per-model token price is not configurable anywhere — so the
dollar figure cannot be re-derived, audited or corrected when a vendor changes
prices.

### 10. Afterwards, somebody asks who did it

**How it should work.** Every action a member of our staff took on a customer's
account is on an immutable record: who, when, from where, what changed, and
whether it was allowed.

**Where ours stands.** The **customer** side has this — `company_audit_logs` and
`company_security_audit_logs`, the latter with **66,729 rows**, carrying actor,
action, entity, before/after, client IP and outcome. The **platform** side has
nothing. All **126** admin API routes are protected by one identical check,
`adminAuth`, which proves only that the caller is the one admin. Nothing records
what they then did.

> **The reference platform is no help here, and that is itself worth knowing.**
> A search of its 918-article help corpus found **no configuration audit log
> documented anywhere**. This is a place where the industry standard is low and
> we should simply be better than it.

---

# 2 · How a call becomes money — the pipeline, function by function

This is the spine of the platform business. Read it before designing anything,
because four of its seven stages already exist and work.

```
 ┌────────────┐  .cdr.xml per LEG    ┌──────────────────┐
 │ FreeSWITCH │ ───────────────────▶ │ /opt/call-       │
 │  on 181    │  two files per call  │  recordings/cdr  │
 └────────────┘                      └────────┬─────────┘
                                              │ every 10s (systemd timer)
                                     ┌────────▼─────────┐
                           STAGE 1   │ cdr-ingest.py    │ 84 KB · 52 functions
                           MEDIATION │ leg pairing      │ WORKS · NOT IN GIT
                                     └────────┬─────────┘
                                              │ one row per CALL
                                     ┌────────▼─────────┐
                                     │ tenant call_     │ × 83 databases
                                     │ history          │
                                     └────────┬─────────┘
                                              │ every 60s (systemd timer)
                                     ┌────────▼─────────┐
                           STAGE 2   │ usage-meter.py   │ classify → rate →
                           RATING    │ report mode only │ cover → ledger
                                     └────────┬─────────┘ WORKS · NOT IN GIT
                                              │
                ┌─────────────────────────────┼─────────────────────────┐
       ┌────────▼────────┐        ┌───────────▼─────────┐   ┌───────────▼────────┐
STAGE 3│ usage_meter     │        │ rating_snapshots    │   │STAGE 4  CHARGING   │
LEDGER │ 4,575 rows      │        │ 1,411 SHA-256 rows  │   │*** MISSING ***     │
       │ mode = 'report' │        │ tamper-evident      │   │no wallet debit     │
       └─────────────────┘        └─────────────────────┘   └───────────┬────────┘
                                                                        │
       ┌─────────────────┐        ┌─────────────────────┐   ┌───────────▼────────┐
STAGE 5│ COST            │        │STAGE 6  INVOICE     │   │STAGE 7  COLLECT    │
       │ *** MISSING *** │        │*** MISSING ***      │   │*** MISSING ***     │
       │ no buy rate     │        │billings = charges,  │   │no dunning ladder;  │
       │ anywhere        │        │no invoice object    │   │69% of value failed │
       └─────────────────┘        └─────────────────────┘   └────────────────────┘
```

## 2.1 Stage 1 — mediation (`/opt/cdr-ingest.py`)

Nobody should rewrite this. It exists because FreeSWITCH writes **one file per
leg**, and a bridged call is always two, each holding half the truth.

| Inside function | What it decides | The rule it applies |
|---|---|---|
| Tenant routing | Whose database the call belongs to | `company_uuid` from the CDR against `companies.db_name`. The SIP domain is a **fallback only** — some legs carry an IP host |
| Leg role | Which file is the carrier leg | Whether either SIP host is a **known carrier IP**. Explicitly *not* the `a_`/`b_` filename prefix, which flips by direction |
| Ambiguity | Both legs, or neither, look like carrier | **Leave them as two rows rather than guess.** A wrong merge is worse than an unmerged pair |
| Correlation | How the pair is matched | `<bridge_uuid>`, falling back to `<signal_bond>`. `bridge_uuid` appears only once media connects, so missed and cancelled calls have none; `signal_bond` is set at setup and covers them |
| Partial arrival | Sibling has not landed yet | Insert alone with `b_leg_uuid` pointing at the expected partner, then **merge into that same row** later |
| End reason | Which hangup cause is true | Prefer whichever is **not** generic `NORMAL_CLEARING` — that is what the innocent side reports |
| Answered | Did it connect | True if **either** leg has a real `answer_stamp`. Independent of hangup cause |
| Idempotency | Safe on a 10-second timer | A file whose uuid already appears as `xml_cdr_uuid` **or** `b_leg_uuid` is done |

**What is wrong with it is not the code.** It is unversioned, exists in one copy
on one machine, and `cdr-ingest-v2.py`, `-v3.py` and `-v4.py` sit beside it with
nothing marking which generation is authoritative.

## 2.2 Stage 2 — rating (`/opt/usage-meter.py`)

Priced against the plan's **outbound** card only. **Inbound is not metered at
all** — every one of the 4,575 rows is outbound.

**The six buckets** — `classify()` assigns exactly one:

| Bucket | What falls in it | Treatment | Live rows |
|---|---|---|---|
| `INTERNAL` | Extension to extension, short numbers, conferences | Never charged | 919 |
| `DOMESTIC` | A country on the plan's own list (US, CA today) | Covered by the seat's minutes | 2,431 |
| `POOL` | A **landline** in a plan's pooled country | Covered while the pool lasts, then rated | **0** |
| `INTERNATIONAL` | Everything else | The destination's rate from the first second | 868 |
| `CAMPAIGN` | A dialler leg | Counted like `DOMESTIC` against the dialler pool | 357 |
| `UNRATED` | No rate row matched | **Flagged, never guessed** | **0** |

*Two zeros worth reading.* `UNRATED = 0` is good news: every dialled number
matched a rate. `POOL = 0` means the pooled-country add-on
(`ADDON_POOL_PER_SEAT = 2000` minutes per seat) is configured for nobody.

**The pricing chain, in call order:**

```
normalise(dest)       strip the dialled number to comparable digits
      ↓
match_rate(digits)    LONGEST dialprefix match in call_rates — the same rule
      ↓               the rest of the platform uses. No match → UNRATED
billed_seconds(...)   whole first block, then whole progressive blocks
      ↓
cycle_start(company)  where this company's billing month began
      ↓
budget_for(...)       plan allowance + addon_pool_minutes() × seats
      ↓
cover(klass, ...)     consume allowance first; rate only the remainder
      ↓
usage_meter row       minutes · covered_min · rate · would_charge · mode
      ↓
snapshot_for(...)     SHA-256 of every input above → rating_snapshots
```

**Why the snapshot must be kept.** A hash of what the rating engine saw is the
difference between "the customer disputes their bill" and "here is exactly which
rate row, which allowance and which plan produced this figure, and here is proof
it has not been edited since." Most billing platforms never build this. Ours has
1,411 of them already.

## 2.3 The three missing stages, as requirements

**Stage 4 — charging.** Turning `would_charge` into `did_charge`. Needs: an
explicit mode flip **per company, never globally and never silently**; a wallet
debit idempotent on the `usage_meter` row id; and a reversal path. The script's
own header prescribes the gate — *the ledger read against real calls for a week*
— and that gate should be honoured, not skipped.

**Stage 5 — cost.** Every `usage_meter` row needs a sibling cost row. Needs a
buy-side rate card per carrier (`ratecards.type` already allows it), and the
carrier that actually carried the leg — which `cdr-ingest.py` already identifies
and then **discards**.

**Stage 6 — invoice.** `billings` is a list of individual charges. An invoice is
a period, a set of lines, a tax calculation, a status and a number, reviewable as
a draft before issue.

---

# 3 · The target architecture

Three new services and one new database. **Nothing that exists is replaced.**
Every addition below is an extension of something already running, and the
reason each one exists is written next to it.

## X.1 The principles the build must follow

1. **One writer per fact.** `central-identity` owns the person;
   `central-company-profile` owns the company row. Extend them. Never add a
   second writer of the same field.
2. **Money is append-only.** A charge, a rated row, a cost row and a ledger
   entry are never updated and never deleted. A correction is a new row.
3. **The write path and the read path are separate.** No report ever fans out
   across the tenant databases at request time.
4. **Metering before billing.** Nothing is billed that was not first metered as
   an immutable event carrying an idempotency key.
5. **Authorise every route, not every screen.** Hiding a menu item is not
   access control.
6. **Fail closed.** Copy the decision order already written in
   `helpers/adminScope.ts`.
7. **Honest labels.** A control that does nothing yet says so on the screen.
8. **Evidence with every claim**, naming the host it came from.

## X.2 The shape of the system

```
                  ┌──────────────────────────────────────────┐
                  │  admin-portal   React + Vite             │
                  │  permission-aware nav · saved views      │
                  │  admin-unified.mycountrymobile.com       │
                  └───────────────┬──────────────────────────┘
                                  │ HTTPS · platform token + scope
                  ┌───────────────▼──────────────────────────┐
                  │  admin-api                        NEW    │
                  │  authN · authZ per route · audit ·       │
                  │  idempotency · rate limit · aggregation  │
                  └──┬───────────┬───────────┬───────────┬───┘
                     │           │           │           │
       ┌─────────────▼──┐ ┌──────▼──────┐ ┌──▼────────┐ ┌▼───────────┐
       │ default-api    │ │ billing-core│ │ reporting │ │ central-*  │
       │ EXISTING       │ │        NEW  │ │      NEW  │ │ EXISTING   │
       │ tenant ops     │ │ plans       │ │ rollups   │ │ identity   │
       │ numbers        │ │ charging    │ │ exports   │ │ company    │
       │ provisioning   │ │ cost        │ │ scheduled │ │ policy     │
       │ 126 admin rts  │ │ invoicing   │ │  reports  │ │ outbox     │
       └────────┬───────┘ └──────┬──────┘ └─────┬─────┘ └──────┬─────┘
                │                │              │              │
 ┌──────────────▼────────────────▼──────────────▼──────────────▼──────┐
 │  Data on 181                                                        │
 │  MySQL   83 tenant databases (UNCHANGED) + NEW  mcm_control         │
 │  MongoDB AI sessions + livekit_agent_daily_analytics (UNCHANGED)    │
 │  NEW     fact_* rollup tables inside mcm_control                    │
 │  Redis   idempotency keys · entitlement cache · live counters       │
 └──────────────────────────────┬─────────────────────────────────────┘
                                │
 ┌──────────────────────────────▼─────────────────────────────────────┐
 │  Ingest                                                       NEW  │
 │  existing: cdr-ingest.py → call_history → usage-meter.py           │
 │  to add:   SMS · DID orders · AI sessions · carrier invoices ·     │
 │            payment webhooks                                        │
 └────────────────────────────────────────────────────────────────────┘
```

## X.3 Why a separate `admin-api` rather than more routes on `default-api`

- **One place to enforce authorisation, audit and idempotency**, instead of
  retro-fitting 126 existing route handlers one at a time.
- **`default-api` is the customer API, and it shares a box with the switch.** A
  superadmin report must not be able to exhaust the connection pool that
  customers' calls depend on. `tenantDb()` makes that a live risk today.
- It lets the commercial work start **without touching any `central-*` service**,
  which Section 9's reconciliation has not yet cleared.

The 126 existing routes keep working: `admin-api` proxies them unchanged for one
release, then they migrate one screen at a time, each gaining a permission key
as it moves.

## X.4 The control database — `mcm_control`

One shared MySQL schema on 181. **Not per tenant**: these are business-wide
facts. Every money table is append-only.

### Plans, subscriptions and entitlements

| Table | Key columns |
|---|---|
| `plan` | `uuid`, `code`, `name`, `product_line`, `is_public`, `archived_at` |
| `plan_version` | `plan_uuid`, `version`, `effective_from`, `effective_to`, `status` (draft/active/retired), `published_by`, `published_at`, `currency`, `billing_period`, `base_price`, `commitment_months` |
| `plan_entitlement` | `plan_version_uuid`, `key`, `limit_type` (hard/soft/unlimited), `included_qty`, `overage_price`, `unit` |
| `plan_rate_binding` | `plan_version_uuid`, `service` (CALL/SMS/MMS/FAX/DID), `direction`, `ratecard_uuid` |
| `addon`, `addon_version` | The same version shape as plans |
| `subscription` | `company_uuid`, `plan_version_uuid`, `quantity`, `status` (trial/active/past_due/suspended/cancelled), `current_period_start`, `current_period_end`, `trial_ends_at` |
| `subscription_item` | `subscription_uuid`, `addon_version_uuid`, `quantity` |
| `subscription_change` | Append-only: every plan move, with actor and reason |

**Why versions.** Today a `plan_uuid` column on the company row is the whole
model, and editing a plan silently re-prices every customer already on it. A
customer must stay bound to the version they bought. That is grandfathering, and
no enterprise agreement is signed without it.

### Metering, rating, charging

| Table | Key columns |
|---|---|
| `usage_event` | `company_uuid`, `service`, `event_time`, `quantity`, `unit`, `source` (freeswitch/sms/ai/did), `source_ref`, **`idempotency_key` UNIQUE**, `raw` JSON — append-only |
| `rated_usage` | `usage_event_uuid`, `subscription_uuid`, `ratecard_uuid`, `rate_applied`, `billable_qty`, `sell_amount`, `currency`, `rating_version` — append-only |
| `rating_snapshot` | The existing `usage_meter_rating_snapshots` shape: `evidence_version`, `snapshot_sha256`, `snapshot_json`, `observed_at` |
| `charge_event` | `rated_usage_uuid`, `wallet_txn_uuid`, `charged_at`, `reversal_of` — the missing Stage 4 |

The existing `usage_meter` table **is** `rated_usage` in an earlier form. The
migration is to widen it, not to replace it, and to keep writing the snapshots.

### Cost

| Table | Key columns |
|---|---|
| `cost_rate_card`, `cost_rate` | The buy-side mirror: `vendor`, `dialprefix`, `destination`, `cost`, `billing_increment`, `effective_from` |
| `cogs_event` | `usage_event_uuid`, `company_uuid`, `cost_type`, `vendor`, `cost_amount`, `currency`, `source` (estimated/vendor_invoice), `reconciled_at` — append-only |
| `vendor_price_book` | `vendor`, `sku` (e.g. `gpt-4o:input`, `tts:per_1k_chars`), `unit`, `unit_price`, `effective_from` |
| `vendor_invoice`, `vendor_invoice_line` | The supplier's own bill, imported, so estimate can be reconciled against actual |

### Finance

| Table | Key columns |
|---|---|
| `invoice` | `company_uuid`, `number`, `status` (draft/issued/paid/part_paid/overdue/void), `period_start`, `period_end`, `subtotal`, `tax`, `total`, `currency`, `due_at`, `issued_at` |
| `invoice_line` | `type` (subscription/usage/addon/did/one_off/credit), `description`, `qty`, `unit_price`, `amount`, `rated_usage_ref`, `tax_calculation_id` |
| `ledger_entry` | Double entry: `account`, `company_uuid`, `debit`, `credit`, `currency`, `ref_type`, `ref_uuid`, `posted_at` — append-only, never edited |
| `credit_note` | `invoice_uuid`, `amount`, `reason`, `approved_by` |
| `dunning_state` | `company_uuid`, `stage`, `attempts`, `next_action_at`, `suspended_at` |
| `wallet_transaction` | Balance movements, append-only, **idempotent on the source reference** |

### Governance

| Table | Key columns |
|---|---|
| `admin_user` | `email`, `status`, `mfa_enrolled_at`, `last_login_at` |
| `admin_role`, `admin_permission` | `role_code`, `permission_key`, `effect` (allow/deny) |
| `admin_grant` | `admin_uuid`, `role_uuid`, `scope` (all / organisation list / company list), `granted_by`, `expires_at` |
| `admin_action_audit` | `admin_uuid`, `permission_key`, `route`, `method`, `target_type`, `target_uuid`, `company_uuid`, `before` JSON, `after` JSON, `outcome`, `status_code`, `client_ip` — append-only, kept seven years |
| `impersonation_session` | `admin_uuid`, `company_uuid`, `user_uuid`, `reason`, `ticket_ref`, `started_at`, `expires_at`, `ended_at`, `actions_count` |
| `approval_request` | The two-person rule: `kind`, `payload`, `requested_by`, `approved_by`, `state` |

## X.5 How cross-tenant reporting works

The part most likely to be got wrong, so it is prescribed rather than suggested.

**Forbidden:** a report endpoint that loops over the tenant databases at request
time. `tenantDb()` opens a **new connection pool on every call**; 83 pools will
take down the box that carries live calls.

**Required — three layers:**

1. **Collect.** Producers write `usage_event` rows through the ingest API with an
   idempotency key derived from the natural key — call uuid plus leg, message id,
   AI session id. Re-delivery is then free. `cdr-ingest.py` already proves this
   pattern works; extend it rather than inventing a second one.
2. **Roll up.** Scheduled jobs build `fact_daily_company_usage`,
   `fact_daily_company_revenue`, `fact_daily_company_cost`,
   `fact_daily_platform_summary`, `fact_daily_carrier_quality` and
   `fact_daily_ai_usage`. One row per company per day per service. Each rollup is
   **idempotent for a given day** — re-running a day replaces it. A `rollup_run`
   table holds the watermark, row counts and duration.
3. **Serve.** Every report endpoint reads only `fact_*`. Nothing else.

**Real time, where it genuinely matters** — live calls, registrations, spend
against a cap — comes from Redis counters updated on the ingest path, never from
the facts.

**Do not over-build this.** Around 1,700 calls a day. MySQL rollup tables carry
that for years. **No Kafka, no ClickHouse, no data lake.** If sustained ingest
passes roughly 50 events a second, revisit it — and say so in writing first.

## X.6 API conventions for everything new

- `/api/v1/...`, versioned from the first commit. A response shape is never
  changed in place.
- Every list endpoint takes `page`, `limit` (max 200) and `sort`; cursor
  pagination above 10,000 rows.
- Every mutating endpoint accepts `Idempotency-Key` and honours it for 24 hours.
  The auto-recharge defect in the register is exactly what this prevents.
- **Every endpoint declares exactly one `permission_key`**, checked in middleware
  before the handler runs. A handler with no declared key **must stop the service
  from starting** — a missing check should break the build, not leak.
- **`X-ORG-ID` stops being trusted.** Scope comes from `admin_grant`. A header
  naming an organisation the caller has no grant for returns **403**, and the
  attempt is audited.
- Errors as `problem+json` with a stable `code` and a `trace_id`.
- Money as **integer minor units with an explicit currency**. Never a float.
- Time in UTC in storage and on the wire; the viewer's zone only at render.

## X.7 The front end

Both portals stay React + Vite. What `admin-portal` needs added:

- **A permission-aware shell.** Navigation and actions render from the
  permissions the API returned for this administrator. No hard-coded menus —
  which is also what fixes the two working screens currently missing from the
  navigation.
- **One table component** behind every list: server-side paging, sort, column
  chooser, saved views, and export that goes through the async export API rather
  than the browser assembling a large file.
- **A `<NotYetActive>` badge.** One component, used on every control that does
  not work yet — starting with the Cost, Charge and Profit columns.
- **A global company switcher** with a recent list and keyboard access.
- **Design tokens and a component library**, so the provider portal and the
  tenant platform stop diverging visually.
- Route-level code splitting; first contentful paint under two seconds cold.
- **WCAG 2.1 AA and keyboard-complete.** Support staff live in this tool all day.

---

# 4 · How a platform decision is resolved

Two cascades. Neither exists today; both must be **one function with one test
suite**, not a check scattered through 126 route handlers.

## 3.1 May this member of our staff do this?

```
Who is calling?                    admin token → admin_user
      ↓ no → 401
Which capability is this route?    every route declares exactly ONE permission key
      ↓ none declared → THE SERVICE REFUSES TO START
Do their grants include it?        admin_grant → admin_role → admin_permission
      ↓ no → 403, and the refusal is recorded
Is the target inside their scope?  organisation / company set on the grant
      ↓ no → 403, and the refusal is recorded
Is the capability sensitive?       re-authenticate, and/or require a second approver
      ↓ no second approver → 202 pending, not 200 done
                    ↓
              allow, and record it
```

**Fail closed at every arrow.** A caller whose role cannot be resolved is
refused, not defaulted. This is the decision order already written and commented
in `helpers/adminScope.ts` for the customer side — reuse the shape, so there is
one model in the building rather than two.

**Record refusals, not only grants.** A 403 nobody logged is an attack nobody
noticed.

## 3.2 May this company place this call?

```
Destination country on the company's allow list?   ENFORCED TODAY
      ↓ no → refused
Company suspended?                                 NOT CHECKED — BUILD
      ↓ yes → refused, defined SIP cause, logged with reason
Wallet above zero / inside its cap?                READ, NEVER COMPARED — BUILD
      ↓ no → refused for chargeable destinations only
Is this an emergency number?                       NEVER REFUSED, at any step
                    ↓
                  allow
```

The emergency branch is written **first** in the dialplan, not last, and is
tested separately from everything else in this document.

---

# 5 · The shape of the platform

```
organisation  (website_settings — brand/reseller boundary; ONE exists today)
    │
    ├── plan ──▶ plan_version ──▶ plan_entitlement        (versions: TO BUILD)
    │              │                                       plans: 18 rows today
    │              └──▶ plan_rate_binding ──▶ ratecard ──▶ call_rates  92,622
    │                                          │           sms_rates      651
    │                                          └── type = 'Sell' ONLY
    ├── addon_catalogue (10) ──▶ addon_plan_overrides ──▶ company_addons
    │
    ├── company  (83 rows; 72 live) ─── each owns ──▶ its own MySQL database
    │      ├── subscription (TO BUILD — today: a plan_uuid column on the company)
    │      ├── company_licenses 2,151   ├── sites 105
    │      ├── users 3,304              ├── did_numbers 70
    │      ├── wallet = companies.credits (read by the switch, never compared)
    │      └── usage_meter rows ──▶ usage_meter_rating_snapshots
    │
    ├── provider (3 carriers — ALL with a DANGLING ratecard_uuid)
    ├── did_inventory (52) ──▶ did_countries_package_cost (56 countries,
    │                          placeholder values: local 1 / mobile 0 / tollfree 1)
    │
    └── admin_user  ← ONE ROW. role ENUM('AD','SA').
                      This is the whole of platform identity today.

    domain_outbox ──▶ domain_outbox_deliveries ──▶ 5 consumers
        3 event types · 820 deliveries · 0 failures · consumers alive
```

Read two things off this. First, the platform already has a proper event backbone
and it is healthy — it simply carries nothing commercial. Second, every
commercial object either does not exist, or is a single column on the company
row.

---

# 6 · Who may do what — two axes, not a list of roles

## The mistake to avoid

The instinct is to invent seven role names. That produces a list nobody can
extend, and the eighth requirement arrives within the month.

Both reference products were studied for this (their corpora are mirrored at
`docs/company-structure-reference`, 889 and 918 documents, captured 8 September).
They disagree, and the disagreement is the lesson.

| | Reference A | Reference B |
|---|---|---|
| Scope unit | **Division** — up to 50 arbitrary named boxes | **Office** — geography only |
| Roles | Composed from **1,435 permissions in 74 domains** | 6 admin tiers + 5 fixed roles |
| Custom roles | Yes | **"Custom roles are not supported at this time"** |
| Group granularity | Yes | **"Not yet"** |
| Config audit log | Yes | **Not documented anywhere in 918 articles** |

Reference B's customer who wants to delegate "the wholesale business" must either
pretend it is an office or grant company-wide access. **Everything about
delegated administration follows from having an arbitrary scope unit or not.**

## The formula

> **Grant = subject × scope × role**

Reference A is explicit that a division is **an access boundary, not a settings
level**: it holds no configuration of its own, only *objects*, and roles are
granted *over* it. It also names three things a division deliberately does
**not** isolate — **billing, security policy and the audit log**. Those stay at
the top, for everyone.

That last rule transfers to us exactly: **a scoped platform admin never inherits
the books or the audit trail.**

One warning worth putting on our own screen, in their words: customers routinely
assume a division is a mini-company. It is not.

## Axis 1 — the capability set

A **permission key per capability**, named after the business act so an auditor
can read the log — not per screen:

```
company.view · company.create · company.suspend · company.purge
plan.view · plan.edit · plan.publish · plan.migrate
rate.view · rate.edit · rate.publish
cost.view · cost.edit · margin.view
invoice.view · invoice.issue · invoice.void · credit.issue
payment.retry · dunning.override
number.order · number.assign · number.release · carrier.edit
recording.play · recording.export
impersonate.start
report.view · report.export.pii
admin.grant · admin.role.edit · audit.view
```

System roles are **bundles of keys**; a custom role is a bundle somebody made.
We support custom roles from day one — the exact place Reference B says "not at
this time".

| Role | The one sentence that defines it |
|---|---|
| **Break-glass owner** | Recovers access and restores admin rights. Nothing else. Every use alerts. Neither reference product models one |
| **Platform owner** | Everything, including granting roles. Two people, no more |
| **Finance** | Plans, rates, cost, invoices, credits, dunning. **No** customer data, **no** recordings |
| **Support L1** | Read a company, read its calls, start an impersonation. Changes nothing commercial |
| **Support L2** | L1, plus numbers, plus re-sends, plus a bounded credit |
| **Network operations** | Carriers, numbers, quality, alerts. No money, no personal data |
| **Compliance** | Retention, legal hold, the audit log. Cannot change configuration |
| **Read only** | Sees; touches nothing. The default for a new hire and for auditors |

## Axis 2 — the scope

| Scope | Means |
|---|---|
| `all` | Every organisation, **including ones created later** — a separate, visibly flagged choice |
| `organisation:[…]` | Named brands only |
| `company:[…]` | Named customers only — the shape a reseller's own staff would get |

There is one organisation and 83 companies today, so the axis looks unnecessary.
**Build it anyway.** The reseller decision (Section 16) turns on it, and
retrofitting scope is far harder than carrying an unused column.

## Four rules that close almost every hole

1. **Money and account shape sit above ordinary admin.** Support can act on a
   customer all day and still not change what that customer pays.
2. **Reading a person's data and changing it are different grants.** And
   `recording.play` is separate again, and is logged **as a read**.
3. **Nobody may grant a role they do not hold, or outside their own scope.** This
   single rule closes almost every privilege-escalation path.
4. **A grant can expire.** A contractor, an auditor and an incident all want
   access that ends by itself.

## The audit obligation, stated once

Every decision the cascade makes — allow and refuse alike — writes: **who, when,
from which IP, which permission key, which route, which target, what changed,
outcome.** Append-only, kept seven years, readable under `audit.view`.

**Log reads, not just writes.** The rarest governance control in this market, and
the one nobody has, is an audit of who *listened to a recording*. After an
incident that is the only question anyone asks.

---

# 7 · How a price is decided

Our cascade — already implemented — written out so nobody re-derives it:

```
1. Which bucket?        classify()
2. Which rate?          longest dialprefix match. No match → UNRATED.
                        NEVER a guessed rate
3. How many seconds?    billed_seconds(billsec, first_block, next_block)
4. How much allowance?  budget_for() = plan allowance + addon pool × seats,
                        measured from cycle_start(company)
5. What does it cost?   cover() consumes allowance first; rate the remainder
6. What is the evidence? SHA-256 snapshot of every input above
```

**Three rules to add, none of which exists:**

- **A published rate card version is immutable.** A call rates against the
  version in force when it was made. Today rates are edited in place, so
  re-rating a historical call gives a different answer after every edit.
- **Rounding is a published property of the card.** Reference B bills toll-free
  inbound **rounded up to the whole minute** — 62 seconds costs two — and says so
  plainly. Whatever we choose goes on the card and on the invoice.
- **An internal call is two legs and one call.** Reference B counts it as two
  (leaving the caller, arriving at the callee). That is a *counting* decision,
  and if we do not settle it explicitly our call counts will not reconcile with
  our minutes.

---

# 8 · How cost is decided — the mirror that does not exist

The largest single gap on the platform, and the reason no margin figure on any
screen can be trusted.

**What a cost event must carry:**

| Field | Why |
|---|---|
| `usage_event_ref` | So sell and cost meet on the same call, message or session |
| `cost_type` | `carrier_call` · `carrier_sms` · `did_rental` · `llm_token` · `tts` · `stt` · `storage` · `infra` |
| `vendor` | Today the carrier that carried a leg is identified and then discarded |
| `cost_amount`, `currency` | Integer minor units. Never a float |
| `source` | `estimated` (our buy card) or `vendor_invoice` (theirs) |
| `reconciled_at` | An estimate never checked against a real invoice is a guess |

**Four streams, four shapes:**

1. **Carrier minutes and messages** — a dated buy-side card per carrier. The
   `type` column exists and has never held anything but `Sell`.
2. **Number rentals** — `did_countries_package_cost` holds 56 countries of
   placeholders, while the Number Stock screen prints *"$39.90 per month, before
   margin"* on top of them.
3. **AI tokens** — the only stream with real per-unit data flowing.
   `livekit_agent_daily_analytics.total_cost_usd` is written daily. It needs a
   **`vendor_price_book`** (`gpt-4o:input`, `tts:per_1k_chars`,
   `stt:per_minute`, each dated) so the figure can be recomputed and corrected.
4. **Storage and infrastructure** — allocated, not measured. Say so on the
   screen.

**The commercial fact to put in front of the owner.** Reference B charges its
contact-centre seats per domestic minute while giving its UC seats unlimited
domestic calling. Ours gives everything away: 3,232 domestic, 707 internal and
505 campaign minutes absorbed by allowances in seven weeks, against **$27.16** of
international. That is a pricing position nobody chose, and it cannot be chosen
until cost exists.

---

# 9 · What is already built and not yet live

**Read this section before scoping anything in Section 12.** A great deal of
the work in this pack may already exist. It is not missing — it is *stranded*,
in five separate holding areas that nobody can reconcile against each other.

This is the single most important finding in the engagement, and it reframes the
job: **this platform does not have a development problem. It has a release
problem.**

## 8.1 The five holding areas, measured

| Where finished work sits | How much | Measured by |
|---|---|---|
| **Unmerged branches**, two GitHub repos | **144 of 193** carry commits not in `main` | `git rev-list --left-right --count main...<branch>` over every remote ref, after a fresh fetch |
| **Patch bundles** in this repo, `backend-patches/` | **59 directories** | `ls -d */` |
| **Staged patches on the live server**, `/root/patches-staged` | **76 items** | `ls` on 181 |
| **Loose deploy directories on the live server**, `/root/deploy-*` | 4 directories + 4 loose `patch_*.py` | `ls -d /root/deploy-*` |
| **Worktrees on the build server** | **63** | `git worktree list` |

## 8.2 How the work actually reaches production today

It does not reach production by a build. It reaches production by **hand-editing
compiled JavaScript on the live server.**

Every such edit leaves a dated `.bak-<name>-<timestamp>` file beside the file it
changed. Counting those inside the *running* builds:

| Running service | Hand-patch backups inside the live build |
|---|---|
| `default-api` | **350** |
| `tenant-api` | **88** |
| `campaign-api` | **70** |
| `notification-api` | 5 |
| `sms-api` | 2 |
| `security-api` | 1 |
| **Total** | **516**, dated 1 September to 19 September |

`PlansController.js` alone carries **seven** different hand-patches from 12–15
September. The `dist` directory itself was last **built** on **16 September at
18:10** — everything after that date is surgical edits to compiled output.

**The named patches include the security work.** `ipallowlist` (8 files),
`audittrail` (8), `permshadow` and `permshadow2` (16), `scopev2` (5),
`route-auth` (4), `signup-hardening` (4), `googlesso` (4), `tls` (3), `twostep`
(3). So the security fixes largely *are* live — applied this way.

**What this costs us, precisely:**

- Nobody can say which commit is running. There is no `src` directory and no
  git checkout anywhere on the live host — **all 30 services are plain
  directories, not working copies.**
- Rollback is a `dist.rollback-*` folder copied by hand. Six of them sit in
  `default-api` today.
- A rebuild from source would **silently revert 516 hand-patches**, including the
  security ones. This is now the single largest operational risk on the platform,
  and any developer told to "just redeploy" will cause an incident.

> **Rule for the incoming team, before any other rule.** Do not rebuild and
> redeploy any service from source until the reconciliation in Section 12, Wave
> One is complete and signed off. A clean build today is a security regression.

## 8.3 Where the two front ends stand

| Site | Served from | Last built | State |
|---|---|---|---|
| `unified.mycountrymobile.com` (tenant platform) | `/home/mycountrymobile-web/dist` on **215** | **21 Sep 08:15** | Current |
| `admin-unified.mycountrymobile.com` (provider portal) | `/var/www/admin-unified/dist` on **181** | **18 Sep 12:15** | Matches `admin-portal`'s last commit (18 Sep) — **the superadmin front end is in step with its source** |
| — | `/var/www/admin-portal/dist` on 181 | **13 Aug** | An abandoned earlier copy still on disk. Delete or document |

Both front ends are React + Vite. The superadmin one is a **separate
application** on Bitbucket (`bitbucket.org:mycountry/admin-portal`), 274 files,
and **3 commits in its entire history** — so it has no usable history and nothing
in it can be rolled back to a known point.

## 8.4 The unmerged work worth reading before estimating

Twelve of the 144 unmerged branches are **security** work. Their own commit
subjects describe holes that a developer would otherwise rediscover and rebuild:

| Branch | Ahead | What its own commit says |
|---|---|---|
| `security/c1-c2-c3-role-scope-20260921` | 103 | "live evidence, deploy order, rollback" |
| `security/api-guard-truth-20260921` | 83 | the API guard truth lane |
| `security/correction-s3-queue-authz-20260920` | 64 | queue authorisation correction |
| `security/lane-r-contact-center-authz-20260920` | 58 | per-row table, six areas, what is still open |
| `security/lane-u-did-list-auth-20260920` | 56 | owner approved applying the `did/list` auth patch |
| `security/lane-l-roles-contact-center-20260920` | 55 | "the contact-centre authorisation, and the door it found open" |
| `security/lane-g-role-model-20260920` | 54 | the corrected seven-concept role reference |
| `security/correction-s1-s2-20260920` | 50 | how to verify the thin bundles |
| `security/lane-c-people-access-20260920` | 50 | people-access board rows |
| `security/lane-k-tenant-isolation-20260920` | 50 | **tenant isolation** — what was built, what is still open |
| `security/service-hardening-20260920` | 31 | "**tenant-api answers on every interface and asks nobody who they are**" |
| `security/p05-cc5-dist-patches-20260920` | 24 | "**P0-5 is a live no-credential hole for anything on 181**" |

Two integration branches already exist that attempt to combine this work:
`integration/customer-account-20260921` (171 commits ahead) and
`integration/all-lanes-20260920` (116 ahead, *"all eleven branches merged, and
they do combine"*).

There is also a **CI and browser-test branch** —
`build/ci-and-browser-tests-20260921`, 84 commits ahead, whose subject reads
*"Deploy guard: `--apply` only through the lock, from a clean tree"*. **The
deployment discipline this pack asks for has already been written and has not
been merged.**

## 8.5 What the incoming team must therefore do first

Not build. **Reconcile.** For every one of the 144 branches, 59 bundles and 76
staged patches, answer three questions and publish the answer as one table:

1. **Is it already live?** Compare the artefact against the running build, file
   by file, and name the file and hash that proves it.
2. **Is it superseded?** A hand-patch may have overtaken the branch, or the
   reverse.
3. **Is it wanted?** Some of it will be abandoned experiments. Say so and close
   it, rather than leaving it to be rediscovered.

Only what survives all three questions is work. Everything else is noise that has
been costing this project weeks.

---

# 10 · The functionality register

What the platform side must be able to do, what exists, and whether anything acts
on it. **"Does anything act on it" is the column people skip and the one that
matters** — a setting that saves and is read by nothing is not a feature, and if
the screen does not say so it is worse than absent.

Key: **Works** · **Partly** · **Inert** (present, nothing acts on it) ·
**Missing** · **Stranded** (built, not live — see Section 9)

## A · Platform and tenants

| # | Capability | State | Note |
|---|---|---|---|
| A1 | List, search and open every company | **Works** | 72 live companies |
| A2 | Create a company by hand | **Works** | |
| A3 | Self-serve sign-up to a working phone, unattended | **Partly** | Known failure at the final step, stale one-use captcha token. `signup-v2` bundle exists |
| A4 | Provisioning as a resumable state machine | **Missing** | `createDatabase()` loops migrations and re-throws on failure. No rollback, no retry, no record of the failed step |
| A5 | Suspend / reactivate / cancel / purge | **Inert** | Status exists; the switch never reads it |
| A6 | Deleting a company deletes its data | **Missing** | 83 databases for 83 companies; 11 belong to deleted companies |
| A7 | Organisation (brand) boundary | **Partly** | `website_settings` exists; one organisation; `X-ORG-ID` comes from the client and entitlement is never checked |

## B · Plans, pricing and entitlements

| # | Capability | State | Note |
|---|---|---|---|
| B1 | Plan catalogue | **Works** | 18 plans, product lines, trial, status |
| B2 | Plan **versions**, effective dates, grandfathering | **Missing** | Editing a plan re-prices every existing customer retroactively |
| B3 | Entitlements resolved at runtime by every service | **Partly** | `company_licenses` (2,151), `role_features` (51), `plan_features` JSON |
| B4 | Add-on catalogue | **Partly / Stranded** | 10 catalogue rows; the live screen returns **422** on `POST admin/addon/list` |
| B5 | Sell rate cards | **Works** | 92,622 call rates, 217 each SMS/MMS/fax |
| B6 | Rate card **versions** and dated changes | **Missing** | Edited in place |
| B7 | Bulk rate import with a dry-run diff | **Missing** | Row-at-a-time, plus a blunt increase/decrease endpoint |
| B8 | Quote / custom plan for one customer | **Partly** | `/custom-plan-request` exists and is empty |

## C · Metering, rating and charging

| # | Capability | State | Note |
|---|---|---|---|
| C1 | CDR mediation, two legs to one call | **Works** | Every 10s. **Not in git** |
| C2 | Outbound rating against the plan | **Works** | Every 60s. **Not in git** |
| C3 | Tamper-evident rating evidence | **Works** | 1,411 SHA-256 snapshots |
| C4 | **Inbound** metering | **Missing** | Every metered row is outbound |
| C5 | SMS / MMS / fax metering | **Missing** | `sms_rates` exist; no meter writes |
| C6 | AI session metering | **Works** | Per company/agent/day, tokens and cost |
| C7 | Charging — debit the wallet | **Missing** | `mode='report'` on all 4,575 rows |
| C8 | Spend caps and spend alerts | **Missing** | Neither reference product ships this either |

## D · Cost and margin

| # | Capability | State | Note |
|---|---|---|---|
| D1 | Buy-side rate cards | **Missing** | `ratecards.type` allows it; zero rows |
| D2 | Carrier attributed to the leg that carried it | **Missing** | `cdr-ingest.py` identifies it, then discards it |
| D3 | DID cost per country | **Inert** | 56 countries of placeholders (1 / 0 / 1) |
| D4 | AI token price book | **Missing** | `total_cost_usd` is written; the price behind it is not configurable |
| D5 | Margin by company / plan / destination / carrier | **Inert** | Call Analytics has Cost, Charge and Profit columns; a real call shows `0.000 / 0.000 / blank` |
| D6 | Vendor invoice reconciliation | **Missing** | |

## E · Money in

| # | Capability | State | Note |
|---|---|---|---|
| E1 | Charges recorded | **Works** | `billings`, 412 rows |
| E2 | **Invoice** object — period, lines, tax, status, number | **Missing** | |
| E3 | Payment capture, retries, disputes | **Partly** | Stripe fields, `payment_webhooks` 138, `payment_disputes` 0 |
| E4 | Dunning ladder | **Missing** | **69% of billed value failed; the dashboard tile reads "0 — Payment not settled"** |
| E5 | Credits, refunds, write-offs | **Partly** | Refund columns on the charge row; no approval path |
| E6 | Wallet / prepaid balance | **Partly** | `companies.credits`; auto-recharge fired 3 times in 9 minutes for one company on 28 July |
| E7 | Revenue metrics — MRR, ARR, ARPU, churn | **Missing** | Dashboard shows US$4,201 for the year; no obvious query reproduces it |

## F · Numbers and carriers

| # | Capability | State | Note |
|---|---|---|---|
| F1 | Number inventory, stock levels, assignment | **Works** | Shelf 21 / reserved 0 / sold 31 |
| F2 | Order, port in and out, quarantine before re-issue | **Partly** | No quarantine |
| F3 | Carrier records | **Partly** | 3 carriers — **all three point at a `ratecard_uuid` that matches no row** |
| F4 | Least-cost routing / carrier choice | **Missing** | Carrier list is a hard-coded JSON literal inside a SQL query |
| F5 | Carrier quality — ASR, ACD, PDD, MOS | **Missing** | |
| F6 | Emergency address per number | **Partly** | |

## G · Reporting and analytics

| # | Capability | State | Note |
|---|---|---|---|
| G1 | Executive dashboard, all tenants | **Partly** | Company count reconciles exactly; the revenue figure does not |
| G2 | Cross-tenant aggregation | **Missing** | No rollup; 83 separate databases |
| G3 | Per-company call and SMS analytics | **Partly** | Company-scoped only; cost/profit columns inert |
| G4 | Scheduled reports and CSV export | **Partly** | `ScheduledReportService` exists for tenants |
| G5 | Report builder, saved views | **Missing** | |
| G6 | "Data as of" and row counts on every report | **Missing** | |

## H · Support and impersonation

| # | Capability | State | Note |
|---|---|---|---|
| H1 | Per-company 360 view | **Partly** | 13 sub-pages exist |
| H2 | Impersonation, governed | **Partly** | `admin/login-with-token/:uuid` exists; no reason, no expiry, no consent, no audit |
| H3 | Live call trace by UUID | **Missing** | |
| H4 | Guided troubleshooting | **Missing** | |
| H5 | Master OTP | **Works (live), Missing (source)** | Live API answers 401; the string does not exist in the 215 checkout |

## I · Trust, safety and compliance

| # | Capability | State | Note |
|---|---|---|---|
| I1 | Fraud and toll-fraud detection | **Missing** | Reference B's only published control is a **default block on high-cost jurisdictions, lifted by written request**. Preventive, not detective. We should do both |
| I2 | KYC on sign-up | **Missing** | |
| I3 | DNC | **Partly** | Screens exist; the route dropped the session when opened |
| I4 | Recording retention, legal hold, **access audit** | **Partly** | `RetentionPolicy` exists; playback access is not audited |
| I5 | 10DLC / STIR-SHAKEN registry | **Partly** | Real submissions happen; no registry screen |
| I6 | Data subject export / erasure | **Missing** | Deleting a company leaves its database |

## J · Platform administration

| # | Capability | State | Note |
|---|---|---|---|
| J1 | More than one administrator | **Missing** | **One row in `admins`** |
| J2 | Roles and permission keys | **Missing** | `ENUM('AD','SA')`; all 126 routes share one identical check |
| J3 | Scope on a grant | **Missing** | `X-ORG-ID` is taken from the client header |
| J4 | Admin action audit | **Missing** | Customers have 66,729 security audit rows; the platform has none |
| J5 | Two-person rule on dangerous acts | **Missing** | |
| J6 | MFA and IP allowlist for platform staff | **Partly** | `IpAllowlistService` exists; `ipallowlist` hand-patches are live |
| J7 | One unauthenticated admin route | **Defect** | `POST /api/admin/organisation/get-meta-data` |

---

# 11 · Non-functional requirements

Measured targets, not aspirations. Each one is a thing the vendor is held to.

| Area | Requirement |
|---|---|
| **Availability** | Provider portal 99.5%. It must remain possible to **suspend a customer while the portal is degraded** — the enforcement path cannot depend on the user interface |
| **Performance** | Any dashboard tile p95 under 800 ms over a 13-month window; any list p95 under 1.5 s; an export of a million rows is asynchronous with progress and an expiring link |
| **Correctness of money** | Integer minor units end to end. Every rated row carries its snapshot. A re-run of any batch produces no duplicate and no missing row |
| **Data retention** | `usage_event` 25 months hot then archived; `admin_action_audit` seven years; recordings per the retention policy; **a deleted company's database is dealt with deliberately** — today 11 survive their owners |
| **Backup and recovery** | `mcm_control` joins the existing nightly path (21:30 UTC to `/home/mysql` on 181, copied to 215). RPO 24 hours, RTO 4 hours, and **a restore tested once a quarter and the test written down** |
| **Security** | Platform MFA mandatory; IP allowlist on the provider portal; **a signing key separate from customer tokens**; 30-minute idle session; no personal data in logs or URLs |
| **Observability** | Structured JSON logs carrying `trace_id`; request-rate, error-rate and duration per route; alerts on rollup lag, ingest gap, failed-payment rate, negative margin, carrier ASR drop, enforcement failure and any spike in 403s |
| **Auditability** | Every platform action and every refusal recorded, including reads of recordings and exports containing personal data |
| **Compliance posture** | The governance tables exist so that a future SOC 2 or ISO 27001 audit is possible. Design for it now; do not certify now |
| **Environments** | dev → staging → production, with **a staging environment that is not 181**. Standing it up is part of Wave One, because the testing in the security section is unsafe on the box carrying live calls |
| **Supportability** | Every service in version control, every deployment through one locked path, every release rollback-able by a documented procedure that has been rehearsed |

---

# 12 · What to build, in order

**There are no dates in this section, deliberately.** The owner has stated there
is no estimated timeline. What matters is the order, because each wave unblocks
the next, and doing them out of order wastes the work.

## Wave One — reconcile before you build. Nothing else starts first.

All three are cheap, none depends on the others, and every later wave is
dangerous without them.

- **W1.1 — The reconciliation table (Section 8.5).** 144 branches, 59 bundles, 76
  staged patches: live / superseded / wanted, one row each, with the evidence.
- **W1.2 — Put the running system under version control.** The 516 hand-patches
  become a real source tree that builds to the same behaviour; the 10 services
  with no repository get one; `/opt/cdr-ingest.py` and `/opt/usage-meter.py` get
  one, and the `-v2`, `-v3`, `-v4` copies are deleted or labelled.
- **W1.3 — One deployment path with a lock.** A branch for this already exists
  (`build/ci-and-browser-tests-20260921`: *"`--apply` only through the lock, from
  a clean tree"*). Merge it, or supersede it deliberately.

**The gate:** a rebuild from source produces a system that behaves identically to
the one running now, proved on staging, with the 516 patches accounted for.
Until that gate is passed, **nobody rebuilds anything in production.**

## Wave Two — the two gates everything else waits on

- **W2.1 — Platform identity (Section 6).** Permission keys, roles, grants,
  scope, MFA, the audit log, governed impersonation, the two-person rule. Every
  later screen and endpoint hangs off this.
- **W2.2 — Enforcement (Section 4.2).** Suspension and wallet must be able to
  refuse a call at the switch. This is also the thing that makes W3 safe: you
  cannot switch on charging until you can stop a customer who does not pay.

## Wave Three — parallel, once the gates are landing

- **W3.1 — Cost.** Buy-side cards, carrier attribution, the AI price book, DID
  cost, margin. Nothing here depends on W3.2.
- **W3.2 — Plan and rate versions.** Immutable published versions, subscriptions,
  the migration tool, bulk rate import with a dry-run diff.
- **W3.3 — Zero-touch provisioning.** The state machine, the captcha fix, the
  failed-sign-up screen.
- **W3.4 — Inbound and message metering.** The two meters that do not exist yet,
  written to the same ledger shape as the one that does.

## Wave Four — needs the gates finished

- **W4.1 — Charging.** Flip `mode` per company, after a week of ledger reading,
  with an idempotent wallet debit and a reversal path.
- **W4.2 — Invoicing, dunning and collections.** The invoice object, the ladder,
  credits with approval, and the revenue metrics with written formulas.
- **W4.3 — Cross-tenant reporting.** Ingest → rollup → serve, and the executive
  dashboard rebuilt on facts rather than live fan-out.
- **W4.4 — Support console, fraud detection, compliance registry.**

## A decision, not a build

- **Reseller.** Two unaudited screens exist in the customer app. The scope axis
  in W2.1 is what makes it possible later. Recommendation: keep the axis, defer
  the feature, and label the screens honestly.

---

# 13 · Every item, with the test that proves it

Each item carries a **proof** and a **control**. The control is not optional: a
zero proves nothing on this platform until the same test finds something you know
is there. Every piece of evidence **names the host it came from**.

### W1.1 · The reconciliation table
**Proof.** One table, one row per branch/bundle/patch, each row naming the file
and hash compared and the host it was read on.
**Control.** Include one item known to be live and one known not to be; both must
land in the right column.

### W1.2 · The running system under version control
**Proof.** A clean build from the new source, deployed to staging, produces
byte-identical behaviour on a named set of 20 endpoints including the eight
carrying `ipallowlist`, `audittrail`, `permshadow` and `route-auth` patches.
**Control.** Deliberately omit one hand-patch; the comparison must catch it.

### W1.3 · One deployment path with a lock
**Proof.** Two deploys started at once — the second is refused, not queued behind
a half-written directory.
**Control.** The same deploy run alone succeeds.

### W2.1 · Platform identity
**Proof.** A `support_l1` token calling `plan/upsert`, `rate/insert` and
`invoice/void` gets **403** on each, and all three refusals appear in the audit
table with the right actor, IP and permission key. Separately: the service
**refuses to start** when a route has no declared permission key.
**Control.** A `platform_owner` token gets 200 on the same three; an invented
route returns 404; a customer token gets 401. All four appear in the audit table.

### W2.2 · Enforcement
**Proof.** With the owner's agreement, suspend the named disposable company
**"Unified Testing 345"** (`f19350a4-b7e9-4b30-a697-1a15be9ad07c`, database
`mcm_1789466684217`, 1 user, **0 numbers**), attempt an outbound call, and read
the refusal and its reason from the switch log **on 181**. Repeat for a zero
wallet.
**Control.** The same call succeeds before suspension, **and an emergency number
connects in both states.**

### W3.1 · Cost
**Proof.** For one named company on one named day, the stated cost of one AI
session equals a hand calculation from `total_tokens` × the price book to four
decimal places; and one call's margin equals sell minus cost from the two
ledgers.
**Control.** Change one price in the price book: the recomputed figure moves by
the expected amount and the historical figure does not.

### W3.2 · Plan and rate versions
**Proof.** Put the disposable company on "Test Growth v1", publish v2 at a higher
price; its next bill still uses v1.
**Control.** After running the migration tool it bills at v2, and the change log
names the approver.

### W3.3 · Zero-touch provisioning
**Proof.** A company created through the **public** sign-up makes a successful
outbound call with nobody on our side touching anything, visible in the switch
log on 181. **Three runs, three successes.**
**Control.** The same run before the fix, recorded failing, with the captcha
reason named in the failure message.

### W3.4 · Inbound and message metering
**Proof.** One inbound call and one SMS each produce exactly one ledger row with
a rate, an allowance decision and a snapshot.
**Control.** Re-run the meter: no duplicate rows (idempotency holds).

### W4.1 · Charging
**Proof.** Flip one company to charging; one call debits the wallet by exactly
`would_charge`, once.
**Control.** Re-run the meter over the same call: the wallet does not move again.

### W4.2 · Invoicing and dunning
**Proof.** For one closed month, the sum of invoice totals equals the revenue
dashboard figure, equals the sum of ledger credits to the revenue account. Three
paths, one number. Separately, a failed payment walks the ladder and each step is
recorded.
**Control.** Issue a credit note: all three paths move together, by the same
amount.

### W4.3 · Cross-tenant reporting
**Proof.** Total companies on the dashboard equals a hand-run count on 181;
total minutes for one named day equals the same day summed by hand from three
named tenants.
**Control.** Exclude one suspended company deliberately; both numbers move in the
expected direction.

### W4.4 · Support, fraud, compliance
**Proof.** A `support_l1` login resolves three scripted scenarios with no database
access. A deliberate spike of 50 calls to a high-cost destination on the
disposable company raises an alert within five minutes. A cross-tenant recording
access returns 403 **and is audited**.
**Control.** The same support person cannot reach a rate card. The owning tenant
gets 200 on its own recording, and that read is audited too.

### Standing defects to close along the way

| ID | Defect | Proof it is closed |
|---|---|---|
| D-1 | `POST /api/admin/organisation/get-meta-data` has no auth | Returns 401 unauthenticated; control: a known route still returns 401 and an invented one 404 |
| D-2 | Any 401 silently signs the administrator out | A refused route shows "you do not have access", session intact |
| D-3 | Three carriers point at a non-existent rate card | The join returns a row for all three |
| D-4 | Auto-recharge fired 3 times in 9 minutes for one company | An idempotency key on the refill path; replay produces one charge |
| D-5 | `/rates` and `/carrier` work but are absent from the navigation | Either linked with a permission key, or removed |
| D-6 | Cost / Charge / Profit columns render zeros and blanks | Either real figures, or an honest "not yet available" label |
| D-7 | `admin-portal` has 3 commits of history | A repository with real history, pushed |

---

# 14 · Security, load and stress work before production

This section is a requirement on the vendor, not a suggestion, and none of it may
be waived because a date is close.

## 12.1 Security

| # | Requirement | How it is proven |
|---|---|---|
| S1 | **Tenant isolation.** No customer can read another's data by any route | A scripted attempt per resource family — calls, recordings, invoices, numbers, users — from tenant A against tenant B's ids. Every one 403 or 404. **Control:** tenant A reaches its own |
| S2 | **Platform / customer separation.** A customer token cannot reach any of the 126 admin routes | All 126 probed with a customer token. **Control:** the same routes with a platform token, and one invented route |
| S3 | **Authorisation, not just authentication.** Every admin route declares a permission key | A startup check; the service refuses to boot without one |
| S4 | **Token separation.** Platform tokens signed with a different key from customer tokens | A customer token presented to the admin API fails signature verification, not just the table lookup |
| S5 | **No service answers without credentials.** One branch already reports *"tenant-api answers on every interface and asks nobody who they are"* | A port scan of 181 from outside, then an unauthenticated call to every internal service found. **Control:** one service known to require auth |
| S6 | **Secrets.** No key, password or token in the repository, in a `.bak` file, or in a log | A secret scanner over the full history of both repositories and over `/var/www/prod`. **Control:** plant a fake secret and confirm it is found |
| S7 | **Recording access control and audit** | Cross-tenant playback refused and audited; own-tenant playback allowed and audited |
| S8 | **Penetration test** of both hosts and both front ends, by someone who did not build them | A written report with severities, and a retest of every high and critical |
| S9 | **Dependency and container scan** | Clean, or every finding accepted in writing with a named owner |
| S10 | **Emergency calling is never blocked**, in any state | Tested from a suspended company, a zero-wallet company and a country-blocked company |

## 12.2 Load

The point of load testing here is not a vanity number. It is to find the three
places this architecture is known to break.

| # | Scenario | Why this one | Pass condition |
|---|---|---|---|
| L1 | **Reporting fan-out across 83 tenant databases** | `tenantDb()` opens a **new connection pool on every call**. This is the single most likely way to take the phone system down, because the API and the switch share one box | A full cross-tenant report runs with no rise in MySQL connection count beyond a stated ceiling, and no effect on call setup time |
| L2 | **CDR ingest at 10× current volume** | The ingest timer fires every 10 seconds; current volume is ~1,700 calls a day | Ingest keeps up; no growth in unprocessed files; idempotency holds under overlap |
| L3 | **Meter over a full month of calls** | Rating is a 60-second batch over every tenant | Completes inside its own window, with a watermark that survives a restart mid-run |
| L4 | **Invoice run for all companies at once** | Month end is the peak nobody tests | Completes; drafts are consistent; a retry produces no duplicates |
| L5 | **Console under all 83 companies with a year of data** | Lists and dashboards | p95 under the stated budget on every screen |
| L6 | **Concurrent calls at the carrier cap** | The inbound group cap is real and has produced 486-busy responses | The cap is observed, reported, and alerted on — not discovered by a customer |

**Baseline to measure against, taken 21 September on 181:** 30 pm2 services,
6 containers, load average 0.31, RAM 17%, 826 GB free. `default-api` had
**173 restarts in 24 hours** and `campaign-api` **264 in 25 hours**, with a
58 MB error log. *Establish why those restarts happen before load testing, or the
results will not mean anything.*

## 12.3 Stress and failure

| # | Scenario | Pass condition |
|---|---|---|
| F1 | Kill `default-api` mid-invoice-run | No partial invoice; the run resumes or restarts cleanly |
| F2 | Kill the meter mid-batch | No duplicate and no missing ledger rows |
| F3 | Carrier unreachable | Failover, alert, and no silent call loss |
| F4 | MySQL connection exhaustion, induced | Calls still connect; the console degrades, the switch does not |
| F5 | Disk fills on 181 | Recording upload and CDR ingest both fail loudly, neither corrupts |
| F6 | Redis lost | Entitlement decisions fail **closed**, not open |
| F7 | Restore drill | The database restored from the nightly dump into staging, and a named report reproduces the same figure. **Quarterly, recorded** |
| F8 | Rollback drill | One release rolled back by the documented path, with the system proven working afterwards |

## 12.4 The order these happen in

Security first, then load, then stress — and all three on a **staging environment
that is not 181**. Standing up that environment is part of Wave One, because
every test in this section is unsafe to run on the box that carries live calls.

---

# 15 · How this gets done, and what "done" means

## The single most important fact before anybody writes code

**A rebuild from source today would silently revert 516 hand-patches in
production, including the security ones.** Section 9 is not background reading.

## Six gates. An item is finished when all six are true.

1. On a **named branch, pushed** — backup happens before testing, not after.
2. Unit, integration and the item's browser test green in CI.
3. A **reversible migration**, run on staging.
4. The item's **proof run with its control**, and the evidence **names the host**.
5. An **independent auditor** — not the builder — has reproduced it.
6. Any control on a screen that does not work yet carries an **honest label**.

## Six words that are not the same thing

**Commit · Push · Pull request · Merge · Deploy · Live verified.** Only *deploy*
reaches customers. Never use one to mean another. Status words, in order:
**OPEN · CLAIMED · TESTED · CONFIRMED · MERGED · DEPLOYED · LIVE VERIFIED.**

**The vendor's status may reach CLAIMED or TESTED. The vendor never writes
CONFIRMED, MERGED, DEPLOYED or LIVE VERIFIED.** Those belong to our auditor and
to the owner's developer, who performs every deploy.

## The rule about zeros

A search that returns nothing proves nothing until the same search finds a
control you know is there. This pack contains several findings that survived that
test and two earlier claims that did not — including the claim that there is no
metering engine, which was wrong.

## Three traps that have each already bitten this project

1. **Testing the wrong host.** Five findings were measured on a retired machine
   and had to be thrown away. Name the host on every piece of evidence.
2. **A patch on disk is not a patch in the running process.** Compare file time
   against process start time; the process must be newer.
3. **A deploy can succeed completely and change nothing** if it hit the wrong
   place. Confirm behaviourally, never by exit code.

## Deploying

The owner's developer deploys, with the owner's explicit approval, never while
another deploy is running, and never from an unclean tree. The vendor finishes at
a pushed branch plus a written handover.

## What not to do

- Do not rebuild any service from source before Wave One's gate is passed.
- Do not rebuild the identity or company-profile ownership model; it is deployed,
  versioned, has history and an outbox, and 146 users are synchronised. Extend it.
- Do not introduce Kafka, ClickHouse or a data lake at ~1,700 calls a day.
- Do not rewrite `cdr-ingest.py` or `usage-meter.py`. Put them in git and extend
  them.
- Do not put a rival's name in product text, code or commit messages.
- Do not deploy the rewritten sign-up flow; that is the owner's decision.

---

# 16 · Decisions and approvals — sign once

| # | Decision | Recommendation |
|---|---|---|
| 1 | **Wave One before anything else**, including a staging environment that is not 181 | Approve. Everything else is unsafe without it |
| 2 | **Is metered voice part of the revenue model?** Seven weeks of shadow billing produced $27.16 | Decide before cost work starts; it changes what the plans should include |
| 3 | **When is charging switched on**, and per company or all at once? | Per company, after the ledger has been read for a week, as the script's own header prescribes |
| 4 | **Named disposable company for destructive proofs** | "Unified Testing 345" — 1 user, 0 numbers |
| 5 | **Reseller in or out of version one** | Out. Keep the scope axis; defer the feature; label the two screens honestly |
| 6 | **Who holds break-glass**, and who is alerted when it is used | Two named people, and the owner alerted every time |
| 7 | **Retention: does deleting a company delete its database?** 11 orphans today | Decide, then build it either way |

---

---

# 17 · What this is built on

**Measured on the server, 21 September 2026.** `134.119.214.215` ("215") — all
source. `104.194.8.181` ("181") — everything that runs: 30 pm2 services, 6
containers, FreeSWITCH, Kamailio, MySQL (83 tenant databases + `mycountrymobile_db`),
MongoDB, Postgres, Redis.

**Read directly:** `admin-portal` and `default-api` source on 215;
`/var/www/prod/*` and `/opt/*.py` on 181; the systemd timer units;
`mycountrymobile_db` over SSH; 193 remote git refs after a fresh fetch of both
GitHub repositories; `/root/patches-staged` and `/root/deploy-*` on 181.

**Reference-product research** was already mirrored on disk and was not
re-fetched: `docs/company-structure-reference` and
`docs/performance-reporting-billing-reference` — 889 and 918 documents captured
8 September 2026, plus a 515-row workbook. Vendor names appear in research
sections of this pack only, never in product text or code.

**Not verified.** No screen was write-tested. MongoDB document counts were not
read (it requires credentials not present in the API's `.env`), so "the AI Usage
screen is empty" has no control behind it yet. The 144 unmerged branches were
counted and their subjects read; **their contents were not opened** — that is
W1.1, and it is the vendor's first job.

**Nothing in this document is CONFIRMED.** It is a builder-side and
auditor-side reading, and every claim in it is written so that somebody else can
re-run it and disagree.
