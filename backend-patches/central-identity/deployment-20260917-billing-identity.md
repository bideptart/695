# Billing central-identity deployment — 2026-09-17

## Outcome

Billing is the third independently tracked consumer of central person-profile
versions. It stores no copied person names and never rewrites financial history.
`billing_identity_receipts` records the acknowledged profile version and checks
that person-linked transactions remain in the user's company.

Final production reconciliation:

```json
{"checked":146,"in_sync":146,"behind":0,"errors":0,"orphaned_billings":0}
```

All three consumers had 146 published deliveries:

- Campaign: 146.
- PBX: 146.
- Billing: 146.

Billing had 146 current receipts, all with integrity `ok`.

## Existing billing audit

- Billing records: 375 across 76 companies.
- Person-linked records: 239 across 72 user UUIDs.
- System/company-level records with no user UUID: 136; these are valid.
- Active-user transactions represented in current receipts: 206.
- Orphaned person references: zero.
- Cross-company person/transaction mismatches: zero.
- Active companies: 70.
- Companies with a Stripe customer token: 53.

Purchase snapshots contained product, price, plan, DID and license keys. They
did not contain copied person-name fields.

## Identity boundary

Person profile changes and financial history are separate concerns. Billing
transactions retain immutable `user_uuid`/`company_uuid` references. Current
administrative user labels are joined from the central user; historical charges
are not altered after a rename.

Company legal name, tax address, invoice email and Stripe customer identity are
company-level billing settings. This deployment did not update Stripe or infer
that the person who first added a card is the company's legal billing contact.
Those fields need a company-profile owner and company event contract.

## Verification

- Central identity tests: 11 passed.
- Campaign identity tests: six passed.
- PBX identity tests: seven passed.
- Billing identity tests: seven passed.
- Total: 31 passed, zero failed.
- Billing health: `status=ok`, `identity_storage=version_receipt_only`,
  `history=immutable`.
- Initial Billing backfill: 146/146 published on the first attempt.
- Concurrent idempotent replay: 60/60 succeeded, zero consumer errors before
  and after.

## Production safety

- `billing-identity-consumer` binds only to localhost port 3033.
- Dispatcher configuration and the prior maintenance entrypoint were backed up.
- Secrets remain root-only and were never printed.
- `default-api`, `campaign-api`, FreeSWITCH and Stripe were not restarted or
  mutated for this phase.
- The dispatcher and maintenance worker now supervise Campaign, PBX and Billing.
