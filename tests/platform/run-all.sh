#!/usr/bin/env bash
# PA-10 - the whole security, load and stress harness, one command, one verdict.
#
#   bash tests/platform/run-all.sh              everything
#   bash tests/platform/run-all.sh s1 s7        only those sections
#   bash tests/platform/run-all.sh --list       what the section names are
#
# WHERE THIS RUNS. Everything is built and driven on 134.119.214.215 ("215"),
# against a throwaway MySQL container this script starts and removes. Two
# sections read 104.194.8.181 and only read it: S5 connect-scans its public
# ports, S6/181 lists .env backup file names and modes, and the 12.2 baseline
# reads pm2 counters and log sizes. Nothing writes to 181, load-tests 181, or
# places a call anywhere.
#
# WHAT A PASS MEANS. TESTED. Not CONFIRMED - an auditor says that, and not the
# builder. Nothing in this lane is merged or deployed.
#
# Environment you may set:
#   PA10_CONTAINER   throwaway container name   (default pa-test-pa10-mysql)
#   PA10_DB_PORT     its host port              (default 33621)
#   PA10_API_PORT    platform-api's port        (default 18190)
#   PA10_KEEP=1      leave the container up afterwards, to poke at it
#   PA10_ENV         a file to source first, setting PLATFORM_API, METERING,
#                    DIALPLAN and the rest of this lane's other-checkout paths
#                    (example: backend-patches/platform-account/deploy-steps/
#                    harness.env.example). This script and everything under
#                    tests/platform/ name no such path themselves - see
#                    tests/tests-are-self-contained-test.cjs.

if [ -n "${PA10_ENV:-}" ]; then
  # shellcheck disable=SC1090
  . "$PA10_ENV"
fi

. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

SECTIONS=(s1 s2 s3s4 s5 s6 s6-181 s7 s9 s10 l1l4 l5 f baseline)

if [ "${1:-}" = "--list" ]; then
  printf '%s\n' "${SECTIONS[@]}"; exit 0
fi

WANT=("$@")
[ ${#WANT[@]} -eq 0 ] && WANT=("${SECTIONS[@]}")
wanted() { local w; for w in "${WANT[@]}"; do [ "$w" = "$1" ] && return 0; done; return 1; }

echo "=============================================================="
echo " PA-10 - security, load and stress"
echo " Build host:  ${PA10_215}"
echo " Live host:   ${PA10_181} - read only, never written"
echo " Throwaway:   ${PA10_CONTAINER} on 127.0.0.1:${PA10_DB_PORT}"
echo " Date:        $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo " Sections:    ${WANT[*]}"
echo "=============================================================="

# --------------------------------------------------------- the throwaway DB
case "$PA10_CONTAINER" in
  ucaas-mysql|c12-rehearsal) red "REFUSING: ${PA10_CONTAINER} is not a throwaway."; exit 2 ;;
esac
[ "$PA10_DB_PORT" = "3306" ] && { red "REFUSING: port 3306."; exit 2; }

PWFILE="${PLATFORM_API}/tests/.mysql-password"

start_throwaway_db() {
  echo "--- Starting ${PA10_CONTAINER} ---------------------------------"
  docker rm -f "$PA10_CONTAINER" >/dev/null 2>&1
  PW="$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 20)"
  docker run -d --name "$PA10_CONTAINER" -e MYSQL_ROOT_PASSWORD="$PW" \
    -p "127.0.0.1:${PA10_DB_PORT}:3306" mysql:8.0 >/dev/null
  printf '%s' "$PW" > "$PA10_PWFILE"; chmod 600 "$PA10_PWFILE"
  # Create the shared file only if no other lane has one. platform-api's tests
  # read PA_TEST_DB_PASSWORD in preference to it (tests/integration/harness.ts),
  # and proof-suite.sh only checks that it EXISTS - so overwriting another
  # lane's password there would break their run to no benefit of ours.
  [ -s "$PWFILE" ] || { printf '%s' "$PW" > "$PWFILE"; chmod 600 "$PWFILE"; }
  for _ in $(seq 1 120); do
    docker exec "$PA10_CONTAINER" mysql -uroot -p"$PW" -e 'SELECT 1' >/dev/null 2>&1 && break
    sleep 1
  done
  echo "    up. Password of record: ${PA10_PWFILE} (mode 600, gitignored)."
  echo "    A copy goes to ${PWFILE} for the repo's own scripts, but that path"
  echo "    is shared by every lane and another lane may overwrite it at any"
  echo "    moment - which is exactly what happened mid-run once."
}

echo
if ! docker ps --format '{{.Names}}' | grep -qx "$PA10_CONTAINER"; then
  start_throwaway_db
elif ! pa10_password_works; then
  amber "    ${PA10_CONTAINER} is running but the password on file does not open"
  amber "    it - another lane has overwritten the shared file. Recreating."
  start_throwaway_db
else
  echo "    reusing the container already running; its password still works"
fi

pa10_api_env
# The repo's proof scripts only check that the shared file exists; its tests
# take PA_TEST_DB_PASSWORD, which pa10_api_env exports. So make sure it exists
# and otherwise leave whatever another lane put there alone.
[ -s "$PWFILE" ] || { printf '%s' "$(pa10_password)" > "$PWFILE"; chmod 600 "$PWFILE"; }
link_node_modules

# ---------------------------------------------------------------- the stack
needs_stack() { wanted s1 || wanted s2 || wanted s7 || wanted l1l4 || wanted f; }
if needs_stack; then
  echo
  echo "--- Building a clean stack -------------------------------------"
  echo "    platform-api's own scripts/proof-setup.ts, then this lane's seed"
  ( cd "$PLATFORM_API" && npx tsx scripts/proof-setup.ts ) > "${PA10_EVIDENCE}/proof-setup.json" 2>&1 \
    || { red "proof-setup failed:"; tail -20 "${PA10_EVIDENCE}/proof-setup.json"; exit 1; }
  node "${PA10_ROOT}/seed.mjs" > "${PA10_EVIDENCE}/seed.json" 2>"${PA10_EVIDENCE}/seed.err" \
    || { red "seed failed:"; cat "${PA10_EVIDENCE}/seed.err"; exit 1; }
  echo "    two companies, four company-scoped administrators, four unscoped"
  echo "    controls, one platform_owner, and five tokens that must all fail"
fi

# ----------------------------------------------------------------- run them
declare -a RESULTS=()
FAILED=0

run_section() { # run_section <name> <needs a live API: yes|no> <command...>
  local name="$1" needs_api="$2"; shift 2
  wanted "$name" || return 0
  echo
  echo "##############################################################"
  echo "# ${name}"
  echo "##############################################################"
  if [ "$needs_api" = yes ]; then
    start_platform_api || { RESULTS+=("FAIL  ${name} (api would not start)"); FAILED=$((FAILED+1)); return; }
  fi
  "$@"
  local rc=$?
  [ "$needs_api" = yes ] && stop_platform_api
  if [ "$rc" -eq 0 ]; then RESULTS+=("PASS  ${name}")
  else RESULTS+=("FAIL  ${name}"); FAILED=$((FAILED + 1)); fi
}

R="$PA10_ROOT"
run_section s1     yes bash "$R/s1-tenant-isolation.sh"
run_section s2     yes env PA10_SEED="${PA10_EVIDENCE}/seed.json" python3 "$R/s2-probe.py"
run_section s3s4   yes bash "$R/s3-s4-boot-and-tokens.sh"
run_section s5     no  bash "$R/s5-port-scan-181.sh"
run_section s6     no  python3 "$R/s6-secret-scan.py"
run_section s6-181 no  bash "$R/s6-envbak-181.sh"
run_section s7     yes bash "$R/s7-recording-audit.sh"
run_section s9     no  bash "$R/s9-dependency-scan.sh"
run_section s10    no  python3 "$R/s10-emergency-matrix.py"
run_section l1l4   no  bash "$R/l1-l4-load.sh"
run_section l5     no  bash "$R/l5-console-bundle.sh"
run_section f      no  bash "$R/f-stress.sh"
run_section baseline no bash "$R/baseline-181.sh"

# ------------------------------------------------------------------ tidy up
if [ "${PA10_KEEP:-0}" != "1" ]; then
  echo
  echo "--- Removing the throwaway container ---------------------------"
  docker rm -f "$PA10_CONTAINER" >/dev/null 2>&1 && echo "    ${PA10_CONTAINER} removed"
  docker rm -f pa-test-pa10-metering >/dev/null 2>&1
  rm -f "$PA10_PWFILE"   # the shared file is not ours to delete
else
  amber "    PA10_KEEP=1, so ${PA10_CONTAINER} is still running. Remove it with:"
  amber "      docker rm -f ${PA10_CONTAINER}"
fi

# ------------------------------------------------------------- the verdict
echo
echo "=============================================================="
echo " THE VERDICT"
echo " Build host: ${PA10_215}"
echo " Evidence and logs: ${PA10_EVIDENCE}"
echo "--------------------------------------------------------------"
for line in "${RESULTS[@]}"; do
  case "$line" in PASS*) green "  $line" ;; *) red "  $line" ;; esac
done
echo "--------------------------------------------------------------"
if [ "$FAILED" -eq 0 ]; then
  green " EVERY SECTION PASSED, EACH WITH ITS CONTROL"
else
  red " ${FAILED} SECTION(S) FAILED"
  echo " A failure here is a finding, not a broken script until proven"
  echo " otherwise. Read the section's own output: each one prints its"
  echo " control beside its claim."
fi
echo
echo " This is TESTED. It is not CONFIRMED, MERGED or DEPLOYED."
echo " Read docs/PA10-SECURITY-LOAD-STRESS-REPORT-2026-09-22.md for what"
echo " could not be tested here and what it would take."
echo "=============================================================="
exit $([ "$FAILED" -eq 0 ] && echo 0 || echo 1)
