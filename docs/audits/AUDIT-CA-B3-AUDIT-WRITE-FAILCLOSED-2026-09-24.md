# Audit — CA-B3 (CA-Q16 fix): `AuditLogService.record()` stops failing silently

**Addendum below — CA-B5 fix, re-audited 24 Sep 2026, verdict CONFIRMED-fixed.**

Auditor session, 24 September 2026. Built nothing. Retested `backend-patches/default-api/audit-write-failclosed/`
(TESTED at `2bdb22c0` on `build/c1-guard-esl-recut-20260923-v2`) from a fresh
clone, against a fresh, independent read-only pull from 104.194.8.181
(`ssh mcm-api-new`, `cat`/`md5sum`/`grep`/`node -v` only — nothing written
there this session). Board rows CA-Q16, CA-B1, CA-B3 read; the package
README's call-site table treated as the spec of the guarantee, per instruction.

**Headline: CONFIRMED, with the qualification the coordinator asked to be
made explicit — CA-Q16 is NOT closed by this package.** Of the 13 live
`record()` call sites, only 3 refuse under enforce. 5 proceed but alert. 5
proceed silently, completely unaffected by this package, exactly as CA-Q16
described them before this work started. One real gap was found in the
patcher's rollback contract (detail in item e) and filed as a new OPEN board
row; it does not change the verdict on the CA-Q16 fix itself, since the
package never claimed to have it.

**Note on scope drift:** none. I did not edit any source file, patch, or
config. The only writes this session are this report and the two board
edits described at the end (the CA-B3 cell and one new OPEN row for the
rollback gap), both inside my permitted lane.

---

## (m) — the coordinator's mid-task addition: the split as numbers, not a sentence

Checked `backend-patches/default-api/audit-write-failclosed/README.md` and
`docs/RELEASE-CANDIDATE-RC2-2026-09-21.md` §4 directly, not from memory of
the board.

- README, "The split, stated both directions" (lines 96–115): states **3 of
  13** fail closed, **5 of 13** alert-only, **5 of 13** unaffected —
  explicitly as a fraction of 13, three times.
- RC2 §4's `AUDIT_WRITE_FAILCLOSED` row (`docs/RELEASE-CANDIDATE-RC2-2026-09-21.md:840`)
  carries the same three numbers in the same sentence, naming the actual
  sites in each bucket.
- `docs/PROGRAM-BOARD.md` row **CA-B3** (line 836) also states 3 / 5 / 5 by
  file and reason.
- Searched both documents for an unqualified claim (`grep -n "fail closed\|fail-closed\|now fails closed"`
  in the README): the only hit is the phrase "…a CA-Q16 regression (CA-Q16 is
  about silent loss, not about making every locked-field audit note
  **fail-closed**)" — itself a qualification, not a claim. **No sentence in
  either document says "audit writes now fail closed" without the 3/5/5
  qualification next to it. Nothing to quote as a REFUTED item here.**

**`middlewares/AuditTrail.js:174` is fire-and-forget by construction, its
own line, as asked:** read live on 181 this session — the call sits inside
`res.on("finish", () => { … })` (confirmed at line 121 of the live file).
`res`'s `"finish"` event fires only after the HTTP response has been fully
sent to the client. By the time this code runs there is no request left to
refuse — not a design choice this package made, a structural fact about
where the call lives. This is the general C9 outcome-audit path (every
audited action, not just the six in-call verbs CA-B1 covers), and it can
only ever alert, never refuse, under any switch setting.

---

## (a) The inventory is the guarantee — independently reconciled

`ssh mcm-api-new grep -rn "\.record(" /var/www/prod/default-api/dist --include=*.js`
(24 Sep, this session) plus a second pass for the one call site that is not
spelled with a literal `.record(` (`lib/c12/auditSeam.js:55`, `await
record(actor, event)` through a resolved local variable) and a trace of
every file that `require`s `services/AuditLogService` at all, to catch an
aliased import the first grep might miss (control: `AuditLogController.js`
and `UserController.js`/`DeletedUserService.js` all require it but never
call `.record()` directly — confirmed by absence in the first grep, not
assumed).

Two hits were **not** AuditLogService: `services/alerts/QueueAlertService.js:284,325`
call `QueueAlertEventRepository.record(...)`, a different repository/table
(confirmed by its own `require("../../repositories/QueueAlertEventRepository")`).
Excluded correctly.

**Result: 13 for 13, reconciled by file:line against the README's table.
No missed site.** I independently classified each of the 13 from the live
file content, before comparing to the README's own classification, and it
matched sites-for-site:

- **Awaited, unguarded (3):** `CompanyApplyScopeController.js:440` and `:585`
  sit after their function's own `try{…}catch{…return res.status(500)…}`
  block closes — the `record()` call is outside it, confirmed by reading the
  surrounding 30 lines. `IncallAuditController.js:77` — read the whole
  function top to bottom, no try/catch anywhere in it. Also confirmed
  independently: `grep -rln "express-async-errors\|asyncHandler\|catchAsync\|wrapAsync" dist`
  = 0, so a throw here has nothing else to catch it either.
- **Awaited, already inside a swallowing try/catch (5):** `DidController.js:291`,
  `governedWriteGuard.js:99` and `:244`, `governedFieldGuard.js:221`,
  `auditSeam.js:55` — read each function; all five wrap the call in their
  own `try{…}catch(error){ warn/console.error(...); return false/undefined; }`,
  matching the README's "never throws, the write went ahead" description.
- **Fire-and-forget (5):** `AuditTrail.js:174` (inside `res.on("finish")`,
  see above), `inviteRevoke.js:176` (`recordRevoke`, called `void`'d at
  `:219` — the file's own comment says "deliberately not awaited"),
  `AiRecapScopeGuard.js:49`, `RecordingScopeGuard.js:29`,
  `VoicemailScopeGuard.js:40` — all three guard files call `service.record(...)`
  bare inside a **synchronous** try/catch (no `await`), which structurally
  cannot see an async rejection. Confirmed by reading each.

**Verdict: CONFIRMED.**

---

## (b) Driving the REAL patched modules, with controls

Pulled the 8 target files fresh this session (`cat` over SSH, not reused
from the repo) into `.../audit-b3-work/live-pull-b3/dist`. Their md5s match
the README's `EXPECTED_PRE` exactly (see item h) and are byte-identical to
the package's own committed `tests/fixtures/pristine/*` (`diff -rq` = no
differences) — so the committed fixtures are provably not stale.

Ran the package's own `tests/audit-write-failclosed.test.cjs` myself
(not trusted from the README): **29/29, 0 failed**, against the REAL patched
file the REAL patcher produces from the pristine bytes. It already covers
report-fail, enforce-throw, `recordOrRefuse` 503/passthrough,
fire-and-forget-no-unhandled-rejection (with its own `process.on("unhandledRejection")`
listener), success-path-unchanged, the coverage guard, and a control run
against the **unpatched** file (proves the behaviour is patch-dependent, not
tautological).

That test drives `recordOrRefuse` directly with a mock `res` object, not a
running server, so I additionally built my own, independent end-to-end
check the task asked for explicitly: a **real Node `http.Server`**
(genuine `http.ServerResponse`, so `.headersSent` is the real property, not
a mock) with the REAL patched `controllers/IncallAuditController.js`
(exported `recordIncallAudit`) mounted as its handler, driven by a real
`fetch()` HTTP client over `127.0.0.1`. Only the database boundary
(sequelize/uuid/model — the package's own committable stubs, reused because
they are infrastructure, not part of the guarantee under test) and a
`helpers/responseHelper` stub I wrote myself from the real `sendError`/
`sendSuccess` semantics I read on 181 (to avoid needing winston's log
directory) were substituted. Four real HTTP round trips, one child process
per mode (the switch is read once at module load):

| mode | model | HTTP status | body |
|---|---|---|---|
| enforce | fails | **503** | `{"message":"audit unavailable","code":"audit-unavailable"}` |
| report | fails | **500** | `{"success":false,"message":"could not record the audit row"}` |
| enforce | succeeds | **200** | `{"success":true,"data":{"message":"recorded","audit_id":"fixture-uuid-0000"}}` |
| report | succeeds | **200** | same shape |

No `unhandledRejection` fired in any run. The report-mode-failure row is
the exact outcome `IncallAuditController.js` already produces today (a
falsy `result` → `sendError(..., 500)`) — confirmed byte-for-byte against
the pristine file's own `if (!result || !result.audit_id)` branch, unedited
by this package.

**Verdict: CONFIRMED.**

---

## (c) The runtime coverage guard — proven, not asserted

Independently checked that the shipped manifest (`install/services/auditWriteCoverage.js`)
lists the same 8 awaited sites, at the same file:line, that my own grep in
(a) found — computed before I compared the two lists, not after.

Then drove the guard myself with a manifest **I wrote**, not the vendor's
fixture: one awaited site marked `covered:false`. Against the real patched
`AuditLogService.js`, `AUDIT_WRITE_FAILCLOSED=enforce`, model forced to
fail:

- **My uncovered manifest:** module-load line
  `audit-write: enforce requested but 1 awaited sites uncovered - staying
  in report mode` printed; `record()` did **not** throw (returned null, i.e.
  stayed in report mode despite enforce being requested).
- **Control — the real, all-covered install manifest, same enforce
  request:** no such line; `record()` **threw** `AuditWriteFailed`,
  `code:"audit-unavailable"`.

**Verdict: CONFIRMED.**

---

## (d) Node 22 / unhandled-rejection claim

`ssh mcm-api-new node -v` → `v22.23.2` (matches the README exactly).
`grep -rln "process.on(.unhandledRejection\|process.on(.uncaughtException" /var/www/prod/default-api/dist`
→ **0 hits**. Control (same scope, a string known to be present):
`grep -rln "AuditLogService" dist` → **17 hits** — the grep itself works, so
the 0 is a real absence, not a broken search.

**Verdict: CONFIRMED.**

---

## (e) Patcher contract

All run against a replica built from my own fresh 181 pull, independent of
the repo's committed fixtures.

- **`--check`**: `WOULD EDIT`/`WOULD INSTALL` for all 8+1, exit 0, wrote
  nothing (`diff -rq` before/after = identical). CONFIRMED.
- **`--apply`**: exit 0. `services/AuditLogService.js` moved
  `e0afc3c47e04da35de1d0fb1630e51fc → f3c3b89195b661c5ef2e4c38813ae48f` —
  matches the task brief's stated transition exactly. CONFIRMED.
- **`node --check`** on all 8 edited files + the installed
  `auditWriteCoverage.js`: all 9 parse. CONFIRMED.
- **Idempotent re-apply**: second `--apply` prints `ALREADY APPLIED` for
  all 9, exit 0, no new backup files written, file bytes unchanged.
  CONFIRMED.
- **Rollback, byte-identical**: `--rollback` (report) then `--rollback --apply`
  restored all 8 files to md5s identical to the original live pull, removed
  the installed coverage file, exit 0 both times. CONFIRMED.
- **`git diff` scope**: commit `fe37a54c` (the actual build commit; `2bdb22c0`
  is only the board line) touches exactly: the new package directory under
  `backend-patches/default-api/audit-write-failclosed/` (README, patcher,
  install file, tests, fixtures — all new files), one added line in
  `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md` (the switch row), 67 added
  lines in `scripts/prove-deploy-chains.sh` (the dedicated `1a2` section),
  3 added lines in `scripts/test-core-regressions.mjs` (registering the new
  test). Nothing else. No repo file was edited in place; the 8 dist edits
  exist only as patcher output against a live/replica tree, never checked
  in as a source diff. CONFIRMED.
- **Foreign-edit-on-live refusal (CA-Q13 semantics): NOT IMPLEMENTED.**
  Reading `do_rollback()` in `patch_audit_write_failclosed.py`: it verifies
  the **backup** against `EXPECTED_PRE` (protects against a corrupted or
  substituted backup) and checks the **target still carries the marker**,
  but never re-checks the target's *current* md5 against what this
  patcher's own `--apply` would have produced. I proved this with a test:
  applied the patch to a replica, appended one line to the now-patched
  `AuditLogService.js` (simulating an unrelated hand-edit landing after this
  package's apply — CA-B4's family calls this the CA-Q13 case), then ran
  `--rollback --apply`. **It silently discarded the hand-edit and exited 0,
  with no warning that anything but this package's own change was being
  removed.** CA-B4's sibling packages (`switch/caller-id-policy` and the six
  files it transplanted the pattern to) do implement exactly this check —
  refuse unless the live file is the patcher's own output or `--accept-md5`
  is given. This package does not. The README never claims it does, so this
  is not a REFUTED claim — it is a real, previously undocumented gap in a
  package that otherwise closely mirrors CA-B1's/CA-B4's pattern. **Filed as
  a new OPEN board row** (below) rather than fixed, per the auditor's lane.

---

## (f) Gates, run myself, exits pasted

- `node backend-patches/default-api/audit-write-failclosed/tests/audit-write-failclosed.test.cjs` → **29 passed, 0 failed**, exit implied by `ALL PASS`.
- `npm run test:core` → **exit 0**, includes the same 29/29 plus the rest of the core suite (phone-panel-nonblocking 30/0, phone-wrapup-notes-route 9/0, phone-socket-control-confirmation 14/0, and 16 further node:test cases, all pass).
- `node scripts/module-load-gate.cjs <fresh 1060-file 181 mirror, patch applied> --service default-api` → **142 passed, 0 failed**, exit 0. The mirror was a full, fresh `tar -C /var/www/prod/default-api -czf - dist` pull this session (1060 files, matches the README's own count), with the CA-B3 patcher applied to it myself before the gate ran.
- Same mirror, `--control` → **CONTROL PASSED**, the planted `routers/IdentityRoute.js` temporal-dead-zone fault is caught (139/140, the one throw named explicitly) — proves the gate can fail, so its green means something.
- `bash scripts/prove-deploy-chains.sh <workdir>` → **771 passed, 0 failed, exit 0**. The dedicated `1a2. CA-Q16/CA-B3 audit-write-failclosed` section is present and ran (18 checks, all PASS), reproducing the exact same md5 transition (`e0afc3c47e04da35de1d0fb1630e51fc → f3c3b89195b661c5ef2e4c38813ae48f`) I got independently in (e).

**Verdict: CONFIRMED.**

---

## (g) The CA-B1 file — report mode is byte-identical to today

`diff` between the fresh live pull and the patched replica for
`controllers/IncallAuditController.js` is exactly 4 changed/added lines: the
`record` → `recordOrRefuse` call-site swap, the added `res` argument, and
one new `if (result === undefined) return;` guard. **Nothing before the
`record()` call is touched** — not the field extraction, not the
`ACTIONS`/`OUTCOMES`/`entity_uuid`/`company_uuid`/`refusal_code` checks that
produce the 400s, and `middlewares/InternalAuditAuth.js` (the source of the
401s per `docs/DEPLOY-LOG-STAGE2-2026-09-23.md:80`, which documents the live
`no bearer 401 / wrong bearer 401 / unexpected field 400 / valid 200 {audit_id}`
probe CA-B1 ran against the real deployed route) is not in this package's
8-file list at all, so it cannot have changed. I could not re-run that exact
live probe myself — 181 is strictly read-only for this session (`cat`/`md5sum`/`grep`/`node -v`
only, no HTTP calls sanctioned) — so the 401/401/400 legs are confirmed
**by code-scope, not by a second live HTTP probe**: the only lines this
package touches are strictly after the point in the function where those
three outcomes are decided.

The 200 `{audit_id}` leg **was** independently re-driven, in (b) above, over
a real HTTP round trip, in both report and enforce mode, model made to
succeed: identical `200 {"success":true,"data":{"message":"recorded","audit_id":...}}`
shape in both. Model made to fail, report mode: `500 {"success":false,"message":"could not record the audit row"}`
— the exact same branch and message the pristine file already had.

**Verdict: CONFIRMED** for the 200 leg (live HTTP re-drive) and the
"nothing upstream of `record()` changed" claim (diff scope). **NOT
PROVABLE this session** for a literal repeat of the live 401/401/400 probe
against 181 itself, because 181 was correctly kept read-only throughout —
flagged, not assumed.

---

## (h) 181 read-only — the 8 pinned files, unchanged

Fresh `cat`+`md5sum` of all 8 files, this session, independent of the repo's
committed fixtures:

```
81a0a0ab0188f3605bb3d606e36633b1  controllers/CompanyApplyScopeController.js
af3a215a7f26b7c71702ec748d95fc27  controllers/IncallAuditController.js
8360bc764f24aa167ce7f20ba8c7a79e  middlewares/AiRecapScopeGuard.js
8decce9835a2196d81dc320828b7248c  middlewares/AuditTrail.js
fe44fac913bde7ed98a3226cab577a48  middlewares/RecordingScopeGuard.js
ecf3d6da7fbb2d22e6adca5451ef2f0d  middlewares/VoicemailScopeGuard.js
e0afc3c47e04da35de1d0fb1630e51fc  services/AuditLogService.js
d02136e8f18a2b284b5c1a1965fa2dde  services/inviteRevoke.js
```

All 8 match the package's `EXPECTED_PRE` exactly. **Nothing was deployed.**
My own session touched 181 only with `cat`, `md5sum`, `grep`, `node -v`, and
one read-only `tar -czf -` pull, in line with the task's constraint.

**Verdict: CONFIRMED.**

---

## New defect filed (not fixed — auditor's lane)

**CA-B5 (new, OPEN):** `backend-patches/default-api/audit-write-failclosed/patch_audit_write_failclosed.py`'s
`--rollback` does not implement CA-Q13-style foreign-edit protection: it
verifies the backup against its own `EXPECTED_PRE` but never re-verifies
the *current* target file against what this patcher's own apply would have
produced before overwriting it. Demonstrated: apply, hand-edit the patched
file, `--rollback --apply` silently discards the hand-edit, exit 0, no
warning. CA-B4's sibling packages already carry this exact protection
(refuse unless live md5 is the patcher's own output or `--accept-md5`).
Fix should transplant that same check here before this package is ever
applied to production. Filed to the board below.

---

## Overall

| Item | Verdict |
|---|---|
| (a) inventory reconciliation | CONFIRMED |
| (b) real patched modules under report/enforce, HTTP round trip | CONFIRMED |
| (c) coverage guard | CONFIRMED |
| (d) Node 22 / unhandled-rejection | CONFIRMED |
| (e) check/apply/idempotent/rollback/node --check/git-diff scope | CONFIRMED |
| (e) foreign-edit-on-live refusal (CA-Q13 semantics) | NOT IMPLEMENTED (new defect, filed as CA-B5, not a false claim) |
| (f) test:core / module-load-gate (+control) / prove-deploy-chains | CONFIRMED |
| (g) CA-B1 file — 200 leg + upstream-untouched | CONFIRMED; 401/401/400 legs NOT PROVABLE this session (181 read-only by design) |
| (h) 181 read-only, 8 pins unchanged | CONFIRMED |
| (m) 3/5/5 split stated as numbers, AuditTrail fire-and-forget line | CONFIRMED |

**CA-B3 → CONFIRMED**, with the standing qualification carried into the
board cell below in the coordinator's own words: **CA-Q16 is not closed by
this package** — 5 of 13 sites still lose audit rows silently by pre-existing
design, unaffected by this work, and 5 more can only alert, never refuse.
Nothing deployed; 181 was read-only throughout this audit.

---

## Addendum — CA-B5 fix, re-audited 24 September 2026

**Scope: one commit only.** `8105d035` on `build/c1-guard-esl-recut-20260923-v2`
(`backend-patches/default-api/audit-write-failclosed/patch_audit_write_failclosed.py`
`do_rollback()`, plus a new `tests/test_rollback_contract.py`). Per the
coordinator's instruction, the rest of the CA-B3 audit above stands
unchanged on the original report; this addendum covers only the CA-B5
retest. Pulled with `git pull --rebase` onto the same fresh clone used for
the main audit — no new clone needed, no re-check of anything outside this
diff.

**Read the diff first.** `do_rollback()` now, per edited file: if the live
file's md5 already equals the pinned pre-image, prints `ALREADY ROLLED
BACK` and skips it (quiet, nothing written); else if the live file does not
carry `MCM_AUDIT_WRITE_FAILCLOSED_V1` and is not the backup, it is refused
as a foreign file; else the patcher recomputes, from the *backup's own
bytes* with this package's `EDITS` applied, the exact md5 its own `--apply`
would have produced, and refuses (exit 3, phase one, nothing touched) unless
the live file's current md5 either equals that computed value or is named
in a new `accept_md5_values()` set (every `--accept-md5 X` / `--accept-md5=X`
on the command line, collected — so two different overrides can be given in
one call, matching the multi-value shape CA-B4's `c10` sibling already
uses). The pre-existing tampered-backup check (backup md5 != `EXPECTED_PRE`)
runs first, unchanged. `--rollback` without `--apply` stays report-only,
unchanged.

### Retest, with controls — all against a fresh replica built from my own independently-pulled 181 bytes, not the repo's committed fixtures

| Check | Result |
|---|---|
| `--apply`, then hand-append a line to the now-patched `services/AuditLogService.js` (simulating an unrelated hotfix landing after this package's apply), then `--rollback --apply` | **Exit 3.** Refusal: `services/AuditLogService.js: live file is 217925a7…, not the f3c3b891… this patch produced from AuditLogService.js.bak-…. Something else changed it after --apply; rolling back would destroy that. Read it, then re-run with --accept-md5 217925a7… if understood.` **Names the live md5, exactly as specified.** Live file's md5 **and mtime** both confirmed unchanged before/after the refused attempt (compared numerically, not by eye) — nothing was written. |
| `--rollback --apply --accept-md5 217925a7…` (the live md5 from the refusal) | **Exit 0.** All 8 files rolled back, restored file's md5 (`e0afc3c47e0…`) compared byte-for-byte against the original 181 pull — **identical**. |
| A second `--rollback --apply` immediately after | **Exit 0**, `ALREADY ROLLED BACK … (live file is the backup). Nothing to do.` for all 8 files. md5 **and mtime** of the target file confirmed unchanged from before this second call — genuinely a no-op, not just a message that says so. |
| Tampered backup (append a line to the `.bak-` file itself, no foreign edit to the live file), `--rollback --apply` | **Exit 3**, unchanged pre-existing message shape: `backup … is md5 …, expected the pre-image …`. Confirms this check still runs, and still runs *before* the new CA-Q13 check (phase one, nothing touched). |
| Normal `--apply` → `--rollback --apply` with no foreign edit at all | **Exit 0**, all 8 files byte-identical to the original pull, installed `auditWriteCoverage.js` removed. No regression from the CA-B5 fix. |
| Extra control (not in the original ask, added for rigor): overwrite the live file with content carrying **no marker at all** (not this patch's output, not the backup) | **Exit 3**, the *other* branch fires: `services/AuditLogService.js does not carry MCM_AUDIT_WRITE_FAILCLOSED_V1 and is not the backup either (md5 …) - foreign file`. Confirms the two refusal paths (foreign-no-marker vs. CA-Q13-marker-but-wrong-content) are genuinely distinct code paths, not one message doing double duty. |
| `python3 -m py_compile patch_audit_write_failclosed.py` | Clean. |
| `python3 backend-patches/default-api/audit-write-failclosed/tests/test_rollback_contract.py` (new) | **11 passed, 0 failed.** |
| `node backend-patches/default-api/audit-write-failclosed/tests/audit-write-failclosed.test.cjs` | **29 passed, 0 failed** — unaffected by the rollback-only change, as expected. |
| `npm run test:core` | **Exit 0**, includes the 29/29 above. |
| `bash scripts/prove-deploy-chains.sh <fresh workdir>` | **771 passed, 0 failed, exit 0** — re-run in full after the fix, not assumed unaffected. |

**Verdict: CONFIRMED-fixed.** The gap CA-B5 described — rollback silently
discarding a foreign edit with exit 0 and no warning — no longer
reproduces. The fix refuses (exit 3), names the live md5, changes nothing
on a refusal (md5 and mtime both checked, not just message text), accepts
an explicit override, and a second rollback is a genuine no-op. No
regression found in the normal apply/rollback path, the tampered-backup
path, or any of the suites that were green before this commit.
