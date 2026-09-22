# Stage 1 deploy log — 22 September 2026

Host of every line below: **181** = `104.194.8.181` (`ssh mcm-api-new`,
`hostname` = `reliablesite`) unless a line says **215** (this build machine).

Branch `release/customer-account-rc2-20260921`, from tip `97544ac3`.
Owner approval: given ("yes deploy"). Sole deployer for this window.

**Scope of Stage 1:** RC2 §3 Step 0 (`audit-outcome`) through every
`default-api` / `tenant-api` / `crm-integration-api` step — Steps 0, 1, 2, 3, 5,
7, 8, 9, 9b, 10. **Out of scope today:** Step 4 (socket-api, esl-manager),
Step 6 (the `fs-xml-api` switch chain), the website, every enforcement-switch
flip, the internal-secret rotation, and every migration the ORDER marks
SANDBOX-ONLY.

Status word used here: **DEPLOYED** = installed on 181 and proven running by
process-start-newer-than-file-mtime + a clean `pm2 logs` start + live probes with
controls. **Never LIVE VERIFIED** — that needs a real handset and the auditor.

---

## Staging area on 181

`/root/mcm-deploy-stage1-20260922/` — packages copied there because several
patchers locate their payload from `__file__` / `BASH_SOURCE` and cannot be
piped. Removed at the end of the stage; its presence is recorded here rather
than hidden.

---

## PRE-FLIGHT — 08:35 UTC, read-only on 181

### pm2, before anything

| Service | pid | started |
|---|---|---|
| `default-api` | 475745 | 2026-09-21 11:16:54 UTC |
| `tenant-api` | 2152825 | 2026-09-19 14:57:51 UTC |
| `crm-integration-api` | 258894 | 2026-09-18 11:30:39 UTC |

### The pins, read on 181 at 08:35 UTC

| File under `/var/www/prod/default-api/` | md5 on 181 | prep doc expects | |
|---|---|---|---|
| `dist/app.js` | `b12a943227b451759deba7981ca3eee5` | `b12a9432…` (post-`ai2`) | OK |
| `dist/controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | `b346ec06…` | OK |
| `dist/controllers/AuthController.js` | `52f2989ae5e68be2928e9f9cf4ca008e` | `52f2989a…` | OK |
| `dist/middlewares/AuditTrail.js` | `3fec0fc696f721ec319a2ce3bcb9ed72` | `3fec0fc6…` | OK |
| `dist/services/AuditLogService.js` | `231e993b12c58621633f4112f9c7c21e` | `231e993b…` | OK |
| `dist/models/CompanyAuditLog.js` | `16d4d32d20af327106281fd0289f95f2` | `16d4d32d…` | OK |
| `dist/constants/workdayPermissions.js` | `20fd43c75401a8d029c4a5ac20489132` | `20fd43c7…` | OK |
| `dist/helpers/auditOutcome.js` | **absent** | absent (C9 installs it) | OK |
| `dist/services/settingsResolver.js` | **absent** | absent (C5 installs it) | OK |

**No drift.** Every Stage 1 pin is the byte the release was built against.

### `mycountrymobile_db.company_audit_logs`, before Step 0.1

| | |
|---|---|
| columns | **13** |
| `outcome` | **absent** |
| `status_code` | **absent** |
| `company_uuid` (positive control) | **present** |
| `zz_not_a_column` (negative control) | absent |
| rows | **737** |

The two controls are what make the two absences evidence rather than a query
looking in the wrong place.

### Carried in from another session — recorded, not ours

At **07:25:30 UTC today** a session that is not this one applied a patch named
`ai2` to 181: one CORS line in `default-api/dist/app.js`
(`ai.` → `ai2.mycountrymobile.com`) and `AI_API_URL` in the `.env` of
`default-api`, `chat-api` and `sms-api`. **`default-api` has not been restarted
since**, so those bytes are on disk and are not running. **The Step 0.3 restart
in this log is what activates them.** Nobody here has read the `.env` contents.
The `app.js` pin was re-cut for this before the day started; it matches.

---

## The standing probe set, and why the brief's one was replaced

The brief names an unauthenticated `GET https://api2.mycountrymobile.com/api/user/list`
as the control that "must be 401 as before". **It is not 401 and never was.**
Measured on 181 at 08:41 UTC, before any restart: it answers **404**, because
`/api/user/list` is a **POST** route (`dist/routers/userRoute.js`,
`.post("/list")`). A GET to it matches nothing. The negative control
`GET /api/user/zz-not-a-route-control` answers **404** as well, so that probe
could not tell a guarded route from a missing one and proved nothing.

Replaced with a set that discriminates, and used unchanged at every restart
below. Every one is a **read**; nothing in this log sends a request that writes
or buys.

| Probe (unauthenticated, via Cloudflare → 181) | Meaning | Expected |
|---|---|---|
| `GET /api/user/cards` | a guarded GET — the positive control that auth is enforced | **401** |
| `GET /api/media/zz/recording/zz.wav` | the recording route C9, C2 and C10 all touch | **401** |
| `GET /api/user/zz-not-a-route-control` | the negative control — proves a 401 is a decision, not the default | **404** |

Baseline, 08:41 UTC, **before** the first restart: `401 · 401 · 404`.

> **Noted in passing, not ours to fix today.** `GET /api/user/me` answers
> **200 unauthenticated** on 181. That is outside Stage 1's blast radius and no
> package in this release touches it, so it is recorded here for the auditor
> rather than acted on.

---

## Step log

| # | Step | Result |
|---|---|---|
| — | Pre-flight | RECORDED — no drift |
| 0.1 | `audit-outcome` migration | **DEPLOYED** |
| 0.2 | `audit-outcome` dist files | **DEPLOYED** |
| 0.3 | `pm2 restart default-api` | **DEPLOYED** |
| — | `c1-guard-dist` e06 `audit-record-rejections` | **SKIPPED** — superseded by 0.2, see below |

---

### Step 0.1 — `audit-outcome` MySQL migration · **DEPLOYED**

Host **181**. Package copied to `/root/mcm-deploy-stage1-20260922/default-api/audit-outcome/`
with `patch-guard.sh` at the staging root, because the script's S0-6 guard finds
that guard from `BASH_SOURCE` and so cannot be piped over ssh.

| | |
|---|---|
| DDL before | `mysqldump --no-data mycountrymobile_db company_audit_logs` → 56 lines, kept at `/root/mcm-deploy-stage1-20260922/dbbackup/company_audit_logs.DDL.before.sql` |
| rows before | **737** |
| check run | `bash apply-audit-outcome-columns.sh` → **exit 0**, reports `outcome: no`, `status_code: no`, index `no`, and prints the exact `ALTER` |
| apply run | `bash apply-audit-outcome-columns.sh --apply` → **exit 0**, `APPLIED` |
| backup (taken by the script, in the same run) | `/var/backups/mcm-audit-outcome/company_audit_logs.20260922T083808Z.sql` — **402,124 bytes** |
| second apply (idempotence) | **exit 0**, `ALREADY APPLIED - both columns and the index are present. Nothing to do.` — proven by running it, not asserted |

Schema verified afterwards by reading the database, not by trusting the exit code:

| | before | after |
|---|---|---|
| column count | 13 | **15** |
| `outcome` | absent | `varchar(12) NOT NULL DEFAULT 'succeeded'` |
| `status_code` | absent | `smallint unsigned NULL` |
| index `company_audit_logs_company_outcome_time` | absent | present, 3 parts: `company_uuid`, `outcome`, `created_at` |
| rows | 737 | **737** |
| `SELECT outcome, COUNT(*) GROUP BY outcome` | — | `succeeded  737` |

All 737 pre-existing rows read `succeeded`, which is what the script says it
intends: every one of them was written under the old 2xx-only rule, so a success
is the only thing any of them could have been.

**Reverse command:** `mysql mycountrymobile_db < /var/backups/mcm-audit-outcome/company_audit_logs.20260922T083808Z.sql`

### Step 0.2 — `audit-outcome` dist files · **DEPLOYED**

Host **181**, `/var/www/prod/default-api/dist/`.

| | |
|---|---|
| check run | `bash apply-audit-outcome.sh` → **exit 0**. Its ordering gate read `information_schema` and found both columns present, then reported all three pre-images matching |
| apply run | `bash apply-audit-outcome.sh --apply` → **exit 0**, `APPLIED. Every file parses.` |
| second apply | **exit 0**, `ALREADY APPLIED - all four files carry MCM_AUDIT_OUTCOME_V1 and nothing changed.` |

| File | pre-md5 (= the pin) | post-md5 | `node --check` |
|---|---|---|---|
| `helpers/auditOutcome.js` | **absent** (new) | `34ca2d911969301eeacb4e3857e4031d` | ok |
| `middlewares/AuditTrail.js` | `3fec0fc696f721ec319a2ce3bcb9ed72` | `8decce9835a2196d81dc320828b7248c` | ok |
| `services/AuditLogService.js` | `231e993b12c58621633f4112f9c7c21e` | `7572e41723cf3e20966e52e664db4442` | ok |
| `models/CompanyAuditLog.js` | `16d4d32d20af327106281fd0289f95f2` | `5d84bd305e7b77d1646f06c48e242030` | ok |

All three pre-md5s are exactly the pins in `expected/pre.md5`. `node --check`
was run by the patcher on all four and printed `ok` on each.

**Backups, written by the patcher in the same run:**
`dist/middlewares/AuditTrail.js.bak.20260922T084035Z`,
`dist/services/AuditLogService.js.bak.20260922T084035Z`,
`dist/models/CompanyAuditLog.js.bak.20260922T084035Z`.

**Reverse command:** `python3 patch_audit_outcome.py --rollback --apply` (md5-verified
both ways), or the four `cp -p` / `rm` lines the patcher printed.

> **The prep doc publishes no expected post-md5 for Step 0**, and the chain proof
> says in terms that it "does **not** exercise Step 0". So the four numbers above
> are measured here for the first time and there is nothing to compare them
> against. That is stated rather than dressed up as a match.

### Step 0.3 — `pm2 restart default-api` · **DEPLOYED**

| | |
|---|---|
| patched file mtimes | all four at **2026-09-22 08:40:35 UTC**; `app.js` at 07:25:30 (the `ai2` edit) |
| before | pid **475745**, started 2026-09-21 11:16:54 UTC |
| after | pid **1744462**, started **2026-09-22 08:44:10 UTC**, `restarts` 174 → 175, status `online` |
| process newer than every patched file? | **yes** — 08:44:10 > 08:40:35, and > 07:25:30 |

`pm2 logs default-api --lines 60 --nostream`: clean start —
`Database connected to MySQL successfully!`, `Connected to the mongodb successfully`,
`Cron jobs registered on PM2 instance 0.`, `Server running at http://localhost:3000`.
**No module-load throw.** The one line matching `error|throw|cannot find module|unhandled`
is pm2's own header `/root/.pm2/logs/default-api-error-23.log last 60 lines:` —
the error log itself is empty after it.

Probes after the restart, 08:44 UTC: **`401 · 401 · 404`** — identical to the
08:41 baseline. No 5xx.

> **This restart activated the other session's `ai2` change.** `default-api` had
> not been restarted since 07:25:30, so the CORS line in `app.js` and whatever
> `ai2` wrote into `default-api/.env` are now live. Restarting with
> `--update-env` was deliberate: a restart that reloaded the code but left the
> old environment in memory would have been a half-truth about what is running.
> Nobody here has read that `.env`'s contents, and no line of this release
> depends on it.

### `c1-guard-dist` e06 `audit-record-rejections` · **SKIPPED**

Not run, for three measured reasons rather than a judgement call.

1. **The ORDER does not list it.** RC2 §3 Step 3 names the `c1-guard-dist`
   ladder as e02 → e05 → e03 → e04 → e07 → e08 → e11 → e12 → e13. **e06 is not
   in it.** It appears only as row 7 of the `DEPLOY-CHAINS` ladder, and that
   document states its ladder "does **not** exercise Step 0".
2. **Step 0.2 already did the same work, and more.** e06's whole payload is
   `record_rejections: true` on `PEOPLE_RULES`, `ROLE_RULES`, `NUMBER_RULES`,
   `NUMBER_RELEASE_RULES`, `SITE_RULES`. Read on 181 after Step 0.2, the live
   `AuditTrail.js` carries `/*MCM_AUDIT_OUTCOME_V1 / MCM_AUDIT_REJECTIONS_V1*/`
   doing the same over **those five plus `DESK_PHONE_RULES`**, and additionally
   excluding the four noisy payment actions (`numbers.buy`, `numbers.buy.trial`,
   `numbers.buy.complete`, `people.license.buy`) that e06 has no notion of.
   e06 is a strict subset. *Control for that read:* `PEOPLE_RULES` appears 4×
   in the same file, so the marker counts come from a grep that works.
3. **Its pin is spent, correctly.** e06 pins `expected_md5 =
   3fec0fc696f721ec319a2ce3bcb9ed72`. Step 0 legitimately moved that file to
   `8decce98…` first, so e06 would REFUSE. That refusal would be the ordering
   working, not a defect — and forcing past it would install a second, narrower
   wrapper over rule sets that already have one.

Marker counts on 181 after Step 0.2: `MCM_AUDIT_REJECTIONS_V1` **1**,
`MCM_C9_RECORD_REJECTIONS_V1` (e06's own marker) **0**.
