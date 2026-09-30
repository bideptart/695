# PBX central-identity deployment — 2026-09-17

## Outcome

PBX/SIP is the second independently tracked consumer of central user-profile
versions. It stores no copied person name. The current user row remains the
only name owner, while `pbx_identity_receipts` records version acknowledgement
and device-integrity evidence.

Final production reconciliation:

```json
{"checked":146,"in_sync":146,"behind":0,"errors":0,"orphaned_devices":0}
```

Both registered consumers had 146 published deliveries:

- Campaign: 146 published.
- PBX: 146 published.

PBX receipt state contained 146 current receipts, all with integrity `ok`.

## Why PBX does not copy names

- FreeSWITCH XML directory queries the current `users` row for every
  authentication and call lookup.
- Desk-phone provisioning reads the current user's first and last name.
- Browser SIP call headers use the refreshed central signed-in user context.
- Call-history presentation resolves extension labels against current users.

The consumer independently proves receipt and validates device ownership and
login structure without creating a second name database.

## Device audit

- Active users: 146 across 70 companies.
- Physical SIP devices: 12 across seven companies.
- Assigned devices: nine.
- Orphaned assigned devices: zero.
- Cross-company assignments: zero.
- Device login/owner extension mismatches: zero.

## Verification and rollout finding

- Central identity tests: 11 passed.
- Campaign identity tests: six passed.
- PBX identity tests: seven passed.
- Total: 24 passed, zero failed.
- PBX health endpoint: `status=ok`, storage mode
  `version_receipt_only`.
- FreeSWITCH directory service remained active.
- A 60-event concurrent idempotent replay completed 60/60 successfully with
  no new consumer errors.

During the initial 146-event backfill, 46 first attempts hit MySQL gap-lock
deadlocks because missing receipt rows were selected with `FOR UPDATE` before
concurrent inserts. The dispatcher safely retried them and all published. The
consumer was then changed to READ COMMITTED without the missing-row gap lock.
The 60-event concurrent replay verified the correction.

One scheduled maintenance scan overlapped the intentional consumer restart and
could reach only 54 users before 92 requests failed. The next and subsequent
full scans returned 146/146 in sync with zero errors; no data repair was needed.

## Production processes and safety

- `pbx-identity-consumer`: online on localhost port 3032.
- `identity-outbox-dispatcher`: online with Campaign and PBX registered.
- `identity-projection-maintenance`: online with Campaign and PBX checks.
- Root-only dispatcher configuration was backed up before PBX registration.
- The previous maintenance script and first PBX server version were backed up.
- `default-api`, `campaign-api`, and `fs-directory-manager` were not restarted.

## Remaining PBX limitation

Switch call identity updates on the next directory lookup and browser calls use
the current central name. A physical handset's locally displayed account label
updates when it next fetches provisioning, currently within a 60-minute cycle,
or after a manual resync/reboot. A vendor-aware immediate `check-sync` push can
be a later enhancement; this rollout did not send unsolicited device commands.
