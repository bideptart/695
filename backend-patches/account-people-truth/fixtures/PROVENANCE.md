# Where `live-dist-routes-20260921.json` came from

It is a **byte-identical copy**, not a re-export. Kept that way on purpose: the
md5 below is the drift detector, and a re-serialised copy would break it while
looking fine.

| | |
|---|---|
| file | `live-dist-routes-20260921.json` |
| md5 | `16bbdf999afa4dbdbd1264ab91f5253f` |
| source branch | `origin/security/api-guard-truth-20260921` |
| source commit | `12cbb1c5c6b68d0f780337b0120a74f7aa2f39aa` |
| source path | `backend-patches/default-api/api-guard-truth/live-dist-routes.json` |
| copied on | 21 September 2026 |
| host the readings came from | **104.194.8.181** (`hostname` = `reliablesite`), `/var/www/prod/default-api/dist/routers/**/*.js`, read-only |

The generating lane's own description of its method, carried in the file's
`_source` and `_unit` fields:

> Argument-level parse: the mode is read from the SECOND argument of the
> `RequirePermission` call, never from the line. Comments stripped;
> `siteRoute.candidate.js` excluded (`app.js` does not require it).
> `routers/TenantRouter/**` included, resolved through `tenantRoute`'s `.use()`.

> One row per ROUTE x GUARD pair, not per `RequirePermission` call. A guard
> assigned to a const and reused contributes one row per route it guards.

`_counts`: **117 rows, 90 report, 27 enforce, 21 files.**

## This lane re-measured 181 independently, and the two agree

Not accepted on trust. A second, separately written scanner
(string/comment-aware, bracket-matching, resolving a file-level
`const mcmShadow = { mode: "report" }` passed **by variable**) was piped to
`node -` over stdin on 181 on 21 September 2026 — nothing was written to the
host and nothing was left behind.

| | api-guard lane | this lane's re-measure |
|---|---|---|
| router files containing the guard | 21 | **21** |
| unit | route × guard | `RequirePermission` call site |
| total | 117 | 118 |
| report | 90 | 98 |
| enforce | 27 | 20 |
| **files with ≥1 enforcing guard** | **7** | **7** |
| **which 7** | userRoute, sipDeviceRoute, auditRoute, mediaRoute, tenantCompanySettings, tenantReportSchedules, tenantUserTemplate | **identical** |

The totals differ **only** because of the unit, exactly as the lane's `_unit`
field documents:

* `tenantReportSchedules` — one `canReport` const reused on 8 routes: 8 rows,
  1 call site.
* `campaignRoute`, `crmRoute`, `faxRoute`, `omniRoute`, `paymentRoute`,
  `planRoute`, `smsV1Route` — an `mcmAddOrEdit(base, has)` helper factory: the
  routes that use it are rows, the factory body is one call site.

**Every one of the 21 files agrees on whether it enforces at all**, which is the
only thing the per-area labels in `src/lib/server-enforcement-truth.ts` depend
on. So the disagreement in the totals cannot move a label.

### One genuine disagreement with the human audit, and who is right

`docs/AUDIT-ACCOUNT-PEOPLE-TRUTH-2026-09-21.md` §9 records
`callQueueRoute` as **4/4** and a lane total of **120** call sites.
Both this lane's scanner and the api-guard lane's parser see **2**.

The other two are at `callQueueRoute.js:17` and `:20` and they are **inside a
`/* … */` block comment** that opens at line 16 — dead code, not mounted. The
auditor's parser did not strip comments. This accounts for the whole 118-vs-120
gap. It changes no conclusion: `callQueueRoute` is report-only either way.

## The control for the scanner

A guard name that does not exist returns 0 sites; `RequireInScope` returns 4 and
`RequireWorkdayPermission` returns 2. The scanner also checks that every file's
brackets balance once strings and comments are masked out, and reports any file
that does not rather than counting it — none did.
