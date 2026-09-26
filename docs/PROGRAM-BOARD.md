# Unified — Program Board

**One board. One row per item. The durable record.**

Opened 18 September 2026. Owner: the account holder. Programme lead: Claude (boss).
Canonical source: `/home/ucaas/mycountrymobile-web` on server 215.

Supersedes the per-area trackers in `docs/` for *state*. Those remain valid as
research and evidence; they no longer carry authoritative status.

---

## Claims — who is working on what

**Add your row before your first edit.** A claim is not a lock; it is how the
next agent finds you instead of rebuilding your work. (Same table as on
`docs/campaign-module-audit-build-20260921` commit `a47ce97d`.)

| Area | Branch | Session / who | Claimed | State |
|---|---|---|---|---|
| Call charging option A — deduct priced calls from `companies.credits` (extends `charge-ledger.py`; nothing deployed, 181 read-only) | `metering/charge/credits-deduct-20260923` in `bideptart/mcm-backend` (repo `/home/ucaas/UCAAS/mcm-repos/metering`) | voip-engineer subagent, 23 Sep | 23 Sep | **TESTED** (builder) at `4163c9c` — 103 tests on 215 (mysql 8.4.11 + 8.0); dry run reconciles ($7.73 team / $34.9415 platform since 3 Aug). NOT deployed; 181 untouched. Needs the Auditor; deploy needs the owner's yes. Steps: `HANDOVER.md` "Option A" |
| Block card adding / card payments for the 24 @ucaas.co.in team companies (default-api dist patcher + file-driven list; route, helper, webhook and renewPlanCron guards; nothing deployed, 181 read-only) | `security/block-cards-team-accounts-20260923` | Claude fullstack-engineer, 23 Sep | 2026-09-23 | TESTED (builder, 215, on a copy of live 181 dist; not CONFIRMED, not deployed) — `688713b3`: gate 138/0, 82/0 tests, rollback byte-identical; deploy needs owner yes |

---

## Owner decisions on record (18 Sep 2026)

| Decision | Answer |
|---|---|
| What "100% ready" means | **Expand existing customers.** The 71 companies already on the platform get more working features. Inert-control enforcement leads. Onboarding polish is secondary. |
| Convergence freeze | **Yes — freeze first.** No new feature work until Phase 0 closes. |
| Urgent security | **Recording playback ACL only.** Billing server-side permission check and the five `default-api` holes stay on the board at high priority, queued. They are *not* closed. |

---

## Owner decisions on record (18 Sep 2026)

| Decision | Answer |
|---|---|
| What "100% ready" means | **Expand existing customers.** The 71 companies already on the platform get more working features. Inert-control enforcement leads. Onboarding polish is secondary. |
| Convergence freeze | **Yes — freeze first.** No new feature work until Phase 0 closes. |
| Urgent security | **Recording playback ACL only.** Billing server-side permission check and the five `default-api` holes stay on the board at high priority, queued. They are *not* closed. |

---

## The rules this board enforces

1. A row moves to **CONFIRMED** only on the Auditor's own retest, against the
   live target, with a control. Never on a commit message, a passing test suite,
   a file's presence, or a builder's report.
2. **A row with a blank Evidence cell is OPEN**, whatever the State cell says.
3. There is no state for "mostly". A partial fix is OPEN.
4. Builders never promote their own rows. The Auditor never fixes what it audits.
5. Evidence names *what was run or read* — a command, a trace, a grep with its
   control, an mtime comparison — not a description of the fix.

| State | Meaning | Set by |
|---|---|---|
| OPEN | Found, not fixed | Auditor |
| CLAIMED | Builder reports it fixed, not yet retested | Builder |
| CONFIRMED | Auditor retested, with a control, it holds | Auditor only |
| HONEST | Doesn't work, but the screen says so truthfully | Either |
| WONTFIX | Deliberately left, reason in the row | Whoever decided |

---

## PHASE 0 — Convergence freeze

**Nothing else starts until every row here is CONFIRMED or WONTFIX.**

Measured 18 Sep 2026: 38 `claude/*` branch refs, 22 worktrees, 222 uncommitted
files (119 modified, 103 untracked).

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **P0-1** | **Deployed production source is not in version control.** `ai-central-consumer` (running, :3035), `central-identity`, `central-company-profile`, `central-office-policy`, `propagation-dashboard`, `plans-billing` — ~50 untracked files plus 23 modified, certified deployed by `CENTRAL_COMMAND_COMPLETION_2026-09-18.md`. If 215 is lost, the source of running services is lost. | fullstack | CLAIMED | CLAIMED (2nd) | **BOUNCED by the Auditor, then re-fixed.** First attempt `30b6d2a` saved only the untracked half; for 6 production files it stored the *superseded* version while the running copy sat uncommitted — a restore would have returned older code than production runs. The Auditor proved claims 1-4 harder than the builder did (all **199** files byte-identical, not 3; all 199 blobs provably retrievable from GitHub OID-for-OID) and failed claim 5. Fixed in `20ec869`: the 33 modified `backend-patches/` runtime sources committed; all 6 files re-verified committed-vs-disk SAME with a deliberate-mismatch control; 0 left unsaved under `backend-patches`; pushed, remote SHA matches. **Still CLAIMED — the second attempt has not been independently retested either.** |
| **P0-2** | Delete the 24 merged/empty `claude/*` refs (0 commits ahead of main). Low risk, removes most of the noise. | fullstack | CONFIRMED | 8 branches deleted, each re-verified `git rev-list --count main..<b>` = 0 immediately before its own safe-delete; every deleted tip still reachable from local and origin main. 6 more refused and correctly left alone — pinned by live worktrees, not forced. **Board was wrong:** '24 dead' was 14 local at zero, 8 deletable. |
| **P0-3** | Triage 8 unmerged branches. **Merging is blocked** — see P0-8: this repo cannot accept new git objects from the `ucaas` account. Triage and recommend only. | fullstack | CONFIRMED (triage) | `docs/BRANCH-TRIAGE-2026-09-18.md`. MERGE: `captcha-numbers-deploy`, `sip-trace-analysis-5a27e2`, `practical-poitras-52091d`. CLOSE AS SUPERSEDED: `genesys-sla-config-analysis`, `plans-pricing-sync`, `dialpad-signup-flow` (it *is* origin/main). NEEDS AUTHOR: `remove-credit-cards-unified` (two rival trial-card locks hiding different buttons), `queue-campaign-errors`. Merging itself still owed. |
| **P0-4** | ~~Signup branch diverged~~ **Not a divergence.** Local was a strict superset of origin (0 origin-only commits); the real fork was local `main` vs `origin/main`. | fullstack | CONFIRMED | `origin/main` was `e675c16` = the dialpad branch tip; local `main` was `b0c6a68` with 1 unique commit whose only blob `f184920` was **byte-identical** to one origin/main already carried. Owner ran `git branch -f main e675c16`; local and remote main now match, and `scripts/deploy-frontend.sh` verified still present. Live site independently confirmed built from the newer lineage (marker string from commit `94a564a` found in the live `get-started-flow` chunk, with a positive control in the same file). |
| **P0-5** | ~~Recording playback enforced in the browser only~~ — **the original alarm was WRONG at the default-api layer: recording audio IS authorised server-side** (minted-token attack → 403 + permission key, control → 302, cross-tenant → 403, no token → 401). **But the residual is NOT just defence-in-depth, and my 19 Sep note was wrong about why.** `media-api` carries no identity at all and its only gate is the client-supplied **Host header**. RE-PROVED on 181, 20 Sep: from a **non-loopback** source address, `Host: localhost` → **200 + a presigned Wasabi URL to any company's call audio**; control `Host: evil.example` → 403. The port is **not** loopback-bound (`ss` shows `*:3005`); the firewall keeps the internet out but **permits 172.16/12**, where this box's docker bridges and two third-party containers live — so **anything running on 181 can pull any company's recordings with no credential**. That firewall is **six days old** (rules.v4 dated 14 Sep) and media-api's own log shows internet scanners reaching this port on 10–14 Sep. | security | **OPEN — live exposure, fix ready, NOT APPLIED** | Dist patch against the real compiled webpack bundle on 181 (`2deaa39d` → `e7e1328c`, predicted from a rehearsal on 215): gate reads the real TCP peer, **loopback only**. Idempotent (2nd run byte-identical), decoded-module `node --check`, 4 negative controls + 1 positive, an 18-case behavioural table over **real sockets** that discriminates 4/4 against the unpatched bytes, and a rollback proven bit-for-bit back to `2deaa39d`. Dry run against 181 on 20 Sep: "the patch fits. Nothing written." `docs/security-fixes-20260920/media-api/`; evidence in `docs/BUILD-SECURITY-FIXES.md`. **Needs the owner's approval to apply + reload.** |
| **P0-6** | Retest the CLAIMED rows in `admin-audit-tracker.md` that were never retested — **F3, F5, F6, F7, F11**. An earlier "7" in this file was a crude word count that included the legend row; the real figure is 5 rows. The Auditor is establishing the true list itself. | auditor | CONFIRMED (audit ran) | `docs/AUDIT-REPORT-2026-09-18.md`. **Nothing was promoted to CONFIRMED.** F3 and F11 code-confirmed on the correct host; **F5, F6, F7 back to OPEN**. F6's premise is 18 days stale — voicemail *works* (465 wavs, 55 that day). True count was 5 rows, not 7. Four rows now reduce to 'the code is there; does the call do it?' and need a live-call retest nobody has run. |
| **P0-7** | **Deploy lock — BUILT.** `scripts/with-deploy-lock.sh` + `tests/deploy-lock-test.sh`, **23 assertions, 0 failures**. Uses `flock` rather than a pidfile-with-timeout: a kernel lock cannot go stale, so there is no timeout to tune. A deploy killed mid-publish is covered by a breadcrumb — the next run exits 10 and says the live tree may be half-published. Proven: 20 simultaneous runs → exactly 1 got in, 19 refused; 8 with `--wait` → all ran, zero overlap. | fullstack | CLAIMED | **Not wired in.** `deploy-frontend.sh` is root-owned and `ucaas` is not in sudoers. The one-line root edit is written out. Blocked by P0-8. |
| **P0-8** | **Agents running as root — bigger than first measured, and now actively blocking work.** Not just `.git` and `backend-patches/`: **153 of 1,447 files under `src/` are root-owned** (~11% of the frontend), including `src/router/index.tsx`. Today it blocked a real fix — `company-security.tsx` could not be written. Worked around by renaming a new file over it, which needs directory write rather than file write, and which returns the file to `ucaas`. **That workaround is not a fix and does not scale.** Separately: `src/pages/admin-settings/company/` is `drwxrwxrwx` — world-writable — which is its own problem on a shared box. | fullstack | OPEN — now blocking | |
| **B-NEW-1** | ~~Call recordings are not reaching storage~~ — **the premise was wrong.** Recordings **are** uploading: 666 distinct recordings uploaded and linked in 14 days, 124 on 18 Sep. The auditor read only the residue left on disk and inferred total failure from it. The real defect is narrower: a **~2.3% stranding rate** (16 files, 14 MB, ~3/day) where `company_for()` in the host-side `/opt/recording-upload.sh` cannot resolve the owning company, because it looks for a CDR keyed on the uuid in the .wav filename and never follows `call_uuid` to the A-leg CDR one hop away. **Not an incident:** disk is 826 G free of 935 G (8% used), inodes 1%, zero `no space left` in either FreeSWITCH log against a control of 5,915 `New Channel` lines; no calls failing. F7's alarming '20 G free' was the **retired** host. Nothing rotated, truncated or zero-byte. | voip | **CLAIMED (diagnosis)** | `docs/RECORDING-UPLOAD-DIAGNOSIS-2026-09-18.md`. All evidence from `104.194.8.181` (`hostname` = `reliablesite`), host confirmed behaviourally — 1 registration, 16 live channels, `mcm-freeswitch` up 8 days; `142.93.121.121` untouched. Fix written and deliberately **not applied**. Needs Auditor retest. |
| **B-NEW-2** | **The stated reason was WRONG, and the truth is narrower and stronger.** The container **does** have curl — at `scripts/curl`, used 4,360 times in 48h. What is missing is `/usr/bin/curl`, the absolute path `upload.lua` hard-codes. Also: the filesystem test for invocation was worthless here — the control (`callcenter-queue.lua`) also scores 0 on disk, because the dialplan comes from `mod_xml_curl`. Replaced with a behavioural test: 427 and 4,360 control lines against **0** for `upload.lua` and both its payload markers. | voip | OPEN → WONTFIX pending | Row drafted in §8.3. **The Auditor sets that state, not the builder.** |
| **B-NEW-3** | **PROVED.** The `/api/media/direct/` guard admits the world-readable switch secret for `recording`, `voicemail` and `mms`. Attack-plus-control run on 181; the secret was read by file and line and its value never printed. | security | **CONFIRMED 20 Sep 2026** | Retested on 181 against the running bundle (pid started 07:46, newer than the file's 19 Sep 10:58). Marker `DIRECT_SECRET_TYPES` = 1 live file, control `DIRECT_PUBLIC_TYPES` = 1, nonsense marker = 0. Behaviour with the switch secret: `recording` 401, `voicemail` 401, `mms` 401, `greeting` 404, `prompt` 404; control without the secret `greeting` 401. The secret now opens greeting and prompt only — `voicemail` is excluded too, unlike the note below. |
| **B-NEW-4** | **PROVED: the permission system's code default is fail-OPEN.** Enforcement is genuinely live (same 403/302 proof), but it holds **only** because `.env` says `PERMISSION_ENFORCE=enforce`. 897 report-mode lines in the live pm2 log, control 752/0. A missing env var would silently disable authorisation platform-wide. | security | OPEN — owner decision | Fix flips the default to fail-**closed**. Changes nothing while `.env` says enforce, but it is a platform-wide safety-posture change, so it wants a yes. |
| **B-NEW-5** | ~~`cdr-ingest.path` failed~~ — **already fixed by someone today.** The unit is renamed `.bak-2026-09-19` and `systemctl --failed` is clean. Ingestion healthy: 2,274 files in 24h. Root cause nobody had named: a path unit **and** a 10s timer both driving one `oneshot` with `StartLimitBurst=5`/`10s`. | voip | WORKING | Owner decision owed: accept the 10s timer as the sole trigger (recommended), or restore the path unit. |
| **B-NEW-6** | **107 recordings under 4,096 bytes (~0.13 s of audio) were discarded in 14 days.** This is deliberate, correct behaviour by the uploader — but the owner had not been told it exists, and a customer asking for a very short call will not find one. | voip | OPEN | Owner should confirm the threshold is what they want. |
| **B-NEW-7** | **media-api writes full presigned Wasabi URLs into a world-readable log.** `/var/www/prod/media-api/logs/requests-*.log` on 181 are `-rw-r--r--` and record the complete signed URL of every object served, call **recordings** included (11 signed URLs in today's log; control `zzznotamarker` = 0). Each URL is valid for an hour and needs no other credential. There are no interactive local accounts on 181 (`uid >= 1000` → none), so today only `root` and `www-data` can read them — but `www-data` is what **all twenty-odd node services run as**, so compromising any one of them yields every other company's recording links. One of those logs was **1.0 GB** on 18 Sep. | security | **CLAIMED 20 Sep 2026 — not my own to confirm** | Fixed in two parts on 181. (a) Permissions: log directory 755→750, every file 644→640, world-readable files now 0. Writing still works (log grew 311 bytes on a probe). (b) Code: `dist/src/index.js` patched so a response body containing `X-Amz-Signature` is logged as `<signed media url redacted>`; anchor asserted once, `node --check` passed, backup `dist/src/index.js.bak-bnew7-20260920-081816`, media-api restarted 08:20:52 (file 08:18:16). Source committed and pushed: `bideptart/mcm-backend` branch `fix/bnew7-media-log-redaction` (0f69f84). **Still unproven on real traffic** — no media request has been served since the patch, so no redacted line exists yet. Original note: Fix is small (stop logging the response body for media routes, or redact the query string) but it is a separate change and needs its own attack-plus-control. `docs/BUILD-SECURITY-FIXES.md`, P0-5 section. |
| **P0-9** | **Five tracker rows were evidenced against the wrong machine.** All five CLAIMED rows were tested on `mcm-new` / `142.93.121.121`, which `HOSTS.md` records as a *different product* since 17 Sep. Any conclusion drawn from that host needs re-gathering. This is the recurring pattern the Auditor named: *a claim true of one machine, one file or one moment, read as true of all of them now.* | auditor | OPEN | |
| **P0-10** | **The live site matches no commit — and it recurred SIX TIMES TODAY**, last at 08:06:46Z. Commits `61bc166` and `a30a1a2` each served **two different bundles**. One commit cannot produce two content hashes unless the build did not come from the commit. | fullstack | OPEN | Seven enforcement gates drafted in `docs/BUILD-PRODUCTION-GROUND.md` §5.3. The load-bearing one is **build from a fresh clone of the commit**, which cannot be bypassed the way a `git status` check can. Blocked on one root edit — see P0-8. |
| **P0-11** | ~~Nobody has ever seen 181 start from cold. It has not rebooted since 5 September — five days *before* the migration that installed this entire stack. `nats-server` is disabled while running; `pm2-root` is inactive while 30 apps run outside it; `fs-module-swap.timer` is transient. If that box reboots for any reason, there is no evidence the platform comes back.~~ — **CLOSED by the owner.** | voip | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-12a** | ~~THE CALL-ROUTING BRAIN HAS NO OFF-BOX COPY. `dialplan_service.py`, `queue_media.py` and `queue_agent_service.py` — the three files that decide how every call on the platform routes — exist only in git repos on 181 itself. No off-box copy confirmed. The `campaign-api` mirror is also behind: the deployed bundle was built 15 Sep, the mirror's last commit is 6 Sep, and `retry_ladder`, `retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`, `preview_timeout_action` and the daily attempt cap all run in production with zero hits in the mirror (control: `max_lines` found in 3 mirror files). Of everything on this board, this is the only permanently unrecoverable failure mode.~~ — **CLOSED by the owner.** | fullstack | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-12** | ~~There is no database backup. `crontab -l` → none. 15 systemd timers, zero backup jobs (control: 2 units match "recording", so the search works). The dumps that exist are 7 days stale, cover 23 of 82 tenants, and sit on the same disk as the database. 82 customers' extensions, DIDs, call records and invoices. Outbound carrier routing is resolved from the DB at call time, so without it nothing dials out.~~ — **CLOSED by the owner.** | fullstack | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-13** | ~~The Wasabi credentials live only on the box they protect against. `media-api/.env` holds the keys to the recordings object store — the only off-box copy of anything operational. If 181 burns, the key to the backup burns with it. 127 `.env` files total need a secret store.~~ — **CLOSED by the owner.** | security | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-14** | ~~The API source does not exist~~ — **FOUND. The premise was wrong.** The backend source is on 215 at `/home/ucaas/UCAAS/mcm-repos/`: **29 service repos, 27 with Bitbucket remotes**, actively maintained. `default-api` has **465 TypeScript files** and a commit dated **18 Sep 2026**. Nobody found it because everyone was looking at GitHub and the deployed path `/var/www/prod/default-api`. The September verdict — *"finding the source code is worth more than any feature on any roadmap"* — is **answered**. | fullstack | **CONFIRMED (exists)** | `writeSelfProfile` found in `src/controllers/ProfileSelfController.ts`; invented-marker control returned 0. Per-repo `git remote -v` and last-commit dates. |
| **P0-15** | **Do NOT push the `/opt` repos as a backup yet.** Four of the six have **committed their `.env` files** and `fs-xml-api` has no `.gitignore`. Pushing them would publish live credentials. Scrub first. Also `/etc/kamailio/privkey.pem` is a **world-readable TLS private key** — it should be re-issued, not restored. Six `/opt` services sit in git repos with 1 commit and 0 remotes: they look versioned and are backed up nowhere. | security | OPEN | |
| **P0-16** | **Half retracted after retest.** The `campaign-api` claim does NOT survive: the agent-day/workforce source **is** in the repo (24/83/61/3/2 hits across its 18 refs, invented-marker control 0). The original zero came from searching the working tree, which sits on a 6 Sep branch. campaign-api needs a **push, not a recovery**. The `default-api` half **holds firmly** (2 files live, 0 across 24 refs, control found both sides, process newer than the patched files). **Newly found and genuinely unrecoverable: three patch modules are dist-only with zero TypeScript anywhere — 20 files.** | fullstack | OPEN — narrowed |  |
| **P0-17** | **Far bigger than 272 uncommitted files. 154 COMMITS exist on one disk only.** 39 branches are unpushed and **154 commits are reachable from no remote ref** — campaign-api 83, default-api 62, tenant-api 6, esl-manager 2, fs-xml-api 1. **`campaign-api`'s `origin/main` is still 31 August.** The uncommitted files were the smaller half of this problem. | fullstack | OPEN — needs the builders | Nothing was touched; `mcm-repos` re-counted at exactly 272 uncommitted after the audit. Per-repo owner recommendations in `docs/BUILD-PRODUCTION-GROUND.md` §3. **The builders must push before any P0-16 step.** |
| **P0-18** | **`unified3-ai-service` has NO REMOTE.** 27 .ts files, git initialised, never pushed anywhere. It exists on exactly one disk. | fullstack | OPEN | **Nothing is uncommitted** (`git status --porcelain -uall` empty; 1 commit `91e8c64`, 36 tracked files, 28 `.ts`; `.env` gitignored, no secret committed). **No remote exists to push to**, three-way tested from 215: control `mycountry/default-api` returns a SHA, the test returns the *same message as an invented repo name*. Nothing was pushed and no remote invented — options A–D for the owner in `docs/BUILD-PRODUCTION-GROUND.md` §2. **Bigger than this row:** the same survey found **154 commits across six repos reachable from no remote ref** (campaign-api 83, default-api 62, tenant-api 6, esl-manager 2, fs-xml-api 1) — see P0-17. Also `directory-manager`'s remote is **gone** from Bitbucket, but it is a byte-identical duplicate of `fs-directory-manager` (same SHA `5f5294d`), so nothing is at risk there. |
| **P0-19** | **🔴 An internal bearer token is written in plaintext to the FreeSWITCH log, thousands of times.** Found in passing during the production-ground work; the value was deliberately not reproduced anywhere. Passed to Security, not fixed. | security | OPEN | |
| **P0-20** | `/run/lock` is `1777`. The new deploy lock therefore needs — and now has — a symlink guard. Noted so nobody removes it as redundant. | fullstack | WORKING | |
| **P0-21** | **Two deploy scripts in this repo have OPPOSITE defaults.** `apply-logout-privilege-gate.sh` defaults to `--check`, a dry run that writes nothing. `apply-ring-strategy-rotation.sh` **applies and restarts on its first invocation**. The lead hit this on 19 Sep: invoked the second expecting a dry run and deployed to the live call path. No harm — the backup was written in the same operation and calls kept flowing — but the next person may be less lucky. **Every deploy script in this repo should default to doing nothing.** | fullstack | OPEN | `docs/RELEASE-LOG.md` |
| **CC-1** | **Occupancy — THREE layers deep, not one, and the root cause is worse than the symptom.** (1) **`cdr-ingest` throws the queue agent away**: `merge_fields()` ends with `extension = user["caller_id_number"]`, clobbering the value `queue_fields()` correctly derived — so **141 of 178 answered queue calls since 1 Sep (11,519 of 14,679 seconds) are filed against the CALLER'S number, not the agent's.** Adding `call_history` to agent-day without this credits queue talk time to nobody. (2) **`billsec` is not talk time on a queue call** — the queue answers instantly for hold music; 16,387s of queue billsec contains 2,837s of hold. One real call: billsec 17, waitsec 14, **talk 3**. Shipping without this would have made the number ~17% too high. (3) `agent_day_rollups` caches closed days, so without clearing it the deploy looks like it did nothing. | fullstack | CLAIMED | **The defect, measured live on real people, 18 Sep:** ext 1000 on duty 6h30m → **0%**; 3640 on duty 4h50m → **0%**; 9717 on duty 1h48m → **0%** — all three with real answered calls. The verification **fails today on exactly those three numbers**, and its negative control (somebody on duty who took nothing) passes in both states. The cdr-ingest patch was replayed over the whole live archive: 313 queue pairs, **227 newly attributed correctly, 0 still wrong**; control 3,966 non-queue pairs, **0 changed**. `docs/BUILD-CC1-OCCUPANCY.md` |
| **CC-2** | **Disposition Logs — real, but the lead's stated fix would have BROKEN THE API.** The commented lines are not these routes switched off; they are a ~50-line fossil of the *previous generation of the whole router*. `disposition/list` is commented in that same block and is live thirty lines higher in the new idiom. The controllers the summary lines name are **gone** — `dispositionSummaryGeneral` = 0, `dispositionSingleSummary` = 0, against controls `dispositionList` = 1, `dispositionUpsert` = 1. **Uncommenting them hands Express `undefined` and default-api fails to start.** It is a regression, but the surviving specification is the *screen*, not the comment. | fullstack | CLAIMED | Built as a dist patch instead. `docs/BUILD-CC2-CC3.md`, commit `aace484`. |
| **CC-3** | **Wrap-up codes — real, but "no read route exists anywhere" was wrong.** `POST /api/call-queue/notes/list` is live on 181. It simply cannot answer the question: its Joi validator **requires `phone`**, matches one exact contact number, and has no queue filter, no date match and no aggregate. Extending a proven path made the fix cheaper than inventing one. | fullstack | CLAIMED | 47 module + 15 gateway assertions; the gateway suite **fails 10 with 3 controls passing** against the unpatched tree, so it discriminates. |
| **CC-4** | **Two report rows refuse for reasons that stopped being true** — they decline on "no skills model" and "no WFM schedules". Both now exist and are live. The screens are honest about a limitation that no longer applies. | fullstack | CLAIMED | Fixed 19 Sep, commit `1ff8073`. Both refusals now state the truth — the capability exists, the *report* does not — and the adherence one points at `Reports > Workforce > Adherence`, which was already built two menus away. Four sibling refusals deliberately untouched and unverified. |
| **CC-5** | **CLOSED IN PRODUCTION SINCE 9 SEPTEMBER 2026 — there is nothing to deploy.** The live campaign-api bundle on 181 (`b3638aed`) compiles `RequireAdmin` as `req.user?.role` only; `x-user-role` appears **once** in the whole 1.75 MB bundle, in `Auth.ts` (controls: `RequireAdmin` = 16 present, `zzznotamarker` = 0). Dated by sweeping 68 dist backups: the count drops 2 → 1 between backups at 14:26 and 14:38 on 9 Sep, both bodies decoded and read. **And it was never a bypass:** all three routes using it (`active/list`, `queue/member/state`, **and `queue/callbacks/cancel`**) mount `Auth` first, and `Auth` builds `req.user.role` **from that same header** — dead code, not a latent hole. My 19 Sep "real bypass the day the port is exposed" was wrong. Port 3008 still unreachable (3008 BLOCKED 8,005 ms vs control 443 CONNECTED 162 ms, from 215; nginx `:3008` = 0, control `:3000` = 4). | security | **OPEN — hygiene only, as a REGRESSION risk** | The **source** on 215 (`feat/outbound-dialer`) still carries the fallback, so a rebuild would put it back — and that tree has 24 uncommitted files of another builder's work, so it must not be rebuilt. Delivered: a dist patcher that reports **NOT NEEDED** today, and a **regression guard** to run after any campaign-api deploy — run live 20 Sep, **8 passed / 0 failed / 2 skipped** (the two skips are stated as not-passes). `backend-patches/campaign-api/`; corrected source twin in `docs/security-fixes-20260920/`. **No deploy needed or requested.** |
| **CC-6** | ✅ **Settled: agent states are REAL.** The commit *"the status is a connection, not a sign-in"* renamed **one of two columns** and has been misread ever since. Live Status is a socket indicator; **Duty** — on duty / on break with a reason / off duty — is a separate, real axis the ACD acts on. On 181, `/opt/queue-agent-service/queue_agent_service.py`: `BREAK_STATUSES` (434) is read by `duty_state` (1011), which `is_ringable` (1050) requires to be AVAILABLE. A person on break is not offered calls; a duty change mid-call is parked as `pending_duty` and applied at call end (2976–3005). **Occupancy and break reports are not built on nothing — the denominator is sound.** | — | WORKING | Confirmed by reading the running code on 181 |
| **CC-7** | ✅ **Also confirmed working, previously doubted:** the four dialler timers are real settings and the hard-coded 30-second waits are **gone** (control: the deliberate UI-settle constants are still found by the same grep); listen / whisper / barge / takeover works end to end through a running `esl-manager` (pid newer than its file); **coaching is a real page, not a stub**, and its recording rule is read by the live dialplan. | — | WORKING | |
| **CC-8** | **🥇 Ring group ring strategy — 3 of the 5 options do nothing.** `department_bridge_target()` collapses five choices into two: `ring_all` → simultaneous, **everything else** → sequential in a fixed order. **Round robin never rotates.** Longest-idle and least-occupied have no input at all. Silent, on every group, on every call — and it produces the *opposite* of the stated intent. | voip | **DEPLOYED 09:38** | Live on 181, `5a6c7e4f06c8` → `d110cea85466`. **Not CONFIRMED** — needs the four-call test with its Linear control. See `docs/RELEASE-LOG.md`. |
| **CC-8b** | **Ring groups cannot honour "longest idle" (or "least occupied") — there is no idle or occupancy figure on that path.** The agent picker on `127.0.0.1:9006` has all five orderings implemented and live, but for **call queues only** (`queue_agent_service.py:1134–1145`). 2 groups on 181 are set to `longest_idle` and ring in the saved order. | voip | NOT WORKING | Size **M**: a roster loader reading `ring_groups.members`, an endpoint returning an order without the queue bookkeeping, and the dialplan calling it with a timeout that fails back to today's order. **Deliberately not half-built** — a call-path HTTP dependency with no fallback is worse than a mislabelled dropdown. The option is labelled "not in effect" on screen until it lands. `docs/BUILD-SWITCH-FIXES.md` §1. |
| **CC-9** | ⚠️ **ROW CORRECTED 19 Sep — "never read" was wrong. The routing WORKS; nothing ever RELEASES it.** `route_number` really is absent from campaign-api, but campaign-api is not the writer: the browser is (`inbound-routing.ts` → `routeNumberToCampaign`, called at `add-edit-campaign/index.tsx:222`), and the dialplan already honours a QUEUE rule on a number. On 181, `mycountrymobile_db.did_numbers`: **7 of 69 numbers carry `campaign_routed: true` today**, written 16–18 Sep. The ring strategy works too — it rides `settings.ring_strategy` onto the campaign queue and is read by `queue_media.py:413`. **The real defect:** nothing puts a number back. 4 of the 7 belong to PAUSE campaigns; **`+16313091186` points at a queue that no longer exists** and its callers are answered, held and hung up on; `+12244511273`'s saved "previous" rule is itself another campaign's capture. | voip | NOT WORKING | **Patch written, not applied:** `backend-patches/fs-xml-api/patch_campaign_number_release.py` — decided per call, so "while it runs" is literally true and no stop hook can be missed. Evidence, test call and control: `docs/BUILD-SWITCH-FIXES.md` §2. Down from **M** to **S**. |
| **CC-9b** | **🔴 LIVE CUSTOMER IMPACT, RIGHT NOW.** `+16313091186` points at a **queue that no longer exists** — callers are answered, held, and hung up on. Cause: campaign Inbound capture has no **release**; nothing puts a number back when a campaign ends. One number's saved "previous" rule is actually another campaign's capture, so the trail is already tangled. **7 of 69 numbers on 181 are campaign-routed today.** | voip | OPEN | **Needs the owner to set that number's routing on the Numbers screen — independently of any patch, and sooner.** `docs/BUILD-SWITCH-FIXES.md` |
| **CC-10** | **"Hold callers when no one is on duty" does nothing** — its only consumers feed `mod_callcenter`, which **is not loaded** (`module_exists` → false). Every queue behaves as "hold = on" in both switch positions. | voip | OPEN — patch written | Decision taken: **ship as-is**, no Mongo backfill. 35 queues will change to what their admin already chose. Patch prepared, not applied. |
| **CC-11** | ~~Wrap-up: 3 of 5 options identical, a 4th can never fire~~ — **the skip half is FIXED.** `endWrapup` cleared the browser session and told nobody, so the picker held the agent until the queue timer expired — which is why "Optional" behaved as the plain timer. It now calls `makeCallQueueAvailable`, but only where `maySkipWrapup` permits, which is OPTIONAL alone. An unreadable rule answers **false**, deliberately breaking this file's safe-direction convention: delivering a caller to someone still writing their last note is worse than an inert button. | fullstack | CLAIMED | Skip half fixed and committed (`24d0b23`). `AGENT_REQUESTED` still unfireable — blocked, its caller belongs in campaign-api and a route added as a bundle patch would vanish at the next real build. |
| **CC-12** | ~~Skills routing may use stale ratings — the write was not found~~ — **WRONG. The write exists end to end.** | fullstack | WORKING | `docs/RECHECK-2026-09-19.md` |
| **CC-13** | **🔴 Two silent data losses found while building CC-3.** **(a) FIXED, not deployed.** The disposition subschema declares `fullName`/`user_uuid` while every client sends `name`/`uuid`, so **who chose a wrap-up code was dropped on write** — only the extension survived. Re-derived from scratch 20 Sep: the deployed browser chunk on the public site, the live schema on 181 (md5 `b3638aed`), and mongoose **8.24.3 as loaded by the running process**, each with a control. **The brief's two options were both wrong:** the live Joi validator `notesDispositionSaveValidation` requires `name`/`uuid` and rejects unknown keys, so changing the browser 422s every save (proved on 181's joi 17.13.4, two controls); renaming the schema breaks the live `fullName` reader in the Script Answers report. Fixed instead at the **single writer** in campaign-api, which maps wire names onto storage names — every client fixed at once, nothing renamed, no frontend release. **(b) wrap-up durations: out of scope, sized, still CC-16's.** | fullstack | **CLAIMED (a) / OPEN (b)** | `docs/BUILD-CC13-DISPOSITION-NAME.md`; `backend-patches/campaign-api/disposition-agent-name/` — marker `mcm:disposition-agent-name:v1`, 26 tests incl. a before/after control, second run ALREADY APPLIED md5 unchanged, rollback proven bit-for-bit to `b3638aed`. **NOT DEPLOYED.** Exact count of affected rows not measured: Mongo credentials were refused by policy, so the ceiling is CC-16's measured 308 docs / 62 tenants and `count-affected.mongo.js` is left for whoever has access. |
| **CC-14** | **A third dead report, same cause.** `call-script/answers-report` is **live in campaign-api** (16 hits) with **no gateway line** — control: `call-script/list|detail|upsert|delete` all found. Performance › Reports › Script Answers is dead for the identical reason as Disposition Logs. **One line.** It also points at a class problem: the gateway is a hand-maintained list that campaign-api has outgrown, and somebody should diff the two route tables once. | fullstack | OPEN | |
| **CC-15** | ~~campaign-api at 100% CPU with 260 restarts~~ — **not real.** Measured 6.4% CPU, and **0 unstable restarts** against 260 total with 3.8 days uptime: deploy churn, not crash-looping. `default-api` likewise 169 restarts, 0 unstable. | — | WORKING | Checked directly rather than taken from a snapshot reading. |
| **CC-16** | **Wrap-up time is not recorded anywhere on the platform.** Four candidate stores checked, each with a control: `agent_status_history` carries exactly three statuses (Available 529 / Logged Out 432 / On Break 203 — the aggregation sees all three, so a missing wrap state is real); the picker *derives* `WRAPPING_UP` live and never writes it; `call_history.wrap_up_start_time` set on **0 of 14,867** rows; `call_notes_with_dispositions.wrap_up_start_time` set on **0 of 308** docs across 62 tenants. So wrap-up stays 0 and its stated reason is corrected rather than papered over. Recording it is a separate item **and a write on the call path.** | voip + fullstack | OPEN | Phase 2 candidate |
| **CC-17** | **`tenant-api /report/agents` is blind to queue calls for the identical root cause.** It already reads `call_history` and already fills *Time on calls* on the same screen — so the data path was proven before CC-1 started. The cdr-ingest fix repairs it too, but **that has not been retested and is not claimed.** | fullstack | OPEN | |

### P0-3 branch triage

| Branch | Last commit | Ahead | Likely area |
|---|---|---|---|
| `claude/queue-campaign-errors-da8d81` | 2026-09-05 | 5 | Queues + campaigns — 13 days stale, highest merge risk |
| `claude/genesys-sla-config-analysis-9a8529` | 2026-09-09 | 2 (origin 1) | Research; may be docs-only |
| `claude/sip-trace-analysis-5a27e2` | 2026-09-11 | 1 | VoIP research |
| `claude/practical-poitras-52091d` | 2026-09-15 | 1 | Unknown — inspect |
| `claude/dialpad-signup-flow-8e4feb` | 2026-09-18 | 13 (origin 9) | Signup — diverged, see P0-4 |
| `claude/captcha-numbers-deploy` | 2026-09-18 | 1 | Local only, no origin |
| `claude/remove-credit-cards-unified-b9f591` | 2026-09-18 | 3 | Local only, billing |
| `claude/plans-pricing-sync-35fa25` | 2026-09-18 | 4 | Billing/plans |

---

## PHASE 1 — Bank the inert controls

Per the owner's goal: **existing customers get more working features.** Every row
here is a control that is already drawn, already saves, already loads — and that
nothing acts on. The build cost is spent; the value is not banked.

Ordered by what the 71 existing companies would notice.

| # | Area | What is inert | Owner | State |
|---|---|---|---|---|
| **P1-1** | ~~Call queues: 8 settings dropped before the request is sent~~ — **WRONG, and now disproven.** Queue callback with return call, place-in-line, expected wait, repeating delay message, max waiting callers, **all 7 ring strategies**, skills routing (required skills, min stars, ANY/ALL, per-row relaxing, weighting, queue priority), tiered ringing, last-agent routing, service level and hours/holidays are **all live and proven**. The settings are built into the payload with a carry-through loop. | 8 settings dropped before the request is even sent: callback, place in line, expected wait, repeating greeting, wrap-up rule, last-agent routing, service level, tiered ringing | WORKING | `docs/CC-AUDIT-INBOUND-OUTBOUND.md`. Prior audits read the **Go `fs-xml-api` repo, which is dead code** — `fs-xml-api.service` on 181 runs `/opt/fs-xml-api-1.2.5/dialplan_service.py`. The frontend now **under-claims**: `queue-settings/index.tsx:67` tells admins mandatory wrap-up "is not built yet" when it is built and live. |
| **P1-2** | ~~Away dates: `closed_hour_action` appears zero times in the live dialplan~~ — **WRONG. It was a naming false negative.** The Go struct renames it `AfterHourAction`, and it appears **7×** in the live Python generator. Hours, holidays and closed-hour action are live. | `closed_hour_action` appears **zero times** in the live dialplan. Only closed-hours check is company-wide at line 1609. An away person's calls divert nowhere. Screen is honestly labelled today. | WORKING | The classic absence-without-a-control failure, and it sat on this board for weeks driving a build plan for something already built. |
| **P1-3** | ~~Company rules the switch does not read~~ — **WRONG. All nine settings an admin can see ARE read**, each with a named file and line. | Several settings the switch does not read | WORKING | `docs/RECHECK-2026-09-19.md` |
| **P1-4** | Admin scope | Scoping an administrator to one location — saved, never enforced | security | OPEN |
| **P1-5** | ~~Calling country list stops no call~~ — **WRONG, and this is the strongest correction on the board.** `international_refusal()` is enforced on the outbound path at `dialplan_service.py:4197`, before a carrier is picked. The earlier audit stood at line 1455, read this very lookup, and dismissed it as unrelated. | "no call is stopped by it yet" | **LIVE VERIFIED** | `journalctl -u fs-xml-api` on 181 shows **47 real calls refused in 14 days** on a real tenant — *"this person is not allowed to call other countries"* — against a 19,492-line control. The switch has been hanging up calls for days while the board said the feature did nothing. |
| **P1-6** | ~~MFA, IP allowlist and SAML SSO written to a JSON blob nothing reads; only idle sign-out is active~~ — **CLOSE TO INVERTED.** IP allowlist is enforced on every request (`AuthMiddleware.js:167-187`, 403 + session destroyed, platform flag `true` in the live `.env`). SAML SSO is live and answering over HTTPS (200 with a body, against two 404 controls). MFA is enforced — **733 `[MFA_REQUIRED]` and 1,080 `[MFA_OPTIN]` lines in the running process's own log.** And idle sign-out, the one control this row called the only live one, is **also** enforced server-side (401, session deleted) while the screen still badges it app-only. | MFA, IP allowlist, SAML SSO written to a JSON blob nothing reads. Idle sign-out is the only live one. | PARTLY WORKING | Real gaps are small: `mfa.required` has a correct reader (`lib/companySection.js:62-79`) that **nothing calls** — XS, but **needs an owner decision, because wiring it would let a company turn MFA off**; SAML single logout stored and unread (S); two stale badges (XS each). |
| **P1-7** | **Profile fields — the only genuine survivor of the re-check, and worse than this row said.** `company_profile_fields` returns 0 across every live API bundle (control: `company_security` = 10 files, invented marker = 0). But the **definition screen itself is orphaned** — no router import, no section-menu row, absent from today's build. Control: `company-security` has all three. **An admin cannot reach it even by typing the URL.** | "don't appear on anyone's profile yet" | CLAIMED | Built 19 Sep, commits `6035c54` and `dab9da1`. The orphaned screen is routed and in the menu; the values now render and save on a person under People › Profile fields. 32 assertions on the payload builder, five of which exist only to prove a save does not delete somebody else's greetings, forwarding, holidays or closed-hour action. Admin-only per the owner. |
| **P1-8** | Billing allowances | SMS/MMS/AI allowance counting — partly landed via `plans-billing` fixes 1–3. Needs an audit pass to separate what is real from what is still a label. | ai + fullstack | OPEN |
| **P1-9** | **Recording: a person's own choice is thrown away — the owner's reported bug.** `dialplan_service.py:3360-3368` on 181 returns the company-wide answer *before* it ever reads the person's `settings.recording`, whenever the office has no policy row — which is every office, because the office layer has never been written. Owner reported it directly: recording switched on for a person, call placed, not recorded. | Person-level recording choice discarded | **DEPLOYED 20 Sep 06:10 — not yet LIVE VERIFIED** | Branch `fix/policy-gate-person-fallback`, commit `57c4be8`. One edit: the gate now also requires the person node to be absent, so a person who saved nothing is byte-identical and a person who saved something is honoured. **Exposure: 21 people across 8 tenants** whose opt-out is discarded (not the 24/2 first claimed — 13 more are under a company rule that is `apply+locked`, where the override is legitimate). 13 tests, 4 changed on purpose, 9 byte-identical, 0 failures. `docs/AUDIT-POLICY-GATE-2026-09-20.md`. Deployed to 181 on the owner's explicit approval, 20 Sep 06:10 UTC: `f99be0d0…` → `390acb43…`, pid 2919376 → 3104258, **process started 128s after the file was written**, `NRestarts=0`, traffic flowing within 2s. Release log carries the full six-check record and the undo. **Still owed: a real call.** The baseline for it is recorded — `"recording policy resolved"` appears **0** times in 14 days against a **130,079** control, so the first appearance proves it ran. |
| **P1-11** | **The call screen's Recording badge cannot tell the truth, and it is why the owner believed the fix had failed.** Two faults, one under the other. (a) `console/stage-column.tsx:208` shows `session?.isRecording ? 'On' : 'Off'` — that flag is **local browser state**, initialised `false` in `dialpad-context.tsx:2065/2119` and only set by the manual Record button. For automatic recording it is **always** "Off", whatever the switch does. Control: the older `dialpad-connected-screen.tsx:266` gets it right — `automaticRecordingEnabled \|\| isRecording` — so the new console dropped half the logic. (b) Worse, that "correct" control is itself wrong: `:240` derives `shouldActivateRecording` from `user.settings.recording.automatic.enabled` **alone** and never reads the company rule — the exact mistake the switch made until P1-9 was deployed this morning. | Recording badge always Off for automatic recording | OPEN | Live proof, 20 Sep: company rule `apply+locked+enabled`, switch resolved `mode:"all"` and FreeSWITCH assigned a recording filename — while the screen said **Off** on the same call. The owner reported "still off" from the badge. **The real fix is to ask the server for the resolved policy rather than recomputing it in the browser, and no endpoint returns that today.** Matching the reference product means the screen states what will actually happen to the call. |
| **P1-10** | **Office Policy: a whole screen nothing has ever used.** Built, deployed and reachable at `locations/:locationId/policies`, covering all six policy settings. **Never saved once across 82 tenants and 98 locations.** The layer beneath it is dead, which is also the root cause of P1-9. | Entire office policy layer inert | OPEN | Found while building P1-9. Not fixed by that patch — P1-9 deliberately narrows the gate rather than reviving the office level, because reviving it is a much larger change. Needs its own scoping. |

**Rule for Phase 1:** a row leaves HONEST only when the Auditor confirms the
behaviour. The UI Engineer removes the on-screen label in a *separate* change,
*after* that confirmation — never in the same commit as the fix.

---

## CORRECTION — the location save fix IS deployed. I said it was not.

**Raised by Codex's independent branch review, 20 Sep. Codex is right.**

I told the owner: *"The fix for that bug was written on 18 September. It has
never been deployed."* **Both halves are wrong.**

Settled from the live bytes on 181, not from either report:

| Check | Result |
|---|---|
| `SitePolicyService.js` written | **18 Sep 13:27:31** |
| `default-api` process began | **20 Sep 07:46:19** — nearly two days LATER |
| The fix at line 218 | **present**: `occurredAt.slice(0, 23).replace("T", " ")` |
| Its own comment | *"MySQL DATETIME does not accept the ISO `T`/`Z` form in strict mode"* |
| Line 244 binds | `occurredAtSql`, the corrected form — not the raw ISO string |
| Control | invented marker → 0 |

So the fix is on disk **and** in the running process. **The correct statement is
"deployed but never exercised"** — no location policy has been saved since, which
is a completely different claim from "never deployed".

**How I got it wrong.** The builder wrote *"landed 18 Sep 13:27 and has never been
run."* "Never been run" meant *nobody has saved a policy since*. I read it as
*never deployed* and told the owner so without checking the live bytes — the exact
failure this project has a rule against. A builder's phrasing is not evidence;
the running system is.

**What this changes:** the three failed saves were **before** the fix. Whether the
save works **today** is now untested rather than known-broken, and testing it is
one save on a throwaway tenant. It does not change Break 1 (a location's hours can
never close a call, because the timezone cannot reach the switch) or Break 2 (the
first office row silently stops recording for 8 tenants) — both stand.

---

## CORRECTION — the settings blob has FOURTEEN keys, not six. My briefs said six.

Caught by lane S and confirmed. I had told several lanes the person's `settings`
blob holds six keys, and used that figure to size the blast radius of a careless
full-record write. It is wrong, and **the eight I omitted are the dangerous ones.**

Measured across all 4,166 records with a settings blob on 181:

| Key | Rows | | Key | Rows |
|---|---:|---|---|---:|
| `role` | 4165 | | `ai_call_monitoring` | 50 |
| `group` | 4165 | | `transcription` | 45 |
| `recording` | 4165 | | **`international_calling`** | **11** |
| `voicemail_pin` | 4165 | | `away` | 1 |
| `display_number` | 4165 | | `ringtone` | 1 |
| `operational_hours` | 4165 | | `vm_setting` | 1 |
| | | | `profile_fields` | 1 |
| | | | `scim_external_id` | 1 |

**Why the rare keys matter MORE, not less.** A key on 4,165 records is noticed the
day it vanishes. A key on **one** record vanishes in silence. And
**`international_calling` is the only per-person key the switch actually reads** —
erasing it changes who may call abroad, on a real call path, for 11 real people.

**Consequence: do not allowlist.** A full-record write must carry back every key
it did not set, not a named list. Lane S reached this independently and
allowlisted nothing. Lanes P and T were briefed with the wrong figure and have
been corrected.

### Two further corrections from lane S, measured against the real builders
- **`dnd` IS owned by My Phone** (`dnd: callRules?.doNotDisturb === true`). The key
  that screen must not touch is **`status`** — the presence. Posting it once moved
  agents' queue rows to **On Break**.
- **The stale save is real and closed nowhere.** Every screen builder starts from
  the record as it was minutes ago, so Save writes that stale copy over whatever
  changed since. **Nothing is deleted, so no erasure guard fires** — the
  protections built this weekend would not catch it. `rebaseOwnedKeys` is built and
  tested on `build/lane-s-build-and-isolation-20260920` and **no screen re-reads
  before sending**, so nothing uses it yet. OPEN.

---

## ⚠️ WITHDRAWN — "admin scope has no persistence anywhere" was MY error

**I was wrong. Lane R was right. This is a correction of my own correction, and
the third time today a well-formed search aimed at the wrong shape has caught me.**

**What I did wrong.** I searched for `$.location_uuids` at the **top level** of
`users.settings`. The documented path is **nested**: `adminScope.js`'s own header
says `users.settings.admin_scope = { level, location_uuids, group_uuids }`. My
query looked one level too shallow, returned 0, and I read that as "no storage
exists". I then wrote a correction claiming P1-4 understated the problem and that
lane R's conclusion inverted. **Both of those claims were mine and both are
withdrawn.**

**The correct measurement**, at the right path with working controls:

| Query | Result |
|---|---|
| `settings.admin_scope` | **0** users |
| `settings.admin_scope.level` | **0** |
| `settings.admin_scope.location_uuids` | **0** |
| **positive control** `settings.recording` | **4,165** |
| **negative control** `settings.zzz_invented` | 0 |
| files in `default-api/dist` mentioning `admin_scope` | **4** |

**So the storage location is defined, the code reads and writes it, and not one
of 4,166 users has a scope set.** That is lane R's original finding, stated
correctly.

**Consequences, restored:**
- **Lane R's conclusion stands:** `queue_uuids` needs **no DDL and no backfill** —
  it is a key in an existing JSON column, and there is nothing to migrate.
- **P1-4 stands as written**: scoping is *saved-capable, never used, never
  enforced*. My "not saved either" was wrong.

**Why this keeps happening, recorded as a rule rather than an apology.** Three
times today: a top-level JSON path where the key was nested; `did_numbers.settings`
where the routing lives in `forward_call_actions`; and a `COUNT(*)` on a column
that does not exist returning **blank**, which is an error and not a zero. In all
three the *query form* was fine and the *shape* was wrong. **A control must share
the shape of the thing whose absence is claimed — same column, same nesting depth,
same table — and a blank is never a zero.**

---

## SUPERSEDED — the original text of that correction follows, for the record



Found while verifying a lane's claim for the final register. It corrects **two**
statements, in opposite directions, and it changes the size of the work.

**The measurement**, all on 181 with controls:

| Where I looked | Result |
|---|---|
| `admin_scope` as a column on `users` | **0** (control: `settings` → 1) |
| `admin_scope` as a column in **any** database | **none** |
| `admin_scope` as a **table** | **none** |
| `location_uuids` / `group_uuids` / `site_uuids` as a column anywhere | **none** |
| Inside `users.settings` JSON | **0** (control: `settings.recording` → 4,165) |
| Inside `custom_roles.permission` | **0** (control: 16 rows exist) |
| Any column named `%scope%` or `%_uuids` | **none** |
| All **seven** JSON/text columns on `users` | **none** (control: the same LIKE finds `recording` in 4,165) |

`adminScope.js` reads the lists off `source` — the **request** — and the
"both are written back" in its own comment refers to `withSiteAlias` writing both
*names* into the same in-memory object, not to any database.

**So an administrator's scope is computed from what the request carries and is
never stored.**

### What this corrects

**1. Board row P1-4 says "Scoping an administrator to one location — saved, never
enforced." It is NOT saved either.** It is neither saved nor enforced. The row
understated it.

**2. Lane R concluded `queue_uuids` "needs no DDL and no backfill — a code change
only."** That rested on `admin_scope` being empty on all 4,185 users. The stronger
truth inverts the conclusion: **there is nothing to add a field to.** A scope
store has to exist before `queue_uuids` can live in it.

**My own first query was wrong in a way worth recording**: `SELECT COUNT(*) …
WHERE admin_scope IS NOT NULL` returned **empty, not 0**, because the column does
not exist. Empty is an error, not a finding — and the negative control returned
empty too, so the pair proved nothing until I checked whether the column existed
at all. A zero and a blank are different answers.

### Consequence for the programme
Persisting administrator scope is a **prerequisite** for Regional Admin, Contact
Center Admin scoping, and the owner's requirement that *"all lists, searches,
reports and exports respect the administrator's scope."* It is a schema change
plus a write path plus a read path — not a field added to an existing store.
**Owner decision on sizing; recorded here rather than assumed away.**

---

## CONFIRMED — the corrected documentation, commit `1055810`, 20 Sep 2026

**The first CONFIRMED on this project.** Marked by an independent auditor, not by
the builder, from the exact commit — which is what the word requires.

Verified: five commits above `main`; only `docs/PLATFORM-MAP.md` and
`docs/PROGRAM-BOARD.md` changed; no force-push or rewritten history; no
formatting errors; the contact-center structure described correctly; all six
authorization areas listed; Main Line still PARTIAL; deployment and destructive
testing still paused.

**READ THE SCOPE LIMIT.** In the auditor's words: *"This confirms the corrected
documentation — not every technical claim elsewhere on the board."*

So: the **document** is confirmed. The **findings it records** are not. Every row
elsewhere on this board remains at whatever status it carries — mostly CLAIMED or
TESTED — until each is independently reviewed from its own exact commit. Do not
cite this confirmation as evidence for any technical claim.

---

## PROPOSED TEST — the recording fix, awaiting owner authorization

**Not yet authorized. Do not run this without the owner's explicit approval**, per
the standing rule that a production-like call needs separate sign-off.

**Why it is still owed.** P1-9 is **DEPLOYED and executing** — its log line went
from **0 occurrences in 14 days** to **5**. But all five resolved
`source: company, locked_by: company`, so every one was decided by the company
lock. **No call has yet shown a person's own preference deciding the outcome**,
which is the specific thing the fix was built for. Across all 83 tenant databases
there has been exactly **one** answered call since the fix went live, and it fell
under an "off" policy.

### The proposed test

| | |
|---|---|
| **Account** | The owner's own tenant `mcm_1788249250757`, user `97f6ac8b-…` (extension 1000). Their own account, their own 2-person company — no third party involved |
| **Precondition 1** | Company recording rule set to **`apply: true, locked: FALSE`**. Today it is `locked: true`, which is why the company keeps deciding |
| **Precondition 2** | The person's own recording set to **ON**. Today it is `enabled: false` — the untouched factory default that **4,162 of 4,164** people carry |
| **The call** | One outbound call, **answered**, with about **20 seconds** of speech. Prior test calls ran 1–5 seconds and were cancelled while ringing; the four known-good recordings on this tenant show recording length running roughly 13 seconds behind talk time, so a short call captures nothing |
| **Expected log line** | `recording policy resolved … "source": "user", … "mode": "all"` — **`source: user`, not `source: company`.** That single word is the whole proof |
| **Expected result** | A recording row with a non-zero `recording_duration`, and audio that plays back |
| **Control** | The four existing recordings on this tenant from 18 Sep, with durations 3–6s against talk times 16–19s |
| **Negative control** | Set the person's recording OFF, keep the company unlocked, call again — expect `mode: "off"` and **no** recording file |

### Additions required before approval (all five now included)

**1. Exact before-values, and why they must be RE-CAPTURED at run time.**

Current values, read 10:4x UTC 20 Sep:

```
company  mcm_1788249250757.company_settings section='recording'
  {"apply": true, "locked": true, "override": true,
   "automatic": {"label":"All","value":"all","enabled":true, ...},
   "on_demand": {"enabled": false, ...}}

person   mycountrymobile_db.users 97f6ac8b-ea68-4bd6-84d3-2daf630bef75
  {"automatic": {"label":"All","value":"all","enabled":false, ...},
   "on_demand": {"enabled": false, ...}}
```

**The existing backup at `/root/recording-backup-20260920-062516/` is STALE and
MUST NOT be used to restore.** It holds `apply:false, locked:false,
override:false`; the live rule is now `apply:true, locked:true, override:true` —
the owner changed it after that backup was taken. Restoring from it would have
silently left the company in a different state from where it started. This is
exactly why before-values are re-captured at run time and never assumed.

So step 1 of the test is: capture both values fresh into
`/root/recording-test-<UTC timestamp>/`, print them, and build the restoration
statements **from that capture**, not from any earlier file or from this document.

**2. Policy cache — wait at least 60 seconds after each settings change.**
`CALLING_RULES_CACHE_SECONDS = 60` (`dialplan_service.py:1656`), and nine caches
key off it, including `_effective_recording_cache` and `_user_policy_cache`. A
call placed sooner can resolve against the **previous** values and produce a
result that looks like a failure but is a stale cache. **Wait 75 seconds** and
record the wall-clock time of both the change and the call.

**3. One call UUID linking log, CDR and recording file.** Capture the channel
UUID and assert the same identifier appears in all three places, so the evidence
is about one call and not three coincidences:

| Where | Field |
|---|---|
| Journal | `Channel-Call-UUID` / `Unique-ID` on the dialplan request |
| CDR | `call_history.xml_cdr_uuid` (and `bridge_uuid` for the b-leg) |
| Recording | `call_history.recording_file`, and the object actually retrievable |

A `recording policy resolved` line with no matching CDR row proves the resolver
ran, **not** that this call was recorded.

**4. Restoration proof, as an assertion and not a claim.** After the test,
re-read both values and assert **byte-equality against the run-time capture**,
printing both. The test is not complete until that assertion passes. If it fails,
say so loudly rather than retrying — a half-restored live setting is worse than
an unrun test. Also re-assert that **nothing else on either record changed**: the
person row carries greetings, forwarding, holidays and closed-hour action, and
this platform has already erased a voicemail greeting through a careless
full-record write.

**5. The negative-control call needs its OWN separate approval.** It is a second
real call through a real carrier and a second live settings change. It is **not**
covered by approving the first. Propose it separately, after the first has run and
been read.

**6. Hash the COMPLETE affected records, not the recording fields.** Capture
canonical JSON (`sort_keys=True, separators=(',',':')`) and its SHA-256 for the
**whole** record on both sides, before and after.

This is not pedantry — the person's `settings` blob holds **six keys** and
recording is one of them:

```
role · group · recording · voicemail_pin · display_number · operational_hours
```

A hash covering only `recording` would not notice a destroyed **voicemail PIN**,
or the holiday schedule and closed-hour action sitting beside it. The `users`
table has **42 columns**, of which `site_uuid`, `caller_id`, `profile`,
`settings`, `greetings` and `call_forwarding` all carry data a careless
full-record write can erase — and this platform has already erased a voicemail
greeting exactly that way. The `company_settings` row likewise carries
`version`, `updated_by`, `updated_by_name` and `updated_at` alongside `settings`.

Reference hashes at the time of writing, for shape only — **re-compute at run
time, never compare against these**:

```
company 'recording' section   sha256[:16]  99be6866fe61d734
person WHOLE settings blob    sha256[:16]  c4cb63c5291ea291
```

**7. Restoration runs in a guaranteed cleanup step, and still fails loudly.**
Put the restore in a `trap ... EXIT` (or equivalent) so it runs on **every** exit
path — success, assertion failure, error, or interrupt. A test that aborts
half-way must still put the live settings back.

The two requirements do not conflict and both must hold:

- **Guaranteed:** the restore is attempted unconditionally, on every exit path.
- **Loud:** if the restore or the byte-equality assertion fails, the script exits
  **non-zero** with the before and after hashes printed side by side and the word
  **NOT RESTORED** in the output. A cleanup trap must never swallow its own
  failure — the usual failure mode of `trap` is that a non-zero inside it
  disappears, and that would turn a broken live setting into a silent pass.

Do not retry a failed restore automatically. Stop, report, and leave it to a
person — a half-restored live setting is worse than an unrun test.

### What approving the positive call would NOT authorize

Stated plainly so approval cannot be read wider than it is: **not** the
negative-control call, **not** any deployment, **not** a service restart, **not**
a database migration, and **not** any unrelated setting change. One call, two
named settings, restored and proven.

### What it would and would not prove

**Would prove:** the person tier is read and decides, which is exactly what P1-9
changed, and moves the row from DEPLOYED to LIVE VERIFIED.

**Would not prove:** the office tier, which has still never executed; the lock
behaviour, which needs its own test; or the badge fix, which is on a branch and
undeployed.

### Approval needed because
It is a **real call through a real carrier to a real number**, and it requires
**changing two settings on a live account** — the company lock and one person's
preference. Both are the owner's own, both are reversible, and the previous
values are recorded in `/root/recording-backup-20260920-062516/` on 181.

---

## THE REFERENCE MODEL GOVERNS — 20 September 2026, researched

**Owner: match Dialpad, "all everything."** The reference product decides every
structural question. Researched from Dialpad's own help documentation, not from
memory. This section **supersedes D-1 below.**

### R-1. Settings cascade: Company -> Office -> User, MOST SPECIFIC WINS

Dialpad's own words: *"A company policy restricting international calls applies
to all offices unless you create an office-level exception, which then applies to
all users in that office unless you create individual exceptions."*

### R-2. DEFAULT, LOCK and REQUIRED VALUE are three different instructions

**This was conflated in an earlier version of this section and is corrected here.**
Treating them as one thing produces a control that does not do what the admin
believes it does.

| Instruction | Means | Does NOT mean |
|---|---|---|
| **Default** | "use this unless an allowed exception exists" | that anyone is prevented from changing it |
| **Lock** | "the person cannot change this" | that any particular value is in force |
| **Required value** | "recording must be ON" | that exceptions are prevented |

**A lock does not assert a value.** It freezes whatever value is in force. An
admin who wants everyone recorded needs **two** instructions: a value set at
company or office level, **and** a lock preventing exceptions. A lock with no
value behind it freezes each person on whatever they already hold — model and
test that case explicitly; it is the one an admin is most likely to be surprised
by.

The reference product's read-only mechanism — *"making unselected settings
read-only to prevent unauthorized changes"* — is the **lock** half only.

### R-2b. Precedence is PER FEATURE. Do not assume one global rule.

The settings cascade is company -> office -> user with the most specific winning.
**But the reference product also allows administrator-assigned user-level
permission policies to override office and company policies, and the rules differ
per feature.** So "company always wins" is not a safe general assumption.

**Establish the rule for each feature you touch, and state in your report which
features you verified against the reference product and which you assumed.** An
assumption presented as a finding is the specific failure mode being watched for
on this project.

### R-3. SEVEN roles. My research said five, then six. Both were wrong.

| Tier | Scope |
|---|---|
| Company Admin | Everything. Creates offices, invites users, billing, licensing. **Only a Company Admin may grant Company Admin** (already enforced in `decideRoleChange`) |
| **Regional Admin** | **Multiple offices, not all** — Dialpad's own *fixed access type*, not merely an office admin with several offices |
| Office Admin | A single office |
| Department Admin | Assigned by a Company or Office Admin; needs permission for Global Department Settings. Attaches to **departments** (ring groups in Unified) |
| **Contact Center Admin** | **Missed in my first research pass and added after independent review.** A distinct role, not a variant. Attaches to **contact centers** (call queues in Unified) |
| Supervisor | Monitoring and analytics, no administration. Also **contact-center** scoped |
| User | Standard access |

**Two of these seven hang off the contact-center side**, which makes the
Departments / Contact Centers split load-bearing rather than incidental.
**My role list has been wrong twice. Treat it as a starting point to verify
against the reference product's own documentation, not as an authority** — where
they disagree, the documentation wins, and say in your report which you checked.

The owner's spec called Regional Admin "simply a Location Admin assigned to
several locations." Dialpad treats it as its own access type. Whether a
multi-location assignment reproduces it is a modelling decision to settle with
evidence, not to assume.

### R-4. Departments and Contact Centers are DIFFERENT, and Supervisor belongs to Contact Centers

Departments suit smaller operations; contact centers add *"call monitoring and
advanced analytics"* as volume grows. **Supervisor is a contact-center role** —
*"Contact Center Admins and Supervisors can monitor agent availability."*

Unified already has both underneath: **ring groups and call queues**. The owner's
spec merged them into "Groups / Departments" with Supervisors. **Split them, and
attach SUPERVISOR to the contact-center side.**

### R-5. Main Line — spec confirmed, and the BUILD IS **PARTIAL**

**STATUS: PARTIAL. Do not read the branch as a finished feature, and do not
deploy it.** Confirmed by independent review, and it matches what the builder
itself reported.

| Built and tested | NOT built |
|---|---|
| Ownership rules, location-then-company resolution, the invariant (a main-line DID has `user_uuid` NULL), the person-removal plan, the migration with its own reverse | **the `main_lines` table** (DDL written, never run) |
| **55 assertions**, every shape a real row from 181, wired into `test:core` | **`/api/main-line/*`** (shape settled, not implemented) |
| | **the deletion guard** in `UserController` |
| | **the screen** |

**A passing helper test does not prove the feature works.** The 55 tests cover the
ownership rules only. Main Line stays PARTIAL until it is connected screen -> API
-> call handling and proven end to end.

**What it did establish, and this part is solid:** deleting a person runs
`DIDNumber.update({user_uuid:null, type:"P", forward_call_actions:null,
settings:null})` at `UserController.js:820`, which nulls the number's **entire**
routing record — hours, holidays, greeting, hold music, voicemail, recording
rules and destination. **35 of 47 live numbers carry a `user_uuid`.** Four of the
five companies that declared a main number declared one belonging to a person,
three of them to their own ADMIN on extension 1000. And `removalRouting.ts`,
written to prevent exactly this, excludes the very numbers it was meant to protect
because it runs after the blanket update has already nulled them.

**Spec confirmed against the reference product**, with two additions to the
owner's original: **split business hours**, and **room phones** (a shared handset
at a reception desk).

**Sources:** help.dialpad.com — admin-permissions-in-dialpad, user-settings-policies,
manage-a-main-line, differences-between-departments-contact-centers.

---

## OWNER DECISIONS — 20 September 2026

Three questions the parity work could not answer. Answered by the owner, recorded
here so no builder re-opens them.

### D-1. ⛔ SUPERSEDED — DO NOT IMPLEMENT

**This section describes a bulk overwrite that was REJECTED. It is kept only as
a record of how the decision moved. Nothing in it is to be built.** The governing
rule is R-1/R-2 above: the person's own exception wins unless locked, and
*default*, *lock* and *required value* are three separate instructions. Lane H
**built the planner on its branch; it is unwired, unmerged and undeployed**, with
its behavioural switch defaulting to `keep`, so a careless caller changes nothing.

#### (historical) "Apply to everyone" means EVERYONE, including people who already chose

**Owner: "apply to everyone."** Today an admin ticking apply-without-lock reaches
only people who never set a preference; anyone who already chose keeps theirs.
That is now wrong.

**There is an implementation fork inside this, and it decides what the feature
is.** Recorded because picking the wrong one produces an inert control, which is
the defect this entire programme exists to remove.

| | What it means | Verdict |
|---|---|---|
| **(a) Read-time** — the company value wins on every read unless locked | The person's own control still saves, and is then ignored. **`apply` becomes indistinguishable from `locked`**, and the personal setting becomes an inert control that lies to the user | **Rejected** |
| **(b) Write-time push** — ticking apply writes the value onto every person's record once | The admin's intent is honoured immediately for everyone. `apply` and `locked` stay meaningfully different: apply = "everyone gets this now", locked = "and they may not change it back". The personal control remains truthful | **CHOSEN BY THE OWNER**, 20 Sep, after the fork was put to them explicitly |

The owner was shown both options in plain terms and picked (b) — so this is a decision on record, not a builder's preference. **(b) also matches the words already on the screen**, and it is the only option
where a person's own setting page is not lying to them afterwards.

**(historical — these were the conditions had it shipped; it did not.)** A push is a bulk write to many
person records, and `/api/user/update` replaces the whole record — so it must use
the safe full-record echo (`src/lib/person-profile-fields.ts` is the worked
example) or it will erase greetings, forwarding and holidays across the company.
And recording is the one section where overwriting a person's saved **opt-out**
has legal weight; the push must be recorded in the audit trail with who did it.

### D-2. A colleague may NOT see or disconnect another person's CRM integration

**Owner: "no they can't."** Today the code allows it — lane E left the `userId`
match alone pending this answer. Now scoped work: a person sees and manages only
their own integrations.

### D-3. Meeting history shows CURRENT identity, not a snapshot

Owner delegated this one. **Recommendation, and the decision: keep today's
behaviour.** The platform is already coherent — `meet_participant_logs` carries a
name in **0 of 867** rows (control: 300 carry `userUuid`), so identity is resolved
at read time everywhere. It matches the reference product, and it is what people
expect: a renamed colleague appears under their new name in history. **No build.
Row 20 closes as working, with the decision recorded** so it is not re-raised as a
defect.

---

## PARITY SHEET — all 42 rows examined, 20 Sep 2026

Six builders in parallel, one git worktree each, covering rows 10–49 and 55–58
of the sheet. Rows 47–48 and 50–54 (AI and billing) are **IN PROGRESS (owner)**
and were not touched.

**The headline is the close rate, not the build rate: 20 of 42 were already
working.** Queue ring strategies, caller ID, away dates, extension assignment,
country blocking, MFA and SSO were all on record as broken and are all live —
several had been "broken" on paper for weeks while carrying real traffic. Every
close carries a control.

| Lane | Rows | Already works | Built | Branch |
|---|---|---|---|---|
| A Identity | 10–18 | **7 of 9** | profile-photo data loss | `sheet/lane-a-identity-rows-10-18` `fd8e23e` |
| B Company | 21–28 | 3, +4 partial | effective-policy, location-clock, greeting-in-use (172 assertions) | `build/lane-b-company-locations-20260920` `fc56532` |
| C Access | 29–33 | 2 of 5 | people-access holes, custom-role ceiling (50) | `security/lane-c-people-access-20260920` `ae29c53` |
| D Routing | 34–41 | **5 of 8** | holiday attribution (25 cases) | `worktree-agent-a7b5dd73335e4b974` `562c4d3` |
| E Channels | 19,20,42–46,49 | 2 of 8 | integration health (56) | `claude/sheet-lane-e-channels-20260920` `2819dcf` |
| F Foundations | 55–58 | 1 of 4 | save-confirmed, rollout-registry, audit-outcome (69) | `lane-f-foundations-20260920` `3854c9c` |

### The four that need attention before the rest

| # | Finding | Evidence + control |
|---|---|---|
| **PS-1** | `POST /api/user/info/via/email` has **no auth** and returns the tenant's own `db_name`, payment status, plan and address for one email. Chains with tenant-api, which verifies nothing and needs exactly that db_name. | **422** from inside the handler vs **401** for `user/list` and **404** for an invented route, same client, same minute. Closing it breaks nothing: **0** frontend callers (control 3+ for `user/list`), **2** log hits in 8 days (control **201,248**). |
| **PS-2** | The live SMS bundle handles **no** STOP/START/HELP — a US legal requirement since April. The code existed **only uncommitted in one working tree**. | `isOptedOut` 0, `handleInboundKeyword` 0, `STOP` 0, `optOut` 0; controls `SmsRepository` 6, invented 0. Bundle dated 13 Aug. **Rescued** — commit `75c4a6e`, branch `compliance/sms-stop-start-help-20260920`, plus a verified git bundle handed to the owner. Untested, unreviewed, undeployed. HEAD honestly declared `subscriberOptout:false`, so the registry was **not** misled — and the four files must never ship split. |
| **PS-3** | Saving a voicemail greeting **deletes the profile photo**. `UserController.js:1479` assigns `profile` with no `if`; 3 of 8 payload builders omit it. | The four neighbouring assignments (1481/1484/1487/1491) are all guarded — the absence is real, not a grep artefact. |
| **PS-4** | **No tenant database tracks its migrations.** `SequelizeMeta` in **0** of 83 (control: `call_history` **83**). Drift measurable: `company_settings` 82, `coaching_teams` 50, `screen_recordings` 42, `report_schedules` 25, `voicemail_actions` 23. | No health/version route in `dist/app.js`; the release log's newest row names a bundle the live site is not serving. |

### Corrections this round forced

- **The Office Policy screen IS linked** — two links, one in the deployed production chunk. My earlier "unreachable" was wrong. ~~And `site_policy_sections` has `AUTO_INCREMENT=4` on 0 rows: three rows were created and deleted. The tier was tried and abandoned, not ignored.~~ **DISPROVED, later the same day.** A raw scan of the MySQL binlogs on 181 — which reach back past the table's own `CREATE` — found **zero row events for `site_policy_sections`, ever**. Controls: `company_profile_history` shows exactly its three INSERT events, and a deliberate proof row appeared as one INSERT plus one DELETE. So `AUTO_INCREMENT=4` records **three save transactions that allocated ids and rolled back** — the saves FAILED. The screen was used, the save errored, nobody tried again. The historical reading is kept above, struck through, because it was reported to the owner and should not silently vanish.
- **The office branch has still never executed.** `operational-hours policy resolved` **0**, `display-number policy resolved` **0** over 14 days / 282,749 lines, control **130,192**. **The screen is connected, but a successful save after the deployed fix has not yet been tested.**
- **Holiday diversions are 141, not the 282 I reported.** My count double-matched a follow-on log line.
- **`fs-configuration-manager` source was never missing** — it is `fs-configuration-**api**` on 215, three checkouts. Identity proven: `ivr_option` 5 and `skill` 0 match the deployed binary exactly, control `func ` 57. That `skill` 0 **is** the row-37 defect in source form. Third naming false negative on this project.
- **The audit trail records successes only.** `AuditTrail.js:49` returns early outside 2xx, and `company_audit_logs` has **no outcome column** (control: 13 columns). The one audited read it was built for logged **0** rows against **661** 302-redirects.
- **Permission data cannot express the owner's role model.** AGENT = MANAGER = SUB-ADMIN byte-identical; ADMIN differs from MANAGER in 2 leaves. **The "17 of 82 companies" framing is misleading and is corrected here:** `roles` holds **4 rows, all `company_uuid = 'PREDEFINED'`** — one shared set every company uses — so this is not a property of 17 companies, it is one shared definition affecting all of them. Any per-company variation lives in `custom_roles` (16 rows) and `role_features` (51 rows), not `roles`. Enforcing the report-mode guards cannot work until the shared trees are migrated.
- **SUPERVISOR: ~~blocked on a missing structure~~ — WRONG, and corrected here. The contact-center structure EXISTS.** Lane G searched for a MySQL table named `call_queues` and a static `callcenter.conf.xml`, found neither, and concluded the structure was absent. **Neither absence proves anything**, because the structure is not stored that way: it lives in **MongoDB queue collections** and in API models, and the FreeSWITCH configuration is **generated dynamically from a template**, which is precisely why no static file exists. The fourth naming/shape false negative on this project.

  Verified on both hosts: `QueueModel`, `QueueAgentModel`, `QueueMemberModel`, `QueueTierModel` and `QueueMembershipService` are all **deployed** under `default-api/dist` on 181; `/call-queue/*` routes are live (control: an invented prefix → 0); `callcenter` appears **57 times** in the running `fs-configuration-manager` binary (control: `ivr.conf` → 2); and `fs-configuration-api/templates/callcenter.conf.xml` exists on 215 beside `ivr.conf.xml`. `campaign-api` carries matching queue models and membership services.

  **The correct statement:** the contact-center structure exists, but it is **not yet proven** that Supervisor and Contact Center Admin permissions are correctly attached to **queue membership, monitoring, analytics, recordings, agent availability and administrative controls**. That is an **authorization and scoping audit and build — not a new contact-center data model**. The behaviour is already implemented across 8 live files and **0 people** need backfilling.

### Owner decisions — ALL THREE ANSWERED, none outstanding

1. **"Apply to everyone" without locking only reaches people who never chose.** **ANSWERED: that is correct and stays.** It matches the reference product. What an admin needs in addition is the **lock** — see R-1/R-2. Lane B's three tests protect this behaviour; leave them alone.
2. **May a colleague see or disconnect another person's CRM integration?** **ANSWERED: no.** Built in lane H. Note the real hole turned out to be a **write**, not a read, and it crosses tenants.
3. **Meeting history: current identity or a snapshot?** **ANSWERED: current identity, no build.** The platform already resolves identity at read time everywhere — 0 of 867 rows store a name, control 300 store a uuid. Row 20 closes as working.

---

## QUEUED — high priority, not started (owner's explicit deferral)

| # | Item | Owner | Note |
|---|---|---|---|
| **Q-1** | Billing has no server-side permission check at all | security | Same shape as P0-5. Deferred by owner, not closed. |
| **Q-2** | **🔴 THE ONLY THING A CUSTOMER CAN EXPLOIT TODAY.** The live `/api/user/logout` (running pid 1540883 on 181) takes `user_uuid` **from the request body with no privilege gate**. Any signed-in user can end any colleague's sessions — and a company ADMIN can end sessions **across companies**, because `logOutUser` carries no `company_uuid`. Proved by reading the running file with a control (the August fix marker `isPrivileged` = 0 in live files; `logOutUser` = 2). | **CONFIRMED 20 Sep 2026** | The gate is live and running. Marker `MCM_LOGOUT_PRIVILEGE_GATE_V1` = 1 live file (controls: `logOutUser` = 2 present, nonsense marker = 0); file 19 Sep 08:58, running pid started 20 Sep 07:46 — the process is newer. Read the compiled gate: self is always allowed; another person needs ADMIN via the role resolver or GLOBAL; a non-GLOBAL caller is refused when the target's `company_uuid` differs; an unresolvable role is refused 403. The destructive exploit was still not fired. |
| **Q-5** | **🔴 THE RETIRED HOST HAS A ROOT TUNNEL INTO PRODUCTION, OPEN 5 DAYS.** `142.93.121.121` — the machine `PLATFORM-MAP.md` calls retired, a different product, and out of scope — holds an **established root SSH session** into 181. `sshd` pid 2401667, `root@notty` (no terminal — automation or a port-forward, not a person typing), started **Mon 14 Sep 11:47:29**, elapsed **5d 18h**. Control: 3 established sessions total, the other 2 from 215. | OPEN — **owner decision, today** | Found by security-engineer 20 Sep, independently verified. May well be your developer's own tooling — but nobody has said so, and a retired host with standing root on production is exactly what the platform map says does not exist. **Ask the developer before killing it**: if it is a live tunnel something depends on, cutting it breaks that thing. |
| **Q-7** | **FOUND: the source for `fs-configuration-manager`, which two separate findings were blocked on.** Lane D reported "no source on 181" and asked the owner to find the repo; Q-6 reported an unfirewalled listener on the same binary. **The source is on 215 and always was** — it is called **`fs-configuration-api`**, not `-manager`, so a search by the running service's name finds nothing. Three checkouts: `/home/ucaas/UCAAS/mcm-repos/fs-configuration-api`, `.../mcm-backend/...`, `/home/ucaas/votaal/ucaas/...`. | Source located, two findings unblocked | OPEN — voip lane | Identity proven, not assumed: the repo reads `HTTP_LISTEN_ADDR` (matching 181's `.env` exactly), and its symbol counts match the deployed binary's strings **exactly** — `ivr_option` **5**, `skill` **0**, against a control of `func ` 57. That zero is the row-37 defect in source form: the service reads `ivr_option` from the database and has no concept of a skill, so the caller's `~skill` suffix is dropped here. **Another naming false negative** — the same class as P1-2, where `closed_hour_action` was "absent" because the Go struct renames it `AfterHourAction`. Search by behaviour, never by service name. |
| **Q-6** | **A door nobody configured, open to the internet.** `fs-configuration-manager` is configured for `localhost:9012` and its own log says so on every start — yet it **also** listens on `*:45334`, which appears in no config and no log. Answers HTTP from off-box (404 from 215; control: neighbouring port 45999 refuses). **It is in no firewall rule** (`iptables -S` → 0 for 45334; control: 3001 → 1) and `-P INPUT ACCEPT`, so nothing else stops it. 45334 is an **ephemeral port that changes on every restart**, so it cannot be firewalled by number. | OPEN — voip lane | **Not yet a proven hole, and must not be reported as one.** Every path probed returned 404 including the invented control, so no route was found. The route grep found nothing against a 248,421-line control, so routes are not plain literals. What is proven: an undocumented, publicly-bound listener on a service that believes it is loopback-only. |
| **Q-3** | Get Started / onboarding polish | ui | Secondary under "expand existing customers" |
| **Q-4** | Mobile app | — | Not yet scoped. Web app is the current product. |

---

## Freshness

**Cutoff: 20 September 2026.** Rows P1-1, P1-2, P1-3, P1-5 and P1-6 HAVE been
retested and were largely wrong; they are struck through above with the evidence
that disproved them. Rows carrying no Evidence cell are still stated at their
*reported* state and remain untested. Every row above is therefore stated at its
*reported* state, and Phase 0 row P0-6 exists precisely to fix that for the
inherited rows. Treat anything without an Evidence cell as OPEN.
## LANE F — sheet row 55, audit trail

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **F55-1** | **The audit trail could not record a refusal, and recorded nothing at all for the one read it was written for.** `dist/middlewares/AuditTrail.js` opened its finish listener with `res.statusCode < 200 \|\| >= 300`, so `company_audit_logs` held successes only. A call recording is handed over with `response.redirect(...)` (`MediaController.js:261`), which is a **302** — so in the five days 15–19 Sep nginx logged **661** recording fetches and the table holds **ZERO** `recordings.play` rows. Control: **527** rows over **22** other actions in the same window. The same route answered **4 × 401** and **3 × 403** and recorded none of them. | fullstack | **CLAIMED / TESTED** — needs an auditor | `docs/HANDOVER-AUDIT-OUTCOME-2026-09-20.md`, branch `build/audit-outcome-20260920`, bundle `backend-patches/default-api/audit-outcome/`. Two scripts, **columns first**: step 2 reads `information_schema` and **refuses** until `outcome` and `status_code` exist, because the model declares them and an insert against a table without them would stop the trail recording anything at all. Proved on 181 against the live dist bytes in a throwaway directory and a throwaway schema, both since removed — `--apply` then `ALREADY APPLIED` byte-identical, `node --check` on all four files. **The live dist is still `3fec0fc6`/`231e993b`/`16d4d32d` and the two columns still do not exist. NOTHING IS DEPLOYED.** Gate now 103 tests, up from 78, including two controls proving the *unpatched* file drops 302/403/500 while still recording a 200. |
| **F55-2** | **`dist/helpers/auditRedaction.js` is deployed on 181 with no source twin.** `src/helpers/auditRedaction.ts` does not exist in `mcm-repos/default-api`, yet both `AuditTrail.js` and `AuditLogService.js` require it. Not lost — `backend-patches/default-api/audit-trail/helpers/auditRedaction.js` in this repo is byte-identical to the live file — but a dist patch with no source is the exact failure this project has already had once. | fullstack | OPEN | Found while building F55-1. Deliberately **not** fixed there: one builder per feature. |
| **F55-3** | The trail still covers roughly **6%** of the mutating surface — 38 rules over 640 `POST`/`PUT`/`PATCH`/`DELETE` registrations across 45 routers, with the middleware mounted on 7. **`authRoute` (20 mutating routes) is not in the trail at all**, so sign-in and sign-out are unrecorded. F55-1 fixes *what* is recorded, not *how much*. | fullstack | OPEN | `docs/SHEET-LANE-F-FOUNDATIONS-2026-09-20.md`, row 55 hole 4. |

---

## QUEUED — high priority, not started (owner's explicit deferral)

| # | Item | Owner | Note |
|---|---|---|---|
| **Q-0** | **🔴 LIVE EXPOSURE, FOUND 21 SEP, FLAGGED THE SAME SESSION.** The platform's one internal service secret `PRIVATE_CALL_SECRET` (md5 `4ba642f1fd8a9066e8650db4b23436e9`, 259 bytes) is **committed into this repository**, inside two byte-identical replicas of socket-api's bundle, on about twenty **pushed** branches including the RC2 release candidate. The repo is **private** (404 unauthenticated, control 200), so this is not public — it is open to everyone and every token with read access, and it stays in the history. The same string is also a **socket login**: `ensureVerifiedUser` returns early on it. Proved by scanning all 10,101 blobs in the object database, control `ensureVerifiedUser` 43. | security | **OPEN. Nothing has been rotated.** Rotation is the fix; history rewriting is secondary and was deliberately not attempted while other sessions share this repo. The code half is built and TESTED on branch `security/internal-secret-rotation-ready-20260921`: the literal is deleted from socket-api, the credential stops being a bare socket login, and both accepters take a second value so the eleven-plus holders can be switched one at a time with no outage. Record: `docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md`. Checklist and two-phase procedure: `backend-patches/c1-guard-dist/README.md` §8. **Deploy is not approved and nothing was installed.** |
| **Q-1** | Billing has no server-side permission check at all | security | Same shape as P0-5. Deferred by owner, not closed. |
| **Q-2** | **🔴 THE ONLY THING A CUSTOMER CAN EXPLOIT TODAY.** The live `/api/user/logout` (running pid 1540883 on 181) takes `user_uuid` **from the request body with no privilege gate**. Any signed-in user can end any colleague's sessions — and a company ADMIN can end sessions **across companies**, because `logOutUser` carries no `company_uuid`. Proved by reading the running file with a control (the August fix marker `isPrivileged` = 0 in live files; `logOutUser` = 2). | OPEN — deferral should be lifted | Patch prepared and the destructive exploit deliberately **not** fired, per the owner's deferral. Touches `AuthController.ts`, which is modified in another builder's in-flight branch — to be folded in **with** them, not dropped on a clean tree. |
| **Q-5** | **Live exposure, inside one company only.** captain-api (215, 127.0.0.1:4502, pid 2058520) resolves the company from the token and never reads role, so any signed-in non-administrator can create, edit and delete the AI console's assistants, documents, tools and settings for their own company by calling the API. Other companies are not reachable. | security | OPEN. UI gate is TESTED on `security/c11-d2-captain-guards-20260921`; the server fix is not written. Evidence: `docs/SECURITY-C11-D2-CAPTAIN-GUARDS-2026-09-21.md`. |
| **Q-3** | Get Started / onboarding polish | ui | Secondary under "expand existing customers" |
| **Q-4** | Mobile app | — | Not yet scoped. Web app is the current product. |

---

## CUSTOMER-ACCOUNT PROGRAMME — the handover pack, built and audited (21–22 Sep 2026)

One branch: `release/customer-account-rc2-20260921`. The plain-English cover is `docs/HANDOVER-CUSTOMER-ACCOUNT-2026-09-22.md`; the deploy order, switch flips, rollback and open owner decisions are `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`; the seventeen independent audit reports are in `docs/audits/`; the fresh-clone gate record is `docs/RC2-ACCEPTANCE-2026-09-22.md`. Every row's evidence is on host 215 unless it says 181; nothing is DEPLOYED and nothing is LIVE VERIFIED. "CONFIRMED" is the auditor's word, from its report; "TESTED" means the builder's gates pass and the area was audited but not that exact final revision.

| # | Item | State | Evidence |
|---|---|---|---|
| **CA-S1** | Company details returned by e-mail lookup with no sign-in | CONFIRMED in source; still open on live until deployed | `docs/audits/AUDIT-INTEGRATION-CANDIDATE-2026-09-21.md`; live probe still 422 not 401 (181) |
| **CA-S2** | Cross-tenant CRM overwrite | CONFIRMED | same |
| **CA-S3** | Call monitoring — and every other call control — with no tenant or role proof | CONFIRMED; first hang-up fix bounced and rebuilt against every id the browser can send | `docs/audits/{AUDIT-C1-C2-C3,REAUDIT-SECURITY,FINAL-AUDIT-SECURITY,FINAL-REAUDIT-SECURITY-RC2}-2026-09-21.md` |
| **CA-C1** | Two-axis role model, per-company trees; migration proven on MySQL 8.4 sandbox only | CONFIRMED (migration CLAIMED for live data) | AUDIT-C1-C2-C3, REAUDIT-SECURITY |
| **CA-C2** | Supervisor / contact-centre admin scoped to their queues incl. recordings and AI recaps | CONFIRMED | same |
| **CA-C3** | Office scope enforced — code runs in report mode today; flip only after the settings-blob self-escalation fix deploys | CONFIRMED | same; `docs/ENV-SWITCHES-181-2026-09-21.md` |
| **CA-C4** | Office policy save: the server always worked, the screen never sent it | CONFIRMED | AUDIT-C4-C13, REAUDIT-TELEPHONY |
| **CA-C5** | Default / lock / required value per feature, source shown, the three-way apply chooser built | CONFIRMED (office tier assumed: 0 rows on 181) | AUDIT-C5, REAUDIT-C5 |
| **CA-C6** | Departments vs contact centres in data and words | CONFIRMED | REAUDIT-ACCOUNT-AND-ROLE-SCREENS |
| **CA-C7** | Removing a person, menu, department or queue no longer wipes a number's routing | CONFIRMED | AUDIT-C7-C9-C14, REAUDIT-TELEPHONY |
| **CA-C8** | Main Line | DROPPED by owner; branches proven absent | AUDIT-INTEGRATION-CANDIDATE |
| **CA-C9** | Audit log records refusals; deploys FIRST | CONFIRMED | AUDIT-C7-C9-C14 |
| **CA-C10** | Voicemail at every level, retention with legal hold, department mailbox; four retention P0s fixed; live sweep is dry-run | TESTED after fixes | AUDIT-C10 |
| **CA-C11** | Ringing & voicemail and Calling back in the company menu | CONFIRMED by parser + build; browser walk owed | AUDIT-C11-ROUTE-GUARDS |
| **CA-C12** | Extension pool, manager, caller-ID name, default office, licence on join, rooms | TESTED after fixes | AUDIT-C12 |
| **CA-C13** | Open and closed as two routing configurations; dual-write keeps the legacy field | CONFIRMED after fixes | AUDIT-C4-C13, REAUDIT-TELEPHONY |
| **CA-C14** | "Super admin" reserved; 55 disguised spellings refused | CONFIRMED | REAUDIT-TELEPHONY |
| **CA-PE/MA/CO** | PE-1..8, MA-1..6, CO-1..5 | CONFIRMED (PE-1/2/8 were already on main) | AUDIT-ACCOUNT-PEOPLE-TRUTH, REAUDIT-ACCOUNT-AND-ROLE-SCREENS, AUDIT-C1-C2-C3 |
| **CA-RAILS** | CI on every PR, dry-run default on all patch scripts, deploy lock, 16 browser journeys, secrets scan over live-file copies | TESTED; re-checked in FINAL-AUDIT-RELEASE-RC2 | `docs/RC2-ACCEPTANCE-2026-09-22.md` |
| **CA-Q1** | 🔴 Internal secret hard-coded in socket-api, usable as a login, now also in this repo's history (21 refs) | OPEN — owner must ROTATE; code half built (e22–e25) | Q-0 above; `docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md`; checklist `backend-patches/c1-guard-dist/README.md` §8 |
| **CA-Q2** | Inbound-SMS webhook verifies nothing; forged STOP = a customer's opt-out | OPEN — needs the provider's signing secret | `docs/PROVIDER-WEBHOOK-VERIFICATION-181-2026-09-21.md` |
| **CA-Q3** | Six internet-reachable unauthenticated write routes + tenant-api company-list oracle | fix TESTED, report-first behind `PUBLIC_WRITE_GUARD` | `docs/UNAUTHENTICATED-ROUTES-181-2026-09-21.md` |
| **CA-Q4** | Another session's 21 Sep 14:03 `confctl` patch: static ReferenceError on conference member control / add; its 14:02:59 call-router edit is newer than the service start | OPEN — not this programme's; owner to relay | c1-guard-dist `RESCUE-HANGUP-EVIDENCE.md` §2.6 (181) |
| **CA-Q5** | NATS publish rights: a container publishing directly bypasses socket-api | OPEN — design only (§8.6 NOT BUILT) | RELEASE-CANDIDATE-RC2 §6 |
| **CA-D1** | **Stage 1 deploy state (23 Sep 06:30 UTC), host 181.** `default-api` DEPLOYED 22 Sep 14:15:56 (pid 2328589, restarts 226→227, gate 136/136 + control caught, C9 proven live: `recordings.play` 0→11); `crm-integration-api` DEPLOYED (S-2). `tenant-api`: rungs 36/37/38 (c2 tenant half, c10 tenant half, internal-auth requirer) applied on disk 22 Sep 15:46:55 and **RELOADED 23 Sep 08:50:30 (pid 3436082, restarts 19→20; gate proven in report mode on a real route, three `would have refused` log lines, no 401)** — every md5 on the measured ladder (`553a7345→4b5d7d72`, `c705f617→95f00ee7`, `edba087d`, `1c0e0a1e`), gate 13/0 + control caught. `TENANT_INTERNAL_AUTH=report` added to tenant-api `.env` by the owner at 08:47:58 (unset would have meant ENFORCE). Rung 44 (e25) deliberately deferred to rotation day. One 70-second default-api outage 13:04–13:05 (TDZ in `campaignRoute.js`; patcher fixed, module-load gate built). | customer-account (this lane) | **DEPLOYED** (Stage 1 complete; MERGED to main via 6777402e; not LIVE VERIFIED) | `docs/DEPLOY-LOG-STAGE1-2026-09-22.md`, `docs/INCIDENT-API-SLOWDOWN-2026-09-22.md` |
| **CA-D2** | **Stage 2 CLAIM (socket-api + esl-manager) — 23 Sep 11:55 UTC, branch `build/c1-guard-esl-recut-20260923`, Section 6 session mycountrymobile-web-3c.** Re-cut done (e6c5cd65): esl-manager e10/e15/e17/e19 measured on today's bytes `3b77824f` (fixture `live-bytes-181/20260923T1150Z`), e15 drops its `removeCallToConf` edit (CA-Q6), e19 drops Row 9 (CA-Q9); socket-api e09/e14/e16/e18 READY on `f5d4d2f1` (re-read 11:50, service unrestarted since 22 Sep 11:40:54). Chain proof 729/0; both gates + controls green; packages staged on 181 at `/root/mcm-deploy-stage2-20260923/staged-2b816ee1` (md5 both sides). **HOLD:** nothing on the call path until Section 8's S8-2 switch deploy is in and verified; then owner's yes per step — socket-api ONE `pm2 reload`, then esl-manager ONE `systemctl restart`. e21 waits on e20 + a watch day; e22–e30 deferred to rotation. | customer-account | **DEPLOYED — Stage 2 complete on both services:** socket-api (Step A 23 Sep 13:10 + e31 24 Sep 08:10) and esl-manager (Step B 24 Sep 08:46:15: e10→e15→e17→e19, `3b77824f`→`69ce9b99`, gate + control, ONE restart, MainPID 1367353, Section 7's gate intact by occurrence count). Report mode; watch pending; not LIVE VERIFIED | `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md`, `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §3 |
| **CA-Q6** | **Two lanes built protection for the same function.** `build/section-07-switch-patches-20260921` (`ef75e672`, 22 Sep 11:05) routes esl-manager's `removeCallToConf` through its gated `confMemberControl` (tenant = stamped domain, current-member check) and installed it on 181 at 11:40; the old body survives as `__removeCallToConf_UNGATED_DO_NOT_CALL`. Our `e15_esl_hangup_tenant` still anchors on that old body (0 of 1 found; `uuid_kill` 3 not 2). `git merge-tree` RC2 × section-07: no add/add on patch code (conflicts only in this board, `BUILD-TENANT-SCOPING`, two `apply.sh` modify/delete). **Recommendation:** drop the `removeCallToConf` edit from e15 — the other lane already built it — and keep e15's `hangupUuid` / b-leg proof; re-measure e17/e19 after. Owner decision. | customer-account + section-07 | OPEN — decision | this row; `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md` §0 |
| **CA-Q7** | **Correction for another session:** `backup/tenant-api-live-voicemail-scope-20260923` (`5c7f0c09`, 23 Sep 04:48) backs up "two undeployed tenant-api access-control patches found live on 181 … exist nowhere in git". They are RC2 rungs 36–37 (`backend-patches/c2-recordings-scope/patch_tenant_api_recording_scope.py`, `backend-patches/c10-voicemail-access/patch_tenant_api_voicemail_access.py`), applied by this lane at 15:46:55 on 22 Sep with the owner's deploy approval, with `.bak-recscope-*` / `.bak-vmscope-*` backups and manifests beside the files. Its reading that nothing is loaded and the enforce flag is unset is correct. | customer-account | INFO | CA-D1 |
| **CA-Q8** | `RELEASE-CANDIDATE-RC2` §4 omits the `TENANT_INTERNAL_AUTH` switch, whose unset value is ENFORCE (`patch_tenant_internal_auth.py` line 36). Found at the reload step. Doc fix owed; the rule "every switch ships report" held only because the operator read the middleware first. | customer-account | OPEN — doc | `docs/DEPLOY-LOG-STAGE1-2026-09-22.md` (tenant-api section) |
| **CA-D3** | **PAUSED 23 Sep 2026 (owner, budget) with Stage 1 DEPLOYED on 181 and nothing in flight.** default-api 22 Sep 14:15:56, crm-integration-api, tenant-api 23 Sep 08:50:30 (pid 3436082 / restarts 20; gate in report mode, proven). Every switch report/unset. Stage 2 prepared, not applied: socket-api e09/e14/e16/e18 + esl e10 READY on re-cut pins; **CA-Q6 SETTLED by Section 7 with live evidence — drop e15's `removeCallToConf` edit, keep its hang-up proof, re-measure e17/e19** (builder task, not started). e21 waits on e20 + a watch day; e22–e30 deferred to rotation. Stages 3–4 not started. **Caution from the orchestrator, 23 Sep ~11:20:** FreeSWITCH's event socket (8021) on 181 is not listening (container unhealthy); calls unaffected; nothing of Section 6's that depends on ESL was measured in that window and none of Section 6's results rely on it. Nothing of this lane exists only on 215: every commit is on `main` (6777402e+) or on `docs/customer-account-stage1-deployed-20260923`; scratch clones hold only replicas of 181's files. Not LIVE VERIFIED. | customer-account | **PAUSED / DEPLOYED (Stage 1)** | `docs/DEPLOY-LOG-STAGE1-2026-09-22.md`, `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md` |
| **CA-Q9** | **e19 Row 9 — CA-Q6 follow-on, decided 23 Sep by the Section 6 session under the same rule.** The 23 Sep 08:56 esl-manager deploy rewrote `confMemberControl`'s body, so e19's Row 9 anchor ("our tenant proof in FRONT of `confMemberControl`") no longer matched. Row 9 was a second tenant gate in front of Section 7's, and Section 7's gate REFUSES — the identical situation CA-Q6 settled. Done on `build/c1-guard-esl-recut-20260923` (e6c5cd65): Row 9 dropped, positive-control anchors added, ladder measured e10 `3b77824f→80a34e2b`, e15 `→f3dc9cf2`, e17 `→f3c89ff3`, e19 `→69ce9b99`, rollbacks reversed; chain proof 729/0; esl gate + control green. Owner/orchestrator may overrule before the esl-manager deploy step. | customer-account | **DECIDED — awaiting objection** | `backend-patches/c1-guard-dist/edits/e19_esl_transcript_tenant.py`; `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §3 |
| **CA-D4** | **Stage 3 (call router) DEPLOYED 23 Sep 14:13:19 UTC** on the owner's relayed yes: six packages in ORDER on the post-S8-2 router (`69b9ca1d` → c4 `bf9ddb87` → c13 `165470a7` → c14 `39e302a3` → c10 `66b01c61` → c12 `a3aa955c` → c12 `17ebc912`, one command per rung, md5 per rung, six backups); python gate 406 names + control caught; ONE `systemctl restart fs-xml-api` (MainPID 3882436→4052165, :9000, journal clean, dialplan fetch 200/3,183 B, calls unaffected). Not LIVE VERIFIED: the C13 open/closed-by-time proof is the auditor's. | customer-account | **DEPLOYED** (watch pending) | `docs/DEPLOY-LOG-STAGE2-2026-09-23.md` |
| **CA-Q10** | **P1 — two caller-ID controls on the Company Calling Permissions screen are enforced by nothing.** `company_calling_permissions.caller_id.allow_hidden` and `.allow_office_or_group_number` (screen: *Allow hidden caller ID*, *Allow office/group number as caller ID*) have **0 readers** in the live call router (`dialplan_service.py` 17ebc912), socket-api, esl-manager and the default-api dist — the settings page is their only reader and writer. A company that switched the second one off believes users cannot present an office/group number they are not assigned; they can. CLI-presentation / attestation exposure, intra-tenant. **First fix is enforcement** (the switch's caller-ID selection path), not a finer permission model. Found 24 Sep while proving the transfer flags; control: the three `transfers.*` flags ARE read and enforced (`external_transfer_allowed` line 4484, `dialled_call_external_transfer_allowed` 4550, `international_transfer_allowed` 4480, enforced 4920–4952 with `CALL_REJECTED`), as are `ivr_external_forwarding.*` (5140–5150). | customer-account (Section 6) | OPEN — enforcement-first | this row; router lines named |
| **CA-Q11** | **Compliance statement, recorded not discovered:** every company calling-permission read in the router is **fail-OPEN** by documented design — an unset or unreadable `company_calling_permissions` section ALLOWS the external transfer / IVR forward ("defaults to True when unset or unreadable, so a company that never touched the setting behaves exactly as today"). Any statement that external transfers are restricted must carry that qualifier; a Mongo read failure widens permission silently. Not a change request. | customer-account | INFO | `dialplan_service.py` docstrings at 4480–4560 |
| **CA-Q12** | **Reusable lesson for the working agreement (proposed line, owner to accept):** *a search across a naming boundary must cross the boundary first* — the screen's identifiers (`allow_external_transfer`) are not the stored/switch keys (`transfers.allow_external`), so a grep in the UI's vocabulary returns 0 on a feature that is implemented and enforced; same false-negative shape as a zero without a control. Proposed for `docs/WORKING-AGREEMENT.md` §"Before claiming anything"; not edited here because that document is owner-agreed. | customer-account | **ACCEPTED by the owner — in `docs/WORKING-AGREEMENT.md` §6 on main at 78c7d88b, with three worked examples (transfer flags, three_way vs conference primitive, eavesdrop from a bundle string)** | CA-Q10's own history |
| **CA-B1** | **AUDITED 24 Sep — P0 in-call verb audit hop (socket-api + default-api).** One edit after e18 on the c1-guard-dist ladder: every in-call verb (transfer, park, conference add/remove/member, hang-up-of-another) and the new record-control (pause/resume/start/stop) writes `company_audit_logs` through default-api's C9 path synchronously over the internal HTTP channel before dispatch, pause dispatching first and auditing in parallel (contract §3a); fail-closed behind `INCALL_AUDIT_FAILCLOSED` (ships report). Contract: `docs/INCALL-AUDIT-CONTRACT-2026-09-24.md`. socket-api has no DB (axios + nats only), so HTTP, not NATS. held-calls confirmed read-only (not audited, correctly). | customer-account (Section 6) | **DEPLOYED 24 Sep** — Step 1 default-api route + migration 08:04:00; Step 2 e31 on socket-api 08:10:06 (176612e0 → 337429be live twin; gate + control; pid 1308114); report mode; **verb-row positive is UNOBSERVABLE, not unobserved — see CA-Q25 (24 Sep ~12:00):** socket-api's process has no `PRIVATE_CALL_SECRET`, so e31 refuses `secret-not-configured` before every POST; 0 rows written since 08:10 despite 5 real verbs. Fix is README step 35 (env line + one reload), then the positive. Was CONFIRMED on the code; the deploy precondition was missed by the builder (me) | Full retest: `docs/audits/AUDIT-CA-B1-INCALL-AUDIT-2026-09-24.md`. Independently rebuilt this session (matching every md5 `prove-deploy-chains.sh`/`run-lifecycle.sh` report): `prove-deploy-chains.sh` 752/0, e31/e21 ladder `e2df35f7→1b629677→6cd81c9e`. The builder's own flagged assumption — `__webpack_require__('axios')` resolving at e31's insertion point, "NOT independently runtime-verified" per its docstring — is now **CONFIRMED**: a from-scratch replica loaded via a real `require()` with only the npm boundary (axios/nats) stubbed, real webpack bootstrap unmodified, drove a real `call-transfer` and a real `record-control pause` through the real `SocketController`; axios called before NATS publish with the contract's row shape, unstamped-identity control refused before either, S3a pause/resume/unreconciled-pause semantics all held — 30/30. Both test files re-run clean (24/24, 20/20), `test:core` exit 0. default-api half: apply/idempotent-reapply/rollback/foreign-anchor-refusal (exit 3, tested directly) all confirmed against live-read bytes (`ssh mcm-api-new`, one stale fixture in the committed tarball found and worked around, noted, not a CA-B1 defect); migration re-run for real (`node:sqlite` shim around the real file) 8/8, exact 4-column match against the controller's own allowlist; `ALGORITHM=INSTANT` checked statically (no FIRST/AFTER clause) — not run against real MySQL 8.4, said plainly. `SHOW GRANTS FOR 'mcmuser'@'127.0.0.1'` re-read independently — matches CA-Q14/CA-Q15 exactly, no new row added. **Defect found and bounced (harness, not patch):** `backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` reports 71 false failures as delivered — `SOCKET_CHAIN` (line 286) and a separate `chainpin` call (line 377) both need `apply-socket-incall-audit.sh` added to their prerequisite lists; e21's own re-pin (the thing they're missing) is correct, proven by `prove-deploy-chains.sh` and by an in-place control (add it, failures 71→2, revert). Nothing deployed; 181 read-only throughout. |
| **CA-B2** | **AUDITED 24 Sep — P1 caller-ID enforcement (CA-Q10), switch-side.** Decision with evidence: the router chooses the presented number itself in `build_user_dialplan` (`effective_caller_id_number` at `dialplan_service.py` 4778–4809 from `user.caller_id` 4574 / `caller_id_type` 549) and socket-api never sees a caller ID (0 hits), so the check goes beside the transfer rules it already enforces: `caller_id.allow_hidden=false` → withheld presentation refused (fall back to the user's own DID); `allow_office_or_group_number=false` → an office/group number the user is not assigned is refused (fall back to own DID). Report-first behind `CALLER_ID_POLICY_ENFORCE`; fail-OPEN when unreadable, matching its siblings, stated. | customer-account (Section 6) | **DEPLOYED 24 Sep 07:18:45 UTC** (rung 7 `17ebc912`→`a4a70acb`, gate 412 names + control, ONE fs-xml-api restart, MainPID 1212020, report mode; watch pending; not LIVE VERIFIED) — was CONFIRMED | Full retest: `docs/audits/AUDIT-CA-B2-CALLER-ID-POLICY-2026-09-24.md`. Independently re-measured, this session, against `ssh mcm-api-new` (104.194.8.181) and fresh replicas — not taken on the builder's report. Live router: md5 `17ebc9121fc1a6817864fb111f89fbb5`, 345,992 B, mtime 14:12:40 UTC, pid 4052165 started 14:13:18 UTC (newer than the file), control (wrong hash) returns no match. Ladder re-run myself (`run-switch-chain.sh`, exit 0): `...c12room md5=17ebc912...` → `cip md5=a4a70acb3f78c45e77a3da9b6cf5ab63`, exact-reverse rollback lands back on `69b9ca1d`, no files left behind; `python-module-load-gate.py` real-import + `--control` both exit 0. `grep` of the base file confirms `site_caller_id_rule`/`site_caller_id_actions` have exactly ONE call site in the whole 7,682-line router (the patched one) — no bypass path; the other `effective_caller_id_number` sites named in the brief are internal (extension-only) call branches, not PSTN presentation. Empty `users.caller_id` traced to fall back to the company default number, never an empty From. Own script (not the builder's) lifting the real gate function: report/enforce/fail-open-both-modes and the 911-vs-9115551234 emergency control all pass. 35+29=64 tests re-run myself, exit 0 both. Secrets scan clean with a working control. Nothing applied to 181; report mode changes nothing until `CALLER_ID_POLICY_ENFORCE=enforce` is set — unchanged, still the owner's deploy-day decision. **CA-Q13 addendum (24 Sep, `55300f17`):** the rollback gap this audit found (a foreign edit to the already-patched live file was silently overwritten) is FIXED and re-audited — my own foreign-edit-after-apply retest now gets `REFUSING ... exit 3`, live md5 verified unchanged, refusal names the live md5; `--accept-md5 <live md5>` overrides and restores byte-identical; a further rollback after that is a verified (mtime-checked) no-op exit 0; tampered-backup refusal, normal rollback path, full ladder and 37/0 contract tests all re-confirmed with no regression. See addendum in the audit file. |
| **CA-Q13** | **Patcher-family finding (auditor of CA-B2, 24 Sep):** the `--rollback` of the switch/c10-style patchers verifies the BACKUP's md5 before restoring, but does not check that the LIVE file still equals the patcher's own output — a foreign edit made to the live file after `--apply` is silently overwritten by rollback with no refusal. Present in `switch/caller-id-policy` and `c10-voicemail-levels` alike (systemic, not CA-B2-specific; CA-B2 verdict unchanged). Fix shape: rollback refuses (exit 3) unless the live md5 is in the patcher's accepted post-apply set, with `--accept-md5` as the documented override — the two-phase rule the c2 tenant patcher already follows. | customer-account | **CONFIRMED for all 6 remaining sibling patchers** (`switch/c4-office-hours-resolved`, `switch/c13-open-closed-routing`, `switch/c14-switch-policy-parity`, `c10-voicemail-levels` group-mailbox, `fs-xml-api/c12-caller-id-name`, `fs-xml-api/c12-room-operators`) **in addition to `switch/caller-id-policy`** (Auditor, 24 Sep, CA-B4 retest at `f231f388`) — the family-wide finding is closed. One disclosed, non-blocking defect remains: c14's `--accept-md5` cannot carry two different override values in one call (see CA-B4 audit) — filed as follow-up, not a CA-Q13 regression. | `docs/audits/AUDIT-CA-B2-CALLER-ID-POLICY-2026-09-24.md` item 7 + Addendum (original fix); `docs/audits/AUDIT-CA-B4-PATCHER-ROLLBACK-2026-09-24.md` (family-wide retest) |
| **CA-Q14** | **The application database user is a superuser, so the audit table is not tamper-evident.** default-api (and every other service using the same login) connects as `mcmuser@127.0.0.1`, which holds ALL global privileges on MySQL 8.4.11 — SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, SUPER, FILE, RELOAD, SHUTDOWN … (read with `SHOW GRANTS`, 24 Sep). Consequence for C9 / CA-B1: a compromised or buggy service can UPDATE or DELETE rows in `company_audit_logs`; there is no append-only boundary of the kind Section 5's PA-1 design uses (SELECT+INSERT only). Not a CA-B1 defect (the new insert needs only INSERT); a platform hardening item: a dedicated audit-writer login with INSERT-only on the audit table, and least-privilege for the app login generally. Same login is shared by 21 office/other hosts (`mcmuser@<ip>`), so the change is per-host. | customer-account (found) → platform / security | OPEN — hardening | `SHOW GRANTS FOR 'mcmuser'@'127.0.0.1'` on 181; [[mysql-workbench-access]] rule: never change mcmuser's password |
| **CA-Q15** | **🔴 The application database login is a database SUPERUSER, held by an internet-facing API.** `mcmuser` — the login default-api, tenant-api and the other services use (DB_HOST 127.0.0.1) and which exists for **21 host entries** (`mcmuser@<office ip>` × 20 + localhost/127.0.0.1) — holds ALL global privileges on MySQL 8.4.11: SELECT, INSERT, UPDATE, DELETE, CREATE, **DROP, ALTER, SUPER, FILE, RELOAD, SHUTDOWN** and the dynamic admin set. Anyone who reaches that credential through default-api (an injection, a leaked `.env`, the 19–20 Sep agent incident's class) can: `DROP` every table, `SHUTDOWN` the database, and with `FILE` read and write files on the database host — a path off the database onto 181. CA-Q14 (mutable audit log) is the least of its consequences. Root cause of CA-Q14 (which stays as the compliance consequence: an audit trail the app can UPDATE/DELETE supports no compliance claim, in deliberate contrast to Section 5's INSERT-only `admin_action_audit`); ranked with emergency calling, not the general backlog. Fix is a project, not a grant: least-privilege per service login (tables and verbs each service actually uses), a dedicated INSERT-only audit-writer, per-host, with the 21 office entries reviewed — and the app password must not be changed casually (see the Workbench rule). | customer-account (found) → platform / security | **OPEN — P0 hardening** | `SHOW GRANTS FOR 'mcmuser'@'127.0.0.1'` on 181, 24 Sep; [[vps-agent-incident-19sep]] |
| **CA-Q16** | **🔴 P1, LIVE — C9's audit writer still fails silently for every action except the in-call verbs.** `AuditLogService.record()` catches any insert error, logs `[AUDIT] failed …` to stderr and **returns null**; the request succeeds and the row vanishes — no refusal, no alert. Proof that it bites: 41 `recordings.play` rows lost on 22 Sep over ~6 hours (entity_uuid too long between the 09:36 C9 deploy and the widening), noticed only on 24 Sep because the log was being read for another reason. That trigger is closed (column widened, max stored id 52); **the mechanism is not** — a transient DB error, a grant change, a schema tweak or a deadlock loses rows the same way for `recording.override`, every C9 refusal and every policy-change row, and the first symptom will again be someone stumbling on it. CA-B1's path (in-call verbs) already refuses instead (`INCALL_AUDIT_FAILCLOSED`), so the fix is a second application of a built and audited pattern: `record()` refuses (or, in report mode, warns loudly with `would_have_refused`) rather than returning null, behind one switch that ships report. Fourth instance today of a fail-open audit (PA-1, the gate's `writeAudit` swallow, `recordings.play`, this). **CA-B3 (CONFIRMED 24 Sep) closes 3 of 13 and instruments 5 of 13 — it does NOT close this row.** After CA-B3 with enforce on: **3/13** sites refuse the action if the audit cannot be written (CompanyApplyScopeController ×2, IncallAuditController); **5/13** proceed but alert with `unawaited:true` (AuditTrail.js:174 — the C9 outcome path itself, inviteRevoke, three scope guards' `recordRefusal`); **5/13** proceed silently, unchanged from this defect (DidController, governedWriteGuard ×2, governedFieldGuard, auditSeam — each inside its own swallowing try/catch). **The audit trail for access-control decisions (AuditTrail.js) is structurally incapable of failing closed** — it is fire-and-forget by construction (confirmed independently: the call sits inside `res.on("finish", ...)`, which fires only after the response is already sent — see the CA-B3 audit), so no writer-side fix can guarantee its completeness; making it awaited is a separate design change with its own latency cost. The remaining 5 silent sites need their swallowing catches replaced by `recordOrRefuse` one at a time. | customer-account | **OPEN — P1, live; 3/13 closed + 5/13 instrumented by CA-B3 (independently CONFIRMED), 5/13 still silent; C9 outcome path alert-only by construction** | default-api error log lines 415312–416204 (24 Sep read); `backend-patches/default-api/audit-outcome/`; CA-B1's `InternalAuditAuth`/e31 as the reference implementation; `docs/audits/AUDIT-CA-B3-AUDIT-WRITE-FAILCLOSED-2026-09-24.md` |
| **CA-B3** | **TESTED 24 Sep — CA-Q16 fix: C9's `AuditLogService.record()` refuses or alerts instead of returning null.** Second application of CA-B1's pattern, behind `AUDIT_WRITE_FAILCLOSED` (ships unset = report: warns one JSON line and returns null exactly as before; enforce = throws `AuditWriteFailed`). Full call-site inventory, 13 sites: 3 awaited-in-an-Express-handler sites (`CompanyApplyScopeController.apply`/`.undo`, `IncallAuditController.recordIncallAudit`) now refuse 503 via a new `recordOrRefuse()` wrapper; 5 fire-and-forget sites (`AuditTrail.js` finish listener, `inviteRevoke.recordRevoke`, the recording/voicemail/AI-recap scope guards' `recordRefusal`) get alert-only `unawaited:true` — Node 22 crashes the whole process on an unhandled rejection and default-api has no top-level handler (confirmed, 0 hits), so this was load-bearing, not cosmetic; 5 more awaited sites already self-protect in their own try/catch, left alone. A module-load coverage guard refuses `enforce` if any awaited site is not proven covered. **Deploy record must state:** the live deploy carries no positive proof of the new behaviour — forcing an audit-write failure on production would be reckless — so the proof is the 29/29 tests and the auditor's real http.Server re-drive; on 181 only the absence of a `would have refused` line is observable (none expected). Listed with the unobserved positives owed to the test call. | customer-account (Section 6) | **DEPLOYED 24 Sep 10:19:17** (default-api pid 1574199, restarts 240; gate 142/0 + control; report mode; no live positive proof by design; watch pending) — closes 3/13, instruments 5/13, leaves 5/13 silent; CA-Q16 stays OPEN — was CONFIRMED | branch `build/c1-guard-esl-recut-20260923-v2`; package `backend-patches/default-api/audit-write-failclosed/` (README has the full 13-site table). Evidence: dist patcher md5-pinned on live 181 (`e0afc3c4…`, re-verified twice via `ssh mcm-api-new` cat+md5sum, `find -newermt` = 0 after, positive control 197); check/apply/idempotent-reapply/rollback all exit 0 against both a throwaway replica and a fresh 1060-file `tar`-pulled mirror of the real live tree; 29/29 tests (including a control run against the unpatched file) via `tests/audit-write-failclosed.test.cjs`, wired into `npm run test:core` (exit 0); `module-load-gate.cjs --service default-api` 142/0 and `--control` catches its planted fault; `prove-deploy-chains.sh` dedicated section (`1a2`, self-contained — see README for why not chained onto the shared default-api replica) inside a full 771/0 run; RC2 §4 gained an `AUDIT_WRITE_FAILCLOSED` row beside `INCALL_AUDIT_FAILCLOSED`. `docs/deploy-order.json` deliberately not touched (would break `deploy-order-matches-rc2-test.cjs`; explained in the README). Nothing deployed; 181 read-only throughout. **Independent retest:** `docs/audits/AUDIT-CA-B3-AUDIT-WRITE-FAILCLOSED-2026-09-24.md` — inventory re-enumerated from a fresh 181 grep and reconciled 13/13; real patched modules driven over a genuine `http.Server` round trip (503/500/200 as specified) in a harness the auditor wrote independently, not the vendor's own scenario-runner; coverage guard proven with an auditor-authored uncovered manifest plus an all-covered control; all gates re-run (`test:core` exit 0, `module-load-gate` 142/0 + control PASSED, `prove-deploy-chains.sh` 771/0); all 8 pins re-verified byte-identical on 181 this session. One new defect found and filed separately (CA-B5): the rollback does not implement CA-Q13 foreign-edit protection (CA-B4's sibling packages do) — demonstrated, not fixed. |
| **CA-B4** | **AUDITED 24 Sep — CA-Q13 across the patcher family.** The live-file check already in `switch/caller-id-policy` (rollback refuses exit 3 unless the live md5 is the patcher's own output or `--accept-md5`; already-rolled-back = quiet exit 0) applied one patcher at a time to `switch/c4-office-hours-resolved`, `switch/c13-open-closed-routing`, `switch/c14-switch-policy-parity`, `c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py`, `fs-xml-api/c12-caller-id-name`, `fs-xml-api/c12-room-operators`, each with its own foreign-edit control test; no product change; chain proof must stay green. | customer-account (Section 6) | **CONFIRMED — all 6 patchers retested with controls; one disclosed defect (c14 multi-value `--accept-md5`) does not block the verdict** | Full retest: `docs/audits/AUDIT-CA-B4-PATCHER-ROLLBACK-2026-09-24.md`. Independently re-measured, this session, against fresh replicas built from the committed `live-bytes-181/20260923T1330Z` base and against `ssh mcm-api-new` (104.194.8.181) read-only — not taken on the builder's report. Branch `build/c1-guard-esl-recut-20260923-v2` at `f231f388`, one commit per file: `aef5bd10` (c4), `9cc72613` (c13), `fc8d7923` (c14), `7dd64929` (c10 group-mailbox), `f52c6b8b` (c12-caller-id-name), `14560f2b` (c12-room-operators). For **all six** patchers I independently reproduced, with a fresh replica per patcher at its own rung: (a) normal apply→rollback byte-identical to base; (b) a foreign edit to the LIVE file after apply refused exit 3, live md5 **and mtime** unchanged, refusal names the live md5; (c) `--accept-md5 <live md5>` exit 0 byte-identical to the backup; (d) a further rollback exit 0 with **mtime unchanged**, proving nothing was written, not just message text; (e) a tampered backup refused exit 3 — the pre-existing check for c4/c13/c14/c10, and the **new** CA-Q13 check (no separate hash-pin ever existed for the c12 pair) for c12-caller-id-name/c12-room-operators, confirmed once I fixed a harness bug in my first pass (globbed the wrong sibling's backup file). `git diff bb09683e..f231f388` read file by file for all six: additive only, no `EDITS`/anchor tuple touched in any file — **no product/dialplan edit changed**; `backend-patches/default-api/` diff in the same range is empty — CA-B3's lane untouched. Package tests re-run myself: 15/18/36/19/19/19, matching the claim exactly, all exit 0; `npm run test:core` exit 0; `py_compile` clean on all six; secrets scan zero hits with a working control (`PRIVATE_CALL_SECRET` found elsewhere as the control). `run-switch-chain.sh` re-run myself: 7 rungs + exact-reverse rollback lands on `69b9ca1d144406ed910f73a1755da0c0`, matching exactly. `scripts/prove-deploy-chains.sh` re-run myself: exit 0, **752 checks passed, 0 failed**, matching exactly. **c10's multi-value `--accept-md5` (item i): CONFIRMED** — demonstrated two different real hashes in one call, both honoured, plus a working single-value control. **c12 ordering fix (item j): CONFIRMED** for both patchers — never-patched-no-backup still exits 2, already-rolled-back now exits 0 instead of the pre-fix wrongly-worded exit 3. **181 read-only, checked at the start AND end of this session** (`cat`/`md5sum`/`stat`/`ls` only, nothing written, verified identical both times): live router unchanged at `a4a70acb3f78c45e77a3da9b6cf5ab63`, mtime `2026-09-24 07:18:13 UTC`. **Stale phase-one pin vs the REAL 181 backups (item l): CONFIRMED for all six patchers** (broader than the claim's "verified for c4 and c14" — I additionally ran c13, c10-group-mailbox and both c12 patchers against the real fetched backups) — c4/c13/c14/c10 each refuse at their own stale hardcoded pin first, re-cutting it with the real backup md5 then lets CA-Q13 correctly refuse a second time naming the real live md5 `a4a70acb…`; c12-room-operators and c12-caller-id-name's exact wording in the claim ("computes `17ebc912…`... sees the live file is `a4a70acb…` instead... refuses exit 3 naming `a4a70acb…`") reproduced verbatim in my own run. This is the documented re-cut-on-deploy-day behaviour, not a defect — 181 was never written to. **DEFECT FOUND, not covered by the claim, disclosed in the audit doc:** c14's `--accept-md5` is a single-value argparse option (last-occurrence-wins, confirmed directly), unlike c4/c13/c10 which all accept multiple `--accept-md5` values in one call. When c14 needs BOTH a re-cut phase-one override AND a CA-Q13 live-file override in the SAME `--rollback` call — a real, reachable state, isolated and reproduced cleanly against a replica matching 181's actual current chain position — no single command succeeds; every attempt refuses safely (nothing is ever overwritten) but there is no way to force the rollback through in one call the way c4/c13/c10 can. Not a safety bug; a disclosed usability gap, filed as follow-up work, not fixed by the auditor. **Not proven:** live behaviour (181 is read-only for this task by design); CA-B3's default-api patchers and `prove-deploy-chains.sh`'s default-api section (out of scope, not touched — confirmed empty diff). |
| **CA-B5** | **Found during the CA-B3 audit, 24 Sep — `audit-write-failclosed`'s patcher has no CA-Q13 foreign-edit protection on rollback.** `patch_audit_write_failclosed.py`'s `do_rollback()` verifies the *backup* against `EXPECTED_PRE` and checks the target still carries the marker, but never re-verifies the *current* target file against what this patcher's own `--apply` produced before overwriting it. Demonstrated: apply to a replica, append one line to the patched `AuditLogService.js` (a stand-in for an unrelated hand-edit landing after this package's apply), run `--rollback --apply` — it silently discards the hand-edit, exit 0, no warning. CA-B4's sibling packages (`switch/caller-id-policy` and the six files it transplanted the pattern to) already carry exactly this protection: refuse unless the live file is the patcher's own output or `--accept-md5` is given. Not a CA-B3 regression in the CA-Q16 fix itself (never deployed, never claimed) — a gap in the patcher's own safety contract that should be closed before this package is ever applied to production. **Fixed 24 Sep (`8105d035`):** `do_rollback()` now recomputes, from the backup's own bytes with this package's `EDITS` applied, the exact md5 `--apply` would have produced, and refuses exit 3 naming the live md5 unless it matches or is named by a (now multi-value) `--accept-md5`; already-rolled-back (live == backup) is a quiet exit 0; the pre-existing tampered-backup check is unchanged and still runs first. New `tests/test_rollback_contract.py`, 11/0. | customer-account (Section 6) | **CONFIRMED-fixed 24 Sep — independent auditor retest of `8105d035` only** | `docs/audits/AUDIT-CA-B3-AUDIT-WRITE-FAILCLOSED-2026-09-24.md`, item (e) for the original defect, **Addendum — CA-B5 fix** for the retest: foreign-edit-after-apply refused exit 3 naming the live md5 (md5 **and** mtime confirmed unchanged); `--accept-md5 <live>` restores byte-identical to the backup; second rollback is a genuine no-op (md5+mtime unchanged, not just message text); tampered-backup refusal unchanged; normal apply→rollback still byte-identical; extra control (no-marker-at-all file) confirmed the foreign-file branch is distinct from the CA-Q13 branch; `py_compile` clean; new test 11/0; existing suite unaffected (`audit-write-failclosed.test.cjs` 29/0, `test:core` exit 0, `prove-deploy-chains.sh` re-run in full, 771/0). Reference implementation this transplants: `switch/caller-id-policy`'s rollback check, and CA-B4's row above. |
| **CA-Q17** | **🔴 P1, LIVE — supervisor monitor / whisper / barge / takeover are shipped and silent.** Section 7 re-checked its own "moot" verdict (24 Sep): the feature exists only in esl-manager's compiled bundle (`MCM_MONITOR_SNIPPET_START`, a `MonitorController` with no `.ts` source — the dist-ahead-of-source split again), star codes `*87/*86/*88/*89` with an alias table (`monitor`, `spy`, `coach`, `join`, `intercept`, `steal`), so literal searches undercounted. **No participant is told anything** — a live exposure in two-party-consent jurisdictions. Policy half (Section 6, after CA-B3/B4): `barge_announce` in the C5 engine, **default = announce** — a platform that silently permits supervisor barge by default makes a legal choice on its customers' behalf; the write-up must argue the default, not just expose a toggle. Switch half (Section 7): the tone/announcement. | customer-account (policy) + Section 7 (switch) | OPEN — P1 live | Section 7's 24 Sep bundle read; `docs/PROGRAM-BOARD.md` in-call assessment (CA-B1/B2 thread) |
| **CA-Q18** | **CLOSED (Section 7 + orchestrator, 24 Sep): the desk-phone star-code path does not exist.** UI path: `requestMonitorSession` sends only `{code, call_uuid}`; identity stamped server-side; e09 gates it on socket-api. Dial-string path: the dynamic dialplan (`dialplan_service.py`) wires `*97` (voicemail), `*70–*79` (park/pickup) and `*99<ext>` — so the star-code mechanism demonstrably exists in that file and monitor codes would have surfaced the same way — and `*86/*87/*88/*89` appear **0** times, with no reference to esl-manager, NATS or `call-monitor`; the four static XML files in the container (2,262 B) also carry the monitor codes 0 times, with the grep proven first ("extension" 4 files, "destination_number" 3, literal asterisks 2). So `MonitorController` has ONE entry point — the identity-stamped socket-api relay — and a handset dialling `*87` reaches an ordinary invalid-extension attempt. **e09's CONFIRMED gate therefore covers every reachable monitor path, because there is only one** — the scope narrowed on caution at 08:xx widens back on measurement. | Section 7 → customer-account | **CLOSED — no dial-string path; e09 covers all monitor entry points** | Section 7's 24 Sep read of `requestMonitorSession` |
| **CA-Q19** | **Two Stage 3 patchers had no checksum protection at all — the deploy procedure was the only safeguard.** Until CA-B4 (24 Sep), `fs-xml-api/c12-caller-id-name/apply-c12-caller-id-name.py` and `fs-xml-api/c12-room-operators/apply-c12-room-operators.py` carried **no md5 pin, no `--accept-md5`, and no backup-tamper check** — they refused by anchor text alone, so they would apply to an arbitrarily drifted file as long as the anchor string survived, and would restore a corrupted backup without noticing. **Both ran against the live router on 23 Sep as rungs 5 and 6 of Stage 3**; they were safe only because the operator's ladder verified the md5 per rung externally. Defence in depth worked as intended, and that is the finding: the tool was unsafe and the process saved it — anyone running either patcher standalone had nothing between them and a bad apply. Fixed in CA-B4 (pin, override, tamper check, live-file rollback check all added: f52c6b8b, 14560f2b). Lesson for the patcher family: a patcher without an md5 pin is not a patcher, whatever its anchors say. **Weaker end of the same spectrum (CA-Q23, 24 Sep):** seven files written to production with no backup and no marker at all — not even an unsafe patcher, an edit. | customer-account | **FIXED in CA-B4 (CLAIMED) — pattern noted** | `git diff bb09683e..f231f388 -- backend-patches/fs-xml-api/c12-*`; Stage 3 deploy log rungs 5–6 |
| **CA-Q20** | **The shared default-api chain replica cannot model the ORDER end to end: two packages pin the same pre-image.** `c1-guard-dist` e06 (audit-record-rejections, in the ladder) and `default-api/audit-outcome/files` (RC2 Step 0.2, `not_exercised` in `deploy-order.json` because it needs a live DB) both pin `middlewares/AuditTrail.js` at `3fec0fc6…`, so `scripts/prove-deploy-chains.sh`'s default-api section holds only one of them; CA-B1's default-api hop (deployed 24 Sep) and CA-B3's audit-write package (built 24 Sep) are therefore proven in **self-contained** sections against the live bytes rather than as rungs of the shared ladder. Pre-existing (found by the CA-B3 builder), not a product defect: the live file's true history is the deploy log, and the chain proof's default-api section understates it. Fix shape: a second dated default-api base (the post-Stage-1 live bytes) as the ladder's start, with CA-B1 and CA-B3 as rungs on it — the tenant-api ladder already follows that pattern (§2b). | customer-account | OPEN — proof-coverage gap | `backend-patches/default-api/audit-write-failclosed/README.md` §"Why not chained" |
| **CA-Q21** | **c14's `--accept-md5` is single-valued (argparse, last occurrence wins)** — found by the CA-B4 auditor. When `switch/c14-switch-policy-parity`'s rollback needs BOTH a re-cut phase-one override and the CA-Q13 live-file override (a real state the auditor reproduced at 181's actual chain position), no single `--rollback` command succeeds: every attempt refuses safely (nothing overwritten) but there is no one-command path, unlike c4/c13/c10 which accept multiple values. Fix: the multi-value `accept_md5_values()` idiom c10 uses. Non-blocking; operator workaround = restore from the named backup by hand after reading it. **Context that makes it worth fixing:** the moment this bites is an *emergency rollback* — the operator has least patience, the tool refuses with no single-command path, and every alternative looks like force. Friction at the worst moment, not a cosmetic argparse quirk. | customer-account | OPEN — small follow-up | `docs/audits/AUDIT-CA-B4-PATCHER-ROLLBACK-2026-09-24.md` |
| **CA-B6** | **AUDITED 24 Sep — REFUTED. CA-Q17 policy half + the C5 recording/transfer policy fields, each gated by ENFORCEMENT so none can look like a live control it is not.** Five fields added to the CONFIRMED C5 default/lock engine (`POLICY_FIELDS` in `src/lib/company-policy-fields.ts`, feature rows in `src/lib/settings-features.ts`): `barge_announce` (**default = announce**; the field's help and the package README carry the argument — silent-by-default is a legal choice made on the customer's behalf in two-party-consent jurisdictions), `recording_direction` (both/inbound/outbound, default both), `recording_pause_allowed` (boolean, default true, **registry-only — not rendered, no pause control exists to govern**), `recording_on_conference` (continue/restart/stop, default continue), `external_transfer_scope` (company/office, default company). The claim was "all five resolve and persist their safe default today… there is no separate 'turn the default on' step" — **retested and found false**: `resolveSupervisionField`/`FIELD_DEFAULTS` are frontend-only TypeScript, never read by any live backend; `effective_policy_node` on 181 is a generic resolver with no built-in defaults of its own (each section's caller hardcodes its own, e.g. `effective_recording_policy` hardcodes `"off"` for `recording`), and a live grep of `/opt/fs-xml-api-1.2.5`, `tenant-api`, `default-api`, `esl-manager`, `socket-api` and `socket-presence-api` on 181 found **zero** occurrences of any of the five field names, against a working control (13 hits for `effective_recording_policy`, 19 files for `MonitorController`). **none is honoured on a call** — a mid-build correction from the orchestrator added an explicit `ENFORCEMENT` registry (`FIELD_ENFORCEMENT` in `src/lib/supervision-recording-policy.ts`) after CA-Q10, so a screen and a save-path gate both refuse to present or persist a field as live until its named consumer ships: `barge_announce`/`recording_direction`/`recording_on_conference` by the switch or esl-manager tone (Section 7), `recording_pause_allowed` by socket-api's e32 relay, `external_transfer_scope` by a router change (spec'd, not built — `external_transfer_allowed` at `dialplan_service.py:4206`, one call site at `:4629`, needs a `site_uuid` parameter and a new office-policy section). Screen: Company › Phone rules, `company-supervision-policy.tsx` — every visible field renders disabled with "Not yet enforced — will be honoured by \<x\> when it ships."; save refuses `{code:'not-enforced', field}`, a client gate only, confirmed for real on the live `tenant-api` (181, `CompanySettingsRepository.save` at `dist/repositories/CompanySettingsRepository.js:265` validates only section-name shape and object/array — a hand-built save of `barge_announce` would persist today; that limit is documented only in this lane's own README and code comment, not at the API surface — doc-placement defect, item (h)). P2 role keys for transfer/conference/park/record follow as CA-B7. | customer-account (Section 6) | **OPEN — the code-level gap is now closed (CA-B6b, CONFIRMED 24 Sep), the live system is not.** The scaffold (screen, ENFORCEMENT registry, render/save-gate functions, tests, build gates) is real and re-confirmed: 72/72 own tests + `27/27` auditor-driven direct calls (both directions, invented-field-name control throws) + `11/11` auditor SSR render of the real screen (every visible field disabled, honesty text quoting its consumer, `recording_pause_allowed` absent with a present-field control, `barge_announce`'s two-party-consent argument quoted) + `267/235/64/23/147` sibling suites re-run directly, matching exactly + `tsc -b --force`/`test:core`/`vite build --mode unified`/`prove-deploy-chains.sh` all exit 0. **The "default already in force" claim was REFUTED against the live system, and still is** — item (l) of the CA-B6b audit re-measured 104.194.8.181 at the end of that session: `settingsResolver.js`/`CompanySettingsController.js`/`dialplan_service.py` are byte-identical to their pre-CA-B6b pins, nothing deployed. **What changed:** CA-B6b's default-api and switch patchers, independently retested with controls this session, now genuinely make `resolveSetting()`/`supervision_policy()` return the safe default with no separate turn-on step, the moment either is deployed and a consumer calls them — the exact narrower claim CA-B6b's own README makes, proven true of the code. That closes the design/build gap; it does not make the sentence true of the live system today. This row stays OPEN, now blocked on deploy approval for CA-B6b (and a `fs-xml-api` restart for the router half) rather than on any remaining gap in the fix itself. 181 was read-only throughout, both sessions. | Full retest: `docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md`; re-verdicted by `docs/audits/AUDIT-CA-B6B-SUPERVISION-DEFAULTS-2026-09-24.md`. branch `build/c1-guard-esl-recut-20260923-v2`; `backend-patches/default-api/ca-b6-supervision-policy/README.md` |
| **CA-Q22** | **🔴 default-api on 181 CANNOT RESTART right now — a dormant SyntaxError from another lane.** Found 24 Sep 10:0x by the module-load gate during CA-B3's deploy (141 passed, 1 failed; control caught): `routers/omniRoute.js` (mounted by app.js) throws at load because `validators/MetaValidator.js:90` redeclares `joi_1` — the WHATSAPP_TEMPLATES_V1 patch was applied **twice** today (backups `…-090029` and `…-100633`, both the 1,720-byte 3 Sep original; the file was written at 10:06:33, fourteen seconds before CA-B3's apply). The running process started 08:28:43, so the file is dormant: **any pm2 reload/restart of default-api crash-loops the API** (the 13:04 class), whoever triggers it. Ten other lanes' edits since 08:28 are also dormant (billing, Captain billing, internalRoute 08:42, Company.js 08:48, WhatsappTemplate 09:00) — all load clean; only MetaValidator throws. **Freeze every default-api restart (programme-wide, acknowledged by Sections 5, 7, 8) until the WhatsApp-templates lane repairs the file. NOT a mechanical deletion:** the orchestrator measured that the second block (lines 89–115, 963 B) carries the WIDER `exports` line naming 8 validations incl. the five WhatsApp-template ones, while block 1 (lines 1–89) exports 3 — deleting block 2 would parse cleanly and silently drop five validations, a quieter failure than the crash. The owner routes the repair to whoever knows what WHATSAPP_TEMPLATES_V1 was meant to produce. The two backups are byte-identical valid pre-feature originals (node --check on a `.bak-*` name fails only because of the extension). CA-B3 stays applied on disk by decision — rollback reduces no risk and is one more write into a service carrying a dozen dormant edits. Section 5's standing pre-reload step now: `node --check` every dist file newer than the running process (with a control) plus the module-load gate. CA-B3's 8 files are applied on disk, load clean, NOT reloaded, rollback available. **Update ~10:2x:** someone (from 215) replaced MetaValidator.js with the pre-feature backup (1,720 B, `ba3cd063`, one `joi_1`, parses); default-api still not restarted. Module-load gate on the repaired tree 142/0 + control caught → the crash-loop hazard is gone. **But the naive fix landed one step further:** `routers/omniRoute.js` (written 10:06:33, dormant) still mounts five routes with `validate(MetaValidator_1.<five WhatsApp-template schemas>)` that no longer exist; `validate(undefined)` mounts fine (closure factory — the gate is truthful, not blind), and every request to those five routes will throw `Cannot read properties of undefined (reading 'validate')` → 500 under Express 4.22.2. Today they are absent (404, the running process predates the write); after any reload they are present-and-broken (500). Not an outage; a regression the WhatsApp-templates lane must finish by re-adding the five schemas. Freeze lift for CA-B3's reload is the orchestrator's call with that known. **Resolved on the file at 10:15:48:** the WhatsApp-templates lane completed the repair (named backup `…-fix-20260924-101548`): 4,556 B, `ef2b9d29`, one `joi_1`, parses, all eight exports omniRoute uses present. Gate on the repaired tree 142/0 + control; Section 5's sweep 23 files newer than the process, 0 fail, control caught. default-api still on its 08:28:43 process — the next reload makes every dormant edit since then live; attributed in the deploy record. **Two corrections (orchestrator, after measuring):** (1) the repair was mechanically determinable after all — line 90 was a byte-identical duplicate of line 7's `joi_1` declaration carrying nothing, so deleting that ONE line resolves the SyntaxError with all 10 defined exports intact (dry-run on a copy: node --check OK, 1 declaration, exports 10 → 10, invented control 0); "needs someone who knows the intent" and "mechanically determinable" look identical until the extra measurement of what each block defines is taken. (2) The freeze was the wrong instrument: default-api runs pm2 `autorestart: true` with 239 restarts behind it, so the exposure window was "until the next crash from any cause", which nobody can schedule — a dormant unloadable file is an outage waiting on the next unrelated crash, not on a deliberate restart. The 10:15:48 `-fix-` write (backup the broken file, build in a temp file, install only if node --check passes, move atomically, no restart) matches the command the orchestrator gave the owner. | programme (found by customer-account) | **RESOLVED on disk 10:15 (freeze can lift; the next default-api reload carries ~12 other lanes' dormant edits, all gate-clean)** | gate log; stat and grep -n const joi_1 on 181, 24 Sep 10:08 |
| **CA-Q23** | **Seven production files on default-api were written with no backup and no marker — no rollback path, no attribution.** `controllers/CaptainBillingController.js`, `controllers/InternalIdentityController.js`, `helpers/AiCallBillingHelper.js`, `helpers/AiChatReplyBillingHelper.js`, `models/AiCallUsageEvent.js`, `models/AiMessageUsageEvent.js` (all 24 Sep 08:37, the Captain/AI-billing set) and `models/WhatsappTemplate.js` (09:00). Every other file changed today left a `.bak-*` or a marker. Backing them up now captures the already-changed state — the pre-change bytes are gone — so **if anything in the billing or WhatsApp-template surface misbehaves, there is nothing to revert to and the fix is forward-only.** The CA-B3 reload at 10:19:17 did not create this exposure; it made it live (recorded so nobody later reads the reload as the cause). The lanes owning the 08:37 billing set and the WhatsappTemplate model should identify themselves. Spectrum with CA-Q19: a patcher without an md5 pin is not a patcher; **a production write with no backup and no marker is not a deploy, it is an edit.** | programme (found by customer-account) | **OPEN — attribution + forward-only** | `find /var/www/prod/default-api/dist -newermt '2026-09-24 08:28:43'` with `.bak`/marker sweep, 24 Sep 10:2x; `docs/DEPLOY-LOG-STAGE2-2026-09-23.md` CA-B3 reload |
| **CA-B6b** | **CLAIM 24 Sep ~11:00 — the server side CA-B6 was refuted for lacking.** (1) A server-side registry of the five supervision/recording policy fields with their defaults (barge_announce announce, recording_direction both, recording_pause_allowed true, recording_on_conference continue, external_transfer_scope company) that the LIVE resolvers return when nothing is stored — default-api's C5 resolution (the same module the C5 apply/`which level decided` reads) and the router's company-policy read (`company_section` / `effective_policy_node` callers), so consumers get the safe default from the place they already read recording policy; parity test against the real Python resolver extended to the five. (2) tenant-api's settings save path (`CompanySettingsController` → `CompanySettingsRepository`) gains a field allowlist carrying enforcement status and refuses `none` fields server-side (400 not-enforced) — closes audit items (d) and, with a controller comment + swagger line, (h). Both as md5-pinned dist patchers (dry-run default, two-phase, CA-Q13-safe rollback), pinned on live bytes, lifecycle tests, chain-proof hops; report-first for anything that changes behaviour; nothing deployed without a relayed yes. CA-B6's frontend (registry, gates, screen) stays as built. | customer-account (Section 6) | **AUDITED 24 Sep — CONFIRMED.** Every item retested by the auditor, this session, with a control, against replicas built from bytes read fresh off 104.194.8.181 (`ssh mcm-api-new`, cat/md5sum/tar, read-only) — not taken on the builder's report: **(e) decisive, CONFIRMED** — auditor's own harness `require()`d the REAL patched `settingsResolver.js` directly (no stubs needed), all five fields return their safe default with `source:"default"` on an empty cascade, `recording` stays unfilled, invented field returns `null`, a stored value still wins; **control: the same harness on the UNPATCHED replica does not fill any of the five.** **(d) CONFIRMED** — auditor's own Express-shaped harness stubbed only `CompanySettingsRepository` (the DB boundary), drove the REAL `save()`: all five refused 400 `{code:"not-enforced",field}` before the repository is called, `recording`/unknown sections/non-admin unaffected; **control: the UNPATCHED controller lets all five save through 200, repository called.** **(h) CONFIRMED** — `find` on 181 excluding `node_modules` finds zero swagger/OpenAPI/README files under tenant-api; control: the same search finds default-api's real `swagger.js`. **(r) CONFIRMED** — auditor built the full 8-rung ladder independently from the `69b9ca1d` base, reaching `6266cfd1` exactly; `ast`-lifted `supervision_policy()` fail-SAFEs to each field's own default under a simulated read failure, **contrasted against `external_transfer_allowed` failing OPEN on the identical failure in the same fixture**; occurrence count 1 def / 0 call sites, control (`effective_recording_policy`, a wired function) shows call sites > 0. **(m) CONFIRMED** — mirror 43/43, parity 210/210 re-run directly; **deliberately broke one server default AND the recording literal in separate throwaway copies — both times the mirror test correctly failed** (42/43 each, naming the exact divergence). **(c) CONFIRMED** — `prove-deploy-chains.sh` 796/0 exact; both module-load gates (default-api 91/0, tenant-api 5/0) and the python gate all pass on auditor-built replicas, each with a working `--control` that genuinely throws on a planted fault; `test:core`/`tsc -b --force` exit 0. **(p) CONFIRMED** for all three patchers — `--check` writes nothing, idempotent, byte-exact rollback, foreign-edit-on-live refusal (exit 3, live md5 named, file untouched). **(l) CONFIRMED** — 181 re-measured at session end, all three base files still at their pinned pre-image md5s, the files these packages would install still absent. **(q) CONFIRMED** — registry shape is generic (admits other rows); `recording`'s row verified against the auditor's own fresh-off-181 replica at line 3778, and the mirror test genuinely fails when that literal is changed in a copy. **(w) — coordinator-added, DEFECT CONFIRMED, doc-placement, already self-disclosed:** none of the three CODE registries carry a per-field `why`; the per-field reasoning table (added `c812de1f`/`206cfb78`, docs-only) exists in 2 of 3 READMEs (default-api, switch — not tenant-api, whose table has no `default` column to reason about) and says so itself: "its absence from the code is a tracked doc-placement item." Not a false claim. **Re-verdict on CA-B6:** CA-B6b's fix is CONFIRMED-correct code, not a live change — 181 is unchanged (item l), so CA-B6's original present-tense claim remains false of the live system and CA-B6 stays OPEN, now blocked only on deploy approval. Full retest: `docs/audits/AUDIT-CA-B6B-SUPERVISION-DEFAULTS-2026-09-24.md`. branch `build/c1-guard-esl-recut-20260923-v2`; `docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` |
| **CA-Q24** | **Every policy default on the platform lives at its call site, declared nowhere.** Found by the CA-B6 audit in passing (24 Sep): the router's `effective_policy_node` (`dialplan_service.py:2107` on 181) is generic and has no built-in defaults — each caller hardcodes its own, e.g. `effective_recording_policy` hardcodes **"off"** at line 3739. Consequences: (1) nobody can enumerate what this platform does when a company has configured nothing — the answer is scattered across call sites in a ~7,700-line file; (2) two callers reading the same policy can disagree and nothing detects it, because there is no single source to disagree with; (3) concretely and customer-visibly today: **with no recording policy stored, recording defaults to OFF** — a literal inside a function, chosen in a place nobody can find, documented nowhere; it may be intended, but nobody chose it where a choice is visible. CA-B6b adds a server-side registry for five fields; this row records that the existing policies never had one. Fix shape: one declared defaults registry the resolvers read (the CA-B6b module is the seed), enumerated in the docs, with a parity test that every call-site literal equals the registry. | platform (found by customer-account) | OPEN — design | `docs/audits/AUDIT-CA-B6-SUPERVISION-POLICY-2026-09-24.md` item (e) |
| **CA-Q25** | **CA-B1 audits nothing on 181 today: socket-api was never given `PRIVATE_CALL_SECRET` in its environment.** Found 24 Sep ~12:00 tracing one real `add-call-conf` end to end (orchestrator's ask): the verb names match (bundle carries all six + `record-control`; e16 stamps them; esl-manager's journal shows them with `tenant_proof`), e31 fires on every real verb — and `mcmIncallWrite`, which by design reads the bearer only from `process.env.PRIVATE_CALL_SECRET`/`_NEXT`, finds neither (process environ 0/0, PATH control 1; `/var/www/prod/socket-api/.env` has DB/PORT/URL keys only). socket-api's ERROR log: `{"kind":"incall-audit","decision":"would-refuse","reason":"audit-unavailable","event":"add-call-conf","why":"secret-not-configured"}` at 09:32:18, 09:39:43, 09:53:10 + 2 `park-call`; default-api saw 0 `audit/incall` requests; verbs published with `audit_id 0`. socket-api authenticates to default-api with the literal compiled into its bundle (what e22 removes on rotation day); c1-guard-dist README **step 35** ("give socket-api the secret in its env, then restart — NOT OPTIONAL") was written as e22's precondition and is e31's too — the builder (Section 6) did not list it. **Hazard: `INCALL_AUDIT_FAILCLOSED=enforce` in this state refuses every in-call verb `audit-unavailable` — must stay unset until fixed.** Fix: one `.env` line (owner/orchestrator — the builder's classifier refuses remote `.env` writes), ONE `pm2 reload socket-api`, verify by md5 of the environ value (`4ba642f1…`, never print), then a real transfer/park must write a `company_audit_logs` row. The fail-safe design held: it refused rather than posting bearer-less, and the log line said why. | customer-account (Section 6) — fix is owner-side | **OPEN — P1 (ops)**; CA-B1 stays DEPLOYED / report / **0 rows** | socket-api `pm2 logs --err` 24 Sep; `backend-patches/c1-guard-dist/README.md` step 35; `docs/DEPLOY-LOG-STAGE2-2026-09-23.md` § CA-B1 correction |
| **CA-Q26** | **🔴 P0 — "record all" is being overridden to OFF for ~all people since 20 Sep 06:10; only ~31% of answered calls at the 13 record-all tenants get a recording (missing 69.1% on the orchestrator's definition, 79.3% strict — consistent with the orchestrator's one-day figure of 28% DELIVERED; an earlier line here calling that number "upside down" was Section 6's misreading, withdrawn).** Diagnosed 24 Sep read-only (Section 6 agent, spot-checked by Section 6: router tally, marker, 22 poisoned CDRs, user census, 13 tenants). The single broken hop is policy resolution in the router, not the recorder, mover or storage: P1-9's fix (`fix/policy-gate-person-fallback`, `57c4be80`, DEPLOYED 20 Sep 06:10, marker `MCM_POLICY_PERSON_FALLBACK` at `dialplan_service.py:3754` on 181) lets a *present* person node beat the company rule, and `_recording_mode()` (line 3731) returns `off` for any node with `automatic.enabled != true` — but **4,172 of 4,198 users carry the seeded factory node `{"automatic":{"label":"All","value":"all","enabled":false}}`** (3 `true`, 23 absent), which nobody chose. So a person who saved nothing is not "absent", they are "opted out". Router journal since 23 Sep 12:00: **314 `source:user mode:off`**, 48 company/off, 23 user/all, 5 company/all. By-day cliff at the 13 tenants: 11.1% missing on 20 Sep → 83.9% on 21 Sep. Only the 2 tenants with `apply+locked` survive (Sk3Group, 18.7% missing); the three worst resolve `off` on every decision and the switch never starts a recorder for them (`start_record.lua` 0 vs 73 for Sk3Group). P1-9's own precondition table already recorded that the factory default is `enabled:false` on 4,162 of 4,164 people — the patch's gate ("person node absent") did not cover "present but factory". **Fix shape (owner picks — legal consequences differ):** treat a node byte-identical to the seeded default as not-set (narrow), or require an explicit person-overrides-company marker (broad); prove with a real call from a record-all tenant + a control call from a `false` tenant — recording people who did not expect it is the worse failure, so not on a unit test. Also: show the admin which layer won. | switch — owner of P1-9's lane to fix; Section 6 diagnosed | **OPEN — P0** | `docs/audits/RECORDING-DELIVERY-GAP-2026-09-24.md` §"Why (a) is what it is" |
| **CA-Q27** | **P1 — S8-2's `nolocal:execute_on_answer` channel variable poisons every A-leg CDR it appears in: 22 CDRs since 23 Sep 12:50:17 (patch landed 12:35:45) fail `cdr-ingest.py` with `unbound prefix` (XML namespace), 0 of 28,763 processed files carry it (control).** `mod_xml_cdr` serialises the variable name as a tag `<nolocal:execute_on_answer>`, which is not well-formed XML. Effect: those calls have no A-leg row in `call_history`; a recording links only if the B-leg CDR gives a `bridge_uuid` match (11 of the 55 stranded files fail exactly here and are re-`PUT` to Wasabi every 60 s — retry storm). Fix shape: the `nolocal:` prefix belongs in the `export` application *argument*, not the variable name; and/or `cdr-ingest.py` sanitises unknown prefixes; retro-fix the 22 files. This is S8-2's defect, not the recorder's; S8-2's wedge fix itself is sound. | Section 8 (S8-2) | **OPEN — P1** | same report, "The 55 stranded files" cluster 1; 181 `/opt/call-recordings/cdr/*.xml` |
| **CA-Q28** | **P2 residue in the recording mover, ~1.6% of the gap:** (i) `recording-upload.sh`'s `company_for()` gives up when no sidecar/CDR names the company — 28 files aged into `tmp/unresolved/`, 14 of them recoverable by a MySQL lookup on `xml_cdr_uuid`/`b_leg_uuid`/`bridge_uuid`; (ii) a link failure re-uploads the same object every 60 s for days (ask for URL + link first, upload once); (iii) calls transferred into a conference hang up in `CS_EXECUTE`, never reach `CS_REPORTING`, so no CDR and no sidecar — 16 files, and a silent hole in billing/call history too; (iv) `KeyError: 'mos'` quarantines 3 CDRs. Class (d) (DB row, object missing in Wasabi) NOT measured — no credential read. | platform | OPEN — P2 | same report, clusters 2–3 and "Fix shape" P2–P5 |
| **CA-B8** | **CLAIM 24 Sep ~13:30 — C5 as three separate instructions (default / lock / required), DESIGN ONLY; build held until CA-B6b is DEPLOYED (same two files).** Assigned by the orchestrator. Design: `docs/DESIGN-C5-THREE-INSTRUCTIONS-2026-09-24.md`. Spec-vs-code disagreement reported, not resolved: the lock already exists and works (CA-C5 CONFIRMED; the 2 of 13 record-all tenants with `apply+locked` are the 2 that record). What the design fixes: (1) `chose` vs `was stamped` — 4,172 seeded person nodes count as a choice in all three resolvers (CA-Q26); recommended: mark as unchosen by content now (`isStampedDefault`), provenance marker as the durable follow-up; (2) **new:** 7 of the 13 tenants carry NO rule flags — a second writer posts the section without them and tenant-api's repository REPLACES the JSON (history: `mcm_1787400463485` v2 flagged 09-09 18:25 → v3 flagless 18:34, same admin); server preserves flags when a payload carries none, one client writer; (3) the four states named (`none` included — 8 of 13 are in it) as a derived `instruction`, no stored mode. Unchanged, with stop conditions: the precedence rule, its three tests, `international_calling`, UI structure. Router copy (P1-9's lane file) specified, not built here. Four owner decisions in §8. | customer-account (Section 6) | **DESIGN — build blocked on CA-B6b deploy** | design doc; 181 reads 24 Sep |
| **CA-Q29** | **🔴 On the new host 104.131.68.96 the in-call verbs never reach the switch — except the record button, which takes a different road with no tenant check.** Traced read-only 26 Sep (Section 6 agent, spot-checked by Section 6 with controls): `call-hangup`/`call-transfer`/`park-call`/`add-call-conf`/`remove-call-conf`/`call-seperate`/`merge-call` still go browser → socket-api (pm2 :3003) → `NatsController.eslPublishConfernceEvents` → NATS `callfsevents`; the ONLY subscriber of that subject anywhere on the box is `/opt/esl-manager/lib/index.js` (+ its .bak siblings) and **no process runs it** (pgrep 0; control fs-xml-api 1; no systemd unit, no pm2 entry) — NATS is live with no consumer, so the verbs are dropped. ESL :8021 is held by `python3 dialplan_service.py` for the voicemail-lamp listener and `call_waiting.py`'s one-shot `api` calls; fs-xml-api exposes no HTTP verb route (`:9000` = mod_xml_curl + liveness). `call-manager-api` is a compiled Go rating/LCR service with no ESL or call-control strings — a red herring. The record button DOES reach FreeSWITCH: browser → `api2…/api/internal/recording-control/toggle` → nginx → `127.0.0.1:9100` → `/opt/recording-control/recording_control.py` → `docker exec mcm-freeswitch fs_cli -x 'uuid_record …'`; its `Handler.do_POST` verifies the JWT and its `find_call()` fetches the channel's `company_uuid`, **and never compares the two**. A tenant gate therefore has two places to wrap: (a) socket-api's `socket.on` fan-out (+ `POST /api/v1/transfer-call`) where caller identity exists but the target call's tenant is unknowable (socket-api never talks to FreeSWITCH); (b) `recording_control.py:Handler.do_POST`, the only handler on the host that has both. Side facts: the frontend served by 104 (`/var/www/web-portal/dist`, ucaas2) has no transfer/park/record-toggle strings at all (`park-call` 0, control `call-hangup` 5) — the 215 build has them; socket-api's log is ~1 auth failure/s (`invalid signature` / `logged out`, 200 of last 200 lines), so browsers there mostly fail the handshake before any verb. Positive control: real calls run (119 dialplan lookups, latest 12:52Z). **Consequence:** Step B / CA-B1's esl half / c1-guard ORDER steps 11, 15, 22, 28 have no target on this host; they are redesigns against this topology, and the owner's scope decision is pending. Nothing fixed. | customer-account (Section 6) — scope with the owner | **OPEN — P0 (scope)** | `docs/audits/CALL-CONTROL-PATH-104131-2026-09-26.md` |
| **CA-B9** | **TESTED 26 Sep — tenant gate for `recording_control.py` on 104.131 (CA-Q29 b), report mode, NOT applied, NOT authorized.** Keeps the JWT claims `do_POST` discards; `find_call` also reads the channel's `user_uuid`; `tenant_gate()` decides before any FreeSWITCH write and before `status`: own-call (JWT uuid == channel user_uuid) → allow; company (caller's `users.company_uuid` via pymysql == channel company) → allow; cross-tenant → refuse; channel with neither variable → **refuse, chosen deliberately** ("uncertainty means do not"); DB lookup failed → unresolved (503 in enforce). `RECORDING_CONTROL_TENANT_GATE` unset = report (one JSON line, request proceeds). Patcher pinned `d40cf81a` → `43463eb7`, marker `MCM_RECORDING_CONTROL_TENANT_GATE_V1`, idempotent, byte-exact rollback, foreign-edit refusal. Harness drives the real handler over loopback with only FreeSWITCH/MySQL stubbed: 21/21; control = the unpatched file lets a cross-tenant start through and records. Pin handed to the orchestrator; owner decides. | customer-account (Section 6) | **TESTED** | `backend-patches/recording-control/tenant-gate/` |

## Freshness

**Cutoff: 18 September 2026.** Nothing on this board has been retested by the
Auditor since it was opened. Every row above is therefore stated at its
*reported* state, and Phase 0 row P0-6 exists precisely to fix that for the
inherited rows. Treat anything without an Evidence cell as OPEN.
