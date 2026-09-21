# C1 / C2 / C3 guards — the dist patchers the guard package never shipped

**NOT DEPLOYED. NOT MERGED. NOT APPLIED ANYWHERE. DEPLOY IS NOT APPROVED.**
Nothing in this directory has been installed, copied, restarted or run on any
live host. 104.194.8.181 was read-only throughout: file reads and `SELECT`
only, no write of any kind, no `pm2`, no `systemctl`, nothing left behind.
Status: **TESTED**. Nobody here writes the other word.

This closes audit defect **D-8**: *the pack ships no dist patcher for the
guards themselves, and the patchers were not exercised.* Every patcher below
has been run through its whole life — dry run, apply, re-apply, two-phase
rollback, foreign-tree refusal — on byte-identical replicas of the real live
bytes. Real exit codes are in §7.

---

## 1 · Why a patcher and not a rebuild

The live dist on 104.194.8.181 is hand-patched and **ahead of the source**. A
rebuild-and-copy deploy would delete working code. Three measurements, all
from 21 September 2026:

| File | What a rebuild would have destroyed |
|---|---|
| `controllers/AuthController.js` | md5 `52f2989ae5e68be2928e9f9cf4ca008e`. Diffed against the project's own `tsc` output for `81d5cd9`: **1,616 differing lines**. It carries `MCM_LOGOUT_PRIVILEGE_GATE_V1`, a live security control that exists **nowhere in the source** |
| `routers/callQueueRoute.js` | three live-only routes (`/callbacks/list`, `/callbacks/cancel`, `/notes-disposition/summary`) and two live-only permission guards (`MCM_PERM_SHADOW_V2` on `/save`, `RequirePermission` on `/remove`) |
| `helpers/adminScope.js` | `withSiteAlias()` — the `site_uuids` alias the website's location pickers read, added live on 15 Sep and never put back into the source |

And a fourth thing that makes a rebuild not merely lossy but fatal: **`tsc` does
not resolve the `@/*` path alias in its emit.** A freshly built
`routers/callQueueRoute.js` requires `@/controllers/CallQueue/CallQueueControllerNew`,
which nothing in the deployed dist resolves. Copying it over would start
default-api into a crash loop.

So: every existing file gets small, block-scoped, md5-pinned edits. New modules
are transpiled per file into `install/` and copied. Nothing is ever replaced
wholesale.

---

## 2 · What was measured on 181 before anything was written

Read-only on **104.194.8.181** (`mcm-api-new`), 21 September 2026. Every zero
has a positive control of the same shape, in the same file.

| Claim | Measured | Control |
|---|---|---|
| the deployed workday guard has no scope check | `AdminScopeService` **0**, `QueueDutyScopeService` **0** in `middlewares/WorkdayPermissionGuard.js` | `PermissionTreeService` **3** in the same file |
| the deployed guard has no supervisor switch | `readSupervisorDutySwitch` **0** in the guard and **0** in `constants/workdayPermissions.js` | `readDutyLock` **2** in the same constants file |
| the reach service is not on the box | `services/QueueDutyScopeService.js` **absent** | `services/AdminScopeService.js` present, md5 `3cf64a4f187845b3426bc0b2a802c70d` |
| the office axis is not on the box | `admin_office_ids` **0**, `ALL_OFFICES_TOKEN` **0**, `person.signout` **0** in `helpers/adminScope.js` | `normaliseAdminScope` **4** in the same file |
| nothing mints a monitor claim | `may_monitor` **0**, `MONITOR_SCOPE_MAX_AGE_SECONDS` **0** in `controllers/AuthController.js` | `verifySocketToken` **1**, and `POST /socket-verify` is live at `routers/authRoute.js:100` |
| socket-api drops the claim | `may_monitor` **0**, `queue_uuids` **0** in `socket-api/dist/src/index.js` | `socket-verify` **2** — the two call sites that read `...result.user` and nothing else |
| the switch checks no role and no queue | `may_monitor` **0**, `queue_uuids` **0** in `/opt/esl-manager/lib/index.js` | `callcenter.monitor` **3**, `eavesdrop` **10**, `MCM_MONITOR_SNIPPET_START` **1** |
| `record_rejections` is read by nothing | `record_rejections` **0** in `middlewares/AuditTrail.js`; `helpers/auditOutcome.js` **absent**; `outcome` **0** in `services/AuditLogService.js` | `PEOPLE_RULES` **3**; `company_audit_logs` **8** in `AuditLogService.js` |
| MA-4's replacement route exists | `POST /sign-out/:uuid` behind `RequireAdminRole` + `RequireInScope("person.signout")` at `routers/personStateRoute.js:23` | `POST /suspend/:uuid` at `:20`, same shape |

`live-bytes/MD5SUMS` records every byte read. `live-bytes/DEPENDENCIES-ON-181.txt`
records the files the patched code reaches for that this package does not
mirror, with their md5s and the two ABSENT rows.

---

## 3 · The shape of the package

```
install/services/QueueDutyScopeService.js   the NEW module, esbuild per file
install/MD5SUMS
live-bytes/                                 the real dist bytes off 181, + MD5SUMS
edits/mcmsplice.py                          the splice engine: check / apply / two-phase rollback
edits/e0*.py                                one edit description per marker, with its measurements
apply-*.sh                                  the nine entry points. --check is the default
exercise/build-install.sh                   esbuild, per file, into install/
exercise/run-lifecycle.sh                   the five phases, per patcher
exercise/run-after-d1.sh                    coexistence with D-1's real script
exercise/module-load-and-symbols.cjs        require paths and imported symbols
exercise/verify-patched-behaviour.cjs       what the patched bytes DO
exercise/alter.py, gate-slice.py, order-check.py
```

**Every patcher: `--check` is the default and writes nothing.** Not one byte
under the target tree, not a temp file, not a lock file — the lifecycle
fingerprints the whole tree before and after the dry run and compares, not just
the one file. `--apply` is explicit and takes its backup in the same step.
`--rollback` is two-phase. A tree whose anchors do not match is refused, exit 3.

**The guard-key gate.** `RequireWorkdayPermission` **throws at module load** on
a key the box does not know — that is the API failing to start, not a bug at
request time. So every workday key the patched code names is checked against
the **live** `constants/workdayPermissions.js` in the same tree before anything
is written, with a negative control (`duty.nosuchkey`) proving the check can
see an absence. §7 shows it refusing a deliberately doctored tree.

---

## 4 · Deploy ORDER — a procedure, not permission

**Nothing below is approved. Do not run any of it without the owner's explicit
word, and never while another agent is deploying.**

Two rules decide this order.

- **Constants before routers.** `RequireWorkdayPermission` throws at module
  load on an unknown key, so `constants/workdayPermissions.js` must land before
  any router that names a new key.
- **Senders before requirers.** A guard needs its service. A router needs its
  guard. The token minter must ship before the consumer that reads the claims.

| # | Run | Host / service | Why it sits here |
|---|---|---|---|
| **0** | `backend-patches/c1-settings-privilege/apply-settings-privilege.sh --apply` | 181, default-api | **D-1's choke point, and it goes first.** It edits `controllers/AuthController.js` (md5 `52f2989ae5e68be2928e9f9cf4ca008e`, marker `MCM_SETTINGS_PRIVILEGE_V1`). Steps 6 and 7 below are written to apply cleanly on top of it and are proven to, against the real script — see §7. Not this package's to run; named here because the order depends on it |
| **1** | `apply-workday-permission-keys.sh` | 181, default-api | **Constants first.** Every later step calls `isSupervisorRole` and `resolveSupervisorDutySwitch`, which the deployed file does not export. Nothing reads the new keys yet, so this step alone changes no behaviour |
| **2** | `apply-queue-duty-scope-service.sh` | 181, default-api | **The sender before the requirer.** Installs `services/QueueDutyScopeService.js`. Steps 3 and 6 both require it. A new file nothing requires yet; on its own it changes no behaviour |
| **3** | `apply-admin-office-scope.sh` | 181, default-api | Before the guard, because the guard's new scope check calls `AdminScopeService`, which reads `helpers/adminScope.js`. Additive: an unmigrated row behaves exactly as it does today |
| **4** | `apply-workday-permission-guard.sh` | 181, default-api | Needs 1 and 2 on disk. **This is the first step that changes behaviour**: a SUPERVISOR calling `duty.others` is now refused while the switch is off, and a caller acting on somebody else is scope-checked. Restart default-api. Watch the log for 60 seconds |
| **5** | `apply-call-queue-duty-route.sh` | 181, default-api | **Routers last.** It names `duty.own`, `duty.others` and `reports.agents.view`; the patcher refuses if step 1 has not landed. Restart default-api |
| **6** | `apply-auth-monitor-claims.sh` | 181, default-api | **The minter before the consumer.** Needs step 2 and step 0. Adds `monitor` to the `socket-verify` reply. Nothing reads it yet, so this alone changes no behaviour. Restart default-api |
| **7** | `apply-auth-logout-self-only.sh` | 181, default-api | MA-4. **Check first that no screen still posts somebody else's uuid to the logout route** — that cannot be checked from here. Independent of step 6 on purpose, so it can be held back. Restart default-api |
| **8** | `apply-socket-monitor-scope.sh` | 181, **socket-api** | **After default-api, never before.** Without step 6 every scope reads as nothing: in report mode that is noise in the log, in enforce mode it refuses every supervisor on the platform. Ships in **report** mode. Restart socket-api |
| **9** | Watch `grep 'would-refuse' `socket-api's log under real traffic for a full working day | 181 | The whole point of report mode. A jump means somebody's real job is wider than their membership row says, and that must be seen before it refuses them |
| **10** | `MONITOR_SCOPE_ENFORCE=enforce`, restart socket-api | 181 | The step that actually refuses. Touches no file, and is undone by unsetting it |
| **11** | **NOT BUILT.** esl-manager must intersect `allowed_queue_uuids` with the queue it reads off the channel | 181, `/opt/esl-manager/lib/index.js` | See §6.1. This is a **systemd** service — `esl-manager.service`, `ExecStart=/usr/bin/node /opt/esl-manager/lib/index.js`, `WorkingDirectory=/opt/esl-manager`. It is **NOT under pm2**; `pm2 restart` will not touch it and `pm2 list` will not show it. Use `systemctl restart esl-manager` |

`MONITOR_SCOPE_MAX_AGE_SECONDS` (default 30, floor 5) bounds how long a minted
claim may be acted on. socket-api re-calls `socket-verify` once the claim it
holds is older than that, so a membership removed mid-session stops working
within the max age rather than at the end of the token's life.

### Rollback — exactly reverse order

| Undo | How |
|---|---|
| 10 | unset `MONITOR_SCOPE_ENFORCE`, restart socket-api. **Touches no file** |
| 8 | `apply-socket-monitor-scope.sh --rollback`, restart socket-api |
| 7 | `apply-auth-logout-self-only.sh --rollback` |
| 6 | `apply-auth-monitor-claims.sh --rollback` |
| 5 | `apply-call-queue-duty-route.sh --rollback` |
| 4 | `apply-workday-permission-guard.sh --rollback` |
| 3 | `apply-admin-office-scope.sh --rollback` |
| 2 | `apply-queue-duty-scope-service.sh --rollback` (removes the file it added) |
| 1 | `apply-workday-permission-keys.sh --rollback` |
| 0 | `c1-settings-privilege/apply-settings-privilege.sh --rollback` |

Reverse order is not a suggestion. Each rollback verifies that the file is
still on the md5 its own manifest recorded, so rolling step 6 back while step 7
is still on the file is **refused**, and nothing is touched. That refusal is
exercised in §7.

Every rollback is two-phase: it verifies every backup's md5, the patched md5
and every installed file's md5 **first**, and touches nothing at all unless all
of them verify. The files it removes come from the manifest written at apply
time, never from a guess. Nothing here drops a column, deletes a row or
rewrites history; there is no database restore to plan for.

---

## 5 · The live pairs an auditor should run after deploy — NOT run here

No live pair was fired. Nothing in this package claims a live result. Use
**disposable test accounts in a disposable company** and delete them
afterwards. Never change a real customer's role, PIN or credentials to run a
proof.

Set up: one company, contact centres **SALES** and **SUPPORT** (24-hex Mongo
ObjectIds). **S** is a MANAGER and the `manager` of SALES only. **G** is an
agent in SALES. **T** is an agent in SUPPORT. **O** is the account owner.

### Run every CONTROL first, BEFORE deploying

| # | Call | Expect |
|---|---|---|
| 1 | as **S**: `POST /agent/duty` `{user_uuid: G, queue_uuid: SALES}` with the switch off | **403** "Supervisors may not change other people's duty here yet…" |
| 2 | as **S**: the same with SALES' `supervisors_may_change_duty` on | **200** |
| 3 | as **S**: the same body with `queue_uuid` omitted | **422** "Say which contact centre this is about." |
| 4 | as **S**: `{user_uuid: T, queue_uuid: SUPPORT}` | **403** "That contact centre is not one of yours." |
| 5 | as **S**: `{user_uuid: T, queue_uuid: SALES}` | **403** "You can change duty only for people in the contact centres you supervise." |
| 6 | **CONTROL** as **O**: any of the above | **200** |
| 7 | **CONTROL** as **G**: their own duty, no `queue_uuid` | **200** |
| 8 | as **S**: `POST /socket-verify` | `monitor.may_monitor` **true**, `queue_uuids` **[SALES]** only |
| 9 | **CONTROL** as **O**: the same | `may_monitor` **true**, `queue_uuids` **null** — every queue, not `[]` |
| 10 | **CONTROL** as **G**: the same | `may_monitor` **false**, `queue_uuids` **[]** |
| 11 | as **G** over the socket: monitor a SALES call, `MONITOR_SCOPE_ENFORCE` unset | **200**, and one `would-refuse` line in socket-api's log |
| 12 | the same with `MONITOR_SCOPE_ENFORCE=enforce` | **403** "You can only listen to calls in the contact centres you look after." |
| 13 | **CONTROL** as **S** with enforce on: a SALES call | **200** |
| 14 | as **B**: `POST /api/logout` `{user_uuid: <somebody else>}` | **403** "You can only sign out your own sessions." |
| 15 | **CONTROL** as **B**: the same route with their own uuid | **200** |
| 16 | **CONTROL** as **O**: `POST /api/person/sign-out/<B>` | **200** — the route MA-4 sends that job to |

**The negative control for the whole exercise.** Before step 10 of the deploy
order, with the switch still on report, run #12. It must return **200** and
write a `would-refuse` line. If it already 403s in report mode, something other
than this guard is refusing.

---

## 6 · What this package does NOT close

Stated plainly so nobody reads a gap as a fix.

1. **The switch still checks no role and no queue, and this package does not
   change that.** `MonitorController.monitorCall` in `/opt/esl-manager/lib/index.js`
   (md5 `b32471afe45c1d8a20d3d6c269627cc8`, read from 181) proves the tenant
   domain off the channel and refuses you your own call — and reads no role and
   no queue. Step 8 forwards `allowed_queue_uuids` for it to intersect;
   **nothing reads that field yet.** No patcher for esl-manager is shipped
   here, deliberately: neither bundle carries any esl-manager source, the
   deployed file is a 215 KB single-line minified webpack bundle, and writing a
   queue-intersection against it by guessing how the queue is read off the
   channel is exactly how this project has produced inert controls before. The
   live bytes are in `live-bytes/esl-manager/` with their md5. **This is a
   hand-off to the VoIP Engineer**, who owns the switch layer, and until it is
   built, step 10 narrows who may *ask* and not what the switch will *do*.

   ### The contract that patcher must meet — and a field-name clash to settle first

   **There is already an esl-manager patcher in the tree**:
   `backend-patches/contact-center-authz/patch_esl_monitor_queue.py`, marker
   `MCM_MONITOR_QUEUE_V1`, from the S-3 correction. It does the intersection
   this step needs. **It does not read the field this lane sends.** Measured,
   not assumed:

   | | field on the NATS payload | set / read by |
   |---|---|---|
   | this lane sends | `data.allowed_queue_uuids` | `edits/e09_socket_monitor_scope.py:114` |
   | S-3 reads | `data.monitor_scope.queue_uuids` | `patch_esl_monitor_queue.py:145` (`const mcmReach=mcmScope.queue_uuids`, where `mcmScope=data&&data.monitor_scope`) |

   As they stand, S-3's guard takes its `!mcmScope` branch and **refuses every
   monitor request**, because the object it looks for is never sent. The
   release-candidate phase must reconcile the two — by making socket-api send
   `data.monitor_scope = { may_monitor, queue_uuids }` as well as (or instead
   of) `allowed_queue_uuids`, or by re-pointing S-3's read. Whichever is
   chosen, **the deployed pair must be tested together**; either half alone is
   either inert or a total refusal.

   The value contract, whatever the field ends up being called:

   | value | meaning | what the switch must do |
   |---|---|---|
   | `null` | every contact centre (account owner / company-wide admin) | no queue filter — but the caller still passes every other check |
   | `[]` | **none** | refuse, always. `[]` must NEVER be read as "no filter" |
   | `[ids]` | those contact centres, 24-hex ObjectIds | resolve the call's queue off the channel (`uuid_getvar … cc_queue_id`) and refuse unless it is in the list |

   `null` and `[]` are different values and must stay different all the way
   down. Reading `[]` as "no filter" is the exact shape of bug that turns a
   narrowing into a widening. S-3's `if(Array.isArray(mcmReach))` already gets
   this right: `null` skips the filter, `[]` is an array that matches nothing.
   A refusal must also cost no channel — S-3 places its check after the tenant
   proof and before anything is originated, which is the right place.
2. **`record_rejections` is correct and inert.** Nothing on 181 reads it: the
   helper that consumes it is absent and `AuditLogService` has no `outcome`
   column. The whole `MCM_AUDIT_OUTCOME_V1` chain — `helpers/auditOutcome.js`,
   the listener's decision branch, the service's plumbing and migration
   `20260920120000-company-audit-logs-outcome` — is a separate lane and is not
   here. Do not describe step 3 as making refusals visible.
3. **`verifySocketToken` does not accept a caller-supplied scope**, and that is
   on purpose. `monitorScopeNow` returns its `minted` argument when it is
   fresh; reading `minted` from the request body would let any authenticated
   caller post `{may_monitor: true, queue_uuids: null, resolved_at: <now>}` and
   have the server hand it back as a grant. The route always re-resolves.
   `monitorScopeNow` is exported for in-process callers and for the freshness
   test; socket-api bounds the window on its own side.
4. **MA-4's frontend question is open.** Whether any screen still posts
   somebody else's uuid to the logout route cannot be answered from here. Step
   7 is separate from step 6 so it can be held back until it is.
5. **No live result.** Everything here is tested against the real compiled
   bytes in a harness. None of it has been installed anywhere.

---

## 7 · Every test command and its real exit code

Exit codes were redirected to a file and echoed. None was read through a pipe.

```
bash exercise/build-install.sh <default-api checkout>            -> 0
      esbuild per file; the @/ alias must not survive; node --check

bash exercise/run-lifecycle.sh                                   -> 0   141 checks, 0 failed
      per patcher: dry run / apply / re-apply / two-phase rollback / foreign tree
      plus the guard-key gate, plus the two harnesses below

  node exercise/module-load-and-symbols.cjs                      -> 0    48 checks
  node exercise/verify-patched-behaviour.cjs                     -> 0    69 checks

bash exercise/run-after-d1.sh                                    -> 0    26 checks
      D-1's REAL script first, then both AuthController patches on top,
      reverse rollback, and an out-of-order rollback refused

node tests/patch-marker-rollback-test.cjs                        -> 0
      all nine apply-*.sh pass §2.a-2.g

tsc -p tsconfig.json (default-api, at 81d5cd9)                   -> 2    8 errors
      the same 8 the commit message records; none in an edited file; emit succeeded
```

### The five phases, per patcher

Every one ran. Nothing below is a claim about a phase that was skipped.

| Patcher | live md5 → applied md5 | dry run | apply | re-apply | rollback | foreign tree |
|---|---|---|---|---|---|---|
| `apply-workday-permission-keys.sh` | `20fd43c7…9132` → `67a1f95d…d53a` | 0 | 0 | 0 | 0 → `20fd43c7…9132` | **3** |
| `apply-queue-duty-scope-service.sh` | absent → `6fbe39a3…fd5f` | 0 | 0 | 0 | 0 → absent | **3** |
| `apply-workday-permission-guard.sh` | `0eb09c61…8760` → `a6153afc…5e96` | 0 | 0 | 0 | 0 → `0eb09c61…8760` | **3** |
| `apply-call-queue-duty-route.sh` | `e409dee0…90f4` → `178cbcf1…d183` | 0 | 0 | 0 | 0 → `e409dee0…90f4` | **3** |
| `apply-admin-office-scope.sh` | `d2ca5a43…0697` → `d666440a…47d1` | 0 | 0 | 0 | 0 → `d2ca5a43…0697` | **3** |
| `apply-audit-record-rejections.sh` | `3fec0fc6…ed72` → `47af1623…35fb` | 0 | 0 | 0 | 0 → `3fec0fc6…ed72` | **3** |
| `apply-auth-monitor-claims.sh` | `52f2989a…008e` → `cea078b9…7740` | 0 | 0 | 0 | 0 → `52f2989a…008e` | **3** |
| `apply-auth-logout-self-only.sh` | `52f2989a…008e` → `84fe5a10…d89b` | 0 | 0 | 0 | 0 → `52f2989a…008e` | **3** |
| `apply-socket-monitor-scope.sh` | `89a61bd6…5df0` → `847ff134…775f` | 0 | 0 | 0 | 0 → `89a61bd6…5df0` | **3** |

Exit **3** is the refusal. In every foreign-tree case the altered file's md5 did
not move.

### The checks that had to be able to fail

A green run that cannot go red proves nothing.

- The guard-key gate was pointed at a tree whose constants had `duty.others`
  renamed. `apply-call-queue-duty-route.sh --apply` exited **3**, said
  `RequireWorkdayPermission throws at MODULE LOAD`, and left the router on
  `e409dee0…90f4`.
- The eval-string parser was handed a deliberately broken module and reported
  it.
- The require resolver was asked for `../services/NoSuchServiceZZ` and returned
  nothing; the export reader was asked for `noSuchExportZZ` and returned false,
  having found `resolveSupervisorDutySwitch` in the same file.
- The `QueueModel` stub mirrors the live file's `__esModule` + `exports.default`
  shape exactly. Getting that wrong made `require(...).default` unusable and the
  harness caught it — which is the whole point of loading the module rather
  than parsing it.
- Rolling step 6 back while step 7 was still on the file exited **3** and moved
  no bytes.
