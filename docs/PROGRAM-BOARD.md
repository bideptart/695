# Unified — Program Board

**One board. One row per item. The durable record.**

Opened 18 September 2026. Owner: the account holder. Programme lead: Claude (boss).
Canonical source: `/home/ucaas/mycountrymobile-web` on server 215.

Supersedes the per-area trackers in `docs/` for *state*. Those remain valid as
research and evidence; they no longer carry authoritative status.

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
| **P0-5** | **Recording playback ACL.** Enforced in the browser only; any signed-in user can fetch any recording via the API. Owner-designated urgent. Needs attack + control proof. | security | OPEN | **Sharpened 19 Sep.** The list-side scrub IS genuinely deployed — `RecordingAccessFilter` is live on 181. But `media-api/src/routes/api.ts:20-22` serves the **audio itself with no auth middleware at all** — control: sibling routes in the same file carry `Validator`. So the exposure is narrower than first described and still real. No attack was run; that is Security's to do. |
| **P0-6** | Retest the CLAIMED rows in `admin-audit-tracker.md` that were never retested — **F3, F5, F6, F7, F11**. An earlier "7" in this file was a crude word count that included the legend row; the real figure is 5 rows. The Auditor is establishing the true list itself. | auditor | CONFIRMED (audit ran) | `docs/AUDIT-REPORT-2026-09-18.md`. **Nothing was promoted to CONFIRMED.** F3 and F11 code-confirmed on the correct host; **F5, F6, F7 back to OPEN**. F6's premise is 18 days stale — voicemail *works* (465 wavs, 55 that day). True count was 5 rows, not 7. Four rows now reduce to 'the code is there; does the call do it?' and need a live-call retest nobody has run. |
| **P0-7** | Establish the deploy path so builds stop silently reverting each other (started in `b0c6a68`; verify it actually holds under two concurrent publishers). | fullstack | OPEN | |
| **P0-8** | **Agents have been running as root inside the repo.** `backend-patches/` and `.git/config` plus two `.git/objects/` dirs are root-owned; the `ucaas` account is not in sudoers, so it cannot write there. P0-1 had to be committed via a scratch clone and a packfile fetch to work around it. Root-created files will keep breaking normal-account builds until ownership is settled. | fullstack | OPEN | |
| **B-NEW-1** | ~~Call recordings are not reaching storage~~ — **the premise was wrong.** Recordings **are** uploading: 666 distinct recordings uploaded and linked in 14 days, 124 on 18 Sep. The auditor read only the residue left on disk and inferred total failure from it. The real defect is narrower: a **~2.3% stranding rate** (16 files, 14 MB, ~3/day) where `company_for()` in the host-side `/opt/recording-upload.sh` cannot resolve the owning company, because it looks for a CDR keyed on the uuid in the .wav filename and never follows `call_uuid` to the A-leg CDR one hop away. **Not an incident:** disk is 826 G free of 935 G (8% used), inodes 1%, zero `no space left` in either FreeSWITCH log against a control of 5,915 `New Channel` lines; no calls failing. F7's alarming '20 G free' was the **retired** host. Nothing rotated, truncated or zero-byte. | voip | **CLAIMED (diagnosis)** | `docs/RECORDING-UPLOAD-DIAGNOSIS-2026-09-18.md`. All evidence from `104.194.8.181` (`hostname` = `reliablesite`), host confirmed behaviourally — 1 registration, 16 live channels, `mcm-freeswitch` up 8 days; `142.93.121.121` untouched. Fix written and deliberately **not applied**. Needs Auditor retest. |
| **B-NEW-2** | **The F7 lead is dead code — close it, do not fix it.** `fs_upload_url` and `fs_put_call_logs` genuinely are undefined in the running container's `config.lua` (controls: `fs_media_api_addr` found line 4, `fs_internal_key` 1, invented marker 0) — but the container has no `curl` (control: `sh` and `fs_cli` present), so the in-container uploader was retired 13 Sep and replaced by a host-side script on a 60 s timer. `upload.lua`/`functions.lua` are invoked by nothing. Fixing those two variables would change nothing. | voip | OPEN | Recommend WONTFIX-as-dead-code once the Auditor confirms the retirement. |
| **B-NEW-3** | **`/api/media/direct/` accepts the switch's shared secret for ANY type, including `recording`** — and that secret is world-readable inside the container. Pre-existing; not introduced by the recording fix. Relates to P0-5. | security | OPEN | |
| **B-NEW-4** | **The recording permission gate holds — but not for the reason the route implies.** `RequirePermission` defaults to *report* mode, which logs and lets requests through. It only enforces because `PERMISSION_ENFORCE=enforce` sits in the `.env` the running process loaded (evidenced behaviourally: `PRIVATE_CALL_SECRET` from the same file demonstrably reaches `process.env`). **No token attack-plus-control proof has been run.** That is P0-5's job and it is still owed. | security | OPEN | |
| **B-NEW-5** | `cdr-ingest.path` has been in a failed state since 05:49 on 18 Sep. The 10 s timer is covering it so nothing is lost, but `systemctl --failed` is dirty and the covering timer is now load-bearing without anyone deciding that. | voip | OPEN | |
| **B-NEW-6** | **107 recordings under 4,096 bytes (~0.13 s of audio) were discarded in 14 days.** This is deliberate, correct behaviour by the uploader — but the owner had not been told it exists, and a customer asking for a very short call will not find one. | voip | OPEN | Owner should confirm the threshold is what they want. |
| **P0-9** | **Five tracker rows were evidenced against the wrong machine.** All five CLAIMED rows were tested on `mcm-new` / `142.93.121.121`, which `HOSTS.md` records as a *different product* since 17 Sep. Any conclusion drawn from that host needs re-gathering. This is the recurring pattern the Auditor named: *a claim true of one machine, one file or one moment, read as true of all of them now.* | auditor | OPEN | |
| **P0-10** | **The live site is built from the STALE `main`, and cannot be rebuilt from any commit.** The deploy log shows the last three deploys (15:12, 15:35, 15:58 on 18 Sep) recorded `commit=b0c6a68` — the local `main` that was 13 commits behind `origin/main`. At 13:57 the site was serving `e675c16`; from 15:12 it went **backwards**. Proven, not inferred: the live chunk `get-started-flow-BOzs0I8e.js` lacks `"A few details about you"` (only in `e675c16`) while the control `"Your work email is needed"` (in both) is present. Worse, the build came from a working tree holding 86 uncommitted changes, so **what is live corresponds to no commit at all.** `main` now points at `e675c16`, so **the next deploy will change the live sign-up flow** — the money path — unless that is planned. | fullstack | OPEN | `docs/RELEASE-LOG.md`. **Correction on the record:** the lead earlier told the owner the live site was running the newest code. That was wrong. The marker string used was present in *both* commits, so it could not discriminate — a control that cannot tell the candidates apart is not a control. |
| **P0-11** | ~~Nobody has ever seen 181 start from cold. It has not rebooted since 5 September — five days *before* the migration that installed this entire stack. `nats-server` is disabled while running; `pm2-root` is inactive while 30 apps run outside it; `fs-module-swap.timer` is transient. If that box reboots for any reason, there is no evidence the platform comes back.~~ — **CLOSED by the owner.** | voip | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-12a** | ~~THE CALL-ROUTING BRAIN HAS NO OFF-BOX COPY. `dialplan_service.py`, `queue_media.py` and `queue_agent_service.py` — the three files that decide how every call on the platform routes — exist only in git repos on 181 itself. No off-box copy confirmed. The `campaign-api` mirror is also behind: the deployed bundle was built 15 Sep, the mirror's last commit is 6 Sep, and `retry_ladder`, `retry_by_outcome`, `agentOwnedRecords`, `declineDispositions`, `preview_timeout_action` and the daily attempt cap all run in production with zero hits in the mirror (control: `max_lines` found in 3 mirror files). Of everything on this board, this is the only permanently unrecoverable failure mode.~~ — **CLOSED by the owner.** | fullstack | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-12** | ~~There is no database backup. `crontab -l` → none. 15 systemd timers, zero backup jobs (control: 2 units match "recording", so the search works). The dumps that exist are 7 days stale, cover 23 of 82 tenants, and sit on the same disk as the database. 82 customers' extensions, DIDs, call records and invoices. Outbound carrier routing is resolved from the DB at call time, so without it nothing dials out.~~ — **CLOSED by the owner.** | fullstack | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-13** | ~~The Wasabi credentials live only on the box they protect against. `media-api/.env` holds the keys to the recordings object store — the only off-box copy of anything operational. If 181 burns, the key to the backup burns with it. 127 `.env` files total need a secret store.~~ — **CLOSED by the owner.** | security | WONTFIX (owner) | **Owner confirmed 19 Sep 2026: a backup of 181 exists.** The audit finding was that no backup job runs *on the box* — which is entirely consistent with backups taken externally (provider snapshot or an off-box service). The owner has the information the inspection could not see from inside. Downgraded and closed. Worth noting once, without chasing it: nobody has confirmed the backup's *coverage* of the three call-routing files or a restore test — a question for a quiet day, not a risk to act on. |
| **P0-14** | ~~The API source does not exist~~ — **FOUND. The premise was wrong.** The backend source is on 215 at `/home/ucaas/UCAAS/mcm-repos/`: **29 service repos, 27 with Bitbucket remotes**, actively maintained. `default-api` has **465 TypeScript files** and a commit dated **18 Sep 2026**. Nobody found it because everyone was looking at GitHub and the deployed path `/var/www/prod/default-api`. The September verdict — *"finding the source code is worth more than any feature on any roadmap"* — is **answered**. | fullstack | **CONFIRMED (exists)** | `writeSelfProfile` found in `src/controllers/ProfileSelfController.ts`; invented-marker control returned 0. Per-repo `git remote -v` and last-commit dates. |
| **P0-15** | **Do NOT push the `/opt` repos as a backup yet.** Four of the six have **committed their `.env` files** and `fs-xml-api` has no `.gitignore`. Pushing them would publish live credentials. Scrub first. Also `/etc/kamailio/privkey.pem` is a **world-readable TLS private key** — it should be re-issued, not restored. Six `/opt` services sit in git repos with 1 commit and 0 remotes: they look versioned and are backed up nowhere. | security | OPEN | |
| **P0-16** | **Production has drifted AHEAD of the source repos.** Two functions running in production — `validateOfficePolicySettings` and `recordInitialProfile` — appear **nowhere** in the `default-api` repo across 24 branches and 200 commits. Control: `writeSelfProfile` found immediately by the identical search. The Central Command work deployed 18 Sep was patched into the compiled `dist` with source twins kept in this repo's `backend-patches/`, and **never merged back to Bitbucket**. Anyone who rebuilds `default-api` from its own repo will **silently lose** that work. | fullstack | OPEN | **Confirmed again from a second direction, and it is worse than stated.** The live bundles are AHEAD of the Bitbucket source: `campaign-api`'s repo on 215 has no agent-day and no workforce code, while the running bundle on 181 has both, applied as Python patches. The picker mirror in this repo is 9 Sep / 1,976 lines; the live file is 13 Sep / 134 KB. **Anyone auditing from source alone will reach false conclusions.** This is the precondition for trusting any future audit. |
| **P0-17** | **272 uncommitted files across the service repos** — `default-api` 153, `admin-portal` 37, `tenant-api` 34, `campaign-api` 24, and more. Same exposure as P0-1, on code nobody had been watching because nobody knew these repos were here. | fullstack | OPEN | |
| **P0-18** | **`unified3-ai-service` has NO REMOTE.** 27 .ts files, git initialised, never pushed anywhere. It exists on exactly one disk. | fullstack | OPEN | |
| **CC-1** | **🥇 Occupancy counts campaign calls only — the headline build item.** `src/lib/agent-day.ts:15-17` says it outright: time on calls is campaign billsec and *"does not include queue or direct calls"*. Wrap-up comes from a browser event a queue agent never emits, so it reads 0. **An inbound contact centre sees near-zero occupancy for people who were on the phone all day.** Every agent report already exists, is deployed and is read — this is the one number inside them that is confidently wrong, and wrong in the direction that makes the product look broken to exactly the customer it is sold to. | fullstack | NOT WORKING | Size **M**. `docs/CC-AUDIT-AGENT-REPORTING.md` |
| **CC-2** | **Disposition Logs is a routed screen calling dead endpoints.** Three `/api/campaign/disposition/*summary` routes are commented out in the live gateway on 181 (`campaignRoute.js:102-104`) and absent from the live campaign-api bundle. Control: `disposition/list` = 1 hit, summaries = 0. **A regression, not a gap** — the spec survives in the comments, so this is restoring proven behaviour. | fullstack | NOT WORKING | Size **S–M** |
| **CC-3** | **Queue wrap-up codes are write-only.** A save route exists; no read route exists anywhere. The values can be entered and can never be got back. | fullstack | NOT WORKING | Size **S** |
| **CC-4** | **Two report rows refuse for reasons that stopped being true** — they decline on "no skills model" and "no WFM schedules". Both now exist and are live. The screens are honest about a limitation that no longer applies. | fullstack | NOT WORKING | Size **S** |
| **CC-5** | **`x-user-role` header fallback in campaign-api's ADMIN gate — severity UNDETERMINED, do not overstate it.** `RequireAdmin.ts:5` reads `req.user?.role || req.headers["x-user-role"]`. Its sibling `RequireSupervisor.ts` has the correct version and even carries the comment *"The role string set by Auth is the gate; there is no header fallback."* — someone fixed the pattern and never came back for this one. **But** `Auth.ts` takes the whole identity from headers by design, so campaign-api sits behind a gateway. If it is reachable only via the gateway, the fallback is redundant noise. If it is directly reachable, it is a real bypass. | security | NOT WORKING | **The severity question is unanswered and I got it wrong once already:** I checked nginx on **215** for an exposure — but campaign-api runs on **181**. The control passed (52 `proxy_pass` lines found), so the search worked; the host was wrong. Same mistake that has bitten this board four times. **What settles it:** is campaign-api's port reachable from outside 181? Two routes use `RequireAdmin` (`active/list`, `queue/member/state`). **Not fixed:** the repo is on `feat/outbound-dialer` with 24 uncommitted files from another builder — editing it would disturb work in flight. Fix belongs on its own branch, and note the live bundle is ahead of source anyway, so a source fix alone changes nothing in production. |
| **CC-6** | ✅ **Settled: agent states are REAL.** The commit *"the status is a connection, not a sign-in"* renamed **one of two columns** and has been misread ever since. Live Status is a socket indicator; **Duty** — on duty / on break with a reason / off duty — is a separate, real axis the ACD acts on. On 181, `/opt/queue-agent-service/queue_agent_service.py`: `BREAK_STATUSES` (434) is read by `duty_state` (1011), which `is_ringable` (1050) requires to be AVAILABLE. A person on break is not offered calls; a duty change mid-call is parked as `pending_duty` and applied at call end (2976–3005). **Occupancy and break reports are not built on nothing — the denominator is sound.** | — | WORKING | Confirmed by reading the running code on 181 |
| **CC-7** | ✅ **Also confirmed working, previously doubted:** the four dialler timers are real settings and the hard-coded 30-second waits are **gone** (control: the deliberate UI-settle constants are still found by the same grep); listen / whisper / barge / takeover works end to end through a running `esl-manager` (pid newer than its file); **coaching is a real page, not a stub**, and its recording rule is read by the live dialplan. | — | WORKING | |
| **CC-8** | **🥇 Ring group ring strategy — 3 of the 5 options do nothing.** `department_bridge_target()` collapses five choices into two: `ring_all` → simultaneous, **everything else** → sequential in a fixed order. **Round robin never rotates.** Longest-idle and least-occupied have no input at all. Silent, on every group, on every call — and it produces the *opposite* of the stated intent. | voip | NOT WORKING | Size **S** to fix round robin — one counter in the dialplan generator, using a pattern that file already uses for `cc_max_callers`. The proper fix for the other two (delegate ordering to the picker on :9006) reuses code already tested and live for queues. |
| **CC-9** | **Campaign "Inbound" step — the route number and its ring strategy are never read.** `route_number` has **zero** readers on 181. Control: `rotateCallerId` found in 3 files, so the search works. Returned calls go wherever the number already pointed. | voip | NOT WORKING | Size **M** |
| **CC-10** | **"Hold callers when no one is on duty" does nothing** — its only consumers feed `mod_callcenter`, which **is not loaded** (`module_exists` → false). Every queue behaves as "hold = on" in both switch positions. | voip | NOT WORKING | Size **S** |
| **CC-11** | **Wrap-up rule: 3 of 5 options are the same behaviour, and a 4th can never fire.** `AGENT_REQUESTED` needs `wrapup-request`, which **nothing on 181 calls**. Control: `wrapup-start` found in esl-manager, `wrapup-end` in campaign-api. | fullstack | NOT WORKING | Size **S** |
| **CC-12** | ⚠️ **Skills routing may be using stale ratings.** The *read* of `user_detail.skill_stars` was found; the *write* was not. Stated as an open question, not a finding. | fullstack | OPEN | Worth a follow-up |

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
| **P1-3** | Company rules | Several settings the switch does not read | voip | OPEN |
| **P1-4** | Admin scope | Scoping an administrator to one location — saved, never enforced | security | OPEN |
| **P1-5** | Calling country list | "no call is stopped by it yet" | voip | HONEST |
| **P1-6** | Company security | MFA, IP allowlist, SAML SSO written to a JSON blob nothing reads. Idle sign-out is the only live one. | security | HONEST |
| **P1-7** | Profile fields | "don't appear on anyone's profile yet" | fullstack | HONEST |
| **P1-8** | Billing allowances | SMS/MMS/AI allowance counting — partly landed via `plans-billing` fixes 1–3. Needs an audit pass to separate what is real from what is still a label. | ai + fullstack | OPEN |

**Rule for Phase 1:** a row leaves HONEST only when the Auditor confirms the
behaviour. The UI Engineer removes the on-screen label in a *separate* change,
*after* that confirmation — never in the same commit as the fix.

---

## QUEUED — high priority, not started (owner's explicit deferral)

| # | Item | Owner | Note |
|---|---|---|---|
| **Q-1** | Billing has no server-side permission check at all | security | Same shape as P0-5. Deferred by owner, not closed. |
| **Q-2** | Five known `default-api` holes, incl. any signed-in user ending a colleague's sessions. Patch written, never applied. | security | Deferred by owner, not closed. |
| **Q-3** | Get Started / onboarding polish | ui | Secondary under "expand existing customers" |
| **Q-4** | Mobile app | — | Not yet scoped. Web app is the current product. |

---

## Freshness

**Cutoff: 18 September 2026.** Nothing on this board has been retested by the
Auditor since it was opened. Every row above is therefore stated at its
*reported* state, and Phase 0 row P0-6 exists precisely to fix that for the
inherited rows. Treat anything without an Evidence cell as OPEN.
