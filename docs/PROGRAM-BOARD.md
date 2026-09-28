# Unified — Program Board

**One board. One row per item. The durable record.**

Opened 18 September 2026. Owner: the account holder. Programme lead: Claude (boss).
Canonical source: `/home/ucaas/mycountrymobile-web` on server 215.

Supersedes the per-area trackers in `docs/` for *state*. Those remain valid as
research and evidence; they no longer carry authoritative status.

---

## Claims — who is working on what

**Add your row before your first edit.** A claim is not a lock; it is how the next
agent finds you instead of rebuilding your work. Remove your row, or mark it done,
when you stop. Canonical format adopted from
`origin/process/claim-protocol-20260923`; evidence for why it exists:
`docs/WORK-REGISTER-2026-09-23.md`.

| Area | Branch | Session / who | Claimed | State |
|---|---|---|---|---|
| Superadmin architecture & build scope | `docs/superadmin-architecture-20260921` | mycountrymobile-web-fc | 21 Sep | in progress |
| **Section 8 — outbound campaigns, the dialler, the outbound recording notice** | `feat/section8-phase2-settings` | outbound campaign sec 8 [527fe1] | **23 Sep** | in progress |

**The campaign/dialler cluster is 18 branches and it now has an owner — this one.**
Measured 23 Sep: all 18 full trees are **distinct**, so no two are byte-identical
end to end. The duplication is one level down — 11 of the 18 share one of only
**three** identical `backend-patches/campaign-api` subtrees
(`8b7a73d6e30b` ×4, `5fa5299e1cd5` ×4, `9fbee0e042b5` ×3), which reads as inherited
history rather than three separate rebuilds of the same thing. Detail below.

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


### Auditor pass THREE — 21 September 2026, 11:25–14:00 UTC

**Cutoff: 21 Sep 2026 14:00 UTC.** Two jobs: verify the deploy that happened, and
audit the on-live website branch (`2b48611f`) and phase two (`d0cc8fd0`). Both
branch heads confirmed against the remote before anything was trusted.

## JOB 1 — the 11:04 deploy is GOOD. No rollback needed.

| Check | Result |
|---|---|
| campaign-api process newer than the bundle | file 11:04:30, pid 458912 started **11:04:35** — newer by 5 s |
| the deployed bytes are the AUDITED bytes | I rebuilt them: my round-two copy (`27bb810a…`) + the three patches = **`f4b2d5e79689a2d38728d8179edb0386`**, byte-identical to what is running. Nothing else was slipped in |
| marks | LRU 2, CROSS_CAMPAIGN 2, DISPOSITION 3, **COMPANY_LINE_CEILING 0** (control — not deployed), invented mark 0 |
| gateway | mark 1/1 in both files; file mtime and process start are the **same second**, so timestamps cannot settle it — the behaviour does: `notes-disposition/summary` **401** (was 404), siblings 401, controls `call-script/unicorn` and an invented route **404** |
| dialler healthy | since the restart: 7 pacing decisions, 2 "claimed lead" lines; and in the DATA, **2 leads with `dialerClaimedAt` after 11:04:35** (control: 228 before). 12 campaigns PROCESSING |
| no new runtime errors | TypeError, ReferenceError, "Cannot read properties", "is not a function", callerIdLastUsed, callerIdTick, cross-campaign, contact_attempts, "Time zone name must be", "outcome not applied", "tick failed" — **all 0**, in the post-boot stdout slice and across the whole stderr file. **Positive controls fire**: 633 `Error` lines and 72 stack frames in the same file, so the scan can match real errors |
| `contact_attempts` | **exists, 0 rows, indexes `company_uuid_1_phone_1_window_key_1` and `expires_at_1`** — exactly the round-two prediction: the collection and its indexes appear even though **0** companies have a cap (control: 9 settings rows). Harmless; the handover sentence "nothing is written" is still wrong |

**A correction to my own round-one method, recorded because it nearly misled me:**
my first log scan filtered on an ISO timestamp prefix and returned 0 for everything
— pm2's logs carry no timestamps. The control (2,968 pacing lines whole-file)
exposed it. Anchoring on the last boot banner, and proving the new pid appears in
that slice and not before it, is what made the zeros mean something.

## JOB 2 — the website branch and phase two

| Item | Verdict | Evidence + control |
|---|---|---|
| Website branch `2b48611f` | **CONFIRMED — SAFE TO PUBLISH** | `git diff a1c42fa HEAD -- src` touches 16 files, all Section 8. I read **every deleted line outside the three retired files** — 26 of them, each one a Section 8 replacement I recognise from rounds one and two. **Nothing of Section 7 is reverted and no route is lost.** Compliance conflict: the live lineage's sticky header survives (3 occurrences on `a1c42fa`, 3 on HEAD, **2** on the old phase-one branch — so the live version really was the base), and the basis feature came across (`abandonRateBasis` 5, `basisText` 8, `setBasis` 2; all 0 on `a1c42fa`). Router: **0 declared-but-unused consts** (control: `<Campaign />` 1). Core gate exit **0**; typecheck **0 errors in both projects** |
| Round-two fix: the silent rewrite to 20 | **CONFIRMED** | stored 0 → loads **0** → edit saves → payload `max_lines` = **0**. Stored 5 preserved. NEW with 0 REFUSED; EDIT with 0 saves; **blank REFUSED in both modes**; NEW with 20 saves |
| `patch_company_line_ceiling.py` | **SAFE TO APPLY** | Not "only 50→200" as described — it gained a **third anchor** and writes `state.effectiveMaxLines`. All three anchors match **exactly once against the bundle now running on 181**, idempotent, 124 modules re-parse. Default 200; override wins; capped 500; fails open at 0. Both boards render ` of N lines` only when `> 0`, never "of 0" |
| `patch_company_total_lines.py` | **SAFE TO APPLY** | `this.states` is the real registry (14 uses); `linesInUse()` is on `CampaignLiveState`; `perTickCap` has **2 occurrences, both in pacing**, so setting it to 0 has exactly one effect — `computeLinesToOpen` returns 0 — and no side effect. Applies cleanly with the ceiling patch in **either order**. Off until a company sets a number |
| `patch_predictive_needs_message.py` | **SAFE TO APPLY** | Anchor once against the live bundle, applies, idempotent |
| `patch_company_campaign_limits.py` | **SAFE TO APPLY** | Both anchors once against the live bundle, applies, idempotent |
| `patch_disposition_outcome_b.py` | **SAFE TO APPLY** | All five anchors — including the long single-line `SET_ANCHOR` written by patch A — occur **exactly once** in the live bundle (control: invented anchor 0). It **refuses a bundle without patch A** (exit 2 on the pre-deploy bundle, exit 0 on the live one). `main()` checks the prerequisite and all five counts **before** any write and writes the file **once**, so a partially-applied state is impossible |
| `patch_upload_header_aliases.py` | **NOT SAFE** | Scoping is proven: after applying, **only `LeadRepository.ts` differs**; `DncRepository.ts` is byte-identical; 124 modules before and after. (The docstring says the csv-parser call appears in "four modules" — it is **two**.) `mapHeaders` **does** reach the `headers` event in csv-parser **3.2.1**, the version on 181. **But the alias table loses data.** Executed against the real library: `Phone,Name,First Name` → row `{phone, firstName:"Jane"}` — **"Jane Doe" is gone**; `Phone,Mobile` → `{phone:"+15550000002"}` — **the Phone column is lost and the second column wins**. The XLSX path (`canonicalUploadRow`) keeps the loser under its own header and picks the **first**, so the same spreadsheet saved as .csv and as .xlsx **imports different phone numbers** |
| `patch_outbound_channel_limit.py` | **NOT SAFE — cannot be verified from here** | Its dialplan anchor `onnet = onnet_leg(dest, caller_id, caller_name, params)` appears in **no `dialplan_service.py` anywhere on this machine**, including the `running/` fixture shipped beside it (0 occurrences; control `fraud_guard = []` → 1 in that same file). The string exists only inside two other patch scripts. `patch_onnet_routing.py` is what introduces it — so that patch is an **undeclared prerequisite**, and unlike `patch_disposition_outcome_b.py` (which carries a `REQUIRES` guard) this one declares **none**. The switch is a host I have no access to, so nobody here can show the anchor will match the deployed file |

**Scope note:** the Auditor changed no application source, no patch and no config.
Nothing was written on 181 outside `/tmp`, and that was removed. The only file
written in this pass is this board.
---

## Platform account (PA) — claimed by Claude, 21 Sep 2026

Builds `docs/SUPERADMIN-HANDOVER-PACK.md`. Contracts and lane split:
`docs/PLATFORM-ACCOUNT-BUILD-PLAN-2026-09-21.md`. Claude builds; Codex or the
Auditor reviews. 181 is read-only for every lane. Nothing here is deployed.

**Audited independently 22 September 2026 — `docs/PA-AUDIT-2026-09-22.md`.**
Freshness cutoff **2026-09-22 14:05 UTC**; nothing has been rechecked after that.
The strongest state anything can hold today is **CONFIRMED (staging, 215)** —
the builder's proof reproduced with its control, by the auditor, on the staging
stack. `LIVE VERIFIED` is impossible: nothing is deployed. Two findings sit
above every row:

1. **Production 181 is being hand-patched while this programme is audited.**
   85 of 543 `default-api` dist files changed after 21 Sep, 22 of them at
   2026-09-22 13:03:43 with a restart at 13:05:32, and the live dialplan router
   was hand-patched at 2026-09-21 14:02:59. Any evidence measured on 181 has a
   shelf life of about a day. Re-take every base on the day of a deploy.
2. **Three of the four new repositories have no git remote at all** —
   `platform-api` (30 commits), `metering` (6), `dialplan-router` (3) — and
   neither the admin-gate nor the console branch has been pushed. The entire
   build exists on one disk. **Gate 1 fails for every lane except PA-5 and
   PA-10, so no row is finished.** Backup comes before testing.

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| PA-1 | platform-api skeleton + platform identity (keys, roles, grants, scope, MFA, audit, approvals, impersonation) | Claude / security-engineer | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit.** Re-confirmed at new HEAD `9f8784e` (was `7b71696`). Re-ran everything from a clean database: **735/735 tests** (334 unit + 401 integration — exact match), `proof:all` **10/10** each with its control. D-PA1-1 fixed: grants script now covers **74 of 74** tables exactly (set comparison, zero missing, zero extra, verified myself). Authz HASH `9c976750…` recomputed independently from the six source files, matches. Migration reversibility (up/down/up) proven by me. **Gate 1 still NOT MET — no git remote at all.** Not deployed |
| PA-2 | default-api admin gate over the admin routes (130 live, registry covers all 130); D-1; D-4 auto-recharge replay | Claude / fullstack-engineer | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit after D-PA2-10, `docs/PA-AUDIT-2026-09-22.md` §"PA-2 re-audit after D-PA2-10", branch HEAD `bcd5229`.** D-PA2-10 genuinely fixed, reproduced against a **fresh copy of 181's dist that I pulled myself** this session (never the builder's fixture): my own `build_live_fixture.ts` run wrote 130 routes; `liveRouter.test.ts` against that copy — **BOOT OK, mountedCount 130, 0 problems.** Control (invented route on a copy) → `BOOT REFUSED` exactly as expected. A second control (deleting the duplicate `.use()` line) does **not** give "127 and still OK" as predicted — it is `BOOT REFUSED` instead, because `routePermissions.ts` now statically expects those 3 routes; filed as new **D-PA2-11 (LOW)**, a future-fragility note, not deploy-blocking, since today's live shape matches exactly. S2 sweep over all 130 (128 gated) reproduced via `gate.test.ts`'s real-HTTP sweep: customer/no-token → 401 on every gated route, `read_only` → 403 on every mutating route and 200 on every non-mutating route, invented → 404. The three `/company/site...` routes carry `company.view`/`company.edit`/`company.edit` exactly as documented. Authz HASH `9c976750…` recomputed independently from a clean `git archive` of platform-api `main@9f8784e` (not a working tree) — identical, `diff -r` zero differences. Patcher fully reproduced on my fresh copy: `--check`/`--apply` md5s match the README exactly, `node --check` clean on all files, second apply byte-identical with no new backup, rollback restores originals via the manifest. Atomicity **14/14** and MySQL integration **10/10** both passed on my own throwaway container (`pa-audit-pa2-mysql`, 215, removed after). All 97 `test()` calls across the 10 test files + atomicity's 14 = **111**, reconciling that figure; `tsc --noEmit` 0 errors. The builder's disclosed gap (`src-routes.json` stale, "13 live-but-not-in-source" may overstate by 3) verified directly against this checkout's own source — correct, and it's a documentation fixture, not the runtime registry, so it doesn't affect this row. **Gate 1 still NOT MET** — `origin` configured but `git ls-remote` fails host-key verification from 215. Not deployed; 181 read-only all session |
| PA-3 | Switch refuses suspended / restricted / empty-wallet companies; emergency numbers first and never refused | Claude / voip-engineer | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit.** dialplan-router `1c6258c`, call-manager-api `cd377b9`, fs-xml-api `bebdf30`. D-PA3-1 fixed: new `PROVEN_SHA256` mechanism — applied the **pre-fix commit's** patcher against a copy of today's live 181 file (`b3ecd55f…`, unchanged) → `REFUSING: build_user_dialplan appears 0 times`; applied the **current** patcher against the same bytes → all 11 post-conditions pass. D-PA3-2 fixed in all three components — **Go toolchain now present on 215**, `go test ./... -race` in call-manager-api: all pass, 19/19; fs-xml-api `go build ./...` fails on the known private import exactly as expected, `go build ./internal/...` succeeds, `go test ./internal/... -race` passes 22/22, including tests proving emergency is unaffected by the mode. `DEPLOY-ORDER.md` confirms the step-3 ordering risk is fixed. D-PA3-3 fixed: `1000`/`01000`/`001000`/`1911` no longer match emergency in any of the three implementations; `911`/`0911`/`00911` still do. dialplan-router suite now **100/100**. Emergency routing on live 181 **still does not work** — re-verified, correctly labelled HONEST, never CONFIRMED. One LOW defect remains (stale comment, cosmetic). **Gates 1–3 still NOT MET.** Not deployed |
| PA-4 | Metering scripts under version control; carrier kept; inbound and message meters; cost rows; per-company charging | Claude / fullstack-engineer | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit after D-PA4-11, `docs/PA-AUDIT-2026-09-22.md` §"PA-4 re-audit after D-PA4-11", `58635c6`** (one commit ahead of `a6a0116`, still no remote). D-PA4-11 genuinely fixed: `usage-meter.py:509-513` no longer filters `deleted_at` in the company SELECT; a deleted company is metered once `schema/006`'s `company_deleted_at` column exists, calls placed after deletion are flagged in the run output, and a deleted company with no plan/rate card lands `UNRATED` with a reason, never a guessed rate. Reproduced with my own fixture (distinct company-deletion timestamp and call uuids from the builder's test) on `pa-audit-pa4-mysql` (215, throwaway, removed after): all 4 seeded calls metered, post-deletion call flagged verbatim in stdout. **Control that makes it conclusive:** cloned the repo, checked out the pre-fix commit `a6a0116`, applied every migration including `006` on a second throwaway container (`pa-audit-pa4-old`, removed after) so the column existed, ran *that* commit's script against the identical fixture plus a live control company in the same run — the deleted company's calls were metered **0 of 2**, the live company's call was metered **1 of 1**. Isolates the fix to the code change, not the migration. Pre-migration behaviour unchanged: reproduced separately (no crash, returncode 0, company skipped) matching the old bug exactly. Migration `006` reversible: up → down → up verified by me directly on a from-scratch container. **78/78 tests, 0 skipped**, exact match to `HANDOVER.md` (74 `def test_` plus 4 from existing `pytest.mark.parametrize` multipliers, arithmetic checked). Commit-1 files (`cdr-ingest.py`, `usage-meter.py`) still byte-identical to `/opt` on **181**, re-verified fresh. **181, read-only, re-derived from scratch: 11 soft-deleted companies, 4 with billable history — Capanicus 26, TestersCompany3 6, TestersCompany6 2, Code Garage 1 = 35 calls, all before each company's own deletion (0 after)** — exact match, control: the other 7 soft-deleted companies' identical query returns 0. Earlier fixes (D-PA4-1 recheck-window, D-PA4-2 atomic install, `reconcile_ledger` void/restore/reverse) re-checked inside the same clean 78-test run at this HEAD, unchanged. No new defect falsifies this row's Evidence cell. **Staging only — nothing installed on 181, Gate 1 still NOT MET (no remote), `schema/006` never run against real rows.** Not deployed |
| PA-5 | Reconciliation table: branches, bundles, staged patches — live / superseded / wanted | Claude / auditor | **CONFIRMED (staging, 215) at this cutoff — NEEDS RETEST again** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit.** Re-checked ~16:04 UTC, 1h40m after the same-day "NEEDS RETEST" note. Table's own count and method not re-derived (unchanged since this morning); freshness re-measured on **181**: **89 of 543** dist files changed since cutoff (was 85), **27** new `.bak*` files (was 26), `default-api` total restarts **587** (was 586 this morning, 543 in PA-10's own figure), `AuthController.js` mtime unchanged at 09:15:41. `MCM_TENANT_BIND_LOOPBACK_V1` still absent (control: same-file grep for `require(` = 60) — **L003 still open**. Local `curl 127.0.0.1:3001`/`3031` on 181 itself both answer 404 — genuinely alive and loopback-bound, resolving the prior caveat. Drift is small and monotonic, confirming the pattern a third time. Must be re-run on the day of any deploy it is used to justify |
| PA-6 | Cost, price book, plan and rate versions, bulk rate import | Claude | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit.** Re-confirmed at new HEAD `9f8784e` (was `7b71696`). Immutability triggers still **22/22**, unchanged. **D-PA6-1 fixed:** direct code diff shows `margin.totals` is now typed `MarginTotals | null` and set to `null` (not a zero block) when unavailable, with cost/margin fields explicitly `null` even in the partial-coverage branch while revenue is still reported; `pa6-margin` suite passed inside the clean 401/401 integration run. **Gates 1 and 2 still NOT MET.** Not deployed |
| PA-7 | Invoices, dunning ladder, credits with approval, revenue metrics | Claude | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit, `9f8784e`.** D-PA7-1 fixed: migration `402_invoice_one_per_period.sql` adds a generated `billable` column (1 while counting, NULL once void) plus `UNIQUE(company_uuid, period_start, period_end, billable)` — MySQL permits duplicate NULLs, so this is "at most one non-void invoice per period, any number voided." `invoice_run_company.state` gained `already_invoiced` as its own value. I proved the migration reverses and reapplies cleanly myself (up/down/up on a throwaway container). `int-audit-2026-09-22.test.ts` (13/13) and `pa7-*` suites passed inside a clean 401/401 integration run, including the specific regression test for this defect. **Gates 1 and 2 still NOT MET.** Not deployed |
| PA-8 | Rollup reporting, support console, fraud alerts, compliance, provisioning state machine | Claude | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit.** Re-confirmed at new HEAD `9f8784e`. Connection-ceiling code (`ROLLUP_TENANT_CONNECTIONS=2`) untouched by this fix round, still sound. **D-PA8-1 fixed:** direct code diff of `src/middleware/audit-writer.ts` shows `outcomeFor()` now derives strictly from the final HTTP status rather than trusting the gate's declared value; `src/modules/compliance/index.ts` now calls a new `recordRefusal()` explicitly on handler denial — the exact case the original cross-tenant-recording reproduction hit. `int-audit-2026-09-22` and `pa8-compliance` suites passed inside the clean run. **Gates 1 and 2 still NOT MET.** Not deployed |
| PA-9 | Console screens for all of the above; D-2 sign-out on 401; D-5; D-6 | Claude / ui-engineer | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit, `82a45ac`.** D-PA9-1 fixed: `AiUsage.tsx` plus 8 more renderers now use a real `moneyFigure()` type guard (`typeof value !== "number" && typeof value !== "string"`, checked before any coercion) and a shared `HonestCell`; whole-tree grep for `$0.0000` finds only 2 hits, both in comments describing the fixed bug; independent tree-wide spot check beyond the 9 cited files found no live reachable regression. D-PA9-2 fixed: all 3 axios instances now stamp `config.mcmClient`, replay actually re-sends or shows an explicit error — proven with an old-tree/new-tree control (4 assertions fail on the pre-fix tree, 0 on the current one). D-PA9-3, D-PA9-4 fixed. **564/564 tests, `tsc` 38 errors, build chunk 8,716,486 bytes — all exact matches.** Caveat unchanged: nothing has ever run in a real browser. **Gates 1, 2, 4 still NOT MET.** Not deployed |
| PA-10 | Security, load and stress harness on a staging stack that is not 181 | Claude / security-engineer + auditor | **CONFIRMED (staging, 215)** | **Auditor, 22 Sep re-audit, `docs/PA-AUDIT-2026-09-22.md` §Re-audit, this branch's HEAD.** All three stated corrections verified present in the scripts themselves, not just their output: baseline (`baseline-181.sh:135-138`) now cites D-PA10-1 by number and refuses to call a short window "stopped" (ran it: correctly FAILS its own 120-minute precondition rather than guessing); L1's label substitutes the real container name; S10 computes its combination count rather than hardcoding 128. Ran `tests/platform/run-all.sh` in full myself: **8 of 13 sections PASS** (s1, s2, s3s4, s7, s9, s10, l1l4, f); **5 FAIL, every one a genuine finding, not a broken check** — s5 (3 unauthenticated ports on 181, pre-existing infra), **s6 (two real committed secrets in `wt-platform-account` itself — see D-S6-1, HIGH, flagged separately)**, s6-181 (43/73 world-readable `.env.bak` files, 121 hand-patched files today, pre-existing), l5 (console chunk still over vite's warning line, known/unchanged), baseline (correctly refuses to conclude "stopped" — the fix working as intended). **Gates 1 and 2 still MET** (the one pushed lane). Not deployed |

---

## Section 8 — outbound campaigns and the dialler — claimed by Claude, 23 Sep 2026

**Claimed late, and that is the finding.** This area has been built since 21
September with **no row on this board**. `D14`, `D18`, `D19`, `D21`, `D23` return
**0** on every copy of the board (control: `P1-9` returns 5). Two collisions
followed that a board claim would have prevented, and both were found by messaging
another session rather than by looking first:

1. Three parties patched `campaign-api`'s bundle in three days with no lock.
2. Half of the six tenant-isolation items I was about to hand over as fresh work
   were **already built** by Lane K, and each document had caught a different one
   of two twin `delete-did` routes.

Branch: **`feat/section8-phase2-settings`** (one branch, pushed on first commit).
Claude builds; the Auditor confirms. Nothing in this area is deployed since 21 Sep.

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| S8-1 | Security fix to my own deployed defect: `if (outcomeName && phoneDigits)` lets a 1-digit phone mark ~a tenth of a company's leads COMPLETED. Intra-tenant, total within a company | Claude / fullstack | **CLAIMED — staged on 181, not applied** | `patch_disposition_outcome_guard.py` sha256 `9e0f9d7325f92781`, staged `/root/s8/`. Dry-run on a copy of the live bundle: 3 anchors once, 124 modules re-parse ALL OK. Expected patched sha256 `0ea15c91d96e1b52`. **Never fired:** `[disposition]` 0 against `[dialer]` 163. Owner runs the apply; my session refuses writes to running production |
| S8-2 | **The outbound recording notice wedged carrier legs.** Two faults: the announcement ran inline in the answer hook and blocked, racing the bridge hand-off; and `export` armed it on the agent's own leg too | Claude / voip | **MECHANISM CONFIRMED by Section 7, 24 Sep — NOT LIVE VERIFIED** | **Set by the auditor, not by me.** Section 7 re-measured everything independently rather than inheriting my numbers or the orchestrator's, ran its invented-marker control FIRST, and counted **9** armings of `nolocal:execute_on_answer` since fs-xml-api restarted onto the fixed file — matching mine exactly. **It then went further than I did, and its method is the better one:** it read the running source and established that both builders of the outbound notice branch on `direction == "outbound"` unconditionally and always return the `export`/`nolocal:`/`::` form, so **there is no code path that can produce the blocking `playback` today.** That is "the code cannot produce it", not "I looked and found none" — a structural proof where mine was an absence of evidence. Also confirmed: `show channels` holds **2** rows, both created 23 Sep 11:59:14, pre-fix, one carrying caller ID `+12135107512` — so they are very likely the literal incident that motivated the fix, still sitting there untouched. No third channel, no growth. **Ceiling stated by the auditor:** it does not confirm a customer heard the notice or that an agent's leg stayed clean on a call it did not observe end to end. Only a person on a real call closes that. Digest md5 `a4a70acb`, agreeing with the orchestrator — no conflict. `docs/DEFECT-RECORDING-NOTICE-ORPHANS-CARRIER-LEGS-2026-09-22.md` |
| S8-3 | Six campaign-api patches proven against the live bundle, none deployed | Claude / fullstack | **CLAIMED** | `HANDOVER-SECTION8-PHASE2-2026-09-21.md`; 51 behaviour checks. Auditor pass three marked 6 SAFE and `patch_upload_header_aliases.py` / `patch_outbound_channel_limit.py` NOT SAFE; both since fixed and re-proven |
| S8-4 | `/opt/did-inventory/stock-inventory.js` was in **no repository** — it buys numbers and spends real money | Claude / fullstack | **DONE 23 Sep** | Now `ops/did-inventory/`. Verified by cloning the branch back off GitHub and matching sha256 against 181: `75ba11303e713ad3`, `8be662a2a6f49492`. No hardcoded credentials (searched, with a positive and an invented control) |
| S8-5 | Number lifecycle mapped end to end; `did_numbers` separates tenants by a `company_uuid` column alone | Claude / fullstack | **CLAIMED — see Lane K** | `docs/NUMBER-LIFECYCLE-MAP-2026-09-22.md`. **Half already built by Lane K** (`security/lane-k-tenant-isolation-20260920`). Addendum records the twin-route gap and `addDidToReceptionist`, the seventh path neither document carried. Reported by the `lane-u` session, CLAIMED not CONFIRMED, nothing tested cross-tenant |
| S8-6 | Nothing in Section 8 is **LIVE VERIFIED** | Claude | **OPEN** | No real call has tested any of it. The owner's test number `917867869278` already has **six wedged legs** from their own account, so a call before S8-2 is deployed is a thirteenth stuck channel, not a test |

**Convention I broke and have now met:** `da36dcd6` ("every backend patch script
dry-runs with no flag") edits
`backend-patches/fs-xml-api/apply-recording-announcement-and-coverage.sh` — a file
I edited — and **my branch does not contain it**. Found by `git merge-tree`, not by
being told. See the note below.

### The look-before-you-build check, run 23 Sep 2026 — what it found

Run because the owner said one step would have prevented every collision so far.
They were right. `git fetch`, branches from the last seven days, who has touched my
files, then `git merge-tree` against the candidates. It took minutes and found
three things that messaging other sessions had not:

| Finding | Detail |
|---|---|
| **`git fetch` itself fails** | `fatal: failed to write object` — root-owned folders under `.git/objects`. **So any branch list taken without noticing that is stale.** Worked around with a private object store; the real fix is the chown in [[root-owned-git-objects-block-commits]] |
| **A convention I broke** | `da36dcd6` "every backend patch script dry-runs with no flag" edits a file I edited, and **my branch does not contain it**. My branch has no `backend-patches/patch-guard.sh` and neither enforcement test. `merge-tree` shows the installer **auto-merges clean** and the result carries both the guard and my `nolocal:`/`::` fix (`bash -n` OK, 0 conflict markers, control passed) — so the fix is to merge, not to hand-add the lines, which without the guard file would break the script |
| **An add/add conflict — somebody already built what my branch carries** | `docs/BUILD-TENANT-SCOPING-2026-09-20.md`. Two commits with the **identical subject line**, `9052a97e` (20 Sep) and `d3f217ff` (21 Sep). My branch has a **54-line** version; theirs is **583 lines**. Theirs supersedes mine and the merge resolution is to take theirs. Not my lane — flagged here rather than edited |

Only **one** commit outside `main` has ever touched the recording-notice files
(`da36dcd6`). It appears in 19 branches through shared history, which reads as 19
collisions until you exclude what is already in `main` — the count that matters is
one. Control: the same query over `backend-patches/campaign-api/*` returns the five
real commits, so the method discriminates.

**The rule, for anyone after me:** fetch, list the last seven days, check who
touched your files excluding `main`, claim your area here **before the first
edit**, one branch per area pushed on the first commit, and run `merge-tree`
against the other candidate before opening a pull request. An add/add conflict
means somebody already built it.

### Campaign/dialler duplication, measured 23 Sep 2026

Asked for by the programme orchestrator. **Read-only: nothing deleted, nothing merged.**

18 branches match campaign/dialler/section-8 by name. Two measurements, because
they answer different questions:

| Measure | Result |
|---|---|
| Distinct **full** tree hashes | **18 of 18** — no two branches are byte-identical end to end |
| Distinct `backend-patches/campaign-api` subtree hashes | **11 branches collapse into 3** |

The three shared subtrees:

- `8b7a73d6e30b` — `docs/campaign-module-audit-build-20260921`, `docs/section-08-concurrency-dialler-20260921`, `feat/duty-on-campaign-workspace`, `fix/phone-inpage-micro-dialer-20260922`
- `5fa5299e1cd5` — `integration/dialer-15sep`, `lane/dialer`, `lane/dialer-audit`, `lane/dialer-truth` (these three lanes also share a `docs` subtree, `54f33cb09ba7`)
- `9fbee0e042b5` — `feat/campaign-skill-routing`, `feat/campaign-truth`, `feat/dialer-web-fixes`

**This does not reproduce the claim that two sessions produced byte-identical
output.** At whole-tree level nothing is identical. What the numbers support is
shared *inherited* history in that subtree, which is a different and much cheaper
problem than three rebuilds. If the register's claim rests on a narrower path than
`backend-patches/campaign-api`, name the path and I will measure that instead —
it was measured with `git rev-parse <branch>:<path>`, so it is exact for whatever
path is chosen.

### CC-9 capture chain, resolved 24 Sep 2026 — working as designed, with a product question

Handed over by the programme orchestrator as "a production DID's routing fallback
moved between 23 Sep 14:20 and 24 Sep 07:18". **It did not move. It stopped falling
back, because a campaign was started at 03:30:01 on 24 Sep.** Read-only throughout.

`+12244511273` (row 84, company `1dccbdd9…`) is captured in a nested chain:

**Inbound - SalesTeam (ext 9288) ← neel (ext 6397, COMPLETED) ← rahul (ext 9183, PROCESSING)**

| Record | Store | Timestamp |
|---|---|---|
| `did_numbers` row 84 | MySQL | created 15 Sep 10:23:03 · **updated 17 Sep 05:52:32** — a week before the window |
| campaign `rahul` | Mongo | created **17 Sep 05:52:31** · **updatedAt 24 Sep 03:30:01** — inside it |
| campaign `neel` | Mongo | created 16 Sep 11:09:22 · updated 16 Sep 11:19:39 — outside it |

rahul's creation and the DID row's write are **one second apart**: creating that
campaign is what captured the number.

**The load-bearing fact in the handover was wrong.** It was relayed as "one PAUSED,
one COMPLETED". `rahul` is **`campaignStatus: PROCESSING`** with
`settings.inbound.route_number: true`, so `campaign_routing_in_force()`
(`dialplan_service.py:5551`) keeps the number and logs nothing. The two observed
log lines were from *before* 03:30.

**Behavioural confirmation, which is what makes it conclusive:**

| | Release lines for these two queues |
|---|---|
| Before 03:30 on 24 Sep | **56** — 28 for neel's queue, 28 for rahul's |
| After 03:30 | **34**, and **neither queue appears at all** |
| Control | 300 dialplan requests since 03:30, so the log is still being written |

An absence established the only way an absence can be.

#### The product question — OPEN, for the owner

**`rahul` runs until 2026-10-16.** For three weeks, anyone ringing that number
reaches a **bare campaign queue** (ext 9183, `cc_call_timeout=30`, no greeting, no
hold music) instead of **Inbound - SalesTeam** (ext 9288, greeting, hold music,
callbacks, `cc_max_callers=5`, announce intervals).

Not a bug. The question is **whether anyone intended that starting an outbound
campaign silently redirects that number's inbound calls for a month.** Owner's
decision; not mine and not the orchestrator's.

**Bound, unsoftened:** **no real call reached that number in either window** —
every log line is a probe. Impact so far is nil, the inbound path has never been
exercised by an actual caller, and nobody would have noticed if it *were* wrong.

#### The trap that cost Section 6 the answer

`did_numbers` is a **MySQL** table; `campaigns` is a **Mongo** collection — and
**both databases are named `mycountrymobile_db`**. A probe in the wrong engine
returns nothing and looks exactly like "no such record". One feature, two stores,
one name. Same failure shape as searching in the wrong vocabulary, and it belongs
next to that rule in the working agreement.

### S8-3b scope note and a new row, written 24 Sep 2026 — `show channels` is fiction

Two things established while re-measuring the orphan rows, both correcting a
premise I was handed and one correcting my own.

#### S8-7 (new) — `show channels` misleads every reader. **OPEN — reporting defect, not a call-path defect**

| | |
|---|---|
| Wrong conclusions it has produced in two days | **four** |
| Mine | "40 of 42 live channels are wedged" — really **17** real of 46 rows, a figure 2.4x too high, already escalated to the owner before I caught it |
| The orchestrator's | "31 sitting in playback", "34 older than a day", and a *rate* inferred from a 2-row snapshot whose rows were 21 hours old |

**Anything that reads a raw channel count for capacity, billing, or a "lines in
use" display is reading fiction.** On 24 Sep, **2 of 2** rows on the switch were
sessions that no longer existed.

**Fix it where numbers are DISPLAYED, never where calls are GATED.** A
`uuid_exists` filter on the call path was scoped and **refused**: it fixes nothing,
adds a per-call round trip to the switch on the inbound critical path, and
introduces a fail-open question where none exists today.

The discriminator, for whoever builds the reporting fix: `uuid_exists <uuid>`
returns `true` for a live session and `false` for a dead row, corroborated by
`uuid_dump` returning `-ERR No such channel!` for the latter. **It needs a positive
control every time** — an invented uuid also returns `false`, so a `false` alone
proves nothing.

#### S8-3b — the note to carry, while it is cheap

**The inbound ceiling is NOT affected by this and must not be "fixed".** It counts
`mod_hash`, not rows: `channel_limit.py:limit_actions()` emits
`{"application": "limit", "data": "hash company_channels <uuid> <allowance> !USER_BUSY"}`,
applied at `dialplan_service.py:6293`, and mod_hash increments on the way in and
**releases on hangup**.

Proven with a control that fires, 24 Sep:

| Company | State | `limit_usage hash company_channels` |
|---|---|---|
| `feacd88e` | live inbound call | **1** ← positive control |
| `33e9281b` | live outbound call | 0 (the ceiling is on the inbound path only) |
| `97c247e7` Sk3Group | **2 orphan rows, 0 live sessions** | **0** |

So the counter released for the dead sessions even though the rows persist.
**Orphan rows consume no capacity and no call is refused because of them.** The
claim that they do was relayed to me as established fact inside an instruction to
build; it was never verified against the code.

**What this means for the outbound ceiling that does not exist yet:**
`company_outbound_channels` is unbuilt. **Build it on `mod_hash`, exactly as the
inbound one is built, and it inherits none of this. Build it by counting rows from
`show channels` and it inherits all of it** — refusing legitimate calls against
sessions that ended hours ago. That sentence is the whole point of this note.

**Two method notes from the same measurement, both mine:**

1. I read Sk3Group's `0` and nearly reported it as proof the counter releases. It
   was not: an invented uuid returns 0 and an invented realm returns 0. It became
   evidence only when a real company with a real call returned **1**.
2. I nearly reported that the ceiling is **not applied at all** — `"limit"` occurs
   **0** times in the generator, against a control of **314** for `"application"`.
   It *is* applied; the string is built inside `channel_limit.py`, and the import at
   line 24 is what caught me. Twice in one measurement a zero was not what it looked
   like.

### S8-8 (new) — the CDR tag defect I introduced. **BUILT, TESTED, NOT DEPLOYED**

S8-2 works exactly as audited **and** it destroyed call records for two days. Both true.

The variable `nolocal:execute_on_answer` is written into the CDR **as an XML tag
name**. A colon is a namespace prefix; `nolocal:` is undeclared, so the parser
rejects the whole document — `ParseError: unbound prefix`.

| Measured in `/opt/call-recordings/cdr`, 24 Sep | |
|---|---|
| CDR files | **22** |
| containing `<nolocal:execute_on_answer>` | **22** |
| parsing cleanly | **0** |
| first affected | **23 Sep 12:50** — 14 min after S8-2 deployed at 12:35:56 |

**My correction to the report, which enlarged it:** the 22 are **not** 11 calls × 2
legs. All 22 are `a_<uuid>` A-leg files — **22 separate calls**, 12 answered and
**10 never answered**. The `export` sets the variable at *call setup*; the playback
only fires if the far end answers. **Ten calls that never connected, and never
announced anything, still had their record destroyed — the damage scales with
outbound ATTEMPTS, not announcements.** Confirmed independently by the
orchestrator, whose control was that the *processed* directory carries both `a_` and
non-`a_` files in near-equal numbers, so 22-for-22 is a signal and not a naming
artefact.

**The fix: `_nolocal_`, not a rename.** FreeSWITCH accepts both spellings at both
call sites with identical effect — `switch_channel.c:1326` (local set) and `:1282`
(strip on export). So `_nolocal_execute_on_answer` still exports the clean
`execute_on_answer` to the carrier leg, still cannot trigger the A-leg hook
(`switch_channel_execute_on` matches from the *start* of the name), and **is a valid
XML tag name**. Proven: the colon form raises `unbound prefix`, the underscore form
parses.

`backend-patches/fs-xml-api/patch_recording_notice_xml_safe.py`. **17 behaviour
checks** — and the test now **asserts** the invariant rather than commenting it:
*no exported variable name may contain a colon, and each must be a tag name the
parser accepts*. That assertion would have caught this before it shipped.

**Ordering changed on my recommendation and the orchestrator agreed: this goes
BEFORE S8-1.** S8-1 closes a hole that has never fired; this is destroying real
records at roughly eleven a day. A latent hole and an active bleed are not the same
urgency.

**Three things this does NOT do:** it does not repair the 22 on disk (scoped
separately — a fix that also migrates data is two changes wearing one coat); it does
not address **`cdr-ingest` exiting status 0 while reporting `inserted: 0,
unparsable: 22`**, which is the more dangerous defect, is not mine, and which my fix
would *hide* — tracked as its own row above this one; and it is **not** the cause of
the larger recording gap.

### S8-9 — my 26%-arming hypothesis: **REFUTED. Do not build on it**

I proposed that a default-off person node was suppressing recording platform-wide,
and named the test that would kill it: *do the armed calls belong to the four
`apply+locked` companies?* The orchestrator ran it on their data.

**4 of 177. Not ~all.** 173 armed A-legs are at companies on neither list, and the
two largest contributors — **81** and **55** calls — are at tenants that appear on
neither. Their control: 46 unarmed A-legs sampled, 0 with no domain extracted, so
the method works on both populations and the 4 is real.

**So something else is doing almost all of the arming, and it is unknown.** On-demand
recording, a queue or campaign-level setting, or `recording-control` arming on
request are candidates. **Nobody has looked, and the board should say cause unknown
rather than carry a plausible story.** Whoever chases it starts from those two
tenants. **Not Section 8's.**

### S8-10 — what survived the refutation, and it is the bigger finding. **OPEN — product question first**

| | |
|---|---|
| users on the platform | **4,198** |
| carrying a `settings.recording` node | **4,176** (99.5%) |
| of those, `automatic.enabled = false` | **4,172** |
| genuinely opted in | **3** |
| `apply` flag on the user node | **NULL**, every one |

`resolve_policy_node()` checks `apply` for **company** and **office**. **For the
user it does not** — `elif user_node is not None: value, source = user_node, "user"`
is unconditional. So a node that 99.5% of users carry, almost certainly written at
signup rather than chosen, **silently outranks an administrator's explicit company
setting.** Only `apply+locked` companies escape it: **4 of 84 tenant databases**, of
which one has `automatic.enabled` false, so **three can ever arm**.

**How it got there, recorded without blame because it is the week's recurring
error, not carelessness:** P1-9 (20 Sep) fixed a real bug — people's genuine
opt-outs were being discarded. Its exposure was measured as **21 deliberate opt-outs
across 8 tenants**. What it actually governs is **4,172 people who never chose
anything**. **The distinction between "a node exists" and "a person chose something"
is invisible until you count both, and nobody counted the second until today.**

**This is a product question before it is a code one:** *should a default-populated
person node beat an explicit company setting?* That answer decides whether the change
belongs in the resolver, the signup default, or a migration. **Not Section 8's to
choose, and not the orchestrator's.**

### S8-10 UPDATE — the mechanism is CONFIRMED, the refutation withdrawn, and I found it the hard way

The orchestrator withdrew its refutation of S8-9/S8-10. **The person-layer mechanism
is the cause**, established from the switch's own decision log rather than from
database archaeology.

**Verified independently by me after the withdrawal** — because a correction that
favours my own finding needs the same control as one that refutes it, and this one
favoured me:

| Since 23 Sep 12:00, `"recording policy resolved"` | count |
|---|---|
| `source=user, mode=off` | **316** ← 81% |
| `source=company, mode=off` | 48 |
| `source=user, mode=all` | 23 |
| `source=company, mode=all` | 5 |
| **total decisions** | **392** |
| CONTROL `dialplan request` | 915 |
| INVENTED control | 0 |

Matching the orchestrator's 315 to within the one decision that happened between
our two readings. **The person layer switches recording off on four calls in five**,
and that layer is the seeded template carried by 4,172 of 4,198 people.

Section 6 independently found the by-day cliff at the thirteen record-everything
companies: **11.1% missing on 20 Sep, 83.9% on 21 Sep** — either side of P1-9 going
live. Three independent lines now agree: the source reading, the decision log, and
the date boundary.

#### The thing I should have done three hours earlier

**`effective_recording_policy()` writes its own decision to the log, naming the
deciding layer — and I quoted that exact `log(...)` line when I read the function.**
Then I went to the database and counted 4,176 user nodes to build a model of what
the switch *would* decide, when the switch had already written down what it *did*
decide.

One grep would have replaced an afternoon of inference and would have been immune
to the refutation, because it is an observation rather than a model. **When a
function logs its own decision, read the log before modelling the code.** That is
the lesson, and it is mine.

#### Why the refutation failed, recorded because the failure is instructive

The orchestrator's test asked whether armed calls clustered at the four
`apply+locked` companies: 4 of 177. Two faults, both theirs and both stated by
them: the denominator covered **all eighty-four** companies when the claim concerned
**the thirteen** set to record everything; and it used **company configuration as a
proxy for a decision the switch records directly.**

Worth keeping because of who made which half of the error: **I wrote a correct
falsification condition and it was executed badly.** A bad condition is the
proposer's fault; a badly executed good one is not — and the net effect was the
same, three hours lost. **A falsification condition needs to name the population as
well as the test.** Mine said "do the armed calls belong to the four companies" and
should have said "of calls at the thirteen record-everything companies".

#### Still not Section 8's to fix

The shape is a product decision and it is with the owner: treat a person's setting
that is byte-identical to the seeded template as *not set*, or require an explicit
marker that a person has overridden their company. Section 6 found the template has
a fingerprint — **4,172 byte-identical rows sharing an embedded id** — so it can be
targeted exactly, and **the three genuine opt-ins are protected automatically by
being different.**
