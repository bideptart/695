# Database backup plan for 695 (plan only)

**Status:** this is a plan. The off-server copies and the nightly schedule are T3 (owner only):
they need a third-party storage account and a decision on where customer data may be kept.
Nothing below has been scheduled.

## Where things stand (15 Oct 2026)

- Until 15 Oct 2026, 695 had **no database backups at all**: no dump job in cron, systemd
  timers or docker.
- Two full manual backups now exist on the **same server**. A server loss would still lose
  them.

| Backup | Taken (UTC) | Size | Restore proven |
|---|---|---|---|
| `/root/backups/695-20261015T123205Z` | 15 Oct 12:32 | 85 MB | yes, exact counts on every table and collection |
| `/root/backups/695-20261015T153126Z` | 15 Oct 15:31 | 85 MB | yes, exact counts (MySQL 1,476 tables / 502,004 rows; Mongo 1,266 collections / 120,672 docs; Postgres 60 tables) |

What a backup holds:

| Database | Contents | Dump time | Restore time |
|---|---|---|---|
| MySQL 8.0 | `mycountrymobile_db` plus 84 `mcm_*` tenant schemas | about 15 s | about 90 s |
| MongoDB 7.0 | 67 databases | about 15 s | about 60-105 s |
| inbox Postgres 16 | container `inbox-api-695-postgres-1` | about 1 s | about 2 s |

Each backup folder is root-only (700/600) and has a `SHA256SUMS`.

Lessons from the restore tests:
- The Mongo connection string names one database. Build a URI without the path (with
  `authSource`) to dump them all.
- The scratch Mongo container needs `--ulimit nofile=64000:64000`.
- Never use `docker ... prune` on this server.

## Proposed plan (for the owner)

1. **Nightly local dump, 02:00 UTC.** A systemd timer runs one script that:
   - dumps MySQL with `--single-transaction`, Mongo (all databases) and inbox Postgres;
   - writes them into `/root/backups/695-<stamp>/` with `SHA256SUMS`, root-only;
   - checks every exit code and alerts on failure.

   It costs about 1 minute and 85 MB a night.
2. **Off-server copy (T3, owner chooses where).**
   - Encrypt with `age` or `gpg` (public key on the server, private key with the owner), then
     upload to a 695-own bucket or host, not shared with Unified or Acepeak.
   - Candidates: a new Wasabi or S3 bucket under a 695 account (the existing `mcm-live` bucket
     is shared, register row C12), or a second server.
3. **Retention:**
   - local: 7 nightly backups;
   - off-server: 14 daily, 8 weekly and 6 monthly backups.
4. **Restore drill, weekly and automatic.**
   - Restore the latest backup into scratch containers on an internal-only docker network.
   - Compare exact counts against live.
   - Remove the containers **by name** and alert on any mismatch.
   - Monthly: a manual restore of one tenant into a test portal.
5. **Before every T2 change:** a fresh backup with a restore proven within the hour. This is
   already the change-control rule.
6. **Monitoring:** alert if the latest backup is older than 26 hours, or the drill fails.

## What the owner must decide

- Where the off-server copy goes, and under whose account.
- Who holds the decryption key.
- Retention numbers, if different from the above.
- Approval to install the timer and drill (T2 install; the storage account is T3).
