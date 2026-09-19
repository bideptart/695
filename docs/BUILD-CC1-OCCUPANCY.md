# CC-1 — occupancy counts campaign calls only

Built 19 September 2026. **Nothing is deployed.** Every script in this document
defaults to `--check`, a dry run that writes nothing.

Hosts named in every piece of evidence. `104.194.8.181` = **181**
(hostname `reliablesite`) — everything that runs. `134.119.214.215` = **215** —
all source. `142.93.121.121` is **RETIRED** and was not used.

Every absence claim below carries a control.

---

## 1. What the defect actually is

`src/lib/agent-day.ts` said it in its own header, and the header was right:

> *time on calls is the campaign call log's billsec, so it is exact for campaign
> calls and does not include queue or direct calls*

**The pure module is not the defect.** `summariseWindow` computes correctly from
the `CallRow[]` it is given, and `CallRow` is already `{start, seconds,
connected}` — it needs nothing. The defect is upstream, in whoever fills that
array.

Read from the **live** campaign-api bundle on 181,
`/var/www/prod/campaign-api/dist/src/index.js`, webpack module
`./src/repositories/AgentDayRepository.ts`:

```js
/* Campaign calls: the tenant call log, by the person who took them. */
const calls = new Map();
...
const CallLog = tenantDB.models.campaign_call_logs;
```

One source. `campaign_call_logs` holds campaign calls and nothing else, so an
agent on inbound queue calls all day gets an empty array.

### Proved live, on real people, before any change

`POST /api/v1/campaign/queue/agent-day/summary` on 181, company **Unified
Testing** (`6c055b6c-b060-4708-9f48-b3a3a464b995`, db `mcm_1789455782231`),
18 September:

| Person | Ext | On duty | **on_call_s today** | **Occupancy today** | Real talk time | Occupancy it should read |
|---|---|---|---|---|---|---|
| hanuman bishnoi | 1000 | 6 h 30 m | **0** | **0 %** | 1,052 s direct + 1,251 s queue | ≈ 9.8 % |
| Shyam Chauhan | 3640 | 4 h 50 m | **0** | **0 %** | 403 s direct + 678 s queue | ≈ 6.2 % |
| kamran ansari | 9717 | 1 h 48 m | **0** | **0 %** | 347 s direct, no queue calls | ≈ 5.4 % |

Three people, on duty between two and six and a half hours, every one of them
reading **0 % occupancy** while the call log shows real answered calls. That is
the headline, and it is not an estimate — it is a live read of the deployed
endpoint.

---

## 2. The four questions, answered before anything was written

### 2.1 Where does the `CallRow` array come from?

`AgentDayRepository.loadInner()` in the live bundle. Sources, in order:

| What | From | Store |
|---|---|---|
| duty intervals | `agent_status_history` | Mongo, **main** db `mycountrymobile_db` |
| calls | `campaign_call_logs` | Mongo, **tenant** db `mcm_<id>` |
| wrap-up | `campaign_preview_events` | Mongo, main db |
| the cache | `agent_day_rollups` | Mongo, main db — **see §5** |

### 2.2 Do queue and direct calls have a call log?

**Yes — and it is structurally the same, but in a different engine.**

`call_history`, one table per tenant, in **MySQL** on 181 (`mycountrymobile_db`
holds `companies.db_name`; 62 tenant schemas carry the table). Written by
`/opt/cdr-ingest.py` from the FreeSWITCH CDR files. Columns that matter:
`extension`, `start_stamp`, `billsec`, `waitsec`, `bridge_uuid`, `forward_type`
(`QUEUE`, `CAMPAIGN`, `EXTENSION`, `DEPARTMENT`, `IVR`, `CONFERENCE`, …),
`direction`, `is_deleted`, `xml_cdr_uuid`, `b_leg_uuid`, `sipcall_id`.

One tenant's answered inbound traffic, 15–19 Sep, showing that queue calls are
really there with real billsec:

```
forward_type  direction   calls  billsec
QUEUE         Inbound        96     5059
CAMPAIGN      Outbound       74     6031
(null)        Outbound      367    10079
DEPARTMENT    Inbound        53     2130
```

**The structural difference that changes the size:** campaign-api is
mongoose-only. `grep -c "mysql2\|sequelize\|knex"` on the live bundle = **0**
(control: `mongoose` is found in the same file). So campaign-api cannot read
`call_history` itself without being given MySQL credentials it does not have.
That is why this is three patches, not one.

### 2.3 Is wrap-up recoverable for queue agents? — **No. Not anywhere.**

This is the honest answer and it is load-bearing, so every part carries a
control.

| Candidate source | Result | Control that makes the zero mean something |
|---|---|---|
| `agent_status_history` carrying a wrap state | **No.** Three statuses exist and only three: Available 529, Logged Out 432, On Break 203 (since 15 Sep) | The same aggregation returns all three known values, so it can see what is there |
| the queue picker writing one | **No.** `/opt/queue-agent-service/queue_agent_service.py` *derives* `WRAPPING_UP` live from `last_bridge_end` + the queue's wrap seconds (line 1016); `record_status_change` is called only on a **status** change | The same file's `BREAK_STATUSES`/`duty_state` greps return hits, so the search works |
| `call_history.wrap_up_start_time` / `wrap_up_end_time` | **The columns exist and nothing writes them.** Set on **0** of 14,867 rows since 1 Sep | The same scan counted all 14,867 rows and `billsec` is populated throughout; `members` is likewise 0 |
| `call_notes_with_dispositions.wrap_up_start_time` (tenant Mongo) | **0** of 308 documents across 62 tenant databases | 90 of those 308 are `source: "QUEUE"`, so the filter demonstrably matches queue rows |
| tenant Mongo `call_histories` | Empty everywhere — a vestigial collection, **0** documents across all 62 | The same loop found the 308 disposition documents |

So wrap-up for a queue agent stays **0**, and the `≈` on the screen stays, with
its reason corrected to say why. Deriving it from the queue's *configured* wrap
seconds would be a guess dressed as a measurement, which this project's own CDR
loader already refuses to do in an identical situation (*"a missing measurement
must not become a wrong one"*).

**Recording it is a separate item** and it is a write on the call path: either
the picker writes a history row when somebody enters and leaves wrap-up, or the
queue stamps the wrap window onto `call_history` (the two dead columns are
already sitting there for it). Not built here.

### 2.4 Does anything already compute this correctly? — **Partly, and that matters**

`tenant-api` already has `POST /api/v1/report/agents`
(`dist/repositories/CallListRepository.js:1589`) which reads `call_history` and
returns `time_on_calls` per extension. The frontend already uses it — it is what
fills *Handled / Incoming / Outgoing / Time on calls* on Performance › Agents
(`src/pages/performance/agent-rows.ts:128`) and the Agent Summary report
(`builders.ts:295`).

**So the same screen already shows two numbers from two different sources**, and
only the occupancy half is campaign-only. That is worth knowing before building:
it means the data path is proven, and it means the fix should agree with the
reader that already exists (it does — same `is_deleted`, same `direction`, same
"answered means a `bridge_uuid`").

It also means `report/agents` is wrong in a *second* way that the same root fix
repairs — see §3.3. Its `FIND_IN_SET(extension, members)` clause can never match:
`members` is populated on **0** of 14,867 rows since 1 Sep (control: the same
scan counted all 14,867).

---

## 3. The fix — three parts, in order

### 3.1 Part 1 — tenant-api: a reader for queue and direct talk time

`backend-patches/tenant-api/patch_agent_call_seconds.py`
· `apply-agent-call-seconds.sh` · `rollback-agent-call-seconds.sh`
· TS twin `backend-patches/tenant-api/src/controllers/AgentCallSecondsController.ts`

Adds `POST /api/v1/internal/agent-call-seconds`, behind `PrivateCallAuth` — the
same gate as the endpoint immediately above it in the router. **Read-only: one
SELECT, no writes, no schema change.**

Why an endpoint rather than giving campaign-api a MySQL pool: campaign-api
already talks to tenant-api over localhost with a shared secret
(`LiveCallRepository.ts:493` → `internal/live-call-today-summary`, in production
today). Reusing that channel adds no credentials to a second service and keeps
MySQL knowledge where it already lives.

Four things the reader gets right, each measured on 181:

| # | Trap | Evidence | What the reader does |
|---|---|---|---|
| 1 | **Unmerged leg pairs double-count** | 111 pairs since 1 Sep are still two rows with `billsec` on both | Collapses on the merge key cdr-ingest itself uses, keeping the larger `billsec` — its own rule |
| 2 | **Campaign calls are in both stores** | 1,000 `campaign_call_logs` rows for 15–19 Sep, 974 with a matching `call_history` row. `forward_type` is **not** a safe discriminator: 698 CAMPAIGN but also 240 NULL, 32 QUEUE, 4 EXTENSION | Returns every call id; campaign-api drops what it already counted |
| 3 | **`billsec` is not talk time on a queue call** | The queue answers instantly for hold music. 16,387 s of queue `billsec` since 1 Sep contains 2,837 s of hold. One real call: `billsec` 17, `waitsec` 14, **talk 3**. Confirmed leg against leg — carrier leg `d524e47e` billsec 374 / waitsec 8, the agent's own leg `efb9fd15` billsec **366** | `billsec - waitsec`, and `started` is shifted by `waitsec` so the interval sits where the talking was |
| 4 | **`extension` is not always one of ours** | §3.3 | Restricted to the extensions the caller names, so a misattributed row counts for nobody — which is today's behaviour, not a regression |

Proven against live data, tenant `mcm_1789455782231`, 18 Sep — the reader's SQL
returns exactly the figures computed by hand from the raw rows:

```
extension  calls  seconds
3640           8      403      (744+206+102 = 1052 for 1000, 403 for 3640, 347 for 9717:
1000           9     1052       hand-summed from the per-row table before the query existed)
9717           3      347
7812           –        –      negative control: no calls, so no row
```

### 3.2 Part 2 — campaign-api: agent-day reads it

`backend-patches/campaign-api/patch_agent_day_queue_calls.py`
· `apply-agent-day-queue-calls.sh` · `rollback-agent-day-queue-calls.sh`
· source twin `backend-patches/campaign-api/src/repositories/AgentDayRepository.queue-calls.ts`

A **dist patch, not a rebuild.** campaign-api's checkout on 215
(`/home/ucaas/UCAAS/mcm-repos/campaign-api`) sits on `feat/outbound-dialer` with
**24 modified files** of another builder's in-flight dialler work; building from
it would ship their unfinished code to customers.

Five anchors, each asserted to appear **exactly once** in the compiled bytes:

1. the `workforceAdherence` require inside `AgentDayRepository` → add the
   `DirectTenantApiService` require (each webpack module has its own scope, so
   `LiveCallRepository`'s copy is not visible here);
2. `const calls = new Map();` → add `countedCallIds`;
3. the campaign call-row push → collect `sipcallID` / `callID`;
4. the campaign call-log `catch` → the new `call_history` read after it, before
   the preview-event read and before the sort every window slice depends on;
5. the stale header sentence in `./src/services/agentDay.ts` → the corrected one.

**The anchors survived a deploy underneath them, which is the point of writing
them this way.** The bundle was read at md5 `8caf03ed1c6e52226abac783735e7a1a`
(15 Sep 17:54, 1,722,910 bytes); at 13:50 on 19 Sep another builder shipped
CC-2/CC-3/CC-14 and it became `32a3b8a9c81556cfff21c287cb50cfe4` (1,746,060
bytes). Re-checked against the new bytes: **all five anchors still appear
exactly once**, the patch applies, the outer bundle and both inner webpack
modules parse, and a second run prints ALREADY APPLIED with an unchanged md5
(`b3638aed96c30ddef3a8bd8ba9a29397`). `node --check` on the bundle does **not**
parse the `eval()`'d module strings, so the apply script extracts and checks
those two modules separately.

Four things it gets right:

* **campaign-filtered reports stay campaign-only** — the block is skipped
  entirely when `campaign_id` is in the request;
* **no invented campaigns** — the new rows carry `campaign_id: ""`, and
  `figuresFor` already guards its per-campaign buckets with `c.campaign_id &&`;
* **never fatal** — a report missing queue time is today's behaviour; a report
  that 500s is worse than today. Every failure path warns and continues;
* **no change to the pure arithmetic.** The only edit to the twinned module is
  the header sentence, and the identical sentence is changed in
  `src/lib/agent-day.ts` in the same commit. The two copies stay identical.

### 3.3 Part 3 — cdr-ingest: stop the merge throwing away the queue agent

`backend-patches/cdr-ingest/patch_queue_agent_extension.py`
· `apply-queue-agent-extension.sh` · `rollback-queue-agent-extension.sh`
· replay test `queue_agent_extension_test.py`

**This is the part that actually makes the headline number right**, and it was
not visible from the repo.

`queue_fields()` in `/opt/cdr-ingest.py` gets the agent right and says so:

```python
# extension means "which of our people was on this call". On the
# caller's leg it was being filled with the caller's own number ...
# Only an agent who actually picked up belongs here.
"extension": cut(agent, 16),
```

That value survives on a **solo** row. It does not survive a merge.
`merge_fields()` ends with:

```python
extension = (user["caller_id_number"] or "").replace("_web", "") or None
```

which is right for a direct call and wrong for a queue call: the queue bridges
to the agent presenting the **caller's** id, so the merged row is filed against
the caller and the agent vanishes.

**Measured on 181, every tenant, 1–19 Sep, answered inbound calls:**

| forward_type | `extension` = the caller | `extension` = somebody else |
|---|---|---|
| **QUEUE** | **141 calls, 11,519 s** | 37 calls, 3,160 s |
| EXTENSION | 0 | 83 calls |

Control that the comparison does real work: the same query separates
`EXTENSION` rows into 80 "other" and 3 "dest", so it is not simply labelling
everything "caller".

Control that the fact is recoverable: **all 12** answered queue calls in
`mcm_1789455782231` on 18 Sep carry `agent_extension` **and** `cc_agent` in
their archived CDR XML, on **both** legs. The fact was never missing; the merge
discarded it.

The fix copies the preference order `campaign_merge_fields()` already uses one
function earlier, and only for a leg the ingest itself typed as `QUEUE`.

**Replayed against real archived CDR files, with its control** — `bash
apply-queue-agent-extension.sh --check` runs this and it is green today:

```
queue pairs checked          : 313
  newly attributed to the agent: 227
  still wrong                  : 0
non-queue pairs checked      : 3966   (control)
  changed by the patch         : 0   (must be 0)
PASS
```

That is the whole live archive — 19,800 processed CDR files on 181. **227 calls
move from the caller to the agent who actually took them; not one non-queue call
changes by a single field.**

The test **fails** if the fixture set contains no queue pairs, so a green run
over nothing is not possible. It also only pairs legs whose correlation is
**mutual**: an earlier draft paired transferred and re-queued legs that point
onward rather than back, merged two different calls, and then reported 76
failures that were not real. That is the Q-2 lesson in a different costume — the
first failing run was the test, not the thing under test, and the difference was
only visible by opening one of the CDR files and reading what it actually said.

---

## 4. What CANNOT be fixed forward, and needs an owner decision

**Part 3 is forward-looking only.** Rows already in `call_history` keep the
caller's number. On 18 Sep that is 12 calls and 2,027 talk seconds in one
tenant — the difference between ext 1000 reading **4.5 %** occupancy and **9.8 %**.

The repair already exists and is not mine:
`backend-patches/cdr-ingest/backfill_queue_attribution.py`, which already lists
`extension` in its `FIELDS` and already says it *"corrects … the agent on rows
that were left with the caller's number"*. Dry run by default.

The CDR archive on 181 holds **19,669** processed files back to **29 August**,
so the whole window is repairable.

> **DECISION NEEDED: run `backfill_queue_attribution.py --apply`?**
> It is a **write to live customer call history** — it changes the `extension`
> column on past rows to the agent the CDR names. No money, no routing, no
> recording is touched. Without it, occupancy for every day before the deploy
> stays roughly half right. I have not run it, not even as a dry run.

A second, smaller decision:

> **DECISION NEEDED: the frontend wording.**
> `src/lib/agent-day-rows.ts`, `builders.ts` and `agents-tab.tsx` now describe
> on-call time as covering queue, direct and campaign calls, and pin the `≈` on
> wrap-up. That is true only **after** the backend patches ship. Per the owner's
> 19 Sep decision on the stale `catalog.ts:155` label, a frontend deploy is not
> free — `main` is 13 commits ahead of live and would ship the sign-up rewrite
> as a side effect. **These three text changes are committed and must not be
> deployed before parts 1 and 2**, and are best folded into the next planned
> frontend release alongside the label already recorded as owed.

---

## 5. The rollup cache — a deploy step, not an afterthought

`AgentDayRepository` writes one `agent_day_rollups` document per person per
**closed** day (closed = 25 h past midnight in the company's zone) and reads it
back instead of recomputing. Those documents were written by the old code.
**After the patches, a closed day still answers from the cache**, so a
supervisor looking at last week would see the old near-zero occupancy and
conclude the deploy did nothing.

`backend-patches/campaign-api/clear-agent-day-rollups.sh` (default `--check`)
drops them. There were 72 documents when this was written, the oldest dated
2026-09-11.

It **refuses** to delete a rollup older than the `agent_status_history`
retention window. That history has a TTL index of `STATUS_HISTORY_DAYS = 90`
(`queue_agent_service.py:323,334`); past that, the rollup is the *only* record
of the day and deleting it would destroy data rather than invalidate a cache.
The script says how many it kept and why.

---

## 6. The verification, and its controls

`backend-patches/campaign-api/tests/verify-cc1-occupancy.sh`
→ `verify_cc1_occupancy.py`. Reads only. Run it **twice**: before the deploy
with `--before`, after with `--expect`.

### Every middleware and validator in front of the thing under test, named

This is the Q-2 lesson: that test posted bodies without a field a validator
required, so the requests died at validation and never reached the gate — a 422
read as a 403. So each gate is provoked on its own and the expected code is
stated, **and these five already pass on 181 today**:

| Gate | Where | Provoked by | Expected |
|---|---|---|---|
| `AuthMiddleware` | default-api `routers/callQueueRoute.js:44` | — (this test bypasses the gateway, as the gateway does) | — |
| `Auth` (headers) | campaign-api `src/middleware/Auth.ts` | no headers | **401** ✓ |
| route table | `src/routes/api.ts:180` | an invented route | **404** ✓ |
| `Validator(agentDayValidation,'body')` | `src/routes/api.ts:180` | `date_from` as an array | **422** ✓ |
| — the same validator | | an **empty** body | **200** ✓ (every field is optional and unknown keys pass, so a 422 here would mean something else moved) |
| `RequirePermission('reports.agents.view')` | `src/routes/api.ts:180` | an unknown role | **200** narrowed, or 403 ✓ |

### The control is arithmetic

**POSITIVE** — expected on-call seconds are computed inside the test from the
raw rows (`call_history` + the tenant's `campaign_call_logs`), with no help from
the code under test, and the reported figure must match **exactly**. Assertions
are on named keys, never on a status code.

**NEGATIVE** — an agent on duty that day with **no calls at all** must report
`on_call_s == 0` and an `on_duty_s` identical to the pre-deploy recording. If
nobody in the subject company qualifies the test **borrows a quiet company** so
the control still runs; if no such person exists anywhere it **fails** rather
than passing without having run.

**VACUOUS-PASS GUARDS** — the test fails if the chosen day has no answered queue
calls, no duty history, no `data.rows` array, or if a `agent_day_rollups`
document exists for the day (because then it would be measuring the cache).

### It already fails, correctly, before the deploy

Run against 181 on 19 Sep, company `6c055b6c…`, date 2026-09-18:

```
[1] all five gate checks          ok
[2] no rollup for this day        ok
[3] arithmetic: 1000→1052  3640→403  9717→347
    note 12 answered queue calls (2027s) filed against somebody who is not one of
         this company's people; 12 of them name a real agent in the CDR archive
[5] POSITIVE  FAIL  ext 1000 on_call_s 0 != 1052        <- the defect, seen by the test
              FAIL  ext 3640 on_call_s 0 != 403
              FAIL  ext 9717 on_call_s 0 != 347
[6] NEGATIVE  ok    ext 1000 (mcm_1785763754765, took nothing) on_call_s 0, on_duty_s 2005
```

**A verification that passes both before and after proves nothing.** This one
fails before, on exactly the three numbers the patch is supposed to move, and
its negative control passes in both states.

---

## 7. The rollback, and how each one proves its own undo

| Part | Rollback | What it proves before restoring |
|---|---|---|
| 1 tenant-api | `rollback-agent-call-seconds.sh` | the backup has the marker **0** times, still has the `live-call-today-summary` route **1** time, and `node --check`s. After `--reload`: the new route **404**s and the one beside it still **401**s |
| 2 campaign-api | `rollback-agent-day-queue-calls.sh` | the backup has the marker 0 times, still has `queue/agent-day/summary` and the campaign call-log read, and parses. Refuses to substitute another patch's `.bak-*` |
| 3 cdr-ingest | `rollback-queue-agent-extension.sh` | the backup has the marker 0 times, still has `queue_fields` and `merge_fields`, and compiles. Then one parse-only run to prove the loader still works |

Rolling back part 3 leaves the rows written while it was live carrying the
**corrected** agent — a better value than they would otherwise have had, so
nothing needs undoing in the database.

Rolling back part 2 leaves part 1 in place harmlessly: nothing calls it.

---

## 8. Deploy order (when the owner approves — **not yet**)

Every script defaults to `--check`. Board **P0-21** exists because two scripts
in this repo had opposite defaults and the lead deployed to the live call path
expecting a dry run; all six new scripts here default to doing nothing.

```
0.  bash backend-patches/campaign-api/tests/verify-cc1-occupancy.sh \
        --date <a day with queue traffic> --before /tmp/cc1-before.json
        # MUST fail check [5]. If it passes, stop - it is not seeing the defect.

1.  bash backend-patches/tenant-api/apply-agent-call-seconds.sh            # --check
    bash backend-patches/tenant-api/apply-agent-call-seconds.sh --apply --reload

2.  bash backend-patches/campaign-api/apply-agent-day-queue-calls.sh       # --check
    bash backend-patches/campaign-api/apply-agent-day-queue-calls.sh --apply --reload

3.  bash backend-patches/cdr-ingest/apply-queue-agent-extension.sh         # --check
    bash backend-patches/cdr-ingest/apply-queue-agent-extension.sh --apply

4.  bash backend-patches/campaign-api/clear-agent-day-rollups.sh           # --check
    bash backend-patches/campaign-api/clear-agent-day-rollups.sh --apply

5.  bash backend-patches/campaign-api/tests/verify-cc1-occupancy.sh \
        --date <the same day> --expect /tmp/cc1-before.json
        # MUST pass, with BOTH controls having run.

6.  (owner decision) backfill_queue_attribution.py --apply, for history
```

Steps 1 and 2 are independent of 3: deploying 1 and 2 alone already adds direct
and campaign call time and is safe — it simply leaves answered queue calls
attributed to nobody, which is today's behaviour.

---

## 9. What this does NOT fix, said plainly

| | |
|---|---|
| **Wrap-up for queue agents** | Still 0, because nothing on this platform records it (§2.3). Occupancy therefore still reads a little low for a queue agent, and the `≈` stays with its reason corrected. A separate item, and it is a write on the call path |
| **History before the deploy** | Answered queue calls keep the caller's number until the backfill is approved (§4) |
| **`report/agents`' own queue blindness** | Its `FIND_IN_SET(extension, members)` clause can never match — `members` is written on 0 of 14,867 rows. Part 3 repairs its `extension` matching, which is the clause that does work, but the report has not been retested and is not claimed fixed |
| **Duty for non-queue agents** | Board CC-8/N8. Somebody who only takes direct calls still has no duty row, so no agent-day row at all. Unchanged here |
| **P0-16** | The live campaign-api bundle (15 Sep) is ahead of every branch that carries agent-day source — the newest is `feat/agent-reservation` (13 Sep). The source twin names that branch as its target. This patch does not close P0-16 |

---

## 10. Files

| Path | What |
|---|---|
| `backend-patches/tenant-api/patch_agent_call_seconds.py` | part 1 patcher |
| `backend-patches/tenant-api/apply-agent-call-seconds.sh` | part 1 deploy (default `--check`) |
| `backend-patches/tenant-api/rollback-agent-call-seconds.sh` | part 1 undo |
| `backend-patches/tenant-api/src/controllers/AgentCallSecondsController.ts` | part 1 TypeScript twin |
| `backend-patches/campaign-api/patch_agent_day_queue_calls.py` | part 2 patcher |
| `backend-patches/campaign-api/apply-agent-day-queue-calls.sh` | part 2 deploy (default `--check`) |
| `backend-patches/campaign-api/rollback-agent-day-queue-calls.sh` | part 2 undo |
| `backend-patches/campaign-api/src/repositories/AgentDayRepository.queue-calls.ts` | part 2 source twin |
| `backend-patches/cdr-ingest/patch_queue_agent_extension.py` | part 3 patcher |
| `backend-patches/cdr-ingest/apply-queue-agent-extension.sh` | part 3 deploy (default `--check`) |
| `backend-patches/cdr-ingest/rollback-queue-agent-extension.sh` | part 3 undo |
| `backend-patches/cdr-ingest/queue_agent_extension_test.py` | part 3 CDR replay test with its control |
| `backend-patches/campaign-api/clear_agent_day_rollups.py` + `.sh` | the cache step |
| `backend-patches/campaign-api/tests/verify_cc1_occupancy.py` + `.sh` | the verification |
| `src/lib/agent-day.ts` | the pure module's header sentence, matched to campaign-api's |
| `src/lib/agent-day-rows.ts`, `src/pages/performance/reports/builders.ts`, `src/pages/performance/agents-tab.tsx` | the screen text — **hold for the next planned frontend release** (§4) |
