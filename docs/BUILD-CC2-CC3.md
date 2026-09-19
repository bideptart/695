# CC-2 and CC-3 — build record

19 September 2026. Full-Stack Engineer, second workstream.
**Nothing is deployed.** Everything below is prepared and tested; the owner
approves deployment per item and per occasion.

Hosts named in every piece of evidence. **181** = `104.194.8.181`, hostname
`reliablesite`, everything that runs. **215** = `134.119.214.215`, source.
`142.93.121.121` is retired and was not touched.

Every absence claim carries a control — the same search finding something known
to be present, in the same file, in the same run.

**Status of both items: `TESTED`, never `CONFIRMED`.** A builder does not promote
their own row.

---

## Summary for the owner

| | |
|---|---|
| **CC-2 Disposition Logs** | The defect is **real and still there**. A routed screen calls two endpoints that nothing answers. Ready to deploy. |
| **CC-3 queue wrap-up read** | The defect is real, but **its stated reason was wrong**. "No read route exists anywhere" is not true — one is live. It just cannot answer the question. Ready to deploy. |
| **A third defect found on the way** | Performance › Reports › **Script Answers** calls a dead endpoint for exactly the same reason. One line fixes it. **Not fixed here** — needs your go-ahead. |
| **Needs a decision** | Two frontend labels go stale the moment this deploys, and the frontend deploy is not a free action right now. See "What needs an owner decision". |

---

# CC-2 — Disposition Logs

## Does the defect still exist? Yes.

The screen is routed and reachable: `src/router/index.tsx:1890` renders
`src/pages/auto-dialer/disposition-logs/index.tsx`, which calls
`getDispositionLogsSummary` and `getDispositionLogSingleSummary`
(`src/services/api/index.tsx:2712,2719`) at
`/api/campaign/disposition/general-summary` and `/general-single-summary`
(`src/services/api/routes.tsx:1468-1475`).

Read from **181**, 19 Sep, `/var/www/prod/default-api/dist/routers/campaignRoute.js`
(md5 `c9c898b8a52e22098e52e99c53c200ba`):

| Route | State in the live gateway |
|---|---|
| `/disposition/upsert` | **live** |
| `/disposition/list` | **live** — this is the control |
| `/disposition/delete` | **live** |
| `/disposition/general-summary` | commented out |
| `/disposition/general-single-summary` | commented out |

And in the live campaign-api bundle on 181
(`/var/www/prod/campaign-api/dist/src/index.js`, md5 `8caf03ed1c6e52226abac783735e7a1a`):

```
1 disposition/upsert     1 disposition/list     1 disposition/delete
0 disposition/general-summary                   0 disposition/general-single-summary
CONTROL zzznotamarker: 0
```

`disposition/list` found by the same search is the control. The two summaries are
genuinely absent from both tiers. **The screen cannot work.**

## The brief said "restore the commented-out lines". That would break the API.

This is the most important finding in the item, and it changes the cost.

The commented lines name their controllers:

```js
// campaignRoute.post("/disposition/general-summary", auth, catchErrors(campaign.dispositionSummaryGeneral));
// campaignRoute.post("/disposition/general-single-summary", validate(dispositionSingleSummaryValidation), auth, catchErrors(campaign.dispositionSingleSummary));
```

Those controllers **no longer exist**. On 181,
`dist/controllers/Campaign/campaignController.js` (md5 `04c6b8fb5999…`):

| Method | Hits |
|---|---|
| `dispositionSummaryGeneral` | **0** |
| `dispositionSingleSummary` | **0** |
| `dispositionSummary` | **0** |
| `getDispositionList` | **0** |
| `dispositionList` | **1**  ← control |
| `dispositionUpsert` | **1**  ← control |

Uncommenting those two lines hands Express `undefined` as a route handler.
**default-api would fail to start.** Not a slow endpoint — a dead process.

### Why they were commented out

Not because they were slow or wrong. They are part of a **~50-line block that is
the previous generation of the entire router** — old idiom (`auth` +
`validate(...)`), old controller names. `disposition/list`, `lead/list`,
`group/list`, `dnc/list`, `call-script/list` are all commented out in that same
block, and several of them are **live** in their new idiom thirty lines higher.
The block is a fossil of a migration from default-api-owned logic to
campaign-api passthroughs, left in place as a record.

So the classification in the audit — "**Regression**, the specification is the
comment" — is half right. It **is** a regression: the screen used to be served.
But the comment is a specification of an implementation that was deleted, not of
an endpoint that was switched off. The specification that survives intact is the
**screen**, which names every field it needs.

**Consequence: this was cheaper than a green-field build, but not "uncomment three
lines". It is a small build against a precise, already-written contract.**

## The fix

Three new reads in campaign-api, and the gateway lines that reach them.
Marker `mcm:disposition-reads:v1`.

| Route (public) | Reads | Returns |
|---|---|---|
| `POST /api/campaign/disposition/general-summary` | tenant `Disposition` (the code catalogue) + tenant `campaign_number` (counts) | one row per code: `dispositionName`, `dispositionId`, `count`, `agentDisposition` |
| `POST /api/campaign/disposition/general-single-summary` | tenant `campaign_number` | `{rows, totalItems, totalPages, currentPage, limit}` |

The field names come from the screen, not from the database:

| Screen column | Stored as | Returned as |
|---|---|---|
| Call Status | `requestStatus` | **`callStatus`** |
| Attempt(s) | `totalCallAttempts` | **`totalAttempts`** |

Renamed in the reply, never in the database. Nothing is written by either route.

Decisions taken, and why:

- **A code nobody has used comes back with `count: 0`.** The same call feeds both
  the card grid and the filter dropdown, and a dropdown that only lists codes
  already in use is useless for filtering.
- **A code with leads but no catalogue row** (the admin deleted it afterwards) is
  still counted, with `dispositionId: null`. Otherwise the cards do not add up to
  the leads that exist.
- **Case variants fold together.** A lead labelled before a rename must not appear
  as a second code.
- **No colour is invented.** The screen reads
  `disposition.agentDisposition.colorCode`. The live catalogue schema has
  `colorCode` **commented out** — it stores none. The reply spreads whatever is
  stored, so a colour would flow through if one ever appears; today there is none
  and the card uses its own default. Inventing one would have made the screen
  look finished and lie about where the colour came from.

## Rollback

```bash
bash backend-patches/campaign-api/disposition-reads/rollback_disposition_reads.sh --apply --reload
bash backend-patches/default-api/disposition-reads/rollback_gateway_disposition_reads.sh --apply --reload
```

`--check` is the default on both. Each restores the newest
`.bak-dispositionreads-*` written in the same operation as the patch, and
**proves the undo**: restored md5 must equal the backup's md5, the marker must be
gone, and a control string must still be found (so a zero proves something).
Both refuse if the backup is missing, if the backup also carries the marker, or
if the backup does not parse.

Proven on a copy of the live bundle:

```
rollback --apply : PROVEN — marker gone, control 'notes-disposition/save' x2, md5 == backup
md5 after        : 8caf03ed1c6e52226abac783735e7a1a   (bit-for-bit the live bundle)
rollback again   : "marker is NOT in the bundle … Nothing to do."
```

All four gateway files likewise returned bit-for-bit to their live md5s.

---

# CC-3 — Queue wrap-up codes

## Does the defect still exist? Yes — but not for the reason given.

> The brief: *"A save route exists; **no read route exists anywhere**."*

**That is not true, and the control proves it.** On 181,
`/var/www/prod/default-api/dist/routers/callQueueRoute.js` (md5 `9cfae47f4c56…`):

```
57: callQueueRoute.post("/notes-disposition/save", AuthMiddleware, catchErrors(callQueue.saveCallNotesDisposition));
58: callQueueRoute.post("/notes/list",             AuthMiddleware, catchErrors(callQueue.listCallNotesDisposition));
```

Line 58 is a read, it is live, and it reaches campaign-api's `notes/list`
(1 hit in the live bundle; control `zzznotamarker` = 0), which runs
`CallNotesWithDispositionRepository.callNoteList`.

**So the defect is real but narrower and more specific.** Reading the live
implementation out of the bundle:

```js
const phone = requestData?.phone ?? "all";
...
match.contactPhone = phone;
```

and its Joi validator, `notesListValidation`, has **`phone: Joi.string().required()`**.

So the only read that exists:

- **requires an exact contact phone number** — omit it and Joi refuses with a 422
  before the handler runs; and if it ever ran without one it would match the
  literal string `"all"` and return nothing;
- has **no queue filter**, **no date range on the match**, **no aggregate**;
- filters `search` on a field called `name` that the collection does not have.

**An admin genuinely cannot get a queue's wrap-up codes back.** They can retrieve
one customer's notes if they already know that customer's phone number. That is
not the same thing, and "Wrap-up by Queue" cannot be built on it.

This matters beyond wording: it makes the fix **cheaper and lower-risk**, because
the storage, the save, the gateway pattern and the tenant model are all proven in
production already. Nothing new is written, and the existing `notes/list` is left
completely alone.

## What the save actually writes — proven, not inferred

The brief said: *confirm the storage shape from what the save actually writes.*
Reading live Mongo was refused by this environment's policy, so the shape was
established from the running code plus a decisive offline test.

**1. What the browser sends** (`src/hooks/use-disposition-save.ts:216-242`, queue branch):

```js
disposition: { disposition: <code>, name: <agent full name>, extension, uuid: <agent uuid>, createdAt, _id: queueId }
serviceDetail: { name: <queue name>, type: 'QUEUE', uuid: queueId }
queueUuid: queueId,  source: 'QUEUE',  wrap_time_sec: <seconds>
```

**2. What the schema does to it.** `CallNotesWithDispositionModel` declares
`disposition` as `AgentDispositionSchema`, whose fields are
`_id, disposition, fullName, extension, user_uuid, createdAt`.

Run through mongoose 8.24.4's own update cast — **with a control that makes the
test meaningful**: a deliberately impossible ObjectId must throw, and it does:

```
CONTROL  contactId: "definitely-not-an-objectid"  -> THREW CastError   (casting is genuinely running)
disposition {disposition,name,extension,uuid,createdAt,_id}
                                                  -> KEPT {_id, disposition, extension, createdAt}
```

**`name` and `uuid` are silently dropped on write.** The browser's key names do
not match the schema's. **Who chose a wrap-up code is not stored** — only their
extension survives.

*(An earlier version of this test reported that nothing was dropped. That result
was an artefact: `Query.cast()` was not mutating what the harness then read, so
strict-true and strict-false gave identical output. Recorded because it is the
same failure mode as the Q-2 run — a test that never reaches the thing it tests.
The control above is what caught it.)*

**3. What the queue id is.** `queueUuid` is declared `Schema.Types.ObjectId`, and
a UUID-shaped string would throw a CastError and fail the whole save. It does not,
because the queue id is a **24-character Mongo `_id`**: the live dialplan on 181,
`/opt/fs-xml-api-1.2.5/dialplan_service.py:5968`, sets

```python
queue_uuid = str(record.get("_id"))
...  "sip_h_X-ForwardValue=%s" % queue_uuid
```

and the browser takes it from that header. So `queueUuid` stores an **ObjectId**
while `serviceDetail.uuid` — typed `Object`, therefore never cast — stores the
**same id as a plain string**. The read matches **both**, because which one a row
carries depends on what the browser sent.

**4. Wrap-up durations are not recorded for queue calls.** The queue payload sends
`wrap_time_sec` and does **not** send `wrap_up_start` / `wrap_up_end`; the
repository writes `wrap_up_start_time: requestData?.wrap_up_start || null`. So
both timestamps are null on every QUEUE row. The new read reports an average only
where both are actually present, returns **`null` rather than `0`** when they are
not — a zero would read as "instant wrap-up" — and says so in a `caveats` list in
the reply.

## The fix

| Route (public) | Reads | Returns |
|---|---|---|
| `POST /api/call-queue/notes-disposition/summary` | tenant `call_notes_with_disposition` where `source: 'QUEUE'`, names from main `queues` | per queue: `total`, then per code `count`, `last_at`, `avg_wrap_seconds`, `by_extension[]` |

Accepts an optional `queueUuid` (or a list), and an optional `from`/`to`.
Scoped to the caller's company. Nothing is written. `notes/list` is untouched.

The reply carries its own honesty, so a report built on it cannot overclaim:

- *"Agents are identified by extension only…"* — always.
- *"No wrap-up durations: the queue save sends wrap_time_sec, not
  wrap_up_start/wrap_up_end…"* — when nothing was timed.
- a truncation notice past 500 queue/code/agent combinations.

## Rollback

The same two scripts as CC-2; this route is in the same marker. If CC-3 is to be
rolled back without CC-2, roll back `routers/callQueueRoute.js` and
`controllers/CallQueue/CallQueueControllerNew.js` only — the campaign-api handler
then simply goes uncalled, which is inert.

---

# Verification

## What has been run, and what it proves

| Check | Result |
|---|---|
| `node --check` on the new module, standalone | PASS |
| `node --check` on the patched bundle, before any write | PASS (the patcher refuses to write otherwise) |
| `node --check` on all four patched gateway files | PASS |
| campaign-api patch: run 1 `--apply` | APPLIED, `8caf03ed…` → `32a3b8a9c81556cfff21c287cb50cfe4` |
| campaign-api patch: run 2 `--apply` | **ALREADY APPLIED, md5 unchanged** |
| campaign-api patch: run 3, no flag | **ALREADY APPLIED, md5 unchanged** |
| gateway patch: run 2 `--apply` | **ALREADY APPLIED in all four, md5s unchanged** |
| campaign-api rollback | PROVEN — marker gone, control found, md5 back to `8caf03ed…` |
| gateway rollback | PROVEN — all four bit-for-bit back to their live md5s |
| `tests/disposition-reads.test.cjs` | **47 assertions, all passed** |
| `tests/gateway-routes.test.cjs`, patched tree | **15 assertions, all passed** |
| `tests/gateway-routes.test.cjs`, **unpatched** tree | **3 controls PASS, 10 assertions FAIL** |

That last row is the one that matters. A test that passes on the patched tree
proves nothing unless it fails on the unpatched one. It does, and the three
controls pass in both runs, so the failures are the patch's absence and not the
harness.

## Every validator and middleware in front of what is tested

The Q-2 run reported three failures that were not real, because the test omitted
a field a validator required and the requests died before reaching the gate. So:

| Route | Middleware in front, in order |
|---|---|
| `/api/campaign/disposition/list` **(control)** | `AuthMiddleware` → campaign-api `Auth` → Joi `DispositionPaginationSchema` |
| `/api/campaign/disposition/general-summary` | `AuthMiddleware`, `RequirePermission("campaign.action.summary", {mode:"report"})` → campaign-api `Auth` → **no Joi** |
| `/api/campaign/disposition/general-single-summary` | same |
| `/api/call-queue/notes/list` **(control)** | `AuthMiddleware` → campaign-api `Auth` → Joi `notesListValidation`, which **requires `phone`** |
| `/api/call-queue/notes-disposition/summary` | `AuthMiddleware` → campaign-api `Auth` → **no Joi** |

The three new routes carry **no Joi schema** on purpose: each handler validates
its own body and answers 422 itself. So a 422 from them is always the handler's
refusal and never a validator's — and every refusal check asserts the handler's
**own message text**, not just the status code.

`RequirePermission` runs in shadow mode (`{mode:"report"}`) on this bundle, the
same as every other campaign route, so it reports and never refuses.

## The live verification, still to run

`backend-patches/campaign-api/disposition-reads/verify-live.sh`, after deployment,
with a real token. Read-only. Controls first:

1. **Control** — `disposition/list` answers 200. If it does not, the script stops:
   the token, the host or the gateway is the problem, not the patch.
2. CC-2 — `general-summary` answers 200 **and** every row carries the four keys
   the screen reads.
3. CC-2 — `general-single-summary` returns the TableManager envelope **and** rows
   carrying `callStatus` and `totalAttempts`.
4. CC-2 refusal **by shape** — no code named → 422 *"Name the disposition to list."*
5. **Control** — `notes/list` **without** `phone` → 422 from its Joi validator;
   **with** `phone` → 200. This is in the script deliberately: it is the exact
   trap that produced three false failures on 19 Sep.
6. CC-3 — `notes-disposition/summary` answers 200 with `queues`/`totals`/`caveats`,
   and the reply admits the agent's name is not stored.
7. CC-3 refusal **by shape** — a bad queue id → 422 *"A queue id must be a
   24-character queue id."*
8. **CC-3's required control** — narrowing to one queue returns **only** that
   queue; no other queue's figures leak in.

A SKIP is printed as a SKIP and is not a pass.

**Still owed, and not claimable from a terminal:** a real agent ends a real queue
call, types a wrap-up code, and a supervisor reads it back for that queue and not
for another. Until somebody does that with a phone, CC-3 is TESTED, not CONFIRMED.

---

# How it ships

```bash
# on 181, after the owner approves
cd /path/to/mycountrymobile-web/backend-patches/campaign-api/disposition-reads
./deploy.sh                    # dry run — the DEFAULT, writes nothing
./deploy.sh --apply            # writes both halves, restarts nothing
./deploy.sh --apply --reload   # then restarts campaign-api and default-api
```

`--check` is the default on every script here. `--apply` and `--reload` are
separate. Board **P0-21** exists because two scripts in this repository had
opposite defaults and a live call-path deploy happened when a dry run was
intended; nothing here repeats it.

Order matters and is enforced: **campaign-api first, default-api second.** A
gateway line pointing at a campaign-api route that does not exist yet answers 404
through the gateway; the reverse order is never briefly wrong.

After `--reload`, `deploy.sh` prints the file mtime against the process start time
for both services. **A patch on disk is not a patch in the running process** — the
process must be newer.

## Files

```
backend-patches/campaign-api/disposition-reads/
  dispositionReads.module.js     the module, readable; these are the bytes that ship
  patch_disposition_reads.py     --check is the default
  rollback_disposition_reads.sh  --check is the default; proves the undo
  deploy.sh                      both halves, safe order; --check default
  verify-live.sh                 live checks, every one with a control
  README.md  SOURCE-TWIN.md
  tests/disposition-reads.test.cjs

backend-patches/default-api/disposition-reads/
  patch_gateway_disposition_reads.py   --check is the default
  rollback_gateway_disposition_reads.sh
  README.md
  tests/gateway-routes.test.cjs
```

## Source twins

`SOURCE-TWIN.md` holds the exact twin instructions for both services.
**They have deliberately not been written into
`/home/ucaas/UCAAS/mcm-repos/campaign-api`.** That checkout carries another
builder's in-flight dialler work, and CC-1 occupancy is live in its
`agentDay`/`agent-day` files right now. One builder per file: this twin gets
folded in **with** that builder.

It is also not a straight copy — the checkout is *behind* what runs (no agent-day,
no workforce code, both live on 181). Reconciling it is board **P0-16**, and this
twin should ride along with that job rather than pretend it is done.

**While it is only a dist patch, anyone who rebuilds campaign-api or default-api
from source removes these three reads.** That is true of the 63 other dist patches
here too, and it is the standing cost of P0-16.

---

# A third defect, found on the way

**Performance › Reports › Script Answers calls a dead endpoint, for exactly the
same reason Disposition Logs did.**

`src/pages/performance/reports/script-answers-report.tsx` calls
`getScriptAnswersReport` → `POST /api/campaign/call-script/answers-report`
(`src/services/api/routes.tsx:1249`).

On **181**:

| Where | `call-script/answers-report` | Control, same search, same file |
|---|---|---|
| campaign-api live bundle | **present**, 1 route + 16 supporting hits | — |
| default-api gateway, whole `dist/` | **absent** | `call-script/list`, `detail`, `upsert`, `delete` all found |

The feature is **built and running**. It has no gateway line, so the browser
cannot reach it. **One line in `campaignRoute.js` fixes it.**

Not fixed here — it is outside CC-2/CC-3 and belongs in a change the owner has
approved. Worth ten minutes.

It also suggests a **class** of defect rather than three incidents: the gateway
is a hand-maintained list, and campaign-api has grown past it. Somebody should
diff the campaign-api route table against the gateway's once and see what else
is stranded. That is a half-day, and it is the kind of check that stops this
recurring.

---

# What needs an owner decision

### 1. Two frontend labels go stale the moment this deploys

| Where | What it says now | After this deploys |
|---|---|---|
| `src/pages/performance/reports/catalog.ts:155`, **Wrap-up by Queue** | *"…the platform exposes no endpoint to read them back in aggregate."* | Untrue. The endpoint exists. |
| Disposition Logs | works | works, for the first time |

This is the N5 complaint in the audit — *"an honest 'we can't' label that has gone
stale is worse than a blank"* — and this deploy creates a new instance of it.

**The catch: fixing the label means deploying the frontend, and that is not free
today.** `docs/RELEASE-LOG.md` records that the live site is built from
`b0c6a68` while `main` is 13 commits ahead, so *"the next deploy from `main` will
change the live sign-up flow"* — the money path, and the owner's lane.

**I have deliberately not touched the frontend.** Three options:

1. Deploy the backend now, fix the label in the next planned frontend release.
   The label is wrong in the meantime, and it under-promises rather than
   over-promises — the safer direction.
2. Hold the backend until a frontend release is scheduled, and ship both.
3. Plan the frontend release properly now, sign-up change included.

**My recommendation: option 1.** Disposition Logs is broken today and a stale
"we can't" on one report row is a smaller harm than a broken screen — and than an
unplanned sign-up change.

### 2. Should "Wrap-up by Queue" get a screen?

CC-3 delivers the read. Nothing renders it yet. Building the report row is
roughly half a day and is a natural follow-up, but it is new frontend work and
was not asked for.

### 3. The stranded `call-script/answers-report` line — go ahead?

See above. One line, same deploy mechanism.

---

# Two observations, not mine to act on

- **`campaign-api` has restarted 260 times and sits at 100% CPU** (`pm2 list` on
  181, 19 Sep 13:0x UTC). `default-api` shows 169 restarts and a 57-minute
  uptime. Neither is caused by anything here and neither blocks this work, but a
  service restarting that often is worth somebody's attention.
- **I stayed out of `agentDay` / `agent-day` entirely**, per the brief. Nothing
  in this change reads or writes those files, and `campaign_number`'s agent-day
  fields are untouched.
