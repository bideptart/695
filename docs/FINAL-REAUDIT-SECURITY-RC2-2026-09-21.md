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

| ID | Prior severity | Verdict now | Evidence |
|---|---|---|---|
| (pending) | | | |

## New defects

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
