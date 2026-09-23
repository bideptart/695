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

**ONE `pm2 reload socket-api`** at 13:10:39 (exit 0; fork mode = restart). Proofs: pid 2100509 → **3945513**, restarts 10 → **11**, online; start **13:10:38** > file mtime 13:10:17; `:3003` held by 3945513; NATS connected to 127.0.0.1:4222; **0** `ReferenceError|TypeError|Cannot find module|SyntaxError` in the error log after the reload; calls after 1 total (traffic continuing). Switches `HANGUP_TENANT_ENFORCE`, `MONITOR_QUEUE_ENFORCE`, `HANGUP_IDENTITY_ENFORCE`, `INTERNAL_SOCKET_ENFORCE`: **0** in the process environment, **0** in `.env` — watch-only. No report-mode lines yet: no guarded event (monitor / hang-up / call-control / transcript) had fired by 13:11; they appear as traffic arrives. Independent watch: pid/status/restarts/throws sampled every 10 s for 7 minutes after the reload (result appended below).

Not in this step, by design: e21 (waits on e20 + a watch day), e22–e30 (rotation day). Rollback: the four scripts' `--rollback` in reverse order, or the four backups above.

## Step B — esl-manager: e10 → e15 V2 → e17 → e19, ONE `systemctl restart` — **HELD**

At 13:01:01 another lane (`codex/multileg-controls-20260922`, commit `54a45dee`, "confstate") edited `/opt/esl-manager/src/controllers/{CallController,NatsController}.ts` (backups `.bak-confstate-20260923`) and **rebuilt `lib/index.js` from source** — a webpack development build (`9338f009`, 477,249 B, banner "The eval devtool has been used… mode: development", no `.bak`) — which dropped every hand-patched dist edit on the bundle: `MCM_CONF_MEMBER_CTL_START` 0, `MCM_MONITOR_SNIPPET_START` 0, `confMemberControl` 0, `requester-not-in-conference` 0 (controls still present: `sip_h_X-Domain` 14, `uuid_kill` 3). Section 7 found its replacement guard matches on extension alone with no company check. **Not live**: esl-manager MainPID 3774897 since 11:43:26, older than the file. Step B's positive-control anchors would refuse against `9338f009`; nothing was run against it, not even `--check`. Waiting for Section 7 to restore `3b77824f` (byte-exact copy: `backend-patches/live-bytes-181/20260923T1150Z`) and for the orchestrator's confirmation; then a fresh read, and only then the four rungs.
