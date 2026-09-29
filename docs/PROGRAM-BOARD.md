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
| Stage-1 security fixes re-cut for the NEW backend 104.131.68.96 — D-1 settings privilege (`controllers/UserController.js`, `controllers/AuthController.js`, new `helpers/settingsPrivilege.js`), company-settings read guard (`routers/TenantRouter/tenantCompanySettings.js`, `controllers/Tenant/TenantCompanySettingsController.js`, new `middlewares/CompanySettingsReadGuard.js`), logout privilege gate (`controllers/AuthController.js`). Prepare and prove on a copy only; nothing installed on the host, no restart | `main` — `backend-patches/stage1-security-104-131/` | Claude session 065d7f (security-engineer), 25 Sep | 2026-09-25 | **CONFIRMED** on a copy by the Auditor (25 Sep; the 13:15Z pins still equal the host at 13:48:48Z) — not DEPLOYED. Rows NB-S1a/b/c below; `docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md`. Pins cut after the sign-up re-cut (12:07Z) that shares `AuthController.js`. Deploy needs the owner's yes |
| Call charging option A — deduct priced calls from `companies.credits` (extends `charge-ledger.py`; nothing deployed, 181 read-only) | `metering/charge/credits-deduct-20260923` in `bideptart/mcm-backend` (repo `/home/ucaas/UCAAS/mcm-repos/metering`) | voip-engineer subagent, 23 Sep | 23 Sep | **TESTED** (builder) at `4163c9c` — 103 tests on 215 (mysql 8.4.11 + 8.0); dry run reconciles ($7.73 team / $34.9415 platform since 3 Aug). NOT deployed; 181 untouched. Needs the Auditor; deploy needs the owner's yes. Steps: `HANDOVER.md` "Option A" |
| Block card adding / card payments for the 24 @ucaas.co.in team companies (default-api dist patcher + file-driven list; route, helper, webhook and renewPlanCron guards; nothing deployed, 181 read-only) | `security/block-cards-team-accounts-20260923` | Claude fullstack-engineer, 23 Sep | 2026-09-23 | TESTED (builder, 215, on a copy of live 181 dist; not CONFIRMED, not deployed) — `688713b3`: gate 138/0, 82/0 tests, rollback byte-identical; deploy needs owner yes |
| Signup form error handling (frontend only): wire backend `error.code` from `/api/validator/account` to the right form field instead of a generic toast; fix the dead-code branch in the address-validation step where `mutateAsync` was checked for a `422` status it can never resolve with (it rejects) | `fix/signup-error-handling-20260928` (merged) | Claude, 28 Sep | 2026-09-28 | **MERGED** into `main` at `60b7ccb8` (`--no-ff`, base `30947939`, no conflicts - `git merge-tree` checked clean immediately before merging; nobody else had touched `src/pages/signup/index.tsx` since the Auditor's pass). Full gate re-run on the merged tree before push: `tsc -p tsconfig.app.json --noEmit` rc 0, `eslint src/pages/signup/index.tsx` rc 0, `npm run test:core` rc 0 (26/26). CONFIRMED by the Auditor at `117769f6` (code + live-backend contract on 104.131.68.96; evidence below), plus a builder follow-up at `19056580` trimming two comment blocks to the owner's one-line rule. NOT built, NOT deployed - frontend-only, nothing reaches customers yet. Original Auditor evidence: `tsc -b` rc 0; controls planted `'emial'` in the message map + unknown key in `setError` -> tsc rc 2 with both errors, planted `debugger` + unused const -> eslint rc 1, reverted, tree byte-identical. Dead-code claim: no `validateStatus` in `src/`, axios 1.19.0 default rejects non-2xx; react-query 5.101.4 `mutateAsync` rethrows, RHF 7.85.0 `handleSubmit` rethrows (old path = unhandled rejection); `getTaxesAndFees` sets no `hideToastOnError`. Live on 104.131.68.96 (Unified-Backend), default-api pid 1293097 started 28 Sep 11:12 UTC, newer than the guard/controller/response files read (25 Sep): `SignupIdentityValidationGuard.js` sends `{message, error:{code}}` with `INVALID_PHONE_NUMBER`/`INVALID_PHONE_TYPE`/`PHONE_IS_OUR_NUMBER`; `authResponse.js` strings md5-identical to the frontend map. Live POSTs to `/api/validator/account`: `+1123` -> 422 `INVALID_PHONE_NUMBER`; `+18002752273` -> 403 `INVALID_PHONE_TYPE`; company `Test` -> 422 `"Company Already Exists."` (also via public api2); fresh values -> 200 (control). `/api/plan/calculate-tax` bad ZIP -> 422 the exact address message; good address -> 200 (control). Not live-exercised: `Email/Phone Already Exists.` (no known account to probe). Plan codes (`PLAN_*`) and `SEATS_ABOVE_PLAN` stay toast-only — honest, no plan field on this screen. **Open, separate from this row:** `/get-started` has been the default signup flow since 11 Sep 2026 (`src/pages/pricing/index.tsx:25-27`); `/sign-up`, the page fixed here, is now the opt-out fallback. `/get-started`'s own tax/account error handling was spot-checked, not audited, and looked already correct (try/catch on every quote call, field mapping, an existing-account detour this page never had). Needs its own pass before anyone calls it clean. |
| `socket-api` identity stamp on `104.131.68.96` (unblocks Section 6's `CA-B10` tenant gate on `esl-manager`): the in-call dispatcher's `for` loop only stamped `requested_by`/`domain` (from the verified token) onto `call-transfer` and rescue `call-hangup` — the other 5 of 7 event types (`park-call`, `add-call-conf`, `remove-call-conf`, `call-seperate`, `merge-call`) arrived with no caller identity at all, which is why Section 6 held CA-B10 back rather than apply it (it would refuse those 5 for every caller, permanently). Wrote `backend-patches/socket-api/` (IDENTITY_STAMP_V1): additive stamp using the same source of truth, `presence` deliberately excluded. Proven on copies of the real live bundle (a webpack eval-devtool bundle — module found and edited via decode/re-encode, not text-patched) with an isolated dispatcher harness: before, only `call-transfer` carries identity; after, all 7 in-call verbs do and `presence` still doesn't; the two pre-existing behaviours (call-transfer's own log line, the rescue supervisor fields) are byte-identical before/after. The real apply tool's output matches the hand-built patch exactly; refusal-if-already-applied and rollback both proven. `node --check` passes on the edited module alone and the whole rebuilt bundle | `patch/socket-api-identity-stamp-20260928` | Claude (Section 7 / auditor), 28 Sep | 2026-09-28 | PREPARED, not applied — `patch_identity_stamp.py --apply`/`--rollback` ready, full proof in the folder's `README.md`. Live file and the running `socket-api` process (holds live socket connections) both untouched. Does not touch `esl-manager` — Section 6's file, their CA-B10 patch still pending separately. Needs the orchestrator's or owner's go before applying, and `esl-manager` restarting is not needed for this half |

---

## Owner decisions — 25 September 2026 (access control)

| Decision | Answer |
|---|---|
| Which roles prototype to take forward | **v2** — access control as six layers (roles, reach, ownership, conditions, company locks, sharing limits). `docs/prototypes/roles-permissions-prototype-v2.html`, live at `/reports/roles-permissions-prototype-v2.html` on 215. v1 is kept for reference only. |
| May agents create video meetings? | **No.** The Agent role never creates meetings (matches the meetings table in the "MCM Testing" sheet). Office staff hold the built-in **User** role, which does. |
| Group admin vs Supervisor | **One role.** SUB-ADMIN and SUPERVISOR both point to it; the stored words are not renamed. |
| How campaigns are run | **The same as queues:** each campaign has one manager, its supervisors and its agents. Supervisors run the queues, groups and campaigns they are manager or supervisor of. |
| Location admin and Supervisors | **Confirmed by the owner, 25 Sep:** a Location admin can make Supervisors. Follows the existing role order (Supervisor / Group admin ⊂ Location admin ⊂ Account owner): a Location admin holds everything a Supervisor holds for their locations. |
| Build brief | `docs/BUILD-ACCESS-CONTROL-V2-2026-09-25.md` — AC-1 to AC-19, all OPEN |

## NEW BACKEND 104.131.68.96 — Stage-1 security re-cut (25 Sep 2026)

Brief item **P-6** in `docs/BUILD-ACCESS-CONTROL-V2-2026-09-25.md`. Package `backend-patches/stage1-security-104-131/`,
cut against a fresh read of the host (12:22:38Z, 488 files, md5 read on the host = md5 on 215):
`backend-patches/live-bytes-104-131/20260925T1222Z-default-api/`. Owner summary:
`docs/CHANGE-CARD-STAGE1-SECURITY-104-131-2026-09-25.md`. **Nothing installed on the host; no restart.**

| # | Item | Owner | State | Evidence |
|---|---|---|---|---|
| **NB-S1a** | **Logout privilege gate `MCM_LOGOUT_PRIVILEGE_GATE_V1` absent on the live host.** `POST /api/logout` takes `user_uuid` from the body with no check, so any signed-in person can end anyone's sessions (Q-2's hole, closed on 181 by 21 Sep 18:30). | security | **CONFIRMED** on a copy (Auditor, 25 Sep, pins = host at 13:48:48Z) — not DEPLOYED, not LIVE VERIFIED. `docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md` | `patch_s1_logout_gate.py`: output byte-identical to 181's patcher on these bytes; inserted block identical to 181's 22 Sep 13:13 read. Harness on the host's compiled `logout`: unpatched agent→colleague signs them out (hole shown); patched agent, manager, owner→other company, unresolvable role all 403 with nobody signed out; controls owner→own-company colleague 200, self 200. |
| **NB-S1b** | **D-1 `MCM_SETTINGS_PRIVILEGE_V1` absent on the live host.** `POST /api/user/update` and `POST /api/update-user-setting` write a person's own settings blob verbatim, so anyone can plant `admin_scope`, `role`, `is_admin`, `is_account_owner`, `admin_office_ids` or change `scim_external_id`. Blocker for `ADMIN_SCOPE_ENFORCE` (unset on this host). | security | **CONFIRMED** on a copy (Auditor, 25 Sep, pins = host at 13:48:48Z) — not DEPLOYED, not LIVE VERIFIED. Keys planted before D-1 are kept: DB check needed (report §10 P0-3) | `patch_s1_settings_privilege.py`: output byte-identical to 181's patcher (with and without the logout gate first); helper md5 `8ac25a2b` = the file 181 ran. Harness drives the host's compiled `update` and `updateUserSetting`: unpatched an agent stores `admin_scope`/`is_admin` (hole shown); patched every privileged key stripped on both routes, an owner-granted scope preserved, `scim_external_id` kept; control: an ordinary settings write saves exactly what was sent. Open, as on 181: add-member seed merge (duplicate-e-mail edge), README §6. |
| **NB-S1c** | **Company-settings read guard `MCM_COMPANY_SETTINGS_READ_GUARD_V1` absent on the live host.** tenant-api there redacts only `desk_phones.admin_password`, so every signed-in person reads `company_security` (SCIM token hash, allowed domains, IP allowlist) via `list`, `get`, `history`, `policy`. **Correction: this guard is in none of the four saved 181 reads (21 Sep 18:06/18:30, 22 Sep 07:58/13:13) and in no deploy log, so it was most likely never live on 181.** | security | **CONFIRMED** on a copy for the company-settings routes only (Auditor, 25 Sep, pins = host at 13:48:48Z) — not DEPLOYED, not LIVE VERIFIED. Same data still leaks via `user/template/list` (proposed NB-S1d) and default-api logs (proposed NB-S1e); 181 correction holds for 3 of the 4 reads. `docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md` | `patch_s1_company_settings_read_guard.py`: one re-cut anchor (controller import); router and controller blocks equal the original's. Harness: unpatched agent reads the token hash (hole shown); patched agent `list`/`policy` reduced to `idle_timeout`, agent `get`/`history`/`save` of `company_security` 403 before tenant-api; controls owner and manager see everything, agent `break_reasons` and `list`/`policy` never gated. |
| **NB-S1d** | **🔴 LIVE EXPOSURE, flagged to the owner 25 Sep. The legacy template route serves `company_security` to any signed-in member.** `POST /api/tenant/user/template/list` (AuthMiddleware only) → tenant-api `user/template/listing` → `withCompanyDefaultRow()` injects the "Company Default" row with its whole settings blob for every caller; `template/info/:uuid` has no ownership check; the listing `filter` accepts any `where` key. The read guard (NB-S1c) does not cover this door. | security | **OPEN** (found by the Auditor, not yet built) | `docs/AUDIT-STAGE1-SECURITY-104-131-2026-09-25.md` NB-S1d: 104.131 `default-api/logs/combined-2026-09-25.log`, counts only — 1,252 template listings, 49 carry `company_security`, **42 with real IP-allowlist entries, from 2 tenant databases**; 0 carry `token_hash`. |
| **NB-S1e** | **🔴 LIVE EXPOSURE, flagged to the owner 25 Sep. Secrets written to default-api's log files.** `services/TenantApiService.js` logs every tenant-api reply with `responseData` to `logs/combined-<date>.log` (mode 644). Treat the desk-phone admin passwords in those files as disclosed to anyone with shell access. | security | **OPEN** (found by the Auditor, not yet built) | Audit report NB-S1e: today's file alone has **147 lines with a non-empty desk-phone `admin_password`**, 505 with `allowlist`; 29 daily files exist. Fix: stop logging `responseData`, then purge or restrict the old files (owner decision), rotate the desk-phone admin passwords. |

Common evidence: `tests/s1-104-131-test.cjs` **97 passed, 0 failed**; `prove-on-copy.sh` **all steps passed** —
apply in order, `node --check` ×6, module-load gate 114/114 with its control passing and a planted fault caught in each
of the six patched files, rollback in reverse leaving all 488 files byte-identical to the read; dry run by default,
idempotent, ORDERING / foreign-file / CA-Q13 refusals each tested with a control. **Not done: a live attack/control pair
(needs deploy).** The host moved after the read (`60419b8c`, `AuthMiddleware.js`, not a target file): re-read and re-run
the module-load gate on deploy day.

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
| **CC-1** | **Occupancy — THREE layers deep, not one, and the root cause is worse than the symptom.** (1) **`cdr-ingest` throws the queue agent away**: `merge_fields()` ends with `extension = user["caller_id_number"]`, clobbering the value `queue_fields()` correctly derived — so **141 of 178 answered queue calls since 1 Sep (11,519 of 14,679 seconds) are filed against the CALLER'S number, not the agent's.** Adding `call_history` to agent-day without this credits queue talk time to nobody. (2) **`billsec` is not talk time on a queue call** — the queue answers instantly for hold music; 16,387s of queue billsec contains 2,837s of hold. One real call: billsec 17, waitsec 14, **talk 3**. Shipping without this would have made the number ~17% too high. (3) `agent_day_rollups` caches closed days, so without clearing it the deploy looks like it did nothing. | fullstack | **CONFIRMED (Auditor, 20 Sep) — not LIVE VERIFIED** | **The defect, measured live on real people, 18 Sep:** ext 1000 on duty 6h30m → **0%**; 3640 on duty 4h50m → **0%**; 9717 on duty 1h48m → **0%** — all three with real answered calls. The verification **fails today on exactly those three numbers**, and its negative control (somebody on duty who took nothing) passes in both states. The cdr-ingest patch was replayed over the whole live archive: 313 queue pairs, **227 newly attributed correctly, 0 still wrong**; control 3,966 non-queue pairs, **0 changed**. `docs/BUILD-CC1-OCCUPANCY.md` **DEPLOYED 19 Sep 14:58** on 181 `reliablesite`, bundle `32a3b8a9`→`b3638aed`, backup `…bak-agentdayqueuecalls-20260919-145825`; marker `MCM_AGENTDAY_QUEUE_CALLS_V1` present exactly once in the live bundle and **0** in that backup. Status corrected 20 Sep and the deploy added to `docs/RELEASE-LOG.md`, which had no row for it. **CONFIRMED by the Auditor, 20 Sep 2026, on 181 `reliablesite`, cutoff 06:52 UTC** — `docs/AUDIT-CC1-CC3-CC13-2026-09-20.md`. The three-extension retest was run against its defining tenant `6c055b6c-b060-4708-9f48-b3a3a464b995` / `mcm_1789455782231` for 18 Sep and **passed on exactly those three numbers**: ext 1000 on_call 2,401 s / on_duty 23,421 s → **10.3 %**; ext 3640 1,081 s / 17,390 s → **6.2 %**; ext 9717 347 s / 6,473 s → **5.4 %** — all three were **0 %** before. Positive control is independent arithmetic from raw MySQL `call_history` + tenant Mongo `campaign_call_logs` (reported == expected for all three), **not** a before/after comparison. Negative control ran and held: ext 1000 in `mcm_1785763754765`, on duty 2,005 s, took nothing → 0, unchanged. Gate controls 401 / 404 / 422 / 200-empty / 200-narrowed. A second tenant `mcm_1787814329776` also passed with 6 negative controls. **A vacuous pass is ruled out:** the independent arithmetic filters `call_history.extension` to the agents' own extensions, so had cdr-ingest still been clobbering it with the caller's number, expected would have collapsed to ~0 and the test would have "passed" at 0 == 0 — it returned 2,401/1,081/347, corroborating the root-cause fix from the rows themselves. Rollup residual closed: **all 16 `agent_day_rollups` rows have `computed_at` after the 19 Sep 14:58 deploy, 0 before**, so no stale pre-deploy figures survive. **Dialplan contamination assessed and excluded:** `/opt/fs-xml-api-1.2.5/dialplan_service.py` mtime 20 Sep 06:08:29 UTC, `fs-xml-api` restarted 06:10:37 UTC — two days *after* the 18 Sep calls measured, routing-only so it cannot rewrite stored rows, no rollup cached for that day, and `campaign-api` pid 2980349 was never restarted by it; control — `systemctl is-active` on a made-up unit returns 4, so this box's systemctl is genuine, not the always-0 stub. **Not LIVE VERIFIED** (no supervisor opened the real Performance screen). Owed: the build doc's hand-summed ≈9.8 % for ext 1000 should be corrected to the measured 10.3 % — the endpoint matches the independent re-derivation exactly, so the error is in the doc's hand-sum, not the code. **CC-17 was not retested and stays OPEN.** |
| **CC-2** | **Disposition Logs — real, but the lead's stated fix would have BROKEN THE API.** The commented lines are not these routes switched off; they are a ~50-line fossil of the *previous generation of the whole router*. `disposition/list` is commented in that same block and is live thirty lines higher in the new idiom. The controllers the summary lines name are **gone** — `dispositionSummaryGeneral` = 0, `dispositionSingleSummary` = 0, against controls `dispositionList` = 1, `dispositionUpsert` = 1. **Uncommenting them hands Express `undefined` and default-api fails to start.** It is a regression, but the surviving specification is the *screen*, not the comment. | fullstack | CLAIMED | Built as a dist patch instead. `docs/BUILD-CC2-CC3.md`, commit `aace484`. |
| **CC-3** | **Wrap-up codes — real, but "no read route exists anywhere" was wrong.** `POST /api/call-queue/notes/list` is live on 181. It simply cannot answer the question: its Joi validator **requires `phone`**, matches one exact contact number, and has no queue filter, no date match and no aggregate. Extending a proven path made the fix cheaper than inventing one. | fullstack | **CONFIRMED (Auditor, 20 Sep) — not LIVE VERIFIED** | 47 module + 15 gateway assertions; the gateway suite **fails 10 with 3 controls passing** against the unpatched tree, so it discriminates. **DEPLOYED 19 Sep 13:50** on 181 `reliablesite`, bundle `8caf03ed`→`32a3b8a9`, backup `…bak-dispositionreads-20260919-135018`; marker `mcm:disposition-reads` present in the live bundle (controls: `queueWrapupSummary` found, invented marker 0). Status corrected 20 Sep — the row still read CLAIMED while the code was live. **CONFIRMED by the Auditor, 20 Sep 2026, on 181 `reliablesite`, cutoff 06:52 UTC** — `docs/AUDIT-CC1-CC3-CC13-2026-09-20.md`. **The data path — the half that was never proven — now is.** Exercised at `POST 127.0.0.1:3008/api/v1/campaign/notes-disposition/summary` with the `x-user-*` headers the gateway sets. **Positive control is exact arithmetic against Mongo:** tenant `mcm_1789462060143` `call_notes_with_dispositions` source=QUEUE = **18**, endpoint total = **18**; tenant `mcm_1789455782231` = **17** vs **17**. Real content, not an empty 200 — real queue names, extensions, per-code counts, `last_at`, `by_extension`. **Queue narrowing** (what the old `notes/list` could not do): unfiltered 8 queues/18 → filtered 1 queue/5 with `narrowed_to` echoed; malformed id → 422, so the filter is parsed not ignored. **Date narrowing:** Jan 2026 → 0; Sep → 18; **19 Sep only → 6 and Mongo independently counts 6**; `filter_date` shape works; reversed range → 422; 400-day range → 422. **Gate controls:** no headers → 401; invented route → 404 (distinguishes missing from refused). **Negative control:** tenant `mcm_1768393978143` with zero QUEUE rows → 200 with `queues: []` — honestly empty, not an error. **Two false findings the Auditor generated and corrected before concluding, recorded so the reasoning is not trusted blindly next time:** (1) a first sweep of `call_notes_with_disposition` (singular) returned "0 tenants with any rows" — mongoose pluralises, the real collection is `…dispositions`; caught only by a control sweep of all 69 Mongo DBs. (2) a first date test sent `date_from`/`date_to`, which `range()` does not read (it reads `from`/`to` or `filter_date`), producing a fabricated "date filter broken". Both were the Auditor's error, not the system's. **Not LIVE VERIFIED:** every call entered at campaign-api on localhost, not through `https://api2.mycountrymobile.com` with a real bearer token, and no human opened Performance > Reports. `verify-live.sh` is genuinely read-only and would close this — it needs a real signed-in token the Auditor does not have. See **CC-18** for the stale caveat this deploy put in front of customers; the Auditor captured it live and found it **not yet misleading** — see that row. |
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
| **CC-13** | **🔴 Two silent data losses found while building CC-3.** **(a) FIXED, not deployed.** The disposition subschema declares `fullName`/`user_uuid` while every client sends `name`/`uuid`, so **who chose a wrap-up code was dropped on write** — only the extension survived. Re-derived from scratch 20 Sep: the deployed browser chunk on the public site, the live schema on 181 (md5 `b3638aed`), and mongoose **8.24.3 as loaded by the running process**, each with a control. **The brief's two options were both wrong:** the live Joi validator `notesDispositionSaveValidation` requires `name`/`uuid` and rejects unknown keys, so changing the browser 422s every save (proved on 181's joi 17.13.4, two controls); renaming the schema breaks the live `fullName` reader in the Script Answers report. Fixed instead at the **single writer** in campaign-api, which maps wire names onto storage names — every client fixed at once, nothing renamed, no frontend release. **(b) wrap-up durations: out of scope, sized, still CC-16's.** | fullstack | **DEPLOYED (a) — not CONFIRMED** / OPEN (b) | `docs/BUILD-CC13-DISPOSITION-NAME.md`; `backend-patches/campaign-api/disposition-agent-name/` — marker `mcm:disposition-agent-name:v1`, 26 tests incl. a before/after control, second run ALREADY APPLIED md5 unchanged, rollback proven bit-for-bit to `b3638aed`. **Was written as NOT DEPLOYED; that is no longer true — see below.** Exact count of affected rows not measured: Mongo credentials were refused by policy, so the ceiling is CC-16's measured 308 docs / 62 tenants and `count-affected.mongo.js` is left for whoever has access. **DEPLOYED 20 Sep 03:59:57 UTC** on 181 `reliablesite` — found during the CC-18 work, **not** by this row's builder, who had left it awaiting approval. Bundle `b3638aed`→`2d160752`, which is **byte-identical to the md5 this row's own dry run predicted**, so what landed is the patch that was tested. Backup `…bak-dispositionagentname-20260920-035957` = `b3638aed`, marker `mcm:disposition-agent-name` **1** live / **0** in that backup. Process started 03:59:59, **two seconds after** the file, `unstable_restarts` 0 — so it is genuinely running. **No row was written in `docs/RELEASE-LOG.md` at the time; added retrospectively 20 Sep.** Still **not CONFIRMED and not LIVE VERIFIED**: `verify-live.sh` has not been run and no real agent has typed a code and had it read back. **BOUNCED by the Auditor, 20 Sep 2026, on 181 `reliablesite`, cutoff 06:52 UTC** — `docs/AUDIT-CC1-CC3-CC13-2026-09-20.md`. **What holds:** marker `mcm:disposition-agent-name:v1` **1** live / **0** in `b3638aed`; all four mapping lines (`const agentName = textOf(out.fullName) &#124;&#124; textOf(given.name)…`, `const agentUuid = …`, `out.fullName = agentName`, `out.user_uuid = agentUuid`) present live and **absent** from `b3638aed`, with controls `notesDispositionSaveValidation` = 2 in **both** files and `zzznotamarkerxyz` = 0 in both; `AgentDispositionSchema` 2 → 3; backup md5 = `b3638aed…` exactly so the chain is intact; process pid 2980349 started 03:59:58 vs file mtime 03:59:57.649 so it **is** running; `node --check` passes. **What does not hold — the reason this is not CONFIRMED: the code has never once executed.** Across **all 69 Mongo databases**, `call_notes_with_dispositions` rows created at/after 2026-09-20 03:59:57 = **0**. **Control for that zero: the identical query over the preceding 24 h returns 14**, so the query, the `createdAt` field and the scope all work — the zero is real. Old rows are untouched as expected: 18 of 18 QUEUE rows in `mcm_1789462060143` have no `disposition.fullName`, the newest (19 Sep) carrying exactly `keys=['_id','createdAt','disposition','extension']`, which confirms the **defect** was real and that the patch cannot repair already-written rows. **A write-path fix with zero writes since deploy has the same behavioural evidence as no fix at all.** **Not provable from here.** Settling it needs either (a) owner approval to run `verify-live.sh --i-understand-this-writes` — it saves two rows to the token's tenant on `+999000000131/2` (cc 999 unassigned, upserts rather than accumulates), **and** publishes an `agent-wrapup-ended` NATS event plus a `wrapup-end` post to the queue picker on `127.0.0.1:9006` carrying the token holder's extension, so it must use an account not signed into a queue and not on a call; cleanup needs a Mongo delete the script deliberately cannot do — **and it additionally needs a real bearer token the Auditor does not have, so approval alone does not unblock it**; or (b) a real agent finishing a queue call, choosing a code, and it being read back, which would also make it LIVE VERIFIED. **The Auditor did not run it and did not promote this row.** |
| **CC-14** | **A third dead report, same cause.** `call-script/answers-report` is **live in campaign-api** (16 hits) with **no gateway line** — control: `call-script/list|detail|upsert|delete` all found. Performance › Reports › Script Answers is dead for the identical reason as Disposition Logs. **One line.** It also points at a class problem: the gateway is a hand-maintained list that campaign-api has outgrown, and somebody should diff the two route tables once. | fullstack | OPEN | |
| **CC-15** | ~~campaign-api at 100% CPU with 260 restarts~~ — **not real.** Measured 6.4% CPU, and **0 unstable restarts** against 260 total with 3.8 days uptime: deploy churn, not crash-looping. `default-api` likewise 169 restarts, 0 unstable. | — | WORKING | Checked directly rather than taken from a snapshot reading. |
| **CC-16** | **Wrap-up time is not recorded anywhere on the platform.** Four candidate stores checked, each with a control: `agent_status_history` carries exactly three statuses (Available 529 / Logged Out 432 / On Break 203 — the aggregation sees all three, so a missing wrap state is real); the picker *derives* `WRAPPING_UP` live and never writes it; `call_history.wrap_up_start_time` set on **0 of 14,867** rows; `call_notes_with_dispositions.wrap_up_start_time` set on **0 of 308** docs across 62 tenants. So wrap-up stays 0 and its stated reason is corrected rather than papered over. Recording it is a separate item **and a write on the call path.** | voip + fullstack | OPEN | Phase 2 candidate |
| **CC-17** | **`tenant-api /report/agents` is blind to queue calls for the identical root cause.** It already reads `call_history` and already fills *Time on calls* on the same screen — so the data path was proven before CC-1 started. The cdr-ingest fix repairs it too, but **that has not been retested and is not claimed.** | fullstack | OPEN | |
| **CC-18** | **A sentence CC-3 prints on every reply goes false the moment CC-13 is deployed.** `queueWrapupSummary` pushes *"Agents are identified by extension only… the agent's name and id are dropped on write"* **unconditionally** — a bare `caveats.push` sitting between two guarded ones. CC-13 makes it untrue for every row saved afterwards. **Corrected 20 Sep by the Auditor: the sentence is NOT false yet.** CC-13 deployed at 03:59:57 UTC mid-way through this investigation, and this row initially claimed the caveat had therefore gone false. It has not — the Auditor measured **zero wrap-up dispositions saved platform-wide since that deploy, across all 69 tenant databases**, so no row carries a `fullName` and the sentence is still accurate for **every record that exists**. It goes false at the first save, not at the deploy. So this is owed and **not urgent**, and it fails **safe** either way (too pessimistic — it under-claims what the data holds). **Deliberately not folded into CC-13 and not built:** CC-3 is another builder's row and its reply text is their output. | fullstack (CC-3's owner) | **DEPLOYED — not CONFIRMED, not LIVE VERIFIED** | **Measured on 181 `reliablesite`, 20 Sep, read-only.** Live `campaign-api/dist/src/index.js` md5 `b3638aed…`: caveat text **1**, CC-3 marker `mcm:disposition-reads` **2** (so CC-3 *is* live). Controls: `queueWrapupSummary` **2** present, invented `zzznotamarkerxyz` **0** — the search discriminates. Readable source `backend-patches/campaign-api/disposition-reads/dispositionReads.module.js:458`. **Recommended fix — measure it, do not date-stamp it:** the `$group` at :353 never reads `fullName`; add a `named` accumulator, sum it to `namedRows`, and emit the caveat only when `namedRows < rowsCounted`. That matches the file's own idiom (both neighbouring caveats are already conditional on measured values) and needed no coordination with CC-13's timing at all. **Two separate events vindicated that choice.** CC-13 deployed unannounced during this work, so a date-stamped sentence would have been written against a date that had already passed; and the Auditor then found no row has been saved since, so a sentence reading *"rows saved before 20 Sep are identified by extension only"* would be **actively misleading today** — every row is extension-only, including the ones saved after that date, because there are none. The measured version says nothing false in either state. Route to production is a dist patch on the same file under `patch_disposition_reads.py` conventions. **Board hygiene, found while establishing the above, not corrected here because they are other builders' rows:** CC-3 and CC-1 both still read CLAIMED, but both are on 181 — CC-3 at 19 Sep 13:50 (`8caf03ed`→`32a3b8a9`, backup `…bak-dispositionreads-20260919-135018`) and CC-1 at 14:58 (`32a3b8a9`→`b3638aed`, marker `MCM_AGENTDAY_QUEUE_CALLS_V1` present once in live, **0** in that backup). **The 14:58 deploy has no row in `docs/RELEASE-LOG.md`.** **BUILT 20 Sep, owner-approved to build; deploy still needs its own approval.** `backend-patches/campaign-api/disposition-caveat-scope/` — marker `mcm:disposition-caveat-scope:v1`, anchored on the live bundle `2d160752` with CC-3 and CC-13 both already in it. **31 tests, all passed**, the code lifted out of the bundle and the real `queueWrapupSummary` called rather than retyped; the before/after control confirms the suite **can see the defect** (unpatched, every row named, the caveat still fires) and a run without the control bundle prints `NOT A FULL RUN`. Second run ALREADY APPLIED, md5 unchanged, one backup. Rollback proven bit-for-bit back to `2d160752`, and it **refuses** if restoring would strip CC-3's or CC-13's marker. **Dry run against the real live file on 181 predicts the same md5 `27bb810a` as the local run** — script piped over stdin, live file still `2d160752` at 03:59:57 afterwards. **Honest limit:** the `named` Mongo expression is proven present, well-formed and sent to the driver, and every JS decision hanging off it is proven — but not that MongoDB evaluates it as intended, which needs DB credentials this work was refused. **Not CONFIRMED** — a builder does not promote their own row. **Auditor cross-observation, 20 Sep, cutoff 06:52 UTC (state deliberately unchanged — this is another builder's row):** the stale caveat **is** being served live; it was captured verbatim in the `notes-disposition/summary` reply on two tenants. But this row states the sentence "is false now, for every row saved after that moment", and **there are currently zero such rows** — nothing has been saved anywhere since CC-13 deployed (0 rows at/after 03:59:57 across all 69 Mongo DBs; control: 14 in the preceding 24 h). So the sentence remains accurate for **100 % of the data any screen can display today** and still fails safe. **Genuinely owed — it goes false on the first wrap-up saved — but not misleading anyone yet, so the urgency is lower than this row implies.** See `docs/AUDIT-CC1-CC3-CC13-2026-09-20.md`. **DEPLOYED 20 Sep 06:40:26 UTC**, owner-approved conditional on the call path being quiet — condition verified immediately before writing (no call-path `.py` change for 20 min, `fs-xml-api` active, no deploy lock, bundle still `2d160752`). Deploy held ~35 min while another agent's `dialplan_service.py` change settled. Bundle `2d160752`→`27bb810a`, the md5 the dry run predicted; backup `…bak-dispositioncaveatscope-20260920-064026` written in the same operation. Process started **06:41:20**, newer than the 06:40:26 file, `unstable_restarts` 0. CC-3's and CC-13's markers unchanged. Route still 401 (control: invented route 404). No new errors — the only two grep hits were the log's own filename and a MySQL `ECONNREFUSED` that predates the restart by 40+ log lines. **Behaviourally a no-op today and must not be read as more:** with zero named rows platform-wide, `namedRows` is 0 on every reply and the caveat still fires exactly as before. The deploy proved it does no harm; it did not prove it does its job. That needs one real wrap-up code to be saved, then `totals.named_rows` > 0 and the caveat scoped or silent. `docs/RELEASE-LOG.md`. |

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
| **Q-2** | **🔴 THE ONLY THING A CUSTOMER CAN EXPLOIT TODAY.** The live `/api/user/logout` (running pid 1540883 on 181) takes `user_uuid` **from the request body with no privilege gate**. Any signed-in user can end any colleague's sessions — and a company ADMIN can end sessions **across companies**, because `logOutUser` carries no `company_uuid`. Proved by reading the running file with a control (the August fix marker `isPrivileged` = 0 in live files; `logOutUser` = 2). | **🔴 OPEN AGAIN — 29 Sep 2026.** The 20 Sep CONFIRMED below was measured on `104.194.8.181`, which is **no longer the backend**; that evidence is against a host this product does not run on. Re-measured on `104.131.68.96` (hostname `Unified-Backend`) on 29 Sep: `dist/controllers/AuthController.js` md5 `39501334bec15b1592356b11a700c1d8`, marker `MCM_LOGOUT_PRIVILEGE_GATE_V1` = **0 files**, with controls `logOutUser` = 2 files, `deleteDIDNumber` = 4, invented marker = 0, over 506 `.js` files with `.bak`/`.candidate` excluded. The gate existed only as a dist patch and was never committed to source, so the rebuild onto the new box dropped it. Live path is `POST /api/logout` (`routers/authRoute.js:169`, `app.use("/api", …)`), `user_uuid` still required by the validator and still ungated. **Builder state: CLAIMED / TESTED, not applied** — re-anchored dist patcher, apply/rollback wrappers, a 16-case harness (including pre-fix-must-still-be-exploitable) and, for the first time, a **source commit** (`7d0ae56` on base `97553aba` of `git@bitbucket.org:mycountry/default-api.git`, delivered as a bundle plus patch). Evidence and the dry run: `docs/RESTORE-Q2-ON-NEW-BACKEND-2026-09-29.md`. **See also the 25 Sep Stage-1 re-cut claim on `claude/blissful-torvalds-9b3358` — same file, different builder; its patcher refuses on today's md5 (exit 3) because its pin predates the 25 Sep 16:04 rewrite.** | The 20 Sep evidence, kept for the record and no longer load-bearing: The gate is live and running. Marker `MCM_LOGOUT_PRIVILEGE_GATE_V1` = 1 live file (controls: `logOutUser` = 2 present, nonsense marker = 0); file 19 Sep 08:58, running pid started 20 Sep 07:46 — the process is newer. Read the compiled gate: self is always allowed; another person needs ADMIN via the role resolver or GLOBAL; a non-GLOBAL caller is refused when the target's `company_uuid` differs; an unresolvable role is refused 403. The destructive exploit was still not fired. |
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
| **Q-2** | **🔴 THE ONLY THING A CUSTOMER CAN EXPLOIT TODAY.** The live `/api/user/logout` (running pid 1540883 on 181) takes `user_uuid` **from the request body with no privilege gate**. Any signed-in user can end any colleague's sessions — and a company ADMIN can end sessions **across companies**, because `logOutUser` carries no `company_uuid`. Proved by reading the running file with a control (the August fix marker `isPrivileged` = 0 in live files; `logOutUser` = 2). | **OPEN — live on `104.131.68.96`, re-measured 29 Sep 2026** (marker 0, controls `logOutUser` 2 / `deleteDIDNumber` 4 / invented 0). Containment patch and the durable source commit both **prepared and TESTED on copies, not applied** — `docs/RESTORE-Q2-ON-NEW-BACKEND-2026-09-29.md`. | Patch prepared and the destructive exploit deliberately **not** fired, per the owner's deferral. Touches `AuthController.ts`, which is modified in another builder's in-flight branch — to be folded in **with** them, not dropped on a clean tree. |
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
| **CA-D2** | **Stage 2 CLAIM — socket-api + esl-manager (call-control fixes, S-3).** Prepared read-only: socket-api e09/e14/e16/e18 READY on a re-cut pin (file moved 22 Sep 11:40 to `f5d4d2f1`); e21 blocked on e20; e22–e30 deferred with the rotation. esl-manager e10 READY; **e15 BLOCKED — anchor break**, see CA-Q6. Nothing applied. Claimed by this lane for the deploy; the esl-manager re-anchor is a joint decision with the section-07 lane. | customer-account (this lane) + section-07 lane | **CLAIMED (prep)** | `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md` |
| **CA-Q6** | **Two lanes built protection for the same function.** `build/section-07-switch-patches-20260921` (`ef75e672`, 22 Sep 11:05) routes esl-manager's `removeCallToConf` through its gated `confMemberControl` (tenant = stamped domain, current-member check) and installed it on 181 at 11:40; the old body survives as `__removeCallToConf_UNGATED_DO_NOT_CALL`. Our `e15_esl_hangup_tenant` still anchors on that old body (0 of 1 found; `uuid_kill` 3 not 2). `git merge-tree` RC2 × section-07: no add/add on patch code (conflicts only in this board, `BUILD-TENANT-SCOPING`, two `apply.sh` modify/delete). **Recommendation:** drop the `removeCallToConf` edit from e15 — the other lane already built it — and keep e15's `hangupUuid` / b-leg proof; re-measure e17/e19 after. Owner decision. | customer-account + section-07 | OPEN — decision | this row; `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md` §0 |
| **CA-Q7** | **Correction for another session:** `backup/tenant-api-live-voicemail-scope-20260923` (`5c7f0c09`, 23 Sep 04:48) backs up "two undeployed tenant-api access-control patches found live on 181 … exist nowhere in git". They are RC2 rungs 36–37 (`backend-patches/c2-recordings-scope/patch_tenant_api_recording_scope.py`, `backend-patches/c10-voicemail-access/patch_tenant_api_voicemail_access.py`), applied by this lane at 15:46:55 on 22 Sep with the owner's deploy approval, with `.bak-recscope-*` / `.bak-vmscope-*` backups and manifests beside the files. Its reading that nothing is loaded and the enforce flag is unset is correct. | customer-account | INFO | CA-D1 |
| **CA-Q8** | `RELEASE-CANDIDATE-RC2` §4 omits the `TENANT_INTERNAL_AUTH` switch, whose unset value is ENFORCE (`patch_tenant_internal_auth.py` line 36). Found at the reload step. Doc fix owed; the rule "every switch ships report" held only because the operator read the middleware first. | customer-account | OPEN — doc | `docs/DEPLOY-LOG-STAGE1-2026-09-22.md` (tenant-api section) |
| **CA-D3** | **PAUSED 23 Sep 2026 (owner, budget) with Stage 1 DEPLOYED on 181 and nothing in flight.** default-api 22 Sep 14:15:56, crm-integration-api, tenant-api 23 Sep 08:50:30 (pid 3436082 / restarts 20; gate in report mode, proven). Every switch report/unset. Stage 2 prepared, not applied: socket-api e09/e14/e16/e18 + esl e10 READY on re-cut pins; **CA-Q6 SETTLED by Section 7 with live evidence — drop e15's `removeCallToConf` edit, keep its hang-up proof, re-measure e17/e19** (builder task, not started). e21 waits on e20 + a watch day; e22–e30 deferred to rotation. Stages 3–4 not started. **Caution from the orchestrator, 23 Sep ~11:20:** FreeSWITCH's event socket (8021) on 181 is not listening (container unhealthy); calls unaffected; nothing of Section 6's that depends on ESL was measured in that window and none of Section 6's results rely on it. Nothing of this lane exists only on 215: every commit is on `main` (6777402e+) or on `docs/customer-account-stage1-deployed-20260923`; scratch clones hold only replicas of 181's files. Not LIVE VERIFIED. | customer-account | **PAUSED / DEPLOYED (Stage 1)** | `docs/DEPLOY-LOG-STAGE1-2026-09-22.md`, `docs/DEPLOY-DAY-PREP-STAGE2-2026-09-22.md` |

## Freshness

**Cutoff: 18 September 2026.** Nothing on this board has been retested by the
Auditor since it was opened. Every row above is therefore stated at its
*reported* state, and Phase 0 row P0-6 exists precisely to fix that for the
inherited rows. Treat anything without an Evidence cell as OPEN.
