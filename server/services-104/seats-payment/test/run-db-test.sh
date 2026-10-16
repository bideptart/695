#!/usr/bin/env bash
# Runs test/seats.db.test.cjs on a PATCHED COPY of default-api's dist/ against
# a throwaway MySQL 8.0 that gets the live database's table definitions (no
# rows: mysqldump --no-data, read-only on live). Both containers sit on a
# docker --internal network of their own: the code under test cannot reach
# anything outside it (no Stripe, no mail, no live database). Everything is
# removed afterwards, by exact name.
#
#   bash test/run-db-test.sh <patched dist dir>
#
# Exit 0 all passed, 1 a test failed, 3 the test could not be run here.
set -uo pipefail
DIST="$(cd "${1:?usage: run-db-test.sh <patched dist dir>}" && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$HERE/.." && pwd)"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
NODE_IMAGE="${SEATS_NODE_IMAGE:-mcr.microsoft.com/playwright:v1.55.0-noble}"
command -v docker > /dev/null || { echo "   docker is not available here: the database test was NOT run"; exit 3; }
command -v mysqldump > /dev/null || { echo "   mysqldump is not available here: the database test was NOT run"; exit 3; }
docker image inspect "$NODE_IMAGE" > /dev/null 2>&1 || { echo "   the node image $NODE_IMAGE is not here: the database test was NOT run"; exit 3; }

TAG="seats-test-$$"
NET="$TAG-net"; DB="$TAG-db"; RUN="$TAG-run"
WORK="$(mktemp -d)"; chmod 700 "$WORK"
PASS="t$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
cleanup() {
  docker rm -f -v "$RUN" > /dev/null 2>&1
  docker rm -f -v "$DB" > /dev/null 2>&1
  docker network rm "$NET" > /dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT

# The live server's mode, so the scratch one behaves the same.
python3 - "$LIVE/.env" > "$WORK/live.cnf" <<'EOF' || { echo "   the live database settings could not be read"; exit 3; }
import re, sys
env = {}
for line in open(sys.argv[1], encoding="utf-8"):
    m = re.match(r"^([A-Z_0-9]+)=(.*)$", line.strip())
    if m:
        env[m.group(1)] = m.group(2).strip().strip('"').strip("'")
print("[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s" % (env["DB_USER"], env["DB_PASSWORD"], env.get("DB_HOST", "127.0.0.1"), env.get("DB_PORT", "3306")))
print("[mysqldump]\nuser=%s\npassword=%s\nhost=%s\nport=%s" % (env["DB_USER"], env["DB_PASSWORD"], env.get("DB_HOST", "127.0.0.1"), env.get("DB_PORT", "3306")))
EOF
LIVE_DB=$(grep -E '^DB_NAME=' "$LIVE/.env" | head -1 | cut -d= -f2- | tr -d '\r"'"'")
SQL_MODE=$(mysql --defaults-extra-file="$WORK/live.cnf" -N -e "SELECT @@GLOBAL.sql_mode" 2>/dev/null) || { echo "   the live database could not be read"; exit 3; }

docker network create --internal "$NET" > /dev/null || { echo "   the test network could not be made"; exit 3; }
docker run -d --name "$DB" --network "$NET" --network-alias seatsdb --tmpfs /var/lib/mysql:rw,size=1g \
  -e MYSQL_ROOT_PASSWORD="$PASS" -e MYSQL_DATABASE=mcmtest mysql:8.0 \
  --sql-mode="$SQL_MODE" --innodb-lock-wait-timeout=50 > /dev/null || { echo "   the test database could not be started"; exit 3; }
for _ in $(seq 1 120); do
  docker exec "$DB" mysql -uroot -p"$PASS" -e "SELECT 1" mcmtest > /dev/null 2>&1 && break
  sleep 1
done
docker exec "$DB" mysql -uroot -p"$PASS" -e "SELECT 1" mcmtest > /dev/null 2>&1 || { echo "   the test database did not come up"; exit 3; }

# Today's table definitions (no rows, no triggers), read-only on live.
mysqldump --defaults-extra-file="$WORK/live.cnf" --no-data --skip-triggers --no-tablespaces --set-gtid-purged=OFF \
  --single-transaction --skip-comments "$LIVE_DB" > "$WORK/schema.sql" 2> "$WORK/dump.err" || { echo "   the live table definitions could not be read"; exit 3; }
rm -f "$WORK/live.cnf"
docker exec -i "$DB" mysql -uroot -p"$PASS" mcmtest < "$WORK/schema.sql" 2> "$WORK/load.err" || { grep -v Warning "$WORK/load.err" | head -3; echo "   the table definitions could not be loaded"; exit 3; }
echo "   scratch database: $(grep -c '^CREATE TABLE' "$WORK/schema.sql") tables from live (definitions only)"

# A default-api root for the copy: the patched dist, the live node_modules and
# vendor (read-only), and an .env that names only the scratch database.
mkdir -p "$WORK/app"
cat > "$WORK/app/.env" <<EOF
DB_HOST=seatsdb
DB_PORT=3306
DB_USER=root
DB_PASSWORD=$PASS
DB_NAME=mcmtest
REDIS_HOST=127.0.0.1
REDIS_PORT=9
DB_CONNECTION_STR=mongodb://127.0.0.1:9/none
NODE_APP_INSTANCE=1
EOF
RUN_ARGS=(--rm --name "$RUN" --network "$NET" -w /tmp
  -v "$DIST:/app/dist:ro" -v "$LIVE/node_modules:/app/node_modules:ro" -v "$LIVE/vendor:/app/vendor:ro"
  -v "$LIVE/package.json:/app/package.json:ro" -v "$WORK/app/.env:/app/.env:ro" -v "$KIT:/kit:ro"
  -e SEATS_DIST=/app/dist -e DB_HOST=seatsdb -e DB_PORT=3306 -e DB_USER=root -e DB_PASSWORD="$PASS" -e DB_NAME=mcmtest
  -e REDIS_HOST=127.0.0.1 -e REDIS_PORT=9 -e DB_CONNECTION_STR=mongodb://127.0.0.1:9/none -e NODE_APP_INSTANCE=1)
docker run "${RUN_ARGS[@]}" "$NODE_IMAGE" bash -c '
  set -e
  echo "   schema.cjs --check (before):"; node /kit/schema.cjs /app --check
  echo "   schema.cjs --apply:";          node /kit/schema.cjs /app --apply
  echo "   schema.cjs --check (after):";  node /kit/schema.cjs /app --check | grep -q "nothing to add"
  echo "   schema.cjs --apply again:";    node /kit/schema.cjs /app --apply | grep -q "nothing to add"
  timeout 300 node /kit/test/seats.db.test.cjs 2>/dev/null
  echo "   schema.cjs --drop with payment rows in it must refuse:"
  if node /kit/schema.cjs /app --drop 2>&1 | grep -q "it is kept"; then echo "ok - --drop refused while rows exist"; else echo "not ok - --drop did not refuse"; exit 1; fi
'
