# Independent security re-audit — C1 / C2 / C3 fix lane and recordings wiring

Re-audit of `security/c1-c2-c3-audit-fixes-20260921` (tip `1147e3b1`) and
`security/c2-recordings-wiring-20260921` (tip `ef0041bc`), against the prior
audit `origin/audit/c1-c2-c3-20260921:docs/AUDIT-C1-C2-C3-2026-09-21.md`
(defects D-1 … D-11).

Branch `audit/reaudit-security-20260921`, cut from `1147e3b1`.

**Freshness cutoff: 2026-09-21 12:20 UTC.** Nothing here was rechecked after
that time. Anything older is listed in §9 "needs retest".

**I built nothing and changed no product code, no patch and no config.**
Scope drift is disclosed in §8. Host **104.194.8.181** (`ssh mcm-api-new`,
`hostname` = `reliablesite`, `hostname -I` = `104.194.8.181`) was strictly
read-only throughout: `cat` / `grep` / `md5sum` / `awk` and `SELECT` only,
scripts piped over stdin, no file left behind, no socket event, no call, no
state-changing HTTP, no `pm2`, no `systemctl`. Local commands ran on **215**
in this audit worktree.

---

## 1 · The one sentence that matters most

**D-1 part 1 — the choke point — holds against every bypass I could invent, and
I could not get a privileged key past it.** But **D-1 parts 2 and 3 (provenance,
and the three rules on the admin-scope route) have no deployment path at all**:
they exist only in the TypeScript source patch, and no dist patcher in the
repository installs them (N-1). The README describes all three as "what
changed", which reads as one fix when it is one third of one.

A second thing worth saying once: **two of this lane's three headline harnesses
are different classes of evidence, and the README gives them the same voice.**
`settings-privilege-test.cjs` drives the **real live compiled bytes**;
`recordings-scope-test.cjs` lifts the **real live handlers** out of the patched
result; `contract-app-test.cjs` drives a **replica the test author wrote**, tied
to the shipped source by five literal string matches (N-3).

---

## 2 · Verdicts, per prior defect

| # | Prior defect | Verdict | Basis |
|---|---|---|---|
| **D-1** | Self-escalation through the `settings` blob | **FIXED-CONFIRMED (part 1 only)** — parts 2 & 3 **STILL OPEN**, see N-1 | §3 |
| **D-2** | `run-sandbox-proof.sh` cannot run here, fails silently | **FIXED-CONFIRMED** | §4 |
| **D-3** | `verify-guard-keys.sh` only looks in `src/routers` | **FIXED-CONFIRMED** | §4 |
| **D-4** | The proof's two strongest assertions pass vacuously | **FIXED-CONFIRMED** | §4 |
| **D-5** | `drive-duty-guard.cjs` cannot run as delivered | **FIXED-CONFIRMED** | §4 |
| **D-6** | The reverse migration WIDENS an edited permission | **FIXED-CONFIRMED** (empirically, MySQL 8.4 strict) | §4 |
| **D-7** | Sandbox is not configured like production | **FIXED-CONFIRMED** | §4 |
| **D-8** | No dist patcher; the patchers were not exercised | **FIXED-CONFIRMED for the nine guard patchers** — the esl-manager half is **STILL OPEN and declared so** | §5 |
| **D-9** | `migrate.cjs`'s three refusals collapse to one on 181 | **FIXED-CONFIRMED** (now two of three on 181 itself; see N-5) | §4 |
| **D-10** | Documentation drift | **FIXED-CONFIRMED** | §4 |
| **D-11** | Dead file that writes a role from client input | **STILL OPEN — by design.** Unchanged on 181; the lane records it for the owner's developer to delete and touches nothing | §3 |

There is no state for "mostly". Anything partial is OPEN.

New defects found in this pass: **N-1 … N-6**, §7.

---

## 3 · D-1 — I re-attacked it. Part 1 holds.

### The bytes under attack are the live bytes

Read from 181, 2026-09-21 12:04 UTC:

```
b346ec0601c72e79bf94fdd17a98aa4d  /var/www/prod/default-api/dist/controllers/UserController.js
52f2989ae5e68be2928e9f9cf4ca008e  /var/www/prod/default-api/dist/controllers/AuthController.js
c48a5f7f1438d4fe1100d6f9854d250d  /var/www/prod/default-api/dist/helpers/roleGuard.js
```

The lane's `backend-patches/c1-settings-privilege/live-bytes/` copies are
**md5-identical to all three**, so the harness really is driving the live bytes
and I could read them locally on 215 without re-fetching.

### I enumerated the writers myself, and found more call sites than the lane did

The lane's sweep used `grep -rn '\[.settings.\] *=' --include=*.js`, which
returns **4** lines on the live dist. I did not accept that shape. I ran my own
enumeration over `/var/www/prod/default-api/dist` (script piped over stdin,
nothing written on 181): every `User_1.default.update|create|bulkCreate|upsert`
and `TempUser_1.default.*` call site, with its whole balanced argument list.

```
total User/TempUser write call sites: 64
with 'settings' in the payload:        5
```

* Positive control: the two known writers `UserController.js:1481` and `:1557`
  were returned. Negative control `zzqqnothing_control` → **0** over the same
  tree; the same regex shape on an invented key → **0**.
* My 5 literal-`settings` writers are `UserController.js:1333`, `:1629`,
  `:2320`, `DID/DidController.js:1921`, `ScimService.js:110`.
* **My regex missed `AuthController.js:4096` and the lane's list did not** — it
  is `User.update({ [key]: requestData.value })`, a *computed* key. That is the
  dangerous class, and the lane had it. I checked it independently:
  `validators/AuthValidator.js:206-215` constrains `key` to
  `"settings" | "notification_settings" | "greetings" | "call_forwarding"`, so
  it is not a column mass-assignment.
* I checked the writers the lane dismissed rather than taking its word:
  `ProfileSelfService.js:192` builds its `SET` clause from `changed`, which comes
  from `changedProfileFields()` over `CENTRAL_PROFILE_FIELDS` =
  `first_name,last_name,job_title,pronouns,interface_language` — `settings` cannot
  appear. `UserController.js:2320` (`assignBulkRoleToUser`) reads the **stored**
  blob and overwrites only `.role` from the server-resolved role, behind
  `decideRoleChange`. `SmsController.js:1876` assigns `user.settings` into a push
  payload and never saves (`.save()` appears once in the file, elsewhere).
  `Admin/CompanyController.js:880/890` write `updated_data = { status: action }`.
  `DidController.js:109` writes `{caller_id, call_forwarding}`.
  `ScimService.js:127` writes only `{email}`. `UserInviteService.js:217` writes
  `{password, status}`.
* **Conclusion: the lane's ten-row table is complete on the live dist, and its
  claim that `row 4` is already closed by Joi is correct.** I found no writer it
  missed.

### My own bypass attempts — 32 checks, 0 got through

I wrote my own harness (not the lane's) that applies the lane's patcher to the
real live bytes and drives the **real** `UserController.update` through a
require shim, then asserts on **what the database would actually receive** —
Sequelize serialises `users.settings` (`models/User.js:116`, `DataTypes.JSON`)
with `JSON.stringify`, so that is the definition of "persisted".

```
node <scratchpad>/reaudit-d1-attacks.cjs   -> exit 0   32 checks, 0 failed
```

| Attack | Result |
|---|---|
| plain `admin_scope` | stripped; **control**: `ringtone` in the same request persisted |
| `__proto__` prototype pollution (object body) | **not persisted**. The in-process object *does* answer `.admin_scope` via its prototype (own keys `["ringtone"]`), but `JSON.stringify` drops it, and nothing reads it in-request. See N-6 |
| `__proto__` inside a JSON-string body | not persisted; control persisted |
| `constructor.prototype` | no key materialises; `Object.prototype` not polluted globally |
| case / homoglyph variants (`Admin_Scope`, `ADMIN_SCOPE`, `admin_scope␣`, `␣admin_scope`, Cyrillic `аdmin_scope`) | they **do** survive into storage — and are **inert**: `helpers/adminScope.js:233` reads `source.admin_scope` by exact name; only the *level value* is lowercased (`:212`). No reader normalises the key name |
| dotted / nested paths (`admin_scope.level`, `admin_scope[level]`, nested `settings`) | no real key materialises |
| array where an object is expected | cannot inject; the stored granted scope survived |
| **replay** of a pre-fix stored scope | carried forward by `mergeSettings` — whether it is *believed* is N-1 |
| mass-assignment of `role`, `is_admin`, `is_account_owner`, `company_uuid`, `site_uuid`, `uuid`, `password`, `status`, `extension` as top-level body fields | none reach the payload. Destructuring whitelist at `UserController.js:1470`. Payload keys were exactly `["profile","settings","notification_settings"]` |
| `role_uuid` (which **is** destructured) — MANAGER self-promoting to ADMIN | the **real** `roleGuard.decideRoleChange` refused; **nothing was written at all** |
| forged `settings.role` display field while a role IS applied | server's label and uuid won, not the client's |
| 200-deep nested blob | no crash; control persisted |
| **negative control**: strip removed from the installed helper | `admin_scope` **does** reach storage → the suite can fail, so the passes above are real results |

The lane's own suite also reproduces: `settings-privilege-test.cjs` → **exit 0,
38 checks**; its mutant run → exit 1.

### Bulk / CSV / SCIM / templates / invite-accept / tenant-api

* **Bulk import**: `UserController.js:1269` `bulkCreate` — `createUserValidator`
  is a plain `Joi.object({...})` with no `.unknown(true)`, so a `settings` key is
  a validation error. `:1333` reads the **raw** body and is patched.
* **CSV**: there is no user-import CSV route — `grep -rniE 'import-users|bulk-import|user/import|csv-upload' routers/` → **0**
  (positive control: `helpers/fileParser.js` and `middlewares/upload.js` exist, so CSV handling does exist elsewhere).
* **SCIM**: the only `users.settings` writer is `ScimService.js:110` `setExternalId`,
  a read-modify-write of the stored blob adding `scim_external_id` from the IdP.
  Privileged by design; `applyChanges` writes `{email}` only.
* **Templates apply**: `controllers/Tenant/TenantUserTemplateController.js` contains
  **no** `settings` write and no `User_1` reference at all.
* **Invite-accept**: `UserInviteService.js:217` writes `{password, status}`.
* **tenant-api direct writes**: `controllers/Tenant/*` proxy to tenant-api and never
  touch the `users` table; no `INSERT INTO users` and no `ON DUPLICATE KEY UPDATE`
  on `users` exists in the dist (positive control: 13 other `UPDATE … SET`
  statements were found by the same search).

### The dedicated route's three rules — NOT verifiable, see N-1

`decideScopeChange`'s three rules (nobody wider than own via `scopeContains`,
nobody edits own, only the account owner grants `ALL`) exist in
`d1-settings-privilege.patch` (`scopeContains` +2 added lines). They are **not**
in any compiled payload or dist patcher. See N-1.

### Live data — the blast radius today (181, `mycountrymobile_db`)

```
users_total                4190      roles_rows                4
with_any_settings  (POS)   4171      with_role_key  (POS)   4170
with_admin_scope              0      with_admin_office_ids     0
with_scope_AND_provenance     0      with_is_admin_key         0
NEGCTRL_zzqq_key              0
```

`PERMISSION_ENFORCE=enforce`, **`ADMIN_SCOPE_ENFORCE=report`**. MySQL
**8.4.11**, `sql_mode` includes `ANSI_QUOTES` and `STRICT_ALL_TABLES`.
Nobody holds a stored scope, so N-1 is a missing control rather than a live
exposure **today** — and it becomes one the moment the first scope is granted.

### D-11 — still there, deliberately

`dist/controllers/CRMController.js:368` still maps a client blob into
`obj["settings"]` and `:383-385` into `users.role`. It remains unreachable
(`routers/crmRoute.js` loads `controllers/CRM/CRMController`, a different file).
The lane records it for the owner's developer and changed nothing. Correct
handling; the row stays OPEN because the file is still on the box.

---

## 4 · D-2, D-3, D-4, D-5, D-6, D-7, D-9, D-10 — sandbox and harness honesty

I ran the sandbox proof myself, on 215, with docker available and with the very
container that broke it last time (`c12-audit-rehearsal`) still holding port
**33061**:

```
bash backend-patches/c1-role-model/sandbox/run-sandbox-proof.sh   -> exit 0   109 checks, 0 failed
```

* **D-2 FIXED.** `:89-90` now binds `-p 127.0.0.1::3306` (ephemeral) instead of
  the hardcoded 33061, captures `docker run`'s output to a file instead of
  `>/dev/null 2>&1`, and makes a non-zero `docker run` **fatal** with the message
  printed. The "verifies one database, migrates another" hazard is closed
  structurally: `PORT` is now read back with `docker port "$NAME" 3306/tcp`
  (`:106`), so `sql()` (docker exec) and `mig()` (TCP) cannot be different servers.
* **D-4 FIXED.** `have()` (`:74`) asserts non-emptiness, and `:147-148` check
  both fingerprint files are `present` before the idempotence and reverse
  digests are compared. `fingerprint.sql:7,23` now takes `MD5(x.settings)` — the
  **whole** blob — not three JSON paths.
* **D-6 FIXED, and proven, not read.** `002-role-model-down.sql` no longer writes
  `CAST('true' AS JSON)`; it restores from a `c1_migration_snapshot` table written
  by `001` and refuses if a row moved since. The run reproduces the prior
  auditor's exact empirical test on **MySQL 8.4 strict**:
  `D-6: barge is STILL false after the reverse  false`;
  `D-6: listen came back to true, as it was  true`;
  `D-6: the whole AGENT blob round-tripped byte for byte  af5924a4714a11c4b61084c5b4c5c277`.
* **D-7 FIXED.** `IMAGE` defaults to `mysql:8.4` and `SQL_MODE` (`:24`) is the
  exact live string. The run asserts both against 181's values:
  `MySQL major version matches 181  8.4` and `sql_mode matches 181 exactly`.
  I independently read 181: `8.4.11`, same mode string.
* **A-2 verified, with the control the brief asked for.**
  `A-2: it COPIED the value, it did not write true (buy=false stays false)  false`;
  `A-2: and delete=false was copied across too  false`;
  `A-2: the STORED trees did move (so the test below is not vacuous)  different`;
  `A-2: EFFECTIVE permissions did NOT move  4ecc4b36481cb2a3`;
  and the one I most wanted —
  `CONTROL: the already-new-shape tree survived the reverse too  02e6c455f589d49013d99f8cfd89b217`.
  So the additive key-shape step leaves an already-new row untouched and the
  effective-permission fingerprint does not move.
* **D-9 FIXED.** `migrate.cjs:25,54-72` now does a real `dns.lookup(..., {all:true})`
  and refuses a host that resolves to a live IP; `LIVE_HOST_NAMES` gained
  `unified.mycountrymobile.com`; `:87-91` explicitly **rejects**
  `MCM_I_AM_A_SANDBOX` as an environment variable and demands
  `--i-am-a-sandbox` on argv. Residual, recorded as N-5, not as a defect: run
  **on 181 itself** with `DB_HOST=127.0.0.1`, guard 1 is satisfied automatically,
  so two of three remain, not three.
* **D-3 FIXED.** `bash backend-patches/c1-role-model/tests/verify-guard-keys.sh --live`
  → **exit 0, 19 checks**, including `NEGATIVE CONTROL: an invented key is not live`
  and `LIVE: every key this source uses exists on 181`, `9 keys live, 9 keys in this source`,
  and it now says out loud `1 runtime key(s) remain unprovable here` — the
  `CompanySettingsSectionGuard` runtime variable the prior audit named.
* **D-5 FIXED.** `drive-duty-guard.cjs` runs inside `run-lifecycle.sh` without a
  scratchpad path; `module-load-and-symbols.cjs` is a helper that requires a
  work-dir argument (`exit 2` with a usage line when called bare — correct, not a defect).
* **D-10 FIXED.** The README counts now match what I measured
  (38 D-1 checks, 109 sandbox checks, 24/39/60 for the other three), and
  `esl-manager` is described as a **systemd** service in the guard README.

---

## 5 · D-8 — the dist patchers, exercised

All on 215, real exit codes redirected to files and echoed, never read through
a pipe:

| Command | Exit | Checks |
|---|---|---|
| `bash backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` | **0** | **141** |
| `bash backend-patches/c1-guard-dist/exercise/run-after-d1.sh` | **0** | **26** |
| `node tests/patch-marker-rollback-test.cjs` | **0** | **92** |
| `bash backend-patches/c1-role-model/tests/verify-guard-keys.sh --live` | **0** | 19 |
| `node backend-patches/c1-settings-privilege/tests/settings-privilege-test.cjs` | **0** | 38 |
| `node backend-patches/c1-settings-privilege/tests/contract-app-test.cjs` | **0** | 60 |
| `node backend-patches/c1-settings-privilege/tests/capability-contract-test.cjs` | **0** | 24 |
| `node backend-patches/c1-settings-privilege/tests/monitor-scope-test.cjs` | **0** | 39 |
| `npm run test:core` | **0** | — |
| `npx tsc -b --force` | **0** | no output |

**The compiler is real.** I planted `const x: number = "a string"` in
`src/lib/plan-parity.ts` and re-ran `npx tsc -b --force`:
`src/lib/plan-parity.ts(513,7): error TS2322: Type 'string' is not assignable to type 'number'.`
I then restored the file (`git diff` empty) and the clean run gave
`TSC_CLEAN_EXIT=0`. `node_modules` in this worktree is a **symlink** to
`/home/ucaas/mycountrymobile-web/node_modules`, used read-only.

Confirmed from the lifecycle output, each with its own control:

* **Dry run writes nothing under the target.** The lifecycle fingerprints the
  whole tree before and after the dry run, not just the one file, and compares;
  `mcmsplice.py:174-177` re-checks the md5 after a check run and aborts if it moved.
* **md5 pins and foreign-tree refusal.** `foreign tree refused with exit 3` fires
  for **all nine** patchers.
* **Two-phase rollback.** `run-after-d1.sh` lands each rollback on an exact md5
  (`landing exactly on the mint's md5 2013a8214567fcfffae45783c0987fce`,
  `landing exactly on the live md5 52f2989ae5e68be2928e9f9cf4ca008e`) and
  **refuses** an out-of-order rollback (`rolling the mint back UNDER MA-4 is refused 3`,
  `and the file did not move`).
* **Stacking after D-1's AuthController patch.** Proven in the order
  D-1 → monitor-claims mint → MA-4, all three markers present exactly once, the
  triply-patched file parses, and the live logout privilege gate's bytes did not
  move. See N-2 for the order this does **not** prove.
* **Every guard key exists in the LIVE constants** — §4, D-3. An unknown key
  throws at module load (= API down), and the lifecycle proves the gate bites:
  `the router patch REFUSED a box that does not know its key  3`.
* **Fail-closed and the staleness bound of the monitoring mint.**
  `e07_auth_monitor_claims.py:49` sets
  `MONITOR_SCOPE_MAX_AGE_SECONDS = Math.max(5, … || 30)` and `:53` stamps
  `resolved_at` / `max_age_seconds`; the behaviour checks show
  `a response with no monitor claim fails CLOSED`,
  `a truthy-but-not-true may_monitor is refused`,
  `a rubbish response fails CLOSED`,
  `a token with no company refuses BEFORE the membership lookup`.

### The esl-manager half — I confirmed the clash from the code

Both halves read, not assumed:

| | field on the NATS payload | file:line |
|---|---|---|
| this lane **sends** | `data.allowed_queue_uuids` | `backend-patches/c1-guard-dist/edits/e09_socket_monitor_scope.py:114` |
| S-3 **reads** | `data.monitor_scope` → `.queue_uuids` | `backend-patches/contact-center-authz/patch_esl_monitor_queue.py:141,145` |

`e09` sets `data.allowed_queue_uuids` and `data.monitor_scope_enforced`; it
never sets `data.monitor_scope`. S-3's branch at `:142-144` is:

```js
const mcmScope=data&&data.monitor_scope;
if(!mcmScope||typeof mcmScope!=="object"){
  console.warn("Monitor refused: no monitor_scope on the request. …");
  return{ok:false,error:"Sign in again to monitor calls."};}
```

**Deployed as they stand, the pair REFUSES EVERY monitor request** — it fails
closed, not open. The guard README states exactly this, and I reproduce it. It
is a total outage of call monitoring, not a leak.

**Neither half is deployed today.** On 181, `/opt/esl-manager/lib/index.js`
(md5 `b32471afe45c1d8a20d3d6c269627cc8`): `MCM_MONITOR_QUEUE_V1` **0**,
`monitor_scope` **0**, `allowed_queue_uuids` **0** — positive controls
`callcenter.monitor` **3**, `eavesdrop` **10**, negative control `zzqqnothing`
**0**. `socket-api/dist/src/index.js` (md5 `89a61bd6334946c2bb7cf56c67535df0`):
`may_monitor` **0**, `monitor_scope` **0**, positive control `call-monitor` **3**.
`default-api` `AuthController.js`: `may_monitor` **0**, positive control
`verifySocketToken` **1**. **The C2 live monitoring exposure the prior audit
confirmed is still fully open on 181.**

---

## 6 · Screen contract, and the recordings wiring

### Contract (`contract-app-test.cjs`) — exit 0, 60 checks

Covers the capability route's authz (`1.a no session -> 401`,
`1.b CONTROL any signed-in person may read it -> 200`, and `1.d` today's honest
answer `office_scope false` under `ADMIN_SCOPE_ENFORCE=report` with `1.e` the
fully-installed control), `group_type` validation (`2.a/2.b/2.f` supervisor
refused on a department **and** an office with the rule named, `2.c/2.d`
allowed), rooms operator-only (`6b.d/6b.f` admin and supervisor both **422**,
`6b.a/6b.i` operator and no-role allowed, `6b.j` **control**: the same group with
a person and `supervisor` → 200, `6b.k` a handset that belongs to a person
refused), the id-shape-per-store rule (`3.a/3.b/3.c`), and the duty switch
(`6.a`–`6.g`, including `6.g off is stored as false, not removed`).

**Cross-company reads as "not yours", not as "not found":** `4.a` another
company's admin → **403** and `4.b` the message is `"That group is not one of
yours."`, which does not say whether the group exists. Note `4.d` a person who
is not in the group → **404**; that is a different axis (member, not group) and
the group-existence oracle is closed. But see **N-3** for what class of evidence
these 60 checks are.

### Recordings (`ef0041bc`) — exit 0, 56 checks; mutant exit 1, 13 failed

```
node tests/recordings-scope-test.cjs                 -> exit 0   56 checks, 0 failed
MCM_C2_MUTANT=1 node tests/recordings-scope-test.cjs -> exit 1   56 checks, 13 failed
```

**The two previously UNCHECKED live endpoints — I read them on 181 myself.**
`/var/www/prod/tenant-api/dist/repositories/CallListRepository.js`, md5
`018c9bfc17970ce8bdbe86dd783aca03`, which is exactly the lane's pre-patch pin
(so the live file is unpatched, as the lane says). Note the prior brief's path
(`default-api/dist/repositories/…`) does not exist; the file is a **tenant-api**
file.

* `callHistoryById` (`:2778`): signature takes `authUser`, and the body queries
  `where: { sipcall_id: uuid, is_deleted: "N" }` — `authUser` is **never read**.
* `callHistoryDeleteById` (`:3107`): `findOne({ where: { sipcall_id: uuid } })`
  then `data.update({ is_deleted: 'Y' })` — `authUser` **never read**.
* **Positive control that the search works:** `authUser` appears **44** times in
  the same file and is genuinely dereferenced at `:287`, `:572-576`, `:656`,
  `:1164`, `:1253-1268`. Negative control `zzqqnothing` → **0**.
  So the absence at `:2778` and `:3107` is real, not a bad grep.

Both are covered by the harness with attack/control pairs on the **real lifted
handlers**: `6.1` agent asking for a colleague's call refused / `6.2` control own
call allowed; `6.3` supervisor of SALES asking for a SUPPORT call refused /
`6.4` control SALES allowed; `6.5` control owner reaches either; `6.6` supervisor
deleting refused **and `6.7` the row was NOT marked deleted**; `6.8/6.9` control
owner deletes and the row **was** marked.

The rest of the brief's items also hold, each with its control:
media guard before the signed-URL redirect (`1.1` route carries the guard,
`1.2` **before** the handler, `1.4` control: the untouched `/direct` route still
has none); list filter **in the query** (`1.5`, `1.6` applied to `where` before
`findAndCountAll`, `7.1`–`7.5`); `null` vs `[]` kept distinct
(`7.6 null means no narrowing`, `7.7 [] means NOTHING`, `7.4 nobody narrows to
NOTHING, not to everything`); agent → own calls only (`7.3`, `2.2`);
supervisor A vs B (`2.1`, `6.3/6.4`); report-mode default (`5.4 an unset switch
reports, it does not refuse`, `5.5` a misspelt switch reports too, `5.6` only the
exact word enforces); IDOR (`2.8 knowing the file name is not enough, the row
decides`); fail-closed on lookup failure (`2.6`, `2.7`).

**My own additional attacks on the recordings surface, on 181:**

* **`POST /report/call-history` (#6, which the lane left un-narrowed) is not a
  leak.** I read it: `CallListRepository.js:1156-1190` builds
  `where = { accountcode: authUser.userUuid }` — own-calls-only — then filters
  `recording_file` and returns `count` / `totalItems`. It is already *narrower*
  than the lane's model, so the un-narrowed endpoint does not expose another
  person's recordings. (It also means a supervisor cannot see their team there;
  that is a feature gap, not a security defect, and not mine to fix.)
* **Pagination / sort as a count oracle:** `callHistoryById` takes `page`,
  `limit` and `sort` but returns `findAll` results for one `sipcall_id`, not a
  `count`. The only `findAndCountAll` totals I found are in `callHistory`, which
  is `accountcode`-scoped. No cross-user count oracle found.
* **Recording URLs in websocket / event payloads:** `socket-api/dist/src/index.js`
  contains `recording` **6** times (positive control `call-monitor` **3**,
  negative control `zzqqnothing` **0**); every occurrence is
  `POST /api/v1/video-recording-file` publishing to NATS `chat.recording.file`
  behind `InternalServerCall` — meeting-video recordings from an internal host,
  not a call-recording URL emitted to a browser socket. No leak found here.
* **Transcripts / AI summaries of the same calls:** `routers/aiRoute.js` is live
  and is **not** in the lane's narrowing set. I did **not** audit its authz —
  marked NOT RUN in §9. A transcript or recap of a call is the same content as
  the recording, so it should be narrowed by the same reach; that this lane does
  not mention it is recorded as **N-4**.
* **A live control the lane never names:** see **N-6**.

---

## 7 · New defects

Severity is mine. **I fixed none of them.**

### N-1 · **HIGH · D-1's provenance and the three admin-scope rules have no deployment path**

`backend-patches/c1-settings-privilege/README.md:94-107` lists three changes:
the choke point, provenance (`granted_by`/`granted_at`, "a stored scope without
both is treated as ABSENT"), and three new rules on the admin-scope route
(`scopeContains`, no self-edit, owner-only `ALL`).

**Only the first has a dist patcher.** `apply-settings-privilege.sh` installs
`helpers/settingsPrivilege.js` and patches exactly two controllers. Measured,
with controls:

```
grep -rl "granted_by"    backend-patches/ | grep -v c1-settings-privilege   -> (nothing)
grep -rl "scopeContains" backend-patches/                                   -> only
      c1-settings-privilege/d1-settings-privilege.patch   (TypeScript source)
      c1-settings-privilege/README.md
POS CTRL  grep -rl "normaliseAdminScope" backend-patches/  -> 4 files
NEG CTRL  grep -rl "zzfakekeyzz"        backend-patches/   -> 0
```

On 181: `grep -c granted_by /var/www/prod/default-api/dist/helpers/adminScope.js`
→ **0**; `granted_by` across the **whole** live dist → **0 files** (positive
control: `admin_scope` appears **3** times in that same file, so the search works).

The README says these arrive "with the C1 package's own deploy", but the only
patcher that touches `helpers/adminScope.js` is
`backend-patches/c1-guard-dist/apply-admin-office-scope.sh` →
`edits/e05_admin_office_scope.py`, and that file contains **no** `granted_by`
and **no** `scopeContains`. `services/AdminScopeService.js` has no dist patcher
in this repository at all.

**Consequence:** deploy the whole documented package and `effectiveScope` still
believes any stored scope, and the dedicated route still has its old rule set.
The choke point stops a *new* self-written scope; it does not make a replayed or
wider-than-own one disbelieved.

**Not exploitable today** — 0 of 4,190 live users hold an `admin_scope`
(§3). It becomes live the moment the first scope is granted, which is precisely
what this package exists to enable.

**Reproduction:** the two `grep -rl` commands above, with their controls.

### N-2 · **MEDIUM · Three packages pin the same pre-patch md5 of `AuthController.js`, and only one refuses**

`controllers/AuthController.js` (live md5 `52f2989ae5e68be2928e9f9cf4ca008e`) is
patched by **three** shipped patchers:
`c1-settings-privilege/apply-settings-privilege.sh` (`EXPECT_AUTH`, `:14`),
`c1-guard-dist/apply-auth-monitor-claims.sh` and
`c1-guard-dist/apply-auth-logout-self-only.sh`.
`controllers/UserController.js` is patched by `apply-settings-privilege.sh`
(`EXPECT_USER`, `:13`) and is a target of the release candidate's other packages.

The two families gate differently, and this is the load-bearing detail:

* `apply-settings-privilege.sh:68-75` — a **hard refusal**:
  `fail "$AUTH_JS md5 is $GOT_AUTH, expected $EXPECT_AUTH"`, exit 1, nothing written.
  I proved this myself: applying it to a file with one extra byte exits non-zero,
  says `REFUSED:` with both md5s, **writes nothing**, and installs no helper.
* `c1-guard-dist/edits/mcmsplice.py:159-165` — **advisory**: it prints
  `pristine live md5 …  (differs - another patch is on top)` and carries on. The
  real gate is anchor counts (`:118-121`, `:166-172`).

So **order is mandatory and asymmetric**: D-1 must be applied to
`AuthController.js` **first**, or it refuses outright. `run-after-d1.sh` proves
the D-1 → mint → MA-4 direction (26 checks, exit 0) and **does not test the
reverse order**, which is the one that breaks. The D-1 README's deploy order
(§4, step 1) is correct; nothing in `apply-settings-privilege.sh` itself
*enforces* it, and its refusal message ("This patcher was written for different
bytes; re-read the live file and regenerate") points an operator at
regenerating the patcher rather than at reordering the deploy.

**Reproduction:** apply any `c1-guard-dist` AuthController patcher first, then
run `apply-settings-privilege.sh --check`; it refuses with a message that does
not mention ordering.

**Fix belongs to the release-candidate lane** (`release/customer-account-rc1-20260921`,
tip `c187a075`), not to me.

### N-3 · **MEDIUM · `contract-app-test.cjs`'s 60 checks are against a replica, not the shipped handlers**

`backend-patches/c1-settings-privilege/tests/contract-app-test.cjs:132-230`
(`buildApp`) is an Express app **written inside the test**, with its own
`checkRoleFitsGroup`, `isQueueIdLike`, `deviceKind` and route handlers
(`:64-130`). It contains **23** status/refusal decision points. The only tie to
the shipped server is `§0`, **five** literal `patchText.includes(needle)` checks
against `d1-settings-privilege.patch`.

I spot-checked the refusal wording against the shipped source:
`"That group is not one of yours."` → 2 occurrences in the patch,
`"A member is a person or a room."` → 1, **`"Only an administrator can do
that."` → 0** (that one is the test's stand-in for the existing
`RequireAdminRole` middleware, which this package does not ship).
Negative control (an invented message) → 0.

So the replica is faithful where it was checked, and 18 of 23 decisions are
unpinned. The README `:244` calls this "60 checks (real Express app)" and the
commit calls it "membership and duty-switch handlers on a real in-process
Express app" — both invite the reading that these are the product's handlers.
By contrast `settings-privilege-test.cjs` really does drive the live compiled
`UserController`, and `recordings-scope-test.cjs` really does lift the live
handlers. Three evidence classes, one voice.

### N-4 · **MEDIUM · Transcripts and AI recaps of a recorded call are not in the recordings narrowing**

`backend-patches/c2-recordings-scope/README.md` §1 narrows the media routes and
the call-list/history repository methods. `routers/aiRoute.js` is live on 181
and is not mentioned. A transcript or call recap is the same content as the
recording it came from; if recording reach is narrowed and transcript reach is
not, the narrowing is bypassable by asking for the text instead of the audio.

**I did not audit `aiRoute.js`'s authorization** — see §9, NOT RUN. This is
recorded as an unexamined adjacent surface, not as a proven hole.

### N-5 · **LOW · `migrate.cjs`'s guard 1 is still vacuous on 181 itself, and the header overstates**

`migrate.cjs:12-17` says "none of them can satisfy another, so they cannot
collapse into one on a loopback address". Run **on 181** with the app's own
`DB_HOST=127.0.0.1`, guard 1 (`:54-72`, resolve and refuse a live IP) is
satisfied automatically, because `127.0.0.1` does not resolve to
`104.194.8.181`. Guards 2 (schema denylist) and 3 (argv token) remain. That is
**two of three**, a real improvement on the prior "one of three", but not the
three the header claims.

### N-6 · **LOW · `migrate.cjs` writes a fingerprint file into the caller's working directory on a DRY RUN**

`migrate.cjs:34` — `OUT_DIR` defaults to `'.'`; `:168` and `:185` write
`fingerprint-before.txt` into it. The default mode is a dry run, and the
package's discipline everywhere else is "a dry run writes nothing".

I hit this myself: running `run-sandbox-proof.sh` from this worktree left an
untracked `fingerprint-before.txt` (8 lines) in the repository root, containing
per-user role, scope and permission-tree digests. Run on 181 it would leave a
file on a live host — against the read-only rule this whole programme works
under. Also in this class, and the reason it is only LOW: the `__proto__`
finding in §3 — the in-process settings object can be given a prototype
carrying `admin_scope`; nothing reads it and `JSON.stringify` drops it, so it
does not persist, but `stripPrivileged` copying keys with `out[key] = …` rather
than `Object.defineProperty` / a null-prototype object is the shape that would
bite if a future reader used the object before it was serialised.

**Reproduction:** `cd <clean dir> && bash backend-patches/c1-role-model/sandbox/run-sandbox-proof.sh`,
then `ls fingerprint-before.txt`.

---

## 8 · Scope drift — disclosed

I changed no product code, no patch, no config, and nothing at all on 181.
I did:

* create `node_modules` in this audit worktree as a **symlink** to
  `/home/ucaas/mycountrymobile-web/node_modules` (read-only use);
* **temporarily** append a deliberate type error to `src/lib/plan-parity.ts` to
  prove the compiler is real, then restore it from a copy taken first —
  `git diff src/lib/plan-parity.ts` is empty and the clean `tsc -b --force`
  exits 0. **This is an edit to product source, even though it was reverted
  within the same session, and it is named here rather than buried;**
* run the lane's own scripts, which created `backend-patches/c1-guard-dist/exercise/.work/`
  and an untracked `fingerprint-before.txt` in the repository root (N-6). I
  removed both; `git status` is clean apart from this report;
* create and remove docker container `mcm-c1-sandbox-2855488` (the proof's own,
  on an ephemeral port). No other lane's container was stopped or altered —
  `c12-audit-rehearsal`, `pa-test-int`, `ucaas-mysql` and the rest were left running;
* extract `origin/security/c2-recordings-wiring-20260921` into my scratchpad with
  `git archive` to run its harness, rather than checking it out over this branch.

No row above is placed where I would like it; each is where an outside check
leaves it.

---

## 9 · Freshness — what is NOT covered by the 12:20 UTC cutoff

Stated so nobody reads silence as a pass.

**NOT RUN, and I am not guessing:**

1. **`routers/aiRoute.js` authorization** (N-4). I found the file live on 181
   and confirmed it is outside the recordings narrowing. I did not read its
   guards. It needs its own pass.
2. **Section §8 of `recordings-scope-test.cjs` skipped itself** — the run
   printed `website decision layer not compiled in this run; parity not checked`.
   The server/browser parity claim for the recording decision is therefore
   **unproven in my run**, in both the clean and the mutant pass.
3. **`tenant-api`'s `TenantAuthMiddleware` header-trust weakness**, which the
   recordings README §6.1 says is "not fixed here". I did not test it. Every
   recordings narrowing rests on `authUser`, which that middleware produces, so
   this is the foundation under §6 and it is unaudited.
4. **The reverse patch order in N-2** — I did not run guard-dist-then-D-1; I read
   both gating mechanisms and report what they do.
5. **Everything in §2 marked FIXED-CONFIRMED is confirmed as static, live-byte
   and harness evidence.** Not one item in either branch has been proven on a
   live request pair, a live call or a deployed process, because **no deploy and
   no disposable company were approved.** No process on 181 is newer than any
   patch, because no patch is on 181.

**Needs retest before the release candidate ships:**

* D-1's live pair (attack **and** control) from the prior audit §9, once
  deployed — it is still the blocker for `ADMIN_SCOPE_ENFORCE=enforce`, and N-1
  means the flip needs the provenance half built first.
* The esl-manager pair, **together**, never alone (§5).
* `default-api` on 181 restarted at **11:16:53 UTC today, not by this
  programme**. I compared **file md5s**, not pids, throughout, exactly as the
  brief requires; every md5 in this report was read after that restart.
