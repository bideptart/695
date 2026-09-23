# Platform account — the deploy commands, written out and NOT run

**23 September 2026.** Every command below names its host. **None has been run.**
Each step needs the owner's separate yes, is run by the owner's developer, never
while another deploy is running, and has its rollback beside it. Steps are in
dependency order; a step's `--check` (or dry run) is run and read before its
`--apply`.

Hosts: **215** = 134.119.214.215 (source, this repo). **181** = 104.194.8.181,
hostname `reliablesite` (everything that runs). ssh alias for 181 from 215:
`mcm-api-new`. 142.93.121.121 is retired — never.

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

| # | Host | Command | Rollback |
|---|---|---|---|
| B1 | 181 | `mysqldump mycountrymobile_db > /home/mysql/pre-platform-account-$(date +%F).sql` (nightly dump also exists) | n/a |
| B2 | 181 | `CREATE DATABASE mcm_control` + the generated user: `mysql < platform-api/scripts/mysql-audit-grants.sql` (74 tables; append-only tables get no UPDATE/DELETE) | `DROP DATABASE mcm_control; DROP USER …` |
| B3 | 181 | `cd /opt/platform-api && npm run migrate -- status` then `npm run migrate -- up` (28 migrations, `mcm_control` only) | `npm run migrate -- down` (proven up→down→up on staging) |
| B4 | 181 | `mysql mycountrymobile_db < platform-api/migrations-main/001_companies_service_status.sql` (3 nullable/defaulted columns; every company ACTIVE) | its `.down.sql` |
| B5 | 181 | `mysql mycountrymobile_db < call-manager-api/migrations/20260921_01_emergency_numbers.up.sql` (seeded list) | its `.down.sql` |
| B6 | 181 | metering schemas: `for f in metering/schema/00{1..6}*.sql; do mysql mycountrymobile_db < $f; done` (new tables + nullable `service`, `company_deleted_at` on `usage_meter`, 6,229 rows) | each schema file's `-- down` block, in reverse |

## C — the platform service (new process, touches nothing running)

| # | Host | Command | Rollback |
|---|---|---|---|
| C1 | 215 | `git clone backend-patches/platform-account/bundles/platform-api-main.bundle /tmp/platform-api && git -C /tmp/platform-api verify` → tarball to 181 | delete |
| C2 | 181 | `/opt/platform-api`: `npm ci --omit=dev && npm run build`; `.env` from `env.example` with `ADMIN_JWT_SECRET` ≠ `JWT_SECRET` (the service refuses to start otherwise) | `rm -rf /opt/platform-api` |
| C3 | 181 | `npm run bootstrap -- --link-legacy-admin <admins.uuid>` (first platform_owner; prints nothing secret) | `DELETE FROM mcm_control.admin_user …` |
| C4 | 181 | `pm2 start dist/src/server.js --name platform-api` on `127.0.0.1:<port>`; `curl 127.0.0.1:<port>/health` | `pm2 delete platform-api` |
| C5 | 181 | nginx: one `location /api/platform/ { proxy_pass http://127.0.0.1:<port>/api/platform/; }` in the api2 server block; `nginx -t && systemctl reload nginx` | remove the block, reload |
| C6 | 181 | timers: `cp platform-api/deploy/systemd/*.timer *.service /etc/systemd/system/` — **do not enable** | rm |

## D — the admin gate (default-api, anchored patch, no rebuild)

Prerequisites: C4 healthy; C3 done. Deploy window: `ADMIN_LEGACY_TOKEN=on` in
default-api `.env` for the cut-over only, then off.

| # | Host | Command | Rollback |
|---|---|---|---|
| D0 | 215 | **Re-anchor first, every time.** 181's admin router is hand-patched between our runs (23 Sep 07:47: `routers/Admin/index.js` became md5 `6f09ce08…`, new SMPP/SMS/RCS routes). Fetch a fresh copy of the live dist (read-only), rebuild the live-route fixture from the real router, give every new route a permission key in `routePermissions.ts`, re-prove the patcher (check / apply / idempotent / rollback) on that copy, refresh the bundle. **If D1 reports an anchor mismatch, stop; do not force.** | n/a |
| D1 | 181 | `cd backend-patches/platform-account/admin-gate && python3 patch_platform_admin_gate.py` (`--check` default; anchors must be md5 6f09ce08…/95d5c6b1…/1b62a0ce… as re-pinned by D0 on 23 Sep (router hand-patched 07:47 that day: 19 inbox/SMPP/SMS/RCS routes, now keyed); refuses otherwise) | n/a |
| D2 | 181 | `bash deploy.sh --apply` (temp+rename per file, manifest, `.bak-platformgate-<stamp>`) | `bash rollback-platform-admin-gate.sh` (restores from the manifest, verifies md5s) |
| D3 | 181 | `bash deploy.sh --reload` (`pm2 reload default-api`; boot check must print `BOOT OK, 149 routes`) | rollback + reload |
| D4 | 181 | `bash verify-live.sh` (401 on a customer token, 403 read_only on a mutating route, 404 invented, audit rows present — each with its control) | as above |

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
