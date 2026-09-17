# Central propagation dashboard

This package adds a tenant-scoped read model over the existing transactional
outbox and delivery-receipt tables. It does not claim that an outbox row is
successful merely because every currently configured consumer replied. The
expected product map is evaluated separately, so missing Video, AI, Campaign,
PBX or Billing integrations remain visible as coverage gaps.

The existing Company → Change log screen becomes **Change and propagation
log** with two views:

- Delivery: system cards, coverage map, recent events, per-product receipts,
  correlation IDs, filters, refresh and CSV export.
- Configuration history: the previous company settings, security and general
  audit history unchanged.

The endpoint is `POST /api/site/policy/propagation`, requires an authenticated
administrator with Site view permission, clamps reads to 250 events, filters
by `tenant_id`, and returns only safe event labels/fields rather than raw
payloads.

Production deployment evidence, checks, backups and the remaining integration
gaps are recorded in `deployment-20260917.md`.
