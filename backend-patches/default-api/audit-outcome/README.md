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
apply-audit-outcome.sh           STEP 2. The dist patch. --check by default.
patch_audit_outcome.py           The file surgery step 2 drives. Idempotent.
install/helpers/auditOutcome.js  NEW file the patch installs, as
                                 dist/helpers/auditOutcome.js on 181. Named
                                 install/ because the repo gitignores dist/.
src/…                            The source twin, as written on 215.
migrations/…                     The same two columns, as a repo migration.
tests/…                          25 tests, in the frontend gate.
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
