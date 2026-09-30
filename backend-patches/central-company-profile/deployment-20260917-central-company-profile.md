# Central company profile and tenant policy-store deployment — 2026-09-17

## Outcome

The main `companies` row is now the versioned central owner for the six fields
customers may edit through `/api/company/self`: name, address, city, state,
country and postal code.

A real change now commits four things together:

1. the allowed company fields;
2. an incremented `company_profile_version`;
3. an immutable `company_profile_history` row;
4. a `company.profile.updated.v1` event in `domain_outbox`.

No-change saves create none of those writes. A client that sends a stale
`company_profile_version` receives a conflict instead of silently overwriting a
newer admin save.

The event excludes Stripe customer IDs, tax evidence, plan fields, licenses,
payment methods and transaction history. Those remain separately governed
billing data.

## Platform-wide normalization

Before this deployment, 51 of 70 active companies had the section-based
`company_settings` and `company_settings_history` tables. The other 19 still
depended entirely on lazy creation and legacy fallback behavior.

The dry-run-first bootstrap created only the 19 missing empty table pairs. It
did not edit existing settings or legacy template rows. Final state:

- Active companies: 70.
- Companies with the versioned company-settings store: 70/70.
- Companies with the history table: 70/70.
- Existing current section rows retained: 259.
- Existing section-history rows retained: 633.

## Hierarchy audit

- Active offices/sites: 95.
- Active companies with an office: 70/70.
- Companies without a default office: zero.
- Companies with multiple default offices: zero.
- Active users: 146.
- Users with a broken office reference: zero.
- Users whose office belongs to another company: zero.
- Users with no office assigned: two. They were reported but not automatically
  reassigned because an office change can affect routing and admin scope.

## Dialpad comparison after this phase

| Capability | Unified now | Status |
|---|---|---|
| Central company identity owner | Versioned `companies` row with history and event | Built |
| Company policy store for every customer | Section/version/history tables in all 70 active tenant databases | Built |
| Office records and default office | Present and structurally clean | Built |
| Office-level policy overrides | No general versioned office policy layer yet | Missing |
| User settings | Existing `users.settings` plus central person profile version | Partial |
| Explicit company → office → user resolver | Company rules and user values exist; office policy is not in the chain | Missing |
| Company setting propagation to product consumers | Event contract/outbox is ready; company-profile consumers are not connected yet | Partial |
| Person name propagation | Campaign, PBX and Billing all reconcile 146/146 | Built |

Unified is therefore not yet structurally equivalent to Dialpad. The company
owner and tenant-wide policy foundation are now central and consistent; the
next major gap is the versioned office policy layer and one effective-settings
resolver with explicit precedence and locks.

## Verification

- New company-profile tests: 5 passed.
- Existing central identity tests: 11 passed.
- Campaign consumer tests: 6 passed.
- PBX consumer tests: 7 passed.
- Billing consumer tests: 7 passed.
- Total: 36 passed, zero failed.
- Production no-change check created no history or event.
- Production stale-version check was refused.
- Default API restarted once, is online, and has zero unstable restarts.
- Campaign reconciliation: 146/146 in sync.
- PBX reconciliation: 146/146 in sync, zero orphaned devices.
- Billing reconciliation: 146/146 in sync, zero orphaned billings.

## Deployment and rollback

- Migration: `20260917170000-central-company-profile.js`.
- Canonical patch: `backend-patches/central-company-profile` on server 215.
- Live rollback artifacts:
  `/var/www/prod/default-api/.bak-company-profile-20260917-075302`.
- The company migration is recorded in `SequelizeMeta`. Unrelated pending PBX
  and Billing receipt migrations were not executed by the CLI.
