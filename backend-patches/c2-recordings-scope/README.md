# C2 · Recordings and voicemail — wiring the decision to the live endpoints

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE.** Nothing in this directory
has been installed, restarted or run on any live host. 104.194.8.181 was
read-only throughout: files, logs and `SELECT` only, no write of any kind.
Status: **TESTED**. Nobody here writes CONFIRMED.

Branch `security/c2-recordings-wiring-20260921`, based on
`security/c1-c2-c3-role-scope-20260921` (tip `419d68d4`).

---

## 1 · What was already true, and what this adds

The decision layer was written and tested in the previous lane
(`src/lib/account-role-model.ts` — `recordingQueueFilter`,
`decideRecordingAccess`, `decideMailboxAccess`). **Nothing on 181 called it.**
A tested decision that no endpoint consults is a document, not a control. This
package is the wiring.

### The endpoints, from the live dist on 104.194.8.181

| # | What | Live file:line | What it checked before |
|---|---|---|---|
| 1 | `GET /api/media/:uuid/:type/:file_name` — play / download | `default-api/dist/routers/mediaRoute.js:27` | company only |
| 2 | ... its handler | `default-api/dist/controllers/Media/MediaController.js:223`, the check at `:244` | `callerCompanyUuid !== requestedCompanyUuid` → 403, then **redirects to a signed media URL** at `:261` |
| 3 | `DELETE /api/media/delete` | `mediaRoute.js:68`, handler `MediaController.js:373` | `fileBelongsToCaller` — company / own uuid, no role check |
| 4 | `GET /api/media/direct/:uuid/:type/:file_name` | `mediaRoute.js:67` | no login; `recording` and `voicemail` already refused there (B-NEW-3) — **left alone** |
| 5 | `POST /api/v1/report/call-list` etc. — the recording and voicemail lists | `tenant-api/dist/repositories/CallListRepository.js:286` and `:655` | `resolveCallLogScope` → `all` or `own`; **no queue tier at all** |
| 6 | `POST /api/v1/report/call-history` | `CallListRepository.js:1156` | `accountcode` only |
| 7 | `POST /api/v1/report/history/:uuid` — one call, with its recording file name | `CallListRepository.js:2778` | **nothing.** It is handed `authUser` and never reads it. `WHERE sipcall_id = :uuid` |
| 8 | `GET /api/v1/report/history/delete/:uuid` | `CallListRepository.js:3107` | **nothing.** Same shape |
| 9 | voicemail messages | the same rows, `is_voicemail = 1`, played through #1 with `type=voicemail` | the tree key on #1 fires **only** for `type === "recording"`, so voicemail playback carried authentication and nothing else |

**The signed URL matters.** #2 finishes with `response.redirect(signedUrl)`. The
guard therefore has to run *before* the handler, because once the URL is minted
and handed over there is nothing left to refuse. §1.2 of the harness asserts
exactly that ordering on the patched bytes.

### Is a file name guessable?

Measured on 181, in the tenant schema holding the most recordings
(`mcm_1785312032037`, 187 files): every one `.wav`, names 40–44 characters,
**167 of 187 begin with a 36-character uuid**. So a name is not brute-forceable
— but every call-list endpoint hands names out, and #7 handed out anybody's.
That is why the check binds the **row**, not the name.

---

## 2 · What was re-measured before anything was written

Read-only on **104.194.8.181**, 21 September 2026. Every zero has a control.

| What | Measured | Control |
|---|---|---|
| tenant schemas with `call_history` | **83** | — |
| columns named `queue_uuid` | **0** | `recording_file` **83**, `forward_type` **83**, `forward_value` **83**, `members` **83** |
| columns named `user_uuid` | **0** | `extension` **83**, `accountcode` **83** |
| negative control `zzqqnothere` | **0** | — |
| calls with `forward_type='QUEUE'` | **2,543** across **23** schemas | negative control `forward_type='ZZQQ'` **0** |
| ... of those, with a recording | **112** | — |
| `forward_value` on every one of the 2,543 | **24-hex ObjectId shaped** | — |

So the brief's correction holds: a call names its contact centre with the
`forward_type`/`forward_value` pair, the queue id is a Mongo `_id`, and the
queue branch is exercised by real customer data rather than hypothetical.

---

## 3 · The shape of the fix

```
install/recordingScope.js          the pure decision - no database, no express
install/RecordingScopeService.js   default-api: reach (MongoDB) + call row (tenant-api)
install/RecordingScopeGuard.js     default-api: the express guard
install/tenantRecordingScope.js    tenant-api: where-clause builder + row guard
install/recordingRowHandler.js     tenant-api: the binding lookup
live-bytes/                        the real dist bytes read off 181, with MD5SUMS
patch_default_api_recording_scope.py
patch_tenant_api_recording_scope.py
rollback-default-api-recording-scope.sh
rollback-tenant-api-recording-scope.sh
source/                            bundle + patch from my own backend worktrees
tests/lifecycle.test.cjs           the tenant half, both bases, in the core gate
```

### The tenant half has TWO accepted bases (22 September 2026)

`CallListRepository.js:286` and `:655` are the SAME block twice. At 11:55:26 on
22 September an office developer put a self-only clause in front of **one** of
them and restarted tenant-api, so 181 left `018c9bfc` for `c5ed107e`. The
patcher now matches the invariant **tail** inside an `if (` whose head is
either empty or that clause, requires the total across both shapes to be
exactly 2, and carries each occurrence's own head through **byte for byte**.
Both bases are pinned; no hash was deleted. The measured ladder is in
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §2.2 and replayed by
`scripts/prove-deploy-chains.sh` §2b.

`patch_tenant_api_recording_scope.py` is **two-phase in both directions**.
Phase one checks every pin and every anchor count on every target and every
`utils/` destination and writes nothing anywhere under the root; phase two
backs up and writes, all or nothing. It records
`.mcm-recording-scope-manifest.json`, and `--rollback` restores only what that
manifest says it installed, verifying every backup's md5 **before** restoring
one. `--check` is the default and says so; `--package` names the directory
holding `install/` when the patcher is fed over stdin.

**The reach is resolved on the server, always.** default-api asks c1's
`QueueDutyScopeService` which contact centres the caller belongs to and which
of those they may watch. Nothing reads a queue list out of a request body. If
that lookup is unavailable or throws, the reach is `unresolved`, which fails
**closed** — it never reads as "reaches nothing", which would refuse the attack
and the control alike and look like a working guard.

**The list filter is in the query.** `listWhereFor` returns OR branches that go
into the sequelize `where` before `findAndCountAll`, not a filter over the page
that came back. `[]` narrows to **nothing**; only company-wide reach gets
`null`, meaning no narrowing.

**Voicemail is two grants.** `voicemail.action.configure` and
`voicemail.action.listen` are separate keys. Holding one never implies the
other. A person's own mailbox is always theirs to hear.

**Delete is admin-level.** Account owner or company administrator, nothing
else — a supervisor may hear their queue's call and may not destroy it — and
the refusal is written down.

### The switch

One variable, `RECORDING_SCOPE_ENFORCE`, default **`report`**.

| Value | Behaviour |
|---|---|
| unset, or anything but the exact word | **report**: logs `would have refused` with the reason and the caller, request goes through |
| `enforce` | refuses with 403 and a plain-English message, and records the refusal |

`scopeMode` accepts only the exact string `enforce`, so a typo cannot silently
start refusing customers. The harness checks that (§5.4–5.6).

### The audit trail

A refusal in enforce mode goes to `AuditLogService.record` with
`outcome: "failure"` and `status_code: 403`. That is C9's shape
(`backend-patches/default-api/audit-outcome`, branch
`build/c7-c9-c14-20260921`). **C9 is not on this branch**, so the call is made
through a seam: if the service is absent the guard still writes the one-line
refusal to the log and carries on. It does **not** edit
`middlewares/AuditTrail.js`, which the C1 package also ships — one builder per
file. `MEDIA_RULES` there still only fires for `type === "recording"` and does
not yet carry `record_rejections`; extending it is C9's lane, not this one.

---

## 4 · Deploy ORDER — a procedure, not permission

**Nothing below is approved.** DEPLOY IS NOT APPROVED for this programme.

| # | What | Why here |
|---|---|---|
| **0** | `backend-patches/c1-role-model` steps 0–3, including `services/QueueDutyScopeService.js`. | This guard resolves the caller's reach through it. Without it every reach is `unresolved` — which in **report** mode is only noise in the log, and in **enforce** mode refuses everybody who is not an owner or a company admin. **Do not flip to enforce before c1 step 2 has landed.** |
| **1** | tenant-api first: `python3 patch_tenant_api_recording_scope.py` (dry run), read it, then `--apply`. Restart tenant-api. Watch 60 seconds. | default-api's guard calls tenant-api's new `report/recording-row`. If the server half is not there yet, every call-row lookup fails — closed. tenant-api before default-api, always. |
| **2** | `python3 patch_default_api_recording_scope.py` (dry run), then `--apply`. Restart default-api. Watch 60 seconds. | A module-load throw shows in `pm2 logs` and nowhere else. If the API does not come up, go straight to rollback. |
| **3** | Leave `RECORDING_SCOPE_ENFORCE` unset. Watch `grep 'recordingScope: report mode'` under real traffic for a full working day. | This is the whole point of report mode. A jump means somebody's real job is wider than their membership says, and that must be seen before it refuses them. |
| **4** | Only then: `RECORDING_SCOPE_ENFORCE=enforce`, restart both, run every pair in §5. | This is the step that actually closes C2. |

### Rollback

1. `RECORDING_SCOPE_ENFORCE=report` (or unset it), restart. **Touches no file.**
   Undoes step 4 completely.
2. `bash rollback-default-api-recording-scope.sh` then
   `bash rollback-tenant-api-recording-scope.sh`, restart both. Each verifies
   the backup's md5 against the original before restoring, refuses a file that
   does not carry `MCM_RECORDING_SCOPE_V1`, and removes the modules it added.
   Proven to return every file byte-identical to the live original.
   For the tenant half, **prefer the patcher's own
   `python3 patch_tenant_api_recording_scope.py --rollback`**: it restores only
   what `.mcm-recording-scope-manifest.json` records, and it refuses a file that
   is no longer the one it installed — so it will not silently discard a LATER
   package's edit, which the shell script would. Run it BEFORE the internal-auth
   requirer's own undo, never after.
3. Nothing here drops a column, deletes a row or rewrites history. There is no
   database restore to plan for.

---

## 5 · The live pairs an auditor should run after deploy — NOT run here

Two handsets and a disposable company were not approved, so **no live pair was
fired**. Nothing in this package claims a live result.

Use **disposable test accounts in a disposable company** and delete them
afterwards. Never change a real customer's role, PIN or credentials to run a
proof.

Set up: one company. Contact centres **SALES** and **SUPPORT** (24-hex
ObjectIds). **S** supervises SALES only. **G** is an agent in SALES with
extension 2009. **B** is an ordinary person with extension 3002 and at least
one call of their own. **O** is the account owner. Make one recorded call into
SALES (`fS`) and one into SUPPORT (`fT`), and note their file names from the
call list.

### Run every CONTROL first, BEFORE deploying

Each must already return 200. If a control fails before the change, the change
is not what produced the 403.

| # | Call | Expect |
|---|---|---|
| 1 | as **S**: `GET /api/media/<company>/recording/<fT>` | **403** "That call is not in a contact centre you look after." |
| 2 | **CONTROL** as **S**: `GET /api/media/<company>/recording/<fS>` | **200/302** |
| 3 | as **B**: `GET /api/media/<company>/recording/<fS>` | **403** "You can only open recordings of your own calls." |
| 4 | **CONTROL** as **B**: the same for B's own call's file | **200/302** |
| 5 | **CONTROL** as **O**: either file | **200/302** |
| 6 | as **S**: `POST /api/v1/report/history/<fT's sipcall_id>` | **403** |
| 7 | **CONTROL** as **S**: the same for fS's sipcall_id | **200** |
| 8 | as **S**: `GET /api/v1/report/history/delete/<fS's sipcall_id>` | **403** "Only an account owner or a company administrator can delete a call recording." |
| 9 | **CONTROL** as **O**: the same call | **200** |
| 10 | as **S**: `POST /api/v1/report/call-list` with `type=recording` | a page containing fS and **not** fT |
| 11 | **CONTROL** as **O**: the same body | a page containing **both** |
| 12 | as **B** with `configure` but not `listen`: `GET /api/media/<company>/voicemail/<group mailbox file>` | **403** |
| 13 | **CONTROL** the same person with the `listen` grant | **200/302** |
| 14 | **CONTROL** as **B**: a message in B's **own** mailbox, no grant at all | **200/302** |

Then: `SELECT outcome, status_code, action FROM company_audit_logs ORDER BY id
DESC LIMIT 20` must show `outcome='failure'` rows for 1, 3, 6, 8 and 12.

### The negative control for the whole exercise

Before step 4 of the deploy order, with the switch still on `report`, run #1.
It must return **200/302** and write a `would have refused` line. If it already
403s in report mode, something other than this guard is refusing.

---

## 6 · What this package does NOT close

Stated plainly so nobody reads a gap as a fix.

1. **The tenant-api list filter is only as strong as one firewall rule.**
   `middlewares/TenantAuthMiddleware.js` takes the caller's company, uuid,
   extension and **role** straight from request headers with no token check,
   and tenant-api listens on `*:3001`. On 181 the `MCM-APP-PORTS` iptables
   chain DROPs new connections to 3001 from everything except `127.0.0.0/8`,
   the host itself, `172.16.0.0/12` and `lo` (read 21 Sep 2026). So it is not
   reachable from the internet today. The queue-reach header this package adds
   is exactly as trustworthy as `x-user-role` already is, and no more. **That
   is why the play and download checks are ALSO enforced in default-api, which
   is the internet-facing service.** The header trust itself is a separate
   finding and is not fixed here.
2. **`POST /report/call-history` (#6) is not narrowed.** It scopes on
   `accountcode` only and has no `resolveCallLogScope` call to extend; adding
   one is a behaviour change to a different screen's endpoint and belongs with
   whoever owns it.
3. **The `callGraph` scope site** (`CallListRepository.js:2415`) is left as it
   is. It is a chart, not a recording list.
4. **Live monitoring** still has no role or queue check anywhere on it
   (socket-api → NATS → esl-manager). An environment variable cannot fix that
   one; see the note in `src/lib/account-role-model.ts`.
5. **No live result.** Everything above is tested against the real compiled
   bytes in a harness. None of it has been installed anywhere.

---

## 7 · Every test command and its real exit code

Exit codes were redirected to a file and echoed, never read through a pipe.

```
npm run test:core                                        -> 0
  (includes recordings-scope-test.cjs: 59 checks, 0 failed)
node tests/recordings-scope-test.cjs (standalone)        -> 0    56 checks
MCM_C2_MUTANT=1 node tests/recordings-scope-test.cjs     -> 1    13 failed
node tests/patch-marker-rollback-test.cjs                -> 0    29 checks
bash <the patcher exercise>                              -> 0    dry run, apply,
      idempotent re-apply, refuses a foreign file, rollback to byte-identical
npx tsc -b --force (this repository)                     -> 0
tsc --noEmit (default-api, base 97553ab)                 -> 2    42 errors
tsc --noEmit (default-api, with this change)             -> 2    the SAME 42, diffed identical
tsc --noEmit (tenant-api, base 3e4def9)                  -> 2    4 errors
tsc --noEmit (tenant-api, with this change)              -> 2    the SAME 4, diffed identical
```

The mutant run is the one that matters: with the guard taken out of the chain,
**every ATTACK assertion fails and no CONTROL does**. A suite that cannot tell
the difference proves nothing.

---

## 8 · Follow-up, 22 September 2026 — the reach lookup is no longer per request

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE.** 104.194.8.181 was read-only
throughout: files, logs, `ss`, `pm2 describe` and `SELECT` only. Status:
**TESTED**. Nobody here writes CONFIRMED.

### What was wrong

`services/TenantApiService.js` carries the recording-scope splice this package
wrote, and that splice awaits `RecordingScopeService.listenReachOf(user)` before
**every** proxied call to `report/call-list`, `report/phone-call-list`,
`report/local-call-list`, `report/call-history`, `report/history` and
`report/recording-row`. `listenReachOf` is `queuesOf` + `watchableQueuesOf` —
**two MongoDB round trips per request**.

`report/phone-call-list` alone was **20,581 requests on 181 on 21 Sep 2026** and
10,880 by noon on 22 Sep (`/var/log/nginx/api_access.log`, read on 181).

Both caches in `RecordingScopeService.js` stored the resolved **value**, so a
cold key stampeded: 23 requests arriving together each issued their own query.
§10 of `docs/INCIDENT-API-SLOWDOWN-2026-09-22.md` named that shape and did not
fix it. This is the fix.

### What changed

`patch_default_api_reach_cache.py` — dry run by default — makes four anchored
edits to `services/RecordingScopeService.js` and **writes nothing else**:

| | |
|---|---|
| `DB_NAME_INFLIGHT` | the `Company.findOne` in flight for a company, so N concurrent misses cost one query. Cleared the moment it settles, so a transient error is never pinned |
| `REACH_CACHE` | keyed by company **and** person, holding the **in-flight promise**, not the answer |
| `MCM_REACH_CACHE_MS` | the TTL in milliseconds. Unset or unreadable → **45000**. Capped at 300000. **`0` turns the cache off**, which is phase 1 of the rollback and touches no file |
| `resolveReachOf` | the old uncached body, kept whole, so `MCM_REACH_CACHE_MS=0` runs exactly today's code |
| `invalidateReach` / `invalidateCompanyReach` | the cheap hooks for a membership change. **Nothing on 181 calls them yet** — the membership writes live in another lane's files and one builder owns a file. The TTL is what bounds staleness today |

**A failure is never cached.** An `unresolved` reach drops its own entry as soon
as it resolves, so the next request asks again. That is exactly today's
behaviour on a lookup error, which in report mode is a log line and nothing else.

**The staleness this buys, stated plainly.** For up to 45 seconds a person
removed from a contact centre keeps the reach they had. In **report mode**, which
is where this guard is today, that changes nothing at all — the header is
recorded, not enforced. Before `RECORDING_SCOPE_ENFORCE=enforce`, decide whether
45 seconds is acceptable, or set `MCM_REACH_CACHE_MS` lower, or wire
`invalidateReach` into the membership write.

### The position it is pinned to — 181, read-only, 22 Sep 2026 12:0x UTC

| File | md5 | mtime | This patcher |
|---|---|---|---|
| `services/RecordingScopeService.js` | `62cc05ee5fd90425ae06f5c4ad9623ff` | 09:25:34 | **rewrites** it → `561dc40fe2b6397f5ad6f7d98c28249b` |
| `services/TenantApiService.js` | `2d75e283ee9b70df839b0b2c48a0f8d9` | 10:49:45 | **reads only**, and REFUSES if it has moved |

Those bytes are pinned in `live-bytes-20260922/` with their own `MD5SUMS`.

**The caller is checked because its position is unusual.** `TenantApiService.js`
was written at **10:49:45** and pm2 reports default-api `created at
2026-09-22T09:36:16`. The file is newer than the process, so **the internal-auth
edit at 10:49 is on disk and is NOT in the running process**. A patcher that
measured a cost against bytes nobody is running would be measuring nothing, so
the md5 and both markers are verified before anything is written, and a mismatch
refuses **without touching the file** — proven by a rig test, because the first
draft of this patcher reported the refusal and patched anyway.

### Rollback, two phases

1. `MCM_REACH_CACHE_MS=0`, restart. **Touches no file.** Every request pays for
   its own lookup again, which is the behaviour before this change.
2. `bash rollback-default-api-reach-cache.sh` (or `--rollback` on the patcher).
   Verifies the backup's md5 against `62cc05ee…`, refuses a file without the
   marker, and refuses a backup it does not recognise.

### `QueueDutyScopeService` — checked, and deliberately not edited

Its own callers were traced in the live dist on 181:

* `middlewares/WorkdayPermissionGuard.js:122` calls `reachFor` **only when the
  route passes a queue id**. `callQueueRoute.js:40` mounts
  `/agent/duty/list` as `RequireWorkdayPermission("reports.agents.view")` with
  no `queue` option, so **`/agent/duty/list` never reaches Mongo through this
  service** — despite being third in the slow-request ranking.
* `controllers/AuthController.js:86` (`monitorScopeForSocket`) calls `queuesOf`
  + `watchableQueuesOf` once per socket scope mint, not per API request.

So the only per-request caller is `listenReachOf`, and a cache placed there
covers it. `QueueDutyScopeService.js` belongs to the `c1-guard-dist` lane and is
left alone: one builder per file.

### Tests, with their real exit codes

Exit codes were redirected to a file and echoed, never read through a pipe.

```
node tests/reach-cache-bench.cjs                          -> 0   25 checks, 0 failed
MCM_REACH_BENCH_MUTANT=1 node tests/reach-cache-bench.cjs -> 1   3 failed, as required
node tests/patch-marker-rollback-test.cjs                 -> 0   341 checks, 0 failed
node tests/deploy-order-matches-rc2-test.cjs              -> 0   339 passed, 0 failed
bash scripts/prove-deploy-chains.sh                       -> 0   677 checks, 0 failed
npx tsc -b --force                                        -> 0
```

`prove-deploy-chains.sh` is the one that matters for the ORDER. It drives this
package at its real position on a replica of 181's bytes and prints

```
c2-recordings-scope reach-cache  services/RecordingScopeService.js  62cc05ee -> 561dc40f
```

with `node --check` on the result, the completeness check green at 259 passed /
0 failed, and the replica byte-for-byte back after all 65 rollbacks run in
exact reverse.

The benchmark measures the real compiled module, not a model of it: it counts
`queuesOf` / `watchableQueuesOf` / `Company.findOne` calls through a stub that
increments a counter, against the **unpatched** live bytes and the **patched**
ones side by side.

```
BEFORE  23 simultaneous requests -> 23 queuesOf + 23 watchableQueuesOf
        a second burst a moment later -> 23 more
AFTER   23 simultaneous requests -> 1 + 1
        200 more inside the TTL window -> 0
BEFORE  10 simultaneous cold db-name lookups -> 10 Company.findOne
AFTER   the same 10 -> 1
```

The mutant is the defect itself: cache the **value** instead of the in-flight
promise. With it in place the concurrency measurements fail and the run exits 1.
A harness that cannot tell those two apart proves nothing.

### Patcher exercise, run on a local replica of 181's bytes on 215

```
dry run                       -> ok, file md5 unchanged (62cc05ee…)
--apply                       -> ok, produced 561dc40f…
node --check on the result    -> 0
--apply again                 -> "already patched (idempotent)", same md5, one backup
--rollback                    -> restored to 62cc05ee…, byte-identical
rollback script, second run   -> "nothing to do", exit 0
foreign RecordingScopeService -> REFUSED, nothing written
moved TenantApiService        -> REFUSED, nothing written
```
