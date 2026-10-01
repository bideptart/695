#!/bin/bash
# Dump every database on this host into one .tar.gz and print its path.
# Host-agnostic: copied to each platform and run there.
# Credentials are read on this host at run time and never printed or sent.
set -uo pipefail
NAME="${1:?platform name required}"
STAMP="$(date -u +%Y-%m-%d-%H%M)"
WORK="/var/tmp/dbdump-$NAME-$STAMP"
OUT="/var/tmp/$NAME-db-$STAMP.tar.gz"
mkdir -p "$WORK"
: > "$WORK/REPORT.txt"
say() { echo "$*"; echo "$*" >> "$WORK/REPORT.txt"; }
ERR=0

say "platform=$NAME host=$(hostname) utc=$STAMP"

# ---- MySQL: one file per database, so one database can be restored alone ----
if command -v mysqldump >/dev/null && mysql -N -e "SELECT 1" >/dev/null 2>&1; then
  mkdir -p "$WORK/mysql"
  n=0
  for d in $(mysql -N -e "SHOW DATABASES" 2>/dev/null \
             | grep -vE '^(information_schema|performance_schema|sys)$'); do
    if mysqldump --single-transaction --quick --routines --events \
         --databases "$d" 2>>"$WORK/mysql.err" | gzip -c > "$WORK/mysql/$d.sql.gz"; then
      n=$((n+1))
    else
      say "MYSQL FAIL: $d"; ERR=1
    fi
  done
  say "mysql: $n databases"
else
  say "mysql: SKIPPED (not installed, or no root credentials)"; ERR=1
fi

# ---- Redis: requirepass is read here, from this host's own config ----
if command -v redis-cli >/dev/null; then
  RP="$(awk '/^[[:space:]]*requirepass/{print $2; exit}' /etc/redis/redis.conf 2>/dev/null)"
  if [ -n "$RP" ]; then RC=(redis-cli -a "$RP" --no-auth-warning); else RC=(redis-cli); fi
  if "${RC[@]}" PING 2>/dev/null | grep -q PONG; then
    before="$("${RC[@]}" LASTSAVE 2>/dev/null)"
    "${RC[@]}" BGSAVE >/dev/null 2>&1
    for _ in $(seq 1 30); do
      sleep 1
      [ "$("${RC[@]}" LASTSAVE 2>/dev/null)" != "$before" ] && break
    done
    RDIR="$("${RC[@]}" CONFIG GET dir 2>/dev/null | tail -1)"
    RFILE="$("${RC[@]}" CONFIG GET dbfilename 2>/dev/null | tail -1)"
    if [ -n "$RDIR" ] && [ -f "$RDIR/$RFILE" ]; then
      cp "$RDIR/$RFILE" "$WORK/redis.rdb"
      say "redis: $(du -h "$WORK/redis.rdb" | cut -f1)"
    else
      say "REDIS FAIL: snapshot file not found"; ERR=1
    fi
  else
    say "REDIS FAIL: cannot authenticate"; ERR=1
  fi
fi

# ---- Mongo: no credentials available on some hosts; say so rather than skip ----
if command -v mongodump >/dev/null; then
  if mongodump --archive="$WORK/mongo.archive.gz" --gzip >/dev/null 2>"$WORK/mongo.err"; then
    say "mongo: $(du -h "$WORK/mongo.archive.gz" | cut -f1)"
  else
    rm -f "$WORK/mongo.archive.gz"
    if grep -qi "requires authentication\|Unauthorized" "$WORK/mongo.err" 2>/dev/null; then
      say "MONGO FAIL: authentication required and no credentials supplied - NOT BACKED UP"
    else
      say "MONGO FAIL: $(head -1 "$WORK/mongo.err" 2>/dev/null | cut -c1-120)"
    fi
    ERR=1
  fi
fi

# ---- Postgres: peer auth as the postgres user; only some platforms run it ----
if command -v pg_dumpall >/dev/null; then
  if su - postgres -c pg_dumpall 2>"$WORK/pg.err" | gzip -c > "$WORK/postgres.sql.gz" \
     && [ -s "$WORK/postgres.sql.gz" ]; then
    say "postgres: $(du -h "$WORK/postgres.sql.gz" | cut -f1)"
  else
    rm -f "$WORK/postgres.sql.gz"
    say "POSTGRES FAIL: $(head -1 "$WORK/pg.err" 2>/dev/null | cut -c1-120)"; ERR=1
  fi
fi

say "status=$([ $ERR -eq 0 ] && echo complete || echo PARTIAL)"
tar -czf "$OUT" -C "$WORK" . 2>/dev/null
rm -rf "$WORK"
echo "ARCHIVE=$OUT"
echo "SIZE=$(du -h "$OUT" | cut -f1)"
echo "STATUS=$([ $ERR -eq 0 ] && echo complete || echo PARTIAL)"
exit 0
