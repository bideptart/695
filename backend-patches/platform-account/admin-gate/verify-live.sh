#!/usr/bin/env bash
# Proves the gate behaviourally, with a control for every zero.
# HOST must be named on every line of evidence. Reads only; changes nothing.
set -uo pipefail

BASE="${BASE:-https://api.mycountrymobile.com}"
CUSTOMER_TOKEN="${CUSTOMER_TOKEN:-}"
PLATFORM_TOKEN="${PLATFORM_TOKEN:-}"
READONLY_TOKEN="${READONLY_TOKEN:-}"

echo "verify-live: base $BASE   run from $(hostname) at $(date -u '+%F %T UTC')"
echo

code() {
  local method="$1" path="$2" token="${3:-}" body="${4:-{\}}"
  curl -s -o /dev/null -w '%{http_code}' -X "$method" "$BASE$path" \
    -H 'content-type: application/json' \
    ${token:+-H "authorization: Bearer $token"} \
    --data "$body" --max-time 20
}

pass=0; fail=0
expect() {
  local want="$1" got="$2" what="$3"
  if [ "$got" = "$want" ]; then echo "  PASS  $what -> $got"; pass=$((pass+1));
  else echo "  FAIL  $what -> $got (wanted $want)"; fail=$((fail+1)); fi
}

echo "1. the gate is on: a gated route with no token"
expect 401 "$(code POST /api/admin/company/list '' )" "POST /api/admin/company/list, no token"

echo
echo "2. the control for that zero: a route we know is public still answers"
expect 200 "$(code POST /api/admin/organisation/get-meta-data '' '{"domain":"https://unified.mycountrymobile.com"}')" \
  "POST /api/admin/organisation/get-meta-data, no token"

echo
echo "3. the control for the 404: an invented route"
expect 404 "$(code POST /api/admin/there-is-no-such-route "$PLATFORM_TOKEN")" "invented route"

if [ -n "$CUSTOMER_TOKEN" ]; then
  echo
  echo "4. a customer token does not open the admin surface"
  expect 401 "$(code POST /api/admin/company/list "$CUSTOMER_TOKEN")" "customer token on company/list"
  expect 401 "$(code POST /api/admin/rate/insert "$CUSTOMER_TOKEN")" "customer token on rate/insert"
else
  echo; echo "4. SKIPPED: set CUSTOMER_TOKEN to prove a customer token is refused"
fi

if [ -n "$READONLY_TOKEN" ]; then
  echo
  echo "5. a read_only platform token reads but does not write"
  expect 200 "$(code POST /api/admin/company/list "$READONLY_TOKEN")" "read_only on company/list"
  expect 403 "$(code POST /api/admin/rate/insert "$READONLY_TOKEN")" "read_only on rate/insert"
  expect 403 "$(code POST /api/admin/plan/create "$READONLY_TOKEN")" "read_only on plan/create"
else
  echo; echo "5. SKIPPED: set READONLY_TOKEN to prove the role split"
fi

echo
echo "6. D-1: the public answer carries branding and not api_url or status"
body=$(curl -s -X POST "$BASE/api/admin/organisation/get-meta-data" \
  -H 'content-type: application/json' \
  --data '{"domain":"https://unified.mycountrymobile.com"}' --max-time 20)
if echo "$body" | grep -q '"primary_color"'; then
  echo "  PASS  branding is present (control: primary_color found)"; pass=$((pass+1))
else
  echo "  FAIL  branding is missing, so the absence checks below prove nothing"; fail=$((fail+1))
fi
for field in api_url status; do
  if echo "$body" | grep -q "\"$field\""; then
    echo "  FAIL  $field is still returned to an unauthenticated caller"; fail=$((fail+1))
  else
    echo "  PASS  $field is not returned"; pass=$((pass+1))
  fi
done

echo
echo "7. the patch is in the RUNNING process, not only on disk"
echo "   run on mcm-backend-new (104.131.68.96):  stat -c '%y %n' /var/www/prod/default-api/dist/routers/Admin/index.js"
echo "                pm2 describe default-api | grep -i uptime"
echo "   the process must be NEWER than the file."

echo
echo "passed $pass, failed $fail"
[ "$fail" = "0" ]
