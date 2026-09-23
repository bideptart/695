# Dress rehearsal — deploy sections B and C, 23 September 2026

**Host: 134.119.214.215 ("215") only. `104.194.8.181` was never contacted —
no command below names it, opens a connection to it, or references its
`mcm-api-new` SSH alias.** Throwaway container `pa-test-rehearsal` on
`127.0.0.1:33625`, `mysql:8.0`, random root password kept in a file deleted
at the end of the session. Never `ucaas-mysql` (the real container on 3306),
never `c12-rehearsal`. **Nothing was deployed.** The container, the scratch
clone of this repo, and every password file made for the rehearsal were
removed at the end.

Read first: `backend-patches/platform-account/deploy-steps/DEPLOY-COMMANDS.md`
sections B and C (in the `wt-platform-account-clean` worktree). This repo was
rehearsed at **HEAD `9f8784e06e2e49ccedddc3e23ed2ca9b6e9e0d5c`**, the commit
named in the task. Partway through, a different session committed
`cf7fa32` ("PA-GAP-1: add registry.document.read…") on top of it — see
**Note on a concurrent commit** at the end. It touches unrelated permission
code and did not affect anything below; the scratch clone used for section C
was made before that commit landed and carries `9f8784e` exactly.

---

## Section B — database

| # | Command | Result | Time | Host |
|---|---|---|---|---|
| B2a | `CREATE DATABASE mcm_control CHARACTER SET utf8mb4;` | OK | <1s | 215, container 33625 |
| B2b | `mysql < scripts/mysql-audit-grants.sql` (password substituted for `REPLACE_ME`), run **before any migration**, exactly as the doc orders it | **FAILED** — `ERROR 1146 (42S02): Table 'mcm_control.admin_grant' doesn't exist`. MySQL 8 refuses `GRANT` on a table that does not exist yet. | <1s | 215 |
| B3.1 | `npm run migrate -- status` | 28/28 `pending`, nothing applied | 1s | 215 |
| B3.2 | `npm run migrate -- up` | 28/28 applied; `mcm_control` now holds **74 tables** (`information_schema.tables` count, confirmed) | 2s | 215 |
| B4.1 | Seeded 3 rows into a minimal `companies` table (DDL taken from `scripts/proof-setup.ts` lines 78–84, matching `tests/integration/harness.ts`'s fixture), then `npm run migrate -- up --set main` applying `migrations-main/001_companies_service_status.sql` | Applied. All 3 existing rows read `service_status = ACTIVE`, `non_active_count = 0` | 1s | 215 |
| B4.2 | `npm run migrate -- down --set main --steps 1` | Reverted. `DESCRIBE companies` confirms `service_status`, `service_status_reason`, `service_status_at` and the index are gone; all 3 rows still present, untouched | <1s | 215 |
| B4.3 | `npm run migrate -- up --set main` (restore, so B2's column grant has something to grant on) | Applied again | <1s | 215 |
| B2b (retry) | `mysql < scripts/mysql-audit-grants.sql`, same script, run again now that `mcm_control`'s 74 tables **and** `companies.service_status` both exist | **Succeeded**, exit 0. `SHOW GRANTS FOR 'platform_api'@'%'` lists 71 read-write tables, 3 append-only tables (`SELECT, INSERT` only), `SELECT` on all of `mycountrymobile_db`, and the column-scoped `UPDATE (service_status, service_status_reason, service_status_at)` on `companies` | <1s | 215 |
| B2c | **Attack:** `INSERT INTO admin_action_audit (...)` as `platform_api` | Succeeded — 1 row inserted | <1s | 215 |
| B2d | **Attack:** `UPDATE admin_action_audit SET reason='tampered' WHERE id=1;` as `platform_api` | **Refused** — `ERROR 1142: UPDATE command denied to user 'platform_api'@'127.0.0.1' for table 'admin_action_audit'` | <1s | 215 |
| B2e | **Attack:** `DELETE FROM admin_action_audit WHERE id=1;` as `platform_api` | **Refused** — `ERROR 1142: DELETE command denied` | <1s | 215 |
| B2f | **Control:** `UPDATE admin_user SET full_name=… WHERE uuid=…;` (a normal read-write table) as `platform_api` | Succeeded — row changed, read back correctly | <1s | 215 |
| B3.3 | `npm run migrate -- down --steps 28` | Reverted all 28. `mcm_control` left holding **1 table** (`schema_migrations`, the runner's own bookkeeping table — not a migration — empty, 0 rows) | 2s | 215 |
| B3.4 | `npm run migrate -- up` (again) | Applied all 28 again; **74 tables**, same set as B3.2 (table-name list diffed, identical) | 2s | 215 |
| B3.5 | `npm run migrate -- status` | 28/28 `applied` | 1s | 215 |

### B2/B3/B4 ordering — the actual dependency order is not what the doc lists

DEPLOY-COMMANDS.md lists **B2 (grants) → B3 (mcm_control migrate) → B4
(companies column)**. On real MySQL 8 that order **cannot succeed**:

1. `GRANT ... ON mcm_control.<table>` fails until B3's migrations have created
   the table (proven above: B2 attempted first, failed with `ERROR 1146`).
2. The column-scoped grant `GRANT UPDATE (service_status, …) ON
   mycountrymobile_db.companies` fails until B4 has added those columns
   (proven: after B3 alone, the same script now fails with `ERROR 1054
   Unknown column 'service_status'`).

**The only order that actually works is B3 → B4 → B2.** DEPLOY-COMMANDS.md
needs correcting — either reorder the B table, or split B2 into "create the
user" (works any time) and "apply the grants" (needs B3 and B4 done first).

### Other B-section findings

- `scripts/mysql-audit-grants.sql` grants `SELECT ON mycountrymobile_db.*`
  using that **literal, hardcoded name** — it is not driven by `DB_MAIN_NAME`.
  That matches production (the real database really is named
  `mycountrymobile_db`), so this is not a defect, just worth knowing before
  anyone points `DB_MAIN_NAME` somewhere else.
- `migrations-main/001_companies_service_status.sql` has **no separate
  `.down.sql` file** — the rollback lives in the same file under a
  `-- migrate:down` marker, exactly like every other migration. DEPLOY-COMMANDS.md's
  B4 rollback column says "its `.down.sql`", which does not exist as a
  filename; it should say "the file's `-- migrate:down` section" or similar.

---

## Section C — the platform service

| # | Command | Result | Time | Host |
|---|---|---|---|---|
| C1 | `git clone /home/ucaas/UCAAS/mcm-repos/platform-api scratch-clone` | OK, `HEAD` = `9f8784e06e2e49ccedddc3e23ed2ca9b6e9e0d5c`, no uncommitted changes carried over | 1s | 215 |
| C2a | `npm ci --omit=dev` | OK — 120 packages, 0 vulnerabilities | 1s | 215 |
| C2b | `npm run build` (right after `--omit=dev`, exactly as the doc's C2 line reads) | **FAILED** — `sh: 1: tsc: not found`, exit 127. `typescript` is a `devDependency`; `--omit=dev` strips it, so the build step cannot run | <1s | 215 |
| C2c (workaround) | `npm ci` (full, with devDependencies) then `npm run build` | Both succeeded — 237 packages, `tsc` + `build:authz` completed, `dist/src/server.js` produced | 2s + 9s | 215 |
| C2d | Boot with `.env` from `env.example`, `ADMIN_JWT_SECRET` ≠ `JWT_SECRET`, pointed at the container | `loadConfig()` accepted it (proven again indirectly by the server starting cleanly in C4) | — | 215 |
| C2e | Boot refusal test: `ADMIN_JWT_SECRET === JWT_SECRET` | **Refused** — `BootRefusal: ADMIN_JWT_SECRET is equal to JWT_SECRET…` | <1s | 215 |
| C2f | Boot refusal test: `ADMIN_JWT_SECRET` unset | **Refused** — `BootRefusal: ADMIN_JWT_SECRET is not set…` (see the dotenv note below — the first attempt at this test false-passed) | <1s | 215 |
| C3a | `npm run bootstrap -- --link-legacy-admin <uuid>`, exactly as DEPLOY-COMMANDS.md's C3 line reads | **FAILED** — `--email is required.` `--link-legacy-admin` is not a flag the CLI recognises; the real flag is `--legacy-admin-uuid`, and `--email` is required but not mentioned in the doc's command | <1s | 215 |
| C3b (corrected) | `npm run bootstrap -- --email rehearsal-owner@example.test --legacy-admin-uuid <uuid>` (with `BOOTSTRAP_PASSWORD` set in the environment, not the command line) | Succeeded — catalogue seeded (81 permissions, 8 roles, 212 role links), platform owner created, grant issued | 2s | 215 |
| C3c | Grep the full stdout for the literal password, and for "password", "token", "secret" | **0 matches for all three** — only admin uuid, email, legacy-admin uuid and grant uuid printed | <1s | 215 |
| C4a | `node dist/src/server.js` on port 18091 (not pm2; 8091 was already taken by something unrelated on this host) | Started: `platform-api listening on 18091: 200 routes, 188 behind a permission key` | 2s | 215 |
| C4b | `curl 127.0.0.1:18091/health`, exactly as DEPLOY-COMMANDS.md's C4 line reads | **404.** There is no bare `/health` — the health route is mounted under the API prefix | <1s | 215 |
| C4c | `curl 127.0.0.1:18091/api/platform/v1/health` | **200** — `{"data":{"status":"ok","service":"platform-api"}}` | <1s | 215 |
| C4d | `POST /api/platform/v1/auth/login` with the bootstrapped admin's email/password and `captcha_token: "test-captcha-ok"` (`CAPTCHA_PROVIDER=test`, the built-in double named in the README) | **200** — a JWT with an 8-hour expiry, `mfa_required: false` | <1s | 215 |
| C4e | `GET /api/platform/v1/auth/me` with that token | **200** — correct identity, `roles: ["platform_owner"]`, 84 permission keys listed | <1s | 215 |
| C5 | nginx location block written to a scratch file, `nginx -t -c` against a minimal scratch config (`which nginx` → `/usr/sbin/nginx`, present on 215) | **Syntax OK** (`nginx: configuration file … test is successful`). Nothing under `/etc/nginx` was read, written or reloaded | <1s | 215 |
| C6a | List `/etc/systemd/system/platform-api-*` on the real host | **None present** — C6 has never actually been run on 215 | <1s | 215 |
| C6b | Copy the 5 `.service`/`.timer` pairs to a scratch directory (not `/etc/systemd/system`) and `systemd-analyze verify` them | All 10 files verify with **no errors or warnings** | <1s | 215 |
| C6c | `npm run verify-chain` after the login + `/auth/me` calls | Printed `rows checked: 0`, `CHAIN INTACT` — **see the defect below; this "intact" result is trivially true and misleading** | 1s | 215, container 33625 |

### The dotenv gotcha that nearly produced a false pass

The first attempt at C2f (unset `ADMIN_JWT_SECRET`, expect refusal) **appeared
to succeed booting** — wrong. `src/config/env.ts` calls `dotenv.config()` at
import time, and dotenv fills in any environment variable that is *not
already set* from a `.env` file sitting in the current directory. Deleting
`process.env.ADMIN_JWT_SECRET` in a test script does not stop dotenv from
refilling it from the `.env` file next to it a moment later. The corrected
test moved `.env` out of the way first. Not a source defect — a note for
whoever re-runs this test: **run boot-refusal tests from a directory with no
`.env` file present**, or the test can silently pass for the wrong reason.

### The defect that matters most: the audit chain never writes, under its own documented grants

After the C4 login and `/auth/me` calls (2 requests, both audited routes by
the README's own description — "a public route is still audited"), the
server log showed:

```
AUDIT WRITE FAILED for <request-id>: SELECT with locking clause command denied
to user 'platform_api'@'172.17.0.1' for table 'admin_action_audit'
```

five times (once per request that touches the audit writer, including the
background sweep). `admin_action_audit` had **zero rows** afterward, despite
two genuine, successful, 200-status requests against the running service.

**Root cause, reproduced directly at the SQL level:**
`src/services/audit.ts:211` reads

```sql
SELECT row_hash FROM admin_action_audit ORDER BY id DESC LIMIT 1 FOR UPDATE
```

to serialise the hash-chain write across concurrent requests. The exact same
query **without** `FOR UPDATE` succeeds as `platform_api`; **with**
`FOR UPDATE` it is refused with MySQL error 1142. As of MySQL 8.0.13, a
locking read (`FOR UPDATE` / `FOR SHARE`) requires the `UPDATE` privilege on
the table **in addition to** `SELECT`, even though the statement never writes
a row — this is documented MySQL behaviour, not a bug in MySQL. Confirmed on
`mysql:8.0.46`, the same major version the container ran.

**The append-only grant that `scripts/mysql-audit-grants.sql` creates
(`SELECT, INSERT` only, contract 3.4) is incompatible with the code that is
supposed to write through it.** Under the grants the deploy doc itself
prescribes, in a real deployment:

- Every request's audit row silently fails to write.
- The failure is caught, logged to stderr only
  (`src/middleware/audit-writer.ts:79-83`), and **never surfaces to the
  caller** — the request itself still returns its normal 200/403/etc.
- `npm run verify-chain` reports `CHAIN INTACT` because an empty chain is
  trivially intact — **it gives false comfort**, not a working guarantee.

This defeats the entire audit log, which the README calls the record of "who,
when, from which address, which capability, which route, which customer, what
changed, the outcome … and the reason" for "every request, refusals
included." It is silent, so nobody would notice without watching the process
log at the moment it happens — exactly the failure mode `verify-before-claiming`
warns about. **Reported, not fixed**, per this rehearsal's rules. It sits in
`src/services/audit.ts` (the locking read) and/or
`scripts/mysql-audit-grants.sql` (the grant that cannot support it) —
whoever fixes it should decide whether to drop `FOR UPDATE` in favour of the
existing in-process `chain` promise plus a different cross-process lock, or to
grant the minimum privilege MySQL actually requires for a locking read.

**Fixed in `df7cae47d5e24a48f386a15c5d5154945f79deb0`.** `FOR UPDATE` is gone,
replaced by a named `GET_LOCK`/`RELEASE_LOCK` (`withAuditChainLock` in
`src/core/single-instance.ts`) plus a plain `SELECT`, which needs only the
`SELECT, INSERT` the append-only grant already gives. The service also now
fails closed: a request whose audit row cannot be written is refused `500
AUDIT_UNAVAILABLE` instead of answering normally with a silent gap in the
log, for every gated route including reads and login, health excepted.
`npm run verify-chain` on an empty table now prints `NO ROWS` and exits 2
instead of the misleading `CHAIN INTACT` seen at C6c above.
`tests/integration/int-audit-grants-2026-09-23.test.ts` reruns this
rehearsal's own C4/C6 steps under the generated `platform_api` grants —
migrated as root, grants applied unmodified — and passes; see `HANDOVER.md`
§3.6. TESTED by the builder; not yet CONFIRMED by an independent auditor.

---

## What 181 will need that 215 did not

215 already has Docker, Node 22, npm, and nginx installed system-wide, and this
rehearsal ran as root with a throwaway container standing in for a database
that already exists on 181 in its real, populated form. 181 will need: a
`platform-api` **system user** that is not root, to own `/opt/platform-api`
and run the systemd units as (the unit files already name `User=platform-api`
`Group=platform-api`); the directory `/etc/platform-api/` for the real `env`
file at mode 0600; a **real, permanent MySQL password** for `platform_api`
generated and stored the way 181 stores its other service credentials, not
the disposable one this rehearsal deleted; the actual free port for
`PORT` (this rehearsal used 18091 only because 8091 was already taken by
something unrelated on 215 — 181 needs its own free-port check); a firewall/
bind check that the service only listens on `127.0.0.1`, since nginx is what
faces the internet; the real api2 server block to receive the `location
/api/platform/` block proven syntactically valid here (only that fragment was
checked — the full live config on 181 was never touched or read); and,
**before any timer is enabled**, a decision on the audit-chain defect above,
since 181's `mycountrymobile_db` is the real one and the same grants script
is named for it verbatim in DEPLOY-COMMANDS.md B2.

---

## Note on a concurrent commit

Partway through this rehearsal, `git log` on this repo showed a new commit,
`cf7fa32` ("PA-GAP-1: add registry.document.read…"), authored by another
session at 14:03:13 UTC — after this rehearsal's assigned `HEAD` (`9f8784e`)
and while this rehearsal was running. It touches
`packages/authz/src/permissions.ts` and `packages/authz/src/roles.ts` only,
unrelated to anything rehearsed above. The scratch clone used for section C
was made before that commit landed and is confirmed to carry `9f8784e`
exactly, so nothing in this rehearsal's C-section results reflects that
change. Flagged for visibility, not investigated further — out of this
task's scope.

---

## Status

**TESTED.** Every step above ran against a throwaway container and a scratch
clone on 215, and produced the output recorded here. **Not CONFIRMED** — an
auditor who did not build this needs to reproduce it independently, per
`HANDOVER.md` §10 item 1. **Not deployed. 181 was never contacted.**
