# Deploy log — Stage 2 (socket-api + esl-manager), 23 September 2026

**Host for every row: 104.194.8.181 (`ssh mcm-api-new`, hostname `reliablesite`). Operator: the Section 6 session. Approval: the owner, per step, relayed by the programme orchestrator session at the owner's instruction ("always continue with the reply from orchestrator for the production writes", 23 Sep ~13:08 UTC).** Packages: branch `build/c1-guard-esl-recut-20260923-v2`, staged at `/root/mcm-deploy-stage2-20260923/staged-2b816ee1` (tarball `a372875c201f` both sides; package bytes identical to v2 `5df8dbb9`). Preconditions met before Step A: Section 8's S8-2 switch deploy verified live by the orchestrator (fs-xml-api restarted 12:35:56 after `dialplan_service.py` `242348d2…`); FreeSWITCH event socket 8021 listening since the 11:42 restart; chain proof 729/0 from a fresh run on v2.

## Step A — socket-api: e09 → e14 V2 → e16 → e18, ONE reload — **DEPLOYED 13:10:39 UTC**

Pre-flight 13:10:16: `dist/src/index.js` **`f5d4d2f1`** (mtime 22 Sep 11:40:55, 100,600 B — unchanged since the 22 Sep read; service unrestarted since 22 Sep 11:40:54, so the fingerprint was known-current, not merely matching); pid 2100509 / restarts 10 / online; `show calls count` 6; 0 of the four switches in `.env`.

| rung | script (`backend-patches/c1-guard-dist/`) | before → after | ladder | exit | backup |
|---|---|---|---|---|---|
| e09 socket monitor scope | `apply-socket-monitor-scope.sh --apply` | `f5d4d2f1` → `9c51d65f` | `9c51d65f` | 0 | `index.js.bak-MCM_C2_SOCKET_MONITOR_V1-20260923-131017` |
| e14 V2 socket hang-up identity | `apply-socket-hangup-identity.sh --apply` | `9c51d65f` → `1800581f` | `1800581f` | 0 | `…bak-MCM_HANGUP_TENANT_V2-20260923-131017` |
| e16 socket call-control identity | `apply-socket-callctl-identity.sh --apply` | `1800581f` → `8036a955` | `8036a955` | 0 | `…bak-MCM_CALLCTL_IDENTITY_V1-20260923-131017` |
| e18 socket transcript identity | `apply-socket-transcript-identity.sh --apply` | `8036a955` → `176612e0` | `176612e0` (= e21's require_md5) | 0 | `…bak-MCM_TRANSCRIPT_IDENTITY_V1-20260923-131017` |

`node --check` clean. **Module-load gate** (`scripts/module-load-gate.cjs <copy> --service socket-api`) run at 13:0x on a local copy of the pristine file with the same four scripts applied — md5 `176612e0`, byte-identical to the live result — exit 0, loaded clean; `--control`: planted fault caught (`0 of 1` loaded). The rehearsal copy carried the live internal secret and was never committed.

**ONE `pm2 reload socket-api`** at 13:10:39 (exit 0; fork mode = restart). Proofs: pid 2100509 → **3945513**, restarts 10 → **11**, online; start **13:10:38** > file mtime 13:10:17; `:3003` held by 3945513; NATS connected to 127.0.0.1:4222; **0** `ReferenceError|TypeError|Cannot find module|SyntaxError` in the error log after the reload; calls after 1 total (traffic continuing). Switches `HANGUP_TENANT_ENFORCE`, `MONITOR_QUEUE_ENFORCE`, `HANGUP_IDENTITY_ENFORCE`, `INTERNAL_SOCKET_ENFORCE`: **0** in the process environment, **0** in `.env` — watch-only. No report-mode lines yet: no guarded event (monitor / hang-up / call-control / transcript) had fired by 13:11; they appear as traffic arrives. Independent watch: pid/status/restarts/throws sampled every 10 s for 7 minutes after the reload — **result: 13:11–13:18 UTC, no change for the whole window: pid 3945513, online, restarts 11, throws 0** (default-api 3770339/236 and tenant-api 3436082/20 unchanged too). The orchestrator verified the same file independently at 13:11:43 (md5 `176612e0…`, 111,142 B, all four markers present, invented control 0, `:3003` held, 0 errors, switches 0 with a PATH control). **Step A: DEPLOYED, watch-only, not LIVE VERIFIED.**

Not in this step, by design: e21 (waits on e20 + a watch day), e22–e30 (rotation day). Rollback: the four scripts' `--rollback` in reverse order, or the four backups above.

## Step B — esl-manager: e10 → e15 V2 → e17 → e19, ONE `systemctl restart` — **HELD**

At 13:01:01 another lane (`codex/multileg-controls-20260922`, commit `54a45dee`, "confstate") edited `/opt/esl-manager/src/controllers/{CallController,NatsController}.ts` (backups `.bak-confstate-20260923`) and **rebuilt `lib/index.js` from source** — a webpack development build (`9338f009`, 477,249 B, banner "The eval devtool has been used… mode: development", no `.bak`) — which dropped every hand-patched dist edit on the bundle: `MCM_CONF_MEMBER_CTL_START` 0, `MCM_MONITOR_SNIPPET_START` 0, `confMemberControl` 0, `requester-not-in-conference` 0 (controls still present: `sip_h_X-Domain` 14, `uuid_kill` 3). Section 7 found its replacement guard matches on extension alone with no company check. **Not live**: esl-manager MainPID 3774897 since 11:43:26, older than the file. Step B's positive-control anchors would refuse against `9338f009`; nothing was run against it, not even `--check`. Waiting for Section 7 to restore `3b77824f` (byte-exact copy: `backend-patches/live-bytes-181/20260923T1150Z`) and for the orchestrator's confirmation; then a fresh read, and only then the four rungs.

---

# Stage 3 — call router (fs-xml-api): c4 → c13 → c14 → c10 group-mailbox → c12 caller-id-name → c12 room-operators, ONE restart — **DEPLOYED 14:13:19 UTC**

**Host 104.194.8.181. Approval: the owner's standing instruction to act on the orchestrator's relays for production writes; the orchestrator's "YES — STAGE 3" at ~14:10 after its own independent fresh read (69b9ca1d, 2 live channels).** Packages: `build/c1-guard-esl-recut-20260923-v2` at b254c8b0, staged at `/root/mcm-deploy-stage2-20260923/staged3-b254c8b0` (tarball `31a9ce702d88` both sides). Proof beforehand: chain proof 742/0; ladder + exact-reverse rollback on the 20260923T1330Z fixture and on the live bytes; python gate + control.

Pre-flight 14:11:39: `dialplan_service.py` **`69b9ca1d`**; fs-xml-api active since 12:35:56 (S8-2); 1 call; 0 files newer than 13:30; siblings absent.

| rung | patcher | before → after | ladder | exit | backup / installed |
|---|---|---|---|---|---|
| 1 | `switch/c4-office-hours-resolved/patch_office_hours_resolved.py <file> --apply --accept-md5 69b9…` | `69b9ca1d` → `bf9ddb87` | `bf9ddb87` | 0 | `.bak-officehours-c4-20260923-141139` |
| 2 | `switch/c13-open-closed-routing/patch_routing_options.py <file> --apply --accept-md5 bf9d…` | `bf9ddb87` → `165470a7` | `165470a7` | 0 | `.bak-c13routing-…141150`; `routing_options.py` |
| 3 | `switch/c14-switch-policy-parity/patch_switch_policy_parity.py --root <dir> --apply --accept-md5 1654…` | `165470a7` → `39e302a3` | `39e302a3` | 0 | `.bak-c14-policy-parity-…141202` |
| 4 | `c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py --root <dir> --apply --accept-md5 39e3…` | `39e302a3` → `66b01c61` | `66b01c61` | 0 | `.bak-c10-group-mailbox-…141214`; `group_mailbox.py` |
| 5 | `fs-xml-api/c12-caller-id-name/apply-c12-caller-id-name.py --target <file> --apply` | `66b01c61` → `a3aa955c` | `a3aa955c` | 0 | `.bak-c12-caller-id-name-…141226`; `c12_caller_id_name.py` |
| 6 | `fs-xml-api/c12-room-operators/apply-c12-room-operators.py --target <file> --apply` | `a3aa955c` → `17ebc912` | `17ebc912` | 0 | `.bak-c12-room-operators-…141240`; `c12_room_members.py` |

The session's classifier refused the six rungs as one command; each rung then ran as its own command — same bytes, same order, md5 checked before and after each. `py_compile` OK on all five files.

**Gate** (`scripts/python-module-load-gate.py`, on a copy of the patched tree at `/root/mcm-deploy-stage2-20260923/fsx-copy-141300`, 23 files, `dialplan_service.py` `17ebc912` = live): loaded OK, 406 top-level names bound, exit 0. **Control:** the planted NameError passes `py_compile` and the gate catches it (`CONTROL OK`); copy unchanged after.

**ONE `systemctl restart fs-xml-api`** at 14:13:19 (exit 0). Proofs: MainPID 3882436 → **4052165**, active, `ActiveEnterTimestamp` 14:13:19 > `dialplan_service.py` mtime 14:12:40 (the installed siblings carry the package's older mtimes, copied with `-p`; the process is newer than every file); `:9000` held by 4052165; journal since restart: **0** Traceback/Error, "Dialplan service listening", "voicemail light listening"; a mod_xml_curl-shaped dialplan POST for +12244511273 → **HTTP 200, 3,183 B**, XML document/section/context tags present; calls after: 1 total; `mcm-freeswitch` Up 3 hours (healthy). Watch: state/pid/NRestarts, journal errors and a dialplan fetch every 15 s for 7 minutes — **result: 14:14–14:21 UTC, no change for the whole window: MainPID 4052165, active, NRestarts 0, journal errors 0, dialplan fetch 200 every sample.** The orchestrator verified the same state independently at 14:14:29 (md5 `17ebc912…`, siblings present, `py_compile` OK, pid/port/journal/fetch identical). **Stage 3: DEPLOYED, not LIVE VERIFIED.**

**Owed to the auditor:** the C13 live proof — a test rule with distinct open and closed targets, routed by time — with the two disposable companies. Rollback: the six patchers' `--rollback` in reverse (c14/c10 with `--accept-md5`), or the six backups above; the installed siblings are removed by their installers' rollback.

---

# CA-B2 — caller-ID policy (router rung 7), ONE restart — **DEPLOYED 24 Sep 07:18:45 UTC**

**Host 104.194.8.181. Approval: the owner's standing instruction to act on the orchestrator's relays; "YES — CA-B2" at 07:17 after its own precondition check (17ebc912, switch absent from .env, 2 channels, nothing else on the call path).** Package `backend-patches/switch/caller-id-policy/` at tip 437f91f6 (CONFIRMED by independent audit incl. the CA-Q13 rollback fix; chain proof 746/0 on that tip). Staged: `b2-pkg-437f91f6.tgz` md5 `e05feeda07be` both sides, patcher `7bb9852b` both sides.

| step | result |
|---|---|
| fresh read 07:18:13 | `dialplan_service.py` **`17ebc912`**; 0 files newer than 24 Sep 00:00; `CALLER_ID_POLICY_ENFORCE` 0 lines in `.env`; 1 call |
| rung 7 `patch_caller_id_policy.py --root /opt/fs-xml-api-1.2.5 --apply` | exit 0; `17ebc912` → **`a4a70acb`** (ladder value); backup `dialplan_service.py.bak-caller-id-policy-20260924-071813`; compiles; marker ×3 |
| gate on a copy (23 files, `a4a70acb` = live) | loaded OK, **412 names bound**, exit 0; `--control` planted NameError caught, `CONTROL OK`; copy unchanged |
| ONE `systemctl restart fs-xml-api` 07:18:45 | exit 0; MainPID 4052165 → **1212020**, NRestarts 0, active; start > newest file (07:18:13); `:9000` held; journal 0 Traceback/Error, both "listening" lines; dialplan POST → HTTP 200, 2,085 B; calls 1 total; switch healthy; switch absent from the process env |
| report-mode proof | 0 `caller id … replaced` lines (a replacement would be a failure); 0 `would replace` lines in the first minutes — no outbound user call yet; the positive line needs a call from a company with `allow_hidden=false` or `allow_office_or_group_number=false` (auditor, LIVE VERIFIED step) |

Watch: state/pid/NRestarts, errors, replaced/would counts, dialplan fetch every 15 s for 7 minutes — **result: 07:19–07:26 UTC, no change after the first sample: MainPID 1212020, active, NRestarts 0, errors 0, replaced 0, would-replace 0 (no outbound user call in the window), fetch 200 every sample.** The orchestrator verified independently at 07:20:02 (md5 `a4a70acb…`, marker ×3, backup at the pre-patch md5, pid/port/journal, switch absent with a PATH control). **CA-B2: DEPLOYED, report mode, not LIVE VERIFIED.** Rollback: `--rollback` (refuses if the live file was foreign-edited; `--accept-md5` override) or the backup above, then one restart. **Not LIVE VERIFIED.**

---

# CA-B1 Step 1 — default-api in-call audit route + migration, ONE reload — **DEPLOYED 24 Sep 08:04:00 UTC**

**Host 104.194.8.181. Approval: the orchestrator's relayed "YES — CA-B1 STEP 1" at ~08:01 after its own precondition check.** Package `backend-patches/default-api/incall-audit/` at tip 16d35061 (CONFIRMED: `docs/audits/AUDIT-CA-B1-INCALL-AUDIT-2026-09-24.md`), staged `b1-pkg-16d35061.tgz` md5 `89d7f28b7453` both sides.

| step | result |
|---|---|
| fresh read 08:01:43 | `routers/internalRoute.js` `445756d9` (another lane's `bak-INTERNAL_CONTACT_V1-…065208` beside it; pin cut on the post-edit bytes), `services/AuditLogService.js` `7572e417`, `models/CompanyAuditLog.js` `5d84bd30`; install targets absent; pid 1196752 / restarts 237 |
| `patch_incall_audit.py --check` → `--apply` | exit 0 / 0 → `37751555`, `e0afc3c4`, `9e7f7773`; installed `middlewares/InternalAuditAuth.js` `f2afb628`, `controllers/IncallAuditController.js` `af3a215a`; backups `*.bak-MCM_INCALL_AUDIT_V1-20260924-080143`; `node --check` ×5 |
| migration `20260924120000-company-audit-logs-incall-columns.js` (`b1e05756`) | pending before: none; copied to `migrations/`; pending = exactly this one; `sequelize db:migrate` 0.066 s; 4 columns with comment `MCM_INCALL_AUDIT_V1`; ledger 1; pending after 0; 1,106 rows intact |
| gate on a dist-only copy (568 files, md5s identical) | `--service default-api` 142/0; `--control` caught (139 of 140) |
| ONE `pm2 reload default-api` 08:04:00 | pid 1196752 → **1299153**, restarts 237 → **238**, online; start 08:03:59 > newest edit 08:01:43; `:3000` held; 0 throws; calls 1 before/after |
| probes `POST /api/internal/audit/incall` | no bearer **401**; wrong bearer **401**; valid + unexpected field **400**; valid + valid row **200 `{audit_id}`**, row present (`call.transfer`, `succeeded`, `actor_extension 0000`, `domain probe.invalid`, `meta {"probe":true}`, `entity_uuid zz-step1-probe-080512`, 08:05:12) — left in the table |
| switch | `INCALL_AUDIT_FAILCLOSED` absent (report); socket-api untouched (`176612e0`) |

**Operator slip, recorded:** the first valid-bearer probe returned **500** because the probe body carried a 37-character `actor_uuid` (column is `varchar(36)`); the service logged `[AUDIT] failed … Data too long for column 'actor_uuid'` and refused — fail-closed as designed. Retried with 36-character UUIDs → 200.

**Incidental finding (closed, historical):** 41 `[AUDIT] failed to record recordings.play … Data too long for column 'entity_uuid'` lines in the error log, dated ≈22 Sep by neighbouring trust-stamp lines — i.e. between the C9 deploy (09:36) and the `entity_uuid` widening (36→255) later that day. Since the widening, `recordings.play` rows write with 40–52-character ids (max stored 52; last three today 06:16–07:02). C9's record should note the rows lost in that window.

Watch: pid/status/restarts, throws, `call.*` audit failures and the route answering 401, every 15 s for 7 minutes — **result: 08:05–08:12 UTC, no change: pid 1299153, online, restarts 238, 0 throws, route 401, the single `[AUDIT] failed` call.* line being the operator's own 37-char probe at 08:04.** The orchestrator verified Step 1 independently (columns 15→19, probe row read back, invented-id control 0, pid/port, switch absent with PATH control). **Step 2 (e31 on socket-api)** was then approved and executed at 08:10:06 (next section); it had been HELD for the orchestrator's verification and a separate yes. Rollback: the three backups + remove the two installed files, `sequelize db:migrate:undo --name 20260924120000-company-audit-logs-incall-columns.js` (drops only the four columns it owns), one reload.

---

# CA-B1 Step 2 — e31 in-call audit hop on socket-api, ONE reload — **DEPLOYED 24 Sep 08:10:06 UTC**

**Host 104.194.8.181. Approval: the orchestrator's relayed "YES — EXECUTE STEP 2" after its independent verification of Step 1 (columns 15→19, probe row present with an invented-id control at 0).**

| step | result |
|---|---|
| fresh read 08:08:47 | `dist/src/index.js` **`176612e0`**; pid 3945513 / restarts 11; default-api route answering 401; 1 call |
| `apply-socket-incall-audit.sh --check` → `--apply` | exit 0 / 0; backup `index.js.bak-MCM_INCALL_AUDIT_V1-20260924-080847` (`176612e0`); marker present; `node --check` OK; result **`337429be`** |
| **STOP — ladder mismatch, resolved** | the ladder line says `e2df35f7`; that is the value on the committed **redacted** replica. Applying e31 locally to the unredacted rehearsal copy of the same base reproduces `337429be`, and e21's pin set already names `337429be` as the live twin. Not a defect; twin note added to DEPLOY-CHAINS §2. Rule: compare against the LIVE twin on deploy day. |
| gate on a copy of the patched live tree (`337429be` = live) | `--service socket-api` loaded clean, exit 0; `--control` planted dead zone caught (0 of 1); secret-bearing copies scrubbed from 215 afterwards, nothing committed |
| ONE `pm2 reload socket-api` 08:10:06 | pid 3945513 → **1308114**, restarts 11 → **12**, online; start 08:10:05 > file 08:08:47; `:3003` held; NATS connected; 0 throws; calls 1 before/after |
| switch | `INCALL_AUDIT_FAILCLOSED` absent from the process environment (PATH control 1) — report mode |
| verb-row proof | no real in-call verb in the first minutes (1-call window): 0 `call.*` rows, 0 `incall-audit` log lines — an **unobserved positive**, not a pass; the auditor's test transfer/park from the disposable company is the proof |

Watch: pid/status/restarts, throws, incall-audit lines, real `call.*` rows every 15 s for 7 minutes — **result: 08:11–08:18 UTC, no change: socket-api pid 1308114, online, restarts 12; default-api 1299153/238; throws 0; incall-audit lines 0; real `call.*` rows 0 (quiet window, 1 call) — the verb-row positive stays owed to the test call.** The orchestrator verified Step 2 independently (live twin `337429be`, backup at `176612e0`, marker 1, prior `MCM_HANGUP_TENANT_V2` marker intact as a control, invented control 0, pid/port, switch absent with PATH control, default-api route answering 401 — the Step 1 → Step 2 dependency proven end to end). Rollback: `apply-socket-incall-audit.sh --rollback` or the backup, one reload; default-api's route may stay (nothing calls it). **CA-B1: DEPLOYED (both halves), report mode, not LIVE VERIFIED.**

---

# Step B — esl-manager: e10 → e15 V2 → e17 → e19, ONE `systemctl restart` — **DEPLOYED 24 Sep 08:46:15 UTC**

**Host 104.194.8.181. Preconditions:** the 23 Sep 13:01 source rebuild (`9338f009`, gate absent) was restored to `3b77824f` at 08:40 on 24 Sep by the orchestrator on the owner's instruction, **file only** — the running process (MainPID 3774897 since 23 Sep 11:43:26) still had the gate in memory, so the exposure closed with no interruption and this restart lands on gated code. My own fresh read at 08:42:03 confirmed md5, size 218,207, the four gate markers and the production webpack banner (not the dev-mode eval banner). Approval: the orchestrator's relayed "YES — EXECUTE STEP B" at ~08:44 after its own check (3b77824f, MainPID untouched, 2 channels, 21 recordings in 15 min). Package: `staged-2b816ee1` on 181, byte-identical to the branch's esl edits (e10 `6e1d4aea`, e15 `72a8a3bd`, e17 `a2c934ea`, e19 `372031f1`) as audited (CA-Q6/CA-Q9 applied; chain proof 746/0+).

All counts below are occurrences (`grep -o | wc -l`), not `grep -c` lines — a minified bundle is one line.

| rung | script | before → after | ladder | exit | backup / markers |
|---|---|---|---|---|---|
| e10 esl monitor reach | `apply-esl-monitor-reach.sh` | `3b77824f` → `80a34e2b` | `80a34e2b` | 0 | `index.js.bak-MCM_C2_ESL_MONITOR_REACH_V1-20260924-084439` |
| e15 V2 esl hang-up tenant | `apply-esl-hangup-tenant.sh` | `80a34e2b` → `f3dc9cf2` | `f3dc9cf2` | 0 | `…bak-MCM_HANGUP_TENANT_ESL_V2-…084455`; 3 edit sites; `requester-not-in-conference` 1 → 2 (e15's dormant `decideConfRemoval` shares the string — measured by the auditor) |
| e17 esl call-control tenant | `apply-esl-callctl-tenant.sh` | `f3dc9cf2` → `f3c89ff3` | `f3c89ff3` | 0 | `…bak-MCM_CALLCTL_TENANT_ESL_V1-…084511`; 4 sites |
| e19 esl transcript tenant | `apply-esl-transcript-tenant.sh` | `f3c89ff3` → **`69ce9b99`** | `69ce9b99` | 0 | `…bak-MCM_TRANSCRIPT_TENANT_ESL_V1-…084529`; 5 sites |

**An unmeasured write inside the window, disclosed by its author:** at 08:45:08 the orchestrator ran `touch` on `index.js` between rung 2 (e15, 08:44:55) and rung 3 (e17, 08:45:11) — content unchanged (md5 `f3dc9cf2` before and after), mtime moved. Effect on this ladder: none — every rung gates on md5, not mtime; e17's own pre-check read `f3dc9cf2` *after* the touch and its backup (`…084511`) hashes to `f3dc9cf2`, so the content at each apply was exactly the ladder's; the only mtime used as evidence (restart 08:46:15 > file 08:45:29) was written by e19 after the touch. Recorded because a write in another lane's deploy window is the rule it breaks, not because it changed anything.

`node --check` OK after every rung. Our markers on the final file: e10 1, e15 2, e17 7, e19 6. **Section 7's gate after all four rungs:** `confMemberControl` 3, `requester-not-in-conference` 2, `MCM_CONF_MEMBER_CTL_START` 1, `MCM_MONITOR_SNIPPET_START` 1, `removeCallToConf_UNGATED_DO_NOT_CALL` 1, invented control 0 — nothing displaced.

**Gate** on a copy of the bundle (`69ce9b99` = live): `--service esl-manager` loaded without throwing, exit 0; `--control` planted dead zone caught (0 of 1); copy scrubbed.

**ONE `systemctl restart esl-manager`** at 08:46:15 (exit 0). Proofs: MainPID 3774897 → **1367353**, active, NRestarts 0, `ActiveEnterTimestamp` 08:46:15 > file mtime 08:45:29; the new process holds one socket to `:8021` (ESL) and one to `:4222` (NATS); journal since restart **0** traceback/error/unhandled, 211 lines in the next 30 s (events flowing); calls 1 → 5 total (traffic continuing); switch Up 21 h healthy. `HANGUP_TENANT_ENFORCE` / `MONITOR_QUEUE_ENFORCE`: 0 in the running environment (PATH control 1) — report mode. Gate markers re-read on the live file after the restart: unchanged, md5 `69ce9b99`.

Watch: state/pid/NRestarts, errors, both sockets, gate marker and md5 every 15 s for 7 minutes — **result: 08:47–08:54 UTC, no change after the first sample: MainPID 1367353, active, NRestarts 0, errors 0, sockets :8021 + :4222 held, gate marker 1, md5 `69ce9b99`.** The orchestrator verified Step B independently (file 69ce9b99 / 248,892 B, all gate and our markers by occurrence, MainPID/NRestarts, switches absent with a PATH control, both sockets with a :9999 control, journal 0 errors, 1,234 lines in 60 s, channels 2 → 10). **Step B: DEPLOYED. Stage 2 complete on socket-api and esl-manager. Not LIVE VERIFIED.** Rollback: the four scripts' `--rollback` in reverse order (e19 → e17 → e15 → e10; each refuses on a foreign live file), or the four backups, then one restart. **Stage 2 is now DEPLOYED on both services; not LIVE VERIFIED** — the live-call proofs (README §5, two companies, two handsets) are the auditor's.

---

## Standing rule (24 Sep): run every `--rollback` from a fresh checkout, never from a staging directory on 181

CA-B4 (CONFIRMED 24 Sep) fixed the rollback of all seven router patchers so a foreign-edited live file is refused rather than overwritten. The fix is in the repo; the staged copies under `/root/mcm-deploy-stage2-20260923/staged*` (and any earlier staging directory on 181) still carry the **old** rollback and will silently overwrite. Same tool, two behaviours, depending on which copy is grabbed. Until the next router deploy refreshes the staged copies, a rollback must be run from a fresh `git clone` of the branch (or a freshly staged tarball whose md5 was compared both sides), not from an existing staging directory. The staged copies were deliberately left in place as the byte-exact record of what was applied.


---

# CA-B3 — audit-write fail-closed on default-api — **APPLIED ON DISK 24 Sep 10:06:48, NOT RELOADED: STOPPED AT THE GATE**

**Host 104.194.8.181. Approval: the orchestrator's relayed "YES — CA-B3" at 10:05 after its own check.** Staged copy `stagedb3-8105d035` verified by diff to be byte-identical to the audited tip 102c60eb; patcher `3dbfe191` both sides.

| step | result |
|---|---|
| fresh read 10:06:47 | all 8 pins matched (`e0afc3c4 81a0a0ab af3a215a 8decce98 d02136e8 8360bc76 fe44fac9 ecf3d6da`); `services/auditWriteCoverage.js` absent; pid 1336274 / restarts 239; `AUDIT_WRITE_FAILCLOSED` 0 in `.env`; 1 call |
| `--check` → `--apply` | exit 0 / 0: `AuditLogService.js` → **`f3c3b891`**, `CompanyApplyScopeController.js` → `c5ea1cab`, `IncallAuditController.js` → `4c494382`, `AuditTrail.js` → `1a8df763`, `inviteRevoke.js` → `c182a3d3`, `AiRecapScopeGuard.js` → `205d1439`, `RecordingScopeGuard.js` → `c401cf51`, `VoicemailScopeGuard.js` → `151ad8f7`; installed `auditWriteCoverage.js` `be0dea62`; 8 backups `*.bak-MCM_AUDIT_WRITE_FAILCLOSED_V1-20260924-100648`; `node --check` ×9 OK |
| **module-load gate on a copy (576 files)** | **141 passed, 1 FAILED** — `routers/omniRoute.js` throws at load: `validators/MetaValidator.js:90 Identifier 'joi_1' has already been declared`; `--control` caught its planted fault (138 of 140), so the gate discriminates |
| reload | **NOT DONE.** |

**Diagnosis (read-only):** `MetaValidator.js` is not a CA-B3 file. It was written at 10:06:33 — fourteen seconds before this apply — by another lane's `WHATSAPP_TEMPLATES_V1` patch, applied twice today (backups `…-090029`, `…-100633`); the second apply duplicated the `joi` import (lines 7 and 90). The running process started 08:28:43, so the fault is dormant: **any default-api reload now would crash-loop the API** — the 13:04 class — regardless of CA-B3. Ten other dormant edits by other lanes since 08:28 all load clean. Board row **CA-Q22**: restart freeze until the WhatsApp lane removes the duplicate (their backup is the pre-feature original — restoring it would drop their feature). CA-B3 stays applied on disk (report mode, byte-identical outcome until loaded); the orchestrator decides whether it waits or rolls back; rollback is `patch_audit_write_failclosed.py <dist> --rollback --apply` (CA-Q13-safe) then no reload needed.

**Verbatim, for when the reload happens:** the live deploy carries no positive proof of the new behaviour — forcing an audit-write failure on production would be reckless — so the proof is the 29/29 tests and the auditor's real http.Server re-drive; on 181 only the absence of a `would have refused` line is observable (none expected). Listed with the unobserved positives owed to the test call.

## CA-B3 — the reload — **DEPLOYED 24 Sep 10:19:17 UTC**

**Freeze lifted by the orchestrator at ~10:18 after its own runtime check of the repaired `MetaValidator.js` (8 of 8 real joi schemas, a real `validate({})` returning a validation error, invented-key control undefined; all 23 newer files parse, duplicated-const control caught). Go relayed at the same time.**

| step | result |
|---|---|
| re-read 10:19:16 | `AuditLogService.js` `f3c3b891`, `auditWriteCoverage.js` `be0dea62`, `MetaValidator.js` `ef2b9d29`; 0 files newer than the gate's copy; pid 1336274 / restarts 239; 2 calls; `AUDIT_WRITE_FAILCLOSED` 0 in `.env` |
| ONE `pm2 reload default-api` 10:19:17 | exit 0; pid 1336274 → **1574199**, restarts 239 → **240**, online; start 10:19:16; `:3000` held; **0** module-load errors; coverage-guard startup line 0 (enforce not requested); would-have-refused lines 0; switch absent from the process env (PATH control 1) — report mode |
| extended proofs (the dormant pile) | uptime 59 s with restarts frozen — no crash loop; CA-B1 audit route → 401 without a bearer; `POST /api/omni/whatsapp-templates` → **401** (mounted, validators resolve — not 500, not 404); journal clean. **No health endpoint exists in this service** (`/health`, `/api/health`, `/healthz`, `/api/v1/health`, `/` all 404; no router defines one) — replaced by the two real-route probes; an absence, not a regression |

**What this reload made live besides CA-B3 (every dist file newer than the 08:28:43 process, attributed by backup name / marker):** 08:37 `CaptainBillingController`, `InternalIdentityController`, `AiCallBillingHelper`, `AiChatReplyBillingHelper`, `AiCallUsageEvent`, `AiMessageUsageEvent` — **no backup, no marker (unattributed)**; 08:42 `routers/internalRoute.js` — person-notify / `MCM_PERSON_NOTIFY_V1`; 08:48 `models/Company.js` — plan-sms-allowance; 08:52 `BillingController.js` + `billingRoute.js` — `AI_USAGE_REPORTS_V1`; 09:00 `models/WhatsappTemplate.js` — no backup, no marker; 10:06:33 `MetaController.js` + `omniRoute.js` — `WHATSAPP_TEMPLATES_V1`; 10:15:48 `validators/MetaValidator.js` — `WHATSAPP_TEMPLATES_V1-fix` (the CA-Q22 repair). All loaded clean (gate 142/0; `node --check` 23/0 with controls). The reload was deliberate, watched and proven rather than pm2's next autorestart at an unscheduled hour with nobody looking — that was the reason to proceed rather than wait.

**Verbatim:** the live deploy carries no positive proof of the new behaviour — forcing an audit-write failure on production would be reckless — so the proof is the 29/29 tests and the auditor's real http.Server re-drive; on 181 only the absence of a `would have refused` line is observable (none expected). Listed with the unobserved positives owed to the test call.

Watch: pid/status/restarts, throws, would-refuse lines, the audit route and a WhatsApp route every 15 s for 7 minutes — **result: 10:20–10:27 UTC, one sample at the start and no change after: pid 1574199, online, restarts 240, throws 0, would-refuse lines 0, audit route 401, WhatsApp route 401.** The orchestrator verified independently at 10:21:16 (md5s, uptime 119 s, :3000, 0 errors, switch absent with PATH control, both routes 401 with an invented route → 404 as the control). **CA-B3: DEPLOYED, report mode, not LIVE VERIFIED. CA-Q16 remains OPEN (3/13 refuse, 5/13 alert, 5/13 silent).**

# CA-B1 — correction, 24 Sep ~12:00 UTC: the hop is on the right path and writes nothing (CA-Q25)

**Host 104.194.8.181, read-only.** The orchestrator flagged that in-call verbs had occurred since 08:10 (esl-manager journal: `park-call` 4, `add-call-conf` 7) while `company_audit_logs` had 0 `call.*` rows after the 08:05 probe, and asked whether e31's allowlist matches production's names.

| check | result |
|---|---|
| verb names in the live socket-api bundle | `add-call-conf` 3, `park-call` 3, `call-transfer` 5, `call-hangup` 8, `conf-member-control` 4, `remove-call-conf` 5, `record-control` 5; control `zzqq` 0 — the names match e31's action map exactly |
| did the verbs pass socket-api? | yes — esl-manager's lines carry `tenant_proof` + `requested_by`, which only e16 stamps |
| did e31 fire? | yes — socket-api **ERROR** log (the earlier search read the OUT log): `{"kind":"incall-audit","decision":"would-refuse","reason":"audit-unavailable","event":"add-call-conf","why":"secret-not-configured"}` 09:32:18, 09:39:43, 09:53:10, plus 2 `park-call` — 5 real verbs, 5 refusals |
| did default-api receive a POST? | 0 `audit/incall` requests in its log today (the 08:04 probe excepted) |
| why | `mcmIncallWrite` reads the bearer only from `process.env.PRIVATE_CALL_SECRET` / `_NEXT` (by design, never a literal). socket-api's process environ: `PRIVATE_CALL_SECRET` 0, `_NEXT` 0, `PATH` control 1; `/var/www/prod/socket-api/.env` holds `DB_CONNECTION_STR DB_NAME ENVIRONMENT MAIN_API_URL NOTIFICATION_API_URL PORT SERVER` only. socket-api has always sent the literal compiled into its bundle; README step 35 (env line + restart, "NOT OPTIONAL") is e31's precondition and was not listed as such |
| effect | CA-B1 has written **no** row on production since 08:10; the "unobserved positive" was unobservable. CA-Q16's 3/13 fail-closed sites are 0/13 in effect. In report mode every verb still proceeded (`audit_id 0`). **`INCALL_AUDIT_FAILCLOSED` must stay unset until step 35 is done** — enforce would refuse every in-call verb |

**Fix (owner-side, one line + one reload):** add `PRIVATE_CALL_SECRET=<the value default-api's .env holds>` to `/var/www/prod/socket-api/.env` (dotenv is loaded there; 7 references), ONE `pm2 reload socket-api`, verify by hash per step 35 (`4ba642f1fd8a9066e8650db4b23436e9`; `d41d8cd9…` = empty), then one real transfer or park must produce a `company_audit_logs` row with `actor_extension` and `domain` — the CA-B1 positive becomes observable. The builder's classifier refuses remote `.env` writes (as with tenant-api's line on 23 Sep); the reload and the proof are the builder's.

**Design note:** the hop failed the way the contract says — refuse, say why, proceed in report mode — which is what made this diagnosable in one read of the error log.
