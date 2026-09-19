# Central policy registry v3 and office contracts — 18 September 2026

Status: deployed and verified on 18 September 2026.

## Outcome

- Registry v3 declares the company, office and user owner for every governed
  policy field and the non-operative default (`apply: false`, `locked: false`,
  preserve the user's value).
- `regional` is no longer accepted from `site_policy_sections`. The location
  record (`sites.timezone`) is the sole office-level clock owner, while the
  office policy keeps only the opening-hours schedule.
- Six office-section contracts declare their policy keys and complete accepted
  root fields. The save path rejects arrays, unknown/foreign root fields,
  malformed rule flags, invalid toggle values, unsafe JSON shapes and payloads
  larger than 64 KiB before opening a database transaction.
- Private voicemail PIN fields cannot be stored in an office rule. Existing
  voicemail-to-text behavior remains supported.
- The authenticated policy catalogue now includes the office-section contracts.

No customer settings, policy rows, roles, PINs or history rows were changed by
this rollout.

## Verification

- Central hierarchy suite: 20 passed, zero failed.
- Production-derived backend bundle compiled successfully.
- The generic build output was deliberately not installed for the controller or
  service because it lacked newer production voicemail-PIN rollout methods. The
  two validation edits were instead rebased onto exact live artifacts, and the
  reviewed diff preserved those methods and the live `auth` parameter.
- Runtime checks accepted representative recording and opening-hours payloads.
- Runtime checks rejected `operational_hours.regional` and
  `voicemail_pin.value` with HTTP-layer status 400 before database access.
- A production-derived forced-rollback proof initially found that strict MySQL
  rejected the ISO event timestamp for `site_policy_history.created_at`. The
  save path now keeps ISO-8601 in the event payload and binds the same UTC instant
  in MySQL DATETIME format for history.
- After that correction, the real office save service produced one current row,
  one immutable history row and one pending outbox row inside a single transaction.
  All were version 1, history and outbox shared the returned correlation ID, and
  actor/before/after evidence was present. The proof then deliberately rolled
  back and confirmed zero current, history or outbox rows remained.
- Public unauthenticated `POST /api/site/policy/catalog` returned HTTP 401.
- PM2 `default-api` returned online after one reload at restart count 150 with
  zero unstable restarts.

## Deployment evidence

- API runtime: `/var/www/prod/default-api` on `104.194.8.181`.
- Runtime backup: `/var/backups/unified-policy-contracts-v1-20260918-1823`.
- Timestamp-fix backup:
  `/var/backups/unified-office-history-timestamp-20260918-1829`.
- An earlier single-file registry-v3 backup is retained at
  `/var/backups/unified-policy-registry-v3-20260918-1818`.
- Installed files and hashes are recorded in `SHA256SUMS`.

## Remaining Phase 1 work

Nested product-specific values still use their established schemas; the new
contract governs ownership, root shape, flags and safety limits. Phase 1 is not
complete until every non-AI policy reader/writer is inventoried and migrated to
the effective resolver, and real profile/company/office saves have retained
before/after history and correlation evidence.
