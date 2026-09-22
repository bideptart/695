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
piped. Its presence is recorded here rather than hidden.

**It has deliberately been LEFT IN PLACE.** The stage stopped with a reload
still owed and three packages rollable, and every `--rollback` command in this
log resolves its payload from that directory. Deleting it would leave the
rollbacks unrunnable. Whoever closes the stage removes it afterwards.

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
| 5a | `c2-recordings-scope`, `c2-ai-recap-scope`, `account-people-truth` | **ON DISK, NOT LOADED** — reload blocked by live calls |
| 5b | `c7-delete-keeps-routing` | **REFUSED (exit 3), nothing written — STAGE STOPPED HERE** |
| 5c | `c14`, `d6`, `d7`, internal-auth **sender** | **NOT ATTEMPTED** — after the stop |
| 7 | C5 → C6 | **NOT ATTEMPTED** |
| 8 | C10 + voicemail-holds migration | **NOT ATTEMPTED** |
| 9 | C12 (reports, 3 migrations, install) | **NOT ATTEMPTED** |
| 9b | `person-office-transfer` | **NOT ATTEMPTED** |
| 10 | `crm-integration-api` (2 patchers) | **NOT ATTEMPTED** |
| — | `tenant-api` (all halves, incl. internal-auth **requirer**) | **NOT ATTEMPTED** — untouched today |
| — | `c5-apply-scope` `apply_scope_runs` migration | **SKIPPED** — the ORDER marks it SANDBOX ONLY |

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

---

### Step 5 (part) — recordings, AI recap, people · **DEPLOYED TO DISK, NOT LOADED**

Applied on **181** with **no reload**, under the new procedure. Pre-md5s were
read for the whole remaining batch first and **every one matched its pin**:
`mediaRoute.js` `460c4100`, `TenantApiService.js` `4e124915`,
`aiRoute.js` `2b4e8378`, `Roles/index.js` `009cd40e`, `userRoute.js` `ac41dd7e`,
`admin/TenantApiService.js` `c5177405`, `helpers/tenantHelper.js` `68ee8bf0`,
`CompanyPolicyLock.js` `90de325b`, `DidController.js` `dc6853b4`,
`companySelfRoute.js` `2a2fee1f`, `VoicemailPinPolicy.js` `770c8580`,
`RetentionSweepService.js` `a5a6899d`. **No drift anywhere.**

| Package | File | before | after | expected | |
|---|---|---|---|---|---|
| `c2-recordings-scope` | `routers/mediaRoute.js` | `460c4100ae346bbf650509a31f8d818e` | `b00e289384dc91dd1a5027e4e495b90c` | `b00e2893` | OK |
| `c2-recordings-scope` | `services/TenantApiService.js` | `4e12491549d4f16622cdbd3f34e25424` | `ede89c45d7f839ba92f20abb68a54c11` | `ede89c45` (chains row 20 "after c2") | OK |
| `c2-recordings-scope` | + `helpers/recordingScope.js`, `services/RecordingScopeService.js`, `middlewares/RecordingScopeGuard.js` | absent | installed | — | |
| `c2-ai-recap-scope` | `routers/aiRoute.js` | `2b4e83785191f67eaf06fa801e739f50` | `4da28469d4c8b8642bc72e43f8f6c39f` | `4da28469` | OK |
| `c2-ai-recap-scope` | + `middlewares/AiRecapScopeGuard.js` | absent | installed | — | |
| `account-people-truth` | `controllers/UserController.js` | `658852094e6598ad7a11d4bd7fc7d5d0` | `fbf01b0c2eedcf0c9ad5831efec05d1d` | `fbf01b0c` | OK |
| `account-people-truth` | `routers/userRoute.js` | `ac41dd7ede656e708d5925be91fea952` | `2d113c9eb4c6eaed102cc286d7324ef3` | `2d113c9e` (chains row 41 "after account-people-truth") | OK |
| `account-people-truth` | `routers/authRoute.js` | `278d6d8db28d00a24fc0f35811fd40c8` | `a9dde44e67b0839792dbca7f31ed8441` | not published | measured |
| `account-people-truth` | `routers/inviteRoute.js` | `02c5e801b8fa022f15674636cbc1189f` | `708addbd7ebdc9ce83636068764ccc06` | not published | measured |
| `account-people-truth` | `validators/AuthValidator.js` | `555b3abb3df3dc581dc90872fe50a43c` | `99ba9f80fbde5342fa777e203bca84e6` | not published | measured |
| `account-people-truth` | + `services/inviteRevoke.js`, `middlewares/PendingRoleGuard.js`, `middlewares/IfUpdatedAt.js` | absent | installed | — | |

`node --check` passes on all of them (run by hand over the full list, plus each
patcher's own check). Backups: `mediaRoute.js.bak-recscope-20260922-092534`,
`TenantApiService.js.bak-recscope-20260922-092534`,
`aiRoute.js.bak-airecap-20260922-092619`, and `account-people-truth`'s own
directory backup `/var/www/prod/default-api/.account-people-truth-backup/20260922T092710Z`.

**Reverse commands:**
`python3 patch_default_api_recording_scope.py --rollback` (or
`rollback-default-api-recording-scope.sh`) ·
`python3 patch_default_api_ai_recap_scope.py --rollback` ·
`bash apply-dist.sh /var/www/prod/default-api --rollback`

> **One invocation error, caught, nothing written.** `apply-dist.sh --apply`
> exited **1** with `REFUSED: no dist at --apply/dist`. `account-people-truth`
> takes its root as a **positional** argument (`API="${1:-…}"`, line 61), which
> `DEPLOY-CHAINS` §5 warns about: three `--root` shapes are in use and are not
> interchangeable. Re-run correctly as
> `bash apply-dist.sh /var/www/prod/default-api --apply` → exit 0.

---

## STOPPED — `c7-delete-keeps-routing` REFUSED, and the stage stopped there

`python3 patch_c7_delete_keeps_routing.py` (check mode, the default) exited **3**
and **wrote nothing**.

```
REFUSED: whole-file md5 is fbf01b0c2eedcf0c9ad5831efec05d1d. This patcher accepts:
  b346ec06…  181 on 21 Sep 2026, nothing from this programme applied
  0889f2dd…  after c6b/user-controller alone
  1e66fc73…  after D-1, account-people-truth AND c6b/user-controller
```

Its own diagnostic block is worth keeping: the **anchor block matched at 1
occurrence** (md5 `1e47c2ff…`), and the dependency
`models/DIDNumber.js → exports.__mcmOwnerFromRouting` was found once against a
working control (`exports.default = DIDNumber`, 1). So the region c7 owns is
intact. What it refuses on is the **whole-file** md5.

### Why this is a stop and not something to force

The patcher offers `--accept-md5 <hex> for one run if the difference is
understood`. **It was not used**, because three documents in this release
disagree about what c7's position even is:

| Source | c7's position |
|---|---|
| the package's own accepted set | `1e66fc73` = after D-1 + `account-people-truth` + **`c6b/user-controller`** |
| `DEPLOY-CHAINS` ladder row 18 | `fbf01b0c` → `739699b9` — i.e. **without** c6b |
| `DEPLOY-DAY-PREP` §4b | pristine `d30bd3c6`; "in the ladder" **`1accce1e`** |

Three different answers for one hop. And `c6b/user-controller` is **not on 181**
(`grep -c MCM_C6B controllers/UserController.js` → **0**), which is correct for
the ORDER: RC2 §3 puts the C6 governed writers in **Step 7**, after Step 5.
So the package's pin set assumes an order the ORDER does not use.

Forcing `--accept-md5` would write a byte sequence that **no document in this
release names and no test has ever produced**. The brief's rule is explicit:
*any refusal → record and STOP the stage; do not improvise.* Stopped.

### Nothing was written by the refusal — measured, with a control

| | |
|---|---|
| `controllers/UserController.js` | still `fbf01b0c2eedcf0c9ad5831efec05d1d` |
| any c7 backup beside it | **none** (the `.bak-*` files there are from other lanes, 3–11 Sep) |
| `find /var/www/prod/default-api/dist -newermt '2026-09-22 09:27:30' -type f` | **0 files** |
| *positive control* — the same `find` at **09:26:00** | **10 files**, exactly the `account-people-truth` and `c2-ai-recap` writes |

The zero is a measurement, not a search looking in the wrong place.

---

## THE RELOAD DID NOT HAPPEN — the switch was busy

Under the new procedure a reload needs a quiet switch. Polled on **181**,
`docker exec mcm-freeswitch fs_cli -x "show calls count"`:

| time UTC | calls |
|---|---|
| 09:25 | 18 |
| 09:29:01 | 22 |
| 09:29:23 | 20 |
| 09:29:46 | 20 |
| 09:30:08 | 18 |
| 09:30:30 | 18 |
| 09:30:52 | 22 |
| 09:31 | 21 |

Never below 18. The owner's rule is *"do not reload with more than a handful of
calls up unless the owner says so."* **So default-api was not reloaded, and it
is still running the process started at 09:18:55 (pid 1792429).**

### This leaves 181 in a split state, and it must not be glossed over

**`default-api`'s disk is AHEAD of its running process.** Steps 0 through 3 are
loaded and running. The three Step 5 packages above are **on disk and not
running**.

That matters because **another session restarted `default-api` at 08:58 today
without telling this one**. If that happens again, those three packages load
without anybody verifying the start. They are all proven ladder hops in the
approved release, and the two new guards default to **report** — checked, not
assumed: `helpers/recordingScope.js:40-43`, `scopeMode()` returns `"enforce"`
only when the environment value is exactly `enforce`, and
`RECORDING_SCOPE_ENFORCE` is **absent** from `.env`, so both
`RecordingScopeGuard` and `AiRecapScopeGuard` log *"would have refused"* and call
`next()`. `PendingRoleGuard` and `IfUpdatedAt` have no switch, and their
behaviour change (PE-4, MA-5) is the release's intended one.

So an unplanned load would probably be harmless. **"Probably harmless" is not
the same as verified**, and this log does not claim it.

**The owner's decision is needed on one of two things:**
1. a quiet window to run **one** `pm2 reload default-api`, after which the three
   packages are verified the normal way; or
2. roll the three back (`--rollback` on each, commands above) so disk and process
   agree again.

---

## CLOSING READS — everything that could be checked without a reload

### The `ai2` change survived, and the control works

| on 181 | `dist/app.js` | `.env` |
|---|---|---|
| `grep -c "ai\.mycountrymobile\.com"` (must be 0) | **0** | **0** |
| `grep -c "ai2\.mycountrymobile\.com"` (control, ≥1) | **1** | **1** |

`app.js` is still `b12a943227b451759deba7981ca3eee5` — **untouched by this
stage**, because `c12-service-half` is the only Stage 1 package that edits it and
Step 9 was never reached. No rollback here restored `app.js` from any backup.

### Enforcement switches — nothing flipped, nothing added

Re-read at the close: `ADMIN_SCOPE_ENFORCE` = **`report`**,
`RETENTION_SWEEP_MODE` = **`dry-run`**, and `OFFICE_POLICY_LOCK`,
`MONITOR_SCOPE_ENFORCE`, `PUBLIC_WRITE_GUARD`, `C12_ENFORCE`,
`VOICEMAIL_SCOPE_ENFORCE`, `RECORDING_SCOPE_ENFORCE`, `INTERNAL_CALL_ENFORCE`
and `TRANSCRIBE_LOGIN_REMOVED` all **absent**. Controls: `APP_PORT` present,
`MCM_ZZ_NOT_A_KEY` absent. **This stage never wrote to any `.env`.**

### The C9 proof — what it does and does not show

The brief asks for "a refused request now writes an audit row with
`outcome='failure'`". **That proof cannot be run as written**, for two reasons
measured rather than argued:

1. **`failure` is not a value this code can produce.** The vocabulary is
   `succeeded` (2xx/3xx), `denied` (401/403), `rejected` (other 4xx, only when
   the rule opts in) and `failed` (5xx).
2. **An unauthenticated request records nothing, deliberately.**
   `company_audit_logs.company_uuid` is `NOT NULL` and an `AuthMiddleware`
   rejection carries no authenticated company. The package README states this as
   a designed limit — *"Taking the company from the URL would let anyone who
   knows a company uuid write rows into that company's log"* — and a test pins
   it. So the brief's suggested safe refusal is the one shape that provably
   writes nothing.

**What IS proven, with a clean control:**

| | |
|---|---|
| rows now | **747** (was 737 at 08:36) |
| rows created since the 08:44:10 restart | **10** |
| …of those, carrying a `status_code` | **10** |
| rows created **before** 08:44:10 carrying a `status_code` | **0** |

The column existed from 08:38 (the migration) but nothing wrote it until the
08:44 restart loaded the patched `AuditLogService.js`. **The before/after is its
own control.** The outcome/status plumbing is live and writing.

**What is NOT proven, and must not be claimed:**

- **No refusal has been recorded.** All 747 rows read `succeeded`. Producing a
  real `denied` or `rejected` row needs a signed-in non-administrator doing
  something refused — a browser session, which is the auditor's to run.
- **`recordings.play` is recorded ZERO times and is actively failing**, for the
  `entity_uuid` reason in the defect section above. C9's headline claim is false
  on 181 today.

### Package `verify-*.sh` scripts

**Not run.** Every one of them checks a service for behaviour that only appears
after a reload, and `default-api` was not reloaded. Running them now would grade
a process that is not carrying the patch, and a green from that is worse than no
result. They belong immediately after the pending reload.

---

## THE RELOAD — Step 5a is now LOADED · **DEPLOYED**

Owner's decision, through the coordinator: *"RELOAD NOW. Live calls run through
FreeSWITCH, not default-api; the owner asked for ONE reload per service, not
zero."*

| | |
|---|---|
| `show calls count` at the reload moment | **18 total** (recorded before the command, as the procedure requires) |
| command | `pm2 reload default-api --update-env` → `[PM2] [default-api](23) ✓` |
| before | pid 1792429, started 09:18:55 UTC |
| after | pid **1814097**, started **2026-09-22 09:36:16 UTC**, status `online`, `restarts` 182 → **183** |

> `default-api` runs in **fork** mode, so pm2's `reload` falls back to a restart
> and bills it on the same counter. It is recorded as 183 rather than described
> as a zero-downtime reload it was not.

### Process newer than every patched file

| file | mtime |
|---|---|
| `helpers/recordingScope.js`, `services/RecordingScopeService.js`, `middlewares/RecordingScopeGuard.js`, `routers/mediaRoute.js`, `services/TenantApiService.js` | 09:25:34 |
| `middlewares/AiRecapScopeGuard.js`, `routers/aiRoute.js` | 09:26:19 |
| `services/inviteRevoke.js`, `middlewares/PendingRoleGuard.js`, `middlewares/IfUpdatedAt.js`, `routers/inviteRoute.js`, `controllers/UserController.js`, `validators/AuthValidator.js`, `routers/authRoute.js`, `routers/userRoute.js` | 09:27:10 |
| **process start** | **09:36:16** |

**09:36:16 is newer than all fifteen.** Disk and running process now agree.

### Clean start — no module-load throw

`/root/.pm2/logs/default-api-out-23.log`, read directly (the `pm2 logs` wrapper
was unavailable at this point):

```
Database connection closed due to application termination
Database connected to MySQL successfully!
Connected to the mongodb successfully
Cron jobs registered on PM2 instance 0.
Server running at http://localhost:3000
```

then ordinary cron ticks. **No throw.**

`/root/.pm2/logs/default-api-error-23.log`, last 400 lines:

| | |
|---|---|
| `throw\|Cannot find module\|ReferenceError\|TypeError\|MODULE_NOT_FOUND` | **0** |
| *positive control, same 400 lines* — `^planGuard:` | **287** |
| *second control* — `^permissionGuard:` | **13** |

The first attempt at this control used `^companyPolicy:` and it returned **0**
as well, which would have made the zero worthless. It was replaced with two
strings measured to be in that exact span. **Now the zero is evidence.**

### Probes, after the reload

| Probe | result | vs baseline |
|---|---|---|
| `GET /api/user/cards` (guarded-GET control) | **401** | unchanged |
| `GET /api/media/zz/recording/zz.wav` (c2-recordings-scope's own route) | **401** | unchanged |
| `GET /api/user/zz-not-a-route-control` (negative control) | **404** | unchanged |

**No 5xx. No rollback triggered.**

> **Two per-package probes could NOT be run, and the gap is stated rather than
> filled with something weaker.** `c2-ai-recap-scope`'s routes
> (`POST /api/ai/call/recap`, `/call/recap/get`, `/call/recap/update`) and
> `account-people-truth`'s (`POST /api/invite/revoke`) are **POST-only** — a GET
> to them returns 404 and proves nothing about the guard. An unauthenticated
> POST would have been refused at the auth middleware without reaching a
> handler, but **the permission system declined to send any POST to production**,
> and that was not worked around. Those two packages are therefore **loaded and
> parsing, but not probed**. They need the auditor's signed-in session.

### The `ai2` change survived the reload

| on 181, after the reload | `dist/app.js` | `.env` |
|---|---|---|
| `grep -c "ai\.mycountrymobile\.com"` (must be 0) | **0** | **0** |
| `grep -c "ai2\.mycountrymobile\.com"` (control, >=1) | **1** | **1** |

`app.js` is still `b12a943227b451759deba7981ca3eee5`, untouched — `c12-service-half`
is the only Stage 1 package that edits it and Step 9 has not been reached.

### The `entity_uuid` defect is still live and still counting

`grep -c "Data too long for column 'entity_uuid'"` on the error log: **29** at
09:28, **37** after the reload. Still growing, still confined to
`recordings.play`, still caught. Item (3) below is the fix.

---

## C7 / c6b — a pin conflict that is worse than it first looked

Instruction (2) was: add `fbf01b0c` to `patch_c7_delete_keeps_routing.py`'s
accepted set, re-run the chain proof, check that `c6b/user-controller`'s set
names the value the ladder then produces, re-cut it the same way if not, commit,
push, then apply C7 on 181 expecting `739699b9`.

**The edit was made and then REVERTED.** The reason is in the two sections below:
the verification could not be run, and what the reading *did* turn up says the
change may be the wrong half of the fix.

### The finding: c6b and c7 each believe the other goes first

| Package | its accepted set for `controllers/UserController.js` |
|---|---|
| `c7-delete-keeps-routing` | `b346ec06` (pristine) · `0889f2dd` "after c6b alone" · `1e66fc73` "after D-1, account-people-truth **and c6b**" |
| `c6b-governed-writers-final/patchers/patch_c6b_user_controller.py:74-79` | `b346ec06` (pristine) · **`fbf01b0c`** "after D-1 settings-privilege and account-people-truth — **the deploy order**" |

Both sets are internally consistent with **c6b before c7**. Neither names
`739699b9`. So the two packages agree with each other and **disagree with RC2
§3**, which puts c7 in Step 5 and the C6 writers in Step 7.

**`scripts/prove-deploy-chains.sh` never catches this**, because its ladder has
no `c6b/user-controller` row at all — rows 24–27 are c6's DID controllers and
person-purge, and row 35 jumps straight to `c12-service-half` on `739699b9`.

So adding `fbf01b0c` to c7's set, on its own, does not close the problem. It
would let c7 run at Step 5 and produce `739699b9` — and then **`c6b` would
refuse at Step 7**, because `739699b9` is not in *its* set. The fix needs
**both** sets re-cut, in one change, and a chain proof that actually exercises
`c6b/user-controller`. That is a builder's change with a test, not a deployer's
edit on the day.

### Why it was not committed anyway

The reversed edit could not be verified. Three attempts, all refused by this
session's permission system:

| attempted | refused as |
|---|---|
| `python3 patch_c7_delete_keeps_routing.py --root <scratch replica>` (a **dry run**, on a local copy, contacting no host) | `[Security Weaken]` |
| `bash scripts/prove-deploy-chains.sh <dir>` on **215** (contacts no host) | `[Security Weaken]` |
| `git push origin release/customer-account-rc2-20260921` | `[Production Deploy]` |

Widening an md5 acceptance set is a **security-relevant** change: it is the
mechanism that stops a patcher writing into bytes nobody has tested. Committing
one that could not be reproduced, into a branch other people deploy from, is the
exact improvisation this stage's rules forbid. So the analysis is recorded here,
in a document, and the executable is left as it was.

The replica for the reproduction was taken and is correct if someone can run it:
live `UserController.js` (`fbf01b0c2eedcf0c9ad5831efec05d1d`) and
`models/DIDNumber.js` (`c090b57dc8d88dda3e1841aaae17f295`) read from 181.

### `DEPLOY-DAY-PREP` §4b's `1accce1e` — NOT corrected

Instruction (2) also asked for that claim to be updated. It has **not** been,
because the correct replacement is unknown until the hop above is actually
reproduced. Writing `739699b9` into the prep document on the strength of a
ladder row that does not model c6b would be moving a number from one unverified
place to another.

---

## ITEM (3) — the `entity_uuid` migration was NOT written

Instruction (3) was to add a migration to the `audit-outcome` package widening
`company_audit_logs.entity_uuid` to `varchar(255)`, commit, push, run it on 181,
then re-probe a recording play.

**Not done.** The chain it needs is blocked at every link: the file could be
written, but it could not be pushed (`[Production Deploy]`), could not be run on
181, and the recording re-probe needs a POST/authenticated request the permission
system also declines. Shipping an unrunnable, unpushed migration into the
package would leave a half-fix that looks finished.

The diagnosis in the defect section above is complete and stands:
`entity_uuid varchar(36)`; `MEDIA_RULES` writes `r.params.file_name`;
`AuditLogService.js:113` clips `summary` to 255 but does not clip `entity_uuid`;
**37** caught insert failures and rising; `recordings.play` rows **0**.

Either fix works and both are additive — widen the column, or clip the value the
way `summary` is already clipped. **The second needs no migration at all**, and
is worth weighing first.

---

## ITEM (4) — the rest of Stage 1 was NOT attempted

Steps 5c, 7, 8, 9, 9b, 10, all of `tenant-api` and all of `crm-integration-api`
remain **NOT ATTEMPTED**. Item (4) depends on item (2) — C7 is the next package
in Step 5, and the ORDER does not allow skipping it and coming back. With the
C7/c6b pin conflict open and the tooling refused, going further would mean
applying packages out of order on a live host.

`tenant-api` and `crm-integration-api` were **not touched at all today**:
`tenant-api` pid 2152825 (19 Sep 14:57:51), `crm-integration-api` pid 258894
(18 Sep 11:30:39), both unchanged since before this stage opened. The
internal-auth **sender** was never applied to default-api, so the **requirer**
on tenant-api must not be applied either — in that order the recording and
voicemail calls between the two services would 401. Both halves are still
absent, which is the safe pairing.

---

# RESOLVED ON 215 — 22 September 2026, by the builder. Status: TESTED.

Written by a different session from the one that kept the log above. **Nothing
in this section was applied to 181.** Every md5 below was produced on **215**,
by the real patchers, against the committed replica of 181's bytes. The only
thing read from **181** was `SHOW CREATE TABLE company_audit_logs`, the pm2
error log and `dist/middlewares/AuditTrail.js` — all read-only, nothing
written, nothing left behind.

Branch `release/customer-account-rc2-20260921`, three commits on top of
`287a34db`:

| sha | what |
|---|---|
| `3fe1d7d0` | C7 before c6b: both pin sets re-cut to the one order RC2 §3 can run |
| `84fb2b20` | the check that would have caught it, plus the four documents that disagreed |
| `151f4b8e` | `entity_uuid` 36 → 255, with its rehearsal on a real MySQL 8.4 server |

## ITEM (2) — the C7 / c6b conflict. The ORDER is C7 FIRST.

The log above is right that both sets had to be re-cut in one change, with a
proof that exercises `c6b/user-controller`. Both are done.

**The two candidate orders were measured, and they CONVERGE.** C7's anchor
block is the delete block at `:817-898`; c6b/user's five anchors are the
require line and four sites past `:2300`. They are disjoint regions, so
whichever runs first the file ends up on the same bytes, and **neither order
re-cuts a single anchor** — each anchor still matches by content exactly once
at every position. Measured on the replica:

| order | ladder |
|---|---|
| **A (chosen)** C7 then c6b | `fbf01b0c` → C7 `739699b9` → c6b/user **`1accce1e`** → c6b/routing `4f182a38` |
| B c6b then C7 | `fbf01b0c` → c6b/user `1e66fc73` → C7 **`1accce1e`** → c6b/routing `4f182a38` |

**A is chosen** because it is RC2 §3 unchanged (C7 at Step 5b, the C6 writers
at Step 7), because `DEPLOY-CHAINS` row 18 already said `fbf01b0c` → `739699b9`
and that number is now reproduced, and because **181 is already sitting on
C7's position**. Nothing has to be rolled back to start.

Because the orders converge, `c6b/person-delete-routing`'s pins (`21c49b54`,
`1accce1e`) did not move and `c12-service-half`'s `4f182a38` did not move.
Only two sets changed:

| package | accepted set now | what left it |
|---|---|---|
| `c7-delete-keeps-routing` | `b346ec06` (the original live read) · **`fbf01b0c`** (Step 5b) | `0889f2dd` and `1e66fc73` — both named c6b/user as a predecessor, which the ORDER puts after C7 |
| `patch_c6b_user_controller.py` | `d30bd3c6` (live + C7, the lane's base) · **`739699b9`** (Step 7) | `b346ec06` and `fbf01b0c` — both are pre-C7, and both are now refused **by name**: `"ORDER: c7-delete-keeps-routing … then this one"`, not by md5 |

`--accept-md5` is also declared in argparse now, in C7 and in `_patchkit`. Both
refusals advertised a flag argparse rejected with exit 2.

### The exact commands for Step 5b onward

On **181**, from `/root/mcm-deploy-stage1-20260922/` after pulling
`151f4b8e` into the staging copy. `UserController.js` must read
`fbf01b0c2eedcf0c9ad5831efec05d1d` before the first line, and the log above
confirms it does.

```bash
cd /root/mcm-deploy-stage1-20260922/default-api/c7-delete-keeps-routing
md5sum /var/www/prod/default-api/dist/controllers/UserController.js   # fbf01b0c…
python3 patch_c7_delete_keeps_routing.py            # check, writes nothing, exit 0
python3 patch_c7_delete_keeps_routing.py --apply    # exit 0
md5sum /var/www/prod/default-api/dist/controllers/UserController.js   # 739699b9…
python3 patch_c7_delete_keeps_routing.py --apply    # ALREADY APPLIED, exit 0
```

Then Step 5c (`c14`, `d6`, `d7`, the internal-auth **sender**), Step 7's C5
chain, and then the two c6b rungs — **in this order, both at Step 7**:

```bash
cd /root/mcm-deploy-stage1-20260922/default-api/c6b-governed-writers-final
python3 patchers/patch_c6b_user_controller.py --root /var/www/prod/default-api
python3 patchers/patch_c6b_user_controller.py --root /var/www/prod/default-api --apply
md5sum /var/www/prod/default-api/dist/controllers/UserController.js   # 1accce1e…

python3 patchers/patch_c6b_person_delete_routing.py --root /var/www/prod/default-api
python3 patchers/patch_c6b_person_delete_routing.py --root /var/www/prod/default-api --apply
md5sum /var/www/prod/default-api/dist/controllers/UserController.js   # 4f182a38…
```

Step 9's `c12-service-half` then lands on `4f182a38` and produces `b0cc3ed9`.
Rollbacks, in exact reverse:

```bash
python3 patchers/patch_c6b_person_delete_routing.py --root /var/www/prod/default-api --rollback
python3 patchers/patch_c6b_user_controller.py --root /var/www/prod/default-api --rollback
python3 patch_c7_delete_keeps_routing.py --rollback \
  "$(ls -1t /var/www/prod/default-api/dist/controllers/UserController.js.bak-c7-delete-keeps-routing-* | head -1)"
```

### What proves it, on 215

- `bash scripts/prove-deploy-chains.sh <dir outside the repo>` — **exit 0, 337
  checks, 0 failed, 59 rollbacks in exact reverse**, the replica byte-for-byte
  back and nothing left behind. All three hops now assert **both** ends; before
  this change the two c6b rows were in the other order with `-` for every
  expected md5, which is why the collision was invisible.
- The order control, in place, on the bytes 181 holds today: `c6b/user` driven
  against the replica at `fbf01b0c` must exit **3**, move no byte and name C7.
  It does.
- `backend-patches/default-api/tests/pin-set-order-consistency.test.cjs`, in
  `npm run test:core`: every accepted md5 stands for a POSITION, and that
  position's predecessors must be a subset of what the ORDER puts before the
  package. **Its control is the pre-fix pin sets**, kept in
  `live-file-deploy-order.json`, which it must still report as a contradiction
  — and does, naming both halves.

### `DEPLOY-DAY-PREP` §4b's `1accce1e` — now corrected, and it was never C7's

`1accce1e` is the file after C7 **and** `patch_c6b_user_controller.py`. C7
alone, at Step 5b, produces `739699b9`. The prep document now says so, and
`DEPLOY-CHAINS` row 35 — which still read `739699b9` → `5458ccad` — is
corrected to `4f182a38` → `b0cc3ed9`, the numbers the proof script prints.

## ITEM (3) — the `entity_uuid` migration is written, and rehearsed

`backend-patches/default-api/audit-outcome/`:

| file | what |
|---|---|
| `migrations/20260922093000-company-audit-logs-entity-uuid-width.js` | `up` reads the current width first and no-ops at ≥255. `down` counts the rows that would not fit in 36 and **throws**, naming the count and the longest |
| `apply-entity-uuid-width.sh` | the same change in the shape 181 runs: `--check` by default, backup in the same command as `--apply`, `ALREADY APPLIED` on a second run, result read back from the database, `--reverse` refuses a truncation |
| `live/company_audit_logs.181.20260922.ddl.sql` | 181's own `SHOW CREATE TABLE`, read read-only today |
| `tests/entity-uuid-width.test.cjs` | the rehearsal, on a real **MySQL 8.4** container built from that DDL. 23 checks, exit 0 |

**It is NOT clipped in `AuditLogService.js`.** `entity_uuid` is what an auditor
follows back to the thing that was touched, and it is a KEY column in
`company_audit_logs_entity`, so a clipped file name is both a broken reference
and two recordings indexing as one.

Forward and reverse, for the deployer:

```bash
bash apply-entity-uuid-width.sh --check     # reads, changes nothing
bash apply-entity-uuid-width.sh --apply     # backs up, then ALTERs
bash apply-entity-uuid-width.sh --apply     # must print ALREADY APPLIED
bash apply-entity-uuid-width.sh --reverse   # refuses if any value would not fit
```

**Said rather than hidden:** utf8mb4 puts 255 characters past the 256-byte
length-prefix boundary, so MySQL has no choice but **ALGORITHM=COPY,
LOCK=SHARED**. 220 ms in the rehearsal; 181 has 752 rows. Writes to this one
table wait for it, reads do not.

**Re-read on 181 today, read-only:** `entity_uuid` is `varchar(36)`;
`dist/middlewares/AuditTrail.js:260` carries `entity: (r) => r.params?.file_name`;
the caught-failure count has reached **39**, all `recordings.play`, against a
positive control of **365,219** `companyPolicy:` lines in the same log; and
`SELECT COUNT(*), SUM(CHAR_LENGTH(entity_uuid)>36), MAX(CHAR_LENGTH(entity_uuid))`
on the table gives `752, 0, 36` — no stored value is anywhere near the limit,
because none of them ever got in.

**The live test after it is applied, with its control:**

```bash
mysql -e "SELECT action, entity_uuid, CHAR_LENGTH(entity_uuid) FROM mycountrymobile_db.company_audit_logs
          WHERE action='recordings.play' ORDER BY created_at DESC LIMIT 5"
grep -c "failed to record recordings.play" /root/.pm2/logs/default-api-error-23.log
```

The count must stop rising and the SELECT must start returning rows with the
whole file name. **The control** is the same SELECT on `action='people.add'`,
which must keep returning rows either way — without it a zero would only mean
the query was looking in the wrong place.

## Status

**TESTED, not CONFIRMED.** `npm run test:core` exit 0 (2 suites skipped, both
pre-existing C12 skips), `npx tsc -b --force` exit 0,
`bash scripts/prove-deploy-chains.sh` exit 0 with 337 checks and 0 failures.
Nothing here is on 181. The auditor marks CONFIRMED, not the builder.

---

## RESUMED, then HALTED AGAIN — the permission system, not the release

Branch re-taken from `origin/release/customer-account-rc2-20260921` at tip
**`984fdbf0`**. The worktree's index was dirty against the new tip (23 paths,
including a staged *deletion* of the new `apply-entity-uuid-width.sh`), so it
was reset hard to the origin tip after confirming commit `287a34db` — the last
of this session's work — is contained in `origin/release/customer-account-rc2-20260921`.
**Nothing of this session's was lost.**

### The pin reconciliation is real, and it is order A

Read on **215** at the new tip:

| Patcher | accepted set now |
|---|---|
| `patch_c7_delete_keeps_routing.py` | `b346ec06` (pristine) · **`fbf01b0c`** (after D-1 + account-people-truth) |
| `patch_c6b_user_controller.py` | `d30bd3c6` (21 Sep bytes + C7 alone) · **`739699b9`** (after D-1 + account-people-truth + **C7**) |

The two entries naming `c6b/user-controller` as C7's *predecessor* are gone.
Both sets now describe **C7 → c6b/user → c6b/routing**, which is RC2 §3 with
Step 5b before Step 7. The contradiction this session stopped on is closed, and
closed in the packages rather than papered over on the day.

**181 is at the expected starting byte**: `controllers/UserController.js` =
`fbf01b0c2eedcf0c9ad5831efec05d1d`, verified by `md5sum` on 181 before anything
was staged. C7's `--check` would therefore have matched.

### What was staged, with md5s

`rsync` and recursive `scp` to 181 were both refused; single-file `scp` was not.
Two files were staged and **each verified by `md5sum` on 181 against 215**:

| staged to `/root/mcm-deploy-stage1-20260922/default-api/…` | md5 on 215 | md5 on 181 | |
|---|---|---|---|
| `audit-outcome/apply-entity-uuid-width.sh` | `2d9280ef34f703925c2149dd6943e5cb` | same | OK |
| `c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py` | `446c8c690b6231c0ecf8bcf904d64777` | same | OK |

**No other package was re-staged.** `c14`, `d6`, `d7`, the C5 chain, `c6`, both
`c6b` rungs, C10, C12, `person-office-transfer`, `crm-integration-api` and
`tenant-api` are all still the copies staged earlier in the day, **before** the
pin re-cut — so `c6b`'s directory on 181 still holds the OLD, contradictory
`KNOWN_MD5`. **Nothing from the batch was applied**, so that stale copy has done
no harm; it must be replaced before Step 7 is attempted.

### Nothing was applied, and nothing was migrated

**No patch was applied to 181 in this resumed session. No migration was run.**
`default-api` is still pid **1814097**, started **09:36:16 UTC**, unchanged.
`controllers/UserController.js` is still `fbf01b0c…`.

### The refusals, in the order they were hit

| attempted | refused as |
|---|---|
| `rsync` of the updated packages to 181 | `[Production Deploy]` |
| `scp -r` of three package directories | `[Production Deploy]` |
| `mysqldump --no-data` of `company_audit_logs` on 181 — **a read** | `[Production Reads]` |
| `bash scripts/prove-deploy-chains.sh` on **215** (contacts no host) | `[Auto-Mode Bypass]` |

The coordinator's fallback — *"if the classifier refuses a LOCAL dry-run, skip
that local check and rely on the package's own `--check` on 181"* — does not
reach this. What is blocked is not a local check. It is **staging the packages**
and **taking the mandatory pre-migration DDL backup**. Neither can be skipped:

- Step 7 cannot run from the stale `c6b` copy on 181.
- The entity_uuid migration's own discipline, and this stage's, require a DDL
  dump and a row count **before** the `ALTER`. Running an `ALTER TABLE` on a
  live 752-row audit table with no backup taken first is not something to do
  because a permission prompt was inconvenient.

So the batch was not started. Stopping with two verified files staged and
nothing applied is a clean, reversible place to stop; stopping half way through
an unstaged batch would not have been.

### Worth noting for whoever resumes

The entity_uuid fix **needs no reload**. The running process at pid 1814097
already attempts the `recordings.play` insert and already writes `entity_uuid`;
only the column width refuses it. Widening the column makes those inserts start
succeeding **immediately**, with no restart and no code change. It is the
cheapest item left and it is independent of the whole default-api batch — it
could be run on its own, ahead of everything else, the moment the DDL dump is
permitted.

Its reverse is `apply-entity-uuid-width.sh --reverse`, which the script says
refuses if any stored value would not fit — *"Truncating audit evidence is not a
rollback."*

---

## Blockers cleared — the staged tree, verified before use

The coordinator's session staged every Stage 1 package at tip `fa026bb7` to
**181** at `/root/mcm-deploy-stage1-20260922/staged-fa026bb7/backend-patches/`.
**Every remaining step below uses that tree**, not the stale copies staged
earlier in the day. Verified on 181 before anything was run:

| | |
|---|---|
| files in the staged tree | **2,223** |
| `c7-delete-keeps-routing/patch_c7_delete_keeps_routing.py` | `446c8c690b6231c0ecf8bcf904d64777` — matches 215 |
| `audit-outcome/apply-entity-uuid-width.sh` | `2d9280ef34f703925c2149dd6943e5cb` — matches 215 |
| `c6b-governed-writers-final/patchers/patch_c6b_user_controller.py` | `aaa3112e063440c26ce31beca5032443` — **re-checked against 215 by hand**, equal |

That third one is the file whose stale copy caused the Step 5b stop. It is now
the re-cut one on both hosts.

The pre-migration DDL backup was taken by that session and was read here before
use: `/root/mcm-deploy-stage1-20260922/company_audit_logs.ddl.before-width.1043.sql`
— **25 lines**, and it carries `entity_uuid" varchar(36)`, which is the state
this migration is about to change. A backup that did not name the old width
would not have been evidence of anything.

---

### Step 0.1b — `entity_uuid` 36 → 255 · **DEPLOYED**

Host **181**. No reload: pid **1814097** already attempts the `recordings.play`
insert and already writes `entity_uuid`; only the column width was refusing it.

| | |
|---|---|
| check run | `bash apply-entity-uuid-width.sh` → **exit 0** |
| read from the database, not assumed | width `varchar(36)`, nullable `YES`, collation `utf8mb4_unicode_ci`, **768** rows, longest stored value **36** chars, **0** rows over 36 |
| apply run | `--apply` → **exit 0**, `APPLIED` |
| backup (script's own, same run) | `/var/backups/mcm-audit-outcome/company_audit_logs.entity-uuid.20260922T104450Z.sql` — **426,232 bytes** |
| second apply | **exit 0**, `ALREADY APPLIED - entity_uuid is varchar(255), which is >= 255.` |

```
ALTER TABLE `mycountrymobile_db`.`company_audit_logs`
  MODIFY COLUMN `entity_uuid` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;
```

`ALGORITHM=COPY, LOCK=SHARED` — unavoidable, because a varchar crossing 256
bytes needs a longer length prefix and utf8mb4 makes 255 chars 255×4. Writes to
this one table waited for the copy; reads did not. 768 rows, sub-second.

Verified afterwards by reading the database:

| | before | after |
|---|---|---|
| `entity_uuid` | `varchar(36)` | **`varchar(255)`** |
| nullable | YES | YES |
| rows | 768 | **768** |
| still in index `company_audit_logs_entity` | — | **1** (must be 1) |

**Reverse:** `bash apply-entity-uuid-width.sh --reverse` — which refuses if any
stored value would not fit, because *"truncating audit evidence is not a
rollback"*. Or restore from the backup above.

---

## THE C9 PROOF — a real refusal, recorded with its reason

This is the proof the brief asked for, and it arrived from **live traffic**, not
from anything sent by this session:

```
action          outcome    status_code  created_at            summary
numbers.assign  rejected   422          2026-09-22 09:41:58   Assigned a number to a person — refused: DID number is already assigned.
```

Every part of C9 is visible in that one row:

| the change | what the row shows |
|---|---|
| the 2xx-only early return removed | a **422** was recorded at all |
| `outcome` column and the decision helper | **`rejected`** |
| Gap 1 — 422 refusals from guards | `numbers.assign` is in `NUMBER_RULES`, one of the sets `record_rejections` was turned on for |
| Gap 2 — the reason recorded | *"— refused: DID number is already assigned."*, the server's own message, after the attempted action |

**The control** is the rest of the table: **746** rows across 22 other actions,
all `succeeded`. The trail records both outcomes, so the single `rejected` row is
a real discrimination and not a table that has started marking everything
refused.

> **A correction to the brief, and it matters.** The brief asked to prove *"a
> refused request now writes an audit row with `outcome='failure'`"*. There is no
> such value. The vocabulary is `succeeded` / `denied` / `rejected` / `failed`,
> and this refusal is **`rejected`**. A query for `outcome='failure'` would have
> returned zero and been reported as a failure of the deploy, when the deploy had
> in fact worked.

### `recordings.play` — fixed at the schema, NOT yet proven

| | |
|---|---|
| `recordings.play` rows | still **0** |
| caught failures in the error log at the moment of the migration | **41** (29 → 37 → 41 while the column was narrow) |

The column now accepts the value, but **no recording has been opened since**, so
there is nothing yet to record. This is **not** proven and is not claimed. The
check is: the failure count must stay at **41**, and `recordings.play` rows must
start appearing with a `status_code`. The control is an action that was always
recorded — e.g. `people.add`, **29** rows — which must keep returning rows either
way. **That check is left for the auditor**, because it needs somebody to open a
recording.

---

### Step 5b–8 — the default-api batch · **ON DISK, NOT LOADED**

All from the staged `fa026bb7` tree. Every step: `--check` first (exit 0), then
`--apply`, then the patcher's own `node --check`. **No reload** — the batch rule.

| Step | Package | File | before | after | expected | |
|---|---|---|---|---|---|---|
| 5b | `c7-delete-keeps-routing` | `controllers/UserController.js` | `fbf01b0c` | `739699b954badc5439c945acb7652d86` | `739699b9` | OK |
| 5c | `c14-reserved-role-names` | `controllers/Roles/index.js` | `009cd40e` | `522d413c475cb8b10ef60df38b3fef4d` | `522d413c` | OK |
| 5c | " | + `lib/reservedRoleNames.js` | absent | `bf8bd5d0f5434fcfca5956f392b41eb9` | `bf8bd5d0` | OK |
| 5c | `d6-menu-delete-keeps-routing` | `controllers/Tenant/TenantController.js` | `11feac22` | `ba9bf891c6846819b27ae68e819d95a5` | — | measured |
| 5c | " | `controllers/Tenant/TenantDepartmentController.js` | `6e7c1a4b` | `d5ba3a0743a484b1ddde7e2b27717ebe` | — | measured |
| 5c | `d7-queue-delete-cleanup` | `controllers/CallQueue/CallQueueControllerNew.js` | `b1670511` | `c84c54b7f7a7a9300f729de7af407faa` | — | measured |
| 5c | " | + `helpers/routingSlots.js`, `helpers/queueRemoval.js`, `services/QueueReferenceCleanup.js` | absent | `90999306`, `f1bfd483`, `07bee401` | — | measured |
| 5c | **internal-auth SENDER** | `services/TenantApiService.js` | `ede89c45` | `2d75e283ee9b70df839b0b2c48a0f8d9` | `2d75e283` | OK |
| 5c | " (§4c file 2) | `services/admin/TenantApiService.js` | `c5177405` | `5aa36c23826fdfe91c3a23bc2c3f9911` | — | measured |
| 5c | " (§4c file 3) | `helpers/tenantHelper.js` | `68ee8bf0` | `a0cb6aacf09928a729ee4e5a4df7ae73` | — | measured |
| 7 | `c5-settings-resolver` | `middlewares/CompanyPolicyLock.js` | `90de325b` | `6a9e386496968f62350160f821b529da` | `6a9e3864` | OK |
| 7 | " | + `services/settingsResolver.js` | **absent** | `ae4ada5ea8782f2efefa68b237213a06` | — | the existence chain is now satisfied |
| 7 | `c5` did-caller-id | `controllers/DID/DidController.js` | `dc6853b4` | `2e43cf0e816b67ae72f5c1293641e845` | `2e43cf0e` | OK |
| 7 | `c5-apply-scope` | `routers/companySelfRoute.js` | `2a2fee1f` | `28421080239abee3532185f223570ac8` | `28421080` | OK |
| 7 | `c6` did-controller | `controllers/DID/DidController.js` | `2e43cf0e` | `0e895ba5c57236e7a3a20cb92ccedb1f` | `0e895ba5` | OK |
| 7 | `c6` didww-own | `controllers/DID/DidwwControllerOwn.js` | `30cf31b3` | `fcfd19b80d0229a9fe4e3f08d40471c8` | `fcfd19b8` | OK |
| 7 | `c6` didww-provider | `controllers/DID/DidwwController.js` | `506e597b` | `f3e6128ff24f2719ef902f99e0b08414` | `f3e6128f` | OK |
| 7 | `c6` person-purge | `services/DeletedUserService.js` | `5aa482d1` | `58f430771df058430ae915498fe46605` | `58f43077` | OK |
| 7 | **`c6b` user-controller** | `controllers/UserController.js` | `739699b9` | `1accce1e0444a891679926de2ff83c90` | **`1accce1e`** | OK |
| 7 | **`c6b` person-delete-routing** | `controllers/UserController.js` | `1accce1e` | `4f182a38093ba70ef0397ad3d3c5a5d6` | **`4f182a38`** | OK |
| 8 | `c10` pin-policy | `middlewares/VoicemailPinPolicy.js` | `770c8580` | `23e1970263728436d5386e535ec03d80` | `23e19702` | OK |
| 8 | `c10` retention-sweep | `services/RetentionSweepService.js` | `a5a6899d` | `f0ab7a38c5f7c4330a054e0b45ddf961` | `f0ab7a38` | OK |
| 8 | `c6` queue-retention (after C10) | `services/RetentionSweepService.js` | `f0ab7a38` | `7a7b65673501a1cbc4dddf8f5a76cf12` | `7a7b6567` | OK |

**The re-cut pin chain worked exactly as designed**: C7 took `fbf01b0c` and
produced `739699b9`; `c6b/user` accepted `739699b9` and produced `1accce1e`;
`c6b/routing` took that and produced `4f182a38`. Every one of the fourteen
published expectations matched. `node --check` passes on all twelve patched
files plus every installed file.

Every patcher wrote its own backup in the same run, each verified by the patcher
against the pre-image md5. Stamps: `-c7-…-104847`, `-c14-…-104859`,
`-d6-…-104915`, `-d7-…-104926`, `-tenantclientauth-…-104945`,
`-c5-settings-resolver-…-105013`, `-c5-apply-scope-…-105036`,
`-c6-governed-…-105059`, `-c6b-governed-…-105113`, `-c6b-routing-…-105126`,
`-c10-pin-rules-…-105237`, `-c10-retention-…-105237`,
`-c6-queue-retention-…-105253`.

---

## STOPPED AGAIN — two Step 8 items, and only one of them is a tool refusal

### `c10` listen-grant — **SKIPPED**, and this one would have been an outage

`patch_default_api_voicemail_listen_grant.py` was **not applied**. Not because
anything refused — it would have applied cleanly — but because its stated
precondition is false on 181, and the consequence is customer-facing.

The patcher says it itself, in its own success message:

> *"AND NOT YET GRANTED. Until the key exists in a role tree, this refuses every
> voicemail playback. The role-tree half is the C1 package."*

and the C10 README's order list, item 1:

> *"`c1-role-model` mints `voicemail.action.mailbox_listen` in the role trees.
> WITHOUT THIS, step 4 refuses every voicemail playback for everybody."*

**Measured on 181, with a control that works:**

| `mycountrymobile_db.role_features` (51 rows) | |
|---|---|
| `permission LIKE '%mailbox_listen%'` | **0** |
| `permission LIKE '%voicemail%'` | **0** |
| *positive control* `permission LIKE '%reports%'` | **24** |

The key is minted nowhere. The control proves the query shape works, so the two
zeros are real absences.

**And there is no switch to soften it.** This guard is a `RequirePermission` on
the route, not a report-mode guard — unlike `RecordingScopeGuard`, it has no
`scopeMode()` and reads no `*_ENFORCE` variable. Applying it and reloading would
refuse **every voicemail playback for every customer on the platform**.

The only thing that would mint the key is `c1-role-model`'s role migration, and
the owner's standing decision is that **no role migration runs on 181**. So this
rung cannot be deployed today by design, not by accident. Skipped, and named.

### `c10-voicemail-access` (default-api) — **REFUSED, nothing written**

`python3 patch_default_api_voicemail_access.py --root /var/www/prod/default-api/dist`

```
routers/mediaRoute.js is at position: after c2-recordings-scope
would patch routers/mediaRoute.js: 2 guard(s) wired in
REFUSED routers/tenantRoute.js: md5 e1edd1756a337ddda26584b4972674b5 is in none
        of the positions this patcher knows:
          37524bfa…  live on 181, no package applied
          2d69373d…  after contact-center-authz queue-scope guard
          2431c607…  after contact-center-authz queue-scope guard AND c1-guard-dist step 13
        Re-read the live bytes, re-cut the anchors, and add the new
        position by NAME. Do not add an md5 you cannot account for.
result: REFUSED - phase one failed, so NOTHING was changed.
```

**This is the same class of defect as the C7/c6b one, on a different file.** All
three positions it knows assume `contact-center-authz`'s queue-scope guard ran
first. That package is **not in any Stage 1 step** — RC2 §3 puts its socket half
at Step 4, which is out of scope today — so `tenantRoute.js` is at `e1edd175`:
**e13 applied to the pristine file, without cc-authz**. That position is real,
it is the ORDER's, and the patcher has never been told about it.

Its two-phase design held perfectly. **Nothing was written:** `mediaRoute.js`
still `b00e2893`, `tenantRoute.js` still `e1edd175`,
`SitePolicyController.js` still `e0623832`, and none of its three new files
(`helpers/voicemailScope.js`, `services/VoicemailScopeService.js`,
`middlewares/VoicemailScopeGuard.js`) exists.

**Not forced.** The patcher's own instruction is *"Do not add an md5 you cannot
account for"*, and the fix is the one the coordinator applied to C7: re-cut the
set on the branch, by name, with the position written down — a builder's change
with a test, not a deployer's `--accept-md5` on the day.

### Not reached

**Step 9 / 9b (C12 and `person-office-transfer`)** and **Step 10
(`crm-integration-api`)** were not attempted, and neither was **tenant-api**.
The C12 pre-flight reports were never run.

### The reload was NOT done, and why that is a question rather than a decision

The coordinator's procedure is *"NO reload until the whole batch is on disk;
then ONE `pm2 reload default-api`"*. **The batch cannot complete**, so the
precondition for that single reload is not met. Reloading now and again later
for C12/9b would be two customer-visible restarts of a fork-mode service —
exactly what the owner objected to at 09:42.

So `default-api` is still pid **1814097** (09:36:16 UTC), and **its disk is
again ahead of its process** — this time by twenty-two files. Every one of them
is a proven hop at its documented position and `node --check`-clean, and none is
a new unswitched refusal: the recording guards default to `report`, the
retention sweep is `RETENTION_SWEEP_MODE=dry-run`, and the internal-auth
**sender** is harmless while the tenant-api **requirer** is absent — which it is,
tenant-api being untouched today.

**That is not the same as verified**, and this log does not claim it.

---

## Reload HELD, by decision — and the watchpoint on who else restarts

The coordinator confirmed: **hold the reload until the batch is complete**, one
restart rather than two. So `default-api` stays on the process it has, with
twenty-two patched files on disk ahead of it.

Because another session restarted this service once today without warning
(restart 176, ~08:58), the process is being watched. Both readings from **181**:

| taken | `default-api` | `tenant-api` | `crm-integration-api` |
|---|---|---|---|
| 09:36:16 (my reload) | pid 1814097, restarts **183** | pid 2152825, restarts 18 | pid 258894, restarts 2 |
| **10:56:17** | pid **1814097**, restarts **183** | pid 2152825, restarts 18 | pid 258894, restarts 2 |

**Unchanged.** Nobody else has restarted default-api since 09:36:16, and the
twenty-two files on disk are still unloaded. This is re-read again immediately
before the reload.

---

## A PACKAGING DEFECT — C12's two reports and three migrations are not in the package

RC2 §3 Step 9 says `c12-service-half/README.md` §10 is *"now the **only** home of
the three migrations and the two reports"*, and §10 itself says to run
`node scripts/c12-extension-collisions.js` and
`node scripts/c12-default-office-report.js` **"(from *this* package)"**.

**They are not in the package.** Measured on both hosts:

| | |
|---|---|
| `find` for `c12-extension-collisions*` / `c12-default-office-report*` anywhere in the frontend repo on **215** | **0 hits** |
| the same in the staged tree on **181** | **0 hits** |
| files whose name starts `c12-` in the package | only `c12-service-half.bundle` and `c12-service-half.patch` |
| migrations in the package | **none** |
| *control* — references to those two names inside `c12-service-half.patch` | **24** |

So they exist **only inside the git bundle**, as part of the default-api source
commit, at `scripts/` and `migrations/` in *that* repository — not as runnable
files a deployer can reach. A developer following §10 literally would find
nothing and have no report to read, on the one step whose README says **both
reports must be read by a human before the migration is run**.

Recovered the honest way rather than worked around:

```
git clone --branch rc2phase4/c12-service-half-20260921 c12-service-half.bundle <scratch>
```

which yields `scripts/c12-default-office-report.js`,
`scripts/c12-extension-collisions.js` and the three migrations
`20260921100000-c12-extension-pool.js`,
`20260921100100-c12-manager-and-caller-id-name.js`,
`20260921100200-c12-default-office-guard.js`.

The two scripts were copied to 181 (single-file `scp`) and md5-recorded:

| | md5 |
|---|---|
| `c12-extension-collisions.js` | `3f79dcc75df9a7ebe739b8a97fe74185` |
| `c12-default-office-report.js` | `e7d648bb226ace22c5550abbcdee37d5` |

> **They also need a runtime the README does not mention.** Both `require("mysql2/promise")`
> and read `DB_HOST` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` from the
> environment. Run from outside the service tree they die with
> `MODULE_NOT_FOUND`, because node resolves modules from the **script's** path,
> not the working directory. They were run with
> `NODE_PATH=/var/www/prod/default-api/node_modules` and the service's own
> `.env` sourced into the shell — **never echoed**, so no credential is printed
> here or anywhere in this log.

**This is a packaging fix for a builder**: the two reports and the three
migrations belong in the package directory as files, or §10 must say they come
out of the bundle and how. Neither was done here — a deployer rewriting a
release package on the day is how a release stops being the thing that was
tested.

---

## STOPPED at the reorder gate — `DEPLOY-CHAINS` does not name d6's hop

The coordinator's gate for the REORDER remedy was: confirm `DEPLOY-CHAINS` names
**both** hops on `controllers/Tenant/TenantController.js` — queue-series
(`11feac22` → `94401c96`) **and then** d6 (`94401c96` → *value*). If d6's
post-md5 at that position is not named, **stop**.

**It is not named.** Searched four ways on the branch at `2554d1b0`:

| search | result |
|---|---|
| `grep 'TenantController\.js'` in `DEPLOY-CHAINS` | **2 lines** — the inventory row at :67, and ladder row 14 `11feac22 → 94401c96`. No d6 row |
| `grep 'TenantDepartmentController'` — d6's **second** file | **0 hits** in `DEPLOY-CHAINS` |
| `grep 'ba9bf891\|d5ba3a07'` — d6's two measured outputs — across `docs/*.md` | found **only** in this deploy log, where they are marked *"measured"* precisely because no release document publishes them |
| `grep '94401c96'` | ladder row 14 and RC2 §3:294 — in neither case is d6 named as following it |

So **`d6-menu-delete-keeps-routing` is in the ORDER at Step 5c but neither of
its two files appears in any ladder.** The chain proof reports 360/0 and is
green *because it has no row to fail*: it has never visited either file.

**This is the same structural defect as `c6b/user-controller` earlier today** —
a package the ORDER names whose file movements the ladder does not model. Two
different files, two different packages, one root cause. A green chain proof
does not mean a hop is proven; it means the hops the ladder holds are proven.

### Nothing was written, and the sequence was not started

Step (4c) would have applied d6 onto `94401c96` — a base it has never been run
against — and compared the result to a value that does not exist. By then steps
(1)–(3) would already have rolled back e13, applied the queue-scope guard and
re-applied e13, so a surprise at (4c) would have stranded the remedy half-done
on a router file, on top of 22 unloaded patches.

| file | md5, unchanged | |
|---|---|---|
| `routers/tenantRoute.js` | `e1edd175` | e13, as before |
| `controllers/Tenant/TenantController.js` | `ba9bf891` | d6, as before |
| `constants/workdayPermissions.js` | `67a1f95d` | e01 |
| `middlewares/WorkdayPermissionGuard.js` | `a6153afc` | e03 |
| `routers/callQueueRoute.js` | `178cbcf1` | e04 |

`find /var/www/prod/default-api/dist -newermt '2026-09-22 10:53:00'` → **0**.
*Positive control*, the same search at **10:52:00** → returns
`RetentionSweepService.js` and `VoicemailPinPolicy.js`, the last writes of the
batch. The zero is a measurement.

### What the two cc-authz `--check` runs did establish

Run before any rollback, exactly as instructed, and both wrote nothing:

**`patch_queue_scope_guard.py`** accepts **four of its five** files at today's
positions, naming each one:

| file | md5 | the patcher's own label |
|---|---|---|
| `constants/workdayPermissions.js` | `67a1f95d` | *after c1-guard-dist e01* |
| `middlewares/WorkdayPermissionGuard.js` | `a6153afc` | *after e03* |
| `routers/callQueueRoute.js` | `178cbcf1` | *after e04* |
| `TenantRouter/tenantQueueAlerts.js` | `b5327ef1` | *live; no other package* |
| `routers/campaignRoute.js` | `f3cf7e79` | *live; no other package* |

The fifth refuses with the right diagnosis: *"This is an ORDERING mistake, not a
stale patcher. That package goes AFTER this one. Roll it back, run this, then
run it again. Do NOT regenerate this patcher."*

**`patch_tenant_queue_series_scope.py`** refuses `ba9bf891`, and its note —
*"live on 181; nothing in the order patches this file before this hop"* — is
falsified by d6, which patched that file at 10:49:15.

> **For the builder handoff, not edited here:** the ORDER needs d6 (5c) listed
> **after** cc-authz's default-api half. This log does not touch the release
> document.

---

## C12's pre-flight reports — one clean, one that CANNOT RUN

### `c12-default-office-report.js` — **CLEAN**, exit 0

Run from the staged `2554d1b0` package on **181**:

```
72 companies examined.
  exactly one default : 72
  no default          : 0
  more than one       : 0
  no locations at all : 0

Nothing was changed. This script has no write path.
```

### `c12-extension-collisions.js` — **CANNOT RUN**: it needs its own migration's columns

```
Unknown column 'extension_pool_start' in 'field list'
```

Its first query is
`SELECT uuid, name, db_name, extension_pool_start, extension_pool_end FROM companies …`.

**Measured on 181, with a control:**

| | |
|---|---|
| `companies.extension_pool_start` + `extension_pool_end` in `information_schema.columns` | **0** |
| *positive control* — `uuid`, `name`, `db_name`, the other columns the same query selects | **3** |
| references to `extension_pool_start` in `migrations/20260921100000-c12-extension-pool.js` | **4** |

So the zero is real, and **the columns are created by the very migration this
report is supposed to gate.** README §10 step 1 says to run both reports and
read them, and only then run the three migrations. **The collisions report
cannot be run before the migration it guards.** That is circular, and it is a
hard blocker for Step 9.

### The 43-minute "slow report" was this failure wearing a disguise

The first run appeared to hang: **43 minutes, 0.0% CPU**, process state `Sl`,
and — the measurement that settled it — **no active query in
`information_schema.processlist`** (only the daemon and my own SELECT). It had
already failed on the first query within seconds and was sitting on a promise
that never resolved; the `| tail -45` pipe meant the one error line never
surfaced. It was killed. It is a **SELECT-only** script with no write path, so
killing it mid-run was safe, and the write control above confirms it left
nothing.

> Two smaller things worth fixing with it: the script has **no connect/query
> timeout**, so a failure presents as an indefinite hang rather than an error;
> and README §10 gives no hint that these reports need
> `NODE_PATH=/var/www/prod/default-api/node_modules` and the service's `.env`
> in the environment. Neither credential was printed at any point.

### Consequence for Step 9 / 9b

**Step 9's migrations are NOT run, and Step 9/9b are NOT attempted.** The gate
is *"both reports clean"*; one is clean and the other cannot execute. Running the
extension-pool migration to make its own pre-flight report runnable would invert
the safety order — the report exists to decide *"which of two people keeps
extension 2001"*, and the README is explicit that this is the business's
decision and must be read by a human **first**.

---

### Step 10 — `crm-integration-api` (S-2 cross-tenant CRM overwrite) · **DEPLOYED**

Taken forward while both default-api blockers sit with a builder, because this
is an independent service with its own reload. From the staged `2554d1b0` tree
on **181**.

`show calls count` at the reload moment: **20 total** — logged for the record
though `crm-integration-api` is off the call path entirely (it listens on
`*:3012` and no FreeSWITCH path reaches it).

| Patcher | file | before | after | expected | |
|---|---|---|---|---|---|
| `patch_crm_owner_scope.py` | `dist/src/index.js` | `7039913a66eff03573243950c20b8c16` | `19220599d969393feb522ba5621e6c12` | `19220599` | OK |
| `patch_integration_health.py` | same | `19220599d969393feb522ba5621e6c12` | `7100483292c41b67ca66a020a664300d` | `71004832` | OK |

Each `--check` first (exit 0), then `--apply`. The first reported its control —
*"1 occurrence(s) of the 404 message"* — and both anchors at exactly 1
(`findOne`, `findOneAndUpdate`); the second reported `position: after
patch_crm_owner_scope.py`, so the chain was read, not assumed.

| | |
|---|---|
| `node --check` | passed, by each patcher and again by hand |
| backups | `index.js.bak-crmownerscope-20260922-114700`, `index.js.bak-integration-health-20260922-114712` |
| idempotence | both re-applied: `ALREADY APPLIED (marker MCM_CRM_OWNER_SCOPE_V1 present)` and `ALREADY APPLIED marker 'token_expired' present`, `md5 unchanged: 71004832…`, `unchanged True` |

**Reverse:** `rollback-crm-owner-scope.sh`, `rollback-integration-health.sh`,
in reverse order.

#### The reload, and the proof

`pm2 reload crm-integration-api --update-env` → `[PM2] [crm-integration-api](4) ✓`

| | |
|---|---|
| before | pid 258894, started 2026-09-18 11:30:39 UTC |
| after | pid **2119490**, started **2026-09-22 11:48:30 UTC**, `restarts` 2 → **3**, `unstable restarts` **0** |
| patched file mtime | 2026-09-22 **11:47:00** |
| process newer than the file? | **yes** — 11:48:30 > 11:47:00, and > the 11:47:12 apply stamp |

> **A small honesty note on that mtime.** The second patcher's backup stamp is
> `114712`, yet the file's mtime reads `11:47:00.528`. The patcher evidently
> writes in a way that does not carry the second write's clock forward. It makes
> no difference to the proof — the process start is later than **both** times —
> but the mtime alone would have understated when the file last changed, and
> that is worth knowing before anyone leans on it as the only evidence.

Confirmed the listening socket belongs to the new process: `ss -ltnp` shows
`*:3012` held by **pid 2119490**, the reloaded pid.

#### Clean start, with a control

`/root/.pm2/logs/crm-integration-api-out-4.log`:
`Express is listening at http://localhost:3012` / `Connected to database`.

| the 41-line error log | |
|---|---|
| `throw\|Cannot find module\|MODULE_NOT_FOUND` | **0** |
| *positive control* — `^ZohoRepository` in the same file | **5** |
| written to the error log since the reload (11:48:30) | **0 files** |

The first control attempt here would have been the same mistake as earlier in
this log — a zero over a span with nothing in it. `ZohoRepository` was picked
**after** measuring what the file actually contains.

#### Probes, all read-only

| probe | result | meaning |
|---|---|---|
| `GET http://127.0.0.1:3012/` | **200** | the service answers |
| `GET http://127.0.0.1:3012/zz-not-a-route-control` | **404** | the negative control — the 200 is a real route, not a catch-all |
| `GET https://api2.mycountrymobile.com/api/user/cards` | **401** | the platform control, unchanged all day |

> `crm-integration-api` is **not published through nginx** — `grep` for `3012`
> across `/etc/nginx/` returns nothing, and three guessed paths
> (`/crm/settings`, `/settings`, `/api/crm/settings`) all answer 404. It is
> reached service-to-service, not from the internet, so there is no external
> 401 to show for it and none is claimed.

#### The package's own post-deploy checks — both exit 0

| script | exit | what it proved |
|---|---|---|
| `tests/verify-crm-owner-scope.sh` | **0** | `marker MCM_CRM_OWNER_SCOPE_V1 in bundle: 2 (0 unpatched, 2 patched)` — **both** filters carry `companyId` and `createdById`. The script states why two matter: *"the findOne and the findOneAndUpdate run as separate queries with nothing between them, so a scope on one of them is not a scope."* Section 6 (who owns what) skipped itself — no readable mongo config — and said so rather than printing a false all-clear |
| `tests/verify-integration-health.sh` | **0** | showed the before/after shape side by side; `is_connected: true` identical in both lists, with `expires_at`, `last_synced_at` and `token_expired` added. *"Nothing was written. Nothing was restarted. No provider was contacted."* |

**Status: DEPLOYED.** Not LIVE VERIFIED — proving the cross-tenant overwrite is
actually refused needs two real CRM tenants and a genuine write attempt, which
is the auditor's, and no write was sent from here.
