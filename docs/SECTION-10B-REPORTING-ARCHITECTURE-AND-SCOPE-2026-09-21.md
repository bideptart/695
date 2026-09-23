# Section 10B — Reporting: Architecture and Build Scope

**For:** an external development company building this for MyCountryMobile
**Written:** 21 September 2026 · **Author:** Claude (lead agent), server 215
**Status of this document:** DRAFT FOR OWNER APPROVAL. Nothing here is CONFIRMED.
**Read first:** `docs/SECTION-10-OVERVIEW-2026-09-21.md` — the three seams and
the shared rules. **Also read:** `docs/performance-reports-research.md`,
`docs/CC-AUDIT-AGENT-REPORTING.md`, `docs/queue-stats-backend-plan.md`,
`docs/BUILD-CC1-OCCUPANCY.md`.
**Governing rules:** `docs/WORKING-AGREEMENT.md`, `docs/PLATFORM-MAP.md`,
`.claude/agents/_SHARED_RULES.md`.
**No dates or durations appear in this document, at the owner's instruction.**

---

## 0. The one-page version, in plain English

There are twenty-six reports. Nineteen produce numbers — seventeen worked out in
the browser and two counted properly on the server. The other seven produce
nothing, and — to the credit of whoever built them — all seven **say so on
screen, with the reason, instead of inventing figures**. That honesty is the best
thing in this part of the product and it must survive whatever is built next.

But underneath, the reporting is built the wrong way round, and two facts
explain nearly everything else:

1. **The reports are calculated in the customer's web browser.** The screen
   downloads up to **one thousand** call records and adds them up in JavaScript.
   The busiest customer on this platform made between 750 and 1,250 calls in a
   *week*. So a monthly report for a busy customer is not slow — **it is
   arithmetic over a sample, and the number on screen is wrong**. The product
   knows: it carries an `isSampled` flag and says so. Saying so is honest.
   It is still wrong.
2. **When the platform writes down who handled a call, it throws away the
   queue agent.** A caller rings a queue, an agent answers, and the record is
   filed against *the caller's own number*. Measured on the live archive: **141
   of 178 answered queue calls since 1 September, 11,519 of 14,679 seconds**.
   Every report that asks "which agent handled this queue call" therefore gets
   nothing — which is why occupancy shows 0 % for people who were on the phone
   all day.

So this is three jobs:

1. **Fix the record.** One bug, already diagnosed and already patched, not yet
   deployed. Several "broken reports" close for free when it lands.
2. **Move the arithmetic off the browser and onto the platform**, where it can
   see every call instead of a thousand of them.
3. **Say honestly which reports can be trusted** — and keep saying it.

**The one test that decides whether this section is done:** pick the busiest
customer, run a full month's queue report, and have the totals match a direct
count of the calls in that month, to the call. Today that is not possible,
because the screen never sees the month.

---

## 1. What exists today — measured, with the evidence

Read from source on **215** on 21 September 2026, or quoted from
`docs/PROGRAM-BOARD.md` with its own original control and date. Section 11 lists
what was not checked.

### 1.1 The report catalog

`src/pages/performance/reports/catalog.ts` — **266 lines, 26 reports in 6
groups**:

| Kind | Count | Meaning |
|---|---|---|
| `build:` | **17** | a pure JavaScript function over rows already fetched into the browser |
| `custom:` | **2** | has its own screen and its own **server** query — `queue-series`, `script-answers` |
| `unavailableReason:` | **7** | refuses on screen, with a stated reason, and renders nothing |

Counted with:
```
grep -c "        build:" catalog.ts        → 17
grep -c "        custom:" catalog.ts       → 2
grep -c "        unavailableReason:" ...   → 7
grep -c "        id: '" catalog.ts         → 26
```

The groups: **Queues** (7), **Agents** (3), **Interactions** (6), **Routing &
IVR** (3), **Outbound** (2), **Quality & WEM** (5).

The file's own header states the rule the product lives by:

> *Reports with a `build` function are backed end-to-end by real platform data.
> The rest are listed so the gap is visible rather than hidden, each with the
> specific reason it can't be produced — none of them render invented figures.*

**Keep that sentence true.**

### 1.2 The architecture problem, in one measurement

`src/hooks/use-call-stats.ts`:

```
export const CDR_LIMIT = 1000;
...
queryFn: () => callList({ page: 1, limit: CDR_LIMIT, filter_date: selectedRange }),
```

and `src/pages/performance/reports/builders.ts` (631 lines) whose header says:

> *Every builder is a pure function over the real call log (CDR) rows already
> fetched for the selected date range.*

So every one of the 17 `build:` reports is arithmetic over **at most 1,000 call
records**, performed in the browser, for **any** date range.

`isSampled` is derived at `use-call-stats.ts:403` as `count > safeRows.length`
and surfaced on screen. The product is honest about the limit. It is still a
limit that makes month-level reporting for a busy tenant incorrect.

**Scale, from `docs/PLATFORM-MAP.md`, 20 September:** 45 of 83 tenant databases
placed **12,008 calls in 7 days**, the busiest six running **750–1,250 each**.
A 1,000-row ceiling is inside one week's traffic for the top six customers.

Other queries on the same screens carry their own ceilings: queue list 200,
agent stats 200, agent-day 200, campaigns 100, SMS **1,000**, contact lists 200.

### 1.3 The server-side reporting that does exist

`tenant-api` (`mcm-repos/tenant-api`, last commit `3e4def9` 9 September, *"Queue
report: short hang-ups set aside, service lev…"*) exposes **22 report routes of
its 116 total**:

```
report/call-history        report/call-list          report/local-call-list
report/phone-call-list     report/call-analytics     report/inbound-calls
report/call-volume         report/agents             report/call-queue
report/call-queue/list     report/call-queue/series  report/call-list-stats
report/history/:uuid       report/history/delete/:uuid
report/schedules/{list,get,create,update,toggle,delete,run-now}
```

Two things follow. **Server-side aggregation already exists** — `call-queue/series`
is the `queue-series` custom report and counts on the server *"from every call in
the range"*. That is the correct pattern, already proved in this codebase, for
exactly one report. And **scheduled reports already exist**:
`ReportScheduleController`, seven routes, a cron in `default-api`, and a frontend
at `src/pages/reports/scheduled/`.

> **Correction to the Section 10 brief:** scheduled report delivery is listed as
> "explicitly out of version one". It is **partly built already**. Deleting it
> would be a regression; leaving it half-working and unlabelled would be
> dishonest. See B9.

### 1.4 The screens

| Area | Files |
|---|---|
| **Performance** (`src/pages/performance/`) | `index.tsx` plus tabs: agents, queues, interactions, **live-interactions**, campaign-activity, callbacks, flows, dashboards, **speech-text**, reports; `wallboard.tsx`; `stat-card.tsx`; `perf-kpis.css`; row builders for agents, queues, campaigns |
| **Reports** (`src/pages/reports/`) | `index.tsx`, `reports-content-layout.tsx`, sidebar, `analytics/`, `call-logs/`, `sms-logs/`, `scheduled/`, **`workforce/`** — `adherence.tsx`, `coverage.tsx`, `schedules.tsx`, `time-off.tsx` |
| **Monitoring** (`src/pages/monitoring/`) | live: all-calls, all-users, call-queue, department, `live-call-helpers.ts`, `call-path-cell.tsx` |
| **Definitions** | `src/pages/performance/reports/kpi-definitions-panel.tsx` — the published definitions behind the numbers, opened on demand |

A published KPI-definitions panel is an enterprise feature that most products
add late. It exists. Extend it.

### 1.5 The root cause, already diagnosed and already patched

From `backend-patches/cdr-ingest/patch_queue_agent_extension.py`, header dated
19 September, *"CC-1 (part 3 of 3) — stop the CDR merge throwing away the queue
agent"*:

`queue_fields()` correctly derives which of our people was on the call. It
survives on a solo row. It does **not** survive a merge, because
`merge_fields()` ends with:

```python
extension = (user["caller_id_number"] or "").replace("_web", "") or None
```

which is right for a direct call and wrong for a queue call — the queue bridges
to the agent presenting the *caller's* id, so the merged row is filed against the
caller's number and the agent disappears.

**Measured on 181 (hostname `reliablesite`), 1–19 September, every tenant:**

| Measurement | Value |
|---|---|
| Answered inbound QUEUE rows where `extension = caller_id_number` | **141** (11,519 s) |
| Answered inbound QUEUE rows where `extension` is somebody else | **37** (3,160 s) |
| **Control** — answered inbound EXTENSION rows | 80 "ext = other", 3 "ext = dest" — so the comparison does real work and is not labelling everything "ext = caller" |
| **Control** — is the fact recoverable? | Of 12 answered queue calls in tenant `mcm_1789455782231` on 18 Sep, **all 12** carry `agent_extension` **and** `cc_agent` in the archived CDR XML, on **both** legs |

**The fact was never missing. The merge discarded it.**

The patch was replayed over the whole live archive: **313 queue pairs, 227 newly
attributed correctly, 0 still wrong; control 3,966 non-queue pairs, 0 changed.**

Board row **CC-1** is **CLAIMED** — the builder says done, nobody retested, and
it is **not deployed**. Two more layers are named in the same row and must not be
forgotten:

- **`billsec` is not talk time on a queue call.** The queue answers instantly for
  hold music. 16,387 s of queue billsec contains 2,837 s of hold. One real call:
  billsec 17, waitsec 14, **talk 3**. Shipping without this makes occupancy ~17 %
  too high.
- **`agent_day_rollups` caches closed days.** Without clearing it, the deploy
  looks like it did nothing.

### 1.6 The other board rows this section owns or consumes

| Row | State | What it says, measured |
|---|---|---|
| **CC-1** | **CLAIMED** | Above. The live defect: ext 1000 on duty 6 h 30 m → **0 %**; 3640 on duty 4 h 50 m → **0 %**; 9717 on duty 1 h 48 m → **0 %** — all three with real answered calls. The negative control (somebody on duty who took nothing) passes in both states |
| **CC-4** | **CLAIMED, fixed 19 Sep, commit `1ff8073`** | The two stale refusals **have already been corrected**. See §2 |
| **CC-16** | **OPEN** | Wrap-up time is recorded **nowhere**. Four stores checked with controls: `agent_status_history` carries exactly three statuses (Available 529 / Logged Out 432 / On Break 203 — the aggregation sees all three, so a missing wrap state is real); the picker *derives* `WRAPPING_UP` live and never writes it; `call_history.wrap_up_start_time` set on **0 of 14,867** rows; `call_notes_with_dispositions.wrap_up_start_time` set on **0 of 308** docs across 62 tenants |
| **CC-17** | **OPEN** | `tenant-api /report/agents` is blind to queue calls for the identical root cause. It already reads `call_history` and already fills *Time on calls* — so the data path was proved before CC-1 started. The cdr-ingest fix repairs it too, **but that has not been retested and is not claimed** |
| **CC-13(a)** | **CLAIMED, not deployed** | Who chose a wrap-up code was dropped on write — the disposition subschema declared `fullName`/`user_uuid` while every client sends `name`/`uuid`. Fixed at the single writer in `campaign-api` |
| **PS-4** | **OPEN, and it affects every report** | **No tenant database tracks its migrations.** `SequelizeMeta` in **0 of 83** — control: `call_history` in **83 of 83**. Measured drift: `company_settings` 82, `coaching_teams` 50, `screen_recordings` 42, **`report_schedules` 25**, `voicemail_actions` 23 |

**Read that last row twice.** `report_schedules` exists in **25 of 83** tenant
databases. Scheduled reports cannot work for the other 58, and nothing on screen
says so.

### 1.7 Where the data lives, and the trap

From `docs/PLATFORM-MAP.md`, verified 18 September, all on **181**:

- **MySQL 8.4.11** — **87 databases, one per tenant, 82 tenants**, resolved by
  `tenantDb(database)` which **opens a new Sequelize pool per call**.
- **MongoDB 8.0.30** — AI sessions, analytics, call notes and dispositions.
- Postgres and Redis also on 181. **No managed or external database exists.**

Two consequences this team must design around:

1. **There is no cross-tenant query.** "Total minutes last month across all
   customers" means touching 82 databases.
2. **`tenantDb()` creates a connection pool per invocation.** A reporting job
   that loops over tenants using it will exhaust connections and take the whole
   API down with it. **This is the single biggest technical trap in this
   scope.** It is stated identically in the superadmin scope, for the same
   reason.

---

## 2. Corrections to the Section 10 brief

| Brief says | Measured 21 Sep | What changes |
|---|---|---|
| **X3** — "Remove the two stale refusals (CC-4); they decline on 'no skills model' and 'no WFM schedules'" | **Already done, 19 Sep, commit `1ff8073`.** `catalog.ts:173` now reads *"Skills routing is live — see Admin > Phone system > Skills — but this report has not been built yet"*, and the adherence one points at `Reports > Workforce > Adherence`, which was already built two menus away | **X3 is finished as written.** The remaining work is to **build the two reports**, which is a different and larger item. Renamed **B7** |
| Scheduled report delivery is "explicitly out of version one" | `ReportScheduleController` + 7 routes + a `default-api` cron + `src/pages/reports/scheduled/` all exist — but the table exists in only **25 of 83** tenants | Not out of scope; it is **half-built and silently broken for 70 % of tenants**. New item **B9** |
| "**X4** — audit every report and label it" | The labelling pattern **already exists** (`unavailableReason`) and nine reports use it | The audit is still needed — but it **extends an existing register**, it does not invent one. Renamed **B1** |
| The reporting problem is described as a set of broken reports | The deeper problem is **where the arithmetic happens**: 1,000 rows, in the browser | New module **B3**, the largest item in this section |
| Nothing said about migration drift | `report_schedules` in 25 of 83 tenants; no tenant tracks migrations at all | **B0** — a report team cannot trust a table exists |

---

## 3. Benchmark — what enterprise reporting is expected to have

The comparison set is the reporting of the large cloud contact-centre and
business-phone platforms. Rival names stay in this document and never appear in
product text or code comments.

| Capability | Expected | Here today |
|---|---|---|
| **Historical reports over any range, complete** | Always, to the call | **Sampled at 1,000 rows in the browser** |
| **Interval reporting** at 15 or 30 minutes | Standard, and the unit contact centres plan by | Hourly exists (`queue-interval`), interval-level does not |
| **Real-time wallboard**, seconds of lag | Standard | Exists — `wallboard.tsx`, live-interactions, monitoring |
| **Queue metrics**: offered, handled, abandoned, SL, ASA, AHT, short-abandon floor | Standard | Exists, with **per-queue targets**, which is above average |
| **Agent metrics**: talk, hold, wrap, idle, occupancy, adherence | Standard | Talk yes; **wrap recorded nowhere**; occupancy wrong until CC-1 lands |
| **Skill-level reporting** | Standard where skills routing exists — and it does here | Refuses honestly; not built |
| **Published metric definitions** | Expected | **Exists** — `kpi-definitions-panel.tsx`. Above average |
| **Scheduled delivery** (email, SFTP) | Standard | Half-built; broken in 58 of 83 tenants |
| **Custom report builder** | Standard at enterprise tier | Absent, and out of v1 by decision |
| **Export**: CSV, Excel, and an API | Standard | Not verified |
| **Data retention** 13–25 months, stated | Standard | Not stated anywhere |
| **Report-level access control** — a supervisor sees their team only | Standard | Not verified |
| **Cross-tenant / multi-site roll-up** | Standard for a multi-site customer | **Impossible today** — one database per tenant, no cross-tenant query |
| **Speech and text analytics** reporting | Enterprise tier | A `speech-text` tab exists; depth unverified |
| **WFM**: forecast, schedule, adherence, coverage, time-off | Enterprise tier | `reports/workforce/` has all four screens; forecast refuses honestly |
| **Numbers that reconcile with the invoice** | Non-negotiable | Not verified. A report and a bill that disagree is the worst defect in this list |

The pattern: **the surface is unusually complete and the foundation is not.**

---

## 4. Target architecture

### 4.1 Principles the vendor must follow

1. **No report is ever computed in the browser.** The browser renders what the
   platform counted.
2. **Count from events, not from a mutable row.** A call's story is a sequence
   of facts; a report is a fold over those facts.
3. **A metric is defined once**, in one place, and every screen, export and
   scheduled email uses that one definition.
4. **A refusal is a feature.** Where the data does not exist, say so — never
   return a confident zero. *A fabricated zero is a defect that will be
   believed.*
5. **Never loop tenants through `tenantDb()`.**
6. **Every number is reproducible**: the same range, the same filters, the same
   answer, and a way to drill from the number to the calls behind it.
7. **A report and the invoice must reconcile**, or the difference must be
   explained on screen.

### 4.2 System shape

```
  FreeSWITCH / queues / campaigns / AI / CRM
                    │
                    ▼  (Seam 1 — the interaction event stream, owned here)
        ┌───────────────────────────────┐
        │  event collector  (B2)        │  idempotent on event_id
        │  schema-versioned, append-only│  per-tenant partition
        └───────────┬───────────────────┘
                    │
        ┌───────────▼───────────────┐      ┌──────────────────────────┐
        │  cdr-ingest  (B4 — FIX)   │─────▶│ per-tenant MySQL         │
        │  keeps the queue agent    │      │ call_history (unchanged) │
        └───────────┬───────────────┘      └──────────────────────────┘
                    │
        ┌───────────▼─────────────────────────────────────────┐
        │  REPORTING STORE  (B3)                              │
        │  columnar, one database, tenant_uuid a column       │
        │  fact_interaction · fact_agent_state · fact_queue   │
        │  rollup_interval_15m · rollup_agent_day             │
        └───────────┬─────────────────────────────────────────┘
                    │
        ┌───────────▼───────────────┐
        │  metric semantic layer B5 │  one definition per metric
        └───────────┬───────────────┘
                    │
        ┌───────────▼───────────────────────────────────────┐
        │  reporting API  (B6)  — server-side aggregation   │
        │  /report/*  keeps today's contract where it can   │
        └───┬──────────────┬─────────────────┬──────────────┘
            ▼              ▼                 ▼
      screens        export (B8)      scheduler (B9)
      (render only)  CSV/XLSX/API     email / SFTP
```

### 4.3 Why a separate reporting store, and why one database

Two independent reasons, and either alone would be enough.

**Reason one — the tenant-per-database model cannot answer a cross-tenant
question.** 82 databases, no cross-tenant query, and a connection pool created
per call. Any roll-up — for a multi-site customer, for the superadmin's revenue
view, for a platform-wide quality number — is impossible today and dangerous to
attempt with the existing helper.

**Reason two — reporting queries and telephony queries want opposite things.**
`call_history` is written on the call path and must stay fast for writes. A
month of interval aggregation over millions of rows is a scan. Running both on
the same MySQL instance on the same box as FreeSWITCH means a heavy report can
degrade live calls.

The store is **one database with `tenant_uuid` as a column**, not 82 databases.
Isolation is enforced in the query layer and proved by test, exactly as the
superadmin control plane does it. That is a deliberate departure from the
platform's existing shape and the vendor should expect to defend it.

**What it does not change:** `call_history` stays. The operational screens keep
reading it. The reporting store is derived, rebuildable from the event stream,
and never the system of record for anything.

### 4.4 The rollups

| Rollup | Grain | Feeds |
|---|---|---|
| `rollup_interval_15m` | tenant × queue × 15 min | queue summary, interval, SL series, daily trend, DNIS |
| `rollup_agent_interval` | tenant × agent × 15 min | agent summary, occupancy, adherence |
| `rollup_agent_day` | tenant × agent × day | agent status summary — **replaces the cache named in CC-1 layer 3** |
| `rollup_campaign_day` | tenant × campaign × day | campaign performance |

Rules: rollups are **derived and rebuildable**; a late-arriving event triggers a
recompute of its interval; every rollup row records the last event it saw, so
"is this number current?" is answerable.

### 4.5 Talk time, properly

CC-1 layer 2 is an architectural requirement, not a bug fix. The reporting store
stores each of these separately and never conflates them:

| Field | Meaning |
|---|---|
| `wait_seconds` | from queue entry to agent answer |
| `talk_seconds` | agent connected to hang-up, **excluding hold** |
| `hold_seconds` | held |
| `wrap_seconds` | after the call, from CC-16 once it is recorded |
| `bill_seconds` | what the carrier charged — **for billing only, never for talk** |

`billsec` must never appear in an agent metric. That is how 2,837 seconds of
hold music became talk time.

### 4.6 Non-functional requirements

| Requirement | Target | Proof |
|---|---|---|
| Completeness | **Every** call in the range, no sampling, ever | Busiest tenant, full month, totals match a direct `COUNT(*)` |
| Historical query | p95 under 3 s for a month for the busiest tenant | measured on 181's real volume |
| Real-time lag | under 5 s, wallboard | measured against a live call |
| Freshness, stated | every screen says how current its numbers are | visible on screen, not in a document |
| Rebuildability | the whole store rebuilds from events | proved by dropping and rebuilding a tenant |
| Isolation | absolute | automated cross-tenant probe with a positive control |
| Retention | stated per tenant, enforced, and **deletion proved by reading back** | |
| No impact on calls | a heavy report never degrades live calls | run the heaviest report during live traffic and watch the switch |

---

## 5. The scope, module by module

**P0** blocks launch or another team. **P1** is needed to be credible. **P2** can
follow. No durations. Dependencies stated.

---

### B0 · Know which tables actually exist *(P0 — first, and it is not optional)*

No tenant database tracks its migrations: `SequelizeMeta` in **0 of 83**,
control `call_history` in **83 of 83**. Measured drift includes
**`report_schedules` in 25**.

A reporting team cannot write a query against a table that exists in 30 % of
tenants. Before anything else:

1. Inventory every table this section reads, across all 83 databases, with
   counts.
2. Publish the drift table.
3. Agree with the owner: converge the schema, or make every reporting query
   degrade honestly when a table is absent. **Probably both.**

**The test that proves it:** a named report run against a tenant missing its
table produces an honest "not available for this account" rather than a 500 or a
zero. **Control:** the same report against a tenant that has the table returns
real rows.

---

### B1 · The report honesty register *(P0 — cheapest and most valuable)*

**This is the Section 10 brief's X4, and the brief is right that it is worth
more than fixing any single report.**

One row per report — all 26 in the catalog, plus every number on the
performance tabs, the monitoring screens, the workforce screens and the
dashboards, which are **not** in the catalog and therefore not yet labelled at
all:

| Column |
|---|
| Report / number, and the screen it appears on |
| Where the figure comes from — file and route |
| **real / partly real / refuses honestly / lies** |
| If partly real: what is missing, and whether it is sampled |
| The control that proves the classification |
| Owner and board row |

**"Lies" is the only emergency**: a number that looks authoritative and is not.
Every sampled `build:` report is at minimum **partly real** and must be labelled
so, because `isSampled` is a runtime condition and a monthly report for a busy
tenant is silently a sample.

**Publish before B3 starts**, because it is expected to change B3's priorities.

**Deliverable:** `docs/REPORT-HONESTY-REGISTER.md`, maintained thereafter. Reuse
the existing pattern — `unavailableReason` in the catalog,
`src/components/mcm/setting-card.tsx` elsewhere. **Do not invent a second one.**

---

### B2 · The interaction event stream *(P0 — Seam 1, other teams depend on it)*

**This team owns the contract.** 10A and 10C publish into it. The envelope is
specified in `docs/SECTION-10-OVERVIEW-2026-09-21.md` §1.

Producers to cover: FreeSWITCH via the existing ESL path, queue events,
campaign/dialler events, agent state changes, AI interactions (10A), CRM writes
(10C), SMS.

Three rules: **idempotent on `event_id`**; **`tenant_uuid` from the verified
session, never a client header**; **events are facts and are never updated** — a
correction is a new event.

**The test that proves it:** one real queue call produces the full ordered
sequence — offered, queued, answered, held, resumed, ended, wrapped — with one
`interaction_id`. **Control:** replaying the same events changes no count.

---

### B3 · The reporting store and the rollups *(P0 — the backbone)*

**Depends on:** B0, B2. **Informed by:** B1.

Build §4.2–§4.5. Backfill from `call_history` and the CDR archive — the archive
is proved to still carry `agent_extension` and `cc_agent` on both legs, so
history is recoverable, not lost.

**The test that proves it:** the busiest tenant's full month of queue reporting
matches a direct count of calls in that month, to the call. **Control:** the same
report through today's browser path returns a visibly different, smaller number —
that difference *is* the defect being fixed, and seeing it is the proof.

**Do not:** loop tenants through `tenantDb()`. Anywhere. Ever.

---

### B4 · Fix `cdr-ingest` — all three layers *(P0, and it can start immediately)*

**Independent of B3.** It is the Section 10 brief's X1 and it is already written.

1. **Keep the queue agent.** `patch_queue_agent_extension.py` exists, with a
   full-archive replay: 313 queue pairs, 227 newly correct, 0 wrong; control
   3,966 non-queue pairs, 0 changed. **CLAIMED, not deployed.**
2. **Stop using `billsec` as talk time** on queue calls (§4.5).
3. **Clear `agent_day_rollups`** for affected days, or the deploy looks like it
   did nothing.

**The test that proves it:** a queue call placed today appears in `call_history`
with its agent. **Control:** a call from before the fix has none — and the same
query finds both, so the query is doing real work.

**The state to use when handing it over:** the patch is **CLAIMED**. It becomes
TESTED when the automated checks pass, CONFIRMED when an independent auditor
retests it, and DEPLOYED only when the owner's developer installs it. Four
different words.

---

### B5 · The metric semantic layer *(P1)*

**Depends on:** B3.

One definition per metric — occupancy, AHT, ASA, SL, abandon rate, adherence —
in one place, used by every screen, export and scheduled email.
`kpi-definitions-panel.tsx` already publishes definitions to customers; it
becomes the rendering of this layer rather than a separate list that can drift
from it.

**The test that proves it:** changing the service-level target in one place
changes it on the screen, in the export and in the scheduled email.
**Control:** no second definition of the same metric exists anywhere —
demonstrated by a search with a positive control.

---

### B6 · The reporting API *(P0 — how the screens stop doing arithmetic)*

**Depends on:** B3.

Server-side aggregation behind the existing `/report/*` contract wherever the
shape allows, so screens change as little as possible. `report/call-queue/series`
is the pattern that already works here — follow it.

Then move the 17 `build:` reports off the browser, one at a time, each with a
before/after comparison on a tenant where the old path was sampled.

**The test that proves it:** each migrated report returns identical numbers to
the old path on a **small** tenant where sampling never bit. **Control:** on a
**busy** tenant the numbers differ, and the new one matches a direct count.

---

### B7 · Build the reports that honestly say they are not built *(P1)*

**Depends on:** B3, and for the first two, on 10A.

CC-4 already made these refusals honest. The remaining work is to build them:

| Report | What is needed first |
|---|---|
| Skills Performance | skills routing is live; needs the store to carry the skill on the interaction |
| Adherence Summary | schedules exist and `reports/workforce/adherence.tsx` is built; needs agent-state facts |
| Wrap-up by Queue | **needs CC-16 first** — wrap-up is recorded nowhere |
| Language Performance | interactions carry no routing language; needs a producer change |
| Evaluation Summary | needs a quality-management module — **out of v1** |
| Forecast vs Actual | needs forecasting — **out of v1** |
| Survey Results (CSAT) | needs post-interaction surveys — **out of v1** |

**The rule that governs every row:** *do not make a report return a confident
zero where it currently refuses.* Where the source does not exist, **keep the
refusal and improve its wording**. Three of these should stay refused in v1 and
be labelled as phase two.

**The test that proves it:** each built report returns real rows. **Control:** an
agent with no skills assigned produces an honest empty result, not a fabricated
one.

---

### B8 · Wrap-up time — consume it, once it is recorded *(P1)*

**Depends on:** CC-16, which **Part 8 owns (item M8)**. Do not duplicate it.

This team's job is the reporting half: once wrap-up is written, `wrap_seconds`
becomes a first-class fact (§4.5), occupancy includes it, and "Wrap-up by Queue"
becomes buildable.

Until then, **occupancy must state on screen that wrap-up is not included**.
That is an honesty label, not a footnote.

**The test that proves it:** an agent who wraps for two minutes shows two
minutes. **Control:** an agent who does not wrap shows zero, and the same query
distinguishes the two.

---

### B9 · Finish scheduled delivery, or label it *(P1)*

**Depends on:** B0 (the table is in 25 of 83 tenants), B6.

The routes, the controller, the cron and the screen exist. What is unknown is
whether a schedule actually delivers, and it demonstrably cannot in 58 of 83
tenants.

Either converge the schema and prove delivery end to end, or **label the feature
honestly for tenants that cannot use it**. Both are acceptable. Half-working and
silent is not.

**The test that proves it:** a schedule created on Monday produces an email on
Tuesday with numbers matching the same report on screen. **Control:** a disabled
schedule sends nothing.

---

### B10 · Export and the reporting API for customers *(P1)*

**Depends on:** B6. **Coordinate with:** 10C, which builds the public API and
Zapier — reporting exports belong on that surface, not on a second one.

CSV and XLSX for every report, asynchronous for large ranges, and a documented
read API with per-key rate limits.

**The test that proves it:** a month's export for the busiest tenant contains the
same row count as the report's own total. **Control:** a range with no calls
produces a valid empty file with headers, not an error.

---

### B11 · Report-level access control *(P0 for correctness, small)*

**Depends on:** B6. **Coordinate with:** the security lane.

A supervisor sees their team. An agent sees themselves. Recording and transcript
access follows the existing recording-access rules — that lane already exists
and this must not contradict it.

**The test that proves it:** a supervisor of team A cannot read team B's agent
report. **Control:** they can read their own, and an admin can read both.

---

### B12 · Reconcile reports with the invoice *(P1 — and nobody has checked)*

A `cost-summary` report exists and bills exist. Whether they agree is
**unverified**. A report and an invoice that disagree is the defect customers
escalate hardest and trust least.

**The test that proves it:** for one tenant, one month, the report's billed total
equals the invoice total, or the difference is explained on screen.
**Control:** the same comparison for a second tenant with a different plan.

---

### B13 · Retention and rebuild *(P1)*

State the retention period, enforce it, prove deletion by reading back, and prove
the whole store rebuilds from events for one tenant.

### B14 · Custom report builder *(P2 — out of v1 by decision)*

Named here only so the vendor says no to it consistently, and so the semantic
layer (B5) is designed in a way that would allow it later.

---

## 6. Order of work

No dates. Each line depends on the one above it, except where marked parallel.

```
B0   what tables actually exist        ┐
B1   report honesty register           ├─ can run in parallel; both are cheap
B4   fix cdr-ingest, all three layers  ┘  and B4 is already written
 │
B2   interaction event stream          ← 10A and 10C wait on this contract
 │
B3   reporting store and rollups
 │
B6   reporting API ── B11  report access control
 │
B5   semantic layer · B7  build the refused reports · B9  scheduled delivery
B10  export and customer API (with 10C) · B12  invoice reconciliation
 │
B8   wrap-up (waits on Part 8's CC-16) · B13  retention and rebuild
 │
B14  custom report builder             ← out of v1
```

**P0:** B0, B1, B2, B3, B4, B6, B11.
**P1:** B5, B7, B8, B9, B10, B12, B13.
**P2:** B14.

**Team shape:** a data engineer owning the store and rollups; a backend engineer
owning the event stream and the reporting API; a frontend engineer moving screens
onto the API and maintaining the honesty register; plus an **independent auditor
who is not on this team**.

---

## 7. Definition of done — per item, no exceptions

1. On a **named branch pushed to the remote**.
2. Automated tests pass, **including the named control**.
3. Tenant isolation reviewed.
4. **An independent auditor, not the builder, retested it** and recorded the
   evidence and the host.
5. Every screen affected is honest, or labelled with the existing pattern.
6. The board row moves, with evidence. No evidence means OPEN.
7. Plain-English handover for the owner.
8. **The owner's developer deploys.** Not the vendor.

**OPEN / CLAIMED / TESTED / CONFIRMED / MERGED / DEPLOYED / LIVE VERIFIED.**

---

## 8. Risks, stated plainly

| Risk | Why it is real here | What reduces it |
|---|---|---|
| **A confident zero replaces an honest refusal** | It is the easiest mistake in this section and the hardest to detect afterwards, because a zero is believed | B1 first; the rule restated in B7; auditor sign-off before any label is removed |
| **`tenantDb()` connection exhaustion** | A new pool per call; a tenant loop takes the API down for everyone | Hard rule in B3; a load test that proves it |
| **A heavy report degrades live calls** | The reporting database, the API and FreeSWITCH are on the same box | A separate store; the heaviest report run during live traffic and watched |
| **A table that is not there** | `report_schedules` in 25 of 83; nothing tracks migrations | B0 first |
| **CC-1 is deployed and appears to do nothing** | `agent_day_rollups` caches closed days — the row says so | Layer 3 of B4; behavioural confirmation, not exit code |
| **Occupancy overstated by ~17 %** | `billsec` includes hold music; 2,837 s of 16,387 s measured | §4.5; `billsec` never appears in an agent metric |
| **The store drifts from `call_history`** | Two writers, one truth | Rebuildable from events; a reconciliation job with an alert |
| **Reports and invoices disagree** | Nobody has checked | B12 |
| **Retesting against the wrong host** | This project discarded five tracker rows for exactly this | Every evidence line names its host |

### Explicit non-goals

- Custom report builder, in v1.
- Replacing `call_history` or making the reporting store a system of record.
- A second honesty-label pattern.
- Migrating tenants to one shared operational database. **That is a platform
  decision far larger than reporting** — the reporting store is derived and does
  not require it.
- Forecasting, quality-management evaluations and CSAT surveys. Three refused
  reports stay refused in v1, and are labelled as phase two.

---

## 9. What the vendor delivers besides code

1. **`docs/REPORT-HONESTY-REGISTER.md`** — B1, kept current.
2. **The table-drift inventory** from B0, across all 83 databases.
3. **The metric dictionary** — every definition, in plain English, published to
   customers through the existing definitions panel.
4. **The event catalogue** — every event type, its payload, its version, its
   producer. 10A and 10C build against this.
5. **A backfill and rebuild runbook**, proved on one tenant.
6. **A reconciliation report**: store versus `call_history` versus invoice.
7. **A per-item evidence pack**: the command, its output, the control, the host.

---

## 10. Rules the vendor works under

- **Do not make a report return a confident zero where it refuses today.** A
  refusal is honest; a fabricated zero is a defect that will be believed.
- **Do not remove an honesty label** before an independent auditor confirms the
  behaviour, and **never in the same change as the fix**.
- **Do not build a second honesty-label pattern.**
- **Never loop tenants through `tenantDb()`.**
- **Part 8 owns CC-14 and CC-16. Section 9 owns the meter.** Coordinate; do not
  duplicate.
- **Never overwrite live files from an old mirror or patch bundle.**
- **Name the host every piece of evidence came from.**
- **A zero proves nothing without a control.**
- **A patch on disk is not a patch in the running process.**
- Staging platform, no real customers — but real carriers, real charges, real
  handsets. "No real customers" does not mean "no real-world effects".

---

## 11. What I did not verify — read this before relying on this document

- **Nothing was run.** No report was opened, no export taken, no number checked
  against a database. Everything is read from source on **215**, 21 September
  2026, or quoted from the board with its original control and date.
- **No runtime on 181 was inspected** for this document. Which build of
  `tenant-api` is running, and whether `cdr-ingest`'s patch is installed, is
  unverified here. The board says CLAIMED and not deployed; that is a claim.
- **The 17 `build:` reports were not individually checked for correctness.** I
  read the catalog, the builders' header and the fetch limit. A builder could be
  wrong in ways sampling does not explain. **B1 exists precisely because of
  this, and I expect it to change section 5.**
- **The performance, monitoring and workforce screens were not audited at all.**
  They are outside the catalog, so none of them carry an `unavailableReason`.
  Whether any of them shows an invented number is **unknown**.
- **Export, retention and report-level access control were not checked.** They
  are listed as requirements because an enterprise buyer requires them, not
  because a gap was measured.
- **The invoice reconciliation (B12) is entirely unverified** in both
  directions.
- Board figures quoted here (CC-1, CC-4, CC-13, CC-16, CC-17, PS-4) carry their
  original dates — the newest are 20 September, some 18 September. **Re-run
  anything you are about to depend on, with a control.**
- **Section 10 is one of the two least-researched briefs**, by its own
  admission. Expect B1 to change this document.

---

## 12. What I need from the owner

1. **May reporting have its own database?** It is a deliberate departure from
   one-database-per-tenant. Everything in §4 assumes yes.
2. **How long must reporting data be kept?** 13 months, 25, longer? It changes
   the storage design and it is a commercial decision.
3. **Scheduled reports: finish or label?** They exist, and they cannot work in
   58 of 83 tenants today.
4. **Do reports have to reconcile with invoices to the penny**, or is an
   explained difference acceptable?
5. **Who may see which report?** Supervisor sees their team, agent sees
   themselves — please confirm, because it is built once.
6. **Who is the independent auditor for this section?** It cannot be the vendor.

Shall I put these questions, and 10A's and 10C's, into one short page for you to
answer in one sitting?
