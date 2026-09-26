#!/bin/bash
# Nightly database backup for the unified platform.
#
# Two faults fixed on 25 Sep 2026, after the loss of 181:
#   - the mongo URI was read with a pattern matching "mongodb://" from a file
#     holding "mongodb+srv://", so it came back empty and mongo was never dumped;
#     and it named a retired managed cluster, not the local mongod the apps use.
#   - everything was written to /home on the SAME disk as the databases, with no
#     copy anywhere else. A disk loss took the backups with it.
set -uo pipefail
KEEP_DAYS=14
OFFSITE_HOST=134.119.214.215
OFFSITE_PATH=/home/mcm-offsite-backups
OFFSITE_KEY=/root/.ssh/mcm_backup_offsite
OFFSITE_KEEP_DAYS=30
TS=$(date -u +%F_%H%M)
LOG=/var/log/mcm-db-backup.log
mkdir -p /home/mysql /home/mongo /home/redis && chmod 700 /home/mysql /home/mongo /home/redis
fail=0
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
check() { if gzip -t "$1" 2>/dev/null && [ -s "$1" ]; then :; else say "FAILED $2"; fail=1; fi; }
say "start $TS"

# ---- mysql ----
M=/home/mysql/$TS; mkdir -p "$M"
for db in $(mysql -u root -N -e "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('information_schema','performance_schema','sys')"); do
  mysqldump -u root --single-transaction --quick --routines --triggers --events --hex-blob --set-gtid-purged=OFF "$db" 2>>"$LOG" | gzip > "$M/$db.sql.gz"
  check "$M/$db.sql.gz" "mysql $db"
done
mysql -u root -N -e "SELECT user,host FROM mysql.user" > "$M/_users.txt"

# ---- mongo: the LOCAL server the apps really use, every database ----
# take a working connection string from a running service and drop the database
# name, so mongodump takes the whole server rather than one database
MONGO_URI=$(grep -m1 '^DB_CONNECTION_STR=mongodb://' /var/www/prod/default-api/.env 2>/dev/null \
            | cut -d= -f2- | tr -d '"' | sed -E 's|(://[^/]+)/[^?]*|\1/|')
if [ -z "$MONGO_URI" ]; then
  say "FAILED mongodb - no local connection string found"; fail=1
else
  mongodump --quiet --uri="$MONGO_URI" --archive="/home/mongo/mongo-$TS.archive.gz" --gzip 2>>"$LOG"
  check "/home/mongo/mongo-$TS.archive.gz" "mongodb"
fi

# ---- redis ----
redis-cli -p 6379 --rdb "/home/redis/redis-$TS.rdb" >/dev/null 2>>"$LOG" && gzip -f "/home/redis/redis-$TS.rdb"
check "/home/redis/redis-$TS.rdb.gz" "redis"

# ---- local retention ----
find /home/mysql -mindepth 1 -maxdepth 1 -type d -mtime +$KEEP_DAYS -exec rm -rf {} +
find /home/mongo /home/redis -maxdepth 1 -type f -mtime +$KEEP_DAYS -delete

# ---- offsite: a copy on different hardware, or this is not a backup ----
off="FAILED"
if [ -f "$OFFSITE_KEY" ]; then
  if rsync -a --timeout=1800 -e "ssh -i $OFFSITE_KEY -o StrictHostKeyChecking=no -o ConnectTimeout=30" \
       /home/mysql/ /home/mongo/ /home/redis/ "root@$OFFSITE_HOST:$OFFSITE_PATH/" >>"$LOG" 2>&1; then
    off="OK"
    ssh -i "$OFFSITE_KEY" -o StrictHostKeyChecking=no -o ConnectTimeout=30 "root@$OFFSITE_HOST" \
      "find $OFFSITE_PATH -maxdepth 1 -mtime +$OFFSITE_KEEP_DAYS -delete" >>"$LOG" 2>&1
  fi
fi
[ "$off" = OK ] || { say "FAILED offsite copy to $OFFSITE_HOST"; fail=1; }

say "done $TS mysql=$(du -sh "$M" | cut -f1) ($(ls "$M" | grep -c sql.gz) dbs) mongo=$(du -sh /home/mongo/mongo-$TS.archive.gz 2>/dev/null | cut -f1) redis=$(du -sh /home/redis/redis-$TS.rdb.gz 2>/dev/null | cut -f1) offsite=$off status=$([ $fail = 0 ] && echo OK || echo FAILED)"
exit $fail
