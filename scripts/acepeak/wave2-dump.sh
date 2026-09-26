#!/bin/bash
# Wave 2 step 1 - dump the live backend's databases. READ ONLY on the live box.
# Runs at lowest CPU and disk priority so it cannot disturb live calls.
set -u
OUT=/root/acepeak-export
mkdir -p $OUT
LOG=$OUT/dump.log
exec > >(tee -a "$LOG") 2>&1
echo "=== dump started $(date -u) on $(hostname) ==="

DBS=$(mysql -N -B -e "SHOW DATABASES" | grep -vE '^(mysql|information_schema|performance_schema|sys)$')
echo "databases to dump: $(echo "$DBS" | wc -l)"

nice -n 19 ionice -c3 mysqldump \
  --single-transaction --quick --routines --triggers --events \
  --set-gtid-purged=OFF --databases $DBS 2>$OUT/mysqldump.err \
  | gzip -1 > $OUT/mysql-all.sql.gz
echo "mysqldump exit: ${PIPESTATUS[0]}  size: $(du -h $OUT/mysql-all.sql.gz | cut -f1)"
[ -s $OUT/mysqldump.err ] && echo "--- mysqldump stderr ---" && head -20 $OUT/mysqldump.err

echo "--- mongodump ---"
nice -n 19 ionice -c3 mongodump --quiet --gzip --archive=$OUT/mongo-all.archive.gz 2>$OUT/mongodump.err
echo "mongodump exit: $?  size: $(du -h $OUT/mongo-all.archive.gz 2>/dev/null | cut -f1)"
[ -s $OUT/mongodump.err ] && head -20 $OUT/mongodump.err

echo "=== dump finished $(date -u) ==="
