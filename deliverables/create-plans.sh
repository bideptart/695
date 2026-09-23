#!/usr/bin/env bash
# Creates the Support (CX) and Sell plan records, then confirms each one is live.
#
#   APPLY=1 bash create-plans.sh      # asks for the token, creates, verifies
#   bash create-plans.sh              # dry run: shows what it would do
#
# Getting the token: log in to the super-admin portal, open DevTools (F12) ->
# Console, and run the line printed below. It copies the token to your
# clipboard; paste it when this script asks. Nothing is echoed to the screen.
set -uo pipefail
cd "$(dirname "$0")"
API="${API:-https://api2.mycountrymobile.com/api}"
ORG="${MCM_ORG_ID:-a894b6f1-9b23-48e7-b3be-36297753d991}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'
FILES="cx-records/support-essentials.json cx-records/support-advanced.json cx-records/support-premium.json sell-records/sell-essentials.json sell-records/sell-advanced.json sell-records/sell-premium.json"

live_names() {
  curl -s -H "X-ORG-ID: $ORG" -H "User-Agent: $UA" "$API/plan/list" \
    | python3 -c "import sys,json;print('\n'.join(p.get('plan_name','') for p in json.load(sys.stdin)['data']['result']['rows']))" 2>/dev/null
}

if [ "${APPLY:-0}" != "1" ]; then
  echo "Dry run. Would create:"
  for f in $FILES; do echo "  $(python3 -c "import json;print(json.load(open('$f'))['plan_name'])")"; done
  echo "Run with APPLY=1 to create them."
  exit 0
fi

if [ -z "${ADMIN_TOKEN:-}" ]; then
  echo "In the super-admin portal, press F12 -> Console, and run:"
  echo
  echo "  copy(JSON.parse(JSON.parse(localStorage['persist:root']).user).user.token)"
  echo
  read -rsp "Paste the token here (it will not show) and press Enter: " ADMIN_TOKEN; echo
fi
ADMIN_TOKEN="$(printf '%s' "$ADMIN_TOKEN" | tr -d '[:space:]')"
ADMIN_TOKEN="${ADMIN_TOKEN#Bearer}"
if ! [[ "$ADMIN_TOKEN" =~ ^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]]; then
  echo "That is not a token. A real one starts with eyJ and has two dots in it."
  echo "Run the Console line above while logged in, then paste what it copied."
  exit 1
fi

EXISTING="$(live_names)"
made=0
for f in $FILES; do
  name=$(python3 -c "import json;print(json.load(open('$f'))['plan_name'])")
  if printf '%s\n' "$EXISTING" | grep -qxF "$name"; then echo "  $name: already exists, skipped"; continue; fi
  code=$(curl -s -o /tmp/plan-resp.json -w '%{http_code}' -X POST "$API/admin/plan/create" \
    -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -H "User-Agent: $UA" \
    --data-binary @"$f")
  if [ "$code" = "200" ] || [ "$code" = "201" ]; then echo "  $name: created"; made=$((made+1)); continue; fi
  echo "  $name: FAILED, HTTP $code  $(head -c 200 /tmp/plan-resp.json)"
  [ "$code" = "401" ] && echo "  The token was refused - it may have expired. Log in again and re-run; created plans are skipped."
  exit 1
done

echo
echo "Checking the live catalogue:"
NOW="$(live_names)"; missing=0
for f in $FILES; do
  name=$(python3 -c "import json;print(json.load(open('$f'))['plan_name'])")
  if printf '%s\n' "$NOW" | grep -qxF "$name"; then echo "  live   $name"; else echo "  MISSING $name"; missing=1; fi
done
[ $missing = 0 ] && echo "All six plans are live. Created $made this run." || exit 1
