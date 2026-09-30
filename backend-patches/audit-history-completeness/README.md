# Central audit history — 18 September 2026

Status: deployed and verified on 18 September 2026 after the user's `next` reply
to the explicit production-rollout approval request. Five scoped backend files
were installed with backups. Only default-api and tenant-api were reloaded.
The matching frontend was already included by a concurrent release and was
verified signed in; this task did not overwrite that newer frontend.

## Scoped changes

- Fix the company-history contract: keep `changed_at/changed_by/changed_by_name`
  and add `updated_*` aliases. The frontend also accepts the original field names.
- Redact secret-bearing historical settings on read. Do not alter current
  settings, stored history, PINs, role assignments or write behavior.
- Add authenticated, administrator/permission-guarded `GET /api/audit/timeline`.
  Company identity is taken only from `req.auth.company_uuid`. Each SQL source has
  its own tenant predicate. No public history write/delete route is added.
- Read the existing `identity_profile_history`, `company_profile_history` and
  `site_policy_history` records. Stable, bounded cursor pagination includes source,
  event and exact database timestamp. Profile field allowlists and recursive
  redaction apply before returning data. Normalize mismatched SQL collations in
  the read projection only; do not migrate customer tables.
- Display central history, version, subject, event and correlation alongside the
  existing history. Expose source-read failures and paging limits. Distinguish
  known empty before-values from legacy values that were never recorded. CSV
  exports include evidence and neutralize formula prefixes.

## Evidence and limits

- 15 backend unit/contract tests passed, including tenant scope, permissions,
  pagination, read failures, redaction and history metadata aliases.
- 40 frontend helper tests passed. Targeted frontend ESLint and full `tsc -b`
  passed; the reviewed tracked-file diff passed whitespace checks. This is source
  verification, not a production frontend bundle or browser-behavior check.
- A read-only query succeeded for all 71 active companies. All three retained
  central transactional history tables contained zero rows at the time of this
  check. This is NOT evidence of end-to-end history recording for real updates.
- Session-local MySQL TEMPORARY tables tested three collations, two tenant scopes,
  identical timestamps/event IDs across sources, exact large versions and cursor
  page sizes 1/2/3/5. The fixture passed and temporary tables were dropped. No
  customer rows or persistent schemas were changed.
- The first rollout attempt was rejected before execution. After user approval,
  all five deployed hashes matched the release manifest. Default-api / tenant-api
  are online at restart counts 148 / 17, with zero unstable restarts.
- Public `GET https://api2.mycountrymobile.com/api/audit/timeline` without auth
  returned HTTP 401. The deployed reader succeeded for all 71 active companies.
  No central events were retained at verification time.
- Signed-in public history loaded without a partial-source warning. Five existing
  company-rule rows now show Sajid Kapadia, 17 September 2026 12:37 (browser local
  time), and version 1. Central history correctly shows zero events and disabled
  paging controls. Delivery and stored-name verification still render. No customer
  settings were changed through the browser.
- AI remains deferred. Billing stays report-only. This does not provide universal
  action coverage, an immutable external audit archive, full retention/export,
  delivery confirmation or live-call proof. Legacy sources remain sampled at 50
  rule versions per section and 200 general audit events on each central page.

## Sources and checks

New reader/controller: `../default-api/audit-trail/{services,controllers}/CentralAuditHistory*.js`.
Router: `../default-api/audit-trail/routers/auditRoute.js`.
Tenant source: `../company-settings/tenant-api/src/repositories/CompanySettingsRepository.ts`
and `../company-settings/tenant-api/src/helpers/auditRedaction.js`.
The scoped tenant runtime snapshot lives under `tenant-api/dist/` here; it preserves
live-only drift elsewhere in the service. Never deploy the entire old tenant tree.

From the canonical project:

```sh
AUDIT_ROUTE=backend-patches/default-api/audit-trail/routers/auditRoute.js \
TENANT_REPOSITORY=backend-patches/audit-history-completeness/tenant-api/dist/repositories/CompanySettingsRepository.js \
node --test backend-patches/default-api/audit-trail/tests/central-history.test.cjs
node_modules/.bin/eslint src/lib/change-log.ts src/lib/central-audit-api.ts src/pages/admin-settings/company/company-change-log.tsx
node_modules/.bin/tsc -b
```

Verification scripts `probe-runtime.cjs` and `mysql-fixture.cjs` run on server 104
from `/var/www/prod/default-api` so its existing database configuration is used.
Set `CENTRAL_AUDIT_SERVICE` to the absolute staged service path. The first only
reads; the second writes only isolated temporary tables. Never print credentials.

## Verified rollout

Canonical backup: `/home/ucaas/backups/audit-history-P7N1Yl` (12-file initial source
manifest). Two later tested source follow-ups corrected SQL collations and CSV
lint. `install-runtime.cjs` verifies exact production preimages and installs only
five reviewed API files. It has now been executed once; its original preimage
guards will reject a repeat against the new live files.

Runtime backup and manifest: `/var/backups/unified-audit-history-fRedoo` on server
104. Both APIs were reloaded once. No switch, campaign, video, AI or billing-meter
service was reloaded. No database schema or customer records were changed.

Observed frontend main: `index-DRNzOdr_.js`. History route:
`company-change-log-CfGD1-IC.js`, SHA-256
`d8329c68c3f68747ac263441baddeae15e392d30b3a594deb0e38ee2187d17be`.
It includes the canonical history source from this batch. Browser checks verified
both Delivery and Configuration history on the public site.

The existing comparison's Lifecycle Audit row 27 was updated in E/G/H/K/N only.
Its Partial status, source hyperlink, formatting and neighboring cells were
preserved and read back. The native Google-rendered row was visually checked at
100% zoom. No replacement workbook or extra sheet was created.

Next audit gap: prove actual profile/company/office writes create retained
transactional history and add before/after + correlation contracts to uncovered
mutations. Never backfill invented actors, timestamps or before-values.
