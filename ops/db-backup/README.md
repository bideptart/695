# Database backups to Google Drive — all four platforms

Built 28 September 2026. Runs on **104.131.68.96**, daily at **22:30 UTC**
(`crontab -l`), after `mcm-db-backup.sh` writes Unified's dumps at 21:30.

Log: `/var/log/mcm-db-to-drive.log`.

## Shape in Drive

A folder per **platform**, not per date, with one dated archive inside each:

```
<shared parent folder>/
    unified/   unified-db-2026-09-28.tar.gz
    695/       695-db-2026-09-28.tar.gz
    acepeak/   acepeak-db-2026-09-28.tar.gz
    india/     india-db-2026-09-28.tar.gz
```

Re-running on the same day replaces that day's file rather than adding a second
copy. Files older than `MCM_KEEP_DAYS` (default 30) are pruned per folder.

## The two scripts

| File | Where it runs | What it does |
|---|---|---|
| `mcm-db-to-drive.py` | 96 only | Collects one archive per platform and uploads it |
| `mcm-dump-one.sh` | copied to each platform and run **there** | Dumps that host's databases into one `.tar.gz` |

Splitting them this way is deliberate: **credentials are read on the host they
belong to and never travel.** `mcm-dump-one.sh` reads Redis's `requirepass`
from that machine's own `/etc/redis/redis.conf` at run time; nothing is stored
here or passed over SSH.

Unified is the exception — it reuses the dumps `mcm-db-backup.sh` already
writes, because that script holds the Mongo credentials. Only the **newest**
entry from `/home/mysql`, `/home/mongo` and `/home/redis` is taken: those
directories keep 14 days, and archiving all of them made a 271 MB upload every
night instead of 68 MB.

## What it does NOT do quietly

A platform that is unreachable, or whose dump is incomplete, is logged as a
failure and the script exits non-zero. It never reports success for a backup
that did not happen. Each archive also contains a `REPORT.txt` saying exactly
what was and was not dumped on that host.

## Known gaps, as of 28 Sep 2026

| Platform | MySQL | Redis | Mongo | Postgres |
|---|---|---|---|---|
| unified | yes | yes | **yes** | n/a |
| 695 | yes (86 dbs) | yes | **NO** | yes |
| acepeak | yes (86 dbs) | yes | **NO** | n/a |
| india | — | — | — | — |

- **Mongo on 695 and acepeak is not backed up.** Both have
  `authorization: enabled` and no credentials are available to this script.
  Supply a read-only Mongo user and the dump step picks it up.
- **India `185.100.212.46` is not backed up at all.** Its SSH host key has
  changed, which is what a rebuilt server looks like and also what an
  intercepted connection looks like. Nobody should accept it blindly — confirm
  the machine was rebuilt, then add the new key.

## Restoring

Each archive expands to `REPORT.txt` plus whichever of these were captured:
`mysql/<database>.sql.gz` (one file per database, so a single database can be
restored alone), `mongo.archive.gz`, `redis.rdb`, `postgres.sql.gz`.

## Parent folder

`MCM_DRIVE_PARENT` selects it; the default is the folder already shared with
`transfer@backup-421805.iam.gserviceaccount.com`. A new folder must be shared
with that account as **Editor** first — sharing it with a person is not enough,
and the Drive API must be enabled on the service account's project.
