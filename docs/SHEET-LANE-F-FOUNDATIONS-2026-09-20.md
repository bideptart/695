# Lane F — platform foundations. Sheet rows 55–58

**20 September 2026. Builder: Claude (full-stack). Status: CLAIMED / TESTED.
Nothing here is deployed. Nothing was written to any running system.**

Every piece of evidence below was read from **`104.194.8.181`** — `hostname`
returns `reliablesite`, `uptime` 15 days — on 20 September 2026, except where a
line says otherwise. **`142.93.121.121` was not touched.** Where a search
returns zero, the same search is shown finding something that is known to be
there; a zero with no control is not used as evidence anywhere in this document.

---

## The four verdicts, in one table

| Row | Area | Verdict | The one sentence |
|---|---|---|---|
| **55** | Audit trail | **PARTLY** | The trail is live and working — 527 rows, 46 companies — but it records **successes only**, it holds **no before-state**, and the one audited *read* it was written for (opening a call recording) has recorded **nothing at all** because that read succeeds with a 302. |
| **56** | Event propagation | **ALREADY WORKS**, with two named holes | Retry is not just built, it has **fired in production** — deliveries that needed six attempts eventually published. Zero dead letters. What is missing is **replay** and a reconciler for two of the five consumers. |
| **57** | Cache / read-after-write | **PARTLY** | The gate is real and compiles from source. But read-after-write exists in **one module out of 247** and **one screen out of 115**. That is a habit, not a guarantee. |
| **58** | All-customer rollout | **GENUINELY MISSING** | **Not one of the 83 tenant databases has any migration tracking at all**, and the drift is already measurable: `report_schedules` exists in 25 of them, `voicemail_actions` in 23. Nothing in the running system can answer "which version is this customer on?" |

Two of these four close cheaply. Row 56 is in materially better shape than the
sheet believes, and saying so is worth as much as building something.

---

# Row 55 — Audit trail. **PARTLY**

## What is already there, and it is real

`MCM_AUDIT_TRAIL_V1` is present in the compiled bundle on 181, in `dist/app.js`
and in seven live routers: `userRoute`, `didRoute`, `siteRoute`,
`sipDeviceRoute`, `rolesRoute`, `mediaRoute`, `numberRoute`.

> **Control.** The same grep across `dist/` found `MCM_PERM_SHADOW_V1` in ten
> files, and found the invented marker `MCM_NOT_A_REAL_MARKER_ZZZ` in none. The
> search works.

It is not decorative. `mycountrymobile_db.company_audit_logs` holds **527 rows**
across **46 companies** and **22 distinct actions**, from 2026-09-15 05:27:27 to
2026-09-19 13:26:51. The biggest: `numbers.forwarding` 153, `numbers.forwarding.remove`
82, `people.caller-id` 48, `people.update` 44, `numbers.buy` 38.

The design is also sound where it counts: the actor is taken from the
authenticated request and never from the body, an impersonated identity cannot
overwrite the admin's, secrets are redacted before the value is clipped, and a
failed audit write never breaks the change it was recording.

**So the question really is coverage, exactly as the sheet says. Here it is.**

## Hole 1 — it records successes and nothing else

`dist/middlewares/AuditTrail.js` opens its `finish` listener with:

```js
if (res.statusCode < 200 || res.statusCode >= 300)
    return;
```

There is no `outcome` column in `company_audit_logs` either. The full column
list is `id, uuid, company_uuid, actor_uuid, actor_role, acting_for_uuid,
action, entity_type, entity_uuid, summary, changes, client_ip, created_at`.

So a refused attempt, a validation rejection and a server error all leave the
same trace as a request that never happened: none. An audit trail that holds
only the times people were told *yes* cannot answer the question anyone ever
asks of it.

## Hole 2 — the one audited *read* has never recorded anything

`MEDIA_RULES` exists for exactly one reason, and its own comment says so:
*"Recording access: a read, but one that must be recorded (audit row 9.10)."*

`company_audit_logs` contains **zero** `recordings.play` rows.

That zero is real, and here is why. `getMediaFile` hands the recording over with
`response.redirect(...)` — `dist/controllers/Media/MediaController.js:261` —
which is a **302**, and 302 is on the wrong side of the comparison above.

> **Measured, not inferred.** In the nginx `api_access` logs, over exactly the
> window the audit table covers (15–19 Sep), requests to `/media/…/recording/…`
> returned **661 × 302**, plus **10 × 401** and **3 × 403**. Day by day: 113,
> 86, 117, 67, 278.
>
> **Control.** The same table holds 527 rows for 22 other actions in the same
> window, so the table and the service plainly work; and the same log shows 130
> `200`s for `/media/` overall, so the log format and the grep work too.

Three people were refused access to a call recording and the audit trail does
not know. 661 recordings were opened and it does not know that either.

## Hole 3 — nothing has a before-state

Of the 527 rows, **514 carry a `changes` value and all 514 of them are
`{"from": null, …}`**. The middleware builds its diff as
`changes[key] = { from: null, to: value }` — it is the request body, relabelled.

A field-level differ, `dist/helpers/auditDiff.js`, **is deployed** and is
careful and well-reasoned. The middleware never calls it. Only direct
`AuditLogService` callers can, and on this evidence none do.

The separate central history — `CentralAuditHistoryService` over
`company_profile_history`, `site_policy_history`, `identity_profile_history` —
*does* carry true before/after and even stamps `outcome: "committed"`. But it
covers three sources and holds **3, 0 and 1 rows** respectively.

## Hole 4 — how much of the surface is under it

| Measure | Number |
|---|---|
| Live routers in `dist/routers` (excluding `.bak` and `.candidate`) | **45** |
| `POST`/`PUT`/`PATCH`/`DELETE` registrations across them | **640** |
| Routers with the middleware mounted | **7** |
| Of those 640 registrations, how many sit under the middleware | **96 (15%)** |
| Rules actually written, so how many are really recorded | **38 (6%)** |

Mounting the middleware is not covering the router: `userRoute` has 27 mutating
routes and 9 rules.

The largest mutating surfaces with **no** audit trail at all, worst first:

`campaignRoute` (90), `aiRoute` (65), `smsV1Route` (64), `tenantRoute` (38),
`callQueueRoute` (36), `crmRoute` (33), `contactRoute` (32), `aiV2Route` (31),
**`authRoute` (20)**.

`authRoute` is worth naming on its own. Sign-in and sign-out are not in the
configuration trail at all — including the logout route that board item Q-2 is
about.

## Verdict

**PARTLY.** Built, live, well-designed, and covering roughly 6% of the mutating
surface with success-only outcomes and no before-state. The honest summary is
that row 55 is a good foundation that was never finished, not a missing feature.

---

# Row 56 — Event propagation. **ALREADY WORKS** (with two named holes)

This row can largely be closed, and the sheet's caution is out of date.

## Running now

Read from `pm2 list` on 181:

| Process | Uptime |
|---|---|
| `identity-outbox-dispatcher` | 41 h |
| `company-profile-outbox-dispatcher` | 41 h |
| `office-policy-outbox-dispatcher` | 41 h |
| `campaign-identity-consumer`, `pbx-identity-consumer`, `billing-identity-consumer`, `video-identity-consumer`, `ai-central-consumer` | 41 h – 2 d |
| `identity-projection-maintenance` | 3 d |

`domain_outbox_consumer_registry.last_seen_at` for every row was
**2026-09-20 07:45:5x**, seconds before it was read. These are not processes
that are merely resident; they are working.

## Retry is built **and has fired in production**

`IdentityOutboxDispatcher.js` is a proper transactional outbox: one delivery row
per consumer per event, `SELECT … FOR UPDATE SKIP LOCKED`, a lock token,
stale-claim recovery after 300 s, `attempts + 1` on claim, a backoff ladder, a
signed payload, and `dead_letter` once `MAX_ATTEMPTS` (10) is reached.

The state on the box:

| Consumer | Deliveries | Status | Highest attempts |
|---|---|---|---|
| `ai` | 157 | all published | **6** |
| `campaign` | 157 | all published | **6** |
| `pbx` | 157 | all published | 2 |
| `billing` | 157 | all published | 1 |
| `video` | 157 | all published | 1 |

**Zero dead letters. Zero pending. Zero in retry.** And those `6`s are the
proof the sheet asked for: those deliveries failed five times each and the
ladder brought them home. Retry is not theoretical here.

Consumers also write verification receipts of their own — `pbx_identity_receipts`
and friends carry `integrity_status`, `wrong_company_count`,
`wrong_extension_count`, `verified_at`. Current state: `pbx` 151 ok, `billing`
151 ok, `ai` 149 ok and 2 `deleted`.

> **A near-miss worth recording.** 153 identity events against 151 receipts
> looks like two lost events. It is not: the receipt tables are keyed
> `PRIMARY KEY (tenant_id, user_uuid)`, and `SELECT COUNT(DISTINCT aggregate_id)`
> over those 153 events returns exactly **151**. Two people were edited twice.
> Checked before claiming, and there is no defect here.

## Hole 1 — there is no replay

Searching `dist/` for `replay|redrive|requeue|reprocess` hits two files, and
both are unrelated (`SitePolicyService.js`, `AuthController.js`).

> **Control.** The same search for `dead_letter` returns five files — the three
> dispatchers and both `PropagationAuditService` copies.

So if an event does dead-letter, there is no route, script or button that sends
it again. What exists instead is **reconciliation** — `reconcile-campaign-identity.js`,
`reconcile-pbx-identity.js`, `reconcile-billing-identity.js`, run in a loop by
`run-identity-maintenance.sh` — which is arguably the better answer, because it
converges on the truth rather than replaying history.

**But there is no reconciler for `video` and none for `ai`.** Those two
consumers have neither replay nor repair. Today that is invisible because
nothing has dead-lettered.

## Hole 2 — the office-policy path has never carried an event

`office.policy.updated.v1` is registered for two consumers (`pbx`, `ai`), the
dispatcher has been up 41 hours, and `domain_outbox` contains **zero** events of
that type. `site_policy_history` has **zero** rows and
`pbx_office_policy_receipts` has **zero** rows.

> **Control.** The same tables hold 153 identity events and 4 company-profile
> events, so the query and the schema are right.

The pipe is built and connected at both ends, and nothing has ever gone down it.
Not a defect — an **unproven** path, and it should not be described as working.

## Verdict

**ALREADY WORKS.** Consumers exist, retry is proven at runtime, delivery is
per-consumer and idempotent, and there is a propagation dashboard behind
`POST /site/policy/propagation`. Recommend this row closes with two small
follow-ups recorded: a replay path for dead letters, and reconcilers for `video`
and `ai`. Neither is urgent while the dead-letter count is zero.

---

# Row 57 — Cache / read-after-write. **PARTLY**

## What is there

`scripts/test-core-regressions.mjs` is a genuinely good gate: it symlinks `src`
into a fresh `mkdtemp` directory, compiles the current TypeScript with esbuild
into that directory, runs the suites from there, and deletes only its own
output. A stale checked-in bundle cannot pass it, and two agents building at
once cannot overwrite each other's fixtures.

The DND read-after-write regression is in it, and it is a real one:
`saveConfirmedDnd` reads, writes, reads back, and refuses to report success
until a fresh read agrees.

## What is not there

- Before today the gate ran **8 of the 142 files in `tests/`**.
- `saveConfirmedDnd` was **the only read-after-write in 247 modules under
  `src/lib/`**, and it was imported by **one file** —
  `src/pages/settings/phone/index.tsx` — out of 115 admin screens.

One screen with the right habit is not a platform guarantee. That is precisely
the sheet's wording and it is correct.

## What I built for it

`src/lib/save-confirmed.ts` — the same logic with the DND-shaped parts removed,
so the next screen that must not lie about a save inherits proven behaviour
instead of a copied function. Four rules, each with tests:

1. **A save that cannot read the current record does not write at all.** A blind
   write turns "I could not see your settings" into "I replaced your settings".
2. A failed write never reports success.
3. A write whose read-back disagrees never reports success.
4. The read-back may be retried — opt-in, with the waiting injected — and the
   **write is never repeated**, because only the caller knows whether that is safe.

`src/lib/save-confirmed-dnd.ts` now sits on it. Behaviour is unchanged,
including both of the sentences a person can be shown ("Unable to read current
call handling." and "Do Not Disturb could not be confirmed. Please try again."),
and the existing 9-test DND suite still passes untouched.

## Verdict

**PARTLY.** The gate is real; the guarantee is one screen wide. The primitive
now exists and is tested. Adopting it screen by screen is ordinary work that can
be done incrementally, and I have deliberately **not** converted other screens in
this change — another builder is in several of those files today.

---

# Row 58 — All-customer rollout. **GENUINELY MISSING**

This is the one that matters, and it is the one with nothing under it.

## Finding 1 — no tenant database has any migration tracking

`information_schema` across all 88 schemas on 181:

| Table | Schemas containing it |
|---|---|
| `SequelizeMeta` | **1** (`mycountrymobile_db`) |
| `company_audit_logs` | 1 |
| `company_profile_history` | 1 |

**83 tenant schemas carry `call_history`. Not one carries `SequelizeMeta`,** and
there are 14 migration files in `migrations/tenant/` that are supposed to have
been applied to all of them.

> *(The platform map says 82 tenants; I measured 83 schemas carrying
> `call_history`. The difference is one database and worth a look, but it does
> not change the finding.)*

So the question "which tenant is on which version?" has no answer anywhere in
the running system. It is not that the answer is hard to get — there is no
place where it is recorded.

## Finding 2 — the drift is already measurable

Counting, across those 83 tenant schemas, the tables that are **not** in all of
them:

| Table | Tenants that have it | Tenants that do not |
|---|---|---|
| `company_settings` | 82 | **1** |
| `company_settings_history` | 82 | **1** |
| `coaching_teams` | 50 | **33** |
| `screen_recordings` | 42 | **41** |
| `report_schedules` | 25 | **58** |
| `voicemail_actions` | 23 | **60** |

The single tenant with no `company_settings` is **`mcm_1789647117826`**.

Some of this is by design — several of these tables are created on first use.
But "created on first use" *is* the rollout mechanism today, which means a
feature is live for a customer only once somebody happens to touch it, and
nobody can say in advance which customers those are.

Where a real rollout has been attempted, it converged: all 83 tenants have all
six `call_history` ingest columns, and all 83 have `caller_id_number` and
`display_caller_number` at VARCHAR(100) and `hangup_cause` at 30. That
convergence was achieved by the ingest script healing itself — not by the
migration runner — and nothing records that it happened.

## Finding 3 — even centrally, the registry does not describe the system

- **67** migration files in `migrations/`. **65** rows in `SequelizeMeta`.
- The two missing are `20260917123000-create-pbx-identity-receipts` and
  `20260917143000-create-billing-identity-receipts`.
- Both of those tables **exist and are in daily use**: `pbx_identity_receipts`
  created 2026-09-17 07:10:10 with 151 rows, `billing_identity_receipts`
  created 07:27:16 with 151 rows.
- Six further tables of the same family are live with **no migration file at
  all**: `pbx_office_policy_receipts`, `pbx_company_profile_receipts`,
  `billing_company_profile_receipts`, `ai_identity_receipts`,
  `ai_office_policy_receipts`, `ai_company_profile_receipts`.

The registry is behind the database, and the database is behind the code.

## Finding 4 — this has already caused a platform-wide outage

`migrations/tenant/20260915000000-call-history-ingest-columns.js` records it in
its own header, and it is the clearest statement of row 58 anyone has written:

> *"Those columns were added to the existing tenant databases by hand and never
> made it into this migration set, so every tenant created since 12 Sep 2026 was
> born without them. Its first call then failed the insert ("Unknown column
> 'vm_target_extension'") and, because one bad file aborts the run, stalled call
> history for EVERY tenant until somebody noticed (11 databases, 15 Sep 2026)."*

A change applied to the tenants that existed, never recorded, and therefore
never applied to the tenants that arrived afterwards. Then one tenant's failure
took the whole platform's call history down, because there were no cohorts and
no per-tenant isolation of failure.

## Finding 5 — nothing can be asked what version it is

`dist/app.js` has **no health route and no version route**. Grepping it for
`health|version|/ping|status` returns only `webhookEndpoints`, a log format
string and a comment.

> **Control.** That same grep returns those three hits, so it works; there is
> simply nothing to find.

So "is it live?" is answered today by SSHing in, grepping a bundle, and reading
`ps`. That is the *correct* technique and this document uses it — but it cannot
be automated, cannot be asked by a dashboard, and cannot be asked by the owner.

## Finding 6 — the release log is already wrong, provably

`docs/RELEASE-LOG.md`'s newest row (2026-09-18 15:58) says the live bundle is
`index-CRu5Eo9S.js`.

The live website right now serves **`assets/index-FL5x-dF2.js`**.

> Read by fetching `https://unified.mycountrymobile.com/` on 20 Sep 2026. The
> fetch returned an entry bundle in exactly the form the log records, so the
> check is capable of agreeing; it disagrees.

At least one deploy has happened since the last row was written and was never
written down. This is not a criticism of whoever deployed — it is the predicted
behaviour of a hand-written log, and it is why the answer must come from the
running system.

## Finding 7 — deploys are not a discrete event here

`pm2` restart counters on 181: `campaign-api` **264**, `default-api` **172**.
Between two readings four minutes apart during this session, `default-api` went
from 172 to 173 and its uptime reset to three minutes. Something restarts the
main API frequently and nothing records why.

Any design that assumes "a deploy is a rare, announced event" will not survive
contact with this platform.

## Verdict

**GENUINELY MISSING.** No migration registry for tenants, no cohorts, no
rollback procedure, no definition of completion, and no way to ask the running
system what it is running.

---

# The design for row 58

What follows is what I would hand a developer. The pure decision layer is built
and tested — `src/lib/rollout-registry.ts`, 41 tests. The parts that touch a
database or a host are described, not built, because building them means writing
to the running system and this lane is read-only.

## 1. What a migration record must contain

`validateMigrationRecord()` enforces all of this and refuses the record otherwise.

| Field | Why it is compulsory |
|---|---|
| `id` | `20260915000000-short-name`. Sortable, and the same shape the project already uses. |
| `title` | A person has to be able to say what it was. |
| `scope` | `central` or `tenant`. Tenant scope means 83 targets, not one. |
| **`verify`** | **The read that proves it landed, per target.** This is the field that would have prevented 15 September. A migration with no verify is not a migration, it is a hope. |
| `reversible` | Stated true or false. Never left blank. |
| `undo` | Required when reversible; forbidden when not. |
| `irreversibleBecause` | Required when not reversible. **The owner decides that before it runs, not after it fails.** |
| `marker` | Optional, but if given, a string in the new version and *absent* from the old. A marker present in both is rejected by the validator rather than argued about later. |
| `approvedBy` | A deploy is approved per item and per occasion. A record with no approver is not runnable. |
| `cohorts` | At least one. Names unique. Percentages only widen. The last stage reaches 100% or names its targets. A plan that can never finish is rejected. |

## 2. How a rollout is staged

`resolveCohorts(allTargets, plans, seed)`:

- Cohorts are **cumulative**. Stage 2 contains stage 1's targets, because that is
  what staging means.
- Percentage stages pick from an ordering seeded by the **migration id**, using a
  dependency-free stable hash. Consequences that matter:
  - the same tenants are in the canary on every run, on every machine, whatever
    order the tenant list arrives in;
  - a *different* migration gets a *different* canary, so the same unlucky
    customer is not first every single time.
- A stage may instead name targets explicitly — which is how you put
  `mcm_1789647117826`, the tenant that is always the exception, in the canary on
  purpose.

Recommended default for this platform: `canary 5%` (5 of 83 tenants) → `quarter 25%` →
`all 100%`, with a verify between each.

## 3. What a receipt is, and why "applied" is not "done"

One row per (target, migration), written **by the thing that did the work, on the
runtime host**:

```
target, migration, applied_at, verified_at, failed_at, error, host
```

The rules, all tested:

- **`applied_at` is not completion.** Every target applied and none verified
  reads as 0% complete. `pbx_identity_receipts` is live with 151 rows while the
  registry says its migration never ran — that is exactly what this rule is for.
- **`verified_at` is set only when `verify` was actually run and passed.**
- **A receipt written from anywhere but the runtime host does not count** — it
  reads as pending. This is the retired-host rule applied to receipts.
- A target with no receipt is **pending**, never assumed done.
- Receipts naming a target nobody planned are surfaced, not dropped.
- The newest receipt wins, so a tenant that failed and was repaired reads as
  verified.
- **One failure blocks the rollout.** `nextAction()` returns `rollback`, not
  "carry on with the next cohort". 15 September happened because one tenant's
  failure was allowed to reach every tenant.

## 4. Where we are, in one sentence

`nextAction(status, cohorts)` returns exactly one of:

- `apply` cohort *X* to these *n* targets — they have no receipt;
- `verify` cohort *X* on these *n* targets — applied but unproven;
- `rollback` these targets — something failed;
- `done`.

So "where are we with this?" stops depending on who was awake for the last
deploy.

## 5. Rolling back

`rollbackPlan()` returns the undo, the targets **that actually received the
change**, in **reverse cohort order**. It refuses in three cases, each with the
reason in plain words: the migration is irreversible (and says why), it claims
to be reversible but carries no undo, or nothing has a receipt so there is
nothing to undo. Rolling back a target that never got the change is how a
rollback causes its own incident.

## 6. "Is it actually live?", answered from the running system

`livenessVerdict(probe)` takes only things somebody went and looked at:

```
host, markerFoundOnDisk, markerInTargetVersion, markerInPreviousVersion,
controlFound, processStartedAt, fileModifiedAt
```

and returns `LIVE`, `NOT_LIVE` or **`UNPROVEN`**, with a reason. `UNPROVEN` is a
real answer and usually the right one. Every rule in it is a mistake this
project has actually made:

| Condition | Verdict | The failure it encodes |
|---|---|---|
| Host not on the platform map | UNPROVEN | Evidence from a machine nobody has placed |
| Host is `142.93.121.121` | UNPROVEN | Five tracker rows thrown away |
| Host is the source box, not the runtime | UNPROVEN | A deploy that hit the wrong host |
| The control was not found | UNPROVEN | A zero from a search that never worked |
| The marker is not in the version being proved | UNPROVEN | Proving the wrong thing |
| The marker is in **both** versions | UNPROVEN | A marker that discriminates nothing |
| Marker absent, control good | **NOT_LIVE** | An honest negative |
| Marker present, but the **file is newer than the process** | UNPROVEN | *A patch on disk is not a patch in the running process* |
| Marker present, control good, process newer than the file | **LIVE** | |

`KNOWN_HOSTS` is in the module, taken from `docs/PLATFORM-MAP.md`, so a verdict
cannot be taken from the retired box by accident.

## 7. The one piece I recommend building first, and it is small

**A version route on every service.** `GET /__version` returning
`{ service, commitSha, builtAt, startedAt, migrations: [...applied ids] }`,
unauthenticated or behind the internal secret.

That single endpoint converts every question in this document from an SSH
session into a request:

- "Is it live?" — compare `commitSha`.
- "Did the deploy hit the right host?" — the answer comes from the host that
  answered.
- "Is the process newer than the file?" — `startedAt` versus `builtAt`.
- "Which migrations does this box think it has?" — it tells you.

It is perhaps an hour of work per service and it retires the whole mtime-and-grep
ritual that this document had to perform by hand.

## 8. Where the registry should live

`mycountrymobile_db.migration_receipts`, central, one row per (target,
migration) — **not** in the tenant databases. The thing that has gone wrong
repeatedly is that per-tenant state is invisible in aggregate; putting the
registry in the tenant databases would repeat the mistake in a new place.

Because all 82 tenants are test accounts with no real customers, the first
rollout under this scheme can be a **deliberately destructive rehearsal**:
apply a reversible, harmless tenant migration to the canary, verify it, roll it
back, and check the receipts tell the true story at every step. I would use
`mcm_1789647117826` as one of the canary tenants precisely because it is already
the odd one out — if the mechanism copes with the tenant that is missing
`company_settings`, it copes.

---

# What I built

All of it is pure, tested, and in `src/lib/`. None of it changes a screen, an
endpoint or a running service.

| File | Sheet row | What it is |
|---|---|---|
| `src/lib/save-confirmed.ts` | 57 | Read-after-write as a primitive |
| `src/lib/save-confirmed-dnd.ts` | 57 | Rewritten onto it; behaviour unchanged |
| `src/lib/rollout-registry.ts` | 58 | Migration records, cohorts, receipts, completion, rollback, liveness |
| `src/lib/audit-outcome.ts` | 55 | What the trail records vs what it should; coverage arithmetic |
| `tests/save-confirmed-test.cjs` | 57 | 12 tests |
| `tests/rollout-registry-test.cjs` | 58 | 41 tests |
| `tests/audit-outcome-test.cjs` | 55 | 16 tests |
| `scripts/test-core-regressions.mjs` | — | All three suites wired into the gate |

The fixtures are real shapes read from 181, not invented ones: the tenant
database names are the real `mcm_<epoch-ms>` form, `mcm_1789647117826` is the
real odd-one-out, the router inventory is the real 45 routers and 640 mutating
registrations, and the status codes in the audit tests are the ones nginx
actually logged against `/media/`.

`audit-outcome.ts` also states the ordering the backend patch must follow: the
`outcome` and `status_code` columns land on `company_audit_logs` **before** the
middleware starts recording denials, because a denial recorded without an
outcome column is indistinguishable from a success, which is worse than not
recording it.

## Gates

Each exit code measured on its own, with no pipe.

| Gate | Command | Exit |
|---|---|---|
| Core regressions | `npm run test:core` | **0** |
| TypeScript | `npx tsc -b` | **0** |
| Vite build | `npx vite build --outDir <writable> --emptyOutDir` | **0** |
| ESLint (files touched) | `npx eslint src/lib/{save-confirmed,save-confirmed-dnd,rollout-registry,audit-outcome}.ts` | **0** |

The gate now runs 11 suites: the 7 that were there, plus my 3, and reports
**78 node:test tests and 333 assertions**, all passing. 69 of those tests are new.

> **A note that belongs in rows 57 and 58 both.** The default `dist/` in this
> checkout is root-owned and a Vite build into it fails `EACCES`. That failure
> is easy to mistake for a build failure, and if the exit code is read through a
> pipe (`… | tail`) you read `tail`'s status instead of the build's and conclude
> the build passed. Both of those are the same bug as this document's subject: a
> verification that reads the wrong thing's answer. Every exit code above was
> captured with `cmd > log 2>&1; echo $?`.

---

# Deploy handover

**For a developer who was not in this conversation.**

## What is being handed over

Branch **`lane-f-foundations-20260920`**, pushed to `adnan`
(`github.com/bideptart/Unified`). Four frontend modules and three test files.
**Status: CLAIMED / TESTED. Not CONFIRMED — an auditor has not retested it.**

## What is safe about it

- **Nothing on `104.194.8.181` was written.** Every backend finding in this
  document came from reads: `grep`, `ls`, `pm2 list`, `mysql` `SELECT`s and
  `information_schema`.
- **No backend patch is included.** Row 55's defect is diagnosed and its
  decision logic is built and tested, but `dist/middlewares/AuditTrail.js` on
  181 is untouched and no patch script was added. There are already five scripts
  in `backend-patches/fs-xml-api/` that apply on sight; this change does not add
  a sixth.
- **No database migration is included.** The two columns `audit-outcome.ts`
  names are a recommendation, not a script.
- The only frontend behaviour change is internal: `saveConfirmedDnd` was
  rewritten onto a shared helper. Its inputs, its return value and both of its
  error messages are byte-identical, and the pre-existing 9-test DND suite
  passes unchanged.

## To build it

```bash
git fetch adnan lane-f-foundations-20260920
git checkout lane-f-foundations-20260920

# This worktree has no node_modules of its own. The convention in the other
# agent worktrees is a symlink to the main checkout; that is what is in place:
#   node_modules -> /home/ucaas/mycountrymobile-web/node_modules
# It is gitignored. A fresh clone needs its own `npm install`.

npm run test:core            ; echo "core=$?"
npx tsc -b                   ; echo "tsc=$?"
npx vite build --outDir /tmp/lanef-dist --emptyOutDir ; echo "vite=$?"
```

Do **not** build into the default `dist/` — it is root-owned and will fail
`EACCES`. Do not read any of those exit codes through a pipe.

## To deploy it (only with the owner's explicit approval)

This is a frontend-only change, so it follows the ordinary path in
`docs/DEPLOYMENT-PROCEDURE.md`. There is no backend step, no service restart and
no database step.

```bash
bash scripts/deploy-frontend.sh              # REPORT ONLY - changes nothing
sudo bash scripts/deploy-frontend.sh --apply # actually publishes
```

The script refuses to build from a checkout behind `origin/main`, so this branch
has to be merged first - it will not publish from the branch as it stands. It
also records the live `index.html` hash at preflight and refuses if it moved,
which is real protection against two people publishing at once. It prints the
rollback command as its last line; keep that line.

**Before you deploy, read the last section of `docs/RELEASE-LOG.md`.** `main` is
ahead of what is serving, and a deploy from `main` will also ship the sign-up
changes that are sitting there. That is the owner's lane and it is a change to
the money path. It must be planned, not discovered on deploy day.

**After you deploy, prove it, and write the row.** The live entry bundle today
is `assets/index-FL5x-dF2.js`, which is *not* what the release log's newest row
says — so the log has already missed at least one deploy. Fetch
`https://unified.mycountrymobile.com/`, read the new `assets/index-*.js` name,
and put it in the log with the commit, the time and who approved it.

## What to do next, in the order I would do it

1. **Give every service a `/__version` route.** Small, and it retires the
   mtime-and-grep ritual this whole document had to perform by hand.
2. **Add the two audit columns**, then change the status filter in
   `AuditTrail.js` — in that order. The one-line change is
   `statusCode >= 300` → the decision in `intendedAuditDecision()`. It must be a
   `--check`-by-default dist patch with a marker, an md5, a backup taken in the
   same command, `node --check` before reload, a second run that prints
   `ALREADY APPLIED` unchanged, and the `src/` twin updated on 215 at
   `/home/ucaas/UCAAS/mcm-repos/default-api`.
3. **Mount the audit trail on `authRoute` and `callQueueRoute`** — sign-in and
   sign-out first.
4. **Build the migration receipt table and the `/__version` migration list**, then
   rehearse a full rollout-and-rollback on a canary of test tenants.

## What I did not do, and why

- Did not convert other screens onto `saveConfirmed`. Another builder is in
  several of those files today, and one builder per feature is the rule.
- Did not write a backend dist patch, per the section above.
- Did not touch anything in the owner's lane — AI, billing, plans, wallet,
  invoices, add-ons.
- Did not mark anything CONFIRMED. That is the auditor's word.

## For the auditor

The cheapest independent retests, each with its control:

| Claim | Retest | Control |
|---|---|---|
| The trail records 2xx only | Read the first lines of `res.on("finish")` in `dist/middlewares/AuditTrail.js` on 181 | The same file contains `MEDIA_RULES` |
| `recordings.play` has never recorded | `SELECT COUNT(*) FROM company_audit_logs WHERE action='recordings.play'` | `SELECT action, COUNT(*) … GROUP BY action` returns 22 other actions |
| 661 recording fetches returned 302 | `zgrep` `/recording/` in `/var/log/nginx/api_access.log*` for 15–19 Sep | The same grep finds 130 `200`s across all `/media/` |
| No tenant has migration tracking | `information_schema.tables WHERE table_name='SequelizeMeta'` → 1 schema | The same query for `call_history` → 83 schemas |
| `report_schedules` is in 25 of 83 | Group `information_schema.tables` by name across the 83 tenant schemas | `call_history` returns 83 in the same query |
| Retry has fired in production | `SELECT consumer_key, MAX(attempts) FROM domain_outbox_deliveries GROUP BY consumer_key` → 6 for `ai` and `campaign` | Same query shows 1 for `billing`, so the column is not simply constant |
| The release log is behind | Fetch the live site, read the `assets/index-*.js` name | The log records bundle names in that exact form |

Every one of those is a read. None of them changes anything.
