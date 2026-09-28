# platform-api — handover

**22 September 2026.** Lanes PA-1, PA-6, PA-7 and PA-8, merged into one branch,
plus the fixes for every defect the independent audit of the same day raised
against this service (section 3.5). Status: **TESTED**.

Not CONFIRMED — that word belongs to an auditor, not a builder. Not MERGED into
anything beyond this repository's `main`. **Not deployed.** Host
`104.194.8.181` was not contacted at any point in the integration work, not even
to read.

Everything below was measured on **134.119.214.215 ("215")**, against a
throwaway `mysql:8.0` container named `pa-test-int` on `127.0.0.1:33620`, which
was removed afterwards. Never `ucaas-mysql`, never `c12-rehearsal`.

---

## 1. In one paragraph, for the owner

Four separate pieces of work were built at the same time by four builders, and
this is them made into one thing that runs. The joins between them are where the
surprises were: a customer could be cut off for suspected fraud and then have
that cut-off quietly undone by the billing system, because both wrote the same
single column; the support screen said "we have no billing information" when it
did, because it was looking in the wrong database; and the nightly report job had
no way to stop a second copy of itself running beside it. All three are fixed,
each with a test that fails if somebody undoes the fix. It is finished and tested
on the test machine, every proof the plan asks for passes with its control, and
it is waiting for an independent check before anybody talks about installing it.

---

## 2. What is built, by pack item

| Pack item | What | Lane | Where |
|---|---|---|---|
| W2.1, J1–J6, H2, S2–S4 | Identity, sessions, roles, grants, the decision function, the append-only audit chain, two-person approvals, governed impersonation, company service state, the staff IP allow list | PA-1 | `src/modules/{auth,identity,audit,approvals,impersonation,company,security}` |
| B6, B7, D1, D-3 | Rate card versions, bulk import with a dry-run diff, Buy cards, the dangling-carrier report | PA-6 | `migrations/100–101`, `src/modules/ratecards` |
| D3, D4, D5, W3.1 | The vendor price book, dated DID cost with an honesty flag, AI cost recomputed from the book, margin with its coverage percentage | PA-6 | `migrations/102–103,106`, `src/modules/{pricebook,cost}` |
| B2, B8, W3.2 | Plan versions, entitlements, rate bindings to a card **version**, subscriptions, grandfathering as a number, the migration tool, private quotes | PA-6 | `migrations/104–105`, `src/modules/{plans,subscriptions}` |
| E2, L4, F1, W4.2 | The invoice object, the month-end run that resumes after a kill, the double-entry ledger, three paths one number | PA-7 | `migrations/200–202,206`, `src/modules/invoices` |
| E3, D-4 | Payment attempts, the idempotent retry, the read-only reconciler | PA-7 | `migrations/203`, `src/modules/payments` |
| E4 | The dunning ladder and its reversal | PA-7 | `migrations/204`, `src/modules/dunning` |
| E5, E6, E7 | Credit notes, refunds, write-offs, the wallet ledger, revenue metrics with written formulas | PA-7 | `migrations/205`, `src/modules/{credits,wallet,revenue}` |
| W4.3, G1–G6 | The nightly collector with its hard connection ceiling, the fact tables, the executive dashboard, saved views, streamed CSV export, scheduled report definitions | PA-8 | `migrations/300,310`, `src/modules/{rollups,reports}` |
| F5 | Carrier quality: ASR and ACD derived, MOS only where measured, PDD reported absent | PA-8 | `src/modules/carrierquality` |
| H1, H3, H4, W4.4 | Company 360, call trace across every source, three scripted diagnostics | PA-8 | `src/modules/support` |
| I1, C8 | High-cost destination list, five detection rules, alerts with dedupe, spend caps | PA-8 | `migrations/320`, `src/modules/fraud` |
| I4, I5, I6, S7 | Recording access decision and log, retention policies, legal hold, the 10DLC and STIR/SHAKEN registry, data-subject export and erasure | PA-8 | `migrations/330`, `src/modules/compliance` |
| A4, A6, W3.3 | The provisioning state machine and the tenant-database observer | PA-8 | `migrations/340`, `src/modules/provisioning` |
| **3.5 (amended)** | **service_status derived from the reasons held against a company** | integration | `migrations/400`, `src/modules/company/service.ts` |
| — | **Single-instance locking on all five scheduled jobs** | integration | `src/core/single-instance.ts` |
| — | **A scheduler entrypoint and five disabled systemd timers** | integration | `src/cli/tick.ts`, `deploy/systemd/` |
| — | **The security pass** | integration | `src/middleware/rate-limit.ts` and below |

**200 routes: 188 behind exactly one permission key, 7 self-service, 5 public.**
27 migrations in `mcm_control`, 1 in `migrations-main`.

---

## 3. The four things the merge itself had to decide

### 3.1 One delimiter directive, not two

PA-6 and PA-7 each added statement-delimiter support to `src/db/migrator.ts`,
with different syntax, for their trigger migrations. The service now supports
**one**: `DELIMITER $$`, the MySQL client's own, which can change mid-block and
which the README already documented. PA-6's three files were converted, and the
conversion was **proved content-equivalent**: both parsers were run over both
versions of migrations 100, 102 and 104 and produced identical statement lists.
A file with no directive still splits on semicolons, and both lanes' runner
tests still assert that.

### 3.2 The `_placeholders` module is gone

All three of its stubs are now real routes — PA-6 built `/plan/upsert` and
`/rate/insert`, PA-7 replaced `/invoice/void` with `POST /invoices/{uuid}/void`.
Nothing in this service answers 501 any more.

### 3.3 service_status holds a reason per source

**This changes contract 3.5 and needs the owner's sign-off.** See section 8.

The dunning ladder and the fraud engine both wrote `companies.service_status`.
One column, one reason, and `RESTRICTED` looks the same whoever wrote it — so a
customer restricted for suspected toll fraud who then paid an overdue invoice
had the fraud restriction lifted by the dunning reversal. The single-column
model cannot express two simultaneous holds.

So the reasons are held in a new table, `mcm_control.company_service_hold`, one
row per (company, source), and **the column is derived**: the most severe hold
still standing, or `ACTIVE` when there are none. Releasing a hold re-evaluates;
it never sets `ACTIVE`. The column's shape is untouched, so the switch reads
exactly what contract 3.5 says it reads, and its reason now names the source.

### 3.4 The audit's defects, fixed

The independent audit of 22 September named six defects in platform-api. All
six are fixed, each with a regression test that reproduces the auditor's own
reproduction and carries the auditor's own control. `npm run proof:audit`.

| Defect | What was wrong | What was done |
|---|---|---|
| **D-PA7-1** MEDIUM | A company already holding an **issued** invoice for 2026-08 was given a second, **draft** one by the same month's run, and the run called itself `complete`. The idempotency anchor was the RUN row, so a run was idempotent with itself and with nothing else | Migration 402 adds a generated `billable` column and a UNIQUE on (`company_uuid`, `period_start`, `period_end`, `billable`), so at most one **non-void** invoice per customer per period exists at the database. Voiding one frees the period, which is the correction path an issued invoice has. The run checks for any non-void invoice covering the period, whoever raised it, and reports the customer as `already_invoiced` — a state of its own, naming which invoice, because "already billed" and "nothing billable" are different facts. A lost race on the UNIQUE is recorded the same way, not as a failure |
| **D-PA8-1** MEDIUM | `admin_action_audit` recorded `outcome='allowed'`, `reason='ALLOWED'`, `status_code=403` for a cross-tenant recording read. An investigator's `WHERE outcome='refused' AND permission_key='recording.play'` returned nothing | The outcome follows the **final response status**: 2xx allowed, 202 pending, 4xx refused, 5xx error, and anything else fails closed. The gate's stale `ALLOWED` no longer survives a handler that refused; `recordRefusal()` and the error handler put the handler's own code in `reason`. **Nothing is lost**: `grant_uuid` is set only when the gate allowed, so `outcome='refused' AND grant_uuid IS NOT NULL` is exactly "the gate let them through and the handler said no" |
| **D-PA1-1** MEDIUM | `scripts/mysql-audit-grants.sql` named 13 tables. After the merge there are 74, and 61 had no grant line. A DBA following the deploy order would have made a user that could not read or write most of this service | The file is **generated** from the migration set (`npm run grants`) and covers all 74. `admin_action_audit`, `recording_access_log` and `ledger_entry` get SELECT and INSERT only, with UPDATE and DELETE revoked. A test fails when a migration adds a table the file does not name, when the file names one that does not exist, and when the checked-in file is not what the generator produces |
| **D-PA6-1** LOW | `/margin/summary` answered `available: false` beside a `totals` block of zeros. A console rendering `totals` without checking the flag would print $0.00 profit | `totals` is **null** when there is nothing to work a margin out from. Where revenue IS known but no call has a cost row, revenue is reported and `cost` and `margin` are **null, never zero** |
| **D-PA2-4** LOW | The authz hash covered four of the six files in `packages/authz/src`; `index.ts` and `hash-manifest.ts` were covered by nothing | `hash.js` reads the **directory**. The manifest records which files that is and a test asserts the two agree, plus a test that an edit to either of the two formerly uncovered files moves the hash |
| **D-PA9-2** MEDIUM | The re-auth replay is dead code | **Not in this service.** `src/services/session/apiFailure.ts` is the admin-portal (lane PA-9); platform-api has no replay code to wire or remove. Its side of re-auth is correct: the gate answers 403 `REAUTH_REQUIRED` and `POST /auth/reauth` refreshes the session's `last_reauth_at`. Reported rather than pretended |

Two things were found while fixing them, and are fixed too:

- **Migration 402 was written with a semicolon inside a `COMMENT` string**, which
  the statement splitter cut in half. PA-6's guard against exactly this existed
  and was scoped to migrations 100–199, so it could not see it. It now checks
  **every** migration, and carries a control proving the checker can find one.
- **Every audited request with no declared reason read `HTTP_200`**, and briefly
  `REFUSED_BY_HANDLER_200`. That wording is now only used for a 4xx.

### 3.5 One container, one port

Each lane defaulted to its own throwaway container and port. Everything now
defaults to `pa-test-int` on `127.0.0.1:33620`, and every override still works.

### 3.6 The rehearsal's defect: the audit chain never wrote under its own grants

The dress rehearsal of 23 September (`docs/REHEARSAL-2026-09-23.md`) found the
biggest thing wrong with this service: `src/services/audit.ts:211` serialised
the hash chain with `SELECT ... FOR UPDATE`, and MySQL 8.0.13+ requires the
`UPDATE` privilege for **any** locking read — even one that writes nothing.
`scripts/mysql-audit-grants.sql` correctly grants the service user only
`SELECT, INSERT` on `admin_action_audit` (contract 3.4, D-PA1-1). Under those
grants, in a real deployment, **every** audit write failed with MySQL error
1142, was caught, logged to stderr and swallowed — the request itself still
answered its normal 2xx/4xx, and `npm run verify-chain` reported `CHAIN
INTACT` on a table that had never accepted a row. Nobody would notice without
watching the process log at the exact moment.

**Fixed two ways:**

1. **No more locking read.** `writeAudit` now serialises the chain with a
   MySQL named lock — `GET_LOCK`/`RELEASE_LOCK` on a dedicated connection,
   scoped per table, released in `finally` (`withAuditChainLock` in
   `src/core/single-instance.ts`, built on the same primitive
   `acquireJobLock` uses) — plus a **plain** `SELECT row_hash ... LIMIT 1`
   with no locking clause. Only `SELECT` and `INSERT` are needed now, which is
   exactly what the append-only grant gives. `recording_access_log` and
   `ledger_entry` never used `FOR UPDATE` (grepped across `src/`), so nothing
   else needed this.
2. **Fail closed.** The old design wrote the audit row after the response had
   already gone to the wire (`res.on('finish')`), which is why a failed write
   could only be logged, never acted on. `auditWriter` now patches
   `res.json` so the row is written **before** anything is sent: on success
   the real body goes out; on failure the caller gets `500
   {"error":{"code":"AUDIT_UNAVAILABLE"}}` instead, for every gated route,
   reads included, and for login and the one-time-passcode step too (both are
   `public: true` but still audited). The one exception is `GET /health`
   (`skipAudit: true` on the route), which never touches the audit table at
   all — a liveness probe cannot depend on it. The one route that streams its
   body directly instead of calling `res.json` (`GET /reports/export` and
   `/reports/export-pii`) calls the same gate itself, before the first CSV
   byte goes out, via the exported `auditGate()`.
3. **`npm run verify-chain` no longer gives false comfort on an empty table.**
   `rows checked: 0` now prints `NO ROWS` and exits **2** (a warning, not
   proof of anything — an empty chain is trivially intact) instead of
   printing `CHAIN INTACT`.

`tests/integration/int-audit-grants-2026-09-23.test.ts` is the test the
rehearsal proved was missing: it creates the databases, migrates as root,
applies `scripts/mysql-audit-grants.sql` **unmodified**, then runs the whole
server as the generated `platform_api` user — not root, which every earlier
suite used — and proves both the write now succeeds under those grants and
that a broken grant (`REVOKE INSERT` mid-test) produces a 500, not a silent
gap, with a control proving the grant, not the route, was what changed.

---

## 4. The cross-lane wiring the lanes deliberately left open

| Seam | What was done |
|---|---|
| PA-7's `PriceSource` adapter slot | Filled. A company with a subscription is priced from the frozen `plan_version` it names; one without is priced from `companies.plan_uuid` and `plans.cost`, which is what the running platform reads. Every invoice line says which, in `source_kind` |
| Contract 3.7's rounding rule | Printed on every usage line, from the bound rate card **version**. Where a line cannot be traced to one, it says so in words and prints **nothing** — no 60/60/up is invented |
| PA-8's revenue and cost feature detection | The collector now reads PA-7's invoice books and PA-6's `ai_cost_recompute`, alongside PA-4's `wallet_transaction` and `usage_cost`. A test asserts the roll-up revenue **equals** PA-7's own revenue metric for the same month, with a control that moves one and checks they still agree |
| PA-8's support 360 | Shows open invoices and the amount due from PA-7, dunning state from PA-7, the subscription and plan version from PA-6, and every reason being held. **It was looking for `dunning_state` in the main database**; PA-7 put it in `mcm_control`, so it always answered "no dunning table exists here" |
| Dunning and fraud fighting over `service_status` | Section 3.3 |

---

## 5. The permission catalogue, final round

Three keys added, one changed. **Final authz HASH:**

```
9c976750f610a983295ee5f5a4c74715ae369e28a34c234535b5a9fb3641e679
```

It was `4c922d688b7695d757f33a30fbe2e74579d35bc596a6551aec31778603eca9a4`
before the audit fixes, and `71b64923…` before the catalogue round. The last
move is D-PA2-4: the hash now covers all six files in `packages/authz/src`, not
four, so the number changes even though no decision changed.
**Lane PA-2 must re-vendor `packages/authz/src` into default-api and copy this
HASH across, or both drift tests go red.**

| Key | Sensitivity | Who holds it |
|---|---|---|
| `rollup.view` | top level only | owner, network_ops, read_only |
| `rollup.run` | top level only | owner, network_ops |
| `notification.edit` | — | owner only. Authoring a template is configuration and no other role's job |
| `plan.migrate` | **now `twoPerson: 'conditional'`** | owner, finance |

`plan.migrate` resolves against a new `raisesPrice` field on the route's target:
a migration that raises a price needs a second administrator, one that lowers or
holds it does not, and an unresolvable target **fails closed**. This replaces
lane PA-6's service-level workaround (its handover, deviation 1), which is
deleted. Behaviour is unchanged and PA-6's own tests still prove it.

The five collector routes moved off `provisioning.view` / `provisioning.retry`,
which lane PA-8 borrowed and asked to be given keys of its own. The endpoints
that **serve** a figure out of a fact table stay on `report.view` and
`dashboard.view`, which is right: reading yesterday's total is not operating the
collector.

### 5a. PA-GAP-1 (23 Sep): `registry.document.read` closes the compliance-download audit gap

Board item PA-GAP-1: the admin gate's `GET .../sms-compliance/entities/:id/documents/:documentId`
route (a download of a business's 10DLC registration document) sat behind
`registry.view`, which is not `auditAsRead`, so the download was never logged
as a read the way `recording.play` / `report.export.pii` are. `registry.view`
also names four list routes a review queue polls often, so flagging
`registry.view` itself would audit-log every poll instead of the one route
that actually opens a document. Fix: a new key, `registry.document.read`
(`auditAsRead: true`, not reauth, not two-person — same tier as the list it
sits beside), held by exactly the roles that hold `registry.view` **except
`read_only`** (the default for a new hire and for auditors; it should not get
a document-download key just for inheriting the list-view key). No route in
this repo changed — the admin gate lives in default-api, not here.
**New HASH:**

```
3ca814456b1b49cfa9e1ac501b7349fe7dd77f475a3d000e62c6c85a0f969b8a
```

**The gate lane's one-line change on re-vendor:** map
`GET /sms-compliance/entities/:id/documents/:documentId` from `registry.view`
to `registry.document.read` in the admin route table, alongside copying this
HASH.

---

## 6. Single-instance safety

Both PA-7 and PA-8 flagged the same gap. `src/core/single-instance.ts` is a
MySQL `GET_LOCK` helper on the database both processes already share — a file
lock does not work across hosts, and these jobs will run from timers.

- **Refused, not queued.** Zero timeout. A job that waited would pile up behind
  a slow predecessor and then run them all at once.
- **A crashed holder releases its lock**, because it is held on a dedicated
  connection for the life of the job, not a pooled one. Proved with a real child
  process and a real `SIGKILL` to its process group.
- Applied to the dunning tick, the roll-up collector, the fraud tick, the
  invoice run and the scheduled-report tick. Each endpoint answers **409
  `JOB_ALREADY_RUNNING`**, with the gate still reporting `allow` so it is clear
  the job refused and not the permission.

`src/cli/tick.ts` runs one job per invocation and prints one line of JSON.
Exit codes: 0 ran, 1 failed, 2 bad arguments, **3 another runner holds it**,
which is not a failure.

---

## 7. The security pass

Three real defects, found by writing the assertions first:

1. **Every oversized body was answered 500.** `express.json` ran before the
   request-context middleware, so its error reached the error handler with no
   context and produced a 500 with no request id and no audit row.
2. **The rate file upload had no size bound.** It is a raw stream, so the 1 MB
   JSON limit never applied to it. Now 32 MiB.
3. **Ten routes took a body nobody validated.**

Added: per-route rate limits on sign-in and on every export, import and report;
request id propagation; redaction of thirty sensitive key names from audit rows
and approval payloads; a shutdown grace period.

Checked and already correct, each with an assertion: helmet headers; no stack
trace, file path or source location in any response; SQL only through bound
parameters; the CSV formula-injection guard; 51 list endpoints all capping
`limit`; configuration failing closed at boot.

`npm audit`: **0 vulnerabilities**, with and without dev dependencies.

### The five public routes, and why each one is public

A route may only be public because **no token can exist yet** at the point it is
called. A test asserts this list and fails if it ever changes.

| Route | Why |
|---|---|
| `GET /health` | Liveness. Returns no customer data and no configuration |
| `POST /auth/login` | There is no token until this succeeds. Captcha is mandatory, and it is rate limited |
| `POST /auth/mfa/verify` | The passcode step. The caller holds only a half-finished sign-in |
| `POST /identity/admins/accept-invite` | The caller has an invitation token and no account yet |
| `POST /impersonation/redeem` | default-api exchanging a one-time ticket. It has the ticket, not a platform token |

Every one except `/health` is rate limited. All five are audited.

---

## 8. Test totals

Measured on **134.119.214.215 ("215")**, container `pa-test-int` on
`127.0.0.1:33620`, 22 September 2026.

| Kind | Tests | Passed | Failed |
|---|---|---|---|
| Unit | 334 | 334 | 0 |
| Integration | 401 | 401 | 0 |
| **Total** | **735** | **735** | **0** |

`eslint .` clean. `tsc --strict --noEmit` clean. **No `@ts-nocheck`, no
`@ts-ignore`, no `@ts-expect-error` anywhere.**

### The proofs

`npm run proof:all` — **all ten passed, each with its control.**

| Proof | What it proves |
|---|---|
| `proof:w2.1` | Platform identity. 30 checks. `support_l1` refused on three finance routes and every refusal audited; a `platform_owner` gets a **genuine 200** on each of `/plan/upsert`, `/rate/insert` and the invoice void, and the proof reads the result back out of the database; an invented route is 404; a customer token fails on its **signature**; the service refuses to start with an undeclared route; the audit chain verifies |
| `proof:w3.1` | Cost. 49,084 tokens ÷ 1,000 × 0.0025 = 122,710 micros. Control: a price dated later does not move a historical figure |
| `proof:w3.2` | Versions. A company on v1 at 18.00 stays there when v2 publishes at 25.00. Control: the migration tool answers 202, nothing moves while it waits |
| `proof:w4.2` | Invoicing. Three paths, one number, and a credit note moves all three |
| `proof:w4.3` | Roll-ups. Figures equal a hand count; the collector's connection ceiling holds. Control: excluding a suspended company moves the figure by exactly its minutes |
| `proof:w4.4` | Support and fraud. Three scripted scenarios resolved. Control: the same support person cannot reach a rate card |
| `proof:int.1` | The cross-lane seams, each proved both ways round |
| `proof:int.2` | Service-state holds and single-instance safety |
| `proof:audit` | The six defects the 22 September audit raised, each reproduced then fixed, 25 assertions |
| `proof:security` | The security pass and the OpenAPI drift test |

### Migrations

Up from an empty schema applies all 28 and leaves 74 tables. `down --steps 28`
leaves exactly `schema_migrations` and **zero triggers**. Up again gives the same
74, and a second up says "nothing to apply". The main-database set reverses too.

---

## 9. What is stubbed, off by default, or deliberately not done

Stated plainly, because a reader should not have to find out by trying it.

| Thing | Truth |
|---|---|
| **Nothing runs on its own** | No timer is installed, and all five unit files under `deploy/systemd` ship **disabled** |
| **Dunning mode** | **shadow**, platform-wide. It records what enforce would have done and changes no customer |
| **Automatic fraud restriction** | **Off on all six rules** |
| **Data-subject erasure** | **Dry run only.** `dsr_request.executed_at` is always NULL and there is no code path that deletes a customer row |
| **Company purge** | **Dry run only.** No code path in this service drops a database |
| **The provisioning executor** | **Ships disabled.** default-api's sign-up is unchanged and remains the only path that provisions a customer |
| **Notifications** | Nothing sends mail. The dunning notifier writes to `notification_outbox`; scheduled reports render into `report_outbox` and `delivered_at` is always NULL; invitations return the token in the API response |
| **Payments** | Only `FakePaymentProvider` runs. `provider-stripe.ts` is written and **never run**, and `selectProviderFromEnv()` refuses to return it |
| **`PA6_LEGACY_PLAN_SYNC`** | **Off.** Writing `companies.plan_uuid` changes what a live customer is served immediately, with no deploy. While it is off, a plan migration changes the record and not the service |
| **Buy rates** | The Buy card, its versions and its importer are built. **There are no buy rates in them**, so `/margin/summary` answers `available: false` and no margin figure is invented |
| **DID cost** | Entirely placeholder, and every row says so |
| **AI token pricing** | One `total_tokens` with no input/output split, so both are priced the same. `token_split_known` is 0 on every row |
| **The MongoDB adapter** | Written, typed, and **never run against MongoDB**. Point it at a real read-only replica before trusting it |
| **AI, SMS, MMS and fax facts** | The fact tables have the columns; the collector does not fill them. Reported absent, not zero |
| **The 10DLC and STIR/SHAKEN registry** | A record of what was registered. This service submits nothing to any registry |
| **Retention policies** | Recorded. **Nothing applies them** |
| **Multi-currency** | Modelled but untested. Every test runs in USD and no exchange rate exists anywhere on the platform |
| **Rate limits** | Counted in **this process**. A second instance has its own counters |
| **Screens** | None. Lane PA-9 builds those from `docs/openapi.yaml` |

---

## 10. Deploy order — for this service only, when the owner approves

**Nothing below has been done. This is a plan, not a record.** Deploying needs
the owner's explicit approval and must not happen while another agent is
deploying.

1. **An auditor who did not build this reproduces the runs on 215** and says
   CONFIRMED, or does not.
2. **Back up the database.** Migrations 205, 206 and 400 hold financial records,
   their guards, and the reason a customer is cut off.
3. `npm run migrate -- status` on the target. Confirm nothing is applied yet.
4. `npm run migrate -- up` applies all 28 to `mcm_control`. Additive; no
   existing table is altered.
   **Migration 402 adds a UNIQUE on (company, period) for non-void invoices.**
   If the target already holds two non-void invoices for one customer and one
   period, this migration will refuse until somebody voids one. That is the
   point of it, and finding out at migration time is the cheap way to find out.
5. `npm run migrate -- up --set main` adds `companies.service_status` and its
   two companions. Contract 3.5: **this column first, then the Go service that
   reads it**, which tolerates its absence by treating it as ACTIVE.
6. `npm run bootstrap -- --email <owner> --invite-out /root/invite.txt` creates
   the first administrator. It prints no password, token or secret.
7. Start the service. **Nothing happens on its own**: no run, no tick, no
   charge, no collection.
8. Snapshot the rate cards, then the plans, then the subscriptions — **dry run
   first each time, and read the output**. Order matters.
9. Run the roll-up collector by hand for one day and read what it says, before
   any timer is enabled.
10. Build one period's drafts for **one** organisation and read them. Drafts
    have no numbers, so a run thrown away costs nothing.
11. Leave dunning in **shadow** for at least one full ladder length (21 days)
    and read `GET /dunning/events` before anybody turns it on.
12. Enable timers one at a time, from `deploy/systemd`, reading that folder's
    README first. The invoice run stays disabled until somebody decides how it
    gets its month.

### Rollback

`npm run migrate -- down --steps 28` reverses everything in `mcm_control`, and
`down --set main --steps 1` removes the column. Both have been run up, down and
up again on the throwaway container **and nowhere else**. Read the header of
migration 205 first: it drops financial records.

---

## 11. Open decisions for the owner

Gathered from all four lanes and the integration.

1. **Does the "holds" change to contract 3.5 stand?** (Section 3.3.) It is the
   only way two sources can cut a customer off without undoing each other, but
   it changes what the contract says the column means. `docs/CONTRACT-CORRECTIONS.md`
   has the wording to fold back in.
2. **The rounding rule default.** Every new card version defaults to 60/60/round
   up, which bills a 62-second call as two minutes. Nobody has chosen it.
3. **Is metered voice revenue?** Seven weeks produced $27.16 of international
   charge against thousands of absorbed domestic minutes. Cost now exists to
   answer it with numbers.
4. **Who supplies the buy rates, and when?** Until somebody does there is no
   margin figure on this platform, and this service will not invent one.
5. **`PA6_LEGACY_PLAN_SYNC`: on or off in production?**
6. **The AI price book's opening figures.** The book is empty.
7. **Do we count an internal call as one call or two?**
8. **Invoice number format and payment terms.** `INV-<org>-<year>-<counter>`,
   gapless per organisation, no reset in January; due 14 days after issue.
9. **Dunning day offsets** (remind +3, warn +7, restrict +14, suspend +21) and
   **when, if ever, to leave shadow mode**.
10. **The credit two-person bound**, 50,000,000 micros (50.00).
11. **Tax.** There is no tax logic this service may run. Invoices reuse the rate
    the platform last recorded for that customer; with none, the invoice says
    `not_configured` and **is not a zero-rated invoice**.
12. **The eleven orphan databases**, all remains of companies deleted on
    8 September. Dropping them is a deliberate act.
13. **`mcm_1789647117826`** — one live customer, signed up 17 September, whose
    database is missing two tables. And separately, why that migration is on 215
    and not on 181.
14. **Automatic restriction on a fraud alert.** Off everywhere. Turning it on for
    `burst_high_cost` is the single most valuable switch here, and it can cut off
    a customer who is not being defrauded.
15. **Spend caps.** Supported per company. Nobody has set one.
16. **Who receives a scheduled report.** Recipients are recorded and never
    contacted.
17. **Break-glass holders.** The owner names two people at deploy time.
18. **The disposable company** for any destructive proof.

---

## 12. What an auditor should attack first

An honest list of where this is weakest.

1. **No invoice has ever been issued against real customer data**, and no
   collection has ever run against the real 83 databases. Every figure here came
   from seeded rows in a throwaway container.
2. **The L1 benchmark is from 215, with synthetic data, and no calls in flight.**
   It proves the ceiling holds. It says nothing about call setup time on the box
   with the phones.
3. **The fraud thresholds are guesses** — defensible, tested, but never run over
   a real week.
4. **The legacy price source has never read the real `plans.cost` JSON.** A plan
   whose cost array has no entry matching its duration produces **no subscription
   line at all** and the company is skipped as "nothing billable". That silence is
   worth checking for before a real run.
5. **The observer's manifest is a snapshot** taken on 21 September. Add a tenant
   migration and it will call an unhealthy database healthy.
6. **Rate limits are per process.** Two instances double every limit.
7. **The call trace has only ever seen synthetic calls.**
8. **`scripts/proof-setup.ts` and `tests/integration/pa7-support.ts` are two
   fixtures of the same tables and they disagree** (audit D-PA7-2). The proof
   fixture is enough for the W2.1 proof, which is what it is for, and is NOT
   enough to run the invoice job — `npm run tick -- invoice-run` against it
   fails on `c.licenses`. Not fixed here: merging them is a change to the
   fixture every proof depends on, and it deserves its own pass.
8. **Nothing has been pushed anywhere.** Under the working agreement backup comes
   before testing, and this exists on one disk. Somebody with credentials needs
   to add a remote and push `main`.

---

## 13. Where things are

| What | Path |
|---|---|
| This repository | `/home/ucaas/UCAAS/mcm-repos/platform-api`, branch `main` |
| The contract | `/home/ucaas/wt-platform-account/docs/PLATFORM-ACCOUNT-BUILD-PLAN-2026-09-21.md` |
| Where the build differs from it | `docs/CONTRACT-CORRECTIONS.md` |
| The API document for lane PA-9 | `docs/openapi.yaml`, 200 operations, and a test that stops it drifting |
| Revenue formulas | `docs/REVENUE-METRICS.md` |
| The impersonation ticket format | `docs/IMPERSONATION-TICKET.md` |
| Timers, all disabled | `deploy/systemd/`, with its own README |
| Each lane's own handover, kept | `HANDOVER-PA6.md`, `HANDOVER-PA7.md`, `HANDOVER-PA8.md` |
| The L1 measurement | `BENCHMARKS-PA8.md` |
