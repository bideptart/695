# Central office policy and resolver deployment — 2026-09-17

## Outcome

Unified now has an explicit, versioned company → office → user policy hierarchy
for the eight governed user-setting fields represented by six safe office
sections.

The resolver order is:

1. company provides the base value;
2. office overrides company when company is not locked;
3. user overrides office when neither higher level is locked.

Company locks outrank office locks. A lock with `apply: false` preserves the
user's current material value but makes it read-only. New office locks enforce
by default; the existing company-lock report/enforce rollout is unchanged.

## Office policy scope

Allowed office sections:

- `voicemail_pin`;
- `recording`;
- `transcription`;
- `ai_call_monitoring`;
- `display_number`;
- `operational_hours` (business hours and regional settings).

Company security, roles, permissions, billing, Stripe, plans and legal identity
are rejected at office scope.

## Versioning, history and propagation

Every office section has its own immutable UUID and version. Saving requires
the version the administrator read. A conflict returns 409.

A real change commits the current row, immutable history and an
`office.policy.updated.v1` outbox event in one database transaction. A
no-change save creates no history or event.

Production started with zero office policy rows. No customer setting was
invented or copied during deployment.

## Runtime integration

- New users are seeded in company → office → explicit administrator order.
- Non-admin user-setting writes check the target user's company and office
  locks.
- The resolver reports each field's value, source, lock owner and editability.
- Users without an office resolve normally with `office_policy_source: none`.
- Site lookup is tenant-scoped; a missing or another-company site returns 404.

Endpoints under `/api/site/policy`:

- `POST effective`;
- `POST effective/user/:uuid`;
- `POST list/:site_uuid`;
- `POST get/:site_uuid`;
- `POST save/:site_uuid`;
- `POST history/:site_uuid`.

## Verification

- Office-policy tests: 10 passed.
- Full central identity/company/office suite: 46 passed, zero failed.
- Resolver production smoke test succeeded for a site-assigned user and an
  unassigned user.
- Explicit precedence returned: `company`, `office`, `user`.
- Governed fields returned: eight.
- Tenant-isolation check returned 404.
- Office policy/current/history/event rows after read-only verification: zero.
- Campaign identity: 146/146 in sync.
- PBX identity: 146/146 in sync, zero orphaned devices.
- Billing identity: 146/146 in sync, zero orphaned billings.
- Default API is online with zero unstable restarts and no new error-log entry.

## Deployment safety

The source mirror's large `UserController` and live `CompanyPolicyService`
differed because production contains newer fixes. They were not overwritten.
The deployment was derived from the exact live artifacts and patched only the
office integration points, preserving invite behavior, transcription seeding,
company-policy failure caching and health reporting.

- Migration: `20260917190000-central-office-policy.js`.
- Canonical source: `backend-patches/central-office-policy` on server 215.
- Live rollback directory:
  `/var/www/prod/default-api/.bak-central-office-policy-20260917-084626`.

## Remaining Dialpad gaps

The backend hierarchy, versions, locks, audit history and resolver are built.
Unified is not fully equivalent yet because:

- the admin website does not yet expose office policy editing and source badges;
- company and office outbox events do not yet have product-specific consumers;
- existing company settings outside the governed user fields remain correctly
  company-only rather than inheritable office policies.
