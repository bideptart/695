# Campaign central-identity deployment — 2026-09-17

## Outcome

Campaign is the first active downstream consumer of the central user-profile
owner. Signed, versioned profile events now update queue member, queue manager
and active agent identity projections by immutable company and user UUID.

Final production reconciliation:

```json
{"checked":146,"in_sync":146,"behind":0,"errors":0}
```

The production delivery ledger contained 146 published central-profile events
and 146 published campaign deliveries. No pending, retry or dead-letter rows
remained. The highest attempt count was six, caused by two legacy users whose
last name was an empty string before that valid legacy shape was supported.

## Production processes

- `campaign-identity-consumer`: online, localhost-only, HMAC-verified.
- `identity-outbox-dispatcher`: online, campaign consumer registered.
- `identity-projection-maintenance`: online, recurring bootstrap and repair.

All three processes are saved in PM2. The existing `default-api` and
`campaign-api` processes remained online and were not restarted for this
consumer deployment.

## Verification

- Central identity tests: 11 passed, 0 failed.
- Campaign consumer tests: 6 passed, 0 failed.
- Consumer health endpoint: `status=ok`.
- First supervised maintenance cycle: zero new bootstrap candidates, 146 in
  sync, zero behind, zero errors.
- Outbox: 146 published.
- Campaign delivery ledger: 146 published.

## Drift found and corrected during rollout

1. The initial bootstrap dry-run found a MySQL collation mismatch. The query
   was corrected to compare immutable UUIDs as binary; the failed dry-run made
   no writes.
2. Two legacy profiles had an empty last name. Validation was widened only for
   empty first/last strings; field type and length validation remain enforced.
3. Legacy campaign queue saves rebuild embedded agent/member snapshots and can
   omit `profile_version`. Reconciliation now replays drifted users
   sequentially, avoiding concurrent updates to the same Mongo queue document.
4. Two users were created while rollout was in progress. The recurring
   bootstrap detected them and produced their current-version events, proving
   that the safety net covers future users even before every user-creation path
   emits directly.

## Scope and remaining gaps

This phase centralizes active campaign queue/agent identity projections. It
does not rewrite historical campaign records, change membership or routing, or
make campaign a profile owner. PBX/SIP and billing consumers are still missing.
Company/office/user policy precedence and bulk policy propagation are also not
implemented yet. Those remain required before claiming Dialpad-equivalent
central command structure.
