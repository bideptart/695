#!/usr/bin/env bash
# Shared helpers for the PA-10 harness. Sourced, never run on its own.
#
# HOST DISCIPLINE. Every line of evidence this harness prints names the host it
# came from. Three hosts appear:
#   215  = 134.119.214.215, this machine, where everything is built and run
#   181  = 104.194.8.181 (ssh alias mcm-api-new), the live box. READ ONLY.
#   pa10 = the throwaway MySQL container on 127.0.0.1, started by run-all.sh
# Nothing here writes to 181, load-tests 181, or places a call.

set -uo pipefail

export PA10_215="134.119.214.215 (215, this build host)"
export PA10_181="104.194.8.181 (181, live; READ ONLY)"

export PA10_CONTAINER="${PA10_CONTAINER:-pa-test-pa10-mysql}"
export PA10_DB_PORT="${PA10_DB_PORT:-33621}"
export PA10_API_PORT="${PA10_API_PORT:-18190}"
export PA10_DB="${PA10_215}, container ${PA10_CONTAINER} on 127.0.0.1:${PA10_DB_PORT}"

PA10_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PA10_ROOT
export PA10_EVIDENCE="${PA10_ROOT}/evidence"

PA10_PASS=0
PA10_FAIL=0
PA10_SKIP=0

green() { printf '\033[32m%s\033[0m\n' "$1"; }
red()   { printf '\033[31m%s\033[0m\n' "$1"; }
amber() { printf '\033[33m%s\033[0m\n' "$1"; }

# This harness names no other checkout in its own files - see
# tests/tests-are-self-contained-test.cjs. Every path to another repository
# comes from the environment only, and a missing one fails fast, naming
# itself, rather than guessing. Set them by sourcing
# backend-patches/platform-account/deploy-steps/harness.env.example (or your
# own copy of it) before calling run-all.sh: PA10_ENV=<that file> bash
# tests/platform/run-all.sh
require_env() { # require_env <VAR NAME>
  if [ -z "${!1:-}" ]; then
    red "REFUSING: \$$1 is not set. This harness takes every other checkout's" >&2
    red "path from the environment only - see" >&2
    red "backend-patches/platform-account/deploy-steps/harness.env.example" >&2
    exit 2
  fi
}

require_env PLATFORM_API
require_env METERING
require_env DIALPLAN
export PLATFORM_API METERING DIALPLAN
export ADMIN_GATE="${ADMIN_GATE:-/home/ucaas/wt-default-api-admin-gate}"
export CONSOLE="${CONSOLE:-/home/ucaas/wt-admin-portal-platform}"

mkdir -p "$PA10_EVIDENCE"

# check <description> <actual> <expected> [host]
check() {
  local host="${4:-$PA10_DB}"
  if [ "$2" = "$3" ]; then
    green "  PASS  $1 (got $2)  [host: ${host}]"
    PA10_PASS=$((PA10_PASS + 1))
  else
    red "  FAIL  $1 (expected $3, got $2)  [host: ${host}]"
    PA10_FAIL=$((PA10_FAIL + 1))
  fi
}

# check_in <description> <actual> <space separated allowed> [host]
check_in() {
  local host="${4:-$PA10_DB}" ok=no w
  for w in $3; do [ "$2" = "$w" ] && ok=yes; done
  if [ "$ok" = yes ]; then
    green "  PASS  $1 (got $2, one of: $3)  [host: ${host}]"
    PA10_PASS=$((PA10_PASS + 1))
  else
    red "  FAIL  $1 (expected one of $3, got $2)  [host: ${host}]"
    PA10_FAIL=$((PA10_FAIL + 1))
  fi
}

# not_testable <description> <what it would take>
not_testable() {
  amber "  NOT TESTABLE HERE  $1"
  amber "                     what it would take: $2"
  PA10_SKIP=$((PA10_SKIP + 1))
}

banner() { # banner <section id> <title>
  echo "=============================================================="
  echo " $1 - $2"
  echo " Evidence host: ${PA10_DB}"
  echo " Date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
  echo "=============================================================="
}

verdict() { # verdict <section id>
  echo
  echo "--------------------------------------------------------------"
  echo " $1: ${PA10_PASS} passed, ${PA10_FAIL} failed, ${PA10_SKIP} not testable here"
  echo " Evidence host: ${PA10_DB}"
  if [ "$PA10_FAIL" -eq 0 ]; then
    green " $1 PASS"
    echo " TESTED, not CONFIRMED. An auditor says CONFIRMED, not the builder."
    echo "=============================================================="
    return 0
  fi
  red " $1 FAIL"
  echo "=============================================================="
  return 1
}

# The throwaway container must be up, and must not be one of the forbidden ones.
require_container() {
  case "$PA10_CONTAINER" in
    ucaas-mysql|c12-rehearsal)
      red "REFUSING: ${PA10_CONTAINER} is not a throwaway container."; exit 2 ;;
  esac
  if [ "$PA10_DB_PORT" = "3306" ]; then
    red "REFUSING: port 3306 is the shared MySQL, not a throwaway."; exit 2
  fi
  if ! docker ps --format '{{.Names}}' | grep -qx "$PA10_CONTAINER"; then
    red "The throwaway container ${PA10_CONTAINER} is not running. run-all.sh starts it."
    exit 1
  fi
}

# node_modules for the TypeScript helpers under tests/platform. A symlink to the
# platform-api tree, made at run time and gitignored: this harness installs nothing.
link_node_modules() {
  if [ ! -e "${PA10_ROOT}/node_modules" ]; then
    ln -s "${PLATFORM_API}/node_modules" "${PA10_ROOT}/node_modules"
  fi
}

# WHERE THIS LANE KEEPS ITS DATABASE PASSWORD, and why not where the repo says.
# platform-api's README puts it in platform-api/tests/.mysql-password - ONE path,
# shared by every lane. Lanes running side by side clobber each other's: this
# harness hit "Access denied for user 'root'" mid-run because another lane had
# just written its own container's password there. So the password of record is
# this lane's own file, and the shared one is written only as a courtesy for
# the repo's scripts that insist on reading it.
PA10_PWFILE="${PA10_EVIDENCE}/.mysql-password"

pa10_password() {
  if [ -s "$PA10_PWFILE" ]; then cat "$PA10_PWFILE"
  else cat "${PLATFORM_API}/tests/.mysql-password" 2>/dev/null; fi
}

# Does the password actually open the container? Checked, never assumed.
pa10_password_works() {
  docker exec "$PA10_CONTAINER" mysql -uroot -p"$(pa10_password)" -e 'SELECT 1' \
    >/dev/null 2>&1
}

# The environment the platform-api stack runs under for every section here.
pa10_api_env() {
  export NODE_ENV=test
  export DB_HOST=127.0.0.1
  export DB_PORT="$PA10_DB_PORT"
  export PA_TEST_DB_PORT="$PA10_DB_PORT"
  export DB_USER=root
  export DB_PASSWORD="$(pa10_password)"
  export PA_TEST_DB_PASSWORD="$DB_PASSWORD"
  export DB_CONTROL_NAME=mcm_control_pa10
  export DB_MAIN_NAME=mycountrymobile_db_pa10
  export ADMIN_JWT_SECRET="pa10-admin-secret-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
  export JWT_SECRET="pa10-customer-secret-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
  export MFA_ENC_KEY="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
  export CAPTCHA_PROVIDER=test
  export PORT="$PA10_API_PORT"
  export PA10_BASE="http://127.0.0.1:${PA10_API_PORT}/api/platform/v1"
}

pa10_sql() { # pa10_sql <statement>
  docker exec -i "$PA10_CONTAINER" mysql -uroot -p"$(pa10_password)" \
    -N -B -e "$1" 2>/dev/null
}

PA10_SERVER_PID=""
start_platform_api() {
  ( cd "$PLATFORM_API" && npx tsx src/server.ts ) > "${PA10_EVIDENCE}/platform-api.log" 2>&1 &
  PA10_SERVER_PID=$!
  local i
  for i in $(seq 1 90); do
    curl -fsS "${PA10_BASE}/health" >/dev/null 2>&1 && return 0
    sleep 0.5
  done
  red "platform-api did not come up on 127.0.0.1:${PA10_API_PORT}. Log:"
  tail -30 "${PA10_EVIDENCE}/platform-api.log"
  return 1
}

stop_platform_api() {
  if [ -n "$PA10_SERVER_PID" ] && kill -0 "$PA10_SERVER_PID" 2>/dev/null; then
    kill "$PA10_SERVER_PID" 2>/dev/null
    wait "$PA10_SERVER_PID" 2>/dev/null
  fi
  PA10_SERVER_PID=""
}

# code <method> <path> [token] [body] -> prints the HTTP status, body in $PA10_BODY
# A GET carries no body. An earlier version sent one on every request and every
# GET answered 400 BODY_NOT_JSON - caught by the control, which failed too.
PA10_BODY="${PA10_EVIDENCE}/.last-body.json"
code() {
  local method="$1" path="$2" token="${3:-}" body="${4:-}"
  local -a args=(-s -o "$PA10_BODY" -w '%{http_code}' -X "$method" "${PA10_BASE}${path}")
  [ -n "$token" ] && args+=(-H "authorization: Bearer ${token}")
  if [ -n "$body" ]; then
    args+=(-H 'content-type: application/json' -d "$body")
  fi
  curl "${args[@]}"
}

jfield() { python3 -c "import json,sys;print(json.load(open('$PA10_BODY'))$1)" 2>/dev/null || echo ""; }
