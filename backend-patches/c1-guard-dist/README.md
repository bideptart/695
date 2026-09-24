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

**The socket-api and esl-manager bytes MOVED on 21 September at 14:03 UTC**,
after the rows above were measured: another lane applied a conference-control
patch to both and left its own backups, `index.js.bak-confctl-20260921-140335`
(99,729 bytes) and `index.js.bak-confctl-20260921-140332` (215,054 bytes) —
exactly the sizes of the replicas pinned above, so the pinned bytes are what
that lane started from. What is running now is in `live-bytes/20260921-1403/`:

| file | pinned replica | running on 181, 21 Sep 15:1x |
|---|---|---|
| `socket-api/dist/src/index.js` | `89a61bd6…5df0`, 99,729 B | `93518945669af4363c6c261adae54400`, 100,560 B |
| `/opt/esl-manager/lib/index.js` | `b32471af…7cc8`, 215,054 B | `1d1c58dc0c1da978fae1f559970d5753`, 217,738 B |

Every anchor the monitoring and hang-up edits use occurs the **same number of
times in both copies**, so the older patchers still apply; the hang-up pair
pins **both** chain bases by md5 and refuses anything else.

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
| **11** | `apply-esl-monitor-reach.sh` | 181, **esl-manager** | **The switch half, and it goes LAST.** It intersects `allowed_queue_uuids` with the queue it reads off the channel. Ships in **report** mode. Without step 8 every request arrives with no reach at all: in report mode that is a log line per monitor action, in enforce mode it refuses everybody. This is a **systemd** service — `esl-manager.service`, `ExecStart=/usr/bin/node /opt/esl-manager/lib/index.js`, `WorkingDirectory=/opt/esl-manager`. It is **NOT under pm2**; `pm2 restart` will not touch it and `pm2 list` will not show it. Use `systemctl restart esl-manager` |
| **12** | Watch `journalctl -u esl-manager \| grep monitor-queue` under real traffic for a full working day | 181 | The same discipline as step 9, for the half that actually refuses. A `would-refuse` with reason `no-reach-on-request` means step 8 is not live; any other reason means somebody's real job is wider than their membership row says |
| **13** | `MONITOR_QUEUE_ENFORCE=enforce` on esl-manager, `systemctl restart esl-manager` | 181 | The step that makes the switch refuse. There is **no drop-in today** (`/etc/systemd/system/esl-manager.service.d/` does not exist, measured 21 Sep), so this means creating one. Touches no application file, and is undone by removing it |

| **14** | `apply-socket-hangup-identity.sh` | 181, **socket-api** | **The hang-up pair, carrier first.** It CHAINS ON step 8 and refuses any other base by md5, exit 3. It stamps the verified tenant, the requester, their extension and step 8's minted reach on EVERY `call-hangup` **and every `remove-call-conf`**, not only when the browser set `rescue`, and deletes the browser's `tenant_proof`, `b_leg_uuid`, `bLegUuid` and `allowed_queue_uuids` first. Additive fields only; the rescue branch is left exactly as it is. Ships with `HANGUP_IDENTITY_ENFORCE` unset, so it can refuse nothing. Restart socket-api |
| **15** | `apply-esl-hangup-tenant.sh` | 181, **esl-manager** | **The proving half, and it goes last.** It CHAINS ON step 11 and refuses any other base by md5, exit 3. Before `uuid_kill` it proves **every** target uuid the handler can kill, not just the one the request named. **CA-Q6, 23 Sep 2026: it does NOT guard `removeCallToConf` any more.** Another lane's `build/section-07-switch-patches-20260921` already routes `removeCallToConf` through its own gated `confMemberControl` (tenant = stamped domain, current-member check), live on 181 since 22 Sep 11:40 — the old ungated body survives, unreachable, as `removeCallToConf_UNGATED_DO_NOT_CALL`. A second gate on the same function would be a second source of truth for one decision, so this step re-cut on 23 Sep to drop that edit and PROVE the forward and the dead body instead of re-gating them. Re-pinned to today's live base, `3b77824f70499e575aaccdf566b028fd` (218,207 bytes, 08:56:44, the `codex/multileg-controls-20260922` deploy); the 21/22 Sep pins stay in the spec as documented history only — the box has moved on from them. Ships in **report**: `HANGUP_TENANT_ENFORCE` unset and `MONITOR_QUEUE_ENFORCE` whatever step 13 left it. SYSTEMD: `systemctl restart esl-manager` |
| **16** | Watch `journalctl -u esl-manager \| grep hangup-tenant` for a full working day of real traffic | 181 | **ZERO false positives before any flip.** A `no-tenant-on-request` means step 14 is not live. A `channel-unreadable` means the call was on a FreeSWITCH this esl-manager cannot query — real traffic measured 21 Sep was all `fsServer:"127.0.0.1"`, so any other value is new information. A `tenant-mismatch` in report mode is the defect this lane exists for, happening for real |
| **17** | `HANGUP_TENANT_ENFORCE=enforce` on esl-manager, `systemctl restart esl-manager` | 181 | **Tenant first, reach later.** This is the half that is never a policy choice: no signed-in person of one company may end another company's call. Touches no application file and is undone by removing the drop-in |
| **18** | Keep watching for a second working day, now for `gate":"MONITOR_QUEUE_ENFORCE` lines | 181 | The reach half is the one that can be wrong about somebody's real job. `not-a-queue-call` on a direct extension-to-extension call is expected and is why this step is separate |
| **19** | `MONITOR_QUEUE_ENFORCE=enforce` (if step 13 has not already set it), `systemctl restart esl-manager` | 181 | The step that stops a supervisor ending a call in a contact centre that is not theirs. **Check first** that the agent's own web phone still ends its own call — it uses a SIP BYE and does not come through here at all, so it is the control that proves a refusal is the guard and not an outage |
| **20** | `HANGUP_IDENTITY_ENFORCE=enforce` on socket-api | 181 | **BLOCKED — do not run this yet.** See the two hard preconditions below |
| **21** | `apply-socket-callctl-identity.sh` | 181, **socket-api** | **The call-control pair, carrier first.** It CHAINS ON step 14 and refuses any other base by md5, exit 3. It widens step 14's own block from the two events that can kill a channel to the **eight** that can act on one — `call-transfer`, `call-seperate`, `merge-call`, `add-call-conf`, `park-call` and `conf-member-control` as well — and deletes `forward_value`, `forwardValue`, `forward_name`, `forwardName` and `name` beside the two uuid aliases step 14 already deleted. A refusal now also emits `call-control-refused`; `call-hangup-refused` is **still emitted unchanged** for the two hang-up events, so nothing that listens for it breaks. Additive fields only. Ships with `HANGUP_IDENTITY_ENFORCE` unset. Restart socket-api |
| **22** | `apply-esl-callctl-tenant.sh` | 181, **esl-manager** | **The proving half, and it goes last of all.** It CHAINS ON step 15 and refuses any other base by md5, exit 3. Every identifier that can reach `uuid_transfer`, `uuid_setvar`, `valet_park` or `conference … dial` goes through the SAME per-target decision step 15 built — there is one tenant decision on the box, not two. A conference is proved off the live member list, never off the name a browser sent. No browser string reaches an ESL command line outside a narrow allowlist, and no browser can name a channel variable. **23 Sep 2026: re-pinned to today's live base after step 15's CA-Q6 re-cut** — chained on step 15's new `3b77824f...`-based pin, so it moved with it; nothing in this step's own edit changed. Ships in **report**. SYSTEMD: `systemctl restart esl-manager` |
| **23** | Watch `journalctl -u esl-manager \| grep -E 'call-control\|hangup-tenant'` for a full working day | 181 | **ZERO false positives before any flip.** The action's own line is `"kind":"call-control"`; the per-target line underneath it is `"kind":"hangup-tenant"`, and that is the one that carries the specific reason. Grep for BOTH. A `no-tenant-on-request` on a transfer means step 21 is not live — **or** that the transfer came in over `POST /api/v1/transfer-call`, which carries no stamp at all (§6.2). Measured traffic for these five events over the seven days to 21 Sep is in §6.2; if it is still zero, that is a reason to be careful about the flip, not a reason to be confident |
| **24** | `HANGUP_TENANT_ENFORCE=enforce` (this is the same switch as step 17 — if step 17 has run, step 24 is already done) | 181 | **Check first** that `POST /api/v1/transfer-call` has either been given a stamp or been confirmed unused. Under enforce that route stops working, the same way `/api/v1/monitor-call` does (§6). That is fail-closed and correct, and it is a behaviour change somebody must be told about before it happens |
| **25** | Keep watching for a second working day, now for `"gate":"MONITOR_QUEUE_ENFORCE"` on call-control lines | 181 | The reach half is the one that can be wrong about somebody's real job. A supervisor transferring a direct extension-to-extension call will read `not-a-queue-call`, which is expected |
| **26** | `MONITOR_QUEUE_ENFORCE=enforce` (the same switch as step 19) | 181 | **Check first** that warm transfer and conference merge still work on two real handsets — §5. A guard that refuses everybody looks identical to one that works |

| **27** | `apply-socket-transcript-identity.sh` | 181, **socket-api** | **The transcript pair, carrier first.** It CHAINS ON step 21 and refuses any other base by md5, exit 3. It stamps the verified tenant, the requester, their extension and step 8's minted reach on the TRANSCRIPT loop (`transcript`, `transcript-stop`, `transcript-restart`, `transcript-prerecorded`) and on the QUEUE CACHE loop (`update-group`, `update-ivr`, `update-profile`, `update-number`, `update-queue`), deleting the browser's `domain`, `tenant_proof`, `callerUniqueId`, `calledUniqueId`, `confId`, `fsServer` and reach first. `sipCallId` is deliberately kept — it is the only identifier the web phone sends. A refusal uses the existing `call-control-refused` contract. Ships with `HANGUP_IDENTITY_ENFORCE` unset. Restart socket-api |
| **27a** | `apply-socket-incall-audit.sh` (e31, 24 Sep 2026) | 181, **socket-api**, **default-api** | **The in-call audit hop. CHAINS ON step 27, exit 3 on any other base — inserted between 27 and step 32, which now needs THIS live too.** Contract: `docs/INCALL-AUDIT-CONTRACT-2026-09-24.md`. Before the loop's publish to esl-manager (`call-hangup`, `call-transfer`, `park-call`, `add-call-conf`, `remove-call-conf`, `conf-member-control`) and before the new `record-control` event (recording pause/resume/start/stop, reason required on pause/stop — refused `reason-required` in BOTH modes, that check is a payload shape rule, not the enforcement switch), a row is written synchronously to default-api's `POST /api/internal/audit/incall` (`backend-patches/default-api/incall-audit/`, apply that FIRST or every write fails). **AND step 35 FIRST — `PRIVATE_CALL_SECRET` in socket-api's environment. e31 depends on the same step 35 that e22 depends on.** socket-api ships with no such variable (it sends a compiled-in literal); this edit reads the bearer from the environment only, so without step 35 it refuses `secret-not-configured` on every verb — 0 rows in report mode, every in-call verb refused in enforce mode. That is exactly what happened on 181 on 24 Sep (CA-Q25): deployed 08:10, 5 real verbs, 5 `would-refuse` lines, 0 rows. `pause` alone dispatches to esl-manager first and audits in parallel (contract §3a): resume/stop/hangup on that call refuse `audit-unavailable` while the row is unconfirmed, retried every 2s, and an unreconciled pause is logged at hangup. Every other verb writes first, 1500ms timeout, timeout = failure. **`held-calls` is read-only in this bundle (answers the console strip's Take list) and is NOT audited — there is no hold/unhold action event to audit yet; see the file's own docstring.** Ships with `INCALL_AUDIT_FAILCLOSED` **unset = report**: an audit failure warns and the verb proceeds. Flip only after a watch day with zero unexpected `would-refuse` lines. Restart socket-api |  
    **Deploy check: the live file must read `337429be` after this rung (the ladder's `1b629677` is the redacted-replica twin; every socket-api rung has two — compare against the LIVE one).
| **28** | `apply-esl-transcript-tenant.sh` | 181, **esl-manager** | **The proving half, and it goes last of all.** It CHAINS ON step 22 and refuses any other base by md5, exit 3. Every leg that can reach `uuid_audio_stream` or `uuid_setvar` is proved off the LIVE channel first; the transcript is filed under the STAMPED tenant, never `e.domain`; the queue domain is proved before `callcenter_config`. **CA-Q9, 23 Sep 2026, DECIDED (the same rule as CA-Q6): Row 9 — a tenant proof in FRONT of the other lane's conference-member decision — is dropped.** The 23 Sep deploy (the same one step 15 re-pinned against) rewrote `confMemberControl`'s own body, and its gate now genuinely refuses — unconditional `return` on `!d.ok` before any switch command, one of its own reasons is literally `requester-not-in-conference`. A second gate on the same function in front of one that already refuses is a second source of truth for one decision, the exact bug this package exists to close. Row 9's edit is replaced by three positive-control anchors that REFUSE the whole apply if `confMemberControl`, `MCM_CONF_MEMBER_CTL_START` or a `requester-not-in-conference` refusal reason is ever missing from the bundle again. Re-pinned to `f3c89ff3524e7ea0e2616aa396de7844` (today's base with e10+e15+e17 applied, measured) → `69ce9b99061116dd62e9eb66e8c92fc1` after e19. Rollback exact reverse, verified back to `3b77824f70499e575aaccdf566b028fd`. See `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §3. Ships in **report**. SYSTEMD: `systemctl restart esl-manager` |
| **29** | Watch `journalctl -u esl-manager \| grep -E 'transcript-tenant\|queue-cache'` for a full working day | 181 | **This path is BUSY.** `transcript.request received` ran **439** times in the seven days to 21 Sep on this host, against the control `CHANNEL_BRIDGE` 20,086. A `no-tenant-on-request` means step 27 is not live. A `tenant-mismatch` in report mode is the defect this row exists for, happening for real. Nothing new needs to be flipped: steps 24 and 26 already carry it, which is why they come first |
| **30** | `apply-default-socket-internal-sender.sh` | 181, default-api | **SENDER BEFORE REQUIRER.** It makes `callSocketApi` send `Authorization: Bearer <PRIVATE_CALL_SECRET>` — the header `middlewares/PrivateCallAuth.js` already enforces. On its own it changes NO behaviour: it adds a header nothing checks yet. It must land before step 32 or the AI receptionist's warm transfer stops the moment enforcement is turned on. Restart default-api |
| **31** | Give socket-api `PRIVATE_CALL_SECRET`, **and rotate it on both services** | 181 | **An ENV step, not a file edit — and a precondition, not a formality. See the third hard precondition below.** The value default-api uses today is a literal compiled into socket-api's own bundle, so until it is rotated the credential authenticates nothing. socket-api has no such variable at all today (0 in its `.env` AND 0 in `/proc/<pid>/environ`), so it is running on that literal |
| **32** | `apply-socket-internal-call-auth.sh` | 181, **socket-api** | **The requirer, and it CHAINS ON step 27a (was step 27; re-pinned 24 Sep 2026 when 27a landed between them).** It replaces `InternalServerCall`'s Host-header test with the socket's real peer address AND the internal service credential. Ships in **report** under two independent switches, both unset: `INTERNAL_CALL_ENFORCE` for the nineteen routes that already name the middleware, `INTERNAL_WEBHOOK_ENFORCE` for `POST /api/update-asr` and `POST /api/v1/callcenter-update-webhook`, which had NO check at all. Restart socket-api |
| **33** | Watch `grep '"kind":"internal-call"'` in socket-api's log for a full working day | 181 | Every line carries `peer_ip` and `host_claim` side by side, so the day shows plainly how many callers were passing on nothing but a header. **`INTERNAL_WEBHOOK_ENFORCE` must NOT be flipped until a report line names the machine caller of those two routes** — it is not established, and the pm2 log cannot show it because neither handler logs anything |
| **34** | `INTERNAL_CALL_ENFORCE=enforce`, restart socket-api | 181 | **Check first** that step 30 is live, that step 31 has run AND the secret has been rotated, and that report mode showed zero would-refuse lines for real callers. Touches no file, and is undone by unsetting it |

| **35** | **OPERATOR STEP, AND IT IS NOT OPTIONAL.** Put `PRIVATE_CALL_SECRET` into socket-api's environment holding the value default-api uses **today**, and restart socket-api | 181, **socket-api** | This is step 31 done properly, and step 36 is unsafe without it. **Step 27a (e31) depends on this step too — the same step 35 that e22 depends on; without it e31 writes nothing (CA-Q25).** socket-api is RUNNING on a literal compiled into its own bundle and also SENDS that literal; step 36 deletes it. Set the variable the way every other service on this box gets one — a line in `/var/www/prod/socket-api/.env` — then `pm2 restart socket-api`. **Verify by hash, never by printing the value:** `tr '\0' '\n' < /proc/$(pgrep -f 'socket-api/dist/src/index.js' \| head -1)/environ \| sed -n 's/^PRIVATE_CALL_SECRET=//p' \| tr -d '\n' \| md5sum` must print `4ba642f1fd8a9066e8650db4b23436e9`. `d41d8cd98f00b204e9800998ecf8427e` means the variable is EMPTY and this step has not been done. **Nothing changes here:** the variable now shadows a literal that is the same string |
| **36** | `apply-socket-internal-secret-source.sh` | 181, **socket-api** | **The literal comes out.** It CHAINS ON step 32 and refuses any other base by md5, exit 3. `PRIVATE_CALL_SECRET` is read from the environment and nowhere else, `PRIVATE_CALL_SECRET_NEXT` is accepted beside it, and the comparison becomes constant time. **Still no behaviour change if step 35 has run** — the value it reads is the value it was already using. Restart socket-api and read the one `[MCM_INTERNAL_SECRET]` line it prints: it says whether the variable is set, and never what it is |
| **37** | `apply-socket-transcribe-login.sh` | 181, **socket-api** | **The bypass closes.** It CHAINS ON step 36. The internal credential stops being a bare socket login: it now needs the socket's real peer address as well, `ensureVerifiedUser` stops returning early, and both comparisons are constant time. Ships in **report** under `INTERNAL_SOCKET_ENFORCE`, unset. Restart socket-api |
| **38** | Watch `grep '"kind":"internal-socket"'` in socket-api's log for a full working day | 181 | **No client of this login could be found.** `transcribe-con` appears only in socket-api's own bundle across all of /opt, /var/www/prod and /etc/freeswitch on 181 (control `socket.io`, 17 files) and only in the committed replica in this repository (control `socket.io`, three files under `src/`). So either nothing uses it — in which case a working day is silent and the flip is free — or the consumer is off-host and this is where it names itself. A `would-refuse` line carries the peer address. **Do not flip anything until the day is over** |
| **39** | `apply-default-private-call-dual-secret.sh` and `apply-tenant-private-call-dual-secret.sh` | 181, default-api and tenant-api | **ACCEPTERS FIRST, and this is the step that makes rotation possible without an outage.** Both learn `PRIVATE_CALL_SECRET_NEXT`; tenant-api's `===` on the secret also becomes the same constant-time comparison default-api already uses. On its own this changes nothing: no second value is set yet. Restart both |
| **40** | **THE ROTATION ITSELF — section 8 below, two phases.** | 181, every holder | Not a single step and not a single command. Section 8 lists every holder measured on 181 and the order they move in |
| **41** | `INTERNAL_SOCKET_ENFORCE=enforce`, restart socket-api | 181 | The step that makes the transcribe login actually refuse a foreign peer. **Check first** that step 38's working day named a caller or was silent, and that `grep -rln 3003 /etc/nginx/sites-enabled/` still prints nothing — if anything ever proxies this port, every browser becomes a loopback peer and the peer test is worthless. Touches no file, undone by unsetting it |

### Hard preconditions — two steps that must NOT be flipped yet

**1 · `HANGUP_IDENTITY_ENFORCE=enforce` is blocked until the website handles a
refusal (audit D-A6).** The server half is built: on a refusal socket-api
answers through socket.io's acknowledgement callback when the client supplied
one, and otherwise emits **`call-hangup-refused`** to the requesting socket:

```js
socket.on("call-hangup-refused", (r) => { /* r = { status, ok:false, event, error, target_uuid } */ });
```

`status` is 401 for an unverified socket; `error` is already plain English
("Sign in again to end a call."); `event` is `call-hangup` or
`remove-call-conf`.

**After step 21 there are TWO event names, and the old one is unchanged.**
`call-hangup-refused` is still emitted for `call-hangup` and
`remove-call-conf`, exactly as documented above, so an emitter that listens for
it keeps working. `call-control-refused` is emitted for **all eight** acting
events, with the same `{status, ok:false, event, error, target_uuid}` body, so
a UI lane can listen for one name and cover everything:

```js
socket.on("call-control-refused", (r) => { /* r.event is any of the eight */ });
```

When the client supplied an acknowledgement callback the answer goes through it
and **no event is emitted at all** — that is unchanged too. **No emitter listens for it and none passes an ack**, so
flipping the switch today means a button that does nothing and says nothing.
The seven call sites a UI lane must change:

| file:line | button |
|---|---|
| `src/pages/monitoring/all-calls/index.tsx:322` | end a call, all-calls board |
| `src/pages/monitoring/all-users/index.tsx:249` | end a call, all-users board |
| `src/pages/monitoring/department/index.tsx:158` | end a call, department board |
| `src/pages/monitoring/call-queue/index.tsx:258` | end a call, queue board |
| `src/pages/dashboard/live-dashboard/index.tsx:412` | end a call, live dashboard |
| `src/pages/auto-dialer/campaign/campagin-summary/index.tsx:1295` | campaign rescue hang-up |
| `src/components/dialpad/components/dialpad-conference-members-list.tsx:118` | remove a conference member |

Steps 17 and 19 do **not** depend on this: the refusal that actually matters,
the tenant one, lives in esl-manager, which has no channel back to the browser
in any case.

**3 · `INTERNAL_CALL_ENFORCE` is blocked until the internal service secret is
ROTATED on both services.** This is not a process step, it is the finding.
socket-api's compiled settings carry

```js
PRIVATE_CALL_SECRET: process.env.PRIVATE_CALL_SECRET || "<a JWT literal>"
```

and that literal is **byte for byte default-api's live value**. Compared by md5
only — the value was never printed, copied or written down by this package:
both are `4ba642f1fd8a9066e8650db4b23436e9`, 259 bytes. socket-api is running on
the fallback: the variable is absent from `/var/www/prod/socket-api/.env`
(control `PORT`, 1) **and from the running process's own `/proc/<pid>/environ`**.

A credential that is a literal inside a JavaScript file is not a credential. So:

- e21 reads `process.env.PRIVATE_CALL_SECRET` **only**, never the bundle's
  fallback, and **fails OPEN while the variable is unset** — a missing env var
  must never be able to take these routes down.
- The **peer-address** test is the half that is worth something on day one, and
  it does not depend on the secret at all.
- Until step 31's rotation has happened on BOTH services, turning
  `INTERNAL_CALL_ENFORCE` on buys the peer test and nothing else. Say that
  plainly rather than implying the routes are now authenticated.

**And the same string is a socket login.** Two places in socket-api's bundle
treat it as a handshake token: `ensureVerifiedUser` returns EARLY on it, and
the connection handler sets `socket.user = { type: "transcribe" }`. This lane's
guards degrade correctly against that user — it has no `domain` and no
`extension`, so the stamp returns false and the switch half reads
`no-tenant-on-request` — but it is a bypass of the verification every edit in
this chain stands on. **OPEN. It belongs to whoever owns socket-api's
authentication, and the rotation in step 31 is what closes it.**

> **CORRECTED 22 Sep 2026, and this is the paragraph that must not be read as
> it was written.** Three things above are now wrong or incomplete.
>
> 1. **"fails OPEN while the variable is unset" is a hole, not a safeguard,
>    once e22 has run.** e22 deletes the literal the process is RUNNING on, so
>    after it the variable is unset unless an operator set it first, and
>    fail-open leaves only the peer test — which accepts `172.17.*`, the docker
>    bridge, with six containers on this box. **e27 makes it fail CLOSED.** That
>    breaks nothing today: `INTERNAL_CALL_ENFORCE` and
>    `INTERNAL_WEBHOOK_ENFORCE` both ship unset, which is report mode, so the
>    gate writes one `would-refuse` line and still calls `next()`.
> 2. **"the peer-address test is the half that is worth something" overstates
>    it.** A peer address is a LOCATION, not a credential, and the docker
>    bridge is an internal location. e27 says so in the code, beside the line.
> 3. **The socket login is no longer guarded — it is REMOVED.** e30. Nobody has
>    ever used it: `connectionTranscribe` 0 across every pm2 log on 181 against
>    a control of 31,362 `connectionRegister`. Report-first under
>    `TRANSCRIBE_LOGIN_REMOVED`, which ships unset.
>
> **And the sharpest one, which this section did not have at all:** both
> internal relay routes, `POST /api/v1/transfer-call` and
> `POST /api/v1/monitor-call`, passed the WHOLE request body to the call
> manager — including `tenant_proof`, the one word the whole guard trusts. That
> is re-audit **D-R3** and **e26** closes it: both routes now copy an allowlist
> of operational fields and set the tenant themselves, from one dedicated
> field, `acting_for_domain`.

### 4.1 · The three steps this round adds to the ORDER, and the two log fixes
These three sit BETWEEN step 37 and step 38 of the table above: they chain on step 37 and
must be on the box before the step-38 watch day begins, so that day observes them too. They are numbered 37a–37c so the rotation steps 39–41 above keep their numbers. Every one ships in report and refuses nothing on the day it lands.
refuses nothing on the day it lands.

| step | do |
|---|---|
| 37a | `apply-socket-relay-field-allowlist.sh --apply`, restart socket-api. e26 — D-R3(a) and D-R4. Chains on step 37. Expect one `relay-tenant` / `no-acting-for-domain` line per internal relay call, and nothing refused while `INTERNAL_CALL_ENFORCE` is unset |
| 37b | `apply-socket-internal-gate-fail-closed.sh --apply`, restart socket-api. e27 — D-R3(b). **Read the one `[MCM_INTERNAL_GATE]` start-up line before anything else.** If it appears, the process has no secret and the credential test now says no to everything — which refuses nothing until a switch is flipped, and must be fixed before one is |
| 37c | `apply-socket-transcribe-login-removed.sh --apply`, restart socket-api. e30 — D-R5. Watch `socket-login-removed` for a full working day; it must stay 0, with `connectionRegister` as the control |
| L1 | `apply-chat-config-log-redaction.sh --apply`, restart chat-api. e28 — half of D-R2 |
| L2 | `apply-default-alert-error-redaction.sh --apply`, restart default-api. e29 — the other half |

**L1 and L2 come BEFORE the rotation, not after it.** Rotating while the
loggers still print puts the NEW credential into the same two world-readable
files within hours. The purge steps are section 8.3.1.

**Rollback** is the same three scripts with `--rollback`, in reverse order —
41, 40, 39 — each verifying its backup's md5 before it touches anything.

**4 · The two bare routes must not be enforced until their caller is known.**
`POST /api/update-asr` and `POST /api/v1/callcenter-update-webhook` had no
check at all. Their NATS subjects reach socket-api and socket-presence-api only
and **neither reaches an ESL command**, so they are not a call-control risk.
But **who calls them is not established**, and the obvious evidence is
worthless: grepping socket-api's pm2 log returns 0 for both because neither
handler contains a `console.log`. That is why they sit on their own switch,
`INTERNAL_WEBHOOK_ENFORCE`, independent of the other nineteen. Leave it unset
until a report line names the caller and that caller has been given the
credential.

**THE STAMPED FIELDS ROW 9's HANDLER NEEDS, WRITTEN DOWN.** Another lane's
`conf-member-control` decision (`__mcmConfCtl.decide`) cannot run today — its
helper is declared in webpack module 263, exported zero times, and referenced
bare from module 693, so it throws `ReferenceError`. **That patch is not
touched or repaired here.** If it is later repaired, the two fields its
`decide` reads off the request are:

| field | who writes it | what it is compared against |
|---|---|---|
| `domain` | e16, from the verified token | the live conference member's own `domain` |
| `requested_extension` | e16, from the verified token | normalised, and required to be a member of the same conference |

e19 additionally puts THIS package's tenant proof in front of their call, in
the same handler, so a foreign-tenant member id is refused by our layer before
their code runs either way.

**2 · `PERMISSION_ENFORCE` for e13's sixteen call-report routes is blocked
until the role trees carry the key (audit D-A8).** Measured on 181 by SELECT,
with `call_recording_listen` as the positive control and `zzfakekeyzz` (0) as
the negative: `reports.action.call` is held by **24 of 51** `role_features`
rows and **14 of 16** `custom_roles`. Per system role, AGENT, MANAGER and
SUB-ADMIN each have **9 rows with no `reports` node at all**, and
`evaluatePermission` treats an absent key exactly like an explicit `false`.
Live user counts: ADMIN 83 (exempt — `permissionTree.js:165` returns
`{ok:true, reason:"owner"}`), MANAGER **4,009**, AGENT 25, SUB-ADMIN 74.

So flipping e13 to enforce would refuse **potentially most of the 4,108
non-owner users**. e13 ships `{ mode: "report" }` and nothing refuses today.

**The additive migration this needs — a request, not a change.** The role-model
package is another lane's and is not edited here. What it must add, per plan:

> Add `reports.action.call` to every `role_features` and `custom_roles` tree
> that has no `reports` node, defaulting to the value that row already carries
> for `reports.action.call_recording_listen`, and to `false` where neither
> exists. Additive only: never overwrite a key already present, never remove
> one. Then re-run the counts above and require 51/51 and 16/16 before anyone
> considers `PERMISSION_ENFORCE`.

Sandbox database only. **Never run a migration on 181.**

`MONITOR_SCOPE_MAX_AGE_SECONDS` (default 30, floor 5) bounds how long a minted
claim may be acted on. socket-api re-calls `socket-verify` once the claim it
holds is older than that, so a membership removed mid-session stops working
within the max age rather than at the end of the token's life.

### Rollback — exactly reverse order

| Undo | How |
|---|---|
| 34 | unset `INTERNAL_CALL_ENFORCE` (and `INTERNAL_WEBHOOK_ENFORCE`), restart socket-api. **Touches no file** |
| 32 | `apply-socket-internal-call-auth.sh --rollback`, restart socket-api |
| 31 | remove `PRIVATE_CALL_SECRET` from socket-api's environment. **Touches no application file.** Rotating the secret back is a separate decision and should not be done casually |
| 30 | `apply-default-socket-internal-sender.sh --rollback`, restart default-api |
| 28 | `apply-esl-transcript-tenant.sh --rollback`, `systemctl restart esl-manager` |
| 27 | `apply-socket-transcript-identity.sh --rollback`, restart socket-api |
| 26 / 24 | remove the `MONITOR_QUEUE_ENFORCE` / `HANGUP_TENANT_ENFORCE` drop-in, `systemctl restart esl-manager`. **Touches no application file** |
| 22 | `apply-esl-callctl-tenant.sh --rollback`, `systemctl restart esl-manager` |
| 21 | `apply-socket-callctl-identity.sh --rollback`, restart socket-api |
| 20 | unset `HANGUP_IDENTITY_ENFORCE`, restart socket-api. **Touches no file** |
| 19 / 17 | remove the `MONITOR_QUEUE_ENFORCE` / `HANGUP_TENANT_ENFORCE` drop-in, `systemctl restart esl-manager`. **Touches no application file** |
| 15 | `apply-esl-hangup-tenant.sh --rollback`, `systemctl restart esl-manager` |
| 14 | `apply-socket-hangup-identity.sh --rollback`, restart socket-api |
| 13 | remove the `MONITOR_QUEUE_ENFORCE` drop-in, `systemctl restart esl-manager`. **Touches no application file** |
| 11 | `apply-esl-monitor-reach.sh --rollback`, `systemctl restart esl-manager` |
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

No live pair was fired. Nothing in this package claims a live result.

### 5.0 · The pairs this round adds — the relay forgery first

**The one that matters most.** Two disposable companies, ALPHA and BETA, a
handset in each, a live call in each. Run every CONTROL before its attack, so a
refusal that is really an outage is visible.

| # | do | expect |
|---|---|---|
| R1 | **CONTROL, first.** From ALPHA's browser, hang up ALPHA's own call | it ends. If not, stop — the guard is refusing legitimate work |
| R2 | On 181, loopback, **with no Authorization header at all**: `curl -X POST http://127.0.0.1:<socket-api port>/api/v1/transfer-call -H 'Content-Type: application/json' -d '{"data":{"tenant_proof":"socket-api","domain":"<BETA domain>","requested_extension":"<BETA ext>","allowed_queue_uuids":null,"uuid":"<BETA live call>","value":"<ALPHA ext>"}}'` | **BETA's call must NOT move.** The socket-api log must show one `relay-tenant` line with `no-acting-for-domain` |
| R3 | the same, from a container on the docker bridge | same answer. A peer address is not a credential |
| R4 | the same at `/api/v1/monitor-call` with `{"data":{"tenant_proof":"socket-api","domain":"<BETA domain>","uuid":"<BETA live call>","code":"eavesdrop"}}` | nothing is heard |
| R5 | **CONTROL.** The AI receptionist warm-transfers a real ALPHA call (the one live caller of this route) | it still transfers. If it does not, e26 broke the only caller there is |
| R6 | **CONTROL.** The same POST with `acting_for_domain` set to ALPHA's domain and ALPHA's own call uuid, with the credential | it transfers, and the log line says `stamped` |
| R7 | Run R2 **twice**: once with `PRIVATE_CALL_SECRET` set in socket-api's environment and once without | both must refuse. Without e27 the second answer was different |
| R8 | Open a socket to socket-api presenting the internal credential, from loopback, with `TRANSCRIBE_LOGIN_REMOVED=enforce` | refused. **CONTROL:** an ordinary user token from the same address connects |
| R9 | `grep -c` the credential in the two pm2 log files after L1, L2 and a rotation | 0 for the NEW value. **CONTROL:** `exercise/holder-census.py` must still find the canonical `.env`, or the zero means nothing |

None of R1–R9 has been run. **They need a deploy, and deploy is not approved.** Use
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

### The two-handset pairs for step 11 — the only proof the switch half works

Steps 1–16 are HTTP and socket; none of them proves what the **switch** does.
That needs real audio on real handsets, in a **disposable company**, and it is
**NOT fired here**.

Set up two live queue calls at the same time: a customer talking to **G** in
SALES, and a customer talking to **T** in SUPPORT. Note both call uuids from
the live-calls board. **S** supervises SALES only.

| # | Do this | Expect |
|---|---|---|
| A | **CONTROL, before `MONITOR_QUEUE_ENFORCE` is set.** As **S**, listen to **T**'s SUPPORT call | Audio connects, **and** `journalctl -u esl-manager` shows one `{"kind":"monitor-queue","decision":"would-refuse","reason":"queue-not-in-reach"}`. If it refuses in report mode, something other than this guard is refusing |
| B | Set `MONITOR_QUEUE_ENFORCE=enforce`, `systemctl restart esl-manager`. As **S**, listen to **G**'s SALES call | **Audio connects.** This is the control that matters most — a guard that refuses everybody looks identical to a guard that works |
| C | As **S**, same button, same moment, **T**'s SUPPORT call | No audio. The screen says "You can only listen to calls in the contact centres you look after." One `"decision":"refused"` line |
| D | Repeat B and C for **whisper**, **barge** and **takeover** | Same pair each time — all four modes go through the one guard |
| E | **CONTROL** as **O** (owner, reach `null`): **T**'s SUPPORT call | Audio connects. Proves `null` still means every contact centre |
| F | **CONTROL**: a direct extension-to-extension call between two colleagues, as **O** | Audio connects. As **S**, the same call: refused, reason `not-a-queue-call` |
| G | **CONTROL** as **G** (an agent, reach `[]`): **G** tries to listen to a colleague | Refused, reason `reach-empty` |

### The call-control pairs for steps 21-26 — TWO disposable companies, two handsets

**NOT FIRED HERE.** Nothing in this package has touched a live call. These need
the owner's approval and **two disposable companies**, because the thing being
proved is a boundary between companies and one company cannot demonstrate it.

Set up: company **ALPHA** (domain `A`) with agents **G** (extension `EA1`) and
**H** (`EA2`), and supervisor **S** who supervises ALPHA's SALES only. Company
**BETA** (domain `B`) with agent **X** (`EB1`). Two real handsets in ALPHA, one
in BETA. Put a live call up in each company and note both uuids and both SIP
Call-IDs from the live-calls board.

**Run every CONTROL first, BEFORE flipping anything.** A guard that refuses
everybody looks identical to a guard that works, and that failure mode has
already cost this project one deploy.

| # | Do this | Expect |
|---|---|---|
| **P0** | **CONTROL, before step 21 is even applied.** As **G**, take a call to your phone from the work list; park it; merge two of your own calls; add **H** to that conference | All four work. This is the "before" picture. If any of them is already broken, it is not this lane |
| **P1** | Apply steps 21 and 22. Restart socket-api, then `systemctl restart esl-manager`. Leave both switches unset | Nothing refuses. Repeat **P0** in full: all four still work |
| **P2** | Watch `journalctl -u esl-manager \| grep -E 'call-control\|hangup-tenant'` for a full working day | **Zero** `would-refuse` lines from real staff. A `no-tenant-on-request` on a transfer means step 21 is not live, or the transfer came over `POST /api/v1/transfer-call` |
| **P3** | **CONTROL FIRST.** Set `HANGUP_TENANT_ENFORCE=enforce`, `systemctl restart esl-manager`. As **G**, repeat **P0** in full | All four STILL work. Do not go on to P4 until this passes |
| **P4** | As **S** in ALPHA, using **BETA's** call uuid: press take-call on the work list (or POST the socket event) | The call in BETA does **not** move. One `{"kind":"call-control","decision":"refused","reason":"target-not-yours"}` line, with a `{"kind":"hangup-tenant",…,"reason":"tenant-mismatch"}` line beside it naming BETA's domain |
| **P5** | **CONTROL** for P4: as **S**, the same button on **H's** call in ALPHA's SALES | The call moves. Proves P4 refused the tenant, not the button |
| **P6** | As **S** in ALPHA, park **BETA's** call by its SIP Call-ID | Nothing is parked. No `valet_park` in the journal, and no `park-<BETA's domain>` lot anywhere |
| **P7** | **CONTROL** for P6: as **G**, park your own call | It parks, and the lot is `park-<ALPHA's domain>`. Pick it up from another ALPHA handset to prove the slot really works |
| **P8** | As **S** in ALPHA, add BETA's leg to an ALPHA conference by naming BETA's uuid | Nothing joins. `target-not-yours` |
| **P9** | As **S** in ALPHA, name a conference id built from **BETA's** two uuids and try to add somebody to it | Nothing joins. `conference-other-tenant` if BETA's conference has members, `target-not-yours` if it does not |
| **P10** | **CONTROL** for P8 and P9: **G** and **H** in ALPHA merge, then **G** adds a third ALPHA colleague to that conference | Both work, and all three can hear each other. **This is the outage control.** Warm transfer and conference merge are the two things a mistake here would break |
| **P11** | As **S**, transfer with a name containing a newline or a `%0A` (curl the socket, or POST the HTTP route) | No command at all. `unsafe-argument` |
| **P12** | Step 26: `MONITOR_QUEUE_ENFORCE=enforce`, restart. As **S** (SALES only), take a call in ALPHA's **SUPPORT** queue | Refused, `queue-not-in-reach` |
| **P13** | **CONTROL** for P12: as **S**, the same on a SALES call; and as the ALPHA **owner** (reach `null`) on the SUPPORT call | Both work |
| **P14** | **CONTROL, the one that is not this guard at all:** as **G**, end your own call with the red button on the web phone | It ends. The web phone uses a SIP BYE (`src/context/dialpad-context.tsx`, JsSIP `session.terminate`) and never comes through here. If this breaks, something else did it |
| **P15** | Before step 24, check the AI receptionist's hand-off: `grep -c "transfer-call ~ req.body" /root/.pm2/logs/socket-api-out-*.log` | It was **0** on 21 Sep. If it is no longer 0, an AI hand-off is in real use and **step 24 will break it** until that route carries a stamp. See RESCUE-HANGUP-EVIDENCE.md §2.7.3 |

**The negative control for the whole exercise.** Run **P4** while both switches
are still unset. It must **succeed** and write one `would-refuse` line. If it
already refuses in report mode, something other than this guard is refusing and
the rest of these results mean nothing.

**Clean up:** delete both disposable companies and every account in them. Never
change a real customer's role, PIN, policy value or credentials to run a proof.

| H | Both queue ids must be real **24-hex ObjectIds** | A dashed uuid is dropped by the id check and **both** halves refuse, which reads as a working guard and proves nothing. Check the ids first |

**CDR:** rows must be written for the calls in B and C alike — the refusal in C
must not disturb the underlying call, and the two customers must hear nothing
change. Confirm both calls are still up after C.

### The transcript pairs — TWO disposable companies, two handsets

**Control first, and run it BEFORE deploying steps 27-28 as well as after.**
The whole point is that transcribing your own call must keep working.

Set up two disposable companies, **A** and **B**, each with one agent handset.
Delete both afterwards.

| # | Who, on which handset | Do this | Expect BEFORE step 27-28 | Expect in REPORT (after 27-28) | Expect in ENFORCE (after 24) |
|---|---|---|---|---|---|
| T1 | **CONTROL** — agent in A, on their own live call | press Transcribe in the web phone | live text appears | live text appears, **no `transcript-tenant` line in the log** | live text appears |
| T2 | **CONTROL** — the same agent | press Stop, then Resume | transcription stops and resumes | the same, no log line | the same |
| T3 | agent in A, holding a `sipCallId` from a live call in **B** (read it out of B's own console; never guess) | emit `transcript` with that `sipCallId` | **B's call starts streaming** — this is the defect | it still starts, **and one `"decision":"would-refuse","reason":"tenant-mismatch"` line names A's requester and B's channel domain** | **nothing is issued. `"decision":"refused"`, and B's call audio never leaves the platform** |
| T4 | the same, with `transcript-stop` and a `callerUniqueId` from B | emit it | **B's transcription stops** | it still stops, logged `would-refuse` | nothing is issued |
| T5 | **CONTROL, THE ONE THAT PROVES A REFUSAL IS THE GUARD AND NOT AN OUTAGE** — agent in B, on their own call | press Transcribe, at the same moment as T3 | works | works | **works** |
| T6 | supervisor in A whose contact centres include the agent's queue | transcribe that agent's live call | works | works | works |
| T7 | supervisor in A whose contact centres do NOT include it | the same | works | works, logged `would-refuse` / `queue-not-in-reach` | refused once `MONITOR_QUEUE_ENFORCE` is on (step 26) |
| T8 | admin in A | save a change to a contact centre in A | the queue reloads | the same, no line | the same |
| T9 | admin in A, with a `domain` naming **B** on the wire | the same | **B's queue reloads** | logged `would-refuse` / `no-tenant-on-request` or `queue-other-tenant` | the command carries A's domain, never B's |

**How to read T3 and T4 honestly.** "B's call audio never leaves the platform"
means the audio stream is never started, not that some exfiltration was
blocked: the stream target is a server-fixed `ws://localhost:5555` that no
browser can move, and that was verified statically (§2.7.5). What enforce stops
is one company recording, reading and stopping another company's conversation.

### The internal-route pairs — steps 32-34

These are HTTP, not handsets. Run them **from the box**, and do not try to reach
port 3003 from anywhere else — whether the edge can route to it was never
tested and must not be.

| # | Request | Expect in REPORT | Expect with `INTERNAL_CALL_ENFORCE=enforce` |
|---|---|---|---|
| I1 | **CONTROL** — the AI receptionist's real warm transfer, through default-api | works | **works** (this is what step 30 exists for) |
| I2 | from the box, `Host: localhost`, WITH the bearer | 200 | 200 |
| I3 | from the box, WITHOUT the bearer | 200, one `"reason":"no-credential"` line | 403 |
| I4 | from the box, a WRONG bearer | 200, `"reason":"credential"` | 403 |
| I5 | **CONTROL** — confirm the log line carries `peer_ip` and `host_claim` together | both present | both present |

**Before I3 and I4 mean anything, step 31's rotation must have happened.** While
`PRIVATE_CALL_SECRET` is unset on socket-api the credential test fails open and
logs `secret-not-configured`; while it is set to the value published in the
bundle, anyone who can read that file can pass it.

### The internal-secret pairs — steps 35-41

These are the ones that prove the rotation is real. **Run every CONTROL first.**
No disposable company is needed; these are service-level, not tenant-level.
Host for every row: 104.194.8.181.

| # | What to do | Expect BEFORE step 36 | Expect AFTER steps 36-37 |
|---|---|---|---|
| S1 | **CONTROL, and run it first.** Sign in on the real website and make one ordinary call through the web phone | works | **works — unchanged.** If this breaks, the credential change has broken user sockets, which it must never do |
| S2 | **CONTROL.** `pm2 logs socket-api` across a restart | no `[MCM_INTERNAL_SECRET]` line | exactly ONE `[MCM_INTERNAL_SECRET]` line, saying the variable IS set, naming no value |
| S3 | Search the running bundle for the old credential, on 181, read-only: `md5sum` the 259 bytes the settings module used to carry — or simply `grep -c` the value you are rotating away from, in a shell where you already hold it | **1** — the literal is in the file | **0** — and `grep -c PRIVATE_CALL_SECRET dist/src/index.js` is still positive, which is the control proving the search works |
| S4 | Unset `PRIVATE_CALL_SECRET` on socket-api, restart, and watch S1 again. **Then put it back.** | n/a | the ordinary call **still works**, and the log carries the loud not-set line. This is the proof that a missing variable disables the credential, not the product |
| S5 | Open a socket to socket-api from another machine, presenting the credential as the handshake token | accepted as `{type:"transcribe"}` | **report mode:** still accepted, and one `"kind":"internal-socket"` line appears carrying that machine's address. **After step 41:** refused |
| S6 | **CONTROL for S5.** The same socket from 127.0.0.1 on the box itself, with the credential | accepted | accepted, in both modes. Without this, an S5 refusal only means the login is broken |
| S7 | During phase 1 of the rotation, call one internal route with the OLD value and then with the NEW one | only the old works | **both work.** That is the whole point of the second value, and it is what makes a one-at-a-time switch-over safe |
| S8 | After phase 3, call the same route with the OLD value | works | **401.** And S7's new value still works — that pair together is the proof the rotation finished |

**S3, S5 and S8 are the three that matter.** S3 proves the credential is out of
the file. S5 proves it is no longer a login from anywhere. S8 proves the
published value is dead.

### The hang-up pairs — TWO disposable companies, two handsets

The cross-company half cannot be proved inside one company. Use **two**
disposable companies with their own test accounts, and delete them afterwards.
Never use a real customer's call.

Set up: company **A** with contact centres SALES and SUPPORT, agent **G** in
SALES, agent **T** in SUPPORT, supervisor **S** over SALES only, owner **O**.
Company **B** with agent **X**. One live call in A on **G**'s handset, one live
call in B on **X**'s handset, at the same time. Note both call uuids from each
company's own live-calls board.

| # | Do this | Expect |
|---|---|---|
| A0 | **Prove the bytes are the ones you shipped.** `md5sum /opt/esl-manager/lib/index.js /var/www/prod/socket-api/dist/src/index.js` must equal the post-apply md5s the patchers printed; then `systemctl show -p ExecMainStartTimestamp esl-manager` against `stat -c %y` on the file — **the process must be newer than the file.** Timestamps, never pids | both match |
| A1 | **CONTROL, FIRST, before anything is enforced.** As **G**, end your own call from the web phone's red button | The call ends. This is the control that matters most, and it must be run before and after every flip. It does not even use this path — it is a SIP BYE — so if it ever stops working, the cause is not this guard |
| A2 | **CONTROL.** As **S**, end **G**'s SALES call from the live-calls board | The call ends, and `journalctl -u esl-manager \| grep hangup-tenant` writes **nothing**: S is in reach, so there is no line at all |
| A3 | As **T** (an agent, reach `[]`), end **G**'s call from whatever board T can see | In report: it ends, and one `{"kind":"hangup-tenant","decision":"would-refuse","reason":"reach-empty"}`. After step 19: it does NOT end, `"decision":"refused"`, and G's customer hears nothing change |
| A4 | As **S**, end **T**'s SUPPORT call | In report: it ends, one `would-refuse` with `"reason":"queue-not-in-reach"`. After step 19: refused |
| A5 | **CONTROL** as **O** (reach `null`), end **T**'s SUPPORT call | It ends, in every mode. An owner who cannot end a call means the guard is refusing everybody |
| B1 | **THE CROSS-COMPANY PAIR.** Signed in as **S** of company A, send `call-hangup` with **X**'s call uuid from company B | In report: one `{"decision":"would-refuse","reason":"tenant-mismatch","gate":"HANGUP_TENANT_ENFORCE"}` **and the call in B ends** — that is the defect, seen happening. After step 17: `"decision":"refused"`, **and X's call is still up and audible** |
| B2 | **CONTROL, in the same minute as B1.** As **B**'s own supervisor, end **X**'s call | It ends. Without this the refusal in B1 proves only that something refused |
| B3 | **AUDIT D-A1, the attack that bounced the first fix.** Same browser, same session as B1: `{uuid: <A's own live call>, b_leg_uuid: <B's live call>}` | **A's call ends and B's call SURVIVES**, in report and in enforce alike — this one is closed by derivation, not by a switch. The log carries one line for the refused leg. Repeat with `bLegUuid`. **Until this passes on the live system, no hang-up row may be marked CONFIRMED** |
| B4 | **AUDIT D-A5.** Same browser: emit `remove-call-conf` with `{confId: <A's conference>, uniqueId: <B's live call>}` | In report: logged `tenant-mismatch` and B's call ends. After step 17: refused, **B's call survives**. **CONTROL:** removing a real member of A's own conference still works |
| B5 | **AUDIT D-A4.** Roll back ONLY `apply-socket-hangup-identity.sh`, leave `HANGUP_TENANT_ENFORCE=enforce`, and repeat B1 with the browser setting `data.domain` to **B's** domain | **B's call survives**, refused as `no-tenant-on-request`. Then re-apply step 14 before going further |
| C | **CDR.** Pull the call records for every call above | A row for each real call, with its true duration. The refusals in A3, A4 and B1 must leave the underlying call's CDR exactly as an ordinary hang-up would — a refused hang-up writes **no** CDR of its own, because no call ended |
| D | Repeat A1 after every flip | Still ends. An agent who cannot end their own call is the outage this whole design is shaped around |

**The negative control for the whole exercise.** Before step 17, run B1. It must
still END the call in B and write a `would-refuse` line. If the call in B is
already refused while `HANGUP_TENANT_ENFORCE` is unset, something other than
this guard is refusing it, and nothing below can be read.

---

## 6 · What this package does NOT close

Stated plainly so nobody reads a gap as a fix.

1. **The switch half is now BUILT — see §6.1 — but it is not deployed and
   nothing here is live.** Everything else in this list still stands.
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

## 6.0 · D-R3(d): EVERY HTTP route and NATS publisher swept for body pass-through

The re-audit asked for the sweep, not the two routes it happened to name.
Measured on the FULLY CHAINED patched bundle
(`exercise/.work/apply-socket-transcribe-login-removed/chainpin-control/src/index.js`),
22 Sep 2026, host 215. **21 `router.*` registrations, of which 14 publish to
NATS.**

**The question that decides severity is not "does it forward the body" but
"does what it forwards reach esl-manager".** esl-manager subscribes to exactly
eight subjects (`cacheevents`, `callcenter.held.calls`,
`callcenter.live.snapshot`, `callcenter.monitor`, `callcenter.park.lots`,
`callfsevents`, `campaign-system-events-response`, `transcript.request`).
A payload on any other subject cannot move a call, whatever it carries.

| route | subject | body forwarded? | reaches esl-manager? | closed by |
|---|---|---|---|---|
| `POST /api/v1/transfer-call` | `callfsevents` | **was: the WHOLE body** | **YES** | **e26** — allowlist, tenant set server-side |
| `POST /api/v1/monitor-call` | `callcenter.monitor` | **was: the WHOLE body** | **YES** | **e26** — allowlist, tenant set server-side |
| `POST /api/v1/publish-event` | `user.publish.general.event` | **yes, `req.body` whole** | no | **NOT CLOSED.** Cannot move a call. On the board |
| `POST /api/v1/event-task/update` | `chat.task.update` | yes, `req.body.data` | no | **NOT CLOSED.** Cannot move a call. On the board |
| `POST /api/v1/meeting/update` | `chat.event…` | yes, `req.body.data` | no | **NOT CLOSED.** Cannot move a call. On the board |
| `POST /api/v1/push-inbound-sms` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/v1/notification-send` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/v1/change-video-status` | `user.change.video.status` | no — builds its own | no | nothing to close |
| `POST /api/v1/video-recording-file` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/v1/notification-setting-update` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/v1/callcenter-update-webhook` | not an esl subject | no — builds its own | no | e21 gave it a gate; nothing to strip |
| `POST /api/v1/notificationStatus` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/v1/user/role-update` | not an esl subject | no — builds its own | no | nothing to close |
| `POST /api/update-asr` | `asr.update` | — | no | e21 gave it a gate |

**Two false positives I found in my own first pass, named rather than dropped.**
A first run of the sweep reported `/api/v1/role-changed` and a second
`/api/v1/change-video-status` as having NO gate at all. Both are **commented
out** — `// NatsController.publishEvent(...)` — and my route regex matched the
commented registration. They are dead text, not routes. And `/api/v1/publish-event`
was first reported as closed by e26: it is the route immediately BEFORE the
one e26 edits, so the inserted helper slab fell inside its slice. It is NOT
closed, and the row above says so.

**The socket surface is swept separately and by a test, not by a table:**
`tests/socket-stamp-strip-test.cjs` enumerates every `socket.on(` acceptance
point in the patched bundle and asserts that each one whose payload reaches one
of the eight subjects strips the stamp before publishing.

**default-api `services/SocketApiService.js`** has no pass-through of its own to
close: `callSocketApi(endpoint, method, data)` forwards whatever its CALLER
hands it, and the caller that matters, `AIController.aiTransferCall`, forwards
`req.body` whole from a `PrivateCallAuth` route whose Joi schema is
`.unknown(true)`. So a holder of the internal credential could add
`tenant_proof` there too — and after e26 socket-api drops it on the floor,
which is why the fix is at the relay and not at the sender.

## 6.1 · The monitoring wire contract, written down once

This is the only place it is defined. Every half is built against this table
and nothing else.

**The field is `data.allowed_queue_uuids`, on the `callcenter.monitor` NATS
payload.** It is minted by default-api at `POST /socket-verify` from the
caller's resolved role and membership rows, carried by socket-api, and never
touched by the browser — the same trust chain `domain` already uses.

| value | meaning | what esl-manager does |
|---|---|---|
| **absent** (key not present) | the carrier half is not deployed | **refuse** — `no-reach-on-request`. In report mode: log and allow |
| **`null`** | every contact centre in this tenant (account owner, company-wide admin) | no queue filter. The caller still passes every other check |
| **`[]`** | **none** — and this is how `may_monitor: false` arrives | **refuse, always.** `[]` is NEVER read as "no filter" |
| **`[ids]`** | those contact centres, 24-hex ObjectIds | read `cc_queue_id` off the **live channel** and refuse unless it is in the list |

`null` and `[]` are different values and stay different all the way down.
Reading `[]` as "no filter" is the exact shape of bug that turns a narrowing
into a widening, so it has its own test and its own control.

`data.monitor_scope_enforced` also rides along. It is **informational only**:
esl-manager has its own switch and never takes the upstream's word for whether
to enforce.

### Why this field and not S-3's `data.monitor_scope`

The two halves did not meet. Measured, not assumed: `edits/e09_socket_monitor_scope.py:114`
always assigns `data.allowed_queue_uuids`, and S-3's
`patch_esl_monitor_queue.py` read `data.monitor_scope`, which nothing sends —
so its fail-closed branch would have **refused every monitor request on the
platform**. The reader was moved to the sender, not the other way round:

1. socket-api is the newer, **audited** half. Its live bytes are md5-pinned and
   its whole lifecycle exercised. Re-deriving anchors inside 99,729 bytes of
   eval-wrapped webpack to add a redundant field buys no security.
2. `may_monitor: false` is **already** encoded, in the safe direction, as `[]`.
   A separate boolean would be a second source of truth for one decision, and
   when `may_monitor: true` meets `queue_uuids: []` somebody has to pick a
   winner. That is how a narrowing becomes a widening.
3. `undefined` and `null` survive JSON distinctly (`JSON.stringify` omits an
   undefined key), so "field missing → fail closed" needs no boolean.
4. S-3's `monitor_scope` also carried `system_role`. The switch must not decide
   on a role: that belongs at the minter, where the role is resolved.

`patch_esl_monitor_queue.py` is **retired** — see
`backend-patches/contact-center-authz/RETIRED-patch_esl_monitor_queue.md`.
There is now exactly one esl-manager patcher, and `apply-esl-monitor-reach.sh`
**refuses with exit 3** if it finds `MCM_MONITOR_QUEUE_V1` on the bundle, so the
two can never both be applied.

### The queue comes off the live channel, never from the browser

`uuid_getvar <target> cc_queue_id`, beside the `sip_h_X-Domain` tenant proof,
for the same reason: esl-manager is the only participant that can read the
truth of the target channel instead of a claim about it. The browser names a
call uuid or an extension and never a queue.

The check sits **after** the tenant proof and **before** anything is
originated, so a refusal costs one `uuid_getvar` and never a channel. Both
entry points — the `callcenter.monitor` request/reply and the
`case "call-monitor"` on the ESL event stream — call `monitorCall(data)`, so
one guard covers both. That ordering is asserted by byte offset in
`backend-patches/contact-center-authz/tests/verify-monitor-queue-chain.sh`
and behaviourally (nothing originated on a refusal) in the harness.

### Report then enforce

`MONITOR_QUEUE_ENFORCE`, default **report**. Anything but the exact word
`enforce` logs one `would-refuse` line and lets the request through. A wrong
refusal here is a supervisor who cannot listen to their own contact centre, so
it ships in report and step 13 is the step that refuses.

It is deliberately **not** the same variable as socket-api's
`MONITOR_SCOPE_ENFORCE`: two processes, two unit files, and the order needs
them flipped independently.

### Either half alone must be safe — and both are, by test

| | what happens | test |
|---|---|---|
| old socket-api + **new** esl-manager | no field on the payload; report mode allows everybody and writes one `would-refuse` line each time | §13 of `exercise/verify-esl-monitor-reach.cjs` |
| **new** socket-api + old esl-manager | the extra field is simply ignored. Not fatal — and that is also the finding: today the switch checks no queue at all | §13, run against the unpatched live bytes |

### What this does NOT cover

- socket-api's `POST /api/v1/monitor-call` (behind `InternalServerCall`,
  internal hosts only) publishes to `callcenter.monitor` from a request body
  and sets no reach. Under enforce it is refused as `no-reach-on-request`,
  which is fail-closed and correct, **and it will stop that route working**.
  Measured on 181 on 21 Sep: `monitor-call` appears in exactly **one** file
  under `/var/www/prod` — socket-api's own bundle — with `callcenter.monitor`
  finding that same one file as a positive control, so no other service in that
  tree calls it. That is not a proof that nothing outside `/var/www/prod` does.
  Watch report mode for it before step 13.
- **Hang-up is now BUILT — see §6.2 — and is not deployed.** The reach field
  and its four values are the same contract on both subjects; only the guard
  that reads it differs.

---

## 6.2 · The hang-up wire contract, and what it shares with monitoring

`call-hangup` rides the **`callfsevents`** NATS subject, not `callcenter.monitor`,
and lands on `CallController.hangupUuid`. Measured on 181 on 21 Sep, read-only:
`hangupUuid` has exactly **one** caller in the whole esl-manager bundle (the
`case "call-hangup"` arm), and `call-hangup` is named in exactly **two** files
on the box — socket-api's bundle and esl-manager's. The control search for
`callfsevents` finds socket-api, socket-presence-api and esl-manager;
socket-presence-api has the publish helper but names `call-hangup` **zero**
times, with its own `presence` string (2) as the positive control. So **the
only publisher of a hang-up today is socket-api**, and there is no internal
publisher to exempt.

| field | who sets it | what esl-manager does |
|---|---|---|
| `domain` | socket-api, from the verified token, **overwriting the browser** | compared with `sip_h_X-Domain` read off the target channel |
| `requested_extension` / `supervisor_extension` | socket-api, from the token | compared with the target channel's extension to decide "your own leg" |
| `requested_by` | socket-api, from the token | written into every log line |
| `allowed_queue_uuids` | socket-api, from the minted claim | the SAME four values as §6.1, for somebody else's call only |
| `rescue` | the browser | **a label for the log line, never a gate** |

**"Your own leg" is the extension**, because the extension is the only
per-person identifier on the channel. The dialplan service on 181 sets 23
`X-Domain` headers and no `sip_h_X-User*` of any kind, so the name
`sofia/internal/<ext>@<domain>` and `cid_num` are all there is. That is the
same definition the live monitor guard already uses for "you cannot monitor
your own call".

**The blast radius is smaller than it looks, and that is measured.** The
agent's own hang-up on the web phone does **not** use this path: the console
ends a call with JsSIP `session.terminate()` — a SIP BYE straight to the
switch. `call-hangup` is the supervisor/board path. Six buttons in this
repository emit it, and **five of them send no `rescue` at all**:
`monitoring/all-calls`, `monitoring/all-users`, `monitoring/department`,
`monitoring/call-queue` and `dashboard/live-dashboard` all send
`{data:{call_uuid}}`; only the auto-dialer campaign summary sends
`rescue: true`. So the tenant stamp was not merely bypassable — it was absent
from five of the six places the product itself ends somebody's call.

Two switches, both default report, deliberately not the same variable:
`HANGUP_IDENTITY_ENFORCE` on socket-api, `HANGUP_TENANT_ENFORCE` on
esl-manager, and the reach reuses `MONITOR_QUEUE_ENFORCE`.

### Either half alone must be safe — and both are, by test

| | what happens | test |
|---|---|---|
| old socket-api + **new** esl-manager | no tenant on the payload; report allows everybody and writes one `would-refuse` line with reason `no-tenant-on-request` | §11 of `exercise/verify-hangup-tenant.cjs` |
| **new** socket-api + old esl-manager | every field the new carrier adds is a field the unpatched `hangupUuid` never reads, and the one it does read, `domain`, is now filled correctly instead of by the browser. Proven by listing the keys the unpatched bundle reads and diffing | §11, against `live-bytes/20260921-1403` |

---

## 7 · Every test command and its real exit code

Exit codes were redirected to a file and echoed. None was read through a pipe.

```
bash exercise/build-install.sh <default-api checkout>            -> 0
      esbuild per file; the @/ alias must not survive; node --check

bash exercise/run-lifecycle.sh                                   -> 0   243 checks, 0 failed
      per patcher: dry run / apply / re-apply / two-phase rollback / foreign tree
      plus the guard-key gate, the chain pin, and the three harnesses below

  node exercise/module-load-and-symbols.cjs                      -> 0    48 checks
  node exercise/verify-patched-behaviour.cjs                     -> 0    69 checks
  node exercise/verify-hangup-tenant.cjs                         -> 0   172 checks
      it asserts on the KILL LIST lifted from the real patched hangupUuid,
      not on a verdict: five mutants, incl. the audit's own D-A1 defect

bash exercise/run-after-d1.sh                                    -> 0    26 checks
      D-1's REAL script first, then both AuthController patches on top,
      reverse rollback, and an out-of-order rollback refused

node tests/patch-marker-rollback-test.cjs                        -> 0   207 checks
      every apply-*.sh passes §2.a-2.g, and the four markers of the monitoring
      and hang-up chains are named outright rather than left to discovery

tsc -p tsconfig.json (default-api, at 81d5cd9)                   -> 2    8 errors
      the same 8 the commit message records; none in an edited file; emit succeeded

npm run test:core                                                -> 0
npx tsc -b --force                                               -> 0
      and, with a deliberate type error planted in a scratch file,       -> 1
      TS2322 on that file and nothing else, so the compiler is real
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
| `apply-socket-hangup-identity.sh` (V2) | `0e459ea4…a865e` → `a73ad0aa…38d7` | 0 | 0 | 0 | 0 → `0e459ea4…a865e` | **3** |
| `apply-esl-hangup-tenant.sh` (V2) | `0bb599e1…43e3` → `6e3aa236…8f3f` | 0 | 0 | 0 | 0 → `0bb599e1…43e3` | **3** |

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

---

## 8 · The internal service secret: every holder, and how to rotate it

`PRIVATE_CALL_SECRET` is the platform's ONE internal service credential. It is
the Bearer token `PrivateCallAuth` accepts on default-api and tenant-api, the
key FreeSWITCH's lua sends to `/api/internal`, and — until step 36 — a string
literal compiled into socket-api's own bundle and a bare socket login.

**It is published.** It is committed, inside two byte-identical replicas of
socket-api's bundle, on about twenty pushed branches of this repository
including the release candidate. The repository is private, not public. The
full incident record, including which commits and which branches, is
`docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md`. **Rotation is the fix.**

The value is never printed anywhere in this package. Everything below compares
by hash. Its current md5 is `4ba642f1fd8a9066e8650db4b23436e9`, 259 bytes.

### 8.1 · The checklist — every holder measured on 181, 21 Sep 2026

> **CORRECTED 22 Sep 2026 (re-audit D-R1). The list below accounts for 53 files.
> There are 72.** The earlier scan used a TOKEN REGEX; a raw SUBSTRING scan
> finds more, because a regex cannot see the value inside a compiled bundle,
> inside a `.bak` copy of one, or inside a log line a service printed.
>
> Re-measured with `exercise/holder-census.py`, read-only on 181, 22 Sep 2026:
> **80,916 files scanned, 67 oversized skipped, 0 unreadable, 72 holders.**
> Positive control: the canonical `/var/www/prod/default-api/.env` IS in the
> result. Negative control: a same-length string that is not the value is in
> **0** of them.
>
> | class | count | in the checklist below? |
> |---|---|---|
> | env files and env backups | 55 | the checklist says 38 backups |
> | backup copies of patched files | 13 | 4 `config.lua` yes; **9 `socket-api/dist/src/index.js.bak-*` NO** |
> | the live socket-api bundle | 1 | yes |
> | `/etc/freeswitch/scripts/config.lua` | 1 | yes |
> | **pm2 logs** | **2** | **NO — see 8.3** |
>
> Two holders the checklist does not name at all: **captain-api**
> (`/root/captain-api-py/.env`) and **jibri** (`/etc/jitsi/jibri/upload.env`).
> Phase 4 as written would therefore leave the old credential readable in at
> least 13 places after the rotation had been declared finished.
>
> **`142.93.121.121` — NOT CONTACTED. The owner must check it.** The project's
> notes say it shares APIs with 181. Nobody has run the census there and its
> holders are UNKNOWN. That is not "clean"; it is "unmeasured".
>
> Re-run after phase 3 with the NEW value. The 72 must fall to the live holders
> only.


Read by a script over ssh that held the secret in memory and printed only paths
and counts. 10,985 files searched; control needle `JWT_SECRET`, 66 files.
Host for every row: 104.194.8.181 (`mcm-api-new`).

| # | Holder | Role | Where the value lives | Verified how |
|---|---|---|---|---|
| 1 | **default-api** | accepter **and** sender | `.env` | value found |
| 2 | **tenant-api** | accepter | `.env` | value found |
| 3 | **socket-api** | accepter (HTTP + socket) **and** sender | **NOWHERE — it runs on a literal compiled into `dist/src/index.js`** | value found in the bundle; `PRIVATE_CALL_SECRET` is 0 in its `.env` (seven keys, none of them this) and 0 in `/proc/715836/environ` (61 variables) |
| 4 | **chat-api** | sender (`Bearer` to default-api) | `.env` | value found |
| 5 | **campaign-api** | holder | `.env` | value found |
| 6 | **security-api** | holder | `.env` | value found |
| 7 | **esl-manager** | sender (campaign outcome, `Bearer`) | `/opt/esl-manager/.env` | value found; it already logs a plain-English error when the variable is missing |
| 8 | **fs-configuration-manager** | holder, and it is RUNNING with it in its environment | `/opt/fs-configuration-manager/.env` | value found in the file AND in pid 284451's `/proc/<pid>/environ` |
| 9 | **FreeSWITCH lua** | sender to `http://127.0.0.1:3000/api/internal` | `/etc/freeswitch/scripts/config.lua`, as `fs_internal_key` | value found |
| 10 | **mcm-livekit chat-agent** | sender | `/opt/mcm-livekit/secrets/.env` and `services/chat-agent` env | value found; reads `MCM_PRIVATE_CALL_SECRET` first, then `PRIVATE_CALL_SECRET` |
| 11 | **mcm-livekit call-agent** | sender | `/opt/mcm-livekit/services/call-agent/.env.local` | value found; reads `AGENT_API_SECRET`, then `MCM_PRIVATE_CALL_SECRET`, then `PRIVATE_CALL_SECRET`, then `INTERNAL_API_SECRET`, then falls back to the string `dev-only-change-this-secret` |

**And 38 `.bak` / `.do-version` / `.localdb-version` copies of those `.env`
files, plus four `config.lua.bak-*`, also carry the value.** They are not
holders — nothing reads them — but they are copies of the credential sitting on
the disk, and rotating the live files leaves every one of them behind. Delete
them, or accept that the old value is still readable on the box.

**Nothing found in:** notification-api, sms-api, media-api, video-api,
calendar-api, contact-api, recorder-portal, the connectors, `/opt/status-monitor`,
any crontab or any systemd unit. Those services name the variable in their
compiled config but hold no value.

### 8.2 · Who ACCEPTS it, and on what

| Service | File | Routes / events | Comparison today |
|---|---|---|---|
| default-api | `dist/middlewares/PrivateCallAuth.js` | every `/internal` route, including the ones Captain calls | `sha256` + `timingSafeEqual`, Bearer required — **correct already** |
| tenant-api | `dist/middlewares/PrivateCallAuth.js` | its internal routes | `===`, no scheme check — **e25 fixes the comparison** |
| socket-api | `dist/src/index.js`, `InternalServerCall` | the 19 internal routes, plus the two bare ones — e21 | hand-written constant time — e21 |
| socket-api | `dist/src/index.js`, `ensureVerifiedUser` | **every socket, before any call-control stamp** | `===`, and it **returns early** — **e23 fixes it** |
| socket-api | `dist/src/index.js`, the connection middleware | logs the socket in as `{type:"transcribe"}` | `===` — **e23 fixes it** |

### 8.3 · Is it ever written to a log?

Measured on 181, counts only, never printing the matching line:

| File | `console.log` | `authorization` | `Bearer` |
|---|---|---|---|
| `/opt/esl-manager/lib/index.js` | 187 | 13 | 11 |
| `/var/www/prod/socket-api/dist/src/index.js` | 74 | 3 | 4 |
| `default-api` PrivateCallAuth | 0 | 4 | 1 |
| `tenant-api` PrivateCallAuth | 0 | 1 | 0 |
| `/etc/freeswitch/scripts/config.lua` | 0 | 0 | 0 |

Neither accepter logs anything at all, and nothing e21, e22, e23, e24 or e25
adds writes a token or a header value to a log.

> **THE SENTENCE ABOVE IS TRUE OF THE ACCEPTERS AND WAS READ AS A CLEAN BILL OF
> HEALTH FOR THE PLATFORM. IT IS NOT ONE. The re-audit (D-R2) found the live
> credential in two pm2 log files, and this lane then found what writes it.**

| file | occurrences | mode | what writes it |
|---|---|---|---|
| `/root/.pm2/logs/chat-api-out-2.log` | **247** | `644` | `console.log("MainApiService ~ config:", config)` in chat-api's `MainApiService.callMainApi`. node's inspector walks `config.headers` and prints `Authorization: 'Bearer Bearer <value>'` in full. **e28 fixes it.** |
| `/root/.pm2/logs/default-api-error-23.log` | **2** | `644` | an AxiosError escaping `SecurityAlertApiService.request`, carrying `config.headers['x-secure-code']`. That header is set in exactly ONE file in default-api's whole dist, `services/SecurityAlertApiService.js:24`. **e29 fixes it.** |

`/root` is mode `0755` and `/root/.pm2/logs` is `0755`, so **any local account
on 181 can read the internal service credential today.**

How it was found, without printing a byte: a script on 181 loaded the value from
`/var/www/prod/default-api/.env` into memory, found every line containing it,
and printed only the part of the line BEFORE the value started. 247 of 247
lines had ONE distinct prefix. The script is the same shape as
`exercise/holder-census.py`.

#### 8.3.1 · THE LOG PURGE — operator steps, after rotation and not before

**Order matters. Purging before the loggers are fixed buys hours.**

1. **Fix the loggers first.** `apply-chat-config-log-redaction.sh --apply` and
   `apply-default-alert-error-redaction.sh --apply`, then restart each service.
   A patched file on disk is not a patched process.
2. **Rotate**, phases 1 to 3 of section 8.4.
3. **Then purge.** `pm2 flush` empties every pm2 log, or truncate only the two
   named files, which keeps everything else:

   ```
   : > /root/.pm2/logs/chat-api-out-2.log
   : > /root/.pm2/logs/default-api-error-23.log
   ```

   Truncate with `: >`, never `rm` — pm2 holds the file open and deleting it
   leaves the service writing to an unlinked inode nobody can read or rotate.
4. **Tighten the permissions**, so the next accident is not world-readable:

   ```
   chmod 600 /root/.pm2/logs/*.log
   chmod 700 /root/.pm2/logs
   ```

   `chmod 700 /root` is the owner's call: it is correct and it changes how other
   things on the box behave, so it is not done as a side effect of this.
5. **Check rotation is actually on**, or the purge is undone by growth:

   ```
   pm2 describe pm2-logrotate | head -20
   ls -l /etc/logrotate.d/ | grep -i pm2
   ```

   `default-api-error-23.log` is **59,417,286 bytes**. A file that size is a
   file nothing has rotated.
6. **Verify, printing only counts.** Re-run the census with the NEW value:

   ```
   ssh mcm-api-new 'python3 -' < exercise/holder-census.py
   ```

   Expect the two pm2 log files to be **absent from the holder list**. If they
   are there, the logger fix is not in the running process and the rotation has
   already leaked. The script's own positive control -- the canonical `.env`
   must be in the list -- makes that zero mean something.


**The FreeSWITCH log finding from the earlier audit is NOT resolved here, and
must not be reported as if it were.** A bearer token written thousands of times
into a FreeSWITCH log was found by another lane. This lane did not read that
log and did not hash what is in it, so **whether it is this credential or a
different one is UNKNOWN**. It is one `md5sum` away from an answer, on 181,
read-only, and until somebody runs it the honest status is OPEN. If it turns
out to be this string, every copy of that log is another published copy.

### 8.4 · The two-phase rotation — no outage, one holder at a time

This is what `PRIVATE_CALL_SECRET_NEXT` exists for. **Accepters learn the new
value first. Senders move afterwards. The old value is removed last.**

> **Phase 1 — teach every ACCEPTER the new value.**
> Set `PRIVATE_CALL_SECRET_NEXT` to the NEW value on default-api, tenant-api and
> socket-api, leaving `PRIVATE_CALL_SECRET` exactly as it is. Restart the three.
> Both values now work, so nothing can break. Steps 36 and 39 of the ORDER must
> already be applied or this phase does nothing.
>
> **Phase 2 — move every SENDER, one at a time, in any order.**
> chat-api, campaign-api, security-api, esl-manager, fs-configuration-manager,
> FreeSWITCH's `config.lua`, and both /opt/mcm-livekit agents. Change one, restart
> it, watch it work, then the next. A sender that has not moved yet is still using
> the old value, which is still accepted.
>
> **Phase 3 — promote.**
> On the three accepters, set `PRIVATE_CALL_SECRET` to the NEW value and
> **remove** `PRIVATE_CALL_SECRET_NEXT`. Restart. The old value now opens nothing.
>
> **Phase 4 — clean up.**
> Delete the 38 `.env` backups and the four `config.lua` backups that carry the
> old value. Only then is the old credential dead on this box.

**Verify every phase by hash, never by printing a value.** For any running
process:

```
tr '\0' '\n' < /proc/<pid>/environ | sed -n 's/^PRIVATE_CALL_SECRET=//p' | tr -d '\n' | md5sum
```

`d41d8cd98f00b204e9800998ecf8427e` is the md5 of the empty string and means the
variable is not set.

### 8.5 · What this does NOT close

- **The published copies in git history remain published.** Rotation makes them
  worthless; it does not remove them. Rewriting the history is secondary,
  optional, and dangerous while other sessions share this repository.
- **tenant-api still does not check the `Bearer` scheme.** e25 deliberately keeps
  today's acceptance set. **OPEN.**
- **The call-agent's last fallback is the string `dev-only-change-this-secret`.**
  If every one of its four variables is unset it authenticates with that.
  Not touched here. **OPEN.**
- ~~**Who legitimately opens a `transcribe` socket is not established.**~~
  **ANSWERED, 22 Sep 2026: nobody ever has.** `connectionTranscribe` is 0 across
  every pm2 log on 181, against controls of 31,362 `connectionRegister` and
  31,368 `userType` lines. e30 therefore REMOVES the credential socket login
  rather than guarding it, report-first under `TRANSCRIBE_LOGIN_REMOVED`. The
  `transcribe` code BRANCH is still on the file and is now unreachable;
  deleting it is a source change in socket-api's TypeScript and belongs with
  the owner's developer. **The removal is CLAIMED and TESTED, not CONFIRMED.**
- **An AI warm transfer is UNSTAMPED, and `HANGUP_TENANT_ENFORCE=enforce`
  refuses it — today, before any edit in this round.** The one real caller of
  `/api/v1/transfer-call` is default-api's `aiTransferCall`, behind it the AI
  call agent at `/opt/mcm-livekit/services/call-agent/agent_runtime/db.py:337`,
  which sends `{uuid, type, value}` and nothing else. e26 gives that caller a
  way to state its tenant (`acting_for_domain`); teaching the agent to SET it
  is a change in another service and another lane. **OPEN, and it is a flip
  precondition for `HANGUP_TENANT_ENFORCE` that the RC2 document does not
  carry.**
- **`tenant_proof` is still a bare string, and e26 only closes the two routes
  that forwarded it.** Anything that can publish directly to NATS can still
  stamp a payload. The design for closing that — a per-process value minted at
  socket-api start-up and announced to esl-manager, replacing the literal — is
  written up in 8.6 and is **NOT BUILT. OPEN.**
- **The switch's event socket still runs on the FreeSWITCH default password.**
  `ESL_PASSWORD = "ClueCon"` in four tracked helper copies, and `ClueCon` is
  what every FreeSWITCH installation ships. Redacting the repository copies
  would hide nothing; changing it on the switch is the item. **OPEN.**
- **The FreeSWITCH log question in 8.3. OPEN.**

### 8.6 · What `tenant_proof` still is, and the smaller design that would close it — NOT BUILT

`__mcmHangup.identity` decides "is this a server-stamped request" with

```js
const stamped = String((data && data.tenant_proof) || "") === "socket-api";
```

No signature, no nonce, no channel binding. **e26 closes the two doors that let
a request body carry that word in: both HTTP relay routes now build their NATS
payload from an allowlist and set the stamp themselves.** e14, e18 and e26
between them mean no browser and no HTTP caller can supply it, and
`tests/socket-stamp-strip-test.cjs` enumerates every acceptance point and
proves it rather than asserting it.

What is still open is depth: **anything that can publish to NATS directly can
still put the word on a payload.** That is a different reach from the one the
re-audit chained (a mode-644 log to an HTTP route), and it is not closed here.

The smaller of the two designs, written down so the next round does not have to
re-derive it:

1. socket-api mints ONE value at start-up and keeps it on `globalThis`, never in
   an environment variable — `/proc/<pid>/environ` is one config-dump away from
   being the next 8.3, and a config dump is exactly how this credential leaked.
   The bundle has no `crypto` (measured: `crypto` 0, `createHash` 0), so the
   value is `Date.now()`, `process.hrtime.bigint()`, the pid and several
   `Math.random()` draws, mixed. **That is not cryptographic randomness and the
   comment must say so** — it is a per-process value never sent to any client.
2. socket-api announces it on a dedicated NATS subject at start-up and on a
   repeat, and every stamp site uses `mcmTenantStamp()`, which e26 already
   introduced as a function precisely so one body has to change.
3. esl-manager keeps a small BOUNDED SET of announced values and accepts a
   stamp that is in it. A bounded set, not a single slot, so an announcement
   from somewhere else can only ADD a value, never evict the real one.
4. The literal `socket-api` stays accepted while `TENANT_PROOF_ENFORCE` is not
   `enforce`, so the order is: esl-manager WIDENS first, socket-api switches
   second, the switch is flipped third. Requirer before sender, because here it
   is the requirer that is being loosened.

**Its honest limit, stated before anyone builds it:** an attacker who can
publish to NATS can publish an announcement too, and can already publish call
events directly. This design raises the bar from "know one English word" to
"reach NATS", and it does not make NATS-reachability safe. Locking down who may
publish to these subjects is the real answer and is a different piece of work.
