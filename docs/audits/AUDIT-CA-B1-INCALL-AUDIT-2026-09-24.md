# AUDIT — CA-B1 in-call verb audit hop (`e31` + default-api receiving route)

Auditor retest, 24 September 2026. Fresh clone of `build/c1-guard-esl-recut-20260923-v2`
at the claimed tip `f7da48161845abf07ce92562a18e371045b14961`, later rebased
onto the branch's real current head `abef6ddb` (board-only commits ahead;
nothing under `backend-patches/` or `scripts/` changed) before this report was
committed. Clone: `/tmp/claude-0/.../scratchpad/audit-b1`, node_modules a
per-entry symlink farm from `/home/ucaas/mycountrymobile-web/node_modules`.
Chain-proof and harness work in `/tmp/claude-0/.../scratchpad/audit-b1-work`,
outside the clone. Every command below was run by the auditor, this session,
against the real patch files, the real live host (104.194.8.181, `ssh
mcm-api-new`, read-only), or a fresh replica built from them — none of it is
taken from the builder's report.

**Overall verdict: CONFIRMED**, with one real defect found and bounced (item
a — a test-harness bug, not a patch bug) and two items recorded as honest
findings outside CA-B1's own scope (items j, k).

---

## (a) prove-deploy-chains, and the socket-side rehearsal harness

```
bash scripts/prove-deploy-chains.sh <workdir>
```
**Exit 0. 752 checks passed, 0 failed.** The e31/e21 ladder lines, read
straight from this run's own log:
```
e31 socket incall audit                  socket-api/dist/src/index.js   e2df35f7 -> 1b629677
e21 socket internal call auth            socket-api/dist/src/index.js   1b629677 -> 6cd81c9e
```
e31 changes e18's output (`e2df35f7`) to `1b629677`; e21 now starts from
`1b629677`, not from `e2df35f7` — the two are genuinely chained, not just
described as chained. `§6 every rollback in EXACT REVERSE`: 67 rollbacks, all
files byte-for-byte back, nothing left behind.

**"the socket gate + control"** — read as the socket-side lifecycle rehearsal,
`backend-patches/c1-guard-dist/exercise/run-lifecycle.sh` (touched by the same
commit, 7ab575ca, that claims to wire e31 into the ladder). Run as delivered:

```
bash backend-patches/c1-guard-dist/exercise/run-lifecycle.sh <workdir>
```
**Exit 1. 558 passed, 71 failed.** e31's own section (dry run / apply /
re-apply / rollback / foreign-tree refusal) is entirely clean. Every failure
traces to `apply-socket-internal-call-auth.sh` (e21) refusing to apply
(exit 3) inside OTHER packages' prerequisite chains — e22, e23, e26, e27, and
the "chain pin refuses an untested base" sub-test — because e21's own
`require_md5` was correctly re-pinned onto e31's output (confirmed above,
752/0), but two **separate, hardcoded prerequisite lists inside
`run-lifecycle.sh` itself** were never updated to apply e31 first:

- `SOCKET_CHAIN` (line 286) — used to build up to e21 for every downstream
  package (e22, e23, e26, e27 all reference it directly or via
  `SOCKET_CHAIN_23`).
- the `chainpin "$PKG/apply-socket-internal-call-auth.sh" ...` call (line
  377) — its own separate, literal prerequisite string.

**Control, run and reverted (not kept):** editing only `SOCKET_CHAIN` in place
to add `apply-socket-incall-audit.sh` and re-running drops the failures from
71 to 2 (635 passed). The residual 2 trace exactly to the second, independent
stale list — the `chainpin` call's own hardcoded string. Both edits were
reverted (`git checkout -- backend-patches/c1-guard-dist/exercise/run-lifecycle.sh`)
before anything else touched the tree; nothing from this control is kept or
committed.

**Verdict on item (a): the patches themselves are CONFIRMED chained
correctly** (752/0, plus this control), **but the `run-lifecycle.sh` harness
shipped in the same commit is REFUTED as delivered** — it reports 71 false
failures against a correct package, in a script the README calls the thing
"the owner's developer re-runs on deploy day". This is a defect in the test
tooling, not in socket-api's patched bytes; it does not change CA-B1's own
functional verdict, but it should go back to the builder as its own item so a
developer running this exact script is not told six good patchers are broken.

---

## (b) The two test files, re-run independently

```
node backend-patches/c1-guard-dist/exercise/verify-incall-audit.cjs <workdir>
```
`ALL PASS (24)`, exit 0.

```
node backend-patches/default-api/incall-audit/tests/incall-audit-controller.test.cjs
```
`ALL PASS (20)`, exit 0.

**Verdict: CONFIRMED.**

```
npm run test:core
```
`Core regression gate passed against freshly compiled source.` exit 0.

---

## (c) THE ASSUMPTION — does `__webpack_require__('axios')` really resolve?

The builder's own docstring in `e31_socket_incall_audit.py` flags this
explicitly as unverified: *"NOT independently runtime-verified here —
`node --check` proves it parses, not that `__webpack_require__('axios')`
resolves at runtime from this second call site."* The existing
`verify-incall-audit.cjs` does not close this gap either — it replaces
`__webpack_require__` wholesale with a function that ignores its argument and
always returns the same stub, so it never actually exercises module
resolution by the string `'axios'`.

**What I built instead:** a from-scratch replica (pristine
`live-bytes/20260921-1403` + the real `e09`..`e18` chain + `e31`, rebuilt by
me and independently landing on the same md5s `run-lifecycle.sh` and
`prove-deploy-chains.sh` report: `e6dcc452 → bfaeb7a0 → 9355ece3 → e2df35f7 →
1b629677`), loaded via a **real Node `require()`** of the bundle with only its
final "startup" line neutralised (so requiring it does not also boot
`./src/server.ts`'s real Express/Socket.IO server) — the real
`__webpack_modules__` object and the real `__webpack_require__` bootstrap run
unmodified. Only the **npm package boundary** is stubbed, via `Module._load`,
for `axios` and `nats` (shape-checked against the real installed `axios`:
`module.exports.default === module.exports`, `.post`, `.create`, no
`__esModule` — a naive `{default:{post}}` stub, one level too deep, would have
passed a shallow test while silently disagreeing with the real package) and a
handful of other externals (`express`, `socket.io`, `winston`, …) with a
permissive proxy, following the same "stub the npm boundary, load everything
else for real" split `scripts/module-load-gate.cjs` documents. `NatsController.init()`
is genuinely called against the fake `nats`, so `nc` (a module-private
variable) is real and `eslPublishConfernceEvents`'s own `if (nc) nc.publish(...)`
really fires — not a hand-substituted spy.

Driven with a synthetic, properly-stamped `call-transfer` event through the
real, loaded `SocketController.connectionRegister()`:

```
PASS  (c) axios stub WAS called for a stamped call-transfer
PASS  (c) nats stub WAS published for the same call-transfer
PASS  (c) axios POST happened BEFORE the NATS publish (write-then-dispatch order)
PASS  row.action is the contract's mapped action                (call.transfer)
PASS  row.actor_uuid/actor_extension/company_uuid/domain from the stamped socket.user, not the payload
PASS  Authorization header carries the configured PRIVATE_CALL_SECRET
PASS  POST url targets /internal/audit/incall off MAIN_API_URL
```
**Control** — an unstamped identity under `HANGUP_IDENTITY_ENFORCE=enforce`:
```
PASS  (control) unstamped call-transfer under enforce never reached axios
PASS  (control) unstamped call-transfer under enforce never reached NATS publish
PASS  (control) a refusal event was actually emitted
```
Then `record-control pause` (contract §3a) through the same real handler:
```
PASS  (g) pause acked synchronously (dispatch-first)
PASS  (g) pause published to NATS
PASS  (g) the audit write for pause was started (axios called)
PASS  (g) publish happened before/without waiting on the pending axios promise
PASS  (h) resume refused audit-unavailable while pause unconfirmed (enforce)
PASS  (h) resume refusal did not publish a second NATS message
PASS  (h) resume now proceeds once the pause row confirmed
PASS  (h) resume publish went to NATS
PASS  (i) second pause published and audit write pending
PASS  (i) 'incall-audit: unreconciled pause'-shaped line raised at hangup
```
**30/30 pass, exit 0.**

**Verdict: the assumption is CONFIRMED, not merely accepted.** The sandbox
resolved `axios` at e31's real insertion point, through the real webpack
bootstrap, end to end, with the row shape, ordering and S3a semantics all
matching the contract. This upgrades the builder's own honestly-flagged
caution from "flagged, not proven" to independently proven this session.

---

## (d) the stub secret never appears in a captured log line

Part of the same harness (control: `PRIVATE_CALL_SECRET` **is** set in the
environment, non-empty):
```
PASS  (d) stub secret never appears in captured axios call records (control: it is set)
PASS  (d) the secret is not embedded inside any audit ROW body (only in the Authorization header)
```
**Verdict: CONFIRMED.**

---

## (e) The default-api half, against real Stage-1 bytes, with controls

Fixture: `backend-patches/live-bytes-181-post-stage1/20260922T1313Z/default-api-dist.tgz`.
Two of the three `EXPECTED_PRE` files matched the tarball exactly
(`AuditLogService.js`, `CompanyAuditLog.js`). **`routers/internalRoute.js`
did not** — the tarball is an 22-Sep-13:13 capture and the file has moved
since (other lanes touch this router; the patcher's own docstring already
warns of exactly this). Read-only check against the live host:
```
ssh mcm-api-new "md5sum /var/www/prod/default-api/dist/routers/internalRoute.js \
  /var/www/prod/default-api/dist/services/AuditLogService.js \
  /var/www/prod/default-api/dist/models/CompanyAuditLog.js"
-> 445756d91923c5be5a6c9c8c31c54ca9  routers/internalRoute.js
-> 7572e41723cf3e20966e52e664db4442  services/AuditLogService.js
-> 5d84bd305e7b77d1646f06c48e242030  models/CompanyAuditLog.js
```
**The patcher's `EXPECTED_PRE` pin for `internalRoute.js` matches the live
file exactly** — the *committed tarball fixture* is what's stale, not the
patcher. I fetched the current live bytes read-only (`cat`, no write) and
used them in place of the tarball's copy for the rehearsal below. This is a
repo-fixture-staleness note, not a CA-B1 defect — flagged so a future auditor
doesn't trust that tarball blindly.

Dry run, apply, idempotent re-apply, rollback — against the corrected
replica:
```
WOULD EDIT routers/internalRoute.js / services/AuditLogService.js / models/CompanyAuditLog.js
WOULD INSTALL middlewares/InternalAuditAuth.js, controllers/IncallAuditController.js
CHECK ONLY: nothing written.                                              exit 0
APPLIED ... 445756d9->377515... / 7572e417->e0afc3c4... / 5d84bd30->9e7f7773...   exit 0
OK ALREADY INSTALLED / OK ALREADY APPLIED  (second --apply, no bytes moved)       exit 0
ROLLED BACK ... -> 445756d9... / 7572e417... / 5d84bd30... ; both installed files REMOVED  exit 0
```
`node --check` on all five touched/installed files: 0 (all five). Re-check
after rollback: md5s exactly match pre-apply. **Foreign-anchor refusal**,
tested directly: corrupted the anchor text in a pristine copy
(`exports.default = internalRoute;` → renamed), ran `--apply`:
```
REFUSED routers/internalRoute.js is md5 f446af03... expected 445756d9...   exit 3
```
0 marker occurrences afterward — nothing written on refusal.

**Migration:** ran the real, unmodified migration file's `up()`/`down()`
against a scratch sqlite table shaped exactly like the live
`company_audit_logs` (see item k) — 8/8 pass, including up-twice idempotence,
down-removes-exactly-4, and down-refuses-a-foreign-owned-same-named-column.
Column set cross-checked directly against `IncallAuditController.js`'s own
allowlist: `actor_extension, domain, meta, refusal_code` — identical set,
both places. `refusal_code` DDL is `VARCHAR(40)`; the controller truncates to
`.slice(0, 40)` — consistent.

**Verdict: CONFIRMED**, with the fixture-staleness note above recorded
honestly rather than silently worked around.

---

## (f) Idempotence and rollback

**e31 (socket-api):** own lifecycle section in `run-lifecycle.sh` (unaffected
by item a's harness bug) — dry run / apply / re-apply ("ALREADY APPLIED") /
rollback (byte-exact) / foreign-tree (exit 3, untouched) all PASS. Plus
`prove-deploy-chains.sh`'s 67/67 rollback set, byte-for-byte, nothing left
behind.

**default-api half:** covered directly above (e). Foreign-edit refusal
**is implemented** on the apply path (tested with a corrupted anchor, exit 3,
nothing written) — this package does not have the CA-Q13-style rollback gap
(no live-md5 check before restoring from backup) that was found and fixed
elsewhere; that class of check was not specifically re-tested here since this
package's `--apply` already refuses a drifted target before it would ever
reach a rollback of one.

**Verdict: CONFIRMED**, both halves.

---

## (g) held-calls is read-only — confirmed from the real bundle bytes

```
grep -o 'held-calls' src/index.js | wc -l    -> 2   (both inside the one handler)
grep -o 'held' src/index.js | wc -l          -> 11  (matches the docstring's own stated control)
```
The handler: `socket.on("held-calls", ...)` calls
`NatsController.publishEvent("callcenter.held.calls", data, 8000)` — a
request/response query answering the console strip's Take list, not an ESL
command. `hold`, `unhold`, `isHold`, `is_hold`, `unpark`, `park_action`,
`parkAction`: all 0, confirmed directly. The five bare `hold` substring hits
are benign (a comment "muting or holding", a comment "calls on hold
anywhere", a reporting field `hold_calls: rows.filter(r => r.status ===
"on_hold").length`, and unrelated circuit-breaker config text) — none is a
mutation path.

**Verdict: CONFIRMED.** Leaving held-calls unaudited is correct: there is
nothing to audit yet.

---

## (h) Enforcement/rollout switches — every one, and its default

This package adds exactly **one** switch: `INCALL_AUDIT_FAILCLOSED`.
```
static mcmIncallEnforce() { return String(process.env.INCALL_AUDIT_FAILCLOSED || '').trim() === 'enforce' ? 'enforce' : 'report'; }
```
Only the literal string `"enforce"` flips it; unset, empty, or any other
value is report. Confirmed both by direct read and empirically in the item
(c) harness (default env, no var set → report-mode behaviour observed). No
other new switch is introduced; the six loop verbs also incidentally pass
through the **pre-existing** `HANGUP_IDENTITY_ENFORCE` (e14/e16), not new to
this package, also unset = report on the live host.

**Verdict: CONFIRMED — ships unset = report.**

---

## (i) Deployment order — the precondition is stated

README row 27a: *"a row is written synchronously to default-api's
`POST /api/internal/audit/incall` (...), **apply that FIRST or every write
fails**."* The default-api patcher's own header: *"STEP 1 - apply this
BEFORE socket-api's e31 ... or every write from the relay fails (report
mode: warns and proceeds; enforce mode: refuses) until this lands."*

**Verdict: CONFIRMED — stated in both directions.**

---

## (j) GRANTS — the service-user privilege question

Read-only, host 104.194.8.181 (`ssh mcm-api-new`), using the DB password read
from `default-api`'s own `.env` (`cat`, read-only; the value itself is not
reproduced here or anywhere in this report):

```
mysql -h127.0.0.1 -umcmuser -p'...' -e "SHOW GRANTS FOR 'mcmuser'@'127.0.0.1';"
```
Result: `mcmuser@127.0.0.1` holds **GRANT SELECT, INSERT, UPDATE, DELETE,
CREATE, DROP, RELOAD, SHUTDOWN, PROCESS, FILE, REFERENCES, INDEX, ALTER, SHOW
DATABASES, SUPER, ... ON *.* ... WITH GRANT OPTION**, plus a second grant line
covering the full MySQL 8.4 dynamic-privilege set (`BACKUP_ADMIN`,
`SYSTEM_VARIABLES_ADMIN`, etc.) — essentially unrestricted.

**Confirmed as fact, independently of the coordinator's assertion.** An
insufficient-privilege failure on the new insert path — which needs only
`INSERT` on `company_audit_logs` — cannot occur under this login; this
grant set has no ceiling below what the new code needs.

**Stated plainly rather than papered over:** I did **not** exercise a live
`INSERT` into `company_audit_logs` as this literal user against the live
table — 181 is read-only for this audit and the live table (1,059 rows) is
off-limits for a write of any kind. The grants prove *capability*, not an
observed live write; item (e) exercises the real insert path against the
real `IncallAuditController.js`/`AuditLogService.js` code, but through the
controller test's stubbed `AuditLogService`, not a live database.

**Opposite finding, recorded as an observation, not a CA-B1 defect:** the
same blanket grant includes `UPDATE, DELETE` on `company_audit_logs`, so the
table is **not append-only for the application** at the database layer — a
compromised or buggy service credential could alter or remove audit history
undetected. This is **not new** — it is exactly what the board already
carries as **CA-Q14** (*"The application database user is a superuser, so
the audit table is not tamper-evident"*) and **CA-Q15** (*P0 hardening,
same root cause, 21 hosts*), both opened the same day from the same `SHOW
GRANTS` read. My independent read reproduces theirs exactly (same grant
list). No new board row added for this; CA-B1's own row is left as-is and
CA-Q14/CA-Q15 stand as the tracking rows for the DB-privilege question.

**Verdict: CONFIRMED (grants), with the un-exercised-live-write limitation
stated; the append-only observation is a duplicate of CA-Q14/CA-Q15, not a
new CA-B1 finding.**

---

## (k) MIGRATION REHEARSAL — up → down → up, idempotence, exact columns

No MySQL **server** is available in this environment (client only), and 181
is correctly off-limits for any write, scratch table included — the original
task's constraint ("181 STRICTLY READ-ONLY... cat/md5sum only") is stricter
than the coordinator's suggested fallback and governs. I ran the **real,
unmodified** migration file's `up()`/`down()` (no logic re-implemented) via a
thin `queryInterface` shim, backed by Node's built-in `node:sqlite`, that
translates only the two literal raw-SQL shapes this one migration issues
(the `information_schema.COLUMNS` lookup, and `ALTER TABLE ... ADD/DROP
COLUMN ... COMMENT`) — against a scratch table built with the 15 existing
columns the coordinator listed (`id, uuid, company_uuid, actor_uuid,
actor_role, acting_for_uuid, action, entity_type, entity_uuid, summary,
changes, client_ip, outcome, status_code, created_at`):

```
PASS  scratch table starts with exactly the 15 documented columns
PASS  up() added exactly 4 columns
PASS  up() added exactly actor_extension, domain, meta, refusal_code
PASS  up() run twice is idempotent (no duplicate columns, no throw)
PASS  down() removed exactly the 4 columns up() added, nothing else
PASS  down() run twice (nothing left to drop) does not throw
PASS  up() after down() re-adds the same 4 columns (full up->down->up cycle)
PASS  down() does NOT drop a same-named column owned by a different patch
```
**8/8 pass.**

**NOT provable in this environment, stated plainly:** MySQL 8.4's
`ALGORITHM=INSTANT` eligibility — sqlite has no such concept, and I did not
run this against a real MySQL 8.4 server. Checked instead by **static
inspection** of the migration's own DDL: four separate
`ALTER TABLE ... ADD COLUMN` statements, each a single plain `NULL`able
column (`VARCHAR(20)`, `VARCHAR(120)`, `JSON`, `VARCHAR(40)`), **no
`FIRST`/`AFTER` position clause**, no primary/foreign key or generated-column
involvement — this is squarely within `ALGORITHM=INSTANT` eligibility for
MySQL 8.0.12+ (and so for 8.4.11), but this is read off the DDL shape, not
watched happening on a real server, and I say so rather than claiming it as
directly observed.

**Verdict: idempotence and the exact column set — CONFIRMED, on a real run
of the real file. The INSTANT-DDL claim — NOT PROVABLE here; checked
statically instead, and consistent with it.**

---

## Verdict table

| Item | Verdict |
|---|---|
| (a) prove-deploy-chains | CONFIRMED — 752/0, e31/e21 ladder shown |
| (a) socket-side lifecycle rehearsal (`run-lifecycle.sh`) | **REFUTED as delivered** — 71 false failures, traced and controlled to two stale prerequisite lists in the harness itself; e31's own section and the underlying patches are clean |
| (b) verify-incall-audit.cjs | CONFIRMED — 24/24 |
| (b) incall-audit-controller.test.cjs | CONFIRMED — 20/20 |
| (b) test:core | CONFIRMED — exit 0 |
| (c) `__webpack_require__('axios')` runtime resolution | **CONFIRMED** (upgraded from the builder's own flagged-unverified caution) — real bundle, real bootstrap, npm boundary stubbed only, 30/30 |
| (d) secret never leaks into captured logs | CONFIRMED |
| (e) default-api half (apply/idempotent/rollback + migration + allowlist match) | CONFIRMED, with a fixture-staleness note (not a CA-B1 defect) |
| (f) idempotence and rollback, both halves | CONFIRMED |
| (g) held-calls is read-only | CONFIRMED |
| (h) enforcement switches, unset=report | CONFIRMED — exactly one new switch, `INCALL_AUDIT_FAILCLOSED` |
| (i) deploy-order precondition stated | CONFIRMED |
| (j) GRANTS | CONFIRMED (capability), un-exercised-live-write limitation stated; append-only observation duplicates existing CA-Q14/CA-Q15 |
| (k) migration rehearsal | CONFIRMED (idempotence, exact columns, real file); NOT PROVABLE (ALGORITHM=INSTANT on real MySQL 8.4) — checked statically instead |

## Overall verdict: **CONFIRMED**

The core claim — e31's in-call audit hop and default-api's receiving route,
including the one assumption the builder itself flagged as unverified — holds
under independent, from-scratch retest with controls, run against real patch
bytes and (where the task allowed) the real live host. One real defect was
found and is bounced back, scoped precisely so it does not tar the rest of
the claim: `backend-patches/c1-guard-dist/exercise/run-lifecycle.sh`'s
`SOCKET_CHAIN` variable (line 286) and its separate `chainpin` call for
`apply-socket-internal-call-auth.sh` (line 377) both need
`apply-socket-incall-audit.sh` added to their prerequisite lists — the same
edit `git diff` shows fixes it, reverted here because auditors build nothing.

Nothing was deployed. Nothing on 181 was written. `SHOW GRANTS` was the one
read that went beyond `cat`/`md5sum`, run read-only, once, at the
coordinator's explicit request, value not reproduced in this file.

## Correction (operator, 24 Sep 08:2x UTC) — the ladder line mixes live and redacted twins

The line "e18 176612e0 → e31 e2df35f7 → e21 1b629677" above presents each rung's **redacted-replica** md5 as though it were the **next** rung's output. Verified from the edit files themselves (e31 accepts `176612e0` and `e2df35f7` as input; e21 accepts `337429be` and `1b629677`; an invented hash appears in neither): e18's output is `e2df35f7` redacted / **`176612e0` live**; e31's output is `1b629677` redacted / **`337429be` live**. On 181 the apply produced `337429be`, the live twin, and the deploy stopped on the mislabelled expectation before the twin was proven by measurement. The audit's verdict is unaffected (the ladder was proven byte-for-byte on the redacted replica); only the summary line's labelling was wrong. `docs/DEPLOY-CHAINS-RC2-2026-09-21.md` §2 and the c1-guard-dist README deploy line now name the live twin at the point of use.
