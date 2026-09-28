#!/usr/bin/env bash
# W4.2 - Invoicing and dunning. The pack's proof, with its control.
#
# The pack states it as: "For one closed month, the sum of invoice totals equals
# the revenue dashboard figure, equals the sum of ledger credits to the revenue
# account. Three paths, one number. Separately, a failed payment walks the
# ladder and each step is recorded."
# Control: "Issue a credit note: all three paths move together, by the same
# amount."
#
# It is implemented as automated tests, because the proof has to run on every
# change and not only when somebody remembers to run a script. This wrapper runs
# exactly those tests and names the host on the evidence.
#
# HOST: 134.119.214.215 ("215"), against a throwaway MySQL container, by default
# pa-test-int on 127.0.0.1:33620. It never touches 104.194.8.181, never
# ucaas-mysql and never c12-rehearsal.
#
# Run:  bash scripts/proof-w4.2.sh
# Exit: 0 only if every test below passed.

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

CONTAINER="${PA_PROOF_CONTAINER:-pa-test-int}"
DB_PORT="${PA_PROOF_DB_PORT:-33620}"
export PA_TEST_DB_PORT="$DB_PORT"

green() { printf '\033[32m%s\033[0m\n' "$1"; }
red()   { printf '\033[31m%s\033[0m\n' "$1"; }

echo "=============================================================="
echo " W4.2 - Invoicing and dunning: proof and control"
echo " Evidence host: 134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"
echo " Date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "=============================================================="

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  red "The throwaway container ${CONTAINER} is not running. Start it with:"
  echo "  docker run -d --name ${CONTAINER} -e MYSQL_ROOT_PASSWORD=<random> -p 127.0.0.1:${DB_PORT}:3306 mysql:8.0"
  exit 1
fi
if [ ! -f tests/.mysql-password ]; then
  red "tests/.mysql-password is missing. Put the container's root password there (mode 0600)."
  exit 1
fi

FAILED=0

run() { # run <description> <test file>
  echo
  echo "--- $1 "
  if npx tsx --test "$2"; then
    green "  PASSED  $1"
  else
    red   "  FAILED  $1"
    FAILED=1
  fi
}

run "PROOF and CONTROL: three paths, one number, and a credit note moves all three" \
  tests/integration/pa7-ledger-proof.test.ts
run "PROOF: a failed payment walks the whole ladder, each step recorded and reversible" \
  tests/integration/pa7-dunning.test.ts
run "PROOF (pack F1): the invoice run is killed and resumes with no partial invoice" \
  tests/integration/pa7-run-resume.test.ts
run "PROOF (defect D-4): a replayed payment retry cannot charge twice" \
  tests/integration/pa7-payments-wallet.test.ts
run "The invoice object: drafts, gapless numbering, immutability, void" \
  tests/integration/pa7-invoices.test.ts
run "The revenue metrics, and the honest reading of the old dashboard tile" \
  tests/integration/pa7-revenue.test.ts

echo
echo "=============================================================="
echo " Evidence host: 134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"
if [ "$FAILED" -eq 0 ]; then
  green " W4.2 PROOF AND CONTROL BOTH PASSED"
  echo " This is TESTED. It is not CONFIRMED: an auditor says that, not the builder."
  echo "=============================================================="
  exit 0
fi
red " W4.2 FAILED"
echo "=============================================================="
exit 1
