#!/bin/bash
# Daily backup of this server's databases into /home/mysql, /home/mongo and /home/redis. Keeps 14 days.
set -uo pipefail
KEEP_DAYS=14
TS=$(date -u +%F_%H%M)
LOG=/var/log/mcm-db-backup.log
mkdir -p /home/mysql /home/mongo /home/redis && chmod 700 /home/mysql /home/mongo /home/redis
fail=0
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
check() { if gzip -t "$1" 2>/dev/null && [ -s "$1" ]; then :; else say "FAILED $2"; fail=1; fi; }
say "start $TS"

M=/home/mysql/$TS; mkdir -p "$M"
for db in $(mysql -u root -N -e "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('information_schema','performance_schema','sys')"); do
  mysqldump -u root --single-transaction --quick --routines --triggers --events --hex-blob --set-gtid-purged=OFF "$db" 2>>"$LOG" | gzip > "$M/$db.sql.gz"
  check "$M/$db.sql.gz" "mysql $db"
done
mysql -u root -N -e "SELECT user,host FROM mysql.user" > "$M/_users.txt"

MONGO_URI=$(grep -hoE '^[A-Z_]*=mongodb://[^ ]+' /opt/fs-xml-api-1.2.5/.env | head -1 | cut -d= -f2- | tr -d '"')
mongodump --quiet --uri="$MONGO_URI" --archive="/home/mongo/mongo-$TS.archive.gz" --gzip 2>>"$LOG"; check "/home/mongo/mongo-$TS.archive.gz" "mongodb"

redis-cli -p 6379 --rdb "/home/redis/redis-$TS.rdb" >/dev/null 2>>"$LOG" && gzip "/home/redis/redis-$TS.rdb"; check "/home/redis/redis-$TS.rdb.gz" "redis"

find /home/mysql -mindepth 1 -maxdepth 1 -type d -mtime +$KEEP_DAYS -exec rm -rf {} +
find /home/mongo /home/redis -maxdepth 1 -type f -mtime +$KEEP_DAYS -delete
say "done $TS mysql=$(du -sh "$M" | cut -f1) ($(ls "$M" | grep -c sql.gz) dbs) mongo=$(du -sh /home/mongo/mongo-$TS.archive.gz 2>/dev/null | cut -f1) redis=$(du -sh /home/redis/redis-$TS.rdb.gz 2>/dev/null | cut -f1) status=$([ $fail = 0 ] && echo OK || echo FAILED)"
exit $fail
