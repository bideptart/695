#!/usr/bin/env bash
# Every proof this service carries, in one run, with one verdict.
#
# HOST: 134.119.214.215 ("215"), against a throwaway MySQL container, by default
# pa-test-int on 127.0.0.1:33620. It never touches 104.194.8.181, never
# ucaas-mysql and never c12-rehearsal.
#
# Run:  npm run proof:all
# Exit: 0 only if every proof passed.

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

CONTAINER="${PA_PROOF_CONTAINER:-pa-test-int}"
DB_PORT="${PA_PROOF_DB_PORT:-${PA_TEST_DB_PORT:-33620}}"
export PA_PROOF_CONTAINER="$CONTAINER"
export PA_PROOF_DB_PORT="$DB_PORT"
export PA_TEST_DB_PORT="$DB_PORT"

green() { printf '\033[32m%s\033[0m\n' "$1"; }
red()   { printf '\033[31m%s\033[0m\n' "$1"; }

PROOFS=(w2.1 w3.1 w3.2 w4.2 w4.3 w4.4 int.1 int.2 audit security)
declare -a RESULTS=()
FAILED=0

echo "=============================================================="
echo " EVERY PROOF"
echo " Evidence host: 134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"
echo " Date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "=============================================================="

for proof in "${PROOFS[@]}"; do
  echo
  echo "##############################################################"
  echo "# ${proof}"
  echo "##############################################################"
  case "$proof" in
    w2.1) bash scripts/proof-w2.1.sh ;;
    w4.2) bash scripts/proof-w4.2.sh ;;
    *)    bash scripts/proof-suite.sh "$proof" ;;
  esac
  rc=$?
  if [ "$rc" -eq 0 ]; then
    RESULTS+=("PASS  ${proof}")
  else
    RESULTS+=("FAIL  ${proof}")
    FAILED=$((FAILED + 1))
  fi
done

echo
echo "=============================================================="
echo " THE VERDICT"
echo " Evidence host: 134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"
echo "--------------------------------------------------------------"
for line in "${RESULTS[@]}"; do
  case "$line" in
    PASS*) green "  $line" ;;
    *)     red   "  $line" ;;
  esac
done
echo "--------------------------------------------------------------"
if [ "$FAILED" -eq 0 ]; then
  green " ALL ${#PROOFS[@]} PROOFS PASSED, EACH WITH ITS CONTROL"
  echo " This is TESTED. It is not CONFIRMED: an auditor says that, not the builder."
  echo " Nothing here is deployed."
  echo "=============================================================="
  exit 0
fi
red " ${FAILED} OF ${#PROOFS[@]} PROOFS FAILED"
echo "=============================================================="
exit 1
