# Centralized office management

This package adds the company-wide office controls that were still missing from
Unified's company → office → person hierarchy.

## Delivered contract

- `POST /api/site/policy/company` returns all saved office-policy sections for
  the signed-in administrator's company only.
- `POST /api/site/policy/bulk` accepts one command containing up to 300 unique
  office/section updates.
- Every update still uses its office section's expected version, immutable
  history row and outbox event.
- A stale or invalid office is reported per target; it cannot hide updates that
  were accepted for other offices.
- Every event in one command shares a correlation ID for audit reconstruction.
- Company locks remain authoritative.
- Voicemail office rows are still sanitized to voicemail-to-text only; PINs and
  shared-mailbox recipients are never exposed by the company listing.

The Location management UI consumes the two endpoints to show recording,
transcription and AI state/source, filter offices, select all visible offices,
apply bulk changes and export the same policy columns to CSV.

The live artifacts in this package were derived from the exact production API
files, not from the older office-policy build. This preserves the later
voicemail PIN rollout routes and service integration.

