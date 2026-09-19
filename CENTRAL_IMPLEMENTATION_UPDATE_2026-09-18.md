# Unified central implementation update

This is a coordination record. Canonical source is on server 215 at
`/home/ucaas/mycountrymobile-web`. Application updates apply to existing and future
companies. This file contains chronological rollout notes; later work activated AI
and completed the Central Command comparison.

> Final update: AI is no longer deferred. The Central Command comparison is
> complete; see `CENTRAL_COMMAND_COMPLETION_2026-09-18.md` for the final
> deployed matrix and verification. The historical notes below are preserved
> as a chronological rollout record.

## Implemented and deployed on 18 September

| Area | Deployed change | Verification | Still incomplete |
| --- | --- | --- | --- |
| Central policy | Registry v2 scope enforcement, lock-only role metadata, accurate absent-policy reporting, PIN-safe effective-policy responses | 17 policy tests; deployed read-only samples from 3 tenants; cross-tenant user lookup denied | Complete schema/default validation and every product reader/writer migrated |
| Audit privacy | Recursive redaction for request logging, service writes and historical reads | 5 pure tests plus service integration; existing stored history not rewritten | Universal transactional before/after, outcome and correlation coverage |
| Propagation evidence | 5-minute dispatcher freshness, explicit AI deferral, signed read-only video/campaign stored-name and version checks, refreshed dashboard | 71 companies, 147 active users, 907 video references and 1,112 campaign references matched; no users outside the sample in this run; signed-in dashboard verified | Live-call behaviour, other profile fields and company/office settings, larger-tenant pagination, repair controls and SLO alerts |
| Usage rating evidence | Append-only hashed observed-input snapshots alongside new report rows, transaction rollback and duplicate protection | 51 real report-only snapshots captured; all 51 hashes passed and no invalid tenant/ledger links; previous rating and MySQL transaction tests passed | Historical tariffs, replaying saved rating inputs, late CDRs, carrier reconciliation, financial posting and customer usage UI |

The central regression suite totals 35 tests. API public catalogue and voicemail
adoption routes rejected missing auth. No signed-in browser mutation was performed.
Billing remains report-only. The initial empty snapshot table now has real capture
evidence, but integrity is not financial reconciliation. No prices, role
assignments, PINs, old financial records or AI runtime settings were changed.

## Follow-up verification and dashboard build

- Added 26 passing verification tests and ran 14 existing consumer/dashboard
  regressions. Frontend targeted ESLint and `tsc -b` passed.
- Deployed six narrowly scoped consumer/API files; PM2 default-api, video and
  campaign consumers returned online with zero unstable restarts. Both unsigned
  internal verification requests and unauthenticated public dashboard requests
  were rejected with HTTP 401.
- The dashboard checks at most 25 newest active users per company and caches
  results for 60 seconds. Counts disclose users outside the sample. This run
  covered all 147 active users across 71 companies, but larger future companies
  need pagination. Checks compare first/last/display names and profile versions,
  not every profile field or live call behaviour.
- The signed-in company showed 2/2 profiles, 34 video references and zero name
  mismatches. Campaign had matching profiles but no copied references for that
  company; this is not campaign-call proof. Configuration history still rendered,
  including older entries with unavailable actor/date metadata.
- A concurrent frontend release changed the live index while our isolated
  publisher was preparing. Our preimage guard correctly refused publication;
  no older frontend bundle was overwritten. The newer release already included
  these canonical source changes, and the actual live dashboard was visually
  verified. Browser logs contained one browser-extension error, not a dashboard
  application error.
- Live route: `company-change-log-WXckGJ7u.js`, SHA-256
  `3bee01e92d51ce6c6f864f28956f0e463e478fc5c6c075d5b0ac31fead01ec64`.
- The existing Google comparison's Lifecycle Audit rows 26 and 29 were updated
  again with the new evidence. Both stay Partial. Eight content cells changed;
  formatting, validation, links, status and neighboring values were preserved.

## Rollout records

### Audit-history completeness — deployed and verified

- Fixed the history metadata contract in canonical source: the tenant API records
  `changed_at/changed_by/changed_by_name`, but the UI expected `updated_*`. Added
  compatible aliases and a frontend fallback. This corrects a display mismatch;
  genuinely absent historical metadata is not invented.
- Added secret redaction to historical company-setting reads without modifying
  saved settings or history. Added an admin/permission-guarded, tenant-scoped
  central timeline for the existing user/company/office transactional histories.
- Added central version, event, subject and correlation evidence to the history
  view and CSV; cursor paging for central events; explicit partial-read warnings;
  and formula-safe CSV cells. Central commits remain distinct from delivery.
- Verification: 15 backend contract tests, 40 frontend helper tests, targeted
  ESLint, full `tsc -b` and tracked-file whitespace checks passed. A MySQL fixture
  with temporary tables passed mixed-collation, cross-tenant and cursor/timestamp
  tie scenarios at page sizes 1/2/3/5. No customer rows were written.
- The read-only probe succeeded across 71 active companies. All three central
  transactional history tables currently contain zero retained events. Real
  write-to-history behavior therefore still needs proof; this is not full audit
  coverage or a retroactive reconstruction of previous edits.
- The first production rollout was rejected before execution. The user then
  replied `next` to the explicit deployment approval question. The approved
  rollout installed only five backend files with hash guards and backups, and
  reloaded default-api and tenant-api once. Both are online at restart counts
  148 and 17 with zero unstable restarts; all five deployed hashes match.
- The public timeline endpoint rejects unauthenticated requests with HTTP 401.
  The deployed reader succeeded for all 71 active companies and returned zero
  retained central events. This does not prove actual update-to-history writes.
- A concurrent frontend release already included the canonical history screen;
  this task preserved it rather than publishing over it. The signed-in public
  page loaded without a partial-source warning. Five rule-history rows now show
  Sajid Kapadia, recorded dates and version 1. Central paging correctly stays
  disabled with zero events. Delivery and stored-name verification still render.
- Live frontend route observed: `company-change-log-CfGD1-IC.js`, SHA-256
  `d8329c68c3f68747ac263441baddeae15e392d30b3a594deb0e38ee2187d17be`.
- Lifecycle Audit row 27 in the existing Google comparison was updated in five
  content cells (E/G/H/K/N). It stays Partial. Readback verified the status,
  formatting, links and 51 neighboring/header cells were unchanged. The native
  row was visually checked at 100% zoom. No extra workbook was created.
- Canonical patch package:
  `/home/ucaas/mycountrymobile-web/backend-patches/audit-history-completeness/`.
  Source backup: `/home/ucaas/backups/audit-history-P7N1Yl`.
- Runtime backup: `/var/backups/unified-audit-history-fRedoo` on server 104.
- Next audit action: verify real profile/company/office save paths retain
  transactional history and outbox evidence, then add before/after and correlation
  contracts to uncovered admin changes. Do not fabricate old history. AI remains
  deferred and billing remains report-only; no customer settings or roles changed.

- Central sources and manifests: `backend-patches/central-hardening/`.
- Policy source: `backend-patches/central-office-policy/`.
- Audit source: `backend-patches/default-api/audit-trail/`.
- Propagation source: `backend-patches/propagation-dashboard/`.
- Billing source and rollout record: `backend-patches/plans-billing/rating-evidence-deployment.md`.
- API first backup: `/var/backups/unified-central-hardening-2026-09-18T10-25-39-517Z`.
- Resolver follow-up: `/var/backups/unified-central-hardening-2026-09-18T10-40-20-091Z`.
- Meter backup: `/var/backups/unified-usage-evidence-20260918-103603`.
- Verification API backup: `/var/backups/unified-projection-verification-paLC3f`.
- Verification canonical-source backup:
  `/home/ucaas/backups/projection-verification-cTtwQQ`.

The existing Google comparison's Lifecycle Audit rows 25–27 and 29 were updated.
All remain Partial. Existing layout and status cells were preserved.

## Next implementation sequence

1. Finish a complete non-AI policy key/schema/owner/consumer matrix and centralize
   remaining setting readers and writers without changing authorization roles.
2. Extend stored-name probes to live PBX/billing reads and company/office settings;
   add full pagination, tenant-scoped repair commands and alerts.
3. Add correlated transactional audit contracts to uncovered admin mutations.
4. Replay saved usage snapshots, introduce effective-dated tariff/plan rules, handle
   late/amended CDRs, reconcile provider records and build the financial ledger.
5. Continue through the audited entitlement, onboarding, security and product gaps.
   Do not treat a passing component test or receipt as full product equivalence.

No background automation was created. Continue in the existing task under the
user's existing authorization; routine clarification is not required.
