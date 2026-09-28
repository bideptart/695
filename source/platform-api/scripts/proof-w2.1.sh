#!/usr/bin/env bash
# W2.1 - Platform identity. The pack's proof, with its control.
#
# HOST: 134.119.214.215 ("215"), against a throwaway MySQL container, by default
# pa-test-int on 127.0.0.1:33620 and otherwise PA_PROOF_CONTAINER on
# PA_PROOF_DB_PORT. It never touches 104.194.8.181, never ucaas-mysql and never
# c12-rehearsal.
#
# Run:  bash scripts/proof-w2.1.sh
# Exit: 0 only if every check below passed.

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO"

# Defaults to lane PA-1's container. Set these two to run the same proof against
# whichever throwaway container is up. It changes nothing about what is tested.
CONTAINER="${PA_PROOF_CONTAINER:-pa-test-int}"
DB_PORT="${PA_PROOF_DB_PORT:-33620}"
API_PORT="${PA_PROOF_PORT:-18090}"
BASE="http://127.0.0.1:${API_PORT}/api/platform/v1"
EVIDENCE_HOST="134.119.214.215 (215), container ${CONTAINER} on 127.0.0.1:${DB_PORT}"

PASS=0
FAIL=0
SERVER_PID=""

green() { printf '\033[32m%s\033[0m\n' "$1"; }
red()   { printf '\033[31m%s\033[0m\n' "$1"; }

check() { # check <description> <actual> <expected>
  if [ "$2" = "$3" ]; then
    green "  PASS  $1 (got $2)"
    PASS=$((PASS + 1))
  else
    red   "  FAIL  $1 (expected $3, got $2)"
    FAIL=$((FAIL + 1))
  fi
}

cleanup() {
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
}
trap cleanup EXIT

echo "=============================================================="
echo " W2.1 - Platform identity: proof and control"
echo " Evidence host: ${EVIDENCE_HOST}"
echo " Date: $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo "=============================================================="

# ---------------------------------------------------------------- preconditions
if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  red "The throwaway container ${CONTAINER} is not running. Start it with:"
  echo "  docker run -d --name ${CONTAINER} -e MYSQL_ROOT_PASSWORD=<random> -p 127.0.0.1:${DB_PORT}:3306 mysql:8.0"
  exit 1
fi
if [ ! -f tests/.mysql-password ]; then
  red "tests/.mysql-password is missing. Put the container's root password there (mode 0600)."
  exit 1
fi

MYSQL_PW="$(cat tests/.mysql-password)"

export NODE_ENV=test
export DB_HOST=127.0.0.1
export DB_PORT="$DB_PORT"
# proof-setup.ts reuses the test harness, which reads this one.
export PA_TEST_DB_PORT="$DB_PORT"
export DB_USER=root
export DB_PASSWORD="$MYSQL_PW"
export DB_CONTROL_NAME=mcm_control_proof
export DB_MAIN_NAME=mycountrymobile_db_proof
export ADMIN_JWT_SECRET="proof-admin-secret-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
export JWT_SECRET="proof-customer-secret-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"
export MFA_ENC_KEY="cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
export CAPTCHA_PROVIDER=test
export PORT="$API_PORT"

sql() { docker exec -i "$CONTAINER" mysql -uroot -p"$MYSQL_PW" -N -B -e "$1" 2>/dev/null; }

# ------------------------------------------------------------------ 0. the stack
echo
echo "--- Preparing a clean stack ------------------------------------"
SETUP="$(npx tsx scripts/proof-setup.ts 2>/tmp/pa1-proof-setup.err)"
if [ -z "$SETUP" ]; then
  red "setup failed:"; cat /tmp/pa1-proof-setup.err; exit 1
fi
OWNER_TOKEN="$(printf '%s' "$SETUP" | python3 -c 'import sys,json;print(json.load(sys.stdin)["owner_token"])')"
L1_TOKEN="$(printf '%s' "$SETUP" | python3 -c 'import sys,json;print(json.load(sys.stdin)["l1_token"])')"
L1_UUID="$(printf '%s' "$SETUP" | python3 -c 'import sys,json;print(json.load(sys.stdin)["l1_uuid"])')"
field() { printf '%s' "$SETUP" | python3 -c "import sys,json;print(json.load(sys.stdin)['$1'])"; }
PLAN_UUID="$(field plan_uuid)"
CARD_VERSION_UUID="$(field rate_card_version_uuid)"
INVOICE_UUID="$(field invoice_uuid)"
echo "  migrations applied, catalogue seeded, two administrators created"
echo "  a draft rate card version, a plan and an issued invoice were seeded, so"
echo "  the three routes below have something real to act on"

# ------------------------------------------------- 0b. the bootstrap CLI runs
BOOTSTRAP_OUT="$(BOOTSTRAP_PASSWORD='a-long-bootstrap-password' npx tsx src/cli/bootstrap.ts \
  --email proof-bootstrap@example.test --force 2>&1)"
if printf '%s' "$BOOTSTRAP_OUT" | grep -q 'a-long-bootstrap-password'; then
  check "the bootstrap CLI prints no secret" "printed-a-secret" "no-secret"
else
  check "the bootstrap CLI prints no secret" "no-secret" "no-secret"
fi
if printf '%s' "$BOOTSTRAP_OUT" | grep -q 'legacy admins row: [0-9a-f]'; then
  check "the bootstrap CLI links the legacy admins row" "linked" "linked"
else
  check "the bootstrap CLI links the legacy admins row" "not-linked" "linked"
fi

# ------------------------------------------------------------- 1. start the API
echo
echo "--- Starting platform-api on port ${API_PORT} -------------------"
npx tsx src/server.ts > /tmp/pa1-proof-server.log 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 60); do
  if curl -fsS "${BASE}/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
if ! curl -fsS "${BASE}/health" >/dev/null 2>&1; then
  red "platform-api did not come up. Log:"; cat /tmp/pa1-proof-server.log; exit 1
fi
echo "  up: $(grep -m1 'listening' /tmp/pa1-proof-server.log || echo 'running')"

code() { # code <method> <path> [token] [body]
  local method="$1" path="$2" token="${3:-}" body="${4:-{\}}"
  if [ -n "$token" ]; then
    curl -s -o /tmp/pa1-body.json -w '%{http_code}' -X "$method" "${BASE}${path}" \
      -H 'content-type: application/json' -H "authorization: Bearer ${token}" -d "$body"
  else
    curl -s -o /tmp/pa1-body.json -w '%{http_code}' -X "$method" "${BASE}${path}" \
      -H 'content-type: application/json' -d "$body"
  fi
}

# One request, both answers. The earlier version made a second request just to
# read the header, which for a route that CREATES something meant the create
# happened twice and the real call answered 409.
# Sets STATUS and GATE. Not called in a $( ) substitution, because that would
# run it in a subshell and the variables would never reach the caller.
GATE=''
STATUS=''
do_call() { # do_call <method> <path> <token> <body>
  local method="$1" path="$2" token="$3" body="${4:-{\}}"
  STATUS="$(curl -s -D /tmp/pa1-headers.txt -o /tmp/pa1-body.json -w '%{http_code}' -X "$method" "${BASE}${path}" \
    -H 'content-type: application/json' -H "authorization: Bearer ${token}" -d "$body")"
  GATE="$(tr -d '\r' < /tmp/pa1-headers.txt | awk 'tolower($1)=="x-platform-gate:"{print $2}')"
}

gate_header() { # gate_header <method> <path> <token> <body>
  curl -s -D - -o /dev/null -X "$1" "${BASE}${2}" \
    -H 'content-type: application/json' -H "authorization: Bearer ${3}" -d "${4:-{\}}" \
    | tr -d '\r' | awk 'tolower($1)=="x-platform-gate:"{print $2}'
}

# -------------------------------------------------------- 2. THE PROOF: refusals
echo
echo "--- PROOF: support_l1 on three finance-only routes -------------"
VOID_PATH="/invoices/${INVOICE_UUID}/void"

for path in /plan/upsert /rate/insert "$VOID_PATH"; do
  check "support_l1 POST ${path}" "$(code POST "$path" "$L1_TOKEN")" "403"
done

echo
echo "--- PROOF: all three refusals are in the audit table -----------"
for key in plan.edit rate.edit invoice.void; do
  n="$(sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
            WHERE outcome='refused' AND permission_key='${key}'
              AND actor_uuid='${L1_UUID}' AND ip IS NOT NULL AND ip <> ''")"
  check "audited refusal with actor, address and key for ${key}" "${n:-0}" "1"
done

echo "  the rows, as recorded:"
sql "SELECT id, actor_email, ip, permission_key, route, outcome, status_code
       FROM ${DB_CONTROL_NAME}.admin_action_audit
      WHERE outcome='refused' AND actor_uuid='${L1_UUID}'
      ORDER BY id" | sed 's/^/    /'

# ---------------------------------------------------- 3. THE CONTROL: the owner
echo
echo "--- CONTROL: a platform_owner on the same three routes ---------"
echo "  All three routes are now real: PA-6 built /plan/upsert and /rate/insert,"
echo "  PA-7 built the void route. The gate must ALLOW, and the handler must do"
echo "  the work, so each of the three answers a genuine 200."

# /plan/upsert: the first call CREATES a draft version (201), the second AMENDS
# the same draft (200). Both are the handler doing real work, not a stub.
do_call POST /plan/upsert "$OWNER_TOKEN" "{\"plan_uuid\":\"${PLAN_UUID}\",\"name\":\"Proof v1\",\"price\":\"20.00\"}"
check "platform_owner gate on POST /plan/upsert" "$GATE" "allow"
check "platform_owner creates a plan version with POST /plan/upsert" "$STATUS" "201"
PLAN_VERSION_UUID="$(python3 -c 'import json;print(json.load(open("/tmp/pa1-body.json"))["data"]["uuid"])' 2>/dev/null || echo '')"
echo "    created plan version ${PLAN_VERSION_UUID}"
do_call POST /plan/upsert "$OWNER_TOKEN" "{\"plan_uuid\":\"${PLAN_UUID}\",\"version_uuid\":\"${PLAN_VERSION_UUID}\",\"entitlements\":[{\"code\":\"free_calls\",\"kind\":\"allowance\",\"value_numeric\":100,\"unit\":\"minute\"}]}"
check "platform_owner gate on the amend" "$GATE" "allow"
check "platform_owner AMENDS it with POST /plan/upsert, a genuine 200" "$STATUS" "200"
ENT_COUNT="$(sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.plan_entitlement WHERE plan_version_uuid='${PLAN_VERSION_UUID}'")"
check "the entitlement really was written" "${ENT_COUNT:-0}" "1"

# /rate/insert: the first insert is a 201, the same prefix again is an UPDATE
# and a genuine 200.
RATE_BODY="{\"version_uuid\":\"${CARD_VERSION_UUID}\",\"dialprefix\":\"44\",\"rate\":\"0.5670\",\"destination\":\"United Kingdom\"}"
do_call POST /rate/insert "$OWNER_TOKEN" "$RATE_BODY"
check "platform_owner gate on POST /rate/insert" "$GATE" "allow"
check "platform_owner inserts a rate with POST /rate/insert" "$STATUS" "201"
do_call POST /rate/insert "$OWNER_TOKEN" "{\"version_uuid\":\"${CARD_VERSION_UUID}\",\"dialprefix\":\"44\",\"rate\":\"0.6000\",\"destination\":\"United Kingdom\"}"
check "platform_owner UPDATES the same rate, a genuine 200" "$STATUS" "200"
RATE_AFTER="$(sql "SELECT rate_micros FROM ${DB_CONTROL_NAME}.rate_card_version_rate WHERE version_uuid='${CARD_VERSION_UUID}' AND dialprefix='44'")"
check "the rate really changed in the database" "${RATE_AFTER:-none}" "600000"

# invoice.void is a two-person key, so the first answer is 202, not a refusal.
check "platform_owner POST \${VOID_PATH} asks for a second approver" \
  "$(code POST "$VOID_PATH" "$OWNER_TOKEN" '{"reason":"proof run"}')" "202"
APPROVAL="$(python3 -c 'import json;print(json.load(open("/tmp/pa1-body.json"))["data"]["approval_request_uuid"])')"

SECOND="$(npx tsx -e '
import { randomUUID } from "node:crypto";
import { closePools, control } from "./src/db/pool";
import { exec, one } from "./src/db/query";
import { hashPassword } from "./src/services/admins";
import { createSession } from "./src/services/sessions";
import { mintPlatformToken } from "./src/services/tokens";
(async () => {
  const uuid = randomUUID();
  await exec(control(), "INSERT INTO admin_user (uuid, email, password_hash, status) VALUES (?,?,?,\x27active\x27)",
    [uuid, "proof-owner-2@example.test", await hashPassword(randomUUID())]);
  const role: any = await one(control(), "SELECT uuid FROM admin_role WHERE role_key = \x27platform_owner\x27");
  await exec(control(), "INSERT INTO admin_grant (uuid, admin_user_uuid, role_uuid, scope_kind, scope_organisations, scope_companies, includes_future, granted_by, granted_at) VALUES (?,?,?,\x27all\x27,\x27[]\x27,\x27[]\x27,1,?,NOW())",
    [randomUUID(), uuid, role.uuid, uuid]);
  const s = await createSession({ adminUuid: uuid, ip: "127.0.0.1", userAgent: "proof", mfaPassed: true });
  process.stdout.write(mintPlatformToken({ adminUuid: uuid, sessionUuid: s.uuid, email: "proof-owner-2@example.test", mfaPassed: true }).token);
  await closePools();
})();' 2>/dev/null)"

check "a second owner approves the request" \
  "$(code POST "/approvals/${APPROVAL}/approve" "$SECOND" '{"note":"proof run"}')" "200"
check "platform_owner VOIDS the invoice after approval, a genuine 200" \
  "$(code POST "$VOID_PATH" "$OWNER_TOKEN" '{"reason":"proof run"}')" "200"
VOID_STATUS="$(sql "SELECT status FROM ${DB_CONTROL_NAME}.invoice WHERE uuid='${INVOICE_UUID}'")"
check "the invoice really is void in the database" "${VOID_STATUS:-none}" "void"

echo
echo "--- CONTROL: a genuine 200 on an implemented route -------------"
check "support_l1 GET /audit"       "$(code GET /audit "$L1_TOKEN")"    "403"
check "platform_owner GET /audit"   "$(code GET /audit "$OWNER_TOKEN")" "200"
check "platform_owner GET /companies" "$(code GET /companies "$OWNER_TOKEN")" "200"

# ------------------------------------------------------- 4. CONTROL: 404 and 401
echo
echo "--- CONTROL: an invented route, and a customer token -----------"
check "an invented route returns 404" "$(code POST /invented/route "$OWNER_TOKEN")" "404"

CUSTOMER_TOKEN="$(npx tsx -e '
import jwt from "jsonwebtoken";
process.stdout.write(jwt.sign({ uuid: "customer-1", company_uuid: "c1" }, process.env.JWT_SECRET as string, { algorithm: "HS256", expiresIn: "1h" }));
' 2>/dev/null)"
check "a customer token returns 401" "$(code POST "$VOID_PATH" "$CUSTOMER_TOKEN")" "401"
REASON="$(python3 -c 'import json;print(json.load(open("/tmp/pa1-body.json"))["error"]["code"])')"
check "the customer token failed on its SIGNATURE, not a table lookup" "$REASON" "TOKEN_SIGNATURE_INVALID"

echo
echo "--- CONTROL: all four appear in the audit table ----------------"
FOUR="$(sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit
              WHERE (status_code=404 AND reason='ROUTE_NOT_FOUND')
                 OR (status_code=401 AND reason='TOKEN_SIGNATURE_INVALID')
                 OR (status_code=202)
                 OR (outcome='allowed' AND permission_key='audit.view')")"
if [ "${FOUR:-0}" -ge 4 ]; then
  check "the 404, the 401, the 202 and the allow are all recorded" "recorded" "recorded"
else
  check "the 404, the 401, the 202 and the allow are all recorded" "only ${FOUR:-0}" "recorded"
fi

# --------------------------------------- 5. PROOF: it refuses an undeclared route
echo
echo "--- PROOF: the service refuses to start without a permission key"
if UNDECLARED="$(npx tsx scripts/proof-undeclared-route.ts 2>&1)"; then
  check "an undeclared route stops the service coming up" "refused" "refused"
  printf '%s\n' "$UNDECLARED" | sed 's/^/    /'
else
  check "an undeclared route stops the service coming up" "came-up-anyway" "refused"
  printf '%s\n' "$UNDECLARED" | sed 's/^/    /'
fi

# ------------------------------------------------- 6. the audit chain is intact
echo
echo "--- The audit chain over everything above ----------------------"
if CHAIN="$(npx tsx src/cli/verify-chain.ts 2>&1)"; then
  check "the audit hash chain verifies" "intact" "intact"
else
  check "the audit hash chain verifies" "broken" "intact"
fi
printf '%s\n' "$CHAIN" | sed 's/^/    /'

TOTAL_ROWS="$(sql "SELECT COUNT(*) FROM ${DB_CONTROL_NAME}.admin_action_audit")"

# ------------------------------------------------------------------- the verdict
echo
echo "=============================================================="
echo " Evidence host: ${EVIDENCE_HOST}"
echo " Audit rows written during this run: ${TOTAL_ROWS:-unknown}"
echo " Checks passed: ${PASS}   failed: ${FAIL}"
if [ "$FAIL" -eq 0 ]; then
  green " W2.1 PROOF AND CONTROL BOTH PASSED"
  echo " This is TESTED. It is not CONFIRMED: an auditor says that, not the builder."
  echo "=============================================================="
  exit 0
fi
red " W2.1 FAILED"
echo "=============================================================="
exit 1
