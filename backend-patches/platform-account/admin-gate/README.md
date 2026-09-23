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
the file has drifted from the bytes measured on 21 September, the patcher aborts
and writes nothing.

## What it does

One function goes in front of all 130 `/api/admin` routes. It:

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
   `platform-api/packages/authz` (recorded hash
   `9c976750f610a983295ee5f5a4c74715ae369e28a34c234535b5a9fb3641e679`) —
   whether this administrator may do this. The vendored folder mirrors upstream
   exactly, `src/` plus `HASH` plus `hash.js`, so `node
   module/platformGate/vendor/hash.js` re-computes it here and must print the
   contents of `HASH` beside it.
5. Handles the sensitive keys: a stale re-authentication is refused, and a
   two-person key with no second approver answers **202 pending**, not 200 done.
   One route does this today — see below.
6. Writes an `admin_action_audit` row for **every** outcome, refusals included,
   chained with SHA-256 so an edit to the log is detectable.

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

## The order to deploy in, when the owner approves

1. Set `ADMIN_JWT_SECRET` to a key that is **not** `JWT_SECRET`.
2. Run the migration that creates `auto_recharge_attempts`.
3. Seed `mcm_control` and at least one `platform_owner` grant. **Without this,
   every admin call is refused**, which is why `ADMIN_LEGACY_TOKEN=on` exists:
   it lets the old customer-key tokens through during the deploy window, default
   off, and every use is logged and written to the audit table.
4. `deploy.sh --apply`, then `node --check`, then `deploy.sh --reload`.
5. `verify-live.sh`, and then compare the file's mtime to the process start
   time. A patch on disk is not a patch in the running process.

Rollback is `rollback-platform-admin-gate.sh` followed by a reload.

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
