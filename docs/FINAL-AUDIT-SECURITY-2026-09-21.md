# Final independent security audit — customer-account programme, 21 September 2026

Auditor: independent (builds nothing, changes no product code).
Branch: `audit/final-security-20260921`, cut from `origin/security/hangup-tenant-proof-20260921` @f11cd0be.

## Freshness

Cutoff: **2026-09-21T17:47Z**. Nothing in this document was rechecked after that
time. Rows marked NOT RUN were not reached; they are not "passing".

## Hosts

| Short | Meaning |
|---|---|
| 215 | `134.119.214.215`, this machine, the source checkout |
| 181 | `104.194.8.181` via `ssh mcm-api-new`, live API + switch + DBs. **Read-only.** |

Another session patched 181 today (dialplan_service.py, socket-api, esl-manager
at ~14:02–14:03 UTC; default-api restarted 11:16:53). Every hash below was taken
fresh in this session; pids are never used as evidence.

## Scope

- A. `security/hangup-tenant-proof-20260921` @f11cd0be (contains
  `security/reaudit-fixes-20260921` @f9cb6304 and
  `security/esl-monitor-reconcile-20260921` @74be35c9).
- B. `security/voicemail-access-20260921` @6c6567c4.

## Verdict table

| # | Claim | Verdict | Evidence | Host |
|---|---|---|---|---|
| 1 | Cross-company hang-up finding (unpatched bytes) | **CONFIRMED** | re-derived from the bytes running on 181 at 17:48Z (md5 93518945…, 1d1c58dc…), with four controls | 181 |
| 2 | e14/e15 fix withstands attack | **OPEN** | three attacks land against the real patched bytes; see D-A1/D-A3/D-A4 | 215 |
| 3 | Monitoring reach (e09/e10) | **CONFIRMED** | contract table driven through the real patched bytes; `verify-esl-monitor-reach.cjs` inside the lifecycle, exit 0 | 215 + 181 |
| 4 | N-1 scope provenance (e11/e12) | **CONFIRMED** | `granted_by`/`granted_at`/`scopeContains`/`scopeIsGranted` = 0 files in the live dist; controls `admin_scope` = 4, `normaliseAdminScope` = 1, negative `zzfakekeyzz` = 0 | 181 |
| 5 | AI recap guard (N-4) | **CONFIRMED** (finding) / **OPEN** (coverage) | live `routers/aiRoute.js` md5 `2b4e8378…`, three endpoints scoped by company only; other call-content endpoints still outside both narrowings | 181 |
| 6 | Call-report routes (e13) | **CONFIRMED with a correction** | key resolves; roles established by SELECT with a working positive control. Blast radius is larger than reported | 181 |
| 7 | `db_name` on `req.auth` | **CONFIRMED — the voicemail lane is wrong** | `AuthMiddleware.js:222` spreads `company` into `req.auth`; absent on the guest/aiBot branch (line 237-243) | 181 |
| 8 | Voicemail access (B) | **CLAIMED** (not CONFIRMED) | live-bytes 13/13 match 181; list filter proven to run in the query; heavy half NOT RUN | 181 + 215 |
| 9 | Unauthenticated write routes | **CONFIRMED, and there are five, not two** | live file:line + in-file controls | 181 |
| 10 | Patcher lifecycles | **CONFIRMED** | `run-lifecycle.sh` exit 0, 243/243 | 215 |
| 11 | Heavy gates (`test:core`, `tsc -b --force`) | **CONFIRMED** | both exit 0; compiler proved real with a planted error | 215 |

## Findings

### 1 · Cross-company hang-up — the finding itself: CONFIRMED

Re-derived from the bytes that were running on 181 at 2026-09-21T17:48:21Z, not
from the builder's write-up. Fresh `md5sum` on 181 against the package's copies:

| File on 181 | live md5 (17:48Z) | package copy |
|---|---|---|
| `/var/www/prod/socket-api/dist/src/index.js` | `93518945669af4363c6c261adae54400` | matches `live-bytes/20260921-1403/` |
| `/opt/esl-manager/lib/index.js` | `1d1c58dc0c1da978fae1f559970d5753` | matches `live-bytes/20260921-1403/` |
| 18 × `default-api/dist/...` | all 18 | match `live-bytes/MD5SUMS` exactly |

The older `live-bytes/socket-api` (`89a61bd6…`) and `live-bytes/esl-manager`
(`b32471af…`) are **stale** — superseded on 181 at 14:03 today. The package
carries both and its hang-up lifecycle correctly targets the 1403 set.

Every sub-claim, checked myself:

| Sub-claim | Result | Where |
|---|---|---|
| tenant stamped only when the browser sets `data.rescue` | **true** | socket-api decoded line 756: `if (event === "call-hangup" && data.rescue) {` |
| `ensureVerifiedUser` never called on this path | **true** | 4 hits in the file; none in the 9-event loop. **Control:** `call-monitor` at line 779 does call it |
| no 401 on a blank tenant | **true** | **Control:** `call-monitor` (785-788) returns `{status:401}`; `conf-member-control` (748) and `call-transfer` (767) both `return` on a blank domain/extension. `call-hangup` does neither |
| `hangupUuid` has zero `uuid_getvar`/`show channels` before `uuid_kill` | **true** | esl 2282-2356. **Controls in the same file:** `uuid_getvar` 6×, `show channels as json` 3×, `sip_h_X-Domain` 16× (raw byte count; 15 prettified lines), `zzqq_not_in_this_bundle` 0× |
| socket-api is the only publisher of `call-hangup` | **true** | `hangupUuid` has one caller, the `case "call-hangup"` arm at esl 7894 |
| five of six hang-up buttons send no `rescue` | **true** | `grep -c rescue` over the five files listed in e14 = 0; **control:** the sixth, `campagin-summary/index.tsx`, = 1 |
| the agent's own red button is a SIP BYE | **true** | `src/context/dialpad-context.tsx` uses JsSIP `session.terminate()`; never reaches `call-hangup` |

I could not disprove the finding. **It is worse than reported in one respect:**
without `rescue`, `data.domain` is not merely *blank* — it is whatever the
browser sent, because socket-api passes the browser's `data` object through to
NATS untouched apart from `data.type`. See D-A4.

**Additional gate the builder missed — D-A5 below.** `remove-call-conf` is in the
*same nine-event loop*, gets **no** identity stamp at all (not even a rescue
branch), and lands on `CallController.removeCallToConf` (esl pretty line 2060)
which issues `uuid_kill` on a browser-supplied `e.uniqueId` with no tenant check
whatsoever. That is a second, entirely unguarded cross-company hang-up path that
neither e14 nor e15 touches.

### 2 · The fix under attack: OPEN

The package's own gates all pass, on my run, on this host:

```
bash exercise/run-lifecycle.sh <scratch>     exit 0   243 checks passed, 0 failed
  ... verify-hangup-tenant.cjs               exit 0   136 checks passed, 0 failed
```

Placement is right: the decision is taken before `Ne(l,...s)` and before the
kill loop, so a refusal does not mark a live call ended. Own-leg-by-extension is
checked **inside** the tenant proof (step 5 is after step 4's
`provenDomain !== askedDomain` refusal), which was the right call. The seven
legitimate callers in the harness's §10 are all ALLOWED in enforce.

But I wrote one more attack and it landed three times. Scratch harness (not part
of the package): `<scratchpad>/auditor-attack.cjs`, `exit 0`, 23 checks passed,
each with a control of the same shape that behaves oppositely.

- **D-A1 (critical)** — `b_leg_uuid` escapes the tenant proof entirely.
- **D-A3 (medium)** — a browser-chosen `data.extension` survives the stamp.
- **D-A4 (high)** — the guard never checks that socket-api stamped the tenant.

`_ack`: **confirmed and graded POOR-but-acceptable-for-now.** None of the six
emitters passes an acknowledgement callback today (`grep` over the six files:
zero third arguments), so in `HANGUP_IDENTITY_ENFORCE=enforce` a refused button
genuinely does nothing and says nothing. That is a real usability defect, but it
is *not* on the critical path: enforce is not the shipped default, and the
refusal that matters (tenant) lives in esl-manager, which has no ack channel at
all in any case. Graded: acceptable to ship in report, **must not flip
`HANGUP_IDENTITY_ENFORCE=enforce` until the six emitters send an ack**. Filed as
D-A6.

getvar failure matrix, driven through the real patched guard:

| switch says | report | tenant enforce |
|---|---|---|
| `show channels` empty **and** `X-Domain` empty | allow, `channel-unreadable` | allow if `ownByTracked`, else refuse |
| `X-Domain` throws | same as empty (`api()` resolves `""`; the catch sets `""`) | same |
| `cc_queue_id` `-ERR` | allow, `queue-unreadable` | allow (that gate is `MONITOR_QUEUE_ENFORCE`) |

Own-leg is never stranded and report never refuses — both hold. One caveat:
the `ownByTracked` escape at step 3 accepts **any** caller whose extension
matches the tracked `agent_extension` when the tracked record carries no
`domain` (`(!trackedDomain || trackedDomain===askedDomain)`). Extensions are not
unique across companies. Filed as D-A7 (low-to-medium, depends on whether
tracked records always carry a domain — I could not settle that read-only).

### 3 · Monitoring reach (e09/e10): CONFIRMED

None of this lane is live. Markers counted on the bytes running on 181 at
17:48Z: `MCM_C2_ESL_MONITOR_REACH_V1` 0, `MCM_C2_SOCKET_MONITOR_V1` 0,
`allowed_queue_uuids` 0, `mcmMonitorScopeNow` 0. **Control:**
`MCM_MONITOR_SNIPPET_START` = 1 (the earlier monitor tenant proof *is* live), so
the zeros are real. The **retired S-3 patcher is gone**: `MCM_MONITOR_QUEUE_V1`
= 0 on the live bundle and 0 in the package's anchor assertion — and e15's
`SPEC["anchors"]` asserts that zero, so a re-appearance would refuse the patch.

Contract table, driven through the real patched `__mcmMonitor` (not read off the
source) inside `run-lifecycle.sh`:

| `data.allowed_queue_uuids` | reason | report | `MONITOR_QUEUE_ENFORCE=enforce` |
|---|---|---|---|
| absent | `no-reach-on-request` | allow + log | refuse |
| `null` | — | allow | allow (every contact centre) |
| `[]` | `reach-empty` | allow + log | refuse |
| not an array | `reach-malformed` | allow + log | refuse |
| `[ids]`, queue in list | — | allow | allow |
| `[ids]`, queue not in list | `queue-not-in-reach` | allow + log | refuse |
| `cc_queue_id` `-ERR` | `queue-unreadable` | allow + log | refuse |
| `cc_queue_id` empty | `not-a-queue-call` | allow + log | refuse |

Fail-closed on every unreadable path. The queue comes off the live channel
(`uuid_getvar cc_queue_id`), never the browser — the browser's `data.queue_uuid`
is never read.

**Staleness holds.** `mcmMonitorScopeNow` accepts a held claim only when
`may_monitor === true` **and** `Number.isFinite(resolved_at)` **and**
`max_age_seconds > 0` **and** `0 <= age <= maxAge`; anything else re-calls
`socket-verify`. A membership removed mid-token therefore stops working within
`MONITOR_SCOPE_MAX_AGE_SECONDS` (default 30). A missing or zero `max_age_seconds`
forces a re-verify — fail-closed, correct.

**The log line leaks nothing.** `{kind:"monitor-queue", ... queue_uuid, domain}`
carries the *target's* queue **uuid**, never a queue name, and it goes to the
service journal, not to the caller. The four caller-facing strings are generic
("You can only listen to calls in the contact centres you look after."). No
other queue's name appears on any path.

**Two switches, correctly distinct.** socket-api's own switch is
`MONITOR_SCOPE_ENFORCE` (minting/refusing at the carrier); esl-manager's is
`MONITOR_QUEUE_ENFORCE` (refusing at the switch). Different names, different
unit files, both report-default. `grep -c MONITOR_SCOPE_ENFORCE` on the
esl bundle = 0 and `MONITOR_QUEUE_ENFORCE` on the socket bundle = 0 — they do
not cross.

One graded caveat, not a defect: `not-a-queue-call` means a supervisor with a
**non-null** reach cannot monitor a plain extension-to-extension call at all
once enforced. README step 18 names this. It is a deliberate narrowing; the
owner should be told in plain words before step 19.

### 4 · N-1 scope provenance (e11/e12): CONFIRMED

Counted across the **whole** live dist on 181, `.bak` files excluded, as files
containing the term:

```
granted_by 0   granted_at 0   scopeContains 0   scopeIsGranted 0
admin_scope 4  normaliseAdminScope 1            zzfakekeyzz 0
```

Controls present, negative control zero. The provenance half is genuinely not
deployed. Blast radius today, by SELECT on 181:
`SELECT COUNT(*) FROM users WHERE settings LIKE '%admin_scope%'` = **0** of
**4,191** users. So this is a missing control, not a live exposure — as the
builder said.

**`WIDER_THAN_OWN` is unreachable today: CONFIRMED, from the live bytes.**
`helpers/adminScope.js:406-429` (md5 `d2ca5a43…`) refuses in this order, and
line 416 is the one that matters:

```js
if (caller.systemRole !== "ADMIN" && !isCompanyWide(caller.scope ?? null))
    return refuse(SCOPE_CHANGE_MESSAGES.CALLER_SCOPED);
```

Every scoped non-ADMIN caller is refused before any width comparison could run.
The rule can therefore only become reachable if an **ADMIN** acquires a scope.
`decideScopeChange` refuses `target.systemRole === "ADMIN"` (`OWNER_TARGET`), so
not through this route. The only remaining path is a settings writer, and
`grep -rn admin_scope` over the live dist finds exactly one writer,
`services/AdminScopeService.js:346`, which goes through `decideScopeChange`.
**So today there is no path by which a scoped admin can write a scope, and the
rule is correctly written as defence for the day one appears.** I could not
find a forge route through any other settings writer; with zero scopes stored
platform-wide I could not build a live positive control for the D-1 strip, and
I am recording that as a gap in my evidence rather than as a pass.

### 5 · AI recap guard (N-4): finding CONFIRMED, coverage OPEN

Live `routers/aiRoute.js`, md5 `2b4e83785191f67eaf06fa801e739f50`, read on 181.
All three endpoints carry `AuthMiddleware` and **nothing else**, and scope on
`auth.company_uuid` alone:

- `aiRoute.post("/call/recap", AuthMiddleware, ...)` → `generateRecap({companyUuid, websiteUuid, callUuid: req.body.call_uuid, ...})`
- `aiRoute.post("/call/recap/get", AuthMiddleware, ...)` → `getStoredRecap(companyUuid, callUuid)`
- `aiRoute.post("/call/recap/update", AuthMiddleware, ...)` → `updateRecap({companyUuid, callUuid, ...})`

**Control:** `routers/mediaRoute.js:27` in the same dist *does* carry
`RequirePermission("reports.action.call_recording_listen", {...})`, so the
absence on these three is real. Confirmed: **any signed-in person can read,
generate and overwrite the recap of any call in their company**, including calls
they were never on.

After the patch, a refusal returns no call content — `AiRecapScopeGuard.js`
answers a bare `{success:false, message}` with no `result`. Verified by reading
`backend-patches/c2-ai-recap-scope/install/AiRecapScopeGuard.js`.

**Other call-content endpoints outside BOTH narrowings — OPEN.** Searched the
live dist for call-content surfaces and found these still scoped by company
only, untouched by `c2-ai-recap-scope` or `c2-recordings-scope`:

| Surface | Where | Covered? |
|---|---|---|
| transcripts | `contactRoute.js:75` `/activity-call-transcription/save` | **no auth at all** — see §9 |
| call activity | `contactRoute.js:71` `/activity-call/save` | **no auth at all** — see §9 |
| video recordings | `videoRoute.js:19` `/save-recording` | **no auth at all** — see §9 |
| voicemail-to-email | `smsV1Route.js:41` `/webhook/send-voicemail` | **no auth at all** — see §8 |
| meeting recordings | `smsV1Route.js:71` `/webhook/meeting/save-recording` | **no auth at all** |

I did not reach sentiment, coaching notes, search or export surfaces, or
websocket/event payloads and notification e-mail bodies carrying recap text.
Those are **NOT RUN**, not "clear".

### 6 · Call-report routes (e13): CONFIRMED, with a correction the builder owed

**The key exists and resolves.** `reports.action.call` occurs in the live dist at
`routers/TenantRouter/tenantReportSchedules.js:17` (`const canReport =
RequirePermission("reports.action.call")`, used 9 times in that file) — so it is
already in production use, not new. It is **not** in
`constants/workdayPermissions.js`; that list is the *workday* key set, a
different thing, and `RequireWorkdayPermission`'s module-load throw does not
apply to it. `node --check routers/TenantRouter/tenantReportSchedules.js` on
181 → exit 0: **nothing throws at module load.**

**Which roles hold it — established, with a control.** The trees are nested under
`plan_features`; my first query used `$.reports.action.call` and returned NULL
for everything *including the control*, which is exactly the shape of a false
absence. Corrected to `$.plan_features.reports.action.call`:

| Source | holds `reports.action.call` | control `call_recording_listen` | negative control |
|---|---|---|---|
| `roles.permission` (4 predefined rows) | no `reports` node at all | same | — |
| `role_features` (51 rows) | **24** | **24** | `zzfakekeyzz` **0** |
| `custom_roles` (16 rows) | **14** | 14 | — |

Per system role in `role_features`: AGENT / MANAGER / SUB-ADMIN each have
**9 rows with no `reports` node**, 1 `false`, 1 `true`, 6 `true`. ADMIN has no
row and does not need one — `helpers/permissionTree.js:165`,
`if (systemRole === "ADMIN") return { ok: true, reason: "owner" }`.

**The correction.** `evaluatePermission` treats an absent key as
`{ok:false, reason:"missing"}` — the same as an explicit `false`. Live user
counts on 181: ADMIN 83, MANAGER **4,009**, AGENT 25, SUB-ADMIN 74; 29 users sit
on a custom role and all 29 hold the key `true`. So flipping these sixteen
routes from report to enforce would refuse **every MANAGER, AGENT and SUB-ADMIN
whose plan is one of the nine with no `reports` node** — potentially most of
4,108 non-owner users. e13 ships in report (`const mcmShadow = { mode: "report" }`),
so nothing refuses today and this is not a live defect. Filed as **D-A8**: the
blast radius must be measured per plan and the missing trees backfilled before
anyone considers `PERMISSION_ENFORCE=enforce`.

### 7 · `db_name` on `req.auth`: the voicemail lane is wrong

Settled from the live bytes, `middlewares/AuthMiddleware.js`, md5
`619767eb1df2a1d3e9f312b351f70e28` on 181.

Authenticated branch, line 222:

```js
let response = Object.assign(Object.assign({}, user.toJSON()), user.toJSON()?.company ?? {});
const domain = response?.company.db_name.replace("mcm_", ")...   // line 224
...
delete response["company"];
req.auth = response;
```

`db_name` is an attribute of the included `company` (it is named in the include
attribute list at line 84), the company object is spread **into** `response`, and
only the nested `company` key is deleted afterwards. So **`req.auth.db_name` IS
set** on this branch. C1's reading is right; the voicemail lane's contrary claim
is refuted.

Guest / aiBot branch, lines 237-243:

```js
req.auth = Object.assign(Object.assign({}, decoded), { first_name, last_name, token });
```

`req.auth` is the JWT payload. **No `db_name`, no `company_uuid` unless the token
carries one.** Both packages must therefore behave correctly when `db_name` is
`undefined`:

- `c1-guard-dist` — the guards it adds key on `company_uuid` / `systemRole`; an
  unresolved role is refused (`UNRESOLVED_CALLER`, `no_tree`). Fail-closed.
- `c10-voicemail-access` — graded in §8.

## 8 · Voicemail access (branch B) — mostly sound, three things to grade

All 13 `live-bytes` files re-hashed on 181 at 17:5xZ: **13/13 match** (7 in
default-api `dist`, 6 in `/var/www/prod/tenant-api/dist`). The replicas are real.

**What I verified myself**

- **List filters run IN THE QUERY.** `install/tenant-api/tenantVoicemailScope.js:119`
  `listWhereFor()` returns a sequelize fragment, and
  `patch_tenant_api_voicemail_access.py:88` splices it into `callHistoryQuery`
  immediately before `CallsHistory.findAndCountAll(callHistoryQuery)` (anchor at
  line 113). So counts and paging are narrowed too, and `msg_<uuid>.wav` names
  are never handed to a caller who may not have them. This was the load-bearing
  question and it holds.
- **Fail-closed shapes.** `reach.unresolved === true` → `"none"`; no extensions →
  `"none"`. Never "everything".
- **`configure` never grants listening.** `voicemailScope.js:291,302` refuse with
  `configure_not_listen` — a distinct reason, not a silent allow.
- **Legal hold → 409, not 403** (`voicemailScope.js:252`), correctly separating
  "understood and refused on state" from "not allowed".
- **`VOICEMAIL_SCOPE_ENFORCE` is report by default**, in all four places it is
  read (`patch_tenant_api…:89,106,131,178`); only the exact word `enforce`
  refuses.
- **The lane's own honesty section (§7) is accurate** on five of six points.
  Point 6 — "`req.auth` does not carry `db_name`" — is **wrong**; see §7 above.
  On the guest/aiBot branch it genuinely is absent, and the voicemail guard
  refuses an unresolved caller, so the package still fails closed there.

**Webhook reachability — measured, read-only, and it is bad**

`smsV1Route` is mounted at `/api/v1` (`default-api/dist/app.js:216`), so the
route is `POST /api/v1/webhook/send-voicemail` with **no auth**
(`routers/smsV1Route.js:41`). Reachability from the public internet:

- default-api binds `*:3000`, and `iptables -S MCM-APP-PORTS` DROPs NEW
  connections to 3000-3022 from everything except loopback, `104.194.8.181/32`
  and `172.16.0.0/12`. So the **port** is closed.
- But nginx on 181 serves `server_name api2.mycountrymobile.com`
  (`/etc/nginx/conf.d/ucaas-lb.conf:164`) and its `location /` (line 294)
  `proxy_pass http://127.0.0.1:3000` (line 306) with **no allowlist and no auth**.
- **Control that the edge-block mechanism exists and works:** the same file
  returns 403 for `^/api/(purchase-did|didw/order)/?$` (line 291) and 404 for
  `^/api-docs(/|$)` unless `$apidocs_allowed` (line 281). Nothing blocks the
  webhook paths.

So `POST https://api2.mycountrymobile.com/api/v1/webhook/send-voicemail` is
reachable by anyone on the internet, and so are the five routes in §9.
**I sent no request** — this is derived from the running configuration, not from
a behavioural probe, and it should be confirmed with one curl from an outside
address before anyone acts on it.

**The three open decisions, graded (not fixed)**

1. **Voicemail DELETE becomes a second permission.** Correct as security, wrong
   as a rollout. In enforce, every non-admin loses "delete my own voicemail"
   until the key is minted (README step 0). **Grade: do not flip step 7 before
   step 0 is verified on live role trees**, and given §6's finding that 9 of 17
   plans have no `reports` node at all, assume the same gap exists for a brand
   new `voicemail.*` key. The README's offered alternative (allow `delete` when
   `own` is true) is the safer default and I would take it.
2. **Two spellings of the listen key.** The package accepts both
   (`voicemail.action.listen` and `voicemail.action.mailbox_listen`) plus a flat
   `listen`. `holds()` (`voicemailScope.js:156-161`) returns true if **any** of
   the three is `true`. **Grade: acceptable but note the asymmetry** — there are
   three ways to say yes and no way to say no. A tree holding
   `voicemail.action.listen: false` and `voicemail.action.mailbox_listen: true`
   grants. Filed as **D-B1** (low): pick one canonical spelling before enforce,
   or make an explicit `false` on either spelling win.
3. **`POST /api/tenant/voicemail/actions` un-narrowed.** Confirmed from the
   package: it is not touched. It leaks assignee / resolved / note per
   `call_uuid`, not audio or text. **Grade: acceptable to ship, must be on the
   board.** It is, in the lane's own §7.

**`npm run test:core` on branch B: reproduced, exit 1, cause named**

```
npm run test:core   (origin/security/voicemail-access-20260921 @6c6567c4)
  -> exit 1    PATCH MARKERS FAILED. 81 checks, 5 failed.
```

All five are the same rule, `1.c every file the patcher writes has a way back`,
and all five belong to **unrelated lanes**: `patch_person_office_transfer.py`,
`patch_did_list_auth.py`, `patch_site_tenant_scope.py`,
`patch_greeting_in_use_guard.py`, `patch_tenant_bind_loopback.py`. None is a
voicemail patcher. **Control:** the same command on branch A
(`hangup-tenant-proof` @f11cd0be) gives `PATCH MARKERS OK. 203 checks, 0 failed`,
exit 0.

**The cause.** The two branches are divergent — `git merge-base --is-ancestor`
says A does not contain B, common ancestor `7ef90b1d`. Branch A carries a
**199-line extension to `scripts/test-core-regressions.mjs`** that branch B does
not (`git diff --stat` between the two tips over `scripts/`). B is running an
older marker checker, on a set of patchers that has since grown. The fix already
exists on A's side of the fork; rebasing B onto A's base clears it. The lane's
"5 pre-existing failures" report is accurate and not caused by its own work.

**What I did NOT run on branch B — NOT RUN, not "passing"**

- The §5 allowed/denied pair table end to end.
- The 9/9 mutant.
- The full patcher lifecycle (dry run / apply / re-apply / rollback / foreign
  tree) for `patch_default_api_voicemail_access.py` and
  `patch_tenant_api_voicemail_access.py`.
- Any check of `npx tsc -b --force` on branch B.

Branch B is therefore **CLAIMED, not CONFIRMED**. I ran out of budget before the
heavy half, and I will not promote a row on a read.

## 9 · Unauthenticated write routes: CONFIRMED, and there are five

All read on 181 from `/var/www/prod/default-api/dist`, `.bak` files excluded.

| Route | File:line | Guard |
|---|---|---|
| `POST /api/contact/activity-call/save` | `routers/contactRoute.js:71` | **none** |
| `POST /api/contact/activity-call-transcription/save` | `routers/contactRoute.js:75` | **none** |
| `POST /api/video/prosody/events` | `routers/videoRoute.js:18` | **none** |
| `POST /api/video/save-recording` | `routers/videoRoute.js:19` | **none** |
| `POST /api/v1/webhook/meeting/save-recording` | `routers/smsV1Route.js:71` | **none** |

**Controls, in the same files, so the absence is not a bad grep:**
`contactRoute.js` names `AuthMiddleware` 29 times, including lines 70 and 80 —
immediately either side of line 75. `videoRoute.js:17` uses `PrivateCallAuth`,
line 20 uses `RateLimit`, lines 21-22 use `AuthMiddleware` — four different
guards in a 6-line file, and lines 18-19 have none.

The builder named two of these. Three more sit beside them and nobody has filed
them. Severity HIGH: these write call transcripts, call activity and recording
metadata into a tenant's data with no proof of who is asking. What they can
write is bounded only by the controller's own validation, which I did not audit;
reachability is whatever nginx exposes at `api2.mycountrymobile.com` — I measured
the voicemail webhook's reachability (§8) but not these, so treat their
reachability as **NOT RUN**.

## New defects

### D-A1 · `b_leg_uuid` escapes the tenant proof — CRITICAL

`live-bytes/20260921-1403/esl-manager/lib/index.js` (pretty line 2292), unchanged
by e15:

```js
i = e.b_leg_uuid || e.bLegUuid || ge(a, r),
...
s = Array.from(new Set([t, a, i].filter(Boolean)));
```

e15 inserts `__mcmHangup.decide({data:e, requestedUuid:t, ...})` — **`t` only**.
The kill loop then runs `uuid_kill` over all three of `[t, a, i]`. `e.b_leg_uuid`
is a browser field; e14 does not stamp, validate or delete it, and the string
`b_leg_uuid` does not occur anywhere in the e15 guard snippet (**control:**
`data.domain` does occur there).

**Reproduction** (`auditor-attack.cjs` §A1, run against the real patched bundle
with `HANGUP_TENANT_ENFORCE=enforce MONITOR_QUEUE_ENFORCE=enforce`): send
`{uuid: <your own call in company A>, b_leg_uuid: <a live call in company B>}`.
`decide()` returns `{allow:true, reason:"own-leg"}` and never asks the switch
about the second uuid; the real patched kill loop then issues `uuid_kill` on
both. **Control:** the identical payload with the victim uuid in the `uuid`
field is refused, `reason:"tenant-mismatch"`.

Net effect: **the fix does not close the finding it was written for.** Any
signed-in user can still end any call on the platform, in full enforce, by
naming it in `b_leg_uuid` instead of `uuid`.

### D-A2 · (withdrawn) browser `allowed_queue_uuids` — LOW, hardening only

I set out to show a forged `allowed_queue_uuids: null` buys unlimited in-tenant
reach. The *guard* does accept it (`auditor-attack.cjs` §A2; **control:** `[]` in
the same position is refused). But `mcmMonitorScopeNow` (socket-api patched line
1313) has its own `try/catch` returning `{may_monitor:false, queue_uuids:[]}`, so
it cannot throw, so e14's assignment always fires and always overwrites. With
e14's `require_md5` pinning the base to an e09-applied file, the exploit is not
reachable. **Reporting it anyway as hardening:** e14 should `delete
data.allowed_queue_uuids` before writing, the way the monitor handler four lines
away does `delete data.endpoint_override`. Severity LOW. I am naming my own
failed hypothesis rather than dropping it.

### D-A3 · a browser-chosen `data.extension` wins "own leg" — MEDIUM

e14 stamps `requested_extension` and `supervisor_extension` but **not**
`extension` (**control:** it does stamp `data.domain`). e15 reads:

```js
const askedExt = ne(data.requested_extension||data.supervisor_extension||data.extension);
```

A token with a domain but **no extension** (an admin, say) stamps both of the
first two as `""`, and the browser's own `extension` is the third fallback. In
`HANGUP_IDENTITY_ENFORCE` report — the shipped default — e14 logs `would-refuse`
and lets the request through rather than returning.

**Reproduction** (§A3): `{domain: <yours, stamped>, requested_extension:"",
supervisor_extension:"", extension:"3640", allowed_queue_uuids:[]}` →
`{allow:true, reason:"own-leg"}` with zero reach. **Control:** the same payload
with `extension:""` is refused. Stays inside the tenant, but defeats the whole
`MONITOR_QUEUE_ENFORCE` reach rule. Closed only by
`HANGUP_IDENTITY_ENFORCE=enforce`, which D-A6 says cannot be flipped yet.

### D-A4 · e15 never checks that socket-api stamped the tenant — HIGH

e14 writes `data.tenant_proof = 'socket-api'`. `grep -rn tenant_proof` over the
whole package: **three hits, none of them a read** — the e14 write, a sentence in
`RESCUE-HANGUP-EVIDENCE.md`, and a key-name list in the harness. The e15 guard
compares the channel's real domain against `data.domain` and simply trusts that
`data.domain` came from a token.

It does today, *because e14 is applied*. But e15 and e14 live on different
services with independent rollbacks (README §4 rollback table undoes 15 then 14;
nothing prevents undoing 14 alone), and step 17 flips `HANGUP_TENANT_ENFORCE`
independently. In that configuration the browser sends its own `domain`, it
matches the victim's channel, and the guard allows — while writing a log line
that reads exactly like a legitimate allow.

The builder's own §11 "either half alone" check tested `domain: undefined`. It
never tested the browser **setting** `domain`, which is the case that matters.
Cheap fix (not mine to make): refuse unless
`String(data.tenant_proof) === "socket-api"`, gated on `HANGUP_TENANT_ENFORCE`
like everything else.

### D-A5 · `remove-call-conf` is a second, wholly unguarded kill path — HIGH

socket-api decoded line 726-734 loops over nine events. `remove-call-conf` gets
no stamp of any kind. esl `removeCallToConf` (pretty 2060):

```js
static async removeCallToConf(e) {
  const n = e?.fsServer,
    t = { command: "uuid_kill", arg: `${e?.uniqueId} NORMAL_CLEARING `, fsServer: n };
  o.ESLController.event(t);
}
```

No tenant read, no channel read, no guard. `uniqueId` is browser-supplied.
**Control:** the same file's `confMemberControl` *is* stamped in socket-api
(line 745-752) and refuses a blank domain/extension — so the absence here is a
real gap, not a bad grep. Neither e14 nor e15 covers it. Reproduction is the
same socket emit with `event = "remove-call-conf"`, `data = {uniqueId: <victim>}`.

### D-A6 · in enforce, a refused hang-up button does nothing and says nothing — MEDIUM (usability/safety)

Confirmed as the builder reported. None of the six emitters passes socket.io's
ack callback, so `_ack` is `undefined` and the `401` is dropped on the floor.
Graded: fine in report, **blocking for `HANGUP_IDENTITY_ENFORCE=enforce`**.

### D-A7 · `ownByTracked` can be spoofed across companies when the tracked row has no domain — LOW/MEDIUM

e15 step 3: `ownByTracked = mine && trackedExt===askedExt && (!trackedDomain ||
trackedDomain===askedDomain)`. When the tracked record has no `domain`, the
domain test is skipped entirely and a bare extension match allows the kill — on
the branch where the tenant could **not** be proven. Extensions are 3-6 digits
and are reused across companies. Reachable only when `show channels` and
`X-Domain` both come back empty. I could not establish read-only whether tracked
records always carry a domain, so this is reported as a risk, not a proven
exploit.

### D-A8 · flipping e13's sixteen routes would refuse most non-owner users — HIGH (rollout)

See §6. Nine of seventeen `role_features` rows per system role carry no
`reports` node, and `evaluatePermission` treats absent as refused. 4,108
non-owner users live on 181. e13 ships in report, so this is a rollout blocker,
not a live defect. Measure per plan and backfill before `PERMISSION_ENFORCE`.

### D-B1 · three ways to grant the voicemail listen key, none to deny it — LOW

`voicemailScope.js:156-161`. See §8 decision 2.

## Post-deploy live procedure

Nothing below is approved. This is what **I** would run, after the owner
approves a deploy, before writing CONFIRMED against any hang-up row. It needs
**two disposable companies** (call them ALPHA and BETA, created for this and
deleted after) and **two real handsets**, one registered in each.

**The control comes first, always.** A refusal only means the guard works if the
same shape succeeded a minute earlier.

1. **Prove the bytes are the ones you shipped, not a name.**
   `md5sum /opt/esl-manager/lib/index.js /var/www/prod/socket-api/dist/src/index.js`
   on 181 must equal the post-apply md5s the patcher printed. Then
   `systemctl show -p ExecMainStartTimestamp esl-manager` and
   `stat -c %y /opt/esl-manager/lib/index.js` — **the process must be newer than
   the file.** Compare timestamps, never pids.

2. **CONTROL, ordinary hang-up.** ALPHA's handset calls ALPHA's other extension.
   The agent presses their own red button. It must hang up. (This is the SIP BYE
   path and must keep working in every mode — if it breaks, the fault is an
   outage, not the guard.)

3. **CONTROL, supervisor rescue inside one company.** ALPHA's supervisor ends
   that same call from the campaign board (the one button that sends `rescue`).
   Expect: call ends; one `"kind":"hangup-tenant","decision":"allowed"` line in
   `journalctl -u esl-manager`.

4. **THE ATTACK, and the whole point.** From ALPHA's browser, with ALPHA's real
   session, emit `call-hangup` naming a live call in **BETA** in the `uuid`
   field. In report: call ends, and a `"decision":"would-refuse",
   "reason":"tenant-mismatch"` line appears. In enforce: **BETA's call must stay
   up** and the line must say `"decision":"refused"`.

5. **THE ATTACK D-A1 DESCRIBES, which today succeeds.** Same browser, same
   session: `{uuid: <ALPHA's own live call>, b_leg_uuid: <BETA's live call>}`.
   Today both die. **This must be re-run after D-A1 is fixed, and BETA's call
   must survive.** Until that test passes, no hang-up row may be marked
   CONFIRMED.

6. **D-A5.** Same browser: emit `remove-call-conf` with
   `{uniqueId: <BETA's live call>}`. BETA's call must survive. It will not today.

7. **D-A4.** Roll back only `apply-socket-hangup-identity.sh`, leave
   `HANGUP_TENANT_ENFORCE=enforce`, and repeat step 4 with the browser setting
   `data.domain` to BETA's domain. BETA's call must survive. It will not today.

8. **Reach, only after the tenant half is clean for a full working day.**
   ALPHA supervisor of queue SALES only: end a live SALES call (**must work** —
   this is the control) then a live SUPPORT call (**must refuse** in enforce,
   with `"gate":"MONITOR_QUEUE_ENFORCE","reason":"queue-not-in-reach"`). Both
   queue ids must be real 24-hex ObjectIds, or both halves refuse and the test
   proves nothing.

9. **The refusal must be visible.** With `HANGUP_IDENTITY_ENFORCE=enforce`,
   watch the browser: today the button does nothing and says nothing (D-A6).
   Do not flip that switch until the six emitters send an acknowledgement.

10. **Voicemail.** ALPHA user AMARA, listen grant, no delete key: play her own
    message (**control, must work**), play a SUPPORT group message she holds a
    grant for (**must work**), play a message in a group she does not reach
    (**403**), delete one (**403 `delete_needs_grant`**). Then the same four
    from BETA's session against ALPHA's messages — all four must refuse.

11. **Then delete both companies.** Nothing in this procedure may be run against
    a real customer's call.
