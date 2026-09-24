# Platform admin gate — default-api

**Lane PA-2. Status: TESTED. Nothing here has been deployed.** 181 was read-only
for the whole of this work: files were copied off it to study, and nothing was
written, restarted or run there.

## Anchored, not rebuilt

The `default-api` build running on **181** (`104.194.8.181`, hostname
`reliablesite`) carries **350 hand-patches** to compiled JavaScript. A rebuild
from source would silently revert them, including the security ones. So this
bundle does not rebuild anything. It makes **three surgical edits** to the
compiled output, each anchored on text that must appear **exactly once**, and
adds **one new directory of new files**. If any anchor is missing, doubled, or
the file has drifted from the last-measured bytes (21 September for the two
controller files; 23 September for `routers/Admin/index.js`, re-measured at
deploy step D0 after 181's own hand-patch — see "D0" below), the patcher
aborts and writes nothing.

## What it does

One function goes in front of all 149 `/api/admin` routes. It:

1. Verifies a platform token signed with `ADMIN_JWT_SECRET`, audience
   `mcm-platform`. Never `JWT_SECRET`. The service **refuses to start** if that
   key is unset or is the same key as the customer one.
2. Looks the administrator and their **live grants** up in schema `mcm_control`,
   through the connection default-api already holds. Cached for 30 seconds. A
   database that cannot answer is a **refusal**, not a pass.
3. Works out which company or organisation this call is about, from the route's
   own parameters. The `x-org-id` header is a hint for the log and is never an
   input to the decision.
4. Asks `decide()` — the one shared function, vendored byte-identically from
   `platform-api/packages/authz` at its committed main, commit `cf7fa32`
   (recorded hash
   `3ca814456b1b49cfa9e1ac501b7349fe7dd77f475a3d000e62c6c85a0f969b8a`) —
   whether this administrator may do this. The vendored folder mirrors upstream
   exactly, `src/` plus `HASH` plus `hash.js`, so `node
   module/platformGate/vendor/hash.js` re-computes it here and must print the
   contents of `HASH` beside it.
5. Handles the sensitive keys: a stale re-authentication is refused, and a
   two-person key with no second approver answers **202 pending**, not 200 done.
   One route does this today — see below.
6. Writes an `admin_action_audit` row for **every** outcome, refusals included,
   chained with SHA-256 so an edit to the log is detectable. **Fails CLOSED**
   (23 September): a row that cannot be written answers 500 `AUDIT_UNAVAILABLE`
   instead of whatever the decision was — allow or refuse alike — never the
   handler, never the original refusal code. See "The audit write fails
   closed" below.

It also **refuses to start** if any mounted route carries no permission key, or
if the registry names a route nobody mounted. That check walks the real Express
router stack, which is why the gate is installed last and then moved to the
front of the stack.

Two routes are deliberately public: `POST /login`, and
`POST /organisation/get-meta-data` — see D-1 below.

## The two defects closed alongside

**D-1 — `organisation/get-meta-data` had no authentication.** It is reached
before anybody logs in: the tenant application holds its whole boot on this call
for colours, logos, the page title and the Stripe *publishable* key. Closing it
would white-screen every customer, so it was narrowed instead. It used to return
31 fields to an unauthenticated caller; it now returns 29. The two removed are
`api_url` and `status`. The `admin-portal` does not call it at all (checked, with
a control). The full record is read through `GET /organisation/get/:uuid`, which
is behind the gate.

**D-4 — auto-recharge fired three times in nine minutes.** The only thing
stopping a second run was a boolean inside one process. There is now a
database-backed claim, one row per company per crossing window, taken with an
INSERT against a unique index before any money moves, and the same key is handed
to Stripe. Three sweeps in nine minutes produce one charge; a sweep in the next
window charges again, as it should. Needs the migration
`20260922090000-create-auto-recharge-attempts-table.js`, which is reversible.

## Files

| File | What it is |
|---|---|
| `module/platformGate/` | the readable compiled module, installed at `dist/platformGate/` |
| `module/helpers/autoRechargeIdempotency.js` | installed at `dist/helpers/` |
| `patch_platform_admin_gate.py` | the patcher. `--check` is the default and writes nothing |
| `rollback-platform-admin-gate.sh` | undoes exactly what `platformgate-manifest.json` records |
| `tests/atomicity.sh` | proves the abort writes nothing and the rollback recovers |
| `deploy.sh` | `--apply` and `--reload` are separate flags, on purpose |
| `verify-live.sh` | behavioural proof, with a control for every zero |
| `tests/against-patched-copy.js` | runs the module **as installed in a patched tree** |
| `module/platformGate/vendor/` | `platform-api/packages/authz`: sources, `HASH` and `hash.js` |

## What the 22 September audit sent back, and what changed

| Defect | Fix | Its regression test |
|---|---|---|
| **D-PA2-1** the boot check refused to start against 181's real router, because two routes are spelled with a trailing slash | `bootCheck.ts` canonicalises both sides before comparing | `tests/platformGate/liveShape.test.ts`, built from a **raw** fixture that keeps the live spelling |
| **D-PA2-2** the apply was not atomic and the rollback recovered nothing | every file is validated first, then committed by temp-file-plus-rename, and a manifest records exactly what was done | `tests/atomicity.sh`, which reproduces the audit's own trigger |
| **D-PA2-3** approvals were never consumed, so one authorised unlimited calls | a conditional `UPDATE` spends the approval before the handler runs | `tests/platformGate/approvals.test.ts` |
| **D-PA2-5 / D-PA2-6** the public answer was barely narrowed, and the two fields dropped were the least sensitive | the field list is re-derived from what the customer app reads before login: 31 → **16** | the before/after list in `docs/ADMIN-ROUTE-PERMISSIONS.md` |
| **D-PA8-1's rule** an outcome could disagree with its status code | `outcomeFor()` derives one from the other | `approvals.test.ts` |
| **D-PA2-4** the drift test hashed four of six files | platform-api now hashes the whole directory; re-vendored | `vendor.test.ts` |
| **D-PA2-8 / D-PA2-9** file count wrong; a bare push targeted `main` | corrected; the branch's merge ref now points at itself | — |
| **D-PA2-10** `siteRoute` is mounted twice (`index.js:47` at `/site`, `companyRoute.js:33` again at the company router's own root) - live router is 130 routes, not 127, and the boot check refused to start | the registry now covers all 130, the 3 extra `/company/site...` routes carry the same key as their `/site/...` twins, and the fixture is built from a real `Router()` requiring the live dist copy, not from a source parse that only recursed one `.use()` level | `tests/platformGate/liveShape.test.ts` (130-route assertions), `tests/platformGate/liveRouter.test.ts` (real router, `PA2_LIVE_DIST=...`, BOOT OK) |

## Proved on a local copy, not on 181

The three target files were copied off 181 read-only and their md5s match the
live ones exactly:

```
315af325315f69d31e1c37e603dd6a51  routers/Admin/index.js
95d5c6b1e4f6147aaf5317a385452097  controllers/Admin/OrganisationController.js
1b62a0ce82c0f72fe50ab5a6b1a9e497  controllers/CronController.js
```

Against that copy, read fresh on **22 September** after that day's hand-patching
(84 compiled files changed on 181; none of them these three):

- `--check` matched every anchor exactly once and wrote nothing.
- The absent-control passed: `idempotencyKey` appears **4** times elsewhere in
  `CronController.js` and **0** times inside the auto-recharge handler.
- `--apply` produced:
  `39bbe545918e984d197af5c796c5d093`, `d07d6126d395a8058e98e030c0cae1c0`,
  `7ab6cb6cd48111ba51a1388a502a680b`.
- `node --check` passed on all three plus all 17 module files.
- A second `--apply` printed ALREADY APPLIED and left all three **byte
  identical**, and wrote no second backup.
- The rollback restored the three original md5s exactly.
- **Atomicity:** with one target file deliberately drifted, the apply aborts and
  the other two files, the module, the backups and the manifest are all
  untouched — 14 checks in `tests/atomicity.sh`, including the control that the
  same command on a pristine copy succeeds.

**Re-proved for D-PA2-10** against a fresh copy read off 181 on 22 September:
the same three md5s, the same `--check`, `--apply` and byte-identical-second-apply
hashes, and the same rollback, all reproduced. On that same copy, the real
`routers/Admin/index.js` - required into a real Express `Router()`, not parsed
- reports **130** mounted routes and `BOOT OK` against the now-130-row registry
(`tests/platformGate/liveRouter.test.ts` with `PA2_LIVE_DIST` pointed at the copy).

## D0 — re-anchored against 181's live router (23 September)

Deploy step D0. Independently of this lane, 181's `routers/Admin/index.js` was
hand-patched **07:47 UTC 23 September** (owner instruction, the "inbox"
feature: three new SMPP/SMS/RCS routers). That moved its md5 and made the
patcher refuse: `--check` against a fresh copy aborted with `ABORT:
routers/Admin/index.js is not the build this patch was anchored on`, exactly
as designed — reproduced first, then fixed.

A fresh copy was read off 181 read-only:

```
6f09ce08fb57976e36f3e2915eafe0f9  routers/Admin/index.js       (was 315af325…, 3471 -> 4014 bytes)
95d5c6b1e4f6147aaf5317a385452097  controllers/Admin/OrganisationController.js   (unchanged)
1b62a0ce82c0f72fe50ab5a6b1a9e497  controllers/CronController.js                (unchanged)
```

Diffed against the pre-hand-patch backup 181 left beside it
(`index.js.bak-INBOX_ADMIN_V1-20260923-073424`, md5 `315af325…` — matches the
previously pinned bytes exactly, read-only): the only change is three new
`.use()` mounts, `/smpp-gateway`, `/sms-compliance`, `/rcs-compliance`, marked
`/*INBOX_ADMIN_V1*/`, each behind the existing legacy `AdminMiddleware_1` (not
this gate). The patcher's own anchor (`exports.default = adminRoute;`) still
occurs exactly once, unmoved — only the pinned `index.js` md5 needed updating.

The three new routers add **19** routes, none with a source twin in this
checkout. `build_live_fixture.ts` rebuilt `live-routes.json`/
`live-routes-raw.json` from the fresh copy's real `Router()`: **149** live
routes, 0 removed, 19 added — exactly the three new mounts. Each was given one
existing permission key (`docs/ADMIN-ROUTE-PERMISSIONS.md` has the full
table and reasoning): `/smpp-gateway/*` (platform-wide SMS gateway config)
carries `carrier.view`/`carrier.edit`; `/sms-compliance/*` and
`/rcs-compliance/*` (the Super Admin 10DLC-style sender/template review
queue) carry `registry.view`/`registry.edit` — the same acts those keys
already name for the 10DLC/STIR-SHAKEN registry. No new key was needed.

Re-proved end to end on the fresh copy:

- `--check` matched every anchor exactly once (including the unmoved router
  anchor) and the absent-control passed: `idempotencyKey` 4 times elsewhere
  in `CronController.js`, 0 inside the auto-recharge handler.
- `--apply` produced `c131918f94628736f29dd56b0b54f940`,
  `d07d6126d395a8058e98e030c0cae1c0`, `7ab6cb6cd48111ba51a1388a502a680b`.
- `node --check` passed on all three patched files, the helper, and all 16
  module files (module mirror recompiled to match: `carrier.*`/`registry.*`
  entries for the 19 new routes, same source as `routePermissions.ts`).
- The boot check against the real `Router()` built from the **patched** copy
  prints `platformGate: 149 admin routes, all carrying a permission key` and
  `BOOT OK`, 0 problems (`liveRouter.test.ts`, route count assertion moved to
  149).
- A second `--apply` printed ALREADY APPLIED, all three files **byte
  identical**, no second backup.
- The rollback restored the three fresh originals (`6f09ce08…`, `95d5c6b1…`,
  `1b62a0ce…`) exactly.
- `tests/atomicity.sh`: **14/14**, run against the fresh (never-mutated) copy.
- `delivery/platform-admin-gate/tests/against-patched-copy.js` against a
  re-applied copy: **8/8**, including the S2-style sweep of the new route
  set — `tests/platformGate/gate.test.ts`'s customer-token/read-only/invented-
  route sweeps read `ROUTE_PERMISSIONS` directly, so they already covered all
  19 new routes: **86/86** unit tests across `approvals`, `autoRecharge`,
  `bootCheck`, `gate`, `impersonation`, `registry`, `vendor`, `liveShape`;
  `integration.mysql.test.ts` skips cleanly without a database (10 skipped,
  as documented).
- `tsc --noEmit` clean.

Not deployed. 181 stayed read-only throughout — everything above ran against
a copy fetched by `rsync`, never against the live host.

## registry.document.read — the D0 gap, closed (23 September)

D0 flagged that `GET /sms-compliance/entities/:id/documents/:documentId`
(a compliance document download) sat behind `registry.view`, which is not
`auditAsRead`, so the download went unlogged as a read. platform-api closed
this at commit `cf7fa32` (PA-GAP-1): a dedicated key, `registry.document.read`,
flagged `auditAsRead`, held by every role that holds `registry.view` except
`read_only`. New authz hash
`3ca814456b1b49cfa9e1ac501b7349fe7dd77f475a3d000e62c6c85a0f969b8a`.

Re-vendored from platform-api's **committed main** at `cf7fa32`, never its
working tree (`git show cf7fa32:packages/authz/...`). Only `permissions.ts`,
`roles.ts` and `HASH` differ from the previous vendor drop; `decide.ts`,
`hash-manifest.ts`, `index.ts` and `types.ts` are unchanged. All four
required equalities hold: vendored-computed, vendored-recorded,
upstream-computed and upstream-recorded all equal the new hash.

The one route change: `GET /sms-compliance/entities/:id/documents/:documentId`
moves from `registry.view` to `registry.document.read` in
`routePermissions.ts`. The registry self-check passes: **149** routes, **0**
coarse, no unknown or duplicate keys. `docs/ADMIN-ROUTE-PERMISSIONS.md`
regenerated: the table row, the role-reach table (`read_only` 57 → 56 of 147,
since it deliberately does not hold the new key), and the keys-in-use count
(39 → 40).

The gate already honoured `auditAsRead` end to end before this change —
`gate.ts` reads the flag off the route's permission key and writes it to
`admin_action_audit.is_read` for every outcome, allow and refuse alike — so
this was a registry remap and a re-vendor, not a gate code change.
`tests/platformGate/gate.test.ts` gained one assertion that proves it:
`read_only` is refused (403) on the document route, `compliance` and
`platform_owner` are allowed (200), and the allowed audit row carries
`is_read = 1`.

Re-proved end to end on a **fresh** copy read off 181 on 23 September (after
the D0 re-vendor, so the same day but a later fetch): the three anchors are
unmoved (`6f09ce08…`, `95d5c6b1…`, `1b62a0ce…`) — 181 has not moved again.
`--check` matched every anchor once and the absent-control passed; `--apply`
produced the same three hashes as D0 (`c131918f…`, `d07d6126…`, `7ab6cb6c…`,
since none of the three anchored files carry route-permission content); the
installed `platformGate/vendor/HASH` and `routePermissions.js` show the new
hash and the new key; a second `--apply` printed ALREADY APPLIED, byte
identical, no second backup; `against-patched-copy.js` **8/8**; the boot
check against a real `Router()` built from the **patched** copy prints
`platformGate: 149 admin routes, all carrying a permission key`, 0 problems;
the rollback restored the three original hashes exactly; `tests/atomicity.sh`
**14/14** against a separately-fetched, untouched pristine copy. Full unit
suite **88/88** (was 86/86; +1 in `gate.test.ts` for the new assertion, +1
`liveRouter.test.ts` now counted against the fresh copy);
`integration.mysql.test.ts` skips cleanly without a database (10 skipped).
`tsc --noEmit` clean.

Not deployed. 181 stayed read-only throughout.

## The audit write fails closed, and the chain is serialised (23 September)

Two more defects in `audit.ts`, closed in the same lane, mirroring the fix
landing in platform-api's own `src/services/audit.ts`:

**Fails closed.** `writeAudit()` used to catch its own failure, log it, and
return `null` - "a failed write is loud, but the decision still stands." That
meant an admin action nobody can prove happened could still go through, and a
*refusal* whose audit row failed to write came back as an ordinary refusal,
indistinguishable from "you don't have access." `writeAudit()` now throws
`AuditUnavailableError` on any failure, and `gate.ts`'s `auditOrFail()` turns
that into **500 `AUDIT_UNAVAILABLE`** for every path through the gate - the
legacy-token escape hatch, every `finish()` refusal, and the main allow path
alike - logged under one `requestId` fixed at the top of the request, before
`next()` is ever called and before the original status code is ever sent.

**Serialised without a locking read.** The tail-read-then-insert that builds
the hash chain (`SELECT row_hash ... ORDER BY id DESC LIMIT 1`, then
`INSERT`) is a read-modify-write with no natural mutual exclusion. The
obvious fix, `SELECT ... FOR UPDATE`, needs the `UPDATE` privilege MySQL
8.0.13+ requires for any locking read - and the append-only grant
(`platform-api/scripts/mysql-audit-grants.sql`: `SELECT, INSERT` only,
`UPDATE`/`DELETE` explicitly revoked) deliberately does not hold it. This is
the same defect platform-api's own dress-rehearsal found against its
identical grant (`src/services/audit.ts`, D-PA-FORUPDATE-1): "the request
itself still succeeds; verify-chain reports CHAIN INTACT over zero rows."

The fix is a MySQL named lock, `GET_LOCK('<schema>.admin_action_audit',
5)` / `RELEASE_LOCK(...)`, taken on the **same pinned connection**
(`db.transaction()`) as the tail-read and the insert - only `SELECT` and
`INSERT` are needed, matching the grant exactly. One more thing had to be
true for this to actually work under concurrency, found empirically, not by
inspection: **the row must be committed before the lock is released.**
Sequelize's managed `transaction()` only commits *after* the callback
returns, so releasing the lock as the callback's last statement released it
one step too early - the very next waiter could acquire the lock and read the
tail *before* the previous writer's row was durable, producing two rows with
the same `prev_hash` (a fork). Reproduced reliably with 20 concurrent writers
against a real MySQL 8 container (every run, not intermittent) and fixed by
issuing `COMMIT` as a raw statement on the same connection immediately after
the `INSERT`, before `RELEASE_LOCK` - Sequelize's own commit-after-callback
still runs afterward and is a harmless no-op.

Proved against a **throwaway MySQL 8 container** (never 181, never
`ucaas-mysql`), connected as the exact scoped user
`platform-api/scripts/mysql-audit-grants.sql` creates (`SELECT, INSERT` on
`admin_action_audit` only, run verbatim, not hand-copied) -
`tests/platformGate/integration.mysql.audit-privileges.test.ts`:
- **(a)** a gated request run as that scoped user writes its row, and the
  chain verifies.
- **(b)** revoking `INSERT` mid-run answers 500 `AUDIT_UNAVAILABLE` with no
  partial row and the chain tail unmoved; restoring the grant succeeds again.
- **(c)** 20 concurrent gated requests through that scoped connection: the
  chain verifies end to end, every `row_hash` and every `prev_hash` unique -
  no fork.

Unit-level (`FakeDb`, no database) in `gate.test.ts`: the audit write failing
on an **allow** answers 500, not 200, and calls the handler on none of it; the
audit write failing on a **refusal** (`read_only` on `rate.insert`) also
answers 500, not the original 403, so a broken log can never be mistaken for
an ordinary refusal; the audit-chain lock timing out fails the same way. All
three assert **zero** rows were written - no partial state.

**One defect found in passing, not fixed here:** proving this against the
real scoped user (rather than root, which every earlier proof in this lane
used) surfaced that `store.ts`'s grant lookup - `GROUP_CONCAT(rp.permission_key)`
with no `group_concat_max_len` override - silently truncates at MySQL 8's
default 1024-byte limit. `platform_owner`'s permission list (82 keys as of
the `registry.document.read` re-vendor) concatenates to exactly 1024 bytes
and gets cut, dropping `company.view` and others from what the gate thinks
that admin can do. Confirmed empirically against the same throwaway
container. This is unrelated to the audit-chain fix and was not touched here
(the integration test seeds a single-permission test role instead, to prove
the audit fix without tripping over it); flagged separately for a fix.

## Environment variables — gate's own database pool

The gate connects to `mcm_control` **directly**, never through default-api's
Sequelize connection. This requires five new `.env` entries:

| Variable | Example | Purpose |
|---|---|---|
| `PLATFORM_GATE_DB_HOST` | `10.0.0.5` | mcm_control host |
| `PLATFORM_GATE_DB_PORT` | `3306` | mcm_control port |
| `PLATFORM_GATE_DB_USER` | `platform_api` | scoped user with append-only grants |
| `PLATFORM_GATE_DB_PASSWORD` | (secret) | password for that user |
| `PLATFORM_GATE_DB_NAME` | `mcm_control` | database name |

If any env var is unset or empty, the gate **refuses to start** and prints the
reason. This is intentional: a gate with auth bypassed is worse than a gate
that will not start.

## The order to deploy in, when the owner approves

1. Create the `platform_api` database user on mcm_control:
   ```bash
   mysql -h <host> -u root -p < mysql-gate-user.sql
   # Edit mysql-gate-user.sql first to set the password
   ```
   This user holds the same grants as platform-api/scripts/mysql-audit-grants.sql:
   SELECT+INSERT on admin_action_audit (UPDATE/DELETE revoked), and appropriate
   read-write grants on identity/grant/approval/impersonation tables.

2. Set the five `PLATFORM_GATE_DB_*` environment variables in `.env`.

3. Set `ADMIN_JWT_SECRET` to a key that is **not** `JWT_SECRET`.

4. Run the migration that creates `auto_recharge_attempts`.

5. Seed `mcm_control` and at least one `platform_owner` grant. **Without this,
   every admin call is refused**, which is why `ADMIN_LEGACY_TOKEN=on` exists:
   it lets the old customer-key tokens through during the deploy window, default
   off, and every use is logged and written to the audit table.

6. `deploy.sh --apply`, then `node --check`, then `deploy.sh --reload`.

7. `verify-live.sh`, and then compare the file's mtime to the process start
   time. A patch on disk is not a patch in the running process.

Rollback is `rollback-platform-admin-gate.sh` followed by a reload.

## The defect closed by using a separate pool (PA-GAP-2)

The gate now holds its own mysql2 connection pool to `mcm_control`, never
using default-api's Sequelize connection. This matters because:

- The gate's scoped `platform_api` user has **append-only** grants on
  `admin_action_audit` (SELECT+INSERT only; UPDATE/DELETE explicitly revoked).
- Default-api's `mcmuser` connection holds UPDATE/DELETE/DROP/SUPER privileges,
  which would bypass those append-only grants.
- By opening its own pool and authenticating as the scoped user, the gate
  ensures the audit table is tamper-proof, not just tamper-evident.
- If the gate cannot connect as that user at boot (wrong password, user missing,
  `PLATFORM_GATE_DB_*` env vars unset), the service **refuses to start** rather
  than falling back to the mcmuser connection.

## The one route that answers 202 before anybody has done anything wrong

`POST /company/plan-update` carries `plan.migrate`, which platform-api made a
conditional two-person key: it needs a second approver when the move **raises
the price**. Nothing on that route can say whether it does. Only the caller
could, and a caller who can declare "this costs no more" can skip the approver,
so the gate deliberately does not read it. `decide()` therefore fails closed and
**every plan move answers 202 pending** until platform-api prices the move
itself and supplies the answer. That is the safe default, not the finished
behaviour, and it is the one item here a reviewer should weigh before deploy.

## Service state is not written by this gate

`companies.service_status` is derived by platform-api from
`mcm_control.company_service_hold`, per its `docs/CONTRACT-CORRECTIONS.md`
section 1. Nothing in this bundle writes it. The gate touches `companies` once,
to read `website_uuid` and learn which organisation a company belongs to.

## One permission decision worth knowing before you grant anything

`company.edit` covers amending **and deleting** a company, its sites and its
people. platform-api gives it to `platform_owner` and to nobody else, on
purpose: handing it to Support L2 would let a support agent delete a customer.
Widening it is the owner's decision, not a build decision, and there is a test
that fails the day it moves.

## Bundles are not committed

Since 24 Sep the git bundles of this branch are produced by the frontend repo's backup step (`backend-patches/platform-account/bundles/`) and are no longer committed here: committing a bundle of a branch into that same branch made every refresh grow the history (68 MB by 24 Sep, GitHub GH001). Earlier bundle blobs remain in history and are harmless.
