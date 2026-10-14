#!/usr/bin/env bash
# Runs test/stripe-modes.db.test.cjs on a patched dist/ against a throwaway
# MySQL 8.0 (docker, memory only, removed afterwards). Nothing of the live
# database is touched.
#
#   bash test/run-db-test.sh <patched dist dir>
set -uo pipefail
DIST="$(cd "${1:?usage: run-db-test.sh <patched dist dir>}" && pwd)"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
command -v docker > /dev/null || { echo "   docker is not available here: the database test was NOT run"; exit 3; }
NAME="stripe-modes-test-$$"
PASS="test-$(date +%s)"
docker run -d --rm --name "$NAME" -e MYSQL_ROOT_PASSWORD="$PASS" -e MYSQL_DATABASE=mcmtest --tmpfs /var/lib/mysql -p 127.0.0.1::3306 mysql:8.0 > /dev/null || { echo "   the test database could not be started"; exit 3; }
trap 'docker rm -f "$NAME" > /dev/null 2>&1' EXIT
PORT=$(docker port "$NAME" 3306/tcp | head -1 | sed 's/.*://')
for _ in $(seq 1 90); do
  docker exec "$NAME" mysql -uroot -p"$PASS" -e "SELECT 1" mcmtest > /dev/null 2>&1 && break
  sleep 1
done
docker exec "$NAME" mysql -uroot -p"$PASS" -e "SELECT 1" mcmtest > /dev/null 2>&1 || { echo "   the test database did not come up"; exit 3; }
STRIPE_MODES_DIST="$DIST" DB_HOST=127.0.0.1 DB_PORT="$PORT" DB_USER=root DB_PASSWORD="$PASS" DB_NAME=mcmtest \
  node --test --test-concurrency=1 "$HERE/stripe-modes.db.test.cjs"
