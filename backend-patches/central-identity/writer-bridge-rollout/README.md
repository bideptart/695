# Central profile legacy-writer bridge — 18 September 2026

Status: deployed and verified.

## Outcome

Every discovered live profile mutation path now uses the authoritative central
profile writer:

- Admin People `UserController.update` sends first name, last name and job title
  to `writeSelfProfile` instead of writing those columns directly.
- SCIM replace/patch sends first name and last name to `writeSelfProfile` with
  actor type `scim`; account e-mail and lifecycle remain separate account data.
- The older CRM user editor now sanitizes and tenant-scopes profile updates,
  then calls `writeSelfProfile`; its telephony, settings and role fields remain
  separate.
- A model-level `User.afterCreate` hook records version 1 history and outbox
  evidence in the same transaction for every individual user creation path.

The central writer now tenant-scopes its locking read, update and read-back with
both user UUID and company UUID. This makes the service safe for authenticated
admin and provisioning callers, not only the original self-profile endpoint.

## Production proof

The installed runtime was exercised with a real user inside a deliberately
rolled-back transaction:

```json
{"cross_tenant_refused":true,"changed":["job_title"],"actor_type":"scim","matching_versions":true,"after_rollback":{"history_count":0,"outbox_count":0}}
```

The proof established that a mismatched tenant cannot select or update the
person, a valid central write increments the owner and emits matching immutable
history/outbox versions, and rollback retains no profile or evidence mutation.

Future-user creation was also exercised inside a real transaction:

```json
{"inside_transaction":{"history_count":1,"outbox_count":1,"history_version":1,"outbox_version":1,"outbox_status":"pending"},"after_rollback":{"user_count":0,"history_count":0,"outbox_count":0}}
```

## Verification and deployment

- Central identity tests: 15 passed, 0 failed.
- Production-derived TypeScript bundle compiled successfully.
- All exact live-derived runtime artifacts passed `node --check` and
  module-load checks.
- Static runtime checks confirmed the Admin People, SCIM and CRM bridges call
  `writeSelfProfile`, with tenant scope on every central update.
- `default-api` returned online with zero unstable restarts.
- Runtime backup: `/var/backups/unified-central-profile-writers-20260918-1342`.
- Creation-hook backup: `/var/backups/unified-profile-creation-20260918-1504`.
- CRM bridge backup: `/var/backups/unified-crm-profile-writer-20260918-1520`.

`verify-writer-bridge.cjs` and `prove-creation-hook-rollback.cjs` are the
forced-rollback production proofs. The exact installed artifacts are listed in
`SHA256SUMS`.
