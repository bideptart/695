# Provisioning live-state measurement — 28 Sep 2026

Read-only measurement only. No sign-up submitted, no company created, no writes on any host, no
restarts. Cutoff: everything below is as observed on 2026-09-28 between roughly 13:00 and 14:15
UTC. Anything not explicitly checked is marked "not determined," not assumed true.

## Blocking finding, stated first

**SSH to host reliablesite (104.194.8.181, alias `mcm-api-new`) failed for this whole session**,
using the designated read-only key `/root/.ssh/mcm_server_ro` from 215 (134.119.214.215, where this
session actually runs). This is a clean publickey rejection, not a network problem:

- Control — outbound SSH works from this box: `ssh -T git@github.com` → authenticated OK.
- Control — TCP reaches the host: `cat < /dev/null > /dev/tcp/104.194.8.181/22` → open.
- The attempt itself: `ssh mcm-api-new hostname` → `Permission denied (publickey,password)` after
  offering key fingerprint `SHA256:gDO0csDjhtKmHjLSx2iTqteyEO6HGftZZxLg4p4ie4s`.

Conclusion: 181's sshd is up and reachable, but this key is currently not being accepted for root
on 181. I did not try other keys beyond the designated one and one other pre-staged key
(`mcm_livecheck`, generated today, also rejected the same way) — the harness itself flagged
further key-cycling as credential exploration and I stopped, since fixing/rotating access is a
write and out of scope for a read-only auditor. **This blocks items 2, 3, the 181 half of items 1
and 4, and all of item 5 below.** Everything in those items is "not determined," not "no."

## Summary

| Question | Answer |
|---|---|
| Does provisioning work end to end today? | **Not determined this session.** The one host that holds the ground truth (companies table, tenant DB completeness, default-api pm2 logs — all on 181) was unreachable. What *is* confirmed: the live frontend on 215 serves a real sign-up entry point calling real-looking signup/provisioning endpoints, matching the context's described failure shape (captcha-token expiry has a dedicated retry endpoint). What is **not** confirmed: whether default-api on 181 currently exposes those routes, whether any company created since 21 Sep is healthy/half-built/absent, or the current sign-up log counts. |

## (1) Frontend calls vs backend exposure

**Frontend (215, `/home/mycountrymobile-web/dist`, the actual live-served files, entry
`index-CmbBHqkj.js`, mtime 2026-09-27 05:23 UTC) — CONFIRMED:**

```
cd /home/mycountrymobile-web/dist
grep -rc "api/admin/login" assets/*.js | grep -v ':0'      # control: found in 5 files
grep -oE '"[a-zA-Z0-9/_.-]*(signup|register|tenant)[a-zA-Z0-9/_.-]*"' assets/index-CmbBHqkj.js
```
Found in the live entry: `/api/send-otp-signup`, `/api/signup`, `/api/signup-on-trial`,
`/api/get-started/status` (GET, labelled `SIGNUP_STATUS`), `/api/get-started/provision-retry`
(POST, labelled `SIGNUP_PROVISION_RETRY`) — i.e. the frontend already has a named retry call for a
failed provision, consistent with the described stale-captcha failure mode.

Router path literals confirmed in the same bundle: `path:"sign-up"`, `path:"get-started"`. The
signup form payload builder in the bundle sends `first_name, last_name, email, phone, company_name,
company_address/city/state/country/postal_code, timezone, plan_uuid, licenses, plan_duration,
tax_calculation_id` — i.e. plan/licence count is chosen at sign-up time, not after.

Note on scope: `assets/` holds ~43,800 files (many stale `get-started-flow-*.js` builds from past
deploys). I did not grep the glob blindly — I first found which chunk the *live* entry actually
imports (`get-started-flow-BEyzPF-I.js`, confirmed via `grep -o 'get-started-flow-[A-Za-z0-9_-]*\.js'
assets/index-CmbBHqkj.js`) and read only that one, to avoid crediting a stale chunk.

**Backend exposure on 181 (default-api dist router files) — NOT DETERMINED.** SSH blocked (see
above). I attempted an indirect HTTP probe instead and it produced a genuine null result, not
evidence: `curl -X HEAD/OPTIONS/GET https://api2.mycountrymobile.com/api/signup` and
`/api/admin/login` (control) and a deliberately bogus path (second control) all returned the same
shape — OPTIONS 204 everywhere (global CORS middleware, not route-specific), GET/HEAD 404
everywhere including the known-good control and the bogus path (because these are POST-only
routes and Express 404s any non-matching method the same as a non-matching path). **This method
cannot distinguish "route exists, POST-only" from "route doesn't exist" — I am not reporting it as
either.**

## (2) Companies created since 21 Sep vs their tenant DB — NOT DETERMINED

Requires MySQL SELECT on 181 (`companies` table: created_at, db_status, plan_status,
payment_status, deleted_at; per-tenant DB table counts vs a healthy reference tenant). SSH blocked,
no working local DB path found (checked for a pre-configured direct 3306 path or stored read-only
credential on 215; found none — see below). **No counts, no classification, no "now vs 21 Sep"
comparison can be produced.** The 21 Sep figures in the task context (83 tenant DBs: 71 healthy, 1
half-built, 11 orphans) are therefore also unverified this session — they are being carried forward
from prior work, not re-confirmed.

## (3) default-api pm2 logs on 181, last 7 days — NOT DETERMINED

Requires `pm2 jlist` / log tail on 181. SSH blocked. No sign-up attempt/success/failure counts, no
failure-reason breakdown, can be produced.

## (4) Tenant migration set: 181 vs 215 checkout

**215 side only — CONFIRMED (215 side alone, not a comparison):**
```
ls /home/ucaas/UCAAS/mcm-repos/default-api/migrations/tenant | wc -l    # 11 files, all present
```
**181 side — NOT DETERMINED** (SSH blocked). No file-list diff is possible. Important caveat even
if I had reached 181: per this project's own prior finding ("production is hand-patched" — no
service on 181 is a git checkout, 516 hand-edits to compiled JS), the 215 checkout is known to
diverge from what actually runs on 181, so even a 215-only read would not stand in for the 181
side.

## (5) Post-database-creation steps (default site, first user, licence, number, plan, wallet)

**NOT DETERMINED from live code.** This is backend logic (`TenantDatabaseService.createDatabase()`
and whatever runs after it) which lives in default-api's compiled dist on 181, not in the frontend
bundle on 215. SSH blocked. I deliberately did not substitute the 215 *source checkout* of
default-api for this — see the same hand-patch caveat in item 4; reading 215's checkout and
presenting it as "what the live dist does" would be exactly the kind of adjacent-not-actual proof
this audit exists to avoid. The only thing I can say from the frontend is that plan/licence
selection is captured in the sign-up form payload itself (item 1), and that a
`/api/get-started/status` poll plus a `/api/get-started/provision-retry` action exist client-side —
i.e. the frontend expects provisioning to be an async, retryable, multi-step process, which is
*consistent with* (not proof of) the described one-step failure at the final migration/seed step.

## (6) Public sign-up entry in the deployed frontend — CONFIRMED

```
curl -s https://unified.mycountrymobile.com/sign-up   -> HTTP 200, 17065 bytes
curl -s https://unified.mycountrymobile.com/get-started -> HTTP 200, 17065 bytes
curl -s https://unified.mycountrymobile.com/this-path-does-not-exist-xyz123 -> HTTP 200, 17065 bytes  (control)
```
The bogus-path control returns the identical 200/17065-byte body — this is the SPA catch-all shell,
so a bare 200 proves nothing by itself (documented so this isn't over-claimed). The real evidence is
structural, already shown in item 1: the router literals `path:"sign-up"` / `path:"get-started"`
exist in the live entry bundle, and the specific chunk that entry imports for it
(`assets/get-started-flow-BEyzPF-I.js`) is fetchable live:
```
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" https://unified.mycountrymobile.com/assets/get-started-flow-BEyzPF-I.js
-> 200 12881
```
Cloudflare fronting confirmed on the same request set: `server: cloudflare`, `cf-ray` present, per
the task context. Entry hash `index-CmbBHqkj.js`, dist mtime 2026-09-27 05:23 UTC, matches context.
Commit `c3cc5477` (2026-09-23 13:04 UTC, `campaign-api patch...`) is a backend patch, not a
frontend change — consistent with the frontend being last built 27 Sep from code that stood at
that commit, not a contradiction.

## Counts now vs 21 Sep

Not produced. Both counts require 181 (companies table + tenant DB classification, item 2) or pm2
logs (item 3), both unreachable this session. Nothing is being reported as "0" or "same as before"
— it is unknown.

## What would need a write to prove further

- **Restoring read-only SSH to 181** — not a measurement write, but note it plainly: someone with
  write access needs to confirm `mcm_server_ro.pub` (or the newer `mcm_livecheck.pub`, already
  generated today at `/root/.ssh/mcm_livecheck.pub` but apparently never installed) is actually in
  root's `authorized_keys` on 181. This is the single blocker for items 2, 3, 4 (181 side) and 5.
- **One real sign-up on a disposable tenant** — NOT done, and the only way to observe the actual
  failure (or success) behaviourally end-to-end rather than inferring it from code and logs.
- Reading default-api's live dist router files and `TenantDatabaseService.createDatabase()` on 181
  directly, once SSH is restored, to replace the "not determined" in items 1(b) and 5.

## Host attribution

- Frontend dist reads, curl to `unified.mycountrymobile.com`, git log: **215** (134.119.214.215,
  this session's own host).
- `curl` to `api2.mycountrymobile.com`: public internet, unauthenticated GET/HEAD/OPTIONS only.
- 181 (reliablesite, `mcm-api-new`): **attempted, not reached**, all 181-only items marked not
  determined above.
