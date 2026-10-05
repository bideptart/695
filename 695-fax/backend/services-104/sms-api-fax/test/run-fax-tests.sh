#!/usr/bin/env bash
# Runs every fax test for the SMS service:
#
#   1. the rules            (no database, no network), what the request log
#                            may hold, and how long each of its rules takes
#                            on text made to be slow
#   2. the repository       (a real MongoDB; carrier, media store and numbers
#                            table replaced by stand-ins)
#   3. the built bundle     (the file that is actually deployed, over HTTP, with
#                            a stand-in carrier and a stand-in default-api)
#
#   bash test/run-fax-tests.sh            # from the sms-api directory
#
# It starts its own mongod on a spare port with a temporary data directory and
# removes both afterwards. It never connects to the service's own databases.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$HERE"
BOX="$(mktemp -d)"
MONGO_PORT=""
MONGO_PID=""
cleanup() {
  [ -n "$MONGO_PID" ] && kill "$MONGO_PID" 2>/dev/null && wait "$MONGO_PID" 2>/dev/null
  rm -rf "$BOX"
}
trap cleanup EXIT

command -v mongod >/dev/null || { echo "mongod is not installed - the repository and bundle tests need it" >&2; exit 2; }

# The port is a guess, and another run of these tests on this host may have
# guessed the same. So a port that answers is not enough: it has to be OUR
# mongod answering, or the tests would run in - and then drop - somebody else's
# database. A mongod that finds its port taken exits at once; then try another.
start_mongod() {
  local attempt
  for attempt in 1 2 3 4 5; do
    MONGO_PORT=$(( 37000 + RANDOM % 2000 ))
    rm -rf "$BOX/db" && mkdir -p "$BOX/db"
    mongod --dbpath "$BOX/db" --port "$MONGO_PORT" --bind_ip 127.0.0.1 --nounixsocket --quiet --logpath "$BOX/mongod.log" --logappend &
    MONGO_PID=$!
    for _ in $(seq 1 40); do
      kill -0 "$MONGO_PID" 2>/dev/null || break
      if (exec 3<>"/dev/tcp/127.0.0.1/$MONGO_PORT") 2>/dev/null; then
        sleep 0.5
        kill -0 "$MONGO_PID" 2>/dev/null && return 0
        break
      fi
      sleep 0.25
    done
    kill "$MONGO_PID" 2>/dev/null; wait "$MONGO_PID" 2>/dev/null; MONGO_PID=""
  done
  return 1
}
start_mongod || { echo "the throwaway mongod did not start:" >&2; tail -5 "$BOX/mongod.log" >&2; exit 2; }
export FAX_TEST_MONGO_URL="mongodb://127.0.0.1:$MONGO_PORT"

FAILED=0
summary() { grep -E '^# (tests|pass|fail) ' | tr '\n' ' '; echo; }

echo "== 1. the rules"
node --experimental-strip-types src/helpers/fax.test.ts > "$BOX/unit.out" 2>&1 || FAILED=1
grep -E '^not ok' "$BOX/unit.out"; summary < "$BOX/unit.out"

echo "== 1b. what the request log may hold"
node --experimental-strip-types src/helpers/requestLogRedaction.test.ts > "$BOX/redaction.out" 2>&1 || FAILED=1
grep -E '^not ok' "$BOX/redaction.out"; summary < "$BOX/redaction.out"

echo "== 1c. how long each log rule, and each function that masks an address or a number, takes on text made to be slow"
node --experimental-strip-types src/helpers/requestLogRedaction.timing.test.ts > "$BOX/timing.out" 2>&1 || FAILED=1
grep -E '^not ok|ms on ' "$BOX/timing.out" | head -12; summary < "$BOX/timing.out"

echo "== 2. the repository, against a real MongoDB"
TS_NODE_PROJECT=tsconfig.json node -r ts-node/register/transpile-only -r tsconfig-paths/register \
  --test test/fax-flow.integration.test.ts > "$BOX/flow.out" 2>&1 || FAILED=1
grep -E '^not ok|^    not ok' -A12 "$BOX/flow.out" | head -60; summary < "$BOX/flow.out"

echo "== 2b. the carrier and media-store calls, against local stand-ins"
TS_NODE_PROJECT=tsconfig.json node -r ts-node/register/transpile-only -r tsconfig-paths/register \
  --test test/fax-services.http.test.ts > "$BOX/http.out" 2>&1 || FAILED=1
grep -E '^not ok|^    not ok' -A12 "$BOX/http.out" | head -40; summary < "$BOX/http.out"

echo "== 3. the built bundle, over HTTP"
if [ -f dist/src/index.js ]; then
  node test/fax-bundle.smoke.cjs > "$BOX/smoke.out" 2>&1 || FAILED=1
  grep -E '^FAIL' -A6 "$BOX/smoke.out" | head -60; tail -1 "$BOX/smoke.out"
else
  echo "   dist/src/index.js is not built - run: npx webpack --config webpack.config.js"; FAILED=1
fi

[ "$FAILED" = 0 ] && echo "ALL FAX TESTS PASSED" || echo "FAX TESTS FAILED"
exit $FAILED
