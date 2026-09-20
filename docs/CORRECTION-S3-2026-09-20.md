# S-3 correction — queue-level authorization

**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED, not LIVE VERIFIED.
Nothing in this package has been applied to `104.194.8.181` and nothing has been
restarted. A second party has to verify it from the real files, the real commits
and the real test runs.

Branch: `security/correction-s3-queue-authz-20260920`
Remote: `origin` → `https://github.com/bideptart/mycountrymobile-web.git`
Base: `204d0f60` (lane R tip, which carries lane L's `2a5a7e4b`)
Tip: `b631ff37` (the commit that adds this file; the bundle was remade after it)

---

## The rejection, and the short answer

> "S-3 is partial: **role-level monitoring is not queue-level authorization.**
> Recordings and other contact-centre areas remain incomplete."

Correct on every clause.

**Is queue-level authorization now genuinely enforced?**
The mechanism is real, wired end to end, and driven against the patched
artifacts. **On `181` as it runs today it would still narrow nobody**, and that
is a property of the un-deployed state rather than of the code — the reason is
in §3 and it is the single most important line in this document. Nothing here is
deployed, so the live answer remains **OPEN**.

**Where is the queue resolved?**
In `esl-manager`, off the live FreeSWITCH channel, with
`uuid_getvar <target uuid> cc_queue_id` — beside the `uuid_getvar
sip_h_X-Domain` that already proves the tenant, and for the same reason.

**What did recordings turn out to need?**
Nothing from this lane. It is a separate surface and it is already enforced
server-side and running. The open question there is that its reach is
**company-scoped, not queue-scoped**. §4.

**How many of the 32 routes are guarded?**
**0 today. 32 planned and wired by the patch**, up from lane R's 8, rehearsed
against copies of all four live router files. §5.

**Which repository, and why?**
`git@bitbucket.org:mycountry/{default-api,esl-manager}` via the checkouts at
`/home/ucaas/UCAAS/mcm-repos/` on 215 — the only candidates with a real `src/`
tree, a Bitbucket remote and a September history. §7.

---

## 1. Three defects that would have made lane R's patch worse than nothing

None of these was found by reading the code. All three came from driving the
patched artifact.

Each has the same shape, and it is the shape this programme has written down six
times: **the guard would have refused the attack and the control alike**, which
reads as a working guard and proves nothing.

### 1.1 A contact centre's id is not a uuid

`cleanQueueUuids` was restated from `cleanUuidList` in `helpers/adminScope.js`,
which accepts a dashed uuid and nothing else. That is right for `location_uuids`
and `group_uuids`. It is wrong for a contact centre.

* `dist/models/QueueModel.js` on 181 declares **no `uuid` field at all** —
  `grep -n uuid` finds only `company_uuid`, `user_uuid`, `site_uuid`,
  `campaign_uuid` and three index lines. Control: `extension` appears 3 times in
  the same file. So `TenantController`'s `row.uuid || row._id` always falls
  through to `_id`.
* The running `dialplan_service.py` sets `sip_h_X-Queue = str(record["_id"])`.
* The running switch agrees: `journalctl -u esl-manager --since "48 hours ago"`
  gives **177** `QUEUE CALL HANGUP DETECTED … Queue: 6aacf4017adc6367741233f6`
  and **34** `QUEUE CALL BRIDGE DETECTED` lines. Positive control `ESL` **72,703**
  lines in the same journal; negative control **0**.

`6aacf4017adc6367741233f6` is 24 hex characters. The uuid pattern rejects it.

Lane R's 361 assertions all passed because its fixtures used dashed uuids. The
right rule, aimed at the wrong shape, **inside a test**.

Fixed in `QUEUE_ID_LIKE`; the sibling lists keep adminScope's rule unchanged via
`cleanSiblingUuids`, because widening those would be the same mistake pointing
the other way.

### 1.2 A supervisor's reach is not on `req.auth`

Lane R's guard read it from `auth.queue_uuids || auth.member_queue_uuids`, and
its default-api half read `settings.admin_scope`. Neither works.

`AuthMiddleware` builds `req.auth` as `{...user.toJSON(), ...company}` — which is
why `auth.settings` **is** right and `admin_scope` **is** readable — and the
`users` table has no queue column, because membership lives in MongoDB.
`admin_scope` is set on **0 of 4,166** users.

Every supervisor would have been handed an empty reach.

Fixed by looking it up, using the query shape `helpers/CommonHelper.js` already
uses at line 2087 — both stored shapes, objects carrying `user_uuid` and the
legacy JSON string — scoped to the caller's own company, model required lazily,
failing closed.

### 1.3 The self-action exception never refused anything

The 422 for "a write that names no contact centre" was gated on `!isSelf`, and
the guard sets `isSelf = !target || target === self`. On a route that configures
no `target` — every workforce write, every configuration write — `isSelf` is
**always true**, so the refusal never fired and a write with no queue passed
company-wide.

Fixed: it now needs both halves, *this route is about a person* **and** *that
person is me*.

**Also:** the branch declared `const asked` for the queue value, shadowing the
guard's own `asked`, which holds the permission **key** — so every refusal body
and log line reported a queue id in the `permission` field.

### 1.4 And the one that would have taken the API down

`dist/constants/workdayPermissions.js` on 181 declares nine keys.
`workforce.decide` is **not** among them, nor `queue.view`, nor
`queue.configure`. `RequireWorkdayPermission` **throws at module load** for an
unknown key.

Lane R's eight-route patch used `workforce.decide` on three routes. **Applying
it and restarting would have stopped `default-api` starting.** It was never
applied, so it never did; that is luck, not design.

Step 0 of the patch now adds the three keys, before the middleware and before
any route.

---

## 2. Queue-level authorization on the monitoring path

### Where the queue is resolved, and why only there

The browser names a call uuid or an agent extension. **Nothing on the path names
a queue.** So `socket-api` cannot authorize by queue without trusting a queue id
the browser chose, which is not authorization. It now **deletes** any queue the
browser sends, so nobody can talk past the resolver.

`esl-manager` can, because it is the only participant that reads the truth of
the target channel rather than a claim about it — which is exactly why the
**tenant** proof already lives there.

Every link measured on `104.194.8.181` (`reliablesite`), 2026-09-20:

| # | Link | Evidence |
|---|---|---|
| 1 | `dialplan_service.py` sets `sip_h_X-Queue` to the queue's `_id` | running service `/opt/fs-xml-api-1.2.5`, pid 3104258, started 06:10:37; lines 6131, 6316 `str(record["_id"])`, line 5787 `route_value` |
| 2 | the lua copies it to `cc_queue_id` | `/etc/freeswitch/scripts/callcenter-queue.lua` line 33 reads `sip_h_X-Queue`, line 45 `queue_key`, line 55 `cc_queue_call="true"`, line 56 `setVariable("cc_queue_id", queue_key)` |
| 3 | **the AGENT leg gets it too** | `stamp_queue_bridge_vars` line 242 runs `uuid_setvar <bridge_uuid> cc_queue_id <queue_key>` on the bridged channel — that is the leg monitoring targets |
| 4 | esl-manager already reads it | `variable_cc_queue_id` at its queue-bridge and queue-hangup handlers; 34 + 177 log lines in 48h, control `ESL` 72,703, negative 0 |
| 5 | the call to make is the one already there | `MonitorController.monitorCall` already does `sw.api("uuid_getvar", target.uuid + " sip_h_X-Domain", targetFs)` |

### The live negative, stated rather than hidden

The switch carried **22 channels** while this was written and **not one was a
queue call**, so `uuid_getvar <uuid> cc_queue_id` returned `_undef_` on every
one.

That is not the mechanism failing, and the controls say so: on the four channels
that had a tenant, `sip_h_X-Domain` returned a real domain (positive control)
while an invented variable returned `_undef_` (negative control). So `_undef_`
provably means "not set on this channel", and the 48 hours of queue-call log
lines provably mean it **is** set on channels that are queue calls.

Reading it off a live queue call needs a live queue call, which is a real call,
which the work order forbids.

### The decision, and it fails closed everywhere

| Reach | Target | Answer |
|---|---|---|
| company-wide (`null`) | anything | allowed |
| narrow | lookup **failed** | **refused** — `queue-unresolved` |
| narrow | not a queue call | **refused** — `not-a-queue-call` |
| narrow | queue in reach | allowed |
| narrow | queue not in reach | **refused** — `not-attached-to-queue` |
| any | no `monitor_scope` at all | **refused** |

`queue-unresolved` and `not-a-queue-call` are kept as their own reasons rather
than folded into `not-attached-to-queue`: the first is a switch problem to
chase, the second is working as designed, and a log that cannot tell them apart
sends somebody looking for the wrong thing.

The role half still fires **first**, so an AGENT who is a member of the target's
own contact centre is still refused, and refused for their role.

### The order, and it is not optional

1. `default-api` mints `monitor.queue_uuids` at socket-verify
2. `socket-api` forwards it as `data.monitor_scope`, dropping the browser's
3. `esl-manager` resolves `cc_queue_id` and refuses

Applying 3 without 1 and 2 refuses **everybody** — the fail-closed design
working, and still an outage. Applying 1 and 2 without 3 leaves the queue half
open, which is where lane R stopped.

---

## 3. The limitation that decides what this is worth

**On `181` as it runs today, the queue narrowing binds on nobody**, and it is
asserted as a test result (harness section H), not buried in prose.

`workdayColumnForRole` in the **deployed** `constants/workdayPermissions.js`
maps `ADMIN`/`SUPER-ADMIN` → ADMIN, `MANAGER`/`SUB-ADMIN` → SUPERVISOR, and
**everything else → AGENT**, including the literal string `SUPERVISOR`. The
queue narrowing binds on `SUPERVISOR` and `CONTACT-CENTER-ADMIN`, so both read
as an AGENT and are refused by the role half before the queue half runs.

**But this is the un-deployed state, not the codebase.** The **source** on 215
already handles it:

| Token | Source (215) | Live (181) |
|---|---|---|
| `workdayColumnForRole` handles `"SUPERVISOR"` | **yes**, line 81 | **no**, line 69 |
| `isSupervisorRole` | 2 | **0** |
| `SUPERVISOR_DUTY_SWITCH_KEY` | 2 | **0** |
| `supervisor_may_change_duty` | 4 | **0** |
| `switch_off` refusal | 4 | **0** |
| `workdayColumnForRole` *(control)* | 2 | 5 |
| `WORKDAY_KEYS` *(control)* | 3 | 3 |
| invented string *(control)* | 0 | 0 |

The live file's own comment says *"there is no SUPERVISOR role string today"*.
The source's says the opposite and carries the switch. This is the direct
measurement of what lane R recorded as "the supervisor duty switch is **written
and undeployed**".

**What follows from it, in order:**

1. The queue narrowing binds today on a **custom role with an explicit tree
   box** — `resolveWorkdayPermission` honours a box before the column default,
   and that is a live surface, not a hypothetical one. The harness drives it
   that way.
2. For it to bind on supervisors generally, the already-written source has to be
   deployed, **and** lane G's two role rows have to land.
3. `MANAGER` stays **company-wide** by lane R's stated gap: a queue carries no
   location, so "the queues in my offices" cannot be computed.
4. The column table is **not edited here.** It is role-model territory,
   `role-model.ts` is frozen under audit, and the instruction is to write a
   note. This is the note.

**A consequence the owner should decide before any deploy:** with the guard on,
a `SUB-ADMIN` reaches no contact centre and every `filter` route hands them an
empty list. That is arguably correct — lane L argues a department admin is not a
contact-centre admin — but it is a visible change with no finding asking for it,
and it will look like a broken screen.

---

## 4. Recordings — a separate surface, and already enforced

Lane R's assertion 9.42 was right: **no route on the 32-route contact-centre
surface serves a recording.** Playback is `/api/media/:uuid/:type/:file_name` on
`default-api`, fanning out to `media-api`. So "recordings are incomplete" is a
question about a different surface.

**It is no longer enforced in the browser only, and the fix is running.** This
is another lane's work (P0-5), verified here, not claimed here:

| Check | File | mtime | Process start | Running? |
|---|---|---|---|---|
| `AuthMiddleware` + `RequirePermission("reports.action.call_recording_listen")` | `dist/routers/mediaRoute.js` | 2026-09-19 10:58:44 | default-api 2026-09-20 07:46:18 | **yes** — process newer |
| fail-closed permission mode | `dist/middlewares/PermissionGuard.js` | 2026-09-19 10:59:37 | same | **yes** |
| loopback-only peer gate | `media-api/dist/src/index.js` | 2026-09-20 08:18:16 | media-api 2026-09-20 08:20:52 | **yes** |

Company ownership is checked in `MediaController.getMediaFile`: 403 unless
`req.auth.company_uuid === params.uuid`.

### The allowed/denied pair, fired

Read-only, no credential, no account created. Same route, same shape, one
unauthenticated `GET` per type, from 215 against `api2.mycountrymobile.com`:

```
recording 401 · voicemail 401 · mms 401 · greeting 401 · prompt 401
fax 404 · video_recording 404
```

The two **404s are the control** that makes the five 401s mean something: the
type guard let them through and the file simply is not there. An invented route
on the same host also returned 404, so 404 is "reached, nothing here" and 401 is
the guard refusing.

### What is still open there, and it is the S-3 question

**The reach is company-scoped. There is no queue in it anywhere.** Within one
company, any caller holding `call_recording_listen` can play back any
recording — a call handled in a contact centre they do not supervise, or a
private call that went through no contact centre at all.

**It is expressible.** `tenant-api/dist/schemas/Calls.js` carries `queue_uuid`
(3) and `recording` (2) on the same row; `CallListRepository.js` carries
`queue_uuid` 26 and `recording` 42; negative control 0 in both. What is missing
is that `mediaRoute` never consults it.

**Not built.** That is a new decision about a different surface and the
instruction was to add no features beyond closing what was rejected. It is
recorded in `RECORDING_SURFACE` and belongs on the board.

### The unauthenticated-token half is not proven

"Signed out is refused" is provable read-only and is proven above. "Signed in,
wrong company" and "signed in, no listen box" need disposable accounts, and
creating one is a write. The work order says read-only. **Not fired**, and it is
not claimed.

---

## 5. The 32 routes

Lane R's count of 32 is **right**, and I nearly reported it as wrong.

`grep -c 'queue-alerts' tenantRoute.js` returns **0**, while `report/call-queue`
returns 1 and `AuthMiddleware_1.default, ` returns 37 in the same file — so the
search worked. The three queue-alert routes are in
`routers/TenantRouter/tenantQueueAlerts.js`, which `tenantRoute.js` line 81
mounts with `.use()`.

My control proved the **file** was searchable and said nothing about whether a
route declared in a sub-router would appear in it. Right query, wrong shape, one
more time.

| File | Router variable | Routes |
|---|---|---|
| `routers/callQueueRoute.js` | `callQueueRoute` | 25 (23 new + 2 upgraded in place) |
| `routers/tenantRoute.js` | `tenantRoute` | 3 |
| `routers/TenantRouter/tenantQueueAlerts.js` | `tenantQueueAlertsRoute` | 3 |
| `routers/campaignRoute.js` | `campaignRoute` | 1 |

All 32 matched in rehearsal. Lane R's V1 wired 8 and left the rest for "a second,
separate change"; twenty-four unguarded routes is not a smaller version of the
fix, it is the gap.

**`TenantController.callQueueSeries`** — the one expression. `!wanted.size` reads
an empty set as "no filter", so an empty `body.queue_uuids` returns every queue
in the company. The guard puts `req.mcmQueueScope` on the request; the handler
has to read it, **and keep `[]` and `null` apart** — feeding `[]` into
`!wanted.size` reads as "everything", the exact inversion. Closed by
`patch_tenant_queue_series_scope.py`, which returns the same empty-shaped 200
the handler already gives a company with no queues.

**`campaign-api`'s folded SUPERVISOR column** granting `duty.others: true` is
**not** touched. It is a role-model change, `role-model.ts` is frozen under
audit, and lane R measured it as written-and-undeployed rather than unwritten.
Recorded, not edited.

---

## 6. Tests — full commands and exit codes

Run from
`/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-a6a5b786e642130ac`
on **134.119.214.215**, 2026-09-20.

| Command | Exit | Result |
|---|---|---|
| `npm run test:core` | **0** | 166 + 361 + 458 + 1662 + the rest of the gate |
| `bash backend-patches/contact-center-authz/tests/verify-queue-scope-guard.sh` | **0** | 20 checks, 0 failed |
| `bash backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh` | **0** | 17 checks |
| `python3 backend-patches/contact-center-authz/patch_queue_scope_guard.py` | **2** | refuses on 215 — the dist is not here |
| `python3 backend-patches/contact-center-authz/patch_esl_monitor_queue.py` | **2** | same |
| `python3 backend-patches/contact-center-authz/patch_tenant_queue_series_scope.py` | **2** | same |
| `patch -p1 --dry-run < source/default-api--workdayPermissions.ts.patch` | **0** | applies clean to a pristine 215 copy |
| `patch -p1 --dry-run < source/esl-manager--MonitorController.ts.patch` | **0** | applies clean to a pristine 215 copy |

`npm run test:core` output, verbatim tail:

```
role-model: 1662 assertions passed against the live 181 trees.
contact-centre authorisation: 458 assertions passed.
contact-centre CONNECTION (lane R): 361 checks passed.
contact-centre QUEUE-LEVEL authorisation (S-3 correction): 166 checks passed.
Core regression gate passed against freshly compiled source.
```

### What `verify-queue-scope-guard.sh` actually does

It is not a code read and not a parse check. It copies the live files off 181,
runs the patch **against those copies**, then loads the patched middleware and
drives it with fabricated requests.

* **Real:** the patched `WorkdayPermissionGuard.js`, and the role half it calls —
  `constants/workdayPermissions.js` and `helpers/permissionTree.js` verbatim
  from 181.
* **Stubbed:** `PermissionTreeService`, `CompanyPolicyService`, and `QueueModel`
  — which is a fake **collection**, not a fake answer: it stores documents in
  both stored shapes and evaluates the guard's own `$or` against them, so the
  legacy-string branch is genuinely exercised.

**The cross-queue pair** is its section A: a supervisor of SALES is allowed in
SALES and refused in SUPPORT, same route, same body shape, and the refusal is
`"That contact centre is not one of yours."` — the queue sentence, not the role
one.

Queue ids in every test are real 24-hex ObjectIds taken from the live switch
journal, not dashed uuids. That is the point, not a detail.

### One of these tests failed honestly and was corrected

`verify-monitor-queue-chain.sh` first asserted `call-monitor` appears on 1 line
in socket-api. It is on **2**, because that bundle is webpack with one line per
module while the other two are minified to one line. Measured and fixed in
place, and the file says so.

### What is NOT proven, and must not be read as proven

* Nothing is applied to 181 and nothing restarted. **A 403 from the harness is a
  403 from the code, not from the running platform.**
* The **live cross-queue pair is NOT FIRED**: a supervisor allowed in their own
  contact centre and refused in another needs two live queue calls on two
  handsets. The work order forbids it.
* Both queue ids in that live proof must be real 24-hex ObjectIds. A dashed uuid
  is dropped by the id check and **both halves would refuse**, which would read
  as a working guard and prove nothing.

---

## 7. Repository, and the rebuild hazard

`/home/ucaas/UCAAS/mcm-repos/{default-api,esl-manager,socket-api}` on 215,
remotes `git@bitbucket.org:mycountry/*`.

`find /home/ucaas -type d -name default-api` returns ten directories; nine are
`backend-patches/default-api` folders inside frontend worktrees — patch scripts,
not source. Only this one has a `src/` tree of 466 TypeScript files, a Bitbucket
remote and a September history. `docs/PLATFORM-MAP.md` reaches the same
conclusion independently, verified 19 Sep.

**A candidate, not a conclusion.** The owner has been asked. Both patches are
plain `diff -u` rooted at each service repository, so re-targeting is `patch -p1`
in a different checkout and nothing more.

### The rebuild hazard, re-measured

In `default-api/src`, excluding `.bak` and `.candidate`:

| Marker, live on 181 | Files in source |
|---|---|
| `MCM_NUMBER_POOL_V1` | **0** |
| `MCM_PERMISSION_FAILCLOSED_V1` | **0** |
| `MCM_MEDIA_PEER_GATE_V1` | **0** |
| `MCM_AUDIT_TRAIL_V1` | **0** |
| `MCM_DIRECT_SECRET_SCOPE_V1` | **0** |
| `MCM_VERIFIED_TENANT_V1` | **0** |

Controls, same search, same tree: `RequireWorkdayPermission` 4,
`deleteDIDNumber` 5, `AuthMiddleware` 55, invented string 0.

**A rebuild from this source undoes every one of them, the recording playback fix
that is running today included.** Not this correction's to fix; recorded so a
source commit is never mistaken for a safe rebuild.

### Delivered

* `backend-patches/contact-center-authz/source/default-api--workdayPermissions.ts.patch`
* `backend-patches/contact-center-authz/source/esl-manager--MonitorController.ts.patch`
* `backend-patches/contact-center-authz/source/README.md`

Git bundle, made this session, verified, complete history:

```
/tmp/claude-1001/-home-ucaas-mycountrymobile-web/985bc836-0c95-476a-ad3c-f80cea01ca92/scratchpad/correction-s3-2026-09-20.bundle
sha256  219bb5a19915556d1140edabc4e1026eb3389b948e716524e2405e16b828e4af
ref     b631ff37be82c16be794bf9e0e5df3eba35f0366 refs/heads/security/correction-s3-queue-authz-20260920
size    75,494,912 bytes
```

It is not committed into the repository: a bundle of a branch, stored inside that
branch, changes the branch and invalidates itself.

**Not written, and each named rather than skipped:** the router wiring and the
guard's `queue` option in TypeScript (mechanical, fully specified by
`patch_queue_scope_guard.py`, which is the artifact that has actually been
rehearsed); and `socket-api`, whose source is **behind** the running bundle —
`ensureVerifiedUser` 0 in the source against 4 live, control `call-monitor` 2 in
the same source tree, invented string 0 — so a patch there would be written
against a different handler from the one that runs.

---

## 8. Files changed

### Website repo, this branch

| File | What |
|---|---|
| `src/lib/contact-center-roles.ts` | extended, not rewritten: `QUEUE_ID_LIKE`, `cleanSiblingUuids`, `MONITOR_QUEUE_RESOLUTION`, `resolveTargetQueue`, `decideMonitorQueue`, `decideMonitorAccessWithQueue`, `CROSS_QUEUE_PROOF_REQUIRED`, `RECORDING_SURFACE` |
| `tests/contact-center-queue-authz-test.cjs` | new, 166 checks |
| `scripts/test-core-regressions.mjs` | registers the new test (resolve any conflict as the union) |
| `backend-patches/contact-center-authz/patch_queue_scope_guard.py` | V1 → V2: id shape, supervisor reach lookup, `isSelf`, variable shadowing, 8 → 32 routes across 4 files, plus step 0 for the three keys |
| `backend-patches/contact-center-authz/patch_socket_monitor_authz.py` | forwards `monitor_scope`, drops the browser's queue, derives a supervisor's reach, `--socket-bundle`/`--auth-controller` for rehearsal |
| `backend-patches/contact-center-authz/patch_esl_monitor_queue.py` | new — the queue resolution |
| `backend-patches/contact-center-authz/patch_tenant_queue_series_scope.py` | new — `callQueueSeries` |
| `backend-patches/contact-center-authz/rollback-queue-scope-guard.sh` | 2 → 6 files |
| `backend-patches/contact-center-authz/tests/verify-queue-scope-guard.sh` | new |
| `backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh` | new |
| `backend-patches/contact-center-authz/tests/harness/*` | new — stubs and the driver |
| `backend-patches/contact-center-authz/source/*` | new — the source patches and their README |
| `docs/CORRECTION-S3-2026-09-20.md` | this file |

**Not touched:** `src/lib/role-model.ts` (frozen under audit),
`tests/contact-center-roles-test.cjs` and `tests/contact-center-connect-test.cjs`
(lane L's 458 and lane R's 361 keep meaning exactly what they meant, and still
pass).

### Files the patches would write on 181 — none written

`constants/workdayPermissions.js` · `middlewares/WorkdayPermissionGuard.js` ·
`routers/callQueueRoute.js` · `routers/tenantRoute.js` ·
`routers/TenantRouter/tenantQueueAlerts.js` · `routers/campaignRoute.js` ·
`controllers/Tenant/TenantController.js` · `controllers/AuthController.js` ·
`socket-api/dist/src/index.js` · `/opt/esl-manager/lib/index.js`

---

## 9. What is still OPEN

1. **The live cross-queue pair.** Not fired. Needs two live queue calls, two
   handsets and the owner's approval.
2. **The deployed column table.** Until the already-written `SUPERVISOR` case is
   deployed and lane G's two role rows land, the narrowing binds only on a
   custom role with an explicit box.
3. **`MANAGER` is company-wide.** Stated gap, not a rule.
4. **Recordings are company-scoped, not queue-scoped.** Expressible, not built,
   belongs on the board.
5. **`campaign-api`'s folded SUPERVISOR column.** Role-model, frozen.
6. **The rebuild hazard.** Six live security fixes absent from the source.
7. **`SUB-ADMIN` gets an empty contact-centre reach** once the guard is on. An
   owner decision before any deploy.

---

## 10. The Change Card

> **What:** teach the system which contact centre a call belongs to, so a
> supervisor can only listen to, join or end calls in *their own* contact
> centre — not everybody's.
>
> **Why:** an independent check found the last attempt only asked "what job does
> this person have?" and never "is this their team's call?". A supervisor of one
> team could listen to another team's calls.
>
> **Where:** server `104.194.8.181`. Nothing has been changed there. The work is
> saved on GitHub on the branch `security/correction-s3-queue-authz-20260920`.
>
> **Customer effect:** none yet — nothing is switched on. When it is switched
> on, some people will stop seeing teams that are not theirs. One kind of admin
> (a department admin) would stop seeing contact-centre reports entirely, and
> you should decide whether that is what you want before it goes on.
>
> **Risk:** medium. It touches how people are let in, and one part of it will
> refuse everybody if it is switched on in the wrong order.
>
> **Testing:** 2,647 automatic checks pass, and the new guard was actually run
> against copies of the real server files — every "no" paired with a "yes" so a
> "no" cannot just mean it is broken. The last proof, listening to two real
> calls on two real phones, has **not** been done. It needs your say-so.
>
> **Saving:** GitHub, `bideptart/mycountrymobile-web`, the branch above.
>
> **Release:** **saved only.** Not merged. Not deployed.

**The question for you:** may we place two test calls into two different contact
centres on a throwaway account, so we can prove a supervisor is let into one and
kept out of the other? That is the only thing left that would let an
independent checker mark this CONFIRMED. My recommendation is yes — until it is
done, this is a fix we believe in rather than one we have seen work.
