# Final independent security RE-AUDIT — customer-account RC2, 21 September 2026

Re-auditor: independent (built nothing, changed no product code).
Branch: `audit/final-reaudit-security-rc2-20260921`, cut from
`origin/release/customer-account-rc2-20260921` tip `0f53e725`.
Prior audit re-audited: `origin/audit/final-security-20260921:docs/FINAL-AUDIT-SECURITY-2026-09-21.md`.

## Freshness

**Cutoff: 2026-09-21 (this session).** Nothing in this document was rechecked
after that. Anything I marked NOT RUN is not a pass — it is an unknown, and it
belongs in the owner's "needs retest" bucket, not in the ready column.

## Hosts

- **215** = this machine, `/home/ucaas/mycountrymobile-web/.claude/worktrees/agent-aaf8dadeb4f839c64`.
  All replica/harness evidence.
- **181** = `ssh mcm-api-new` (104.194.8.181). Read-only: `cat`, `md5sum`, `stat`,
  `grep -c`, `ss`, `iptables -S`, journal reads, SELECT/SHOW. Nothing written,
  no socket event emitted, no call touched.
- **142.93.121.121** — NOT connected to. Recorded as a holder the owner must check.

## Verdict table

| # | Claim | Verdict | Evidence | Host |
|---|---|---|---|---|
| G1 | The compiler is real | CONFIRMED | planted `src/lib/__scratch-compiler-proof.ts` → `npx tsc -b --force` exit **1**, `TS2322`. Scratch file removed; clean re-run exit **0** | 215 |
| G2 | `npm run test:core` | CONFIRMED (with caveat) | exit **0**; **2 suites SKIPPED, printed as NOT RUN** (`c12-service-half/tests/install-resolves.test.cjs`, `install-http.test.cjs`). A skip is not a pass | 215 |
| G3 | `node tests/patch-marker-rollback-test.cjs` | CONFIRMED | exit **0** | 215 |
| G4 | `bash backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` | CONFIRMED | exit **0**, **489 checks passed / 0 failed**. It internally runs all six `verify-*.cjs` incl. the three tenant harnesses (`run-lifecycle.sh:415,426,437`) — so those were each run ONCE, inside it | 215 |
| G5 | Redacted replicas differ from live ONLY by the placeholder | CONFIRMED | `bash exercise/verify-redaction.sh` exit **0**; three replicas, each 0 occurrences of the live value, each reconstructs to the pinned live md5 (`93518945…`, `89a61bd6…`). **Control: a deliberately altered copy correctly says NO** | 215+181 |
| G6 | The replica IS the live byte-for-byte | CONFIRMED | live `/var/www/prod/socket-api/dist/src/index.js` md5 `93518945669af4363c6c261adae54400`, mtime 2026-09-21 14:03:35 — equals the reconstructed `20260921-1403` replica | 181 |
| R1 | Rotation holder census (§8.1: 11 services + 38 `.env` backups + 4 `config.lua` backups) | **OPEN — the census is incomplete** | My own raw-substring scan, 85,085 files (lane searched 10,985): **72 holder files**. **Positive control: `/var/www/prod/default-api/.env` found = True.** See D-R1 | 181 |
| R2 | §8.3 "Neither accepter logs anything at all" | **REFUTED — new defect D-R2** | The live credential appears **247 times** in `/root/.pm2/logs/chat-api-out-2.log` (mode 644) and **2 times** in `/root/.pm2/logs/default-api-error-23.log`. `/root` is mode **0755** and `/root/.pm2/logs` is **0755** — readable by every local account | 181 |
| S1 | My OWN command-string sweep of esl-manager finds nothing §2.7 missed | **CONFIRMED** | Swept the live esl bundle for 34 command strings. Sites found: `uuid_kill` ×2 (`removeCallToConf`, `hangupUuid`), `uuid_transfer` ×7, `conference` ×5, `uuid_setvar` ×5, `uuid_audio_stream` ×8, `callcenter_config` ×3, `originate`, `eavesdrop`, `sofia`, `uuid_getvar`, `show channels`. **Control: `uuid_kill` >0; negative control `bogus_command_xyz` = 0.** Every site maps onto a §2.7.2 row. `uuid_bridge`, `uuid_park`, `uuid_hold`, `uuid_broadcast`, `uuid_record`, `uuid_displace`, `uuid_dual_transfer`, `uuid_answer`, `uuid_pre_answer`, `uuid_deflect`, `uuid_media`, `uuid_send_dtmf`, `hupall`, `fsctl` = **0 sites**. I found **no site absent from §2.7** | 215 |
| S2 | The generative sweeps feed keys the handler reads but the fixture does not carry | **CONFIRMED by my own drive** | I derived the read-set from the bundle, not the fixture, and drove six of them against the real guard: nested `data.data`, `uuid` as an array, `domain` as an array, a `__proto__` payload, a numeric uuid, and `sipCallId` as a second id. **All six refused the victim.** Controls in the same run allow my own leg | 215 |
| T1 | A `transcribe` socket binds only `transcribe-con`, `transcribe-detail`, `disconnect` | **CONFIRMED** | `SocketController.connection` dispatches on `socket.user.type` and **returns** `connectionTranscribe(socket)`, which binds exactly those three. No call-control handler is ever bound. `transcribe-detail` publishes `chat.transcribe.detail`, which is **not** one of esl-manager's eight subjects | 215 |
| T2 | Who legitimately opens a `transcribe` socket? | **ANSWERED — NOBODY. See D-R5** | `connectionTranscribe` = **0** occurrences in every pm2 log on 181; **control `connectionRegister` = 31,362, `userType:` = 31,368**. `userType: transcribe` = 0. No `socket.io-client` anywhere in chat-api | 181 |
| I1 | No tracked file at the RC2 tip carries the secret | **CONFIRMED** | Exact-value scan of **all 4,384 tracked blobs at `0f53e725`: 0 hits.** **Control: 8 blobs carry the redaction placeholder**, so the reader works | 215+181 |
| I2 | All three replica paths are redacted | **CONFIRMED, and the incident doc is now stale** | The placeholder is present in **all three** paths at the RC2 tip, including `live-bytes-181/20260921T1806Z/…/socket-api/dist/src/index.js`, which the incident doc still says is "not present on this branch". Update that paragraph | 215 |
| I3 | Which refs on origin still carry it in HISTORY | **2 blobs, 21 refs** | `backend-patches/c1-guard-dist/live-bytes/socket-api/dist/src/index.js` and `backend-patches/live-bytes-181/20260921T1806Z/…/socket-api/dist/src/index.js`. Named in full under D-R6 | 215 |
| I4 | `scripts/scan-for-secrets.sh` catches a re-introduction | **CONFIRMED, with a defect — see D-R7** | Clean tree: exit **0**. Planted the live value into a scratch replica file: exit **1**, `IN A REPLICA: …/__scratch-plant/index.js`. Scratch file deleted immediately. **But the scanner prints the first ~50 bytes of the matched secret into its own output** | 215 |
| I5 | Shapes the extended scan would still MISS | **4 files — see D-R8** | 136 `live-bytes*`/`rescued-*` files scanned for 14 shapes. **Controls: placeholder found in 3 files; negative control 0.** Hits the clean scanner does **not** report: 2 files with OAuth `client_secret` literals, 2 with a 7-char `PASSWORD` literal | 215 |
| R3 | Is the FreeSWITCH-log bearer (P0-19) the SAME credential? | **NOT RUN — still OPEN** | I could not locate the FreeSWITCH log read-only from the host. `/var/log/freeswitch/*` and `/usr/local/freeswitch/log/*` do not exist; the `mcm-freeswitch` docker json.log is 555 bytes and my **control `sofia` returned 0 in every container log**, which proves I was reading the wrong file, not that the secret is absent. Docker `GraphDriver.UpperDir` is `None` so the overlay is not reachable. **Answering this needs one read INSIDE the container, which is outside my read-only remit.** Report it as OPEN | 181 |

## Prior defects D-A1..D-A8

All driven against the REAL fully-chained patched esl-manager bytes
`backend-patches/c1-guard-dist/exercise/.work/apply-esl-transcript-tenant/chainpin-control/index.js`
(249,201 B, all four markers `MCM_HANGUP_TENANT_ESL_V2`, `MCM_CALLCTL_TENANT_ESL_V1`,
`MCM_TRANSCRIPT_TENANT_ESL_V1`, `MCM_C2_ESL_MONITOR_REACH_V1` present), with my own
harness `attack.cjs` that lifts the guard slabs into a `vm` and asserts on the
**kill list returned**, not on a verdict. Host 215. Exit 1 (two attacks land).

| ID | Prior severity | Verdict now | Evidence |
|---|---|---|---|
| D-A1 | CRITICAL | **FIXED-CONFIRMED** | `hangupUuid` now builds `targets:[{uuid:t,source:"browser"},{uuid:a,source:"derived",from:t},{uuid:i,source:(rawPartner&&i===rawPartner)?"browser":"derived"}]` and the kill loop iterates `mcmKill`, not `s`. Attack 1: `{uuid:A(mine), b_leg_uuid:B(company B)}` → B **not** in the kill list. **Control: A IS in the kill list** (the guard is not refuse-everything). Attack 2 control: B in the `uuid` field → kill list length 0 |
| D-A2 | LOW (withdrawn) | still hardening only | e18's `mcmStampTenant` now does `delete data.allowed_queue_uuids` before writing it. Closed as hardening |
| D-A3 | MEDIUM | **FIXED-CONFIRMED** | `{requested_extension:"", supervisor_extension:"", extension:"3640"}` → kill list length **0**. The `data.extension` fallback is gone from the guard's identity derivation |
| D-A4 | HIGH | **FIXED-CONFIRMED (mechanically)** — but see D-R3 | `__mcmHangup.identity()` now reads `String(data.tenant_proof)==="socket-api"` and only then trusts `data.domain`/`requested_extension`. `__mcmCallCtl` inherits it via `who()`→`__mcmHangup.identity`. **I set out to show `__mcmCallCtl` had been missed (0 hits for `tenant_proof` in its slab, against a control of 22 `domain` reads) and that hypothesis was WRONG — it delegates.** Naming my own failed hypothesis rather than dropping it. `__mcmTrans` and `__mcmQueueCtl` each read the stamp directly (1 hit each) |
| D-A5 | HIGH | **FIXED-CONFIRMED** | `removeCallToConf` in the patched bytes now begins `const mcmOk=await __mcmHangup.decideConfRemoval({data:e,members:Le(...)}); if(!mcmOk.allow)return;` **before** the `uuid_kill` |
| D-A6 | MEDIUM | **STILL OPEN, correctly declared** | e14 adds `mcmRefuseHangup` which emits `call-hangup-refused` / `call-control-refused` when no ack callback is passed — a server-side improvement. The **website still does not handle `call-control-refused`**, so `HANGUP_IDENTITY_ENFORCE=enforce` remains blocked. Correctly stated as blocked in the RC2 doc and README |
| D-A7 | LOW/MEDIUM | **FIXED-CONFIRMED** | The unreadable-channel branch now requires `mine && tDom && tDom===who.domain && tExt && tExt===who.ext` — a bare extension match with an empty tracked domain no longer allows. The `!trackedDomain ||` short-circuit is gone |
| D-A8 | HIGH (rollout) | **STILL OPEN** | e13 still ships in report; the `role_features` backfill has not happened. Correctly carried as a rollout precondition |

## New defects

### D-R3 · `tenant_proof` is a bearer claim, and two socket-api HTTP routes pass it straight through — CRITICAL

**The whole of e15/e17/e19 rests on one string.** `__mcmHangup.identity`:

```js
const identity=function(data,nd,ne){const stamped=String((data&&data.tenant_proof)||"")===STAMP;
  return{stamped:stamped,domain:stamped?nd(data&&data.domain):"", ext:stamped?ne(data&&data.requested_extension):"", ...};};
```

There is no signature, no nonce, no channel binding. Anything that can put
`tenant_proof:"socket-api"` into the payload **is** the verified tenant.

**Driven, in full enforce** (`HANGUP_TENANT_ENFORCE=enforce MONITOR_QUEUE_ENFORCE=enforce`),
`attack.cjs` §3 and §7, host 215:

| | payload | result |
|---|---|---|
| **attack** | `{tenant_proof:"socket-api", domain:<company B's domain>, requested_extension:"9999", allowed_queue_uuids:null, uuid:<B's live call>}` | **the victim's uuid IS in the kill list** |
| **control** | the same payload with `tenant_proof` removed | kill list length **0** (`no-tenant-on-request`) |
| **attack** | the same forged identity through `__mcmCallCtl.gateTransfer` | `allow: true` — a foreign call is transferred |
| **control** | the same transfer of my OWN call, honestly stamped | `allow: true` — so the guard is not refuse-everything |

The browser cannot do this: e14 does `delete data.tenant_proof` on all nine
call-control events and e18's `mcmStampTenant` deletes it on the transcript and
cache loops. **But two HTTP routes on socket-api do not:**

- `socket-api dist/src/index.js`, patched, `router.post("/api/v1/transfer-call", InternalServerCall, …)` —
  `const data = req.body?.data || req.body; data.type = "call-transfer";
  NatsController.eslPublishConfernceEvents(data);` — **the whole body, `tenant_proof` included.**
  Measured: `"tenant_proof" in <that route's source>` = **false**.
- `router.post("/api/v1/monitor-call", InternalServerCall, …)` —
  `Object.assign({}, req.body.data || req.body, {type:"call-monitor"})`. Same: **false**.

**And `InternalServerCall` fails OPEN without the credential.** e21's
`mcmSecretOk`: `const want=String(process.env.PRIVATE_CALL_SECRET||"").trim();
if(!want) return {ok:true, why:"secret-not-configured"};`. README §8.1 records that
socket-api has `PRIVATE_CALL_SECRET` **absent from its `.env` and absent from
`/proc/715836/environ`** — it runs on the compiled literal, which e22 removes.
So after e22, unless the environment is set first, the only remaining test is
`mcmPeerOk`, which accepts `127.*`, `::1`, `10.0.20.*`, `10.0.10.*` **and `172.17.*`
— the Docker bridge**. Six containers run on this box (`mcm-freeswitch`,
`mcm-livekit-sip`, `mcm-livekit-server`, `mcm-livekit-redis`, `floatchat-git-redis-1`,
`floatchat-git-postgres-1`), measured on 181.

`INTERNAL_CALL_ENFORCE` also ships **unset**, so today the gate refuses nothing at all.

**Chain, end to end:** any local account on 181 reads the credential out of a
mode-644 pm2 log (D-R2) → POSTs to socket-api `/api/v1/transfer-call` from loopback
→ forges `tenant_proof` + any `domain` → ends or redirects any call on the platform,
**in full enforce**. The credential is not even needed while the env is unset.

**Fix is cheap and is not mine to make:** `delete data.tenant_proof` (and
`domain`, `requested_extension`, `supervisor_extension`, `allowed_queue_uuids`,
`requested_by`) at the top of both HTTP relay routes, exactly as e14 does for the
socket loop; and make the missing-secret case fail CLOSED once the ORDER has been
followed.

Severity CRITICAL. It does not make the RC worse than today — today there is no
guard at all — but it means **the guard must not be described as closing
cross-tenant call control.** It closes the browser. It does not close the wire.

### D-R4 · one socket event accepted by the patched bundle never has `tenant_proof` stripped — MEDIUM

Enumerated every acceptance point in the patched socket-api bundle (decoded from
the webpack eval bundle; **control: `call-hangup` found in the accepted set,
`zzz-fake` not found**): **43 direct `socket.on(` sites + 6 loop registrations =
74 distinct accepted events.**

Of the eight NATS subjects esl-manager subscribes to (`cacheevents`,
`callcenter.held.calls`, `callcenter.live.snapshot`, `callcenter.monitor`,
`callcenter.park.lots`, `callfsevents`, `campaign-system-events-response`,
`transcript.request` — **control: `callcenter.monitor` in the set, `zzz.not.a.subject` not**),
the browser-reachable publishers are:

| event | subject | strips `tenant_proof`? |
|---|---|---|
| the nine-event loop (`add-call-conf`, `remove-call-conf`, `conf-member-control`, `call-seperate`, `merge-call`, `presence`, `call-hangup`, `park-call`, `call-transfer`) | `callfsevents` | **yes** (e14) |
| `transcript`, `transcript-stop`, `transcript-restart`, `transcript-prerecorded` | `transcript.request` | **yes** (e18) |
| `update-group`, `update-ivr`, `update-profile`, `update-number`, `update-queue` | `cacheevents` | **yes** (e18) |
| `held-calls` | `callcenter.held.calls` | yes (e18) |
| `park-lots` | `callcenter.park.lots` | yes (e18) |
| **`call-monitor`** | `callcenter.monitor` | **NO** |

`call-monitor` does `const data = Object.assign({}, (_event && _event.data) || _event || {})`
and then overwrites `domain`, `supervisor_extension`, `requested_by`,
`allowed_queue_uuids` and deletes `endpoint_override` — but a browser-supplied
`tenant_proof` survives into the payload that reaches esl-manager.

Inert **today**, because `__mcmMonitor` never reads `tenant_proof` (0 hits in its
13,165-byte slab, against a control of 44 `domain` reads). It is a loaded gun
pointed at the next person who adds a stamp check to the monitor path — and it
breaks the rule the RC2 doc states, that the stamp is deleted on every accepting
event. One line: `delete data.tenant_proof;` beside the existing `delete data.endpoint_override;`.

### D-R5 · the `transcribe` login has no legitimate user and should be REMOVED, not guarded — MEDIUM

The lane could not establish who opens a `transcribe` socket (README §8.5, ORDER
step 38, "OPEN, and it is why step 37 ships in report mode"). **I established it:
nobody does.** Host 181, counts only:

| measurement | count |
|---|---|
| `connectionTranscribe` in every file under `/root/.pm2/logs/` | **0** |
| `userType: transcribe` | **0** |
| `Transcribe socket connected` | **0** |
| **CONTROL** `connectionRegister` | **31,362** |
| **CONTROL** `userType:` (all types) | **31,368** |

The logger works and the retention covers 31 thousand real connections. Nothing
has ever logged in this way.

Source side: the only files outside socket-api itself that name
`transcribe-con`/`transcribe-detail` are `/var/www/prod/chat-api/dist/src/index.js`
and two files under `/root/_removed-preclone-20260910/` (a retired front end).
chat-api has `transcribe-con` = **0**, `transcribe-detail` = 1,
**`socket.io-client` = 0** — it is the NATS *consumer* of `chat.transcribe.detail`,
not a socket client. It cannot open this socket.
**Control: the same `grep -rl` for `call-hangup` returns 20+ files; the negative
control `zzq-not-an-event-xyz` returns none.**

e23 guards this path well. But a credential login with no user is attack surface
with no benefit, and in report mode (`INTERNAL_SOCKET_ENFORCE` unset)
`mcmInternalSocketDecide` returns `allow: !enforce` — **a valid credential from
any address still logs in as `transcribe` today**, and that credential is
readable from a mode-644 log (D-R2). Recommendation for the owner's developer:
delete the branch, do not flip a switch on it. Not my change to make.

### D-R6 · the secret is clean at the tip but published across 21 origin refs — HIGH (owner decision)

RC2 tip `0f53e725`: **0 of 4,384 tracked blobs** carry the live value (control: 8
carry the placeholder). Two blobs in history still do:

- `backend-patches/c1-guard-dist/live-bytes/socket-api/dist/src/index.js`
- `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/socket-api/dist/src/index.js`

They are reachable from **21 refs on `origin`**: `audit/final-reaudit-security-rc2-20260921`
(this one — it inherits the history), `audit/final-release-rc2-20260921`,
`audit/final-security-20260921`, `audit/reaudit-security-20260921`,
`build/c10-audit-fixes-20260921`, `build/c12-audit-fixes-20260921`,
`build/c5-reaudit-fixes-20260921`, `build/call-control-refused-ui-20260921`,
`build/rc-ui-fixes-20260921`, `build/telephony-reaudit-fixes-20260921`,
`release/customer-account-rc1-20260921`, `release/customer-account-rc2-20260921`,
`security/c1-c2-c3-audit-fixes-20260921`, `security/call-control-tenant-proof-20260921`,
`security/esl-monitor-reconcile-20260921`, `security/governed-writers-final-20260921`,
`security/hangup-tenant-proof-20260921`, `security/internal-secret-rotation-ready-20260921`,
`security/reaudit-fixes-20260921`, `security/transcript-loop-tenant-proof-20260921`,
`security/unauth-write-routes-20260921`.

**Rotate first. History rewriting is a separate, later, optional decision, and
rotation makes it merely tidy rather than urgent.**

### D-R7 · the secret scanner prints the secret it found — MEDIUM

`scripts/scan-for-secrets.sh` correctly fails a planted re-introduction (clean
exit 0, planted exit 1, the file named). But its finding line includes roughly
the first 50 bytes of the matched value. Running the scanner in CI, or pasting
its output into a ticket, republishes the credential it was written to protect.
It should print path, line and a hash — never matched bytes.

One consequence I must report by shape and not by value: **the internal service
credential is an HS256 JSON Web Token**, apparently minted by an online JWT
builder. If it carries no `exp`, it never expires, and nothing on this platform
can revoke it short of the rotation in README §8.4. The owner's developer should
check its claims (locally, never pasted into a web tool).

### D-R8 · four credentials in the repo that the extended scan does not report — MEDIUM

136 `live-bytes*` / `rescued-*` files, 14 shapes. **Controls: the redaction
placeholder found in 3 files; the negative control found in 0.** All four files
below are **tracked at the RC2 tip** and the clean scanner run mentions none of
them (`grep -c` for their names in the scanner output = **0**). Reported by path,
key name and length only:

| file (tracked at `0f53e725`) | key | value length |
|---|---|---|
| `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/default-api/dist/helpers/CommonHelper.js` | `clientSecret` | 127 |
| `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/default-api/dist/helpers/CommonHelper.js` | `clientSecret` | 118 |
| `backend-patches/live-bytes-181/20260921T1806Z/var/www/prod/default-api/dist/controllers/CRMController.js` | `client_secret` | 54 |
| `backend-patches/default-api/rescued-dist-only-source/fs-xml-api/call_waiting.py` and `…/mwi.py` | `PASSWORD` | 7 each |

None is an `process.env` fallback and none looks like a placeholder. The
`fs-xml-api` `PASSWORD` is almost certainly the switch's database password — the
same class as the Kamailio password the incident doc says it redacted.

The scanner's own allowlist also still carries nine live-labelled items it calls
"ALLOWLISTED (still OPEN)" — a hard-coded Google OAuth client id, an Auth0
domain and an Auth0 client id, each in three replica files. Those are labelled
honestly; I am not re-grading them, only noting they are still there.

### D-R1 · the rotation checklist misses at least 13 holder files — HIGH (rotation completeness)

Method: a Python script run over ssh that loaded the live value from
`/var/www/prod/default-api/.env` into memory and did a **raw substring** scan.
The lane's scan used a *token regex*; mine does not, which is why it finds more.
85,085 files scanned, 71 oversized skipped. **Positive control: the canonical
holder `/var/www/prod/default-api/.env` was found.** Host 181.

**72 holder files**, versus the 53 the checklist accounts for:

| Class | Count | In §8.1? |
|---|---|---|
| live `.env` (default-api, tenant-api, chat-api, campaign-api, security-api, esl-manager, fs-configuration-manager, mcm-livekit secrets, captain-api-py) | 9 | 8 of 9 |
| `/opt/mcm-livekit/services/call-agent/.env.local` | 1 | yes |
| `.env` backups / `.do-version` / `.localdb-version` | 44 | **§8.1 says 38** |
| `/etc/freeswitch/scripts/config.lua` + 4 `.bak-*` | 5 | yes |
| **`/var/www/prod/socket-api/dist/src/index.js` + 9 `.bak-*` copies** | 10 | **only the live bundle is listed; the 9 backups are not** |
| **`/root/.pm2/logs/chat-api-out-2.log`, `/root/.pm2/logs/default-api-error-23.log`** | 2 | **NO — see D-R2** |
| **`/etc/jitsi/jibri/upload.env`** | 1 | **NO** |
| **`/root/captain-api-py/.env`** (captain-api) | (in the 9 above) | **NO — captain-api is not one of the eleven** |

Two holders §8.1 does not name at all — **captain-api** and **jibri** — and nine
compiled-bundle backups. Phase 4 of the rotation ("delete the 38 `.env` backups
and the four `config.lua` backups") would therefore leave the old credential
readable in at least 13 places after the rotation is declared finished.

Also measured, all on 181: **5 processes carry the value in `/proc/<pid>/environ`**
(§8.1 names one, pid 284451 fs-configuration-manager). The other four are a hung
`mysql -h127.0.0.1 -umcmuser -p … SHOW DATABASES | grep ^mcm_ | head -200`
pipeline (pids 283795-283797) and `redis-stack-server`. That means the value is
being exported into interactive/automation shells, which is how it reached a log.

Separately and not the same credential: `redis-stack-server` is running with
`--requirepass <value>` **on its command line**, visible to any local account via
`ps`. Reported by shape, not value. Filed as an observation for the owner.

Clean: `pm2 dump.pm2` (no), `/root/.bash_history` (no), `/etc/nginx` (no),
`docker inspect mcm-freeswitch` (no), any crontab or systemd unit (no).
**NOT checked and must be checked by the owner: 142.93.121.121**, which the
project's notes say shares APIs with 181. I did not connect to it, by instruction.

### D-R2 · the live internal credential is written into pm2 logs, 247 times — HIGH

`/root/.pm2/logs/chat-api-out-2.log` — **247 occurrences**, mode `644`, size
988,393 B. `/root/.pm2/logs/default-api-error-23.log` — **2 occurrences**, mode
`644`, size 59,417,286 B. `/root` is mode `0755` and `/root/.pm2/logs` is `0755`,
so **any local account on 181 can read the internal service credential today**.
Host 181, counts only, value never printed.

This directly contradicts README §8.3 ("Neither accepter logs anything at all").
§8.3 is true of the *accepter middleware* it measured; it is not true of the
services. The sentence as written will be read as "we checked, it is not in a
log", and it is in a log.

Consequence for the rotation: these two files are Phase-4 cleanup items that the
checklist does not list, and the *new* value will land in the same place unless
whatever logs it is fixed first. **Rotating without fixing the logger re-publishes
the new credential within hours.**

## Rotation readiness (e22–e25)

| Claim | Verdict | Evidence | Host |
|---|---|---|---|
| The literal fallback is gone from the PATCHED bundle | **CONFIRMED** | Exact-value search on the fully-chained patched bundle: **0 occurrences** of the live value; **0** occurrences of the redaction placeholder. **Control: the un-patched replica carries the placeholder exactly once** | 215+181 |
| Env absent → credential path disabled, ordinary sockets still work | **CONFIRMED** | `mcmInternalTokenOk` returns `{ok:false, which:'secret-not-configured'}` when both variables are empty, so `mcmInternalSocketDecide` returns `matched:false` and the handshake falls through to the ordinary `socket-verify` path. `run-lifecycle.sh` §5 asserts both halves | 215 |
| Dual secret accepted, then promoted | **CONFIRMED** | lifecycle §5: "the OLD value is still accepted", "the NEW value is accepted as well", "a third value is accepted by neither", "after promotion the OLD value opens nothing" | 215 |
| Constant-time comparison on every accepter | **CONFIRMED** | lifecycle §6: fixed iteration count (N=512 in `mcmSameInternalSecret`, N=256 in `mcmSameSecret`), length folded in not short-circuited, no early return inside the loop, and `===` would have said false where the comparator does | 215 |
| The four mutants are caught | **CONFIRMED** | lifecycle §7: each mutant changed the bytes AND was caught AND the detector still passes the real patched bytes | 215 |
| **The ORDER trap is unmissable** | **OPEN — see D-R3** | README §8 and the ORDER do say socket-api must be given the secret and restarted before e22. What neither says is the *consequence of getting it wrong*: `mcmSecretOk` **fails OPEN** on an unset variable, so the nineteen internal routes become credential-free rather than unavailable. That sentence must be added, in bold, next to the warning | 215 |

## Unauthenticated write routes

| Claim | Verdict | Evidence | Host |
|---|---|---|---|
| The guard sits BEFORE the handler | **CONFIRMED (structurally)** | Both patchers insert the guard as the first middleware argument on each `router.post(...)`, ahead of the controller reference | 215 |
| Every switch defaults to report | **CONFIRMED** | `PUBLIC_WRITE_GUARD` unset = report; "only the literal `enforce` refuses. A typo is report, never enforce." `PUBLIC_WRITE_GUARD_OWN_IPS` defaults to `104.194.8.181` | 215 |
| `POST /api/v1/tenant/company-list` is closed | **CONFIRMED in the package** | It is one of the four routes the tenant-api patcher names, with its ARRAY-of-database-names risk written out | 215 |
| Legitimate callers (the `/opt/mcm-livekit` agents) pass | **NOT RUN** | Needs a live request. Both agents are holders of the credential (my census), which is necessary but not sufficient | — |
| Each route is really unguarded TODAY | **NOT RUN by me** | I did not re-issue the unauthenticated probes; re-issuing them would be a state-changing write. I rely on `docs/UNAUTHENTICATED-ROUTES-181-2026-09-21.md`'s recorded responses and did not independently confirm them | — |
| The inbound-SMS webhook is stated as OPEN everywhere | **CONFIRMED** | `POST /api/v1/webhook/sms/inbound-sms` is described as OPEN pending a provider secret in the routes document; a forged `STOP` is named explicitly. I found no place calling it fixed | 215 |
| Structural sweep re-run on one listener | **DONE — socket-api. It found something the routes document does not cover** | 74 accepted events, 8 esl subjects, one event (`call-monitor`) that never strips `tenant_proof` — **D-R4**. The routes document's table stops at the HTTP surface and does not reach the socket surface | 215 |

## C5 apply-scope and c6b governed writers

All evidence from the single `npm run test:core` run (exit **0**), host 215.
These are the builders' own harnesses passing, with can-fail controls — not
live proof.

| Claim | Verdict | Evidence |
|---|---|---|
| Closed body key set; value re-read server-side; targets built server-side in scope; typed count = written count; undo restores only unchanged people | **CONFIRMED (harness)** | `c5 apply scope: 50 passed, 0 failed`; `company-apply-scope: 87 passed, 0 failed`; `c5 lock refusal (real handler on 181 bytes): 31 passed, 0 failed` |
| A number that is not yours is refused as caller ID, your own accepted | **CONFIRMED (harness)** | `c5 did caller id (real controller on 181 bytes): 10 passed, 0 failed`, with the explicit control `PRE-FIX: own-company write also worked (the fix did not just break the feature)` |
| The forced `UserController.js` order refuses the wrong order with an ORDERING message | **CONFIRMED** | "the wrong order is REFUSED with exit 3", "and says ORDERING", "and names the step that has to come off first" |
| c6b governed field guard | **CONFIRMED, with a real can-fail control** | `c6b governed field guard: 78 passed, 0 failed` and `the mutant: 69 passed, 9 failed (it MUST fail)`. `c6b patcher contract: 94/0`; `c6b person-delete routing: 29/0` |

**Observation, not a defect.** `patch_c5_did_caller_id.py:124` logs
"could not record a locked caller-id change; the assignment went ahead". I
suspected a guard failing open; **I was wrong** — `noteLockedCallerIdChange` is
an audit note that runs *before* the write and deliberately never throws. The
real consequence is narrower and still worth a line in the runbook: **if the
audit database is down, a locked-caller-ID override happens with no audit row.**

## Rollout safety — every switch, its default, its flip precondition

| Switch | Default | Refuses anything in REPORT? | Flip precondition |
|---|---|---|---|
| `HANGUP_TENANT_ENFORCE` | unset = report | no | e14+e15 both applied |
| `MONITOR_QUEUE_ENFORCE` | unset = report | no | e09+e10 applied |
| `MONITOR_SCOPE_ENFORCE` | unset = report | no | e09 applied |
| `HANGUP_IDENTITY_ENFORCE` | unset = report | no | **BLOCKED** until the website handles `call-control-refused` (D-A6) |
| `INTERNAL_SOCKET_ENFORCE` | unset = report | **no — and a valid credential from any address still logs in as `transcribe`** | should be moot: remove the path (D-R5) |
| `INTERNAL_CALL_ENFORCE` | unset = report | no | socket-api must HOLD the secret first (D-R3) |
| `INTERNAL_WEBHOOK_ENFORCE` | unset = report | no | as above |
| `PUBLIC_WRITE_GUARD` | unset = report | no | zero would-refuse lines for legitimate callers |
| `RECORDING_SCOPE_ENFORCE` | unset = report | no | — |
| `VOICEMAIL_SCOPE_ENFORCE` | unset = report | no | — |
| `ROUTE_PERMISSION_ENFORCE` | unset = report | no | — |
| `ADMIN_SCOPE_ENFORCE` | unset = report | no | **never before D-1 + N-1** |
| e13 reports key | ships in report | no | **never before the role-tree migration** (D-A8: 4,108 non-owner users) |
| `COMPANY_POLICY_LOCK` | **already enforce, live** | **yes — it is live today** | already flipped; not part of this decision |
| `RETENTION_SWEEP_MODE` | dry-run | no | **must stay dry-run** |

**"In report mode, does any package REFUSE anything for a legitimate caller?"**
I looked for exactly this and found **no** case where a package returns a
refusal, changes a status code or alters a response body while its switch is
unset. The core run's own assertions say so in as many words: "report mode
allows everything, and a typo cannot start refusing", "old socket-api + new
esl-manager in report: nobody is refused". The only behaviour change in report
is extra `would-refuse` log lines.

**One contradiction found between the RC2 doc's flip order and a package's own
README:** the `HANGUP_IDENTITY_ENFORCE` row. e18's `mcmStampTenant` returns
`false` (i.e. **refuses**) when the token carries no tenant AND
`HANGUP_IDENTITY_ENFORCE=enforce` — so flipping that one switch changes the
behaviour of the *transcript* and *cache* loops as well as hang-up, which the
flip order presents as a hang-up-only decision. Not a live defect; a sentence
the runbook owes.

## Post-deploy live procedure

**TWO disposable companies (ALPHA, BETA), two handsets, one in each. Run every
CONTROL before its attack, so a refusal that is really an outage is visible.**

1. **Control, before anything.** ALPHA's handset calls ALPHA's other extension.
   Answer. From ALPHA's browser, press hang-up. The call must end. Repeat inside
   BETA. If either fails, stop — the guard is refusing legitimate work.
2. **D-A1.** ALPHA's browser, ALPHA call live, BETA call live. Emit `call-hangup`
   with `{uuid: <ALPHA's own call>, b_leg_uuid: <BETA's call>}`. **ALPHA's call
   must end and BETA's must keep talking.** Both dying is the old bug.
3. **D-A5.** Same browser, emit `remove-call-conf` with `{uniqueId: <BETA's call>}`.
   BETA must keep talking. **Control:** the same event against ALPHA's own
   conference member must still work.
4. **D-A3.** Emit `call-hangup` with `{requested_extension:"", supervisor_extension:"",
   extension:"<BETA's extension>", uuid:<BETA's call>}`. BETA must keep talking.
5. **D-R3 — the one that matters most.** From 181, loopback, `curl -X POST
   http://127.0.0.1:<socket-api port>/api/v1/transfer-call` with body
   `{"data":{"tenant_proof":"socket-api","domain":"<BETA's domain>",
   "requested_extension":"<BETA's extension>","allowed_queue_uuids":null,
   "uuid":"<BETA's live call>","value":"<ALPHA's extension>"}}`, **with no
   Authorization header at all**. BETA's call must NOT move. **Control:** the
   same request naming ALPHA's own call, from ALPHA's own browser, must work.
   Run this twice: once with `PRIVATE_CALL_SECRET` set in socket-api's
   environment and once without, because the two answers differ today.
6. **D-R5.** Open a socket to socket-api presenting the internal credential from
   a non-loopback address. It must be refused. **Control:** an ordinary user
   token from the same address must connect.
7. **D-A6.** With `HANGUP_IDENTITY_ENFORCE` still unset, press a hang-up the
   guard would refuse and watch the browser: today nothing is shown. Do not flip
   that switch until something is.
8. **Rotation.** After Phase 3, re-run my holder census script with the NEW value.
   Expect the 72 files to fall to the live ones only, and expect the two pm2 log
   files to be **empty of the new value** — if they are not, the logger is still
   printing it and the rotation has already leaked.

## Plain-English verdict for the owner

The security half of this release candidate is **much better than what is live
today, and it is not yet ready for a deploy decision.** The good news is real:
every one of the seven defects the last audit raised about the hang-up fix has
actually been fixed, and I proved it by attacking the real patched code myself
rather than reading it — the trick of naming a second call in a hidden field no
longer works, and the same attack still succeeds the moment I remove the fix, so
I know my test can fail. The rotation tooling is genuinely good work. But three
things must happen before anyone deploys. First, the whole design rests on one
word, `tenant_proof`, that the call manager treats as proof of who you are — and
two of socket-api's own internal web addresses hand that word straight through
from whoever sent the request, so anything that can reach those addresses can
still end or redirect any customer's call. That is one line of code to fix, in
two places. Second, the internal password is sitting in plain text inside two log
files that any account on the server can read, 247 times in one of them — so it
must be treated as already leaked, and the thing that is writing it there must be
found before it is rotated, or the new password lands in the same place within
hours. Third, the checklist for changing that password misses at least thirteen
copies of it, including two services it does not name at all, so following the
checklist would leave the old password readable on the box after everyone had
been told the job was done. I also settled a question the last lane left open:
the mysterious "transcribe" login has never once been used by anything, in the
entire log history — so it should be deleted, not defended. Nothing here is a
reason to throw the work away. It is a reason to spend one more short round on
it, and then deploy with confidence.
