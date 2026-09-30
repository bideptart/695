# Report-only rating evidence

Deployed 18 September 2026 at approximately 10:36 UTC. Canonical sources are in
`/home/ucaas/mycountrymobile-web/backend-patches/plans-billing` on server 215.
Runtime files: `/opt/usage-meter.py` and `/opt/usage_rating_evidence.py` on API host
104. Backup: `/var/backups/unified-usage-evidence-20260918-103603/usage-meter.py`.

## What changed

Newly metered report rows preserve allowlisted source-call attributes, the observed
plan, matched rate/block rules, before/after allowance budgets and rating result.
The JSON has an evidence version, algorithm name and SHA-256 integrity digest.
The digest is an integrity check, not independent tamper-proof storage.

Each report row and snapshot commits together. Duplicate ledger rows never replace
snapshots. A failed snapshot insert rolls the ledger insert back. A named MySQL
lock prevents overlapping meter runs from reading the same allowance budget.
The meter now closes its database connection and releases the lock on exit.

Snapshots explicitly say the inputs were observed when rating ran. They do not
claim an effective-dated tariff was recovered for historical calls. Older ledger
rows are not backfilled or rewritten. The existing rating arithmetic is unchanged.

## Verified

- Live meter preimage matched canonical SHA-256 before deployment.
- 45 existing rating assertions and seven new evidence tests passed.
- Real MySQL temporary-table tests verified commit, duplicate handling and rollback.
  No synthetic rows were inserted into customer usage or financial tables.
- Incremental installer backed up the meter, paused only its timer during file
  installation, performed a dry run, and restored the previously active timer.
- `usage-meter.service` completed with Result=success and ExecMainStatus=0.
  The timer remains enabled and active. Mode remains `report`.
- Initial live snapshot count was zero: no new eligible call had arrived after
  installation. First-real-call capture remains unverified. No historical backfill.

## Safety boundary and next work

No wallet, invoice, entitlement, plan-price or actual charge writes were added.
Do not enable charging based on these tests. Still required: effective-dated price
and plan versions, late/amended CDR reconciliation, precise decimal/block review,
carrier reconciliation, SMS segment evidence and a correlated financial ledger.

For rollback, restore the backed-up meter script with the timer paused. Retain the
append-only snapshot table as evidence; do not drop it or rewrite historical rows.
The extra helper is unused by the original meter and can remain for inspection.
