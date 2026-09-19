# Central company-profile writer and creation bridge — 18 September 2026

Status: deployed and verified.

The legacy platform-admin company editor now validates its six central profile
fields and calls `writeSelfCompany`. Plan features and allowed-country controls
remain separate operational fields and never enter a company-profile event.

One `Company.afterCreate` hook covers every signup/admin creation path. It
records version 1 history and the initial outbox snapshot in the same SQL
transaction as company creation. Existing companies remain covered by the
bootstrap/reconciliation process.

Production rollback proofs:

```json
{"changed":["city"],"inside_transaction":{"history_count":1,"outbox_count":1,"version":2},"after_rollback":{"city_unchanged":true,"version_unchanged":true,"history_count":0,"outbox_count":0}}
```

```json
{"inside_transaction":{"history_count":1,"outbox_count":1,"history_version":1,"outbox_version":1,"outbox_status":"pending"},"after_rollback":{"company_count":0,"history_count":0,"outbox_count":0}}
```

Verification: 9 central company-profile tests passed. Exact runtime artifacts
passed syntax and module-load checks. `default-api` returned online with zero
unstable restarts.

Backups:

- `/var/backups/unified-company-writer-20260918-1435`
- `/var/backups/unified-company-creation-20260918-1452`

The exact installed artifacts are listed in `SHA256SUMS`.
