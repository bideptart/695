# Central transactional write proof — 18 September 2026

Status: deployed and verified on 18 September 2026.

## Defect corrected

The profile, company and office owner services built correct atomic transactions,
but each bound an ISO-8601 timestamp directly into a strict MySQL DATETIME history
column. A production-derived rollback test proved that office history insertion
failed with `ER_TRUNCATED_WRONG_VALUE`, rolling back the entire save.

Each service now keeps the ISO timestamp in the event contract and binds the same
UTC instant as `YYYY-MM-DD HH:mm:ss.SSS` for its immutable history row.

## Verification

The real production services were run against existing owner rows with their
transaction functions wrapped to force rollback after inspecting uncommitted
state. No customer mutation was retained.

For each of identity profile, company profile and office policy, verification
proved inside one transaction:

- the owner row changed and its version incremented exactly once;
- one immutable history row held before and after evidence;
- the actor was recorded;
- one pending outbox row existed;
- owner, history and outbox versions matched; and
- history and outbox correlation IDs matched the service result.

After forced rollback, the owner values and versions matched their preimages and
the proof event had zero history and zero outbox rows. The office proof also
confirmed its newly inserted current policy row was absent.

Test suites:

- central identity: 11 passed;
- central company profile: 5 passed;
- central office policy: 20 passed.

The first identity probe intentionally passed an overlong internal job title and
the database rejected it before history. Public requests already pass through
`sanitiseSelfProfile`, whose 30-character maximum matches `users.job_title
VARCHAR(30)`; the successful proof used a schema-valid value.

## Deployment

- Runtime: `/var/www/prod/default-api` on `104.194.8.181`.
- Identity/company backup:
  `/var/backups/unified-profile-history-timestamps-20260918-1835`.
- Office backup:
  `/var/backups/unified-office-history-timestamp-20260918-1829`.
- Only `default-api` was reloaded. It returned online at restart count 152 with
  zero unstable restarts after the final identity/company rollout.
- Exact installed artifacts are listed in `SHA256SUMS`.

No customer settings, profile values, company values, office policies, roles,
PINs, history rows or outbox events were retained by the verification.
