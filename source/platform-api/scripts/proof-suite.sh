#!/usr/bin/env bash
# The pack proofs that lanes PA-6 and PA-8 wrote as tests rather than as shell
# scripts, run one proof at a time so each can be quoted on its own.
#
# This is not a wrapper that says "the tests passed". Each proof below names the
# files that contain ITS assertions and ITS control, runs only those, and fails
# if any of them fails. The assertions are the proof; this gives them a name, an
# exit code and a host.
#
# HOST: 134.119.214.215 ("215"), against a throwaway MySQL container, by default
# pa-test-int on 127.0.0.1:33620 and otherwise PA_TEST_DB_PORT. It never touches
# 104.194.8.181, never ucaas-mysql and never c12-rehearsal.
#
# Run:  bash scripts/proof-suite.sh w3.1
# Exit: 0 only if every test in the proof passed.

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

PROOF="${1:-}"
# The grants proof needs its OWN container: it creates real-named databases
# (mcm_control, mycountrymobile_db) and a real platform_api user, which must
# never share a container with anything else this suite touches.
if [ "$PROOF" = "grants" ]; then
  CONTAINER="${PA_PROOF_CONTAINER:-pa-test-audit}"
  DB_PORT="${PA_PROOF_DB_PORT:-33627}"
  PASSWORD_FILE="tests/.mysql-grants-password"
else
  CONTAINER="${PA_PROOF_CONTAINER:-pa-test-int}"
  DB_PORT="${PA_PROOF_DB_PORT:-${PA_TEST_DB_PORT:-33620}}"
  PASSWORD_FILE="tests/.mysql-password"
fi
EVIDENCE_HOST="134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"

green() { printf '\033[32m%s\033[0m\n' "$1"; }
red()   { printf '\033[31m%s\033[0m\n' "$1"; }

case "$PROOF" in
  w3.1)
    TITLE="W3.1 - cost: one AI session's cost equals a hand calculation, and one call's margin equals sell minus cost"
    CLAIM="49,084 tokens / 1,000 x 0.0025 USD = 0.12271 USD = 122,710 micros. CONTROL: a price dated later does not move a historical figure, and recomputing July after the change still gives 122,710."
    FILES="tests/unit/pa6-ai-cost.test.ts tests/integration/pa6-pricebook-ai.test.ts tests/integration/pa6-margin.test.ts"
    ;;
  w3.2)
    TITLE="W3.2 - versions: a published plan version never re-prices a customer who is already on an older one"
    CLAIM="A company on v1 at 18.00 stays on v1 at 18.00 when v2 is published at 25.00, and the publish response says so as a number. CONTROL: the migration tool answers 202 because it raises a price, nothing moves while it waits, and a second administrator's approval moves it."
    FILES="tests/integration/pa6-plan-subscriptions.test.ts tests/integration/pa6-rate-versions.test.ts"
    ;;
  w4.3)
    TITLE="W4.3 - roll-ups: a platform figure equals a hand count, without opening 83 databases at once"
    CLAIM="Total companies equals a hand count; minutes for one named day equal a hand sum over three named tenants; the collector holds at most two tenant connections. CONTROL: excluding a suspended company moves the figure by exactly that company's minutes, and reinstating it restores them."
    FILES="tests/integration/pa8-rollups.test.ts tests/integration/pa8-l1-load.test.ts tests/unit/pa8-serving-path.test.ts"
    ;;
  w4.4)
    TITLE="W4.4 - support and fraud: a support_l1 login resolves three scripted scenarios, and 50 calls to a high-cost destination raise an alert"
    CLAIM="Three scenarios resolved with no database access. CONTROL: the same support person cannot reach a rate card, and the same 50 calls to a DOMESTIC destination raise nothing until that prefix is put on the high-cost list."
    FILES="tests/integration/pa8-support.test.ts tests/integration/pa8-fraud.test.ts tests/unit/pa8-fraud-rules.test.ts tests/unit/pa8-diagnostics.test.ts"
    ;;
  int.1)
    TITLE="INT.1 - the cross-lane wiring: the seams between PA-6, PA-7 and PA-8"
    CLAIM="A subscribed company is priced from its frozen plan version and an unsubscribed one from the legacy row; the roll-up revenue agrees with PA-7's own revenue metric for the same month; the support console shows all three lanes' figures. CONTROL: each of those is proved both ways round."
    FILES="tests/integration/int-price-source.test.ts tests/integration/int-facts-and-360.test.ts"
    ;;
  int.2)
    TITLE="INT.2 - service state and single-instance safety"
    CLAIM="A dunning reversal does not lift a fraud restriction and the reverse; a second runner of any scheduled job is refused, not queued; a crashed holder's lock is released. CONTROL: clearing the last hold does bring the company back, and a different job is never blocked."
    FILES="tests/integration/int-service-holds.test.ts tests/integration/int-single-instance.test.ts"
    ;;
  audit)
    TITLE="AUDIT 2026-09-22 - the defects the independent audit raised against platform-api"
    CLAIM="A customer is never billed twice for one period, at the database and in the run; the audit table's outcome follows the final response status, so a handler-level refusal is not recorded as allowed; the grants script covers every table the migrations create; an unavailable margin prints no figure at all. CONTROL: each one is proved both ways round - a company with no invoice IS billed, an own-tenant read IS allowed, a known revenue IS reported."
    FILES="tests/integration/int-audit-2026-09-22.test.ts tests/unit/grants-cover-schema.test.ts tests/unit/authz-hash.test.ts"
    ;;
  security)
    TITLE="SECURITY - the pass over the merged service"
    CLAIM="Every route has exactly one permission key or is one of five public ones with a written justification; bodies are bounded and validated; secrets never reach an audit row; the configuration fails closed at boot. CONTROL: every assertion of an absence has one that can make it fail."
    FILES="tests/integration/int-security.test.ts tests/unit/openapi-drift.test.ts"
    ;;
  grants)
    TITLE="GRANTS 2026-09-23 - the rehearsal's biggest finding: the audit chain under its own generated grants"
    CLAIM="The whole service runs as the generated platform_api user, not root, and the audit chain writes without FOR UPDATE; a request the audit table cannot record is refused 500 AUDIT_UNAVAILABLE, health excepted; verify-chain warns and exits 2 on an empty table instead of CHAIN INTACT. CONTROL: restoring a revoked grant restores the route, and a control request on the same fixture succeeds throughout."
    FILES="tests/integration/int-audit-grants-2026-09-23.test.ts"
    ;;
  *)
    red "Usage: bash scripts/proof-suite.sh <w3.1|w3.2|w4.3|w4.4|int.1|int.2|audit|security|grants>"
    exit 2
    ;;
esac

echo "=============================================================="
echo " ${TITLE}"
echo " Evidence host: ${EVIDENCE_HOST}"
echo " Date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "=============================================================="
echo
echo "The claim, and its control:"
printf '  %s\n' "$CLAIM" | fold -s -w 74 | sed 's/^/  /'
echo

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  red "The throwaway container ${CONTAINER} is not running. Start it with:"
  echo "  docker run -d --name ${CONTAINER} -e MYSQL_ROOT_PASSWORD=<random> -p 127.0.0.1:${DB_PORT}:3306 mysql:8.0"
  exit 1
fi
if [ ! -f "$PASSWORD_FILE" ]; then
  red "${PASSWORD_FILE} is missing. Put the container's root password there (mode 0600)."
  exit 1
fi

if [ "$PROOF" = "grants" ]; then
  export PA_GRANTS_DB_PORT="$DB_PORT"
  export PA_GRANTS_DB_ROOT_PASSWORD="$(cat "$PASSWORD_FILE")"
else
  export PA_TEST_DB_PORT="$DB_PORT"
fi

TOTAL=0
PASSED=0
FAILED=0

for file in $FILES; do
  echo "--- ${file} ------------------------------------------"
  OUT="$(npx tsx --test --test-concurrency=1 "$file" 2>&1)"
  RC=$?
  T="$(printf '%s' "$OUT" | awk '/^# tests /{print $3}' | tail -1)"
  P="$(printf '%s' "$OUT" | awk '/^# pass /{print $3}' | tail -1)"
  F="$(printf '%s' "$OUT" | awk '/^# fail /{print $3}' | tail -1)"
  TOTAL=$((TOTAL + ${T:-0}))
  PASSED=$((PASSED + ${P:-0}))
  FAILED=$((FAILED + ${F:-0}))
  if [ "${F:-1}" != "0" ] || [ "$RC" != "0" ]; then
    red "  FAILED: ${P:-0}/${T:-0} passed"
    printf '%s\n' "$OUT" | grep -A 12 '^ *not ok' | head -60
    FAILED=$((FAILED + 1))
  else
    green "  passed: ${P}/${T}"
  fi
done

echo
echo "=============================================================="
echo " Evidence host: ${EVIDENCE_HOST}"
echo " ${PROOF}: ${PASSED} of ${TOTAL} assertions passed, ${FAILED} failed"
if [ "$FAILED" -eq 0 ]; then
  green " ${PROOF} PROOF AND CONTROL BOTH PASSED"
  echo " This is TESTED. It is not CONFIRMED: an auditor says that, not the builder."
  echo "=============================================================="
  exit 0
fi
red " ${PROOF} FAILED"
echo "=============================================================="
exit 1
