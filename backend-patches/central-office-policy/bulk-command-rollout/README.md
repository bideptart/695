# Central office bulk-command hardening — 18 September 2026

Status: backend and frontend deployed and verified.

## What changed

- `POST /api/site/policy/bulk/preview` validates every proposed office/section,
  its schema, tenant ownership and optimistic version without writing current
  state, history or outbox rows.
- A valid `x-correlation-id` UUID is now an idempotency key for each target in a
  bulk command. Repeating the same target/value returns the original event as a
  replay even if the submitted version is now stale.
- Reusing that key for a different value is refused with HTTP 409.
- The admin web client generates one correlation UUID, previews first, applies
  nothing if any target needs review, and uses the same UUID for the save.

## Production proof

The runtime service was exercised against a real active office. The write was
wrapped in a deliberately rolled-back database transaction.

Observed:

```json
{"preview_no_writes":true,"first_changed":true,"replayed":true,"same_event":true,"mismatch_status":409,"inside_transaction":{"history_count":1,"outbox_count":1},"after_rollback":{"history_count":0,"outbox_count":0}}
```

This proves preview made no evidence rows, an identical retry reused one event,
a different payload with the same command ID was rejected, and forced rollback
left no customer policy, history or outbox mutation.

## Verification and deployment

- Central office policy tests: 20 passed, 0 failed.
- Production-derived backend bundle: TypeScript compile and runtime require
  checks passed.
- Live service/controller/route passed `node --check`.
- Unauthenticated preview request returned HTTP 401.
- The four existing voicemail-PIN rollout routes remained present.
- `default-api` returned online with zero unstable restarts.
- The active production web graph references
  `site-policy-api-CkKVrU9h.js` and `location-management-_PmXlYoX.js`; both
  contain the preview workflow and returned HTTP 200 from the public site.
- Runtime backup: `/var/backups/unified-bulk-command-20260918-1328`.

The exact installed artifacts are in this directory. `verify-runtime.cjs` is the
forced-rollback proof and intentionally retains no production writes.
