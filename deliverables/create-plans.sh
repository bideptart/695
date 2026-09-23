#!/usr/bin/env bash
# Creates the Support (CX) and Sales dialer (SELL) plan records.
#   ADMIN_TOKEN=<super-admin JWT> bash create-cx-plans.sh          # dry run
#   ADMIN_TOKEN=<...> APPLY=1     bash create-cx-plans.sh          # actually create
set -euo pipefail
API="${API:-https://api2.mycountrymobile.com/api}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'
: "${ADMIN_TOKEN:?set ADMIN_TOKEN to a super-admin JWT}"
FILES="${FILES:-cx-records/support-essentials.json cx-records/support-advanced.json cx-records/support-premium.json sell-records/sales-dialer-essentials.json sell-records/sales-dialer-advanced.json sell-records/sales-dialer-premium.json}"
for f in $FILES; do
  name=$(python3 -c "import json;print(json.load(open('$f'))['plan_name'])")
  if [ "${APPLY:-0}" != "1" ]; then echo "  would POST $API/admin/plan/create  <- $f  ($name)"; continue; fi
  code=$(curl -s -o /tmp/cx-resp.json -w '%{http_code}' -X POST "$API/admin/plan/create" \
    -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -H "User-Agent: $UA" \
    --data-binary @"$f")
  echo "  $name -> HTTP $code  $(head -c 160 /tmp/cx-resp.json)"
  [ "$code" = "200" ] || [ "$code" = "201" ] || { echo "  STOPPING: $name failed; the earlier ones are already created"; exit 1; }
done
