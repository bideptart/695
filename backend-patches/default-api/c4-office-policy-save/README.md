# C4 · Make an office policy save, end to end

**Status: TESTED. Not merged, not deployed, no live call placed.**
All evidence below is from **181** (`104.194.8.181`, hostname `reliablesite`) read
read-only, or from a throwaway MySQL container on **215**.

## The headline, and it is not the one the brief expected

**The server write path is not broken. It works.** The fix deployed on 18
September (`SitePolicyService.js:218`, the MySQL DATETIME binding) fixed it, and
in the 17 days since, **not one authenticated save request has ever reached the
route**, so nobody found out.

`prove-office-policy-save.cjs` runs the **real compiled `SitePolicyService.js`
from a default-api dist** against a throwaway MySQL carrying the live DDL. It
reimplements nothing. Against the bytes running on 181 today it returns
**13 passed, 0 failed**: a first save commits, the row survives, a history row
and an outbox event are written in the same transaction, a second save versions
it, and four controls (stale version → 409, foreign office → 404, a forbidden
`regional` key → 400 naming the key, no auto-increment id burned without a row)
all behave.

## So why are there zero rows

Three separate reasons, none of them the transaction.

**1. The screen can decline to send anything, and then says "Nothing has changed."**
`src/pages/admin-settings/company/office-policy.tsx` skips any section that has
no saved row and neither `apply` nor `locked` turned on. That skip is deliberate
and correct — §3.2 of the section 6 spec is explicit that a value and an
instruction are two different things. What was wrong is that the screen then
reported success. An admin who set opening hours and pressed Save was told
nothing had changed, and believed the hours were saved. **Fixed in this branch:**
the screen now names the sections it withheld and names the toggle that would
send them.

**2. The evidence that nobody ever got through.** `/var/www/prod/default-api/logs/api.log`
on 181. The current file covers 9–21 September; the window only reaches back to
**4 September** if the seven rotated archives (`api.log.1.gz` … `api.log.7.gz`)
are read as well, which this file previously did not say. Read both. The
archives decompress to 460,119 lines, 424,041 of them `POST /api/…`, and contain
**none** of these routes — that line count is the control that makes their zeros
mean something rather than a broken `zcat`.

| Request | Count |
|---|---|
| `POST /api/site/policy/save/*` | **1, and it was a 401 probe** |
| `POST /api/site/policy/bulk` | 2, both 401 |
| *controls in the same file, same window* | |
| `POST /api/site/policy/propagation` 200 | 210 |
| `POST /api/site/policy/company` 200 | 22 |
| `POST /api/site/policy/voicemail-pin/adoption` 200 | 80 |

Reads from the office-policy area succeed hundreds of times. Writes were never
attempted. The pm2 error log carries **0** `SitePolicy` lines against a control
of 217 `Error` lines, so there is no hidden server-side failure either.

**3. The table's own counters agree with "old failures, since fixed".**
`site_policy_sections` `AUTO_INCREMENT=5` on 0 rows and `site_policy_history`
`AUTO_INCREMENT=3` on 0 rows (read 21 Sep 08:1x UTC; the 20 Sep audit recorded
4 and this is 5, so one further attempt has rolled back since). Four transactions
reached the sections INSERT, two of them reached the history INSERT. That is the
shape of the pre-18-September DATETIME bug, which threw on the history row under
`STRICT_ALL_TABLES`. **I could not prove that from a log** — no stack trace for
it survives anywhere on 181 — so treat the cause of the historical three as
*consistent with*, not *proven*.

## Running the proof

```
# throwaway MySQL with the live DDL
docker run -d --name c4-proof -e MYSQL_ROOT_PASSWORD=c4repro \
  -e MYSQL_DATABASE=c4repro_mycountrymobile_db -p 127.0.0.1:33306:3306 mysql:8.0 \
  --sql-mode='REAL_AS_FLOAT,PIPES_AS_CONCAT,ANSI_QUOTES,IGNORE_SPACE,STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'
docker exec -i c4-proof mysql -uroot -pc4repro c4repro_mycountrymobile_db < schema-from-181.sql

node prove-office-policy-save.cjs \
  --dist    /var/www/prod/default-api/dist \
  --modules /var/www/prod/default-api \
  --mysql   mysql://root:c4repro@127.0.0.1:33306/c4repro_mycountrymobile_db
```

The script **refuses** any database whose name is not `c4repro_*`, `throwaway_*`
or `test_*`, so it cannot be pointed at a live one by accident. It writes
nothing outside that database and makes no HTTP request.

`schema-from-181.sql` is `SHOW CREATE TABLE` output taken verbatim from
`mycountrymobile_db` on 181 for `site_policy_sections`, `site_policy_history`,
`domain_outbox` and `sites`, with their real `AUTO_INCREMENT` values, plus one
synthetic office row.

## There is no dist patcher in this package, deliberately

The brief asked for a source commit, a bundle and a dist patcher for the write
path. **There is nothing to patch.** Shipping a patcher that changes working
code to prove a point would be the mistake this programme exists to stop. The
deliverable is the proof, the screen fix, and the switch patch beside it.

## The live test the auditor should run after deploy

Deploy is **not approved**. When it is:

1. Sign in as an administrator of a tenant with at least one location. Open
   `company/locations/<site_uuid>/policies`.
2. Set Opening hours to a weekly schedule, **turn on "Apply the office value"**,
   press Save. Expect *"1 office rule saved and versioned."*
   *Control: edit the hours, leave both toggles off, Save. Expect the new
   message naming "Opening hours" as NOT saved. Today's build says "Nothing has
   changed" — that is the regression this fixes.*
3. On 181, read-only:
   `select uuid, section, version from site_policy_sections where site_uuid = '<site_uuid>';`
   Expect one row. *Control: the row is still there 60 seconds later, and
   `select count(*) from site_policy_history where site_uuid='<site_uuid>'` is 1
   — an allocated id is not a saved row.*
4. Reload the screen. The saved schedule must come back, and the section must
   show "Office value applies".
