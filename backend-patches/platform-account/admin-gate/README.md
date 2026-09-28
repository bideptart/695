# Platform admin gate — default-api

**Lane PA-2. Status: TESTED. Nothing here has been deployed.** The runtime
host was read-only for the whole of this work: files were copied off it to
study, and nothing was written, restarted or run there.

**Current runtime host: 104.131.68.96 (`mcm-backend-new`, hostname
`Unified-Backend`), since the runtime moved there 25 September.** Everything
dated 21–24 September below happened against the previous host, **181**
(`104.194.8.181`, hostname `reliablesite`, now retired for this purpose) —
kept as the historical record it is, not rewritten. See "D0 redo (28
September)" for what changed on the current host and how it was re-proved
there.

## Anchored, not rebuilt

The `default-api` build carries **350+ hand-patches** to compiled JavaScript
(measured on 181 as of 21 September; the current host has its own,
overlapping set — see "D0 redo" below). A rebuild from source would silently
revert them, including the security ones. So this bundle does not rebuild
anything. It makes **three surgical edits** to the compiled output, each
anchored on text that must appear **exactly once**, and adds **one new
directory of new files**. If any anchor is missing, doubled, or the file has
drifted from the last-measured bytes (currently: 28 September, on
104.131.68.96 — see "D0 redo" below), the patcher aborts and writes nothing.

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

## The defect closed alongside, and the one withdrawn

**D-1 — `organisation/get-meta-data` had no authentication.** It is reached
before anybody logs in: the tenant application holds its whole boot on this call
for colours, logos, the page title and the Stripe *publishable* key. Closing it
would white-screen every customer, so it was narrowed instead. It used to return
31 fields to an unauthenticated caller; it now returns 29. The two removed are
`api_url` and `status`. The `admin-portal` does not call it at all (checked, with
a control). The full record is read through `GET /organisation/get/:uuid`, which
is behind the gate.

**D-4 — auto-recharge fired three times in nine minutes — WITHDRAWN from this
delivery, 28 September.** The only thing stopping a second run was a boolean
inside one process. This lane built a database-backed claim for it — one row
per company per crossing window, taken with an INSERT against a unique index
before any money moves, the same key handed to Stripe. But another lane
independently rewrote `CronController.js`'s `autoRechargeLowBalanceHandler()`
with its own `GET_LOCK`-based single-runner fix for the identical bug, and
that rewrite is what is actually running. Layering this lane's claim on top of
it would be redundant at best and confusing at worst, and deciding which
mechanism a shared cron handler keeps is an owner call, not something a route
re-anchor should make silently. **The patcher no longer touches
`CronController.js` at all** — see "D0 redo" below for how this was found and
"D-4 withdrawn" for how it was pulled from the shipped scripts. The source and
its 9 unit tests remain, unused, at `src/helpers/autoRechargeIdempotency.ts`
and `src/controllers/CronController.ts` (`autoRechargeLowBalanceHandler`),
each marked withdrawn, in case the owner decides the mechanism is wanted after
all.

## Files

| File | What it is |
|---|---|
| `module/platformGate/` | the readable compiled module, installed at `dist/platformGate/` |
| `patch_platform_admin_gate.py` | the patcher. `--check` is the default and writes nothing. Two files: `routers/Admin/index.js`, `controllers/Admin/OrganisationController.js` |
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
| **D-PA2-13** (28 Sep, stronger-tier audit) PA-GAP-2's separate pool broke every company-scoped route: `companyOrganisation()`'s unqualified `companies` query resolved against `mcm_control`, not the main database - 403 SCOPE_UNRESOLVABLE for every admin, always | the query is qualified with `PLATFORM_GATE_MAIN_DB_NAME` (default `mycountrymobile_db`); `db.ts` probes it at boot and refuses to start on a wrong or missing schema, instead of failing at runtime | `tests/platformGate/integration.mysql.mainSchema.test.ts` - see "D-PA2-13" below |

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

## D0 redo (28 September) — against the runtime's new host

The runtime moved to **104.131.68.96** on 25 September (board row PA-HOST-1).
A fresh, read-only `rsync` of `/var/www/prod/default-api/dist` (`.env` and
`*.bak-*` excluded) on 28 September re-measured the three anchors:

```
6cd81220a820d4ffa829b6c7dea07902  routers/Admin/index.js                        (was 6f09ce08…, 4014 -> 4538 bytes)
95d5c6b1e4f6147aaf5317a385452097  controllers/Admin/OrganisationController.js   (unchanged)
8100946c7e32478653093f0a78f4c212  controllers/CronController.js                 (was 1b62a0ce…, 149380 -> 151394 bytes)
```

`EXPECTED_MD5` in `patch_platform_admin_gate.py` re-pinned to these.
`docs/ADMIN-ROUTE-PERMISSIONS.md` has the full account of what three lanes
changed since 24 September; short version: **11 new routes**, all keyed with
existing catalogue keys (5 `/company-ops/*`, 5 `/number-purchase/*`, one
`/did/add` that existed, commented out, and is now live) — **160** live
routes total, all 160 in the registry, vendored authz `HASH` unchanged.

**Blocking finding, not fixed here.** `CronController.js`'s
`autoRechargeLowBalanceHandler()` was independently rewritten by another lane
— a `GET_LOCK`-based single-runner design with its own Stripe idempotency key,
for the same double-charge bug D-4 (this lane's own fix) targets. D-4's two
anchors, `D4_CLAIM_ANCHOR` and `D4_STRIPE_ANCHOR`, now match **zero** times in
that file, not once — not moved, genuinely gone, superseded by different code.
`patch_platform_admin_gate.py --check` against the fresh copy:

```
ABORT: controllers/CronController.js - expected this anchor exactly once, found 0:
  '                        const payment_method_id = getCard === null || getCard === void 0 ? void 0 : getCard.pa'
```

Correct, fail-closed behaviour — and because this patcher validates all three
anchor files before writing any of them (D-PA2-2), this **one file's drift
blocks the whole apply**, including the router/D-1 portion that has nothing
to do with auto-recharge. Not routed around: inserting D-4's own DB-backed
claim into code that already has its own in-process interval check and its
own Stripe idempotency key is a real design decision (redundant-but-safe, or
actively confusing — arguable either way) that belongs to whoever owns
auto-recharge, not to this lane silently deciding it during a route re-anchor.

**What was proved anyway, against a proof-only copy of this script with the
CronController.js/D-4 edit removed** — at the time this was written, not yet
shipped; see "D-4 withdrawn from the shipped patcher" below for when the real
`patch_platform_admin_gate.py` in this bundle was brought in line with this
proof, later the same day — the router and D-1 portions, which is what
D0 is actually about:

- `--check`: both remaining anchors matched exactly once.
- `--apply`: `routers/Admin/index.js` → `d391140f7ceee8c807c7c8952269e8c5`;
  `controllers/Admin/OrganisationController.js` →
  `d07d6126d395a8058e98e030c0cae1c0` (identical to every prior D-1 apply,
  since that file is byte-identical to the 21 September pin).
- `node --check` clean on both patched files and every installed module file.
- Second `--apply`: `ALREADY APPLIED`, both files byte-identical, no new
  backup.
- The real `installPlatformGate()` — not a registry-only check — booted
  against a real throwaway MySQL 8 (`pa-test-gate3`, 215,
  `127.0.0.1:33630`, removed after) with `PLATFORM_GATE_DB_*` and
  `PLATFORM_GATE_MAIN_DB_NAME` set: **`BOOT OK: 160 routes, 0 problems`**.
  Controls: an invented route appended to the router → `BOOT REFUSED`, naming
  that exact route; every `PLATFORM_GATE_DB_*`/`PLATFORM_GATE_MAIN_DB_NAME`
  var unset → `BOOT REFUSED`, naming all six; a MySQL user with zero grants on
  `mcm_control` → refused at the MySQL handshake itself
  (`Access denied for user ... to database 'mcm_control'`), never a fallback.
- Rollback restored both files to the fresh 28 September originals, exactly
  by md5; module removed.
- Forced partial apply (`chattr +i` on `OrganisationController.js`): the
  first file (`index.js`) committed, the second untouched (permission
  denied), the module never installed (manifest recorded exactly that
  subset); `chattr -i` + rollback recovered the committed file and cleaned
  the orphaned staged file.
- `tests/against-patched-copy.js` against the patched proof copy: **7/8** —
  the one failure is exactly and only "`controllers/CronController.js` is not
  patched", which is the documented, deliberate exclusion, not a defect.
- `tests/atomicity.sh` was not run as the literal 14-check script (it
  hardcodes the 3-file shipped patcher's paths); the same properties —
  drift-aborts-cleanly, pristine-apply-succeeds, idempotent second apply,
  rollback, forced-partial-apply-and-recovery — were each reproduced by hand
  above, against the proof-only 2-file variant.
- Full unit + MySQL integration suite run against this session's code (see
  "D-PA2-13" above for the fixture rebuild and route-count updates this redo
  required in `liveShape.test.ts`, `liveRouter.test.ts`, `registry.test.ts`
  and `gate.test.ts`): **118/118**, `tsc --noEmit` **0 errors**.

Not deployed. The runtime host stayed read-only throughout — everything above
ran against a copy fetched by `rsync`, never against the live host.

## D-4 withdrawn from the shipped patcher (28 September, later the same day)

A stronger-tier audit at this same HEAD found that although the D0 redo above
correctly documented the `CronController.js` blocker, the *shipped*
`patch_platform_admin_gate.py`, `rollback-platform-admin-gate.sh` and this
README still targeted `CronController.js` — `EXPECTED_MD5`, the `EDITS` list,
the module install list and `STATIC_ANCHORED_FILES`/`STATIC_MODULE_PATHS` all
still named it. `--check` against the genuine dist correctly aborted, so
nothing unsafe could ship — but nothing deployable could ship either, and two
commit messages elsewhere had already claimed "D-4 withdrawn" when the shipped
scripts said otherwise. That gap is closed here: `patch_platform_admin_gate.py`
now only ever mentions two files, `EXPECTED_MD5` and `EDITS` carry no
`CronController.js` entry, the module install no longer includes
`helpers/autoRechargeIdempotency.js`, and `rollback-platform-admin-gate.sh`'s
static lists match. The compiled `module/helpers/autoRechargeIdempotency.js`
is removed from this bundle; the TypeScript source and its 9 unit tests remain
in `src/`, each marked withdrawn (see "The defect closed alongside, and the
one withdrawn" above).

Re-proved with the **shipped** scripts, against a fresh scratch copy of the
same genuine dist:

- `--check` against the fresh copy: both anchors matched exactly once; no
  `CronController.js` mention anywhere in the output.
- `--apply`: `routers/Admin/index.js` → `d391140f7ceee8c807c7c8952269e8c5`;
  `controllers/Admin/OrganisationController.js` →
  `d07d6126d395a8058e98e030c0cae1c0` — exact match to the proof-only variant's
  hashes above, now produced by the real shipped file.
- `node --check` clean on both patched files and every installed module file.
- Second `--apply`: `ALREADY APPLIED`, both files byte-identical, no second
  backup.
- Rollback restored both originals by md5 from the manifest exactly; module
  removed.
- Forced partial apply (`chattr +i` on one target): the other file committed,
  the second untouched, the module never installed, manifest recorded exactly
  that subset; `chattr -i` + rollback recovered the committed file, no
  orphaned staged file left behind.
- `installPlatformGate()` booted against a real throwaway MySQL 8 with
  `PLATFORM_GATE_DB_*`/`PLATFORM_GATE_MAIN_DB_NAME` set: `BOOT OK: 160 routes,
  0 problems`. Controls: an invented route refused; every env var unset
  refused, naming all six.
- `tests/atomicity.sh`'s fixture was rewritten for the two-file patcher (it
  previously drifted `CronController.js`; it now drifts
  `OrganisationController.js`, the new last target) and run against the
  shipped scripts.
- `delivery/platform-admin-gate/tests/against-patched-copy.js` (also rewritten
  to drop the `CronController.js` marker check) passes in full against the
  patched copy.
- All unit and MySQL integration suites, `tsc --noEmit` clean.

Not deployed. Nothing on any host was touched to make this fix; it is a
delivery-scripts-only change, proved against a scratch copy of the dist read
on 28 September.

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
Sequelize connection. This requires six new `.env` entries:

| Variable | Example | Purpose |
|---|---|---|
| `PLATFORM_GATE_DB_HOST` | `10.0.0.5` | mcm_control host |
| `PLATFORM_GATE_DB_PORT` | `3306` | mcm_control port |
| `PLATFORM_GATE_DB_USER` | `platform_api` | scoped user with append-only grants |
| `PLATFORM_GATE_DB_PASSWORD` | (secret) | password for that user |
| `PLATFORM_GATE_DB_NAME` | `mcm_control` | database name |
| `PLATFORM_GATE_MAIN_DB_NAME` | `mycountrymobile_db` | main database name - see D-PA2-13 below |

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
   SELECT+INSERT on admin_action_audit (UPDATE/DELETE revoked), appropriate
   read-write grants on identity/grant/approval/impersonation tables, and
   SELECT on the one main-database table the gate reads (`companies` - see
   D-PA2-13 below).

2. Set the six `PLATFORM_GATE_DB_*` / `PLATFORM_GATE_MAIN_DB_NAME` environment
   variables in `.env`.

3. Set `ADMIN_JWT_SECRET` to a key that is **not** `JWT_SECRET`.

4. Seed `mcm_control` and at least one `platform_owner` grant. **Without this,
   every admin call is refused**, which is why `ADMIN_LEGACY_TOKEN=on` exists:
   it lets the old customer-key tokens through during the deploy window, default
   off, and every use is logged and written to the audit table.

5. `deploy.sh --apply`, then `node --check`, then `deploy.sh --reload`.

6. `verify-live.sh`, and then compare the file's mtime to the process start
   time. A patch on disk is not a patch in the running process.

(No migration step: D-4, which needed `auto_recharge_attempts`, is withdrawn
from this delivery — see "The defect closed alongside, and the one withdrawn".)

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

## D-PA2-13 — the separate pool broke every company-scoped route, and the fix (28 September)

The 28 September stronger-tier audit found that PA-GAP-2's own fix introduced
a HIGH, deployment-blocking regression: `store.ts`'s `companyOrganisation()`
ran an **unqualified** `` SELECT website_uuid FROM `companies` `` query. Once
the gate stopped sharing default-api's Sequelize connection (whose default
schema is the tenant database) and opened its own pool against
`PLATFORM_GATE_DB_NAME` (`mcm_control` - no `companies` table there), that
query resolved against the wrong schema. Reproduced by the auditor through the
real gate: `platform_owner`, fully authorised, got **403 SCOPE_UNRESOLVABLE**
on any route whose target is a company (38 of 149 - `grep -c 'target: company'`).
`POST /company/list` (target `PLATFORM`, no company lookup) still answered
200, which is why the earlier suites did not catch it: none of them exercised
a company-scoped route through the gate's *own* pool against a database laid
out the way production actually is, two separate schemas.

**Fix.** `companies` is the only main-database table the gate reads (grepped:
`grep -rn 'FROM \`' src/platformGate/*.ts` outside `vendor/` - one hit). The
query is now qualified with a configurable schema name,
`store.mainSchemaName()`, reading `PLATFORM_GATE_MAIN_DB_NAME` (default
`mycountrymobile_db`). `db.ts`'s boot sequence probes it directly -
`` SELECT 1 FROM `<main>`.`companies` LIMIT 1 `` on the same pool - right
after the connection check, so a wrong or missing main schema is a **boot
refusal**, not a 403 that only shows up once real traffic hits a
company-scoped route. `mysql-gate-user.sql` grants the scoped user `SELECT`
on `mycountrymobile_db.companies`; it previously (wrongly) named
`mcm_control.companies`, a table that does not exist there.

**Reproduced and fixed, with a control:**

- The auditor's own case, replayed against a real two-schema MySQL 8
  (`mcm_control` with no `companies` table; `mycountrymobile_db` in a
  separate schema, with it), through the gate's real `db.ts` pool
  (`PLATFORM_GATE_DB_NAME=mcm_control`, `PLATFORM_GATE_MAIN_DB_NAME=mycountrymobile_db`):
  `platform_owner` on `POST /ai/active-agents-list` (target `company(...)`)
  → **200**. Control, the same wiring on `POST /company/list` (target
  `PLATFORM`) → **200**, as before.
- With the fix reverted (unqualified query) against the identical fixture:
  the same call → **403 SCOPE_UNRESOLVABLE**, confirming the test actually
  discriminates and is not a fixture that agrees with itself by construction
  (the failure mode A-03 named in the 22 September audit).
- Boot-refusal control: `PLATFORM_GATE_MAIN_DB_NAME` pointed at a schema with
  no `companies` table (either an empty schema or `mcm_control` itself) →
  `initPlatformGateDb()` **throws and the service never starts** - not a
  runtime 403 on the first request.
- `PLATFORM_GATE_MAIN_DB_NAME` unset → boot refused alongside the other five
  `PLATFORM_GATE_DB_*` vars, naming all six.

See `tests/platformGate/integration.mysql.mainSchema.test.ts`.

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
