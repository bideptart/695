# Stored-name verification and dashboard update

Date: 18 September 2026. Canonical project: server 215,
`/home/ucaas/mycountrymobile-web`. Applies to existing and future companies.
AI is deferred. Usage charging remains disabled/report-only.

## Implementation

- Added signed, read-only `/verify/identity-projections` endpoints to the video
  and campaign consumers, bound to loopback. Requests expire after 60 seconds,
  accept 1–25 unique users, validate UUIDs, versions and name lengths, and never
  return private names, customer IDs, upstream errors or database details.
- Tenant-scoped MongoDB reads inspect the projection record and actual copied
  first/last/display names. Campaign references also check profile versions.
  Video reads meetings, INTERNAL invitees and recording sharers. Campaign reads
  queue members/managers and agents belonging to the tenant's queues.
- Database queries have time limits; queue fan-out is bounded. Each consumer
  allows only one verification batch at a time. Dashboard probes time out after
  five seconds, never follow redirects, and use fixed local URLs.
- Added tenant-scoped central API sampling and per-tenant 60-second caching.
  Sampling is explicitly limited to the 25 newest active users. Unchecked users
  are counted. Concurrent central-profile changes produce an inconclusive state.
- API results distinguish matched, drift, source-changed, unavailable and no-user
  states. Stored evidence never sets `runtime_verified` to true.
- Frontend distinguishes acknowledgements, fresh dispatcher heartbeats, stored
  name checks and AI deferral. Existing configuration history remains accessible.
  Delivery CSV fields neutralize formula-leading text.

## Observed evidence

- 26 new tests passed: 17 consumer verification tests and 9 API contract tests.
- 14 existing consumer/dashboard source regressions passed.
- Targeted frontend ESLint and full frontend `tsc -b` exited successfully.
- Runtime read-only sweep: 71 companies, 147 active users, 907 video references
  and 1,112 campaign references. Zero mismatched profiles/references and zero
  users outside the sample in this run. This is stored-data evidence, not proof
  of a live call or every company setting.
- Video/campaign health returned OK. Unsigned internal checks and unauthenticated
  public propagation requests returned HTTP 401.
- Default API and both consumers are online with zero unstable restarts.
- Authenticated browser: current company has 2/2 matching profiles and 34 video
  references; campaign has matching profiles and zero stored references. AI is
  Deferred. Delivery and configuration-history views render. Legacy history
  entries with unknown actor/date remain an audit-quality gap.
- Browser logs showed one password-manager extension error, not an application
  error. Dashboard screenshot was visually inspected at normal desktop size.
- Billing follow-up: 51 real report-only snapshots, all 51 hashes verified and
  zero invalid tenant/ledger links. Integrity does not prove historical tariff
  correctness or carrier reconciliation. No historical backfill was performed.

## Deployment and concurrent frontend release

Canonical source backup:
`/home/ucaas/backups/projection-verification-cTtwQQ`.

API stage: `/root/deploy-projection-verification-20260918` on 104.
API backup: `/var/backups/unified-projection-verification-paLC3f`.
Only six consumer/API files were installed after preimage and syntax checks.
Only video-identity-consumer, campaign-identity-consumer and default-api restarted.
No customer records, permissions, plans or charging settings were changed.

The isolated frontend build succeeded from three allowlisted source files.
Its publisher refused to overwrite a concurrent release because index.html had
changed. That newer release already incorporated the canonical dashboard source
changes. It was inspected and verified; our rejected publish changed no frontend
files. Do not reapply the old route-only manifest against the newer main bundle.

Observed current frontend:

- index SHA-256: `d8347d7a5bb9d0397d7bb9761f0edd2eab0ec71bfb5ecd14d6def4a3639324dd`
- main: `/assets/index-Da2ZlFJ3.js`
- route: `/assets/company-change-log-WXckGJ7u.js`
- route SHA-256: `3bee01e92d51ce6c6f864f28956f0e463e478fc5c6c075d5b0ac31fead01ec64`

Rollback API entrypoints from the named backup and restart only those three
processes. The new additive modules can remain unused. No data/schema rollback
is needed. Do not restore an old frontend index over the concurrent release.

## Remaining work

Company/office policy verification, PBX/billing runtime reads, live-call tests,
full pagination, additional profile fields, safe scoped repair and lag alerts
remain incomplete. Audit before/after, actor/date/correlation/outcome coverage
and financial reconciliation also remain incomplete. No Dialpad-equivalence
claim is made. The comparison sheet's Lifecycle Audit rows 26 and 29 remain
Partial and were updated with the verified evidence without changing formatting.
