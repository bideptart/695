# Audit trail: record what happened, not only that it succeeded

Sheet row 55, Lane F, 20 September 2026.
**Status: CLAIMED / TESTED. Not CONFIRMED. Not deployed.**

---

## The defect, in one paragraph

`default-api` keeps a configuration-change log in
`mycountrymobile_db.company_audit_logs`. The middleware that writes it opened
its listener with `if (res.statusCode < 200 || res.statusCode >= 300) return;`,
so the log held **successes and nothing else**. The product hands a call
recording over by redirecting to a signed URL, which is a **302** — on the wrong
side of that comparison. So the one audited *read* the rule set was written for
has recorded nothing, ever. Refusals recorded nothing either, and a refusal to
open a call recording is exactly what an audit trail is for.

## Measured on 104.194.8.181, 20 September 2026

Host `reliablesite`, uptime 15 days. Every figure has a control beside it,
because a zero with no control is not evidence.

| Claim | Measurement | Control |
|---|---|---|
| The trail records 2xx only | The comparison is the first line of `res.on("finish")` in `dist/middlewares/AuditTrail.js` | The same file holds `MEDIA_RULES` |
| `recordings.play` has never recorded | `SELECT COUNT(*) … WHERE action='recordings.play'` → **0** | The same table holds **527** rows over **22** other actions, 15–19 Sep |
| Recordings were being fetched all along | `GET /api/media/<uuid>/recording/<file>` in the nginx logs, 15–19 Sep → **661 × 302**, **4 × 401**, **3 × 403** | The wider `GET /api/media/` set in the same window → 1,979 × 302, 17 × 401, 16 × 404, 8 × 403, so the filter really narrows |
| The columns do not exist | `information_schema.columns` → 13 columns, no `outcome`, no `status_code` | The same query names all 13 that are there |
| The table is central, not per-tenant | `information_schema.tables WHERE table_name='company_audit_logs'` → **one** schema | The same query for `call_history` returns 83 |
| The recording is handed over as a redirect | `response.redirect(...)` at `dist/controllers/Media/MediaController.js:261` | The branch above it, for `.zip`, uses `response.send` |

The Lane F sheet reports "10 × 401". Measured precisely against the audited
route only, it is **4 × 401**; the 10 is the wider `/api/media/` surface. The
403 count and the 661 match exactly.

---

## What is here

```
apply-audit-outcome-columns.sh   STEP 1. The two columns. --check by default.
apply-entity-uuid-width.sh       STEP 1b. entity_uuid 36 -> 255. --check by
                                 default, --reverse refuses a truncation.
apply-audit-outcome.sh           STEP 2. The dist patch. --check by default.
patch_audit_outcome.py           The file surgery step 2 drives. Idempotent.
install/helpers/auditOutcome.js  NEW file the patch installs, as
                                 dist/helpers/auditOutcome.js on 181. Named
                                 install/ because the repo gitignores dist/.
src/…                            The source twin, as written on 215.
migrations/…                     The same two columns, and the entity_uuid
                                 widening, as repo migrations.
live/…                           181's own SHOW CREATE TABLE, read read-only,
                                 dated. The rehearsal's input.
tests/…                          25 tests plus the entity_uuid rehearsal on a
                                 real MySQL 8.4 server, in the frontend gate.
expected/pre.md5                 The three md5s the patch is written against.
```

## The order, and it is not negotiable

**Columns first.** A denial written into a table with no `outcome` column is
indistinguishable from a success, which is worse than not recording it. And the
model this patch installs *declares* those columns: install it against a table
that has not got them and every insert fails, so the trail stops recording
anything at all.

`apply-audit-outcome.sh` reads `information_schema` and **refuses** until both
columns exist. The ordering is enforced by the script, not only by this file.

```bash
# STEP 1 - the database. Read first, change second.
bash apply-audit-outcome-columns.sh --check
bash apply-audit-outcome-columns.sh --apply
bash apply-audit-outcome-columns.sh --apply     # must print ALREADY APPLIED

# STEP 1b - entity_uuid, 36 -> 255. See the section below for why.
bash apply-entity-uuid-width.sh --check
bash apply-entity-uuid-width.sh --apply
bash apply-entity-uuid-width.sh --apply         # must print ALREADY APPLIED

# STEP 2 - the files. Same shape.
bash apply-audit-outcome.sh --check
bash apply-audit-outcome.sh --apply
bash apply-audit-outcome.sh --apply             # must print ALREADY APPLIED
```

Neither script restarts anything. **Installing files is not deploying.** Until
`default-api` is restarted the box goes on running the old code, and the trail
goes on recording successes only.

## What the four dist files do

| File | Why it has to change |
|---|---|
| `dist/helpers/auditOutcome.js` | NEW. The decision, with no imports, so it can be tested without a database. |
| `dist/middlewares/AuditTrail.js` | Drops the 2xx-only return and asks `auditOutcome` instead — after the rule is found, so a rule can opt in to recording ordinary rejections. Passes the outcome and the status on. |
| `dist/services/AuditLogService.js` | Writes the two new fields, normalised rather than trusted, and adds the columns to `CREATE_TABLE_SQL` so a table created on first use has them too. |
| `dist/models/CompanyAuditLog.js` | Declares them. **Without this Sequelize silently drops the two fields and every denial is stored as a success** — the one outcome worse than recording nothing. |

## The rule

From `src/lib/audit-outcome.ts` in `mycountrymobile-web`, which carries the 16
tests this behaviour was agreed against:

| Status | Recorded? | `outcome` |
|---|---|---|
| 2xx | yes | `succeeded` |
| 3xx | yes | `succeeded` — **this is the defect** |
| 401, 403 | yes | `denied` |
| other 4xx | only if the rule sets `record_rejections: true` | `rejected` |
| 5xx | yes | `failed` |
| 1xx, or no usable status | no | — |

## STEP 1b - entity_uuid is too narrow for what this package writes into it

**Found by deploying Step 0 on 22 September 2026, on 181.** This is the one
action C9 exists for, and it was still recording nothing.

```
[AUDIT] failed to record recordings.play for company f0cf5eb8-...:
        Data too long for column 'entity_uuid' at row 1
```

`company_audit_logs.entity_uuid` is `varchar(36)` - a uuid - but `MEDIA_RULES`
puts a recording FILE NAME in it: `entity: (r) => r.params?.file_name`,
`dist/middlewares/AuditTrail.js:260` on 181. The mismatch is **latent in the
bytes that were already there**, not introduced by this release: the identical
arrow function is in the pre-image, `AuditTrail.js.bak.20260922T084035Z:162`.
Before Step 0 the listener returned early on a 302, so the insert was never
attempted and nothing showed. Step 0 removed that early return, so the insert is
attempted and throws every time.

**Measured on 181, with a control.** 39 `[AUDIT] failed to record` lines in
`/root/.pm2/logs/default-api-error-23.log`, every one of them `recordings.play`
and no other action; `SELECT COUNT(*) WHERE action='recordings.play'` is 0. The
zero is a real absence and not a search in the wrong place: the same file yields
365,219 lines matching `companyPolicy:`.

It is caught - `AuditLogService.js:127` wraps the insert in try/catch - so
nothing 500s and the customer sees nothing. But **C9's headline outcome, "a
refused or redirected recording open is now in the audit trail", is FALSE on
181 for any file name longer than 36 characters, which is all of them.**

**NOT clipped in `AuditLogService.js`.** Clipping `entity_uuid` the way
`summary` is already clipped was the cheap fix and it is the wrong one:
`entity_uuid` is what an auditor follows back to the thing that was touched, a
clipped file name is a broken reference, and the column is part of
`company_audit_logs_entity (company_uuid, entity_type, entity_uuid)`, so two
different recordings would index as one.

**What it costs, said rather than hidden.** utf8mb4 makes 36 characters 144
bytes and 255 characters 1,020, which crosses the 256-byte boundary where a
varchar needs a longer length prefix. MySQL therefore cannot do this INSTANT or
INPLACE: it is **ALGORITHM=COPY, LOCK=SHARED**. On 181's 752 rows it is
sub-second - 220 ms in the rehearsal - and writes to this one table wait for it
while reads do not. The index survives: 144 + 160 + 1,020 bytes is about 1,327,
well inside InnoDB's 3,072-byte DYNAMIC limit, and the rehearsal asserts the
index still carries the column afterwards rather than assuming it.

**The reverse refuses rather than truncating.** `--reverse` (and the
migration's `down`) counts the rows that would not fit in 36 characters and
stops if there are any, naming the count and the longest value. Restoring a
dump taken before the widening is the reverse that loses no evidence, and the
apply script takes one in the same command that alters the table.

**Rehearsed, not asserted.** `tests/entity-uuid-width.test.cjs` starts a real
MySQL 8.4 container, creates the table from
`live/company_audit_logs.181.20260922.ddl.sql` - 181's own `SHOW CREATE TABLE`,
read read-only - and then: reproduces the "Data too long" failure with a
36-character insert beside it as the control, runs `up`, inserts the same
95-character file name and reads back all 95 characters, runs `up` again and
compares `SHOW CREATE TABLE` byte for byte, proves `down` refuses while the long
row is there, and proves `down` returns the table to 181's shape once it is
gone. 23 checks. It is in `npm run test:core` and skips with 77 where docker is
not available.

## The limit, stated rather than hidden

**An unauthenticated 401 is still not recorded here, on purpose.**
`company_audit_logs.company_uuid` is `NOT NULL`, and a request rejected by
`AuthMiddleware` has no authenticated company on it. Taking the company from the
URL instead would let anyone who knows a company uuid write rows into that
company's audit log — a trail an outsider can fill is worse than no trail.

A refused sign-in belongs in `company_security_audit_logs`, which is the
sign-in-decision log and already exists.

**A 403 is recorded**, because the caller is authenticated by then and the
company is known. Of the seven refusals measured on the recording route in five
days, three are recorded by this change and four are not. The test
`an unauthenticated 401 records nothing, and that is deliberate` pins it.

## Proof

Run from `mycountrymobile-web`:

```bash
npm run test:core        ; echo "core=$?"
```

25 of those tests are this change:

- **12** on `dist/helpers/auditOutcome.js` itself, so the implementation and the
  specification are compared rather than assumed to agree.
- **13** that build the real dist files from their real pre-images, run this
  patch script over them, stub only the database and the IP lookup, and finish a
  response at each status to see what is recorded. Two of those thirteen are
  **controls**: the *unpatched* file drops 302, 403 and 500, and still records a
  200 — so the zeros are real absences and not a broken harness.

## Rollback

Both scripts print their own rollback line as they finish.

- Files, the checked way (added 21 Sep 2026, audit defect D-2):

      python3 patch_audit_outcome.py --rollback            # report only
      python3 patch_audit_outcome.py --rollback --apply    # restore

  It restores each file from the newest backup this script wrote beside it and
  removes the helper it created. Every restore is md5-verified twice: the
  backup must equal the pre-image in `EXPECTED_PRE` before it is used, and the
  restored file must equal it afterwards, and then `node --check` must pass. It
  refuses a backup it did not write (exit 13), a file it was not written for
  (11), a patched file with no backup (12), and a helper somebody has edited
  since (14). It restarts nothing.

- Database: `mysql mycountrymobile_db < /var/backups/mcm-audit-outcome/company_audit_logs.<stamp>.sql`
- Files, by hand if you prefer: `cp -p <file>.bak.<stamp> <file>`, then restart.

The backups are written by the scripts themselves, in the same run, immediately
before the thing they protect is replaced. A backup taken in a separate command
is a backup somebody can forget.

---

# Review against item C9, and the two gaps closed — 21 September 2026

Reviewed, not rebuilt. `origin/build/audit-outcome-20260920` (`6fd057e5`, and
default-api `build/audit-outcome-20260920` = `a9d03da`) was cherry-picked whole
onto `build/c7-c9-c14-20260921` and then extended.

## What was checked, and against what

| The specification asks | Found | Evidence |
|---|---|---|
| An `outcome` column on `company_audit_logs` | **Correct.** Added by the migration, declared on the model, written by the service and normalised. | The table has **13** columns on 181 today and none of them is `outcome`. *Control, same query shape:* `users` has **42**. `SELECT` only, 21 Sep. |
| The early return at `AuditTrail.js:49` removed | **Correct.** `res.statusCode < 200 \|\| >= 300` is gone; the status is judged after the rule is found. | `patch_audit_outcome.py`, edit 2 |
| 401 / 403 recorded as a refusal | **Correct.** `auditDecision` returns `denied`. | `helpers/auditOutcome.ts` |
| **422 from guards recorded** | **GAP — now closed.** Ordinary 4xx was off unless a rule opted in, and **no rule opted in**. 422 is what `decideRoleChange`, `decidePersonDelete`, the admin-scope check, the plan ceiling and the reserved role names all answer with. | `MCM_AUDIT_REJECTIONS_V1` |
| **The reason recorded** | **GAP — now closed.** The row said something was refused and nothing about why. | `MCM_AUDIT_REASON_V1` |
| The attempted action recorded | **Correct**, and now kept in full ahead of the reason. | `summary` |
| No secrets, no passwords or PINs | **Correct.** `redactBody` hides any key matching `pass\|secret\|token\|otp\|pin\|cvv\|card\|stripe\|authorization\|cookie\|signature`, clips values to 200 and caps at 40 fields. A GET records no body at all. The reason capture reads **only** the server's own message, never the request. | `AuditTrail.ts` |
| Migration additive | **Correct.** Two `addColumn` calls and one `addIndex`. Nothing is dropped, rewritten or backfilled. | |
| Migration idempotent | **Correct.** Guarded by `describeTable` and `showIndex`; running it twice is a no-op. | |
| Migration has a reverse | **Correct**, and honest about it: `down` drops the index and both columns, and the comment says it is reversible *in shape, not in evidence*. | |
| **Migration NOT run** | **Confirmed not run.** `company_audit_logs` has 13 columns on 181, `outcome` is absent, and `dist/helpers/auditOutcome.js` does not exist there. | 181, 21 Sep |

**The dist patch is still valid against today's bytes.** Re-read on 181 on
21 September: `AuditTrail.js` `3fec0fc696f721ec319a2ce3bcb9ed72`,
`AuditLogService.js` `231e993b12c58621633f4112f9c7c21e`,
`CompanyAuditLog.js` `16d4d32d20af327106281fd0289f95f2` — all three exactly the
md5s `EXPECTED_PRE` names, and `dist/helpers/auditOutcome.js` is absent. So
nothing has moved under it, and **C9 is NOT DEPLOYED.**

## Gap 1 — 422 refusals

`record_rejections` is now **on** for `PEOPLE_RULES`, `ROLE_RULES`,
`NUMBER_RULES`, `NUMBER_RELEASE_RULES`, `SITE_RULES` and `DESK_PHONE_RULES`,
and **off** for:

- `numbers.buy`, `numbers.buy.trial`, `numbers.buy.complete`,
  `people.license.buy` — a payment flow rejects a lot and none of it is an
  access decision;
- `MEDIA_RULES` — a 404 on a file name is not a refusal, and its 401 and 403
  are recorded without the flag.

## Gap 2 — the reason

The middleware keeps the message the guard answered with, so a refused row
reads as one sentence:

```
Changed the role of 2 people — refused: Only an administrator can change a person's role.
```

Only `{ message }` or `{ error: { message } }` is read — the server's own
words, never the request body — only on a 4xx or 5xx, and clipped to 160
characters because `summary` is `VARCHAR(255)`. The wrap is guarded on
`typeof res.json === "function"`, so a test double for a response cannot
break it.

## Gap 3 — the Change log screen showed no outcome at all

`ChangeLogEntry` had no outcome, `entriesForAuditLog` did not read
`row.outcome`, `filterChangeLog` had no outcome filter and the CSV had no
column. All four are now there:

- a **What happened** column, red for a refusal, amber for a failure, and
  *"not recorded"* in italics for a row written before the server could record
  one — **never shown as a success**;
- a filter with **Refusals only** as its own choice, plus each outcome word;
- `Outcome` and `Status` columns in the CSV;
- an honesty line above the table: while no loaded row carries an outcome, the
  screen says so, so an empty refusal list is not mistaken for "there were no
  refusals".

`src/lib/change-log.ts`, `src/pages/admin-settings/company/company-change-log.tsx`.

## The tests for the two server gaps, and their control

`tests/audit-reason-dist.test.cjs` — 12 assertions, same method as
`audit-trail-dist.test.cjs`: the real pre-image dist files, the real patch
script run over them in a throwaway directory, only the database and the IP
lookup stubbed, nothing under `/var/www` read or written.

**The control is the first two tests.** Unpatched, the same 422 role refusal
records **nothing**, and the same request at 200 **is** recorded — so the zero
is a real absence and not a broken harness.

Website side: 15 more assertions in `tests/change-log-test.cjs`, including that
a row with **no** outcome is not counted as a refusal and is not read as a
success.

All of them are in `npm run test:core`.

## What is still NOT done

- **Not deployed.** The columns are not added, the files are not patched, the
  service is not restarted.
- **Not live-verified.** No refusal has been produced on 181 and read back out
  of the table.
- An unauthenticated **401** is still not recorded here, and that limit is
  stated rather than hidden: `company_audit_logs.company_uuid` is NOT NULL and
  there is no authenticated company on the request. Taking the company from the
  URL would let anyone who knows a company uuid write rows into that company's
  log. Those belong in `company_security_audit_logs`.
- `src/lib/audit-outcome.ts`, which `helpers/auditOutcome.ts` calls its website
  twin, belongs to a different commit on that branch and was **not** brought
  across. The two dist tests here compare the implementation against itself,
  not against that module.

## The post-deploy test, and its control

1. Add the columns (`apply-audit-outcome-columns.sh --apply`), then the files
   (`apply-audit-outcome.sh --apply`), then restart. **In that order** — the
   second script refuses until the columns exist.
2. Sign in as a **non-administrator** and try to change somebody's role.
   Expect the refusal on screen.
3. Sign in as an administrator, open **Company → Change log → Configuration
   history**, choose **Refusals only**.
   **Pass:** the attempt appears, marked *Rejected 422*, naming what was
   attempted and why it was refused.
4. **The control.** Before the deploy, do exactly the same thing. The attempt
   must appear **nowhere** — and a successful change made in the same minute
   must appear. If the successful one is missing too, the trail is not running
   and the zero proves nothing.

---

# D2, from the audit of 21 September 2026 — the reason column is now redacted

C9 was **CONFIRMED** by the independent audit, with **D2** filed separately.

`captureReason` read the response body's message on a 4xx or 5xx and wrote it
into `summary` with **no redaction at all**, while `changes` beside it went
through `redactBody`. The audit proved the mechanism rather than asserting it:

```
"password" with value "hunter2-secret" fails to match the required
pattern: /^[A-Z]{12}$/
```

is what Joi's `.pattern()` rule answers, and `src/middlewares/validator.ts:12`
returns `error.details[0].message` verbatim.

**It leaks nothing today**, and that was measured, not assumed: a search for
`(password|pin|otp|cvv|card|secret)[^\n]*\.(pattern|regex)\(` over
`src/validators/` finds **nothing**, against a control of **four** files that do
contain pattern rules — so the search shape works and the zero is real. The one
rule in `UserValidator.ts:176` is on a money field. But it was one line of
future code away from plaintext landing in a column every company admin can read
and export through the Change log CSV.

**Three rules, in order.**

1. Any `with value "…"` fragment loses its value, always. The rule that failed
   is the evidence; the value never is.
2. A message naming a **protected field** — the same `SECRET_KEY` list
   `redactBody` uses — is reduced to that field and the fact of the refusal, so
   not even the pattern that would hint at the shape survives.
3. A message repeating any value submitted under a protected key is dropped
   whole. That is the backstop for a message shaped in a way rules 1 and 2 do
   not recognise. Three characters minimum, so a one-character PIN cannot blank
   every message by coincidence.

**The refusals this whole change exists to record are untouched.** *"Only an
administrator can change a person's role."* still goes into the row in full, and
a test asserts it, because a redaction that swallowed the real reasons would be
worse than the leak it prevents.

## The tests, and the control

`tests/audit-reason-dist.test.cjs` — 18 assertions, driving the real patched
dist bytes in a throwaway directory.

**The control is the first D2 case**: it asserts the fixture message really does
carry the plaintext and really does name a protected field. Without it the four
cases below would pass against a fixture with nothing to redact and prove
nothing.

## Corrections to this README's own figures

- The C9 commit claimed **"476 passing assertions across the gate"**. **The
  audit is right and that figure is withdrawn.** At the commit the audit read
  (`15d873a1`) the gate produced **211**. The 476 was a miscount of the gate's
  output, not a different counting rule. Every one of them passed; the total was
  simply wrong.

  Counted the same way at `a98a6ec3`, after these fixes added cases, the gate
  reports **851** across **17** suites: 55, 43, 59, 35, 81, 46, 36, 9, 32, 99,
  55, 14, 12, 13, 18, 55, 189. Any future figure quoted here should be the sum
  of the per-suite totals the gate prints, which is what that list is.
- The C9 commit cited `AuthController.js:146` for the
  `|| role.includes("ADMIN")` widening. On 181 that is
  **`AuthController.js:193`**.
