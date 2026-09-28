# Handover — lane PA-8, platform-api

**21 September 2026.** Builder: fullstack-engineer. Status: **TESTED**.

Not CONFIRMED, not merged, not deployed. Nothing in this lane has written a
single byte to `104.194.8.181`. The only thing done on that host was a set of
read-only `SELECT`s on `information_schema` and some aggregate counts, described
in section 4, and no customer data was copied anywhere.

---

## 1. In one paragraph, for the owner

Today nobody can answer three questions. *How much did the whole platform do
yesterday?* — because the call records live in 83 separate databases and nothing
adds them up. *Is this customer being defrauded?* — because nothing watches for
the pattern. *Which of our 83 databases is broken?* — because nobody has ever
compared them. This lane answers all three. It adds a nightly collector that
reads each of the 83 databases **one at a time, holding at most two connections
ever**, because the report that tries to read all 83 at once is the thing most
likely to stop the phones working. It adds a support desk that can explain why
somebody cannot sign in, why a call failed and what a charge was, without anybody
opening a database. It adds toll-fraud detection. And it produces, for the first
time, the list of which tenant databases are healthy, which are half-built and
which belong to customers who were deleted. It is finished and tested on the test
machine, and it is waiting for an independent check.

---

## 2. What was built

| Pack item | Piece | Where | State |
|---|---|---|---|
| W4.3, G2 | The collector: one shared pool, hard connection ceiling, sequential tenants, per-tenant budget, watermarks, back-off, kill switch | `src/modules/rollups/collector.ts`, `tenant-pool.ts` | Built |
| W4.3, G6 | Fact tables: daily company usage, revenue, cost, platform summary, carrier quality, plus the run and step record | `migrations/300_rollups.sql` | Built |
| W4.3 | Serving endpoints that read fact tables only, proved by an import-graph test | `src/modules/rollups/facts.ts`, `index.ts` | Built |
| G1, G4, G5, G6 | Executive dashboard on facts, saved views, streamed CSV export, PII export behind its own key, scheduled definitions and a render tick | `src/modules/reports/` | Built |
| F5 | Carrier quality: ASR and ACD derived, MOS only where a real measurement exists, PDD reported absent | `src/modules/carrierquality/`, collector | Built |
| H1, H3, H4 | Company 360, call trace across every source, three scripted diagnostics as pure functions | `src/modules/support/` | Built |
| I1, C8 | High-cost destination list, five detection rules, alerts with dedupe and ack/resolve, spend caps, optional auto-restrict | `src/modules/fraud/` | Built, auto-restrict OFF |
| I4, S7 | Recording access decision plus an append-only access log, written for a refusal as well as an allow | `src/modules/compliance/recording-access.ts` | Built |
| I4 | Retention policies and a legal-hold register that blocks a purge and fails closed | `src/modules/compliance/legal-hold.ts` | Built |
| I5 | 10DLC and STIR/SHAKEN registry, manual entry and import | `src/modules/compliance/index.ts` | Built, submits nothing |
| I6 | Data-subject export manifest and erasure request | `src/modules/compliance/dsr.ts` | Built, **erasure is a dry run only** |
| A4, W3.3 | Provisioning state machine: ordered steps, status, attempts, timings, resume, retry, compensation | `src/modules/provisioning/executor.ts` | Built, **executor ships disabled** |
| A6, W3.3 | The observer: classifies every tenant database against the companies rows and the expected shape | `src/modules/provisioning/observer.ts` | Built |
| A6 | The failed sign-up list endpoint, fed by the observer | `src/modules/provisioning/index.ts` | Built |
| 3.3 | Twelve permission keys with role bundles | `packages/authz/` | Built |

**Routes: 45 before this lane, 111 after.** `docs/openapi.yaml` is regenerated.

### The new authz HASH

```
71b6492302976551ffce66440bb23d6d84316ceba7b6f4b555b96479f4038d74
```

It was `5c4761a0ac29e927c92f3606fe81274ee96be966a29c247a1d007da0f42e38a5`.
**Lane PA-2 must re-vendor `packages/authz/src` into default-api and copy the new
`HASH` across, or both drift tests go red.** Nothing else about the decision
function changed: `decide.ts` is untouched. The hash moved because
`permissions.ts` and `roles.ts` did.

### The twelve keys, and who holds them

| Key | Sensitivity | Roles that hold it |
|---|---|---|
| `fraud.view` | — | owner, finance, network_ops, compliance, support_l2, read_only |
| `fraud.act` | — | owner, finance, network_ops |
| `provisioning.view` | — | owner, network_ops, support_l1, support_l2, read_only |
| `provisioning.retry` | — | owner, network_ops |
| `retention.view` | — | owner, compliance, read_only |
| `retention.edit` | — | owner, compliance |
| `legalhold.edit` | — | owner, compliance |
| `dsr.export` | **reauth**, audited as a read | owner, compliance |
| `dsr.erase` | **two-person**, top level only | owner, compliance |
| `registry.view` | — | owner, network_ops, compliance, support_l2, read_only |
| `registry.edit` | — | owner, network_ops, compliance |
| `support.trace` | audited as a read | owner, support_l1, support_l2, network_ops |

---

## 3. Test counts

Measured on **134.119.214.215 ("215")**, against the throwaway container
`pa-test-pa8` on `127.0.0.1:33618`, on 21 September 2026. The container was
removed afterwards. Nothing ran against `ucaas-mysql`, `c12-rehearsal` or
`104.194.8.181`.

| Suite | Tests | Passed | Failed |
|---|---|---|---|
| PA-8 unit (`tests/unit/pa8-*`) | 106 | 106 | 0 |
| PA-8 integration (`tests/integration/pa8-*`) | 121 | 121 | 0 |
| **PA-8 total** | **227** | **227** | **0** |
| Whole repository, unit | 235 | 235 | 0 |
| Whole repository, integration | 197 | 197 | 0 |
| **Whole repository** | **432** | **432** | **0** |

`eslint .`: clean. `tsc --strict --noEmit`: clean. No `@ts-nocheck` anywhere.

Running PA-1's integration suite needs its own container on `127.0.0.1:33611`;
PA-8's suite sets its own port and schema names in `tests/integration/pa8-env.ts`
so the two can run side by side without one dropping the other's database.

---

## 4. What was measured on 181, read-only, with its control

All of this is `SHOW`/`SELECT` on `information_schema` and aggregate counts.
**No customer row was read and nothing was copied.** Host: `104.194.8.181`,
hostname `reliablesite`, 21 September 2026.

### The classification the pack says nobody can produce

| Classification | Count |
|---|---|
| **Tenant databases in total** | **83** |
| Healthy (live company, every expected table and column present) | **71** |
| **Half-built** (live company, something missing) | **1** |
| **Orphan** (database of a deleted company) | **11** |
| Company with a `db_name` and no database | 0 |
| Database no company row names | 0 |

**The eleven orphans are all remains of deletions, not failures.** Every one
belongs to a company row with `deleted_at` set, all eleven on **8 September
2026**, and each still holds 16 or 17 tables. The pack says "nobody can currently
say whether any of the 11 leftovers are half-built failures or tidy remains of
deletions." They are tidy remains of deletions. They should be listed for the
owner and dropped deliberately, never automatically.

**The one half-built database is `mcm_1789647117826`**, the database of a company
created on **17 September 2026**. It has 12 tables where the other 82 have 16 or
more, and it is missing both `company_settings` and `company_settings_history`.
The migration that creates that pair, `20260903000000-create-company-settings-tables.js`,
**is not in 181's tenant migration set at all** — it exists only in the 215
checkout. So the tables in the other 82 databases came from somewhere else, and
this one was born without them. That is a real defect, found by this observer,
and it is the first time anybody has named it.

### The control that makes those zeros mean something

The same query asked for a table that certainly does not exist
(`zzz_control_not_a_table`) and reported **83 of 83 missing**; asked for
`call_history`, it reported **0 of 83 missing**. So a zero from this detector is
a measurement, not a failed query. The observer carries the same idea in code:
every run reports `control.detector_works`.

### Three other figures worth having

- `usage_meter` holds **4,882 rows**, from 3 August to 21 September 2026, split
  `DOMESTIC` 2,704, `INTERNAL` 935, `INTERNATIONAL` 886, `CAMPAIGN` 357.
- **The collation mismatch is real and is now handled.**
  `usage_meter.company_uuid` is `utf8mb4_0900_ai_ci`; `companies.uuid` is
  `utf8mb4_unicode_ci`. Every join in this lane names a collation, and there is a
  test that proves an unnamed join *fails* and a named one works.
- `call_carrier_attribution`, `usage_cost`, `company_billing_mode` and
  `wallet_transaction` **do not exist on 181**. The metering lane owns them.
  Every figure that depends on them is reported `available: false` with a reason.

---

## 5. The proofs, and their controls

| Proof | Result |
|---|---|
| **W4.3** — total companies on the dashboard equals a hand count | Equal. Both 4 in the fixture; the dashboard reads `companies` directly so the count is checkable by anybody |
| **W4.3** — minutes for one named day equal the hand sum over three named tenants | Equal: 9.00 minutes, 10 calls, 9 answered, 1 failed, against a hand sum written out in the test |
| **W4.3 control** — exclude a suspended company | Minutes fell from 13.00 to 9.00 (exactly the excluded company's four), and the active company count fell by one. Reinstating it restored both |
| **L1** — 83 tenant databases, peak connections | **Ceiling 2. Peak measured on the server: 1.** 83 of 83 tenants completed, 608 ms, 7.3 ms per tenant, 37 samples taken. See `BENCHMARKS-PA8.md` |
| **L1 control** — the sampler was measuring something | It saw at least one collector connection during the run. A second run with the ceiling set to 1 held 1 |
| **W4.4** — a `support_l1` token resolves three scripted scenarios | All three: suspended company named, half-built database named with its missing tables, carrier congestion named, charge explained with "no money moved" |
| **W4.4 control** — the same support person cannot reach a rate card | 403, `X-Platform-Gate: refuse`, and the refusal is in the audit log with the key it wanted. A platform owner gets `allow` on the same route |
| **W4.4** — 50 calls to a high-cost destination raise an alert within five minutes | Raised, severity critical, first call 4 minutes before the tick |
| **W4.4 control** — the same 50 calls to a domestic destination | Nothing raised. Control on the control: put that domestic prefix on the list and the same calls fire |
| **S7** — cross-tenant recording access | 403, written to `recording_access_log` as a deny with the actor and both company identifiers, and to the platform audit log with `is_read = 1` |
| **S7 control** — own-tenant recording access | 200, and that read is audited too |
| **Legal hold** — blocks the purge dry run | The one call into PA-1's company module: a held company reports `would_drop_database: null` and `blocked: true`. A company with no hold still reports what it would drop. With the register unreadable the answer is **blocked**, not "no hold" |

---

## 6. What is stubbed, disabled or deliberately not done

Stated plainly, because a reader should not have to find out by trying it.

| Thing | Truth |
|---|---|
| **Data-subject erasure** | **DRY RUN ONLY.** `dsr_request.executed_at` is always NULL and there is no code path in this service that deletes a customer row. It is two-person, it builds a manifest, and it stops |
| **The provisioning executor** | **Ships disabled.** With `executor: 'disabled'` it runs no handler at all. The handlers that do DDL refuse to run in `live` mode by name. **default-api's sign-up is not changed and remains the only path that provisions a customer** — the pack forbids deploying a rewritten sign-up |
| **Automatic restriction on a fraud alert** | Per rule, default **off** on all six rules. When turned on it goes through PA-1's company state service so the change is audited like a human one |
| **Scheduled reports** | Render into `report_outbox` and stop. `delivered_at` is **always NULL**. Nothing here sends mail. Recipients are recorded and never contacted |
| **Retention policies** | Recorded. **Nothing applies them.** The job that would delete aged data does not exist, and when it is written it must call `legalHoldBlocking()` first. The API says so in its own response |
| **The 10DLC and STIR/SHAKEN registry** | A record of what was registered. **This service submits nothing to any registry** |
| **AI usage facts** | The fact table has the columns (`ai_sessions`, `ai_tokens`) and **the collector does not fill them**. AI usage is in MongoDB `livekit_agent_daily_analytics` and platform-api holds no MongoDB credentials. Reported as absent, not as zero |
| **SMS, MMS and fax facts** | Same: the shape exists, the collector does not fill it. Messages are in a shared MongoDB, fax per tenant |
| **Revenue, cost, invoices, dunning** | Feature-detected. Absent today on 181, so every figure that needs them says `available: false` with a reason. Proved both ways: a test creates `wallet_transaction` and the same code reports it available |
| **Post-dial delay** | No source exists that this service can read, so it is **NULL with a note**, never zero |
| **MOS** | Only where `call_history.mos` actually holds a measurement. Proved both ways |
| **The inbound channel cap** | `GET /carrier-quality/capacity` reports attempts and answers and says plainly that it does **not** know the cap, because the cap lives on the carrier. It does not pretend to |
| **The collector against real data** | Benchmarked on 215 with synthetic data on a much larger machine than 181, with no calls being set up. It proves the ceiling holds. It says nothing about call setup time on the live box |
| **Two collectors at once** | Not tested. The kill switch and the watermarks are per process. A second instance would double-read. A lock like the metering lane's is the obvious next step |

---

## 7. Changes outside this lane's directories

Four, all listed on purpose.

1. **`src/modules/index.ts`** — the module register. Eight modules added. This is
   the one shared file the README says a lane may touch.
2. **`src/modules/company/service.ts`** — **the one function call agreed with
   PA-1.** `purgeDryRun()` now calls `legalHoldBlocking()` and carries
   `legal_hold` and `blocked` on its report. A held company reports no database
   it would drop. The check fails closed. Three lines plus an import.
3. **`packages/authz/src/permissions.ts` and `roles.ts`** — the twelve keys and
   their bundles. This lane is the only one permitted to edit them this round.
4. **`tests/unit/authz-roles.test.ts`** — three of PA-1's assertions were exact
   lists that the new keys now break. `dsr.erase` was added to the two-person
   list, `dsr.export` to the re-auth list, and the rule "compliance holds no
   `.edit` key" was narrowed: retention, legal hold and the registries **are**
   compliance's own work, so those three are theirs, and a new assertion names
   five configuration keys they still must not hold. The test is not weaker.

`README.md` gained a section at the end, and `docs/openapi.yaml` was regenerated
by `npm run openapi`.

---

## 8. Deviations from the contract, with the reason

| # | Contract said | What I did | Why |
|---|---|---|---|
| 1 | Add exactly the twelve named keys | Did, and **reused two of them for the collector** rather than adding a thirteenth. `POST /rollups/collect` and the kill switch sit behind `provisioning.retry`; `GET /rollups/runs` behind `provisioning.view` | A rollup run is a job with steps that is resumed, retried and stopped, and the role holders (owner, network_ops) are the right people. Their descriptions were widened to say so. **If the owner wants a separate `rollup.run` key it is two lines** |
| 2 | Migrations 300–399 | Used 300, 310, 320, 330, 340. **The runner copes with gaps** — it sorts filenames and applies whatever is not yet applied, so no fix was needed. Verified by a test that applies 001 through 340 and reverses them | — |
| 3 | `fact_daily_company_usage` unique on day, company, service, direction, klass | Added `source` to the unique key | The meter knows the destination class and the tenant does not; the tenant knows answered and failed and the meter does not. Keeping both, each labelled with where it came from, is more honest than merging them and losing the provenance. Serving code always names a source |
| 4 | — | Added `excludeSuspended` to the collector | The W4.3 control asks for a figure that moves when a suspended company is excluded. Without it there was nothing to exclude, and the control would have been theatre |
| 5 | — | This lane reads its environment through its own small reader rather than `src/config/env.ts` | Two sibling lanes are working in parallel and `env.ts` is a file they would both touch. Nothing else had to change. The variables are in the README |

---

## 9. What an auditor should attack first

An honest list of where this is weakest.

1. **The L1 benchmark is from 215, with synthetic data, and no calls in flight.**
   It proves the ceiling holds. It does **not** prove the collector is safe to run
   on 181 while the switch is carrying calls. That test belongs on a staging
   stack, not on the box with the phones.
2. **The observer's manifest is a snapshot.** It was derived from 181's tenant
   migration files on 21 September. When somebody adds a tenant migration, the
   manifest must be updated or the observer will call a healthy database healthy
   when it is not. `MANIFEST_VERSION` is recorded on every run so drift is
   visible, but nothing enforces it.
3. **The fraud thresholds are guesses.** They are defensible guesses with a test
   each, but nobody has run them over 4,882 real rows to see how many alerts a
   real week produces. Run the tick in a staging copy before anybody enables
   automatic restriction.
4. **The collector has no cross-process lock.** Two instances would double-count
   in incremental mode. The metering lane solved the same problem with `flock`
   and this should copy it.
5. **The call trace has only ever seen synthetic calls.** Every "not found in X"
   path is tested; the "found" paths are tested against fixtures whose shape was
   measured, not against a real call.
6. **Nothing here has been pushed anywhere.** Under the working agreement backup
   comes before testing. The repository still has no remote.

---

## 10. Owner decisions this lane needs

1. **The eleven orphan databases.** They are the remains of eleven companies
   deleted on 8 September. Dropping them is a deliberate act with the owner's
   approval, and this lane will not do it.
2. **`mcm_1789647117826`.** One live customer, signed up on 17 September, whose
   database is missing two tables. Somebody has to decide whether to add them by
   hand, and separately why that migration is on 215 and not on 181.
3. **Automatic restriction on a fraud alert.** Off everywhere. Turning it on for
   `burst_high_cost` is the single most valuable switch here, and it can cut off
   a customer who is not being defrauded.
4. **Spend caps.** The engine supports them per company. Nobody has set one.
5. **A `rollup.run` permission key**, if the owner would rather not have the
   collector share `provisioning.retry`.
6. **Who receives a scheduled report.** They are recorded and never contacted,
   because nothing in this service sends mail.

---

## 11. Where things are

| What | Path |
|---|---|
| This lane's work | worktree `/home/ucaas/wt-platform-api-pa8-ops`, branch `lane/pa8-ops` |
| Migrations | `migrations/300_rollups.sql`, `310_reports.sql`, `320_fraud.sql`, `330_compliance.sql`, `340_provisioning.sql` |
| The collector and its ceiling | `src/modules/rollups/collector.ts`, `src/modules/rollups/tenant-pool.ts` |
| The import-graph test that keeps them apart | `tests/unit/pa8-serving-path.test.ts` |
| The observer and its manifest | `src/modules/provisioning/observer.ts`, `manifest.ts` |
| The L1 measurement | `BENCHMARKS-PA8.md` |
| API document for lane PA-9 | `docs/openapi.yaml` (111 operations) |

**This has not been pushed.** Somebody with credentials needs to add a remote and
push `lane/pa8-ops`. Until they do, it exists on one disk, which is exactly how
this project lost five services before.
