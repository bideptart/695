# audit-write-failclosed — CA-Q16 fix / CA-B3

Board rows: CA-Q16 (the defect), CA-B1 (the reference pattern), CA-B3 (this
package). Contract precedent: `docs/INCALL-AUDIT-CONTRACT-2026-09-24.md` §3–§4
(the narrower, in-call-only version of this same idea).

## The defect (CA-Q16)

`services/AuditLogService.js`'s `record()` wraps its insert in try/catch, logs
`[AUDIT] failed to record <action> for company <uuid>: <message>` to stderr,
and **returns null**. Every caller proceeds as if the row was written. 41
`recordings.play` rows were silently lost this way on 22 Sep (entity_uuid too
long) over ~6 hours, found by accident on 24 Sep. The trigger is closed; the
mechanism — any DB error losing rows the same way, forever, silently — was not.

## The fix

Behind `AUDIT_WRITE_FAILCLOSED` (ships unset = report, matching every other
switch in RC2 §4):

- **report mode** (default): `record()` behaves exactly as before — logs
  `[AUDIT] failed …`, returns `null` — and additionally logs one structured
  JSON line: `audit-write: report mode, would have refused {action,
  company_uuid, entity_type, entity_uuid_len, error_code, error_message}`.
- **enforce mode** (`AUDIT_WRITE_FAILCLOSED=enforce`): `record()` throws
  `AuditWriteFailed` (`name:"AuditWriteFailed"`, `code:"audit-unavailable"`,
  `.details` carrying the same JSON payload) instead of returning null.
- A new `AuditLogService.recordOrRefuse(actor, event, res)` is the ONE place
  that converts that throw into an HTTP response: on an enforce-mode refusal
  it sends `503 {message:"audit unavailable", code:"audit-unavailable"}`
  itself (guarded by `res.headersSent`) and resolves `undefined` — the caller
  must treat that as "stop, a response is already sent."
- A **coverage manifest** (`services/auditWriteCoverage.js`, installed by this
  package) is read once at module load. If `AUDIT_WRITE_FAILCLOSED=enforce` is
  requested but the manifest lists any AWAITED call site as uncovered, the
  service logs one line — `audit-write: enforce requested but N awaited sites
  uncovered - staying in report mode` — and stays in report mode regardless of
  the env var. Today the manifest reports 0 uncovered (every awaited site is
  either wrapped in `recordOrRefuse` by this package or was already
  self-protecting — see the table below), so enforce works when requested.

## The call-site inventory — the boundary of the guarantee

Every call of `AuditLogService.record()` / `deps.record()` / `service.record()`
in the live default-api dist, found by `ssh mcm-api-new grep -rn
"\.record(" /var/www/prod/default-api/dist --include=*.js` (24 Sep 2026,
re-verified against a full read-only `tar` pull of the same tree the same
session) cross-checked against the stale 21–22 Sep fixture trees under
`backend-patches/*/live-bytes*` and `backend-patches/live-bytes-181/`.

**13 call sites total. 8 awaited, 5 fire-and-forget.**

### Awaited (8) — an enforce-mode throw reaches an `await`/`yield` in the caller

| # | file:line | function | before this package | after this package |
|---|---|---|---|---|
| 1 | `controllers/CompanyApplyScopeController.js:440` | `run()`'s `apply` handler | unguarded `yield record(...)` inside an Express handler — a throw would reject the handler's promise with nothing to catch it (no `express-async-errors`, no wrapper found anywhere in this service; confirmed `grep -rln "express-async-errors\|asyncHandler\|catchAsync\|wrapAsync"` = 0 hits) | `yield recordOrRefuse(..., res)` + `if (mcmAuditResult === undefined) return;` — 503 on enforce refusal, byte-identical outcome in report mode |
| 2 | `controllers/CompanyApplyScopeController.js:585` | `undo()` handler | same shape as #1 | same fix as #1 |
| 3 | `controllers/IncallAuditController.js:77` | `recordIncallAudit` (CA-B1's own route) | unguarded `await record(...)`, same shape as #1 | `await recordOrRefuse(..., res)` + early-return guard. **Report mode is byte-for-byte the same OUTCOME as today** (a null result still 500s "could not record the audit row" exactly as CA-B1 built it); only an operator who explicitly sets `AUDIT_WRITE_FAILCLOSED=enforce` sees the new 503 shape instead. Flagged for the Auditor: this edits a CA-B1-owned, already-deployed, already-CONFIRMED file |
| 4 | `controllers/DID/DidController.js:291` | `noteLockedCallerIdChange` | `yield record(...)` inside its OWN `try { … } catch (policyError) { console.error(...) }` (lines 279–308) — already never propagates | **not edited.** The pre-existing catch absorbs the enforce-mode throw exactly as it absorbs a DB error today; the write proceeds either way (this file's own "Never throws" doctrine, stated in its docstring, predates this package) |
| 5 | `services/governedWriteGuard.js:99` | `noteGovernedOverwrite` | `await deps.record(...)` inside its own try/catch (`catch (error) { warnWith(deps, "…the write went ahead.", error); }`) | not edited, same reasoning as #4 |
| 6 | `services/governedWriteGuard.js:244` | `noteRoutingRewrite` | same shape as #5 | not edited |
| 7 | `services/governedFieldGuard.js:221` | `recordGovernedField` | same shape as #5 | not edited |
| 8 | `lib/c12/auditSeam.js:55` | `recordC12` | `await record(actor, event)` inside its own try/catch (`catch (error) { console.error(...); }`) | not edited |

`deps.record`/`service.record` in #5–#8 are `AuditLogService.default.record`,
confirmed by tracing the DI wiring: `services/DeletedUserService.js:49`,
`controllers/DID/DidwwController.js:38`, `controllers/DID/DidwwControllerOwn.js:41`,
`controllers/UserController.js:65,75` all set `record: AuditLogService_1.default.record`
before calling into `governedWriteGuard`/`governedFieldGuard`.

**3 of 8 awaited sites needed a fix (now covered via `recordOrRefuse`). The
other 5 were already safe** — an enforce-mode throw is caught by a pre-existing
try/catch that was already written to survive a DB failure, so behaviour for
those 5 is unchanged by this package in either mode (still fails open, by that
file's own design, not this one's).

### Fire-and-forget (5) — never awaited; an enforce-mode throw becomes an unhandled rejection unless caught locally

| # | file:line | how it's called | before this package | after this package |
|---|---|---|---|---|
| 9 | `middlewares/AuditTrail.js:174` (inside the IIFE opened at :169) | `void (() => __awaiter(...))()` inside `res.on("finish", ...)` — **the response is already gone** by the time this runs, so it can never become a 503; the whole point of `void` here was "don't make the response wait" | `void` → `.catch((error) => console.warn(... unawaited:true ...))`. Cannot refuse (nothing left to refuse); alerts instead |
| 10 | `services/inviteRevoke.js:176` inside `recordRevoke`, called at `:219` | `void (0, exports.recordRevoke)(req, auth, result);` — the file's own comment: "deliberately not awaited into the reply: an audit table that is slow must not make revoke look broken" | same `void` → `.catch(...)` treatment at the call site (`:219`), `recordRevoke`'s own body untouched |
| 11 | `middlewares/AiRecapScopeGuard.js:49` inside `recordRefusal` | `service.record({...});` — return value discarded, called from inside a `.then()`/`.catch()` callback, wrapped in a **synchronous-only** try/catch that cannot see an async rejection | `.catch(function (error) { console.warn(...unawaited:true...); })` chained onto the call |
| 12 | `middlewares/RecordingScopeGuard.js:29` inside `recordRefusal` | same shape as #11 | same fix as #11 |
| 13 | `middlewares/VoicemailScopeGuard.js:40` inside `recordRefusal` | same shape as #11 | same fix as #11 |

**All 5 fire-and-forget sites needed the same fix: `void`/bare-call → `.catch()`
that logs `unawaited:true` and nothing else.** None of them can be converted to
a 503 — by the time each one fires, either the HTTP response is already sent
(#9), or the caller has explicitly chosen not to wait (#10), or the call is
several layers inside a best-effort refusal-logging helper with no `res` in
scope at all (#11–#13). This is a hard limit of the pattern, not an oversight:
**fire-and-forget callers cannot be refused, only alerted.**

### The split, stated both directions

- **Fails closed** where the caller awaits `record()` inside an Express
  handler with nothing already catching it: 3 of 13 sites (#1–#3), now via
  `recordOrRefuse`.
- **Alert-only** (`unawaited:true`) where the caller never awaits it at all: 5
  of 13 sites (#9–#13). These sites keep working exactly as before in every
  respect except that an enforce-mode failure now produces one warn line
  instead of a silent crash risk (see the process-crash finding below).
- **Unaffected, by pre-existing design**: 5 of 13 sites (#4–#8) already
  swallow the error locally and let the write proceed, independent of report
  or enforce mode. This package did not change that; a caller wanting these
  five to actually refuse would need its OWN change, out of this package's
  scope (CA-Q16 is about silent loss, not about making every locked-field
  audit note fail-closed).

8 awaited of 13 total is a majority, so the STOP condition in the brief ("if
most are unawaited, stop and report before building the enforce path") does
not apply — reported here anyway, per instruction, before the rest of the
build.

## Why the fire-and-forget catch is not optional

`ssh mcm-api-new node -v` → **v22.23.2**. Node 22's default behaviour for an
unhandled promise rejection is to **crash the process** (not just warn).
`grep -rln "process.on(.unhandledRejection\|process.on(.uncaughtException" dist`
on 181 → **0 hits**; nothing catches this at the top level. `pm2 describe
default-api` on 181 showed **239 restarts** at the time this was measured — the
process already restarts often, and a naive enforce-mode implementation that
let any of the 5 fire-and-forget sites reject unhandled would have turned
*every single audit write failure* into a full API outage for every company on
the platform, the first time it happened — a worse failure than the one CA-Q16
reports. This is the reason the coordinator's requirement to prove wrapper
coverage by measurement, not just by reading the code, mattered: reading
`middlewares/AiRecapScopeGuard.js`'s `recordRefusal` in isolation looks
harmless (it's wrapped in a try/catch), and only tracing the actual await/void
boundary shows that try/catch is synchronous-only and cannot see the promise
rejection at all.

## Coverage guard — proven, not asserted

`services/auditWriteCoverage.js` lists the 8 awaited sites above, each marked
`covered: true` with how (`recordOrRefuse` for #1–#3, `"own try/catch"` for
#4–#8). `AuditLogService.js` computes `MCM_AUDIT_WRITE_ENFORCE` once at module
load: `AUDIT_WRITE_FAILCLOSED === "enforce" && UNCOVERED_COUNT === 0`. If the
manifest file cannot be required at all, `UNCOVERED_COUNT` defaults to
`Infinity` (fail safe, not fail enforce). Tests (`coverage-uncovered-guard`
scenario) drive this with a fixture manifest reporting one uncovered site and
confirm: (a) the module-load line is printed, (b) `record()` still returns
`null` under a forced failure even with `AUDIT_WRITE_FAILCLOSED=enforce` set.

## Files installed / edited (dist patcher shape, matching CA-B1's `incall-audit`)

`patch_audit_write_failclosed.py` — default mode `--check` (read-only),
`--apply` (two-phase: verify every file first, then write; per-file `.bak-`
backup written before each edit; `node --check` on every touched file, restore
on failure), `--rollback` / `--rollback --apply` (md5-verifies each backup
against `EXPECTED_PRE` before trusting it; refuses a backup it did not write).
Idempotent, guarded throughout by marker `MCM_AUDIT_WRITE_FAILCLOSED_V1`.

| file | md5 pinned 24 Sep 2026 (`ssh mcm-api-new`, cat+md5sum only, re-verified twice) | what changes |
|---|---|---|
| `services/AuditLogService.js` | `e0afc3c47e04da35de1d0fb1630e51fc` | `record()`'s catch branches on report/enforce; new `AuditWriteFailed` class; new `recordOrRefuse()`; module-load coverage guard |
| `controllers/CompanyApplyScopeController.js` | `81a0a0ab0188f3605bb3d606e36633b1` | both awaited sites → `recordOrRefuse` + guard |
| `controllers/IncallAuditController.js` | `af3a215a7f26b7c71702ec748d95fc27` | same, CA-B1's route |
| `middlewares/AuditTrail.js` | `8decce9835a2196d81dc320828b7248c` | `void` → `.catch()` |
| `services/inviteRevoke.js` | `d02136e8f18a2b284b5c1a1965fa2dde` | `void` → `.catch()` |
| `middlewares/AiRecapScopeGuard.js` | `8360bc764f24aa167ce7f20ba8c7a79e` | bare call → `.catch()` |
| `middlewares/RecordingScopeGuard.js` | `fe44fac913bde7ed98a3226cab577a48` | bare call → `.catch()` |
| `middlewares/VoicemailScopeGuard.js` | `ecf3d6da7fbb2d22e6adca5451ef2f0d` | bare call → `.catch()` |
| `services/auditWriteCoverage.js` | — (new file, installed) | the coverage manifest |

Read-only pristine copies of all 8 pre-image files (byte-identical to the
md5s above) are committed at `tests/fixtures/pristine/`, so this package's own
tests, and any later re-run of `scripts/prove-deploy-chains.sh`, do not depend
on SSH access to 181.

## Tests

`tests/audit-write-failclosed.test.cjs` drives the REAL patched
`AuditLogService.js` (via the real patcher, applied to a fresh copy of the
pristine bytes each time) against a stubbed Sequelize model whose `create()`
can be made to reject. Each of 8 scenarios runs in its own child process
(`tests/scenario-runner.cjs <name>`), because the report/enforce switch and the
coverage guard are both computed ONCE at module load from `process.env` — a
shared process with require-cache tricks would not exercise that honestly.

29 checks, 0 failures:
- `report-fail` (10 checks) — model rejects, switch unset → `record()` returns
  `null`, `[AUDIT] failed` present, the structured warn line present with the
  right shape (`action`, `company_uuid`, `entity_type`, `entity_uuid_len`,
  `error_code`, `error_message` ≤200 chars), no `unawaited` flag.
- `enforce-throw` (5 checks) — model rejects, `enforce` set, coverage clean →
  `record()` rejects with `AuditWriteFailed`, `code:"audit-unavailable"`,
  `instanceof` the exported class, `.details.action` carried through.
- `recordOrRefuse-enforce-503` (3 checks) — same failure, through the wrapper
  with a fake `res` → resolves `undefined`, `res.status(503)` called once with
  the exact body.
- `recordOrRefuse-report-passthrough` (2 checks) — report mode through the
  wrapper → `null`, `res` untouched.
- `fire-and-forget-no-crash` (2 checks) — enforce mode, the exact
  `record(...).catch(...)` pattern every patched fire-and-forget site now
  uses, with a `process.on("unhandledRejection", …)` listener attached → no
  unhandled rejection fires, the `unawaited:true` warn line does.
- `success-path-unchanged` (2 checks) — model resolves → `{audit_id}`, no warn
  line at all.
- `coverage-uncovered-guard` (2 checks) — enforce requested, an uncovered
  fixture manifest swapped in → module-load line printed, `record()` still
  returns `null` (enforce did NOT take effect).
- `control-unpatched` (3 checks) — the SAME enforce-mode request driven
  against the pristine (unpatched) file: `record()` still returns `null` and
  does not throw, `recordOrRefuse` does not exist, `AuditWriteFailed` is not
  exported. This is the control: it shows the new behaviour is absent without
  the patch and present with it, rather than asserting a tautology.

Registered in `scripts/test-core-regressions.mjs`; `npm run test:core` runs it
as part of the core gate (exit 0, 29/29, alongside the rest of the suite).

## Deploy chain proof

`scripts/prove-deploy-chains.sh` gained a **dedicated, self-contained**
section (`1a2`), seeded directly from this package's own committed pristine
fixtures rather than chained onto the shared default-api replica (`$D`).

**Why not chained onto `$D`:** that shared replica has a pre-existing,
unresolved ordering ambiguity this package did not create and does not fix —
`e06 audit-record-rejections` (already in the ladder) and `audit-outcome/files`
(Step 0.2, marked `not_exercised` in `docs/deploy-order.json` because it needs
a live DB) both pin the SAME pre-image (`3fec0fc696f721ec319a2ce3bcb9ed72`) for
`middlewares/AuditTrail.js`. CA-B1's own default-api incall-audit hop — which
this package's `AuditLogService.js` edits build on top of — was never added to
this script either (board row CA-B1: that half was "confirmed against
live-read bytes… tested directly", not through this ladder). Flagged for the
Auditor rather than silently resolved under this package's scope.

The dedicated section: `--check` (confirms nothing written), `--apply` (exit
0, the pinned file moves), idempotent re-apply (`ALREADY APPLIED`), `node
--check` on all 9 files, `--rollback --apply` (exit 0, restores the exact
pinned pre-image, removes the installed coverage manifest). 18 checks, all
PASS, inside a full run that finishes **771 passed, 0 failed, exit 0**.

`docs/deploy-order.json` was **NOT** touched: its own test
(`tests/deploy-order-matches-rc2-test.cjs`) strictly requires every entry's
`rc2_step` to point at a real RC2 section-3 heading and `rc2_names` to appear
verbatim in that step's text. Neither CA-B1's incall-audit nor this package
exists in RC2 (dated 21 Sep; both are 24 Sep additions) — fabricating a step
reference would either fail that test or misrepresent what RC2 says. RC2 **§4
Enforcement Switches** is the sanctioned place for a 24-Sep addition (see the
`INCALL_AUDIT_FAILCLOSED` row already there, added the same way); this
package's `AUDIT_WRITE_FAILCLOSED` row was added immediately after it.

## Module-load gate

Run against a full, freshly-pulled (24 Sep), 1060-file mirror of the live
default-api dist with this package applied (`ssh mcm-api-new tar -C
/var/www/prod/default-api -czf - dist`, read-only):

```
node scripts/module-load-gate.cjs <mirror> --service default-api
```
→ exit 0, **142 passed, 0 failed** — all 140 real modules the service loads at
start-up, including all 9 files this package touches/installs, load without
throwing.

```
node scripts/module-load-gate.cjs <mirror> --service default-api --control
```
→ exit 0, **"CONTROL PASSED"** — a planted temporal-dead-zone fault in an
unrelated router is caught (`node --check` on the same planted file exits 0,
confirming the gate catches what `node --check` cannot).

## Nothing was deployed

181 was read-only throughout this session: every interaction was `cat`,
`md5sum`, or a single read-only `tar -czf -` pull, confirmed with
`find /var/www/prod/default-api/dist -newermt "<session start>"` = 0 files
afterward (positive control: the same search against an older timestamp
returns 197 files, proving the search itself works).
