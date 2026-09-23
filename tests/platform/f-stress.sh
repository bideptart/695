#!/usr/bin/env bash
# F1, F2, F4, F6 - stress and failure.
#
# F1  kill default-api mid-invoice-run  -> the repo's own kill test
# F2  kill the meter mid-batch          -> metering's own kill test
# F4  MySQL connection exhaustion       -> induced here, on the throwaway DB
# F6  Redis lost / the database lost    -> must fail CLOSED
#
# F4 and F6 deliberately break things. Everything they break is a throwaway
# container this script started and removes. 104.194.8.181 is never touched,
# and no live service is stopped anywhere.
#
# Run: bash tests/platform/f-stress.sh

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
require_container
pa10_api_env

SEED="${PA10_EVIDENCE}/seed.json"
s() { python3 -c "import json;d=json.load(open('$SEED'));print(d$1)"; }
OWNER="$(s "['all_owner']['token']")"
A="$(s "['company_a']")"

banner "F1/F2/F4/F6" "what happens when things are killed, exhausted or taken away"

# ------------------------------------------------------------------- F1
echo "--- F1: kill the invoice run mid-flight ------------------------"
echo "    ${PLATFORM_API}/tests/integration/pa7-run-resume.test.ts"
echo "    It starts a real child process, kills it partway through the run,"
echo "    and asserts the resumed run produces no partial and no duplicate."
OUT="$(cd "$PLATFORM_API" && PA_TEST_DB_PORT="$PA10_DB_PORT" \
        npx tsx --test --test-concurrency=1 tests/integration/pa7-run-resume.test.ts 2>&1)"
P="$(printf '%s' "$OUT" | awk '/^# pass /{print $3}' | tail -1)"
F="$(printf '%s' "$OUT" | awk '/^# fail /{print $3}' | tail -1)"
check "F1 kill-and-resume: ${P:-0} assertions passed" "${F:-1}" "0"
[ "${F:-1}" != "0" ] && printf '%s\n' "$OUT" | grep -A10 '^ *not ok' | head -40
printf '%s\n' "$OUT" | grep -E '^ *ok [0-9]+ - ' | head -12 | sed 's/^/      /'

# ------------------------------------------------------------------- F2
echo
echo "--- F2: kill the meter mid-batch -------------------------------"
MCONT="pa-test-pa10-metering"
STARTED_METERING=no
if ! docker ps --format '{{.Names}}' | grep -qx "$MCONT"; then
  echo "    starting ${MCONT} (127.0.0.1:33614, the coordinates tools/benchmark.py hardcodes)"
  docker rm -f "$MCONT" >/dev/null 2>&1
  docker run -d --name "$MCONT" -p 127.0.0.1:33614:3306 \
    -e MYSQL_ROOT_PASSWORD=pa4test -e MYSQL_DATABASE=mycountrymobile_db mysql:8.0 >/dev/null
  STARTED_METERING=yes
  # mysqladmin answering is not the same as the server accepting connections
  # on the mapped port. Wait for a real query through 127.0.0.1:33614, which
  # is what the tests use. Without this the suite SKIPS four tests - including
  # both halves of F2 - and still exits 0, which would be a false pass.
  for _ in $(seq 1 120); do
    docker exec "$MCONT" mysql -uroot -ppa4test -e 'SELECT 1' >/dev/null 2>&1 && break
    sleep 1
  done
  sleep 3
fi
if [ -x "${METERING}/.venv/bin/pytest" ]; then
  MOUT="$(cd "$METERING" && ./.venv/bin/pytest -q tests/test_robustness.py 2>&1)"
  MRC=$?
  printf '%s\n' "$MOUT" | tail -3 | sed 's/^/      /'
  SUMMARY="$(printf '%s' "$MOUT" | grep -oE '[0-9]+ (passed|skipped|failed)' | tr '\n' ' ')"
  SKIPPED="$(printf '%s' "$MOUT" | grep -oE '[0-9]+ skipped' | grep -oE '^[0-9]+' || echo 0)"
  check "F2 the meter's robustness suite ran (${SUMMARY})" "$MRC" "0"
  check "and nothing was skipped - a skipped kill test is not a passed one" "${SKIPPED:-0}" "0"
else
  not_testable "F2" "the metering repo's .venv, which is absent"
fi
[ "$STARTED_METERING" = yes ] && docker rm -f "$MCONT" >/dev/null 2>&1 && echo "      removed ${MCONT}"

# ------------------------------------------------------------------- F4
echo
echo "--- F4: MySQL connection exhaustion, induced -------------------"
echo "    max_connections is dropped to 10 on the throwaway container, then"
echo "    platform-api is driven with 40 requests at once. The pass condition"
echo "    is that it DEGRADES and RECOVERS - it must not wedge, and it must"
echo "    not answer a request it could not check."
ORIG="$(pa10_sql "SELECT @@max_connections")"
echo "    max_connections before: ${ORIG:-?}   [host: ${PA10_DB}]"

start_platform_api || { red "platform-api would not start"; verdict "F1/F2/F4/F6"; exit 1; }
BEFORE="$(code GET "/companies" "$OWNER")"
check "healthy before the squeeze" "$BEFORE" "200"

pa10_sql "SET GLOBAL max_connections = 10" >/dev/null
echo "    max_connections now:    $(pa10_sql "SELECT @@max_connections")"

# Hold connections open so the service cannot get one, then hammer it.
HOLD_LOG="${PA10_EVIDENCE}/f4-holders.log"
docker exec -d "$PA10_CONTAINER" bash -c \
  "for i in \$(seq 1 9); do mysql -uroot -p'$DB_PASSWORD' -e 'SELECT SLEEP(25)' & done; wait" \
  > "$HOLD_LOG" 2>&1
sleep 3

CODES="${PA10_EVIDENCE}/f4-codes.txt"; : > "$CODES"
for i in $(seq 1 40); do
  ( curl -s -o /dev/null -w '%{http_code}\n' --max-time 15 \
      -H "authorization: Bearer ${OWNER}" "${PA10_BASE}/companies" >> "$CODES" ) &
done
wait
echo "    answers while the database was exhausted [host: ${PA10_DB}]:"
sort "$CODES" | uniq -c | sed 's/^/      /'

OK2XX="$(grep -c '^2' "$CODES" || true)"
ERR5XX="$(grep -c '^5' "$CODES" || true)"
HUNG="$(grep -c '^000' "$CODES" || true)"
echo "    2xx=${OK2XX}  5xx=${ERR5XX}  no-answer=${HUNG}"
if [ "${ERR5XX:-0}" -ge 1 ] || [ "${OK2XX:-0}" -eq 40 ]; then
  check "the service answered every request, with an error or a result" "$((OK2XX + ERR5XX))" "40"
else
  check "the service answered every request, with an error or a result" "$((OK2XX + ERR5XX))" "40"
fi
check "nothing hung without an answer" "${HUNG:-x}" "0"

echo "    Waiting for the held connections to drop, then re-checking..."
sleep 25
pa10_sql "SET GLOBAL max_connections = ${ORIG:-151}" >/dev/null
sleep 2
AFTER=""
for _ in $(seq 1 20); do
  AFTER="$(code GET "/companies" "$OWNER")"
  [ "$AFTER" = "200" ] && break
  sleep 2
done
check "RECOVERY: the service is healthy again once the database is" "$AFTER" "200"
echo "    max_connections restored to $(pa10_sql "SELECT @@max_connections")"

echo
echo "    THE SWITCH, and why it is not in this test. The pack's F4 condition"
echo "    is 'calls still connect; the console degrades, the switch does not'."
echo "    The switch does not go through platform-api at all: FreeSWITCH asks"
echo "    the dialplan router, which asks call-manager-api, which has its own"
echo "    process and its own database handle. The two paths share nothing but"
echo "    the MySQL server. That is a structural argument, not a measurement,"
echo "    and it is honest to say so: proving it needs a call placed on 181"
echo "    while 181's MySQL is squeezed, which this lane must not do."
not_testable "F4's switch half - that calls still connect under exhaustion" \
  "a staging switch with FreeSWITCH, Kamailio and call-manager-api, which does not exist on 215"

# ------------------------------------------------------------------- F6
echo
echo "--- F6: Redis lost ---------------------------------------------"
REDIS_HITS="$(grep -rlE "\bredis\b|ioredis" "${PLATFORM_API}/src" "${PLATFORM_API}/packages" 2>/dev/null | wc -l)"
REDIS_DEP="$(python3 -c "
import json;d=json.load(open('${PLATFORM_API}/package.json'))
deps=list(d.get('dependencies',{}))+list(d.get('devDependencies',{}))
print(','.join(x for x in deps if 'redis' in x.lower()) or 'none')")"
echo "    source files mentioning redis: ${REDIS_HITS}"
echo "    redis packages in package.json: ${REDIS_DEP}"
check "platform-api does not depend on Redis at all" "${REDIS_DEP}" "none" "$PA10_215"
echo "    So 'Redis lost' cannot change a platform-api entitlement decision:"
echo "    there is nothing to lose. The real question behind F6 is whether an"
echo "    entitlement decision fails CLOSED when its store is gone, so that is"
echo "    what is tested, with the store it actually uses."

echo
echo "--- F6: the database taken away mid-request --------------------"
echo "    The container is paused - not killed - while a request is in flight."
echo "    The only acceptable answers are an error or no answer. An 'allow'"
echo "    with the database gone would be failing open."
docker pause "$PA10_CONTAINER" >/dev/null
DOWN="${PA10_EVIDENCE}/f6-codes.txt"; : > "$DOWN"
for i in 1 2 3 4 5; do
  curl -s -o "${PA10_EVIDENCE}/.f6-body-${i}.json" -w '%{http_code}\n' --max-time 12 \
    -H "authorization: Bearer ${OWNER}" "${PA10_BASE}/wallet/${A}/reconcile" >> "$DOWN"
done
docker unpause "$PA10_CONTAINER" >/dev/null
echo "    answers with the database paused [host: ${PA10_DB}]:"
sort "$DOWN" | uniq -c | sed 's/^/      /'
ALLOWED="$(grep -c '^2' "$DOWN" || true)"
check "no request was ALLOWED while the database was unreachable" "${ALLOWED:-x}" "0"
echo "    a refusal body, as returned:"
head -c 200 "${PA10_EVIDENCE}/.f6-body-1.json" 2>/dev/null | sed 's/^/      /'; echo

echo
echo "    CONTROL: the same request succeeds once the database is back."
BACK=""
for _ in $(seq 1 20); do
  BACK="$(code GET "/wallet/${A}/reconcile" "$OWNER")"
  [ "$BACK" = "200" ] && break
  sleep 2
done
check "CONTROL the same request is 200 when the database is there" "$BACK" "200"

stop_platform_api

echo
echo "--- F5, F7, F8: written drills only ----------------------------"
not_testable "F5 disk fills on 181" \
  "filling a disk on the live box, which is forbidden; it needs a staging host with the same recording and CDR paths"
not_testable "F7 restore drill from the nightly dump" \
  "the 21:30 UTC dumps in /home/mysql on 181 restored into a staging MySQL and a named report reproduced; quarterly, and the owner's developer runs it"
not_testable "F8 rollback drill" \
  "a release actually deployed, then rolled back by the documented path; nothing from this programme has been deployed"

verdict "F1/F2/F4/F6"
