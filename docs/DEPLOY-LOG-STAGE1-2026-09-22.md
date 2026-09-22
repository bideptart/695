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

## Step log

| # | Step | Result |
|---|---|---|
| — | Pre-flight | RECORDED — no drift |
