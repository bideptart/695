# Platform account — the deploy commands, written out and NOT run

**23 September 2026.** Every command below names its host. **None has been run.**
Each step needs the owner's separate yes, is run by the owner's developer, never
while another deploy is running, and has its rollback beside it. Steps are in
dependency order; a step's `--check` (or dry run) is run and read before its
`--apply`.

Hosts: **215** = 134.119.214.215 (source, this repo). **THE RUNTIME HOST IS 104.131.68.96**
(`Unified-Backend`, alias `mcm-backend-new`, since 25 Sep 2026). **Every “181” below means
the current runtime host**: this plan was written against 104.194.8.181, which was the
runtime until 25 Sep and is now unreachable and serving nothing. 142.93.121.121 is retired.

**Re-anchor before anything (measured 28 Sep on 104.131.68.96):** D0 was REDONE on 28 Sep against this host (gate `74d7945`): the patch is now TWO files —
`routers/Admin/index.js` `6cd81220…` and `controllers/Admin/OrganisationController.js` `95d5c6b1…` —
because `controllers/CronController.js` (`8100946c…`) was rewritten by another lane with its own
auto-recharge locking and idempotency fix, so our D-4 patch to it is WITHDRAWN pending the owner's
decision (see D-4 below). The gate registry covers **160** routes (11 added by other lanes since
24 Sep: `/company-ops/*`, `/number-purchase/*`, `/did/add`). Router re-anchored (`343b3212…`).
Metering scripts unchanged (7c45a7a5 / bd151f57). A1 is UNDONE on this host (42 readable `.env.bak*`).

**What this plan never does:** rebuild any service from source on 181; build or
deploy this repository's frontend (`unified.mycountrymobile.com`) — the
platform-account branch carries no change for it; switch on charging, dunning
actions, fraud auto-restrict, purge, erasure, the provisioning executor, or any
new timer.

## A — hygiene (no code)

| # | Host | Command (from 215) | Rollback |
|---|---|---|---|
| A1 | 181 | `bash backend-patches/platform-account/deploy-steps/step-a1-envbak-perms.sh --check` then `… --apply` | `chmod 0644` from the list the check printed (the script prints it) |
| A2 | hosting console | Owner confirms the managed MongoDB cluster `db-mdb-sfo3-13875-…` is deleted, or rotates `doadmin` | n/a |
| A4 | 181 | Rotate the Kamailio DB password (`/etc/kamailio/kamailio.cfg:144` and the MySQL user); `kamcmd core.uptime` before and after; `sl.stats` must keep counting | previous password from the `.bak` the edit makes |

## B — database (additive only)

**Order corrected by the 23 Sep rehearsal on 215** (`platform-api/docs/REHEARSAL-2026-09-23.md`):
MySQL 8 refuses a GRANT on a table that does not exist yet, so the grants come AFTER the
migrations. Real order: B1 → B3 → B4 → B2 → B5 → B6.

| # | Host | Command | Rollback |
|---|---|---|---|
| B1 | 181 | `mysqldump mycountrymobile_db > /home/mysql/pre-platform-account-$(date +%F).sql` (nightly dump also exists) | n/a |
| B3 | 181 | `CREATE DATABASE mcm_control;` then `cd /opt/platform-api && npm run migrate -- status` (nothing applied) → `npm run migrate -- up` (28 migrations, 74 tables, `mcm_control` only; rehearsed up → down → up identical) | `npm run migrate -- down` |
| B4 | 181 | `mysql mycountrymobile_db < platform-api/migrations-main/001_companies_service_status.sql` (3 defaulted columns; every company reads ACTIVE — rehearsed) | the file's own `-- down` block (there is no separate `.down.sql`) |
| B2 | 181 | the generated service user and grants: `mysql < platform-api/scripts/mysql-audit-grants.sql` (74 tables; `admin_action_audit`, `recording_access_log`, `ledger_entry` get SELECT+INSERT only). Then prove it as that user: INSERT into `admin_action_audit` succeeds, UPDATE and DELETE are refused (control: UPDATE on an ordinary table succeeds) | `DROP USER …` |
| B5 | 181 | `mysql mycountrymobile_db < call-manager-api/migrations/20260921_01_emergency_numbers.up.sql` (seeded list) | its `.down.sql` |
| B6 | 181 | metering schemas from `58635c6`: `for f in metering/schema/00{1..6}*.sql; do mysql mycountrymobile_db < $f; done` (new tables + nullable `service`, `company_deleted_at` on `usage_meter`, 6,229 rows) | each schema file's `-- down` block, in reverse |

**Open defect from the rehearsal, being fixed before this section runs:** under exactly these
grants the audit log never wrote a row (`SELECT … FOR UPDATE` needs UPDATE privilege on
MySQL 8.0.13+; the failure was swallowed and `verify-chain` said "intact" over zero rows).
Do not run section B/C until the platform-api fix lands and is re-audited.

## C — the platform service (new process, touches nothing running)

| # | Host | Command | Rollback |
|---|---|---|---|
| C1 | 215 | `git clone backend-patches/platform-account/bundles/platform-api-main.bundle /tmp/platform-api && git -C /tmp/platform-api verify` → tarball to 181 | delete |
| C2 | 181 | `/opt/platform-api`: `npm ci && npm run build && npm prune --omit=dev` (`tsc` is a devDependency — `--omit=dev` before the build fails, rehearsed); `.env` from `env.example` with `ADMIN_JWT_SECRET` ≠ `JWT_SECRET` (the service refuses to start when equal or unset — rehearsed) | `rm -rf /opt/platform-api` |
| C3 | 181 | `npm run bootstrap -- --email <owner email> --legacy-admin-uuid <admins.uuid>` (first platform_owner; rehearsed: output contains no secret) | `DELETE FROM mcm_control.admin_user …` |
| C4 | 181 | `pm2 start dist/src/server.js --name platform-api` on `127.0.0.1:<port>`; `curl 127.0.0.1:<port>/api/platform/v1/health` (bare `/health` is 404 — rehearsed) | `pm2 delete platform-api` |
| C5 | 181 | nginx: one `location /api/platform/ { proxy_pass http://127.0.0.1:<port>/api/platform/; }` in the api2 server block; `nginx -t && systemctl reload nginx` | remove the block, reload |
| C6 | 181 | timers: `cp platform-api/deploy/systemd/*.timer *.service /etc/systemd/system/` — **do not enable** | rm |

## D — the admin gate (default-api, anchored patch, no rebuild)

Prerequisites: C4 healthy; C3 done. Deploy window: `ADMIN_LEGACY_TOKEN=on` in
default-api `.env` for the cut-over only, then off.

| # | Host | Command | Rollback |
|---|---|---|---|
| D-1 | 181 | **Prerequisite added 24 Sep (PA-GAP-2):** create the gate's own restricted MySQL login before D3 — `mysql < backend-patches/platform-account/admin-gate/mysql-gate-user.sql` (the `platform_api` user with exactly platform-api's generated grants: SELECT+INSERT on the audit table, UPDATE/DELETE revoked) — and put `PLATFORM_GATE_DB_HOST/PORT/USER/PASSWORD/NAME` in default-api's `.env`. The gate refuses to start without them; it never falls back to the app's own `mcmuser` connection. Prove as that user: INSERT into `admin_action_audit` succeeds, UPDATE/DELETE refused (control: as root they succeed) | `DROP USER …`; remove the five env lines |
| D-1 note 0 | — | **What "not deployable" meant on 28 Sep, stated exactly:** the shipped patcher still named `CronController.js`; run against the genuine dist, `--check` found that anchor 0 times and **wrote nothing** — that is the refusal mechanism working as designed. Nothing wrong was ever going to be written; the delivery simply could not proceed until the third file was dropped from the shipped scripts (done at gate `3f51fa4`: the shipped patcher, rollback, deploy and tests now name two files; atomicity 14/14 with the shipped scripts). | n/a |
| D-1 note | — | **Grants finding, stated plainly (28 Sep):** the earlier `mysql-gate-user.sql` granted `SELECT ON mcm_control.companies` — a table that does not exist. MySQL accepted the grant, it did nothing, and the code that needed it failed closed with `403 SCOPE_UNRESOLVABLE`, which looked like a permissions decision rather than a missing table. Fixed at gate `74d7945` (grant on `mycountrymobile_db.companies`; boot probe `SELECT 1 FROM <main>.companies`). **Rule adopted for this gate:** a grant on a non-existent object is a build error — every table named in the grants file must exist in the target schema at deploy time; D-1's proof step checks this before D3. The discriminating test (200 with the fix, 403 with it reverted, under the gate's own pool) is kept in the delivery as the proof. Open gap until the auditor closes it: `tests/atomicity.sh` was written for the old three-file patcher and was not run against the two-file one. | n/a |
| D0 | 215 | **Re-anchor first, every time.** 181's admin router is hand-patched between our runs (23 Sep 07:47: `routers/Admin/index.js` became md5 `6f09ce08…`, new SMPP/SMS/RCS routes). Fetch a fresh copy of the live dist (read-only), rebuild the live-route fixture from the real router, give every new route a permission key in `routePermissions.ts`, re-prove the patcher (check / apply / idempotent / rollback) on that copy, refresh the bundle. **If D1 reports an anchor mismatch, stop; do not force.** | n/a |
| D1 | 104.131.68.96 | `cd backend-patches/platform-account/admin-gate && python3 patch_platform_admin_gate.py` (`--check` default; anchors must be md5 6cd81220… (index.js) and 95d5c6b1… (OrganisationController.js) as re-pinned by the D0 redo on 28 Sep; refuses otherwise). **Re-measure both on the day; other lanes patch this dist daily.** | n/a |
| D2 | 181 | `bash deploy.sh --apply` (temp+rename per file, manifest, `.bak-platformgate-<stamp>`) | `bash rollback-platform-admin-gate.sh` (restores from the manifest, verifies md5s) |
| D2½ | 181 | **Hard precondition for ANY reload of default-api (added 24 Sep):** the dist on 181 accumulates other lanes' hand-patches that the running process has never loaded. Before D3: `cd /var/www/prod/default-api && for f in $(find dist -name '*.js' -not -name '*.bak*' -newermt "$(pm2 start time)"); do node --check "$f" || echo FAIL $f; done` must report **0 failures** (control: the sweep must list at least one file, and a deliberately broken scratch copy must be caught); then Section 6's module-load gate over the whole dist must pass. On 24 Sep `dist/validators/MetaValidator.js` (another lane's WHATSAPP_TEMPLATES_V1 patcher, applied twice) did not parse, so a reload that day would have crash-looped the API. **Freeze of 24 Sep lifted the same day after a proper repair (verified: one declaration, parses, 23/23 newer files parse, control catches a planted duplicate). This sweep is a PERMANENT step, not a one-day measure: this platform routinely leaves other lanes' dormant files on a service between restarts.** | n/a |
| D3 | 181 | `bash deploy.sh --reload` (`pm2 reload default-api`; boot check must print `BOOT OK, 160 routes`) | rollback + reload |
| D4 | 181 | `bash verify-live.sh` (401 on a customer token, 403 read_only on a mutating route, 404 invented, audit rows present — each with its control) | as above |

## D-4 — auto-recharge idempotency: WITHDRAWN from this patch, owner's decision

On 104.131.68.96 `controllers/Admin/../CronController.js` now carries another lane's rewrite of
`autoRechargeLowBalanceHandler()` with its own `GET_LOCK` and Stripe idempotency key (found by the
D0 redo, 28 Sep). Our D-4 patch targets the same function and is not applied. The owner decides:
keep the other lane's fix (recommended if it is audited), or replace it with ours. Neither is done
here.

## E — metering (scripts on 181; timers unchanged; PINNED at 58635c6)

**Install from metering commit `58635c6` — the commit the auditor confirmed — and
nothing above it.** Three later commits (`631ba56`, `0eaea63`, `4163c9c`, "charge-ledger
option A", another session) were audited separately on 23 Sep as SAFE-IF-PINNED-OFF
with one finding: their off switch is a default, not a pin (`--apply` or `--mode enforce`
turns it on; `--reverse-all` and `--enroll all` act without `--apply`; the unset default
is dry-run, not off; the installer prints "CHARGE_MODE is dry-run" even when a preserved
settings file says enforce). They are not part of this plan.

**"Charging is pinned off" means all three of:** (1) no charge-ledger timer is installed
or started; (2) no `company_billing_mode` row exists with `mode='charge'` approved by two
different people; (3) nobody runs `charge-ledger.py` by hand with `--apply`.
`CHARGE_MODE=off` on its own is **not** a pin — it stops a timer only.

| # | Host | Command | Rollback |
|---|---|---|---|
| E1 | 181 | `cd /opt/metering-install && ./install.sh --check` (from `58635c6`; diff against `/opt/*.py` must show only the reviewed changes) | n/a |
| E2 | 181 | `./install.sh --apply` (compile all, stage, atomic rename; `.bak` beside each; **new timers installed DISABLED; existing two timers untouched; no charge-ledger timer at all**) | `./install.sh --rollback` |
| E3 | 181 | watch one tick: `journalctl -u usage-meter.service -n 50` — same row counts as before plus attribution rows; **no wallet moves** (mode stays `report`) | E2 rollback |
| E4 | 181 | prove the pin: `systemctl list-timers | grep -c charge` → 0; `SELECT COUNT(*) FROM mcm_control.company_billing_mode WHERE mode='charge'` → 0; `SELECT COUNT(*) FROM usage_meter WHERE mode='charged'` → 0 (control: `WHERE mode='report'` > 0) | n/a |

## F — the switch (watch-only mode; emergency-first)

Order from `pa3-delivery/DEPLOY-ORDER.md`. Go toolchain for any rebuild-check: `/usr/local/go/bin/go`.

| # | Host | Command | Rollback |
|---|---|---|---|
| F0 | 181 | `ADMISSION_MODE=shadow` in `/opt/call-manager-api/.env`, `/opt/fs-xml-api/.env` (if that Go service is ever started) and `/opt/fs-xml-api-1.2.5/.env` | remove the line (default is shadow anyway) |
| F1 | 181 | call-manager-api binary from the bundle: `build_api.sh` stop-copy-start; `curl -d 'number=…' 127.0.0.1:9004/v1/rates` control must answer with `"admission":"checked"` | copy back the previous binary (kept beside) |
| F2 | 181 | `cd backend-patches/platform-account/dialplan-router && bash apply-admission.sh` (`--check` default; refuses unless the live sha is one it was proven on — currently b3ecd55f…) then `--apply`; restart the router service; **make the control call first**: an ordinary outside number from a handset must connect exactly as before | the apply script's rollback (`.bak-admission-<stamp>`) + restart |
| F3 | 181 | Lua prompt map copy → `/etc/freeswitch/scripts/outbound_call_failure_handler.lua` (`.bak` beside); `fs_cli -x 'reloadxml'` | copy back |
| F4 | 181 | read a week of `admission.would_refuse` log lines before anyone proposes `enforce` | n/a |

## Process gap to close before any external hand-over (29 Sep)

Two lanes publish to the canonical frontend (`unified.mycountrymobile.com`) without
coordinating: on 28–29 Sep the deploy gate refused a frontend deploy because another lane had
deployed Captain Channels hours earlier and the newer build would have reverted it — the second
time the gate has caught a revert. The gate works; the process does not. One publisher, or one
queue, for the canonical frontend — the owner's decision.

## G — the console (admin-unified)

| # | Host | Command | Rollback |
|---|---|---|---|
| G0 | 215 | **Done 23 Sep (TESTED, not CONFIRMED):** build staged at `/home/ucaas/pa-console-build-20260923/dist/` — 19 files, `MANIFEST.sha256`, `BUILD-INFO.txt` (worktree `82a45ac`, `VITE_PLATFORM_API_BASE_URL` set, reference-vendor grep 0 with control 7, 564 tests). Built in a fresh worktree because `/home/ucaas/wt-admin-portal-platform` had been switched to another session's branch. Re-verify `sha256sum -c MANIFEST.sha256` before G2 | n/a |
| G1 | 215 | `cd /home/ucaas/wt-admin-portal-platform && npx vite build --mode unified` with `VITE_PLATFORM_API_BASE_URL=https://api2.mycountrymobile.com/api/platform/v1` | n/a |
| G2 | 181 | `cp -a /var/www/admin-unified/dist /var/www/admin-unified/dist.rollback-<stamp>`; `rsync -a --delete dist/ mcm-api-new:/var/www/admin-unified/dist/` | `rsync` the rollback copy back |
| G3 | browser | a platform_owner signs in (captcha, password, TOTP), opens Staff, Audit log, Invoices, Company 360; a refused route must not sign them out | G2 rollback |

## H — the real-call proof (needs the owner's yes and the disposable company)

Company "Unified Testing 345" `f19350a4-b7e9-4b30-a697-1a15be9ad07c`, 1 user, 0 numbers.
Control call first (ACTIVE): connects. `POST /api/platform/v1/companies/<uuid>/suspend`
with a reason → call again: in `shadow`, the call still connects and the router
log shows `admission.would_refuse ACCOUNT_SUSPENDED`; only after the owner
chooses `enforce` does it refuse. Reactivate. **Never dial an emergency number.**
Evidence read from the switch log on 181.

## What stays off after all of the above

Charging (`company_billing_mode` rows absent = report) · dunning `shadow` ·
fraud auto-restrict off · purge and erasure dry-run · provisioning executor
disabled · all new timers disabled · no email · no payment-provider call ·
`ADMISSION_MODE=shadow`.
