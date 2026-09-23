# Unified Central Command — completion record

Date: 18 September 2026  
Scope: every existing and future company  
Canonical source: `/home/ucaas/mycountrymobile-web` on server 215

## Outcome

The Central Command programme from the Unified-vs-Dialpad comparison is built
and deployed. Identity, company profile, and office policy each have one owner,
versioned transactional history, a transactional outbox, required consumers,
retry/dead-letter handling, reconciliation, and an admin propagation view.

This means the foundation did not require waiting 1–3 calendar weeks. The work
was completed as concentrated engineering time by reusing the existing Unified
services and adding narrowly scoped contracts, consumers, proofs, and rollout
packages. Calendar time would still be appropriate for optional customer UAT,
external-provider certification, and observing production traffic over time.

## Original comparison — current state

| Area | Current state | Production evidence |
| --- | --- | --- |
| Hierarchy | Working | Canonical company → office → user evaluator with provenance and lock semantics. |
| Identity owner | Working | Central writer owns five profile fields; Admin People, SCIM, CRM, and future-user creation use it. |
| Profile propagation | Working | PBX, Video, Campaign, AI, and Billing are required consumers; dashboard shows no missing systems. |
| Policy precedence | Working | Company → office → user, with unconfigured values preserving the user and explicit source metadata. |
| Central office administration | Working | Company & Locations uses the canonical site inventory and policy APIs. |
| Bulk office changes | Working | Preview-first, all-target validation, UUID idempotency, correlation, replay protection, and immutable audit. |
| Audit log | Working for central commands | Identity, company, and office changes retain version, actor, before/after, event, and correlation evidence plus delivery state. |
| Event contract/outbox | Working | Three transactional event types have active dispatchers and per-consumer delivery ledgers. |
| Retry/dead-letter | Working | Bounded exponential retry, failed-delivery visibility, replay, and reconciliation are active. |
| Video identity | Working | 147/147 current profiles matched; 923 stored references checked with zero mismatch. |
| PBX identity | Working | Receipt/integrity consumer is healthy and reads authoritative identity/policy/company owners. |
| Campaign identity | Working | Consumer is healthy; 1,130 stored references checked with zero mismatch. |
| Billing propagation | Working with immutable-history rule | Billing stores version/integrity receipts and never rewrites historical financial snapshots. |
| Reconciliation | Working | Read-only all-tenant verification covered 71 companies and all 147 active users with zero unverified users. |
| All-customer rollout | Working | Existing tenants were backfilled/reconciled; model hooks atomically create version-1 events for every future company and user. |
| AI | Working | AI consumes identity, company, office transcription, and AI-monitoring events; no deferred systems remain. |

## Required consumer coverage

| Central fact | Required consumers | Missing |
| --- | --- | --- |
| User profile | PBX, Video, Campaign, AI, Billing | None |
| Company profile | PBX, Video, Campaign, AI, Billing | None |
| Office phone rules | PBX | None |
| Office transcription and AI | PBX, AI | None |

All five localhost consumers report healthy: Campaign (3031), PBX (3032),
Billing (3033), Video (3034), and AI (3035). `default-api` and the AI consumer
are online with zero unstable restarts.

## Final owner-bypass audit

- `site_policy_sections` is written only by `SitePolicyService`.
- Company profile updates from tenant self-service and the legacy platform-admin
  editor use `writeSelfCompany`.
- User profile updates from self-service, Admin People, SCIM, and the older CRM
  editor use `writeSelfProfile` and tenant scope.
- Company and User model `afterCreate` hooks write version-1 history/outbox rows
  in the caller's SQL transaction, covering future signup/admin creation paths.
- Billing, plan, license, account e-mail, status, telephony assignment, and role
  fields remain separate owners and are not incorrectly broadcast as profile
  changes.

## Verification summary

- Central identity: 15 tests passed.
- Central company profile: 9 tests passed.
- Central office policy: 20 tests passed.
- AI consumer: 19 tests passed.
- Broader propagation/non-AI regression: 26 tests passed.
- All-tenant stored projection audit: 71 tenants, 147 users, zero unverified
  users, zero profile/reference mismatches.
- Dashboard: no deferred systems, no missing required consumers, zero AI
  pending/failed/coverage gaps for the checked tenant.
- Forced-rollback proofs showed company updates, company creation, user updates,
  user creation, and bulk office commands create their owner/history/outbox
  evidence atomically and retain no data after rollback.

## Deliberately outside this completion claim

This record completes the Central Command comparison, not every unrelated item
in the wider platform audit. Historical invoices remain immutable, external
providers such as Google remain explicitly unmanaged unless credentials and a
sync contract are supplied, and a real customer phone call/meeting is an
acceptance observation rather than a missing Central Command implementation.

No existing role assignment, customer policy value, PIN, invoice, or historical
record was changed by the verification proofs.
