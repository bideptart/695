# CC-2, CC-3 and CC-14 — build record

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
| **CC-14 Script Answers** | Found while building CC-2, **identical cause**. campaign-api has served `call-script/answers-report` all along; the gateway never had the line. **Folded in, approved 19 Sep.** |
| **The route-table diff** | Done. **13 of campaign-api's 100 routes have no gateway line.** Only **two** are called by a real screen: CC-14 (fixed) and one **write** that silently discards an admin's setting (not fixed — see below). |
| **Still owed** | `catalog.ts:155` goes stale on deploy; deliberately left for the next frontend release. |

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
| `tests/gateway-routes.test.cjs`, patched tree | **19 assertions, all passed** |
| `tests/gateway-routes.test.cjs`, **unpatched** tree | **5 controls PASS, 13 assertions FAIL** |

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
| `/api/campaign/call-script/answers-report` **(CC-14)** | `AuthMiddleware`, `RequirePermission(...)` → campaign-api `Auth` → Joi `scriptAnswersReportValidation`, which **requires `scriptId`, `from` and `to`** and is `.unknown(false)` |
| `/api/campaign/call-script/list` **(CC-14 control)** | `AuthMiddleware` → campaign-api `Auth` → Joi |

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
9. **Control** — `call-script/list` answers 200 (the sibling gateway line that
   always existed).
10. CC-14 — `answers-report` with `scriptId`, `from` and `to` answers 200 with
    `script`/`holders`/`from`/`to`.
11. CC-14 refusal, and it is the sharpest check on the page — omitting `from`/`to`
    must give **422, not 404**. A 404 would mean the gateway line never landed;
    a 422 proves the request reached campaign-api's own validator.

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

# CC-14 — Script Answers, dead for want of one line

**Found while building CC-2. Identical cause. Folded in on the coordinator's
instruction, 19 Sep, to the same standard as the rest.**

`src/pages/performance/reports/script-answers-report.tsx` calls
`getScriptAnswersReport` → `POST /api/campaign/call-script/answers-report`
(`src/services/api/routes.tsx:1249`).

On **181**:

| Where | `call-script/answers-report` | Control, same search, same file |
|---|---|---|
| campaign-api live bundle | **present** — 1 route line + 16 supporting hits | invented route name = 0 |
| default-api gateway, every live `.js` in `dist/` | **absent** | `call-script/list`, `/detail`, `/upsert`, `/delete` all found |

**The feature is built, deployed and running.** The report has been dead purely
because nobody wrote the gateway line. The fix is one route plus one forward,
`campaign.callScriptAnswersReport`.

**Its validator matters for testing.** `scriptAnswersReportValidation` in the
live campaign-api bundle **requires `scriptId` (24 hex), `from` AND `to`**, and
is `.unknown(false)`. A verification that omits any of them gets a 422 from Joi
and never reaches the report — the Q-2 trap exactly. So `verify-live.sh` sends
all three for the positive check, and then **separately asserts that omitting
`from`/`to` gives 422 and not 404**: a 404 would mean the gateway line never
landed, while a 422 proves the request reached campaign-api's validator.

Its control is the sibling `call-script/list`, which always had its gateway line
— proof that a call-script route reaches campaign-api perfectly well once it is
written down.

---

# The route-table diff — how many more are stranded?

Asked for by the coordinator. **Cheap: about twenty minutes.** Both tables read
from **181**, 19 Sep; `.bak-*` files excluded, so a stranded route cannot be
"covered" by a line that survives only in a backup.

Method: every `this.router.<verb>(\`${this.path}…\`)` in campaign-api's live
routes module, against every endpoint string the live gateway forwards — both
`callCampaignApi("…")` and the `forwardToCampaignApi("…")` helper in
`CallQueueControllerNew`, plus the `skills/*` wildcard passthrough.

Controls: `disposition/list` is present in the extracted gateway set (1);
an invented endpoint is absent (0).

| | Count |
|---|---|
| campaign-api routes | **100** |
| Reachable through the gateway | **83** |
| Switch/internal by design (`calls/contact-activity`, `calls/wallet-update-webhook`, `dnc/verify`, `dnc/sync-ftc`) | 4 |
| **STRANDED — no gateway line** | **13** |

## The 13, and which ones matter

Only **two** are called by a real screen. Control for that column:
`campaign/disposition/list` has a frontend URL constant (1), and every row marked
0 below was searched the same way.

| Stranded route | A screen calls it? | Verdict |
|---|---|---|
| `POST call-script/answers-report` | **YES** — Performance › Reports › Script Answers | **CC-14. Fixed in this patch set.** |
| `POST queue/agent/duty/idle-settings` | **YES** — Admin › Company › Duty policy (`company-duty-policy.tsx:79`, `saveAgentDutyIdleSettings`) | **NOT FIXED. See below — this one is a write.** |
| `POST global-search` | no | built, unexposed |
| `POST lead/group/global-search` | no | built, unexposed |
| `POST queue/member/state` | no | built, unexposed (this is the route audit item N6 flags for its `x-user-role` fallback) |
| `POST template/queue/upsert` | no | queue templates, built, unexposed |
| `POST template/queue/list` | no | " |
| `DELETE template/queue/delete` | no | " |
| `POST template/queue/info` | no | " |
| `POST test/live-call-list` | no | test endpoint |
| `POST test/active-campaign-list` | no | test endpoint |
| `POST test/campaign-ai-agent-data` | no | test endpoint |
| `POST test/campaign-call-flow-funnel` | no | test endpoint |

The eleven with no caller are **not broken screens**. They are capability that
exists and has never been exposed — worth knowing, not worth fixing blind.

## The one that is worse than a dead report

**`queue/agent/duty/idle-settings` is a WRITE, and it is silently discarded.**

Admin › Company › Duty policy lets an administrator set the idle sign-out
minutes. `saveAgentDutyIdleSettings` posts to
`/api/call-queue/agent/duty/idle-settings`. On **181**:

| | Hits |
|---|---|
| `idle-settings` in the live campaign-api bundle | **1** |
| `idle-settings` in `callQueueRoute.js` | **0** |
| `idle-settings` anywhere in the live default-api `dist/` | **0** |
| **CONTROL** `agent/duty` in the same `callQueueRoute.js` | **2** |

Every other dead route on this list loses a *reading*. This one loses an
administrator's *decision* — they set a policy, the screen accepts it, and
nothing on the platform ever hears about it. By the labelling rule in
`BUILD-SCOPE.md` §1 that is squarely **NOT WORKING**.

**Not fixed**, per instruction: report the list, do not fix it. It is one line
of the same kind, and it should be the next thing scheduled.

## Why this keeps happening

The gateway is a hand-maintained list of forwards, and campaign-api has grown
past it. Nothing checks that the two agree, so a route added on one side and
forgotten on the other fails **silently** — no error, no log, just a screen that
does nothing. **13 out of 100 have drifted.**

The cheap durable fix is a test that fails when they disagree: extract both
tables, diff them, and require every campaign-api route to be either forwarded or
on a named exception list. Half a day, and it stops this recurring. The
extraction is already written down in this section.

---

# Decisions taken, 19 September

| Question | Answer |
|---|---|
| Fold CC-14 (`call-script/answers-report`) into this patch set? | **Yes.** Shipping two dead reports fixed while knowingly leaving a third dead one beside them makes no sense. Done, to the same standard. |
| Fix the stale `catalog.ts:155` label now? | **No.** It needs a frontend deploy, and `main` is 13 commits ahead of live, so it would ship the owner's sign-up rewrite as a side effect. **Owed follow-up — see below.** |
| Build a "Wrap-up by Queue" screen? | **No. Phase 2.** The read exists; rendering it is new capability nobody asked for. |

## OWED — do not lose this

**`src/pages/performance/reports/catalog.ts:155` becomes untrue the moment this
deploys.** It says *"Queue dispositions can be saved but the platform exposes no
endpoint to read them back in aggregate."* After this release the endpoint
exists. The fix is one sentence, and it goes in the **next planned frontend
release** — not before, because that release also carries the sign-up rewrite and
must be planned, not discovered (`docs/RELEASE-LOG.md`).

Until then the label under-promises rather than over-promises, which is the safer
direction, but it is still wrong and it is exactly the N5 complaint in
`CC-AUDIT-AGENT-REPORTING.md`: *an honest "we can't" label that has gone stale is
worse than a blank.*

## PHASE 2 — one line, not specced

- **Wrap-up by Queue report screen.** The read is live; nothing renders it.

---

# Notes

## A correction I owe — the pm2 figure I flagged was not real

I reported `campaign-api` at **100% CPU with 260 restarts** and suggested it
needed attention. **The coordinator rechecked it and I was wrong.**

Live reading: **6.4% CPU**, and the 260 restarts carry **0 `unstable_restarts`**
against 3.8 days of uptime. That is deploy churn, not crash-looping.
`default-api` is the same shape.

The mistake: `pm2 list` shows CPU from a **single instantaneous sample**, which
can read arbitrarily high, and a raw restart count says nothing on its own. The
number that means something is **`unstable_restarts`** — restarts fast enough
that pm2 considers the process to be failing.

Recorded because it is the same error as everything else on this page in
miniature: *a claim true of one moment, read as true of all of them.* I read one
sample and reported a condition.
- **I stayed out of `agentDay` / `agent-day` entirely**, per the brief. Nothing
  in this change reads or writes those files, and `campaign_number`'s agent-day
  fields are untouched.
