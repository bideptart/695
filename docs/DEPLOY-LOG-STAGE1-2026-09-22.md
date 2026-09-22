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
| 1 | `c1-guard-dist` e01 `workday-permission-keys` | **DEPLOYED** |
| 2 | D-1 `c1-settings-privilege` + restart | **DEPLOYED** |
| 3 | `c1-guard-dist` e02 → e05 → e03 → e04 → e07 → e08 → e11 → e12 → e13 | **DEPLOYED** |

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

---

## DEFECT FOUND BY DEPLOYING STEP 0 — `recordings.play` still records nothing

**This is the one action C9 exists for, and it is still not being recorded.**
Found in `pm2 logs default-api` after the Step 2 restart, on **181**:

```
[AUDIT] failed to record recordings.play for company f0cf5eb8-…:
        Data too long for column 'entity_uuid' at row 1
```

### What is actually wrong

| | |
|---|---|
| `company_audit_logs.entity_uuid` | `varchar(36)` |
| what `MEDIA_RULES` puts in it | `entity: (r) => r.params?.file_name` — a **recording file name**, not a uuid |
| where that rule comes from | the **pre-image**. `AuditTrail.js.bak.20260922T084035Z` line 162 carries the identical arrow function |
| what `AuditLogService.js` clips | `summary` → 255 chars. **`entity_uuid` is not clipped at all** |

So the mismatch is **latent in the bytes that were already on 181**, not
introduced by this release. Before Step 0 the listener returned early on a 302,
so the insert was never attempted and the mismatch never showed. Step 0 removed
that early return, the insert is now attempted, and it throws every time.

### Measured, with a control

| | |
|---|---|
| `[AUDIT] failed to record …` lines in `/root/.pm2/logs/default-api-error-23.log` | **29**, every one of them `recordings.play` and no other action |
| in the last 1,500 lines | **29** |
| in the whole 415,518-line log **before** those 1,500 lines | **0** |
| *positive control for that same search span* | `^companyPolicy:` → **365,219** |
| `SELECT COUNT(*) … WHERE action='recordings.play'` | **0** |

The zero over the old span is a real absence, not a search looking in the wrong
place: the identical `head -n -1500 … | grep -c` finds 365,219 lines of
something else. **All 29 failures were produced after the 08:44 restart.**

### What it does and does not break

- **It is caught.** `AuditLogService.js:127` wraps the insert in `try/catch` and
  the comment says so — *"Loud, but not fatal to the caller."* The recording is
  still handed over; the customer sees nothing.
- **It is not a 5xx**, not a crash loop, and not drift against any pin, so it is
  not one of this stage's stop conditions and the stage continued.
- **But C9's headline outcome must not be claimed.** "A refused or redirected
  recording open is now in the audit trail" is **false on 181 today** for any
  file name longer than 36 characters, which is all of them.

### The fix belongs to a builder, not to this deploy

Either widen `entity_uuid`, or clip `entity_uuid` in `AuditLogService.js` the
way `summary` is already clipped. **Neither is in this release and neither was
done here** — a deployer inventing a schema change on the day is how a release
stops being the thing that was tested.

---

## WHAT DOES PROVE STEP 0 IS LIVE — the `status_code` column, with a control

Far better evidence than a probe, read from `mycountrymobile_db` on **181**:

| `created_at` | `action` | `outcome` | `status_code` |
|---|---|---|---|
| 08:55:32 | `people.remove` | `succeeded` | **200** |
| 08:50:22 | `numbers.forwarding` | `succeeded` | **200** |
| 08:50:10 | `people.add` | `succeeded` | **200** |
| 08:48:45 | `numbers.forwarding` | `succeeded` | **200** |
| 08:46:32 | `numbers.assign` | `succeeded` | **200** |
| 08:46:25 | `numbers.forwarding.remove` | `succeeded` | **200** |
| **08:34:52** | `numbers.forwarding` | `succeeded` | **NULL** |
| **08:34:09** | `numbers.forwarding` | `succeeded` | **NULL** |

**The control is the last two rows.** They were written before the 08:44
restart, by the old code, and their `status_code` is NULL. Every row written
after it carries a real status code — a column that did not exist on this table
half an hour earlier and that only the patched `AuditLogService.js` writes.
Rows went 737 → **743**; 6 new rows, 5 of them carrying `status_code`.

That is Step 0 running in the live process, proven by behaviour rather than by
a file date.

---

### Step 1 — `c1-guard-dist` e01 `workday-permission-keys` · **DEPLOYED**

Host **181**, `--root /var/www/prod/default-api/dist` (the script's default, and
the `<dist>` root shape `DEPLOY-CHAINS` §5 requires for `c1-guard-dist`).

| | |
|---|---|
| check run | `bash apply-workday-permission-keys.sh` → **exit 0**. `pristine live md5 20fd43c75401a8d029c4a5ac20489132 (MATCH)`, 6 edits each `at 1 site(s)`, `nothing written. md5 unchanged` |
| apply run | `--apply` → **exit 0** |
| pre-md5 | `20fd43c75401a8d029c4a5ac20489132` — the pin |
| post-md5 | `67a1f95d834bd0007d4f8f8ce10bd53a` — **equals the prep doc's expected `67a1f95d`** |
| `node --check` | ok (the patcher prints `(parses)`, and it was re-run by hand afterwards) |
| backup | `constants/workdayPermissions.js.bak-MCM_PE5_WORKDAY_KEYS_V1-20260922-085904`, md5 `20fd43c7…` — the pre-image, verified |
| manifest | `constants/workdayPermissions.js.MCM_PE5_WORKDAY_KEYS_V1.manifest.json` |
| second apply | **exit 0**, `ALREADY APPLIED … Nothing written.`, `md5 unchanged: 67a1f95d…` |

**Constants before routers**, as the ORDER requires: `RequireWorkdayPermission`
throws at module load on an unknown key, so every key this release adds is on
disk before any router that names it. No restart between Steps 1 and 2 — the
ORDER puts the restart after Step 2, and until then neither file is loaded.

**Reverse command:** `bash apply-workday-permission-keys.sh --rollback`

### Step 2 — D-1 `c1-settings-privilege` · **DEPLOYED**

| | |
|---|---|
| check run | `bash apply-settings-privilege.sh` → **exit 0**, `DRY RUN (default). Nothing written.` Both pins read back exactly |
| apply run | `--apply` → **exit 0**, `APPLIED. marker=MCM_SETTINGS_PRIVILEGE_V1` |
| second apply | **exit 0**, `ALREADY APPLIED … Nothing to do.` |

| File | pre-md5 (the pin) | post-md5 | prep doc expects | `node --check` |
|---|---|---|---|---|
| `controllers/UserController.js` | `b346ec0601c72e79bf94fdd17a98aa4d` | `658852094e6598ad7a11d4bd7fc7d5d0` | `65885209` | ok |
| `controllers/AuthController.js` | `52f2989ae5e68be2928e9f9cf4ca008e` | `c8c98ee647d9c22394b0b9d0eee95aac` | `c8c98ee6` | ok |
| `helpers/settingsPrivilege.js` | **absent** (new) | `8ac25a2bd328d26375a69c4fae27267c` | see below | ok |

**Backups:** `.bak-MCM_SETTINGS_PRIVILEGE_V1-20260922-090041` beside both
controllers. The helper is new, so it has none; rollback deletes it.

> **One number did not match at first sight, and it is not drift.** The prep doc
> §4b says the helper installs as **`adb215c6`**; the live file is
> **`8ac25a2b`**. `apply-settings-privilege.sh:194-195` appends
> `\n/* MCM_SETTINGS_PRIVILEGE_V1 */\n` to the payload after copying it, "so
> rollback can recognise its own file". 5,726 payload bytes + 33 = **5,759**,
> which is exactly the size on 181. Reproduced on **215**: the repo payload with
> that one line appended is md5 `8ac25a2bd328d26375a69c4fae27267c`, byte for
> byte. `adb215c6` is the **payload's** md5, not the installed file's, and the
> prep doc quotes it without saying which.

**Reverse command:** `bash apply-settings-privilege.sh --rollback`

### Step 2 restart · `pm2 restart default-api --update-env`

| | |
|---|---|
| patched file mtimes | `workdayPermissions.js` 08:59:04 · both controllers and the helper 09:00:41 |
| before | pid 1744462, started 08:44:10 UTC |
| after | pid **1771395**, started **2026-09-22 09:02:25 UTC**, status `online` |
| process newer than every patched file? | **yes** — 09:02:25 > 09:00:41 > 08:59:04 |

`pm2 logs default-api --lines 80 --nostream`: a clean module load —
`Database connected to MySQL successfully!`, `Connected to the mongodb successfully`,
`Cron jobs registered on PM2 instance 0.`, `Server running at http://localhost:3000`.
**No module-load throw**, which is what `RequireWorkdayPermission` would have
produced on an unknown key, and it is the only place such a throw appears.

> **The restart counter moved 175 → 177 for one restart command, and that is not
> a crash loop.** Re-sampled several minutes later: same pid **1771395**, same
> start time **09:02:25**, restarts still **177**, status `online`. A crash loop
> moves the pid. `--update-env` makes pm2 stop and start, and it bills that as
> two. The error log carries no throw and no `exited` line.

Probes, 09:0x UTC: **`401 · 401 · 404`** — unchanged from the 08:41 baseline.
No 5xx.

The **D-1 live attack/control pair** that RC2 §3 Step 2 asks for needs two signed-in
browser sessions and is **NOT RUN here** — it is the auditor's, and it is named in
the closing section. `ADMIN_SCOPE_ENFORCE` stays at `report` until that pair is run.

---

## PROCEDURE CHANGED MID-STAGE — one reload per service from here on

The owner, through another session, stopped the per-patch restarts. Each
`pm2 restart default-api` took the whole API down for seconds while **17–18
calls were live**, and the phone console showed *"The server is taking longer
than usual to send your calls"*. From this point in the log:

1. **No restart after each patch.** Every remaining Stage 1 `default-api` patch
   is applied as one batch, then **one** reload. The ORDER's *constants before
   routers* is satisfied by the **apply** order — one reload loads both.
2. **`pm2 reload`, not `pm2 restart`** — graceful, zero-downtime where the app
   supports it.
3. **Before any reload**, `docker exec mcm-freeswitch fs_cli -x "show calls count"`
   on 181, recorded here, and wait for a quiet moment.
4. Everything else unchanged: md5 before and after, `node --check`, the
   process-newer-than-file proof after the one reload, a clean log, probes with
   controls, stop on any failure.

### The restarts that happened BEFORE that message — acknowledged in full

| pm2 `restarts` | time UTC | pid | whose | what it activated |
|---|---|---|---|---|
| 175 | 08:44:10 | 1744462 | **mine** (Step 0.3) | the four `audit-outcome` files; **and** the other session's `ai2` `app.js` CORS line and `default-api/.env`, which had been sitting unloaded since 07:25 |
| **176** | **~08:58** | — | **NOT MINE** | the `ai2` session's own restart of `default-api` (see the correction below) |
| 177 | 09:02:25 | 1771395 | **mine** (Step 2) | e01 `workdayPermissions.js`; D-1's `UserController.js`, `AuthController.js` and the new `settingsPrivilege.js` |
| 178 | 09:12:18 | 1784102 | **mine** (ladder item 4) | e02 `QueueDutyScopeService.js` (new), e05 `adminScope.js`, e03 `WorkdayPermissionGuard.js`, e04 `callQueueRoute.js` |
| 179 | 09:13:38 | 1785741 | **mine** (ladder item 5) | e07 `auth-monitor-claims` — the minter — on `AuthController.js` |
| 180 | 09:15:43 | 1788433 | **mine** (ladder item 6) | e08 `auth-logout-self-only` on `AuthController.js` |
| 181 | 09:17:04 | 1790016 | **mine** (ladder item 7) | e11 `admin-scope-provenance` on `adminScope.js` |
| 182 | 09:18:55 | 1792429 | **mine** (ladder items 8–9) | e12 `AdminScopeService.js` and e13 `tenantRoute.js` |

**The message named restarts up to 180. Two more (181 and 182) had already
landed before it arrived**, at 09:17:04 and 09:18:55. They are listed above
rather than left out, and they are the last restarts in this log.

> **A correction to what this log said earlier.** Under Step 2 I wrote that the
> counter moving 175 → 177 for one command was pm2 billing `--update-env` as
> two. **That was wrong.** Restart **176** was the `ai2` session restarting
> `default-api` at about 08:58, which I did not know about at the time.
> Corroborated on **181**: `chat-api` pid 1764269 and `sms-api` pid 1764282 both
> started **08:58:20 UTC**, and `campaign-api` pid 1764370 at **08:58:22 UTC** —
> the same sweep. So **another session was writing to 181 inside this deploy
> window**, and the "sole deployer" assumption this stage opened with did not
> hold.

### The `ai2` change must survive our patches — measured, with a control

Our patchers edit anchored lines and never replace whole files, so this should
hold by construction. Measured anyway, on **181**, before any `app.js` edit of
ours (C12 in Step 9 is the only Stage 1 package that touches `app.js`):

| | `dist/app.js` | `.env` |
|---|---|---|
| `grep -c "ai\.mycountrymobile\.com"` — must be **0** | **0** | **0** |
| `grep -c "ai2\.mycountrymobile\.com"` — the control, must be >=1 | **1** | **1** |

Their backups `dist/app.js.bak-ai2-20260922-072529` and
`.env.bak-ai2-20260922-072529` are both present. **This pair is re-run after the
C12 `app.js` edit and after the one reload**, and the result is recorded there.
No rollback in this log has restored `app.js` from any backup.

---

### Step 3 — the rest of `c1-guard-dist` · **DEPLOYED**

Applied in the ORDER's sequence, on **181**, `--root /var/www/prod/default-api/dist`.
Every one: check first (exit 0), then `--apply` (exit 0), then the patcher's own
`(parses)` — its `node --check`.

| ladder | Step | File | before | after | prep / chains doc expects | |
|---|---|---|---|---|---|---|
| 1 | e02 `queue-duty-scope-service` | `services/QueueDutyScopeService.js` | **absent** | `6fbe39a304bc45d3155e40f4518efd5f` | `6fbe39a3` | OK |
| 2 | e05 `admin-office-scope` | `helpers/adminScope.js` | `d2ca5a430ea8bf7c6a9c9c4ae4b20697` | `d666440a349ee5a3fa79a653163147d1` | `d666440a` | OK |
| 3 | e03 `workday-permission-guard` | `middlewares/WorkdayPermissionGuard.js` | `0eb09c61fb9004fa7c607b3429a58760` | `a6153afc1e64590350c1655944015e96` | `a6153afc` | OK |
| 4 | e04 `call-queue-duty-route` | `routers/callQueueRoute.js` | `e409dee03a3ed6bf5bbe3fd772c090f4` | `178cbcf11f3b91f28704e8ab7768d183` | `178cbcf1` | OK |
| 5 | **e07 `auth-monitor-claims` — the minter** | `controllers/AuthController.js` | `c8c98ee647d9c22394b0b9d0eee95aac` | `2013a8214567fcfffae45783c0987fce` | `2013a821` | OK |
| 6 | e08 `auth-logout-self-only` | `controllers/AuthController.js` | `2013a8214567fcfffae45783c0987fce` | `805fbfa5ab83b05a3f399f4210033467` | `805fbfa5` | OK |
| 7 | e11 `admin-scope-provenance` | `helpers/adminScope.js` | `d666440a349ee5a3fa79a653163147d1` | `70007c1b281bab25c981a1db0e59866b` | `70007c1b` | OK |
| 8 | e12 `admin-scope-route-rules` | `services/AdminScopeService.js` | `3cf64a4f187845b3426bc0b2a802c70d` | `1c3ffc7082af1dca2b4147d90e68181f` | `1c3ffc70` | OK |
| 9 | e13 `tenant-report-permission` | `routers/tenantRoute.js` | `37524bfa48a28e9d5a3dd9634c81bb16` | **`e1edd1756a337ddda26584b4972674b5`** | ladder says `2431c607` | **see below** |

**Backups**, all written by the patcher in the same run, each verified by the
patcher to carry the pre-image md5:
`adminScope.js.bak-MCM_C3_OFFICE_AXIS_V1-20260922-091135` ·
`WorkdayPermissionGuard.js.bak-MCM_PE5_GUARD_V1-20260922-091137` ·
`callQueueRoute.js.bak-MCM_PE5_ROUTE_V1-20260922-091139` ·
`AuthController.js.bak-MCM_C2_MONITOR_CLAIMS_V1-20260922-091336` ·
`AuthController.js.bak-MCM_MA4_LOGOUT_SELF_ONLY_V1-20260922-091541` ·
`adminScope.js.bak-MCM_C1_SCOPE_PROVENANCE_V1-20260922-091702` ·
`AdminScopeService.js.bak-MCM_C1_SCOPE_ROUTE_RULES_V1-20260922-091827` ·
`tenantRoute.js.bak-MCM_REPORT_PERMISSION_V1-20260922-091829`.
e02 installs a new file and so has none; its rollback deletes it.

#### e13's post-md5 is not the ladder's, and that is the ladder's position, not drift

`DEPLOY-CHAINS` row 13 says `2d69373d -> 2431c607`. That row sits **after** row 12,
`contact-center-authz`'s queue-scope guard on the same file. **That package is in
no Stage 1 step of the ORDER** — RC2 §3 names its socket half under Step 4, which
is out of scope today — so `tenantRoute.js` was still pristine `37524bfa` when
e13 ran, which is exactly what e13's own spec pins (`expected_md5 =
37524bfa48a28e9d5a3dd9634c81bb16`, and the check printed **(MATCH)**).

Rather than assert that, it was reproduced on **215**: the pristine
`tenantRoute.js` from the committed 07:58 dated read (md5 `37524bfa…`, verified)
run through the same `apply-tenant-report-permission.sh --apply` gives
**`e1edd1756a337ddda26584b4972674b5`** — the same number now on 181. The patcher
is deterministic and the file is where it should be for this position.

#### `expected_md5` in `c1-guard-dist` is a label, not a gate

Worth writing down for the auditor. `edits/mcmsplice.py:214-219` prints
`expected_md5` as `(MATCH)` or `(differs - another patch is on top)` and **does
not refuse either way**. The real gates are `anchors_ok` (every anchor at an
exact count) and `chain_md5_ok` (`require_md5`, a documented **set**). e07 and
e08 both printed *"differs"* against the pristine `52f2989a…` and both printed
`[CHAIN] … is on <md5>, a base this edit was written for` — `c8c98ee6…` and
`2013a821…`, each named in the package's own `require_md5_notes` as
"the deploy order". So the ladder position was checked, just not by the line
that says "pristine".

#### The hand check the ORDER demands before e08

*"Check by hand that no screen still posts somebody else's uuid to the logout
route."* Done against this repository's `src/` on **215**. `/api/logout` has
exactly **two** callers:

| Screen | what it posts as `user_uuid` |
|---|---|
| `src/pages/settings/security/index.tsx:111-127` | `item?.user_uuid \|\| currentUserUuid`, where `item` comes from `ownDevices`, filtered at lines 92-96 to `item.user_uuid === currentUserUuid`. The two bulk buttons pass `currentUserUuid` outright |
| `src/components/custom/header/AvatarContent/index.tsx:99-105` | `user?.uuid` — the signed-in user |

**Neither can post another person's uuid.** *Control for that search:* the same
greps find both call sites and the wrapper at `src/services/api/index.tsx:3067`,
so the absence is a real absence and not a grep that matches nothing.

> **Honest limit.** This checks the **unified frontend in this repository only**.
> The admin portal is a separate codebase on 215/Bitbucket and was **not**
> checked. If an admin screen there posts a target uuid, e08 will now refuse it.

#### Idempotence — all ten re-run, all no-ops

Every `c1-guard-dist` script applied today was re-run with `--apply`. All ten
exit **0** and print `ALREADY APPLIED: … carries <its marker>` — proven by
running them, not asserted: `MCM_PE5_WORKDAY_KEYS_V1`,
`MCM_PE5_QUEUE_DUTY_SCOPE_V1`, `MCM_C3_OFFICE_AXIS_V1`, `MCM_PE5_GUARD_V1`,
`MCM_PE5_ROUTE_V1`, `MCM_C2_MONITOR_CLAIMS_V1`, `MCM_MA4_LOGOUT_SELF_ONLY_V1`,
`MCM_C1_SCOPE_PROVENANCE_V1`, `MCM_C1_SCOPE_ROUTE_RULES_V1`,
`MCM_REPORT_PERMISSION_V1`.

#### The module-load proof

`RequireWorkdayPermission` **throws at module load on an unknown key**, and e13
puts `reports.action.call` on sixteen routes. After the 09:18:55 load of e12 and
e13, `pm2 logs default-api` shows the ordinary start sequence and **no throw, no
`Cannot find module`, no `ReferenceError`, no `TypeError`**. The API answered
probes straight after. That is the evidence that e01's constants cover every key
the routers name — the check that the ORDER puts "constants before routers"
there to protect.

Probes after each of the four ladder restarts: **`401 · 401 · 404`**, unchanged
from the 08:41 baseline every time. No 5xx at any point.

#### e13 stays in `report`, and the switches were read to prove it

Read from `default-api/.env` on **181** after the ladder:

| Switch | value |
|---|---|
| `PERMISSION_ENFORCE` | `enforce` (pre-existing; C12 reads it) |
| `ADMIN_SCOPE_ENFORCE` | **`report`** |
| `RETENTION_SWEEP_MODE` | **`dry-run`** |
| `COMPANY_POLICY_LOCK` | `enforce` (pre-existing) |
| `OFFICE_POLICY_LOCK` · `MONITOR_SCOPE_ENFORCE` · `PUBLIC_WRITE_GUARD` · `C12_ENFORCE` · `VOICEMAIL_SCOPE_ENFORCE` · `RECORDING_SCOPE_ENFORCE` · `INTERNAL_CALL_ENFORCE` · `TRANSCRIBE_LOGIN_REMOVED` | **absent** |

*Controls:* `APP_PORT` present, `MCM_ZZ_NOT_A_KEY` absent — so the eight absences
are real and not a grep looking in the wrong file. **Nothing in this log writes
to `.env`.** e13 is installed and inert, which is what RC2 §3b requires: flipping
it would refuse most of the 4,108 non-owner users until a role-tree migration
that is sandbox-only.
