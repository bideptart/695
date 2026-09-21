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

## Post-deploy live procedure

(pending)

## Plain-English verdict for the owner

(pending)
