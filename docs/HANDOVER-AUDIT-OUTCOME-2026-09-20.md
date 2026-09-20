# Handover — the audit trail can now record a refusal

**Sheet row 55, Lane F. 20 September 2026. Builder: Claude (full-stack).**
**Status: CLAIMED / TESTED. Not CONFIRMED. NOTHING IS DEPLOYED.**

For a developer who was not in this conversation, and for the auditor who has
to disbelieve all of it.

---

## Part 1 — in plain English

The system keeps a diary of what administrators do. Until today that diary only
wrote down the times somebody was allowed to do something. If somebody was
**refused**, the diary stayed blank.

That matters most in one place. When you click play on a call recording, the
system does not hand you the file directly — it sends your browser on to a
second address where the file lives. The diary was told to write down "somebody
opened a recording", but it only wrote things down when the answer was a plain
yes, and "go and look over there" is not a plain yes. So in five days **661
recordings were opened and the diary recorded none of them**. Seven people were
refused a recording, and it recorded none of those either.

We fixed it in two steps, and the order is the whole point.

1. **First, give the diary somewhere to write the answer.** Two new boxes on
   every diary line: *what happened* and *what number the system answered with*.
2. **Then, change the rule about when to write.**

If we did it the other way round, a refusal would be written on a line with no
"what happened" box — and it would look exactly like a success. A diary that
turns a "no" into a "yes" is worse than a diary with a gap in it.

**Nothing has been switched on.** The two scripts are written and proved, but
the live system is byte-for-byte what it was this morning. Your developer runs
them, and restarts the service, when you say so.

**What would you like to do?** I would run step 1 and step 2 on 181, then have
the developer restart `default-api`, then open one recording and check that a
line appears in the diary. That is about ten minutes of work and it can be
undone in one command. Shall I ask the developer to schedule it, or would you
rather an auditor retested my work first?

---

## Part 2 — what was built

### Where it is

| | |
|---|---|
| **Frontend repo branch** | `build/audit-outcome-20260920` — pushed to `origin` (`github.com/bideptart/mycountrymobile-web`) |
| **Based on** | `lane-f-foundations-20260920`, which holds the specification module `src/lib/audit-outcome.ts` |
| **Patch bundle** | `backend-patches/default-api/audit-outcome/` |
| **Backend source twin** | written on **215** at `/home/ucaas/UCAAS/mcm-repos/default-api`, committed there on branch `build/audit-outcome-20260920` (`a9d03da`) |

### The files

| File | What it is |
|---|---|
| `apply-audit-outcome-columns.sh` | **STEP 1.** The two columns. `--check` by default. |
| `apply-audit-outcome.sh` | **STEP 2.** The dist patch. `--check` by default. Refuses until step 1 is done. |
| `patch_audit_outcome.py` | The file surgery step 2 drives. Marker + md5 + backup + `node --check` + rollback. |
| `install/helpers/auditOutcome.js` | The new file installed as `dist/helpers/auditOutcome.js` on 181. |
| `src/…` (5 files) | The source twin, byte-identical to what is on 215. |
| `migrations/20260920120000-company-audit-logs-outcome.js` | The same two columns as a repo migration. |
| `tests/…` (2 files) | 25 tests, wired into `npm run test:core`. |
| `expected/pre.md5` | The three md5s the patch is written against. |
| `README.md` | The evidence table and the run order. |

### The four dist files, and why each one has to change

| File | Why |
|---|---|
| `dist/helpers/auditOutcome.js` | NEW. The decision, no imports, testable without a database. |
| `dist/middlewares/AuditTrail.js` | Drops the 2xx-only early return; asks `auditOutcome` **after the rule is found**, so a rule can opt in to recording ordinary rejections; passes the outcome and status on. |
| `dist/services/AuditLogService.js` | Writes the two fields, normalised rather than trusted; adds the columns to `CREATE_TABLE_SQL` so a table created on first use has them too. |
| `dist/models/CompanyAuditLog.js` | Declares them. **Without this Sequelize silently drops the two fields and every denial is stored as a success.** |

### The rule

| Status | Recorded? | `outcome` |
|---|---|---|
| 2xx | yes | `succeeded` |
| 3xx | yes | `succeeded` — **this is the defect** |
| 401, 403 | yes | `denied` |
| other 4xx | only where the rule sets `record_rejections: true` | `rejected` |
| 5xx | yes | `failed` |
| 1xx, or no usable status | no | — |

Taken from `src/lib/audit-outcome.ts`, which carries the 16 tests the behaviour
was agreed against, and re-tested against the implementation that will actually
run so the two are compared rather than assumed to agree.

---

## Part 3 — the evidence, each with a control

Every reading from **`104.194.8.181`**, `hostname` = `reliablesite`, uptime 15
days, on 20 September 2026. **`142.93.121.121` was not touched.**

| Claim | Measurement | Control |
|---|---|---|
| The trail records 2xx only | first line of `res.on("finish")` in `dist/middlewares/AuditTrail.js` | the same file holds `MEDIA_RULES` |
| `recordings.play` has never recorded | `SELECT COUNT(*) … WHERE action='recordings.play'` → **0** | the same table holds **527** rows over **22** actions, 2026-09-15 05:27:27 → 2026-09-19 13:26:51 |
| Recordings were being fetched all along | `GET /api/media/<uuid>/recording/<file>`, 15–19 Sep → **661 × 302**, **4 × 401**, **3 × 403** | the wider `GET /api/media/` set, same window → 1,979 × 302, 17 × 401, 16 × 404, 8 × 403 — so the filter really narrows. An earlier grep that returned zero for everything was discarded as a broken search, not reported as a finding. |
| The columns do not exist | `information_schema.columns` → 13 columns, no `outcome`, no `status_code` | the same query names all 13 that are there |
| The table is central, not per-tenant | `information_schema.tables WHERE table_name='company_audit_logs'` → **one** schema, `mycountrymobile_db` | the platform has 88 schemas; only one carries this table |
| The recording is handed over as a redirect | `response.redirect(...)` at `dist/controllers/Media/MediaController.js:261` | the `.zip` branch above it uses `response.send` |
| The repo's pre-image copies are the real thing | `backend-patches/default-api/audit-trail/{middlewares,services,models,helpers}` md5 **identical** to the four live dist files | four files compared, four matches |

**One correction to the Lane F sheet.** It reports "10 × 401". Measured against
the audited route alone it is **4 × 401**. Ten is the count across the wider
`/api/media/` surface. The 3 × 403 and the 661 × 302 match the sheet exactly.

---

## Part 4 — how the patch was proved without deploying it

Everything below happened in throwaway directories and a throwaway schema. The
live service and the live database were never written to.

**Step 1, the columns.** A scratch schema `mcm_audit_outcome_proof` was created
on 181, given a copy of the real table and all 527 rows, and the script run
against it:

- `--apply` → backup written first (320,140 bytes), `ALTER` run, table re-read
  from the database rather than trusted: both columns present, index present,
  **527 rows before and 527 after**, every existing row `outcome='succeeded'`
  and `status_code` NULL.
- `--apply` a second time → **`ALREADY APPLIED`**, nothing touched.
- The scratch schema was then **dropped**, and the leftover dump removed.
  Confirmed gone; 88 schemas remain.

**Step 2, the files.** A sandbox was built on 181 from the **live** dist bytes
(md5s `3fec0fc6` / `231e993b` / `16d4d32d`) and patched there:

- `--check` against the **live service** → **REFUSED, exit 3**, because the two
  columns do not exist. The ordering is enforced by the script, not by a comment.
- `--check` against the sandbox with the columns present → 9 edits planned,
  each matching exactly once.
- `--apply` → backups written in the same run, all four files patched,
  `node --check` **ok on all four**.
- `--apply` again → **`ALREADY APPLIED`**, all four byte-identical (`md5sum -c`
  passed), and no second backup created.
- The same run on 215 produced **the same four md5s**, so the result does not
  depend on the machine.

**Afterwards, the live service was re-read:** `AuditTrail.js` `3fec0fc6…`,
`AuditLogService.js` `231e993b…`, `CompanyAuditLog.js` `16d4d32d…` — unchanged.
`dist/helpers/auditOutcome.js` does not exist there. The two columns are still
absent from `mycountrymobile_db`. **Nothing was deployed.**

All proof artifacts were removed from 181: `/root/audit-outcome-proof-20260920`,
`/var/backups/mcm-audit-outcome`, and the `mcm_audit_outcome_proof` schema.

---

## Part 5 — gates

Each exit code captured on its own, with no pipe, because a build read through
`| tail` reports `tail`'s success and not the build's.

| Gate | Command | Exit |
|---|---|---|
| Core regressions | `npm run test:core` | **0** — 103 tests, 0 failures (was 78) |
| TypeScript, frontend | `npx tsc -b` | **0** |
| Vite build | `npx vite build --outDir <writable> --emptyOutDir` | **0** |
| ESLint | `npx eslint scripts/test-core-regressions.mjs` | **0** |
| TypeScript, **backend source on 215** | `./node_modules/.bin/tsc --noEmit` in `mcm-repos/default-api` | **8 errors, none in any file I touched** |

The 25 new tests:

- **12** against `install/helpers/auditOutcome.js` itself — the implementation
  and the specification compared, not assumed to agree.
- **13** that build the real dist files from their real pre-images, run the real
  patch script over them, stub only the database and the IP lookup, and finish a
  response at each status to see what is recorded. **Two are controls**: the
  *unpatched* middleware drops 302, 403 and 500, and still records a 200. So the
  zeros in this document are real absences, not a broken harness.

**Two honest notes on the gates.**

- The backend repo's `tsc --noEmit` reports 8 errors. They are in
  `scimRoute.ts`, `ScimService.ts`, `PersonStateController.ts`,
  `VoicemailProcess/index.ts`, `AuthMiddleware.ts` and `app.ts` — another
  builder's in-flight work, none of it mine. Control: I appended a deliberate
  type error to `auditOutcome.ts`, tsc reported it, and removing it returned the
  count to zero for that file — so the compiler really does police the new code.
- `eslint.config.js` globally ignores `backend-patches/**`, so the two new test
  files are **not** linted. Stated rather than claimed.

---

## Part 6 — the limit, stated rather than hidden

**An unauthenticated 401 is still not recorded, deliberately.**

`company_audit_logs.company_uuid` is `NOT NULL`, and a request rejected by
`AuthMiddleware` has no authenticated company on it — the rejections happen
before `req.auth` is ever set. Taking the company from the URL instead would let
anyone who knows a company uuid write rows into that company's audit log, and a
trail an outsider can fill is worse than no trail.

A refused sign-in belongs in `company_security_audit_logs`, which is the
sign-in-decision log and already exists.

**A 403 is recorded**, because the caller is authenticated by then and the
company is known. Of the seven refusals measured on the recording route in five
days, **this change records three of them and not the other four**. The test
`an unauthenticated 401 records nothing, and that is deliberate` pins that so
nobody later mistakes it for an oversight.

---

## Part 7 — to run it, when the owner says so

**Not now. This is the instruction, not the permission.**

```bash
ssh root@104.194.8.181
cd <wherever the patch bundle was copied>

# STEP 1 - the database
bash apply-audit-outcome-columns.sh --check
bash apply-audit-outcome-columns.sh --apply
bash apply-audit-outcome-columns.sh --apply    # must print ALREADY APPLIED

# STEP 2 - the files
bash apply-audit-outcome.sh --check
bash apply-audit-outcome.sh --apply
bash apply-audit-outcome.sh --apply            # must print ALREADY APPLIED
```

Neither script restarts anything. **Until `default-api` is restarted the box
goes on running the old code**, and the trail goes on recording successes only.
Compare the file mtime against the process start time: the process must be the
newer of the two.

**Then prove it behaviourally, not by exit code.** Open one call recording in
the browser, then:

```sql
SELECT created_at, action, outcome, status_code
FROM mycountrymobile_db.company_audit_logs
WHERE action = 'recordings.play'
ORDER BY id DESC LIMIT 5;
```

Before the restart that query returns **nothing at all**. A row with
`outcome='succeeded'` and `status_code=302` is the proof, and it is the first
such row the platform has ever held.

### Rollback

Both scripts print their own rollback line as they finish.

- Database: `mysql mycountrymobile_db < /var/backups/mcm-audit-outcome/company_audit_logs.<stamp>.sql`
- Files: `cp -p <file>.bak.<stamp> <file>`, then restart.

---

## Part 8 — what is NOT done, and what I found on the way

1. **The backend source branch is not pushed.** `build/audit-outcome-20260920`
   exists in `/home/ucaas/UCAAS/mcm-repos/default-api` on 215 at `a9d03da`, but
   `git push origin` fails with *Host key verification failed* — `bitbucket.org`
   is not in `known_hosts` for this account. **Every file of it is mirrored into
   this repo's branch**, so nothing lives on one disk only; but the backend repo
   itself still needs somebody with Bitbucket access to push that branch.
2. **I did not commit on the branch the source repo has checked out.** It has
   157 uncommitted files belonging to other builders, on
   `feat/campaign-calling-rules-passthrough`. The commit was made with git
   plumbing onto a new branch without moving `HEAD` or touching the index, so no
   other builder's work was disturbed. Verified after: `HEAD` still `97553ab`,
   still on their branch.
3. **Three of the six source files had never been committed anywhere** —
   `AuditLogService.ts`, `CompanyAuditLog.ts` and
   `ICompanyAuditLogAttributes.ts` were untracked on 215. That commit is also
   their first backup.
4. **`dist/helpers/auditRedaction.js` on 181 has no source twin at all.** It is
   deployed, it is required by both `AuditTrail.js` and `AuditLogService.js`,
   and `src/helpers/auditRedaction.ts` does not exist in the backend repo. It is
   *not* lost — `backend-patches/default-api/audit-trail/helpers/auditRedaction.js`
   in this repo is byte-identical to the live file — but it is a dist patch with
   no source, which is the exact failure this project has already had once.
   **Somebody should write that twin.** It is not mine to write inside this
   change: one builder per feature.
5. **The audit trail still covers about 6% of the mutating surface.** This
   change fixes *what* is recorded, not *how much*. `authRoute` — sign-in and
   sign-out — is still not in the trail at all. That is the next item, and it is
   named in the Lane F sheet.
6. **Nothing is CONFIRMED.** That is the auditor's word, not mine.

---

## Part 9 — for the auditor

The cheapest independent retests, each with its control. Every one is a read.

| Claim | Retest | Control |
|---|---|---|
| The live service is untouched | `md5sum` the three dist files on 181 against `expected/pre.md5` | `ls dist/helpers/auditOutcome.js` → must not exist |
| The live database is untouched | `information_schema.columns` for `outcome` and `status_code` → **0** | the same query for `client_ip` → 1 |
| The 661-to-zero gap is real | `zgrep -E '"GET /api/media/[^/]+/recording/' /var/log/nginx/api_access.log*` filtered to 15–19 Sep, then `SELECT COUNT(*) … action='recordings.play'` | the wider `GET /api/media/` tally, which is 1,979 × 302 — different numbers from the same grep |
| The patch does what it says | `npm run test:core` on this branch | it includes two tests asserting the **unpatched** file drops 302/403/500 and still records a 200 |
| The patch is idempotent | run `apply-audit-outcome.sh --apply` twice against a copy with `--no-db-check` | the second must print `ALREADY APPLIED` and `md5sum -c` must pass |
| The ordering cannot be skipped | `apply-audit-outcome.sh --check` against the live service **today** | must exit 3 and refuse, because the columns are still missing |
| The source twin matches | `md5sum` the five `src/` files in this branch against `/home/ucaas/UCAAS/mcm-repos/default-api` | all five matched when written |
| The proof left nothing behind | `ls /root/audit-outcome-proof-20260920`, `ls /var/backups/mcm-audit-outcome`, `SHOW DATABASES LIKE 'mcm_audit_outcome_proof'` | all three must be absent; `SELECT COUNT(*) FROM information_schema.schemata` → 88 |

I have not marked any of this CONFIRMED and will not.
