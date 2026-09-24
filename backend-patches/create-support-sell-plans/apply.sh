#!/usr/bin/env bash
# Create the six Support and Sell plans on the live API, through default-api's
# own admin handler. Depends on support-line-sales-led (CX + sales_led).
#
#   bash backend-patches/create-support-sell-plans/apply.sh            # read-only preflight (default)
#   bash backend-patches/create-support-sell-plans/apply.sh --apply    # create, then verify
#
# The records are deliverables/cx-records and deliverables/sell-records - the
# same files the pricing page's tests hold the cards to.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
MODE=--apply; [ "${1:-}" = "--check" ] && MODE=--check
API_HOST=mcm-api-new
API_DIR=/var/www/prod/default-api
STAGE=/root/patches-staged/create-support-sell-plans
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'

echo "== 0. stage on $API_HOST (writes only to $STAGE)"
ssh "$API_HOST" "mkdir -p $STAGE"
scp -q "$HERE/create.cjs" "$ROOT"/deliverables/cx-records/support-*.json "$ROOT"/deliverables/sell-records/sell-*.json "$API_HOST:$STAGE/"
ssh "$API_HOST" "grep -q 'support-line-sales-led' $API_DIR/dist/models/Plan.js" || { echo "STOP: support-line-sales-led is not applied - the API would refuse CX and drop sales_led"; exit 1; }
echo "   support-line-sales-led is live"

echo "== 1. $MODE"
ssh "$API_HOST" "cd $API_DIR && set -a && . ./.env && set +a && node $STAGE/create.cjs $STAGE $MODE"
[ "$MODE" = --check ] && exit 0

echo "== 2. the public catalogue"
curl -s --max-time 20 -A "$UA" -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' https://api2.mycountrymobile.com/api/plan/list \
  | python3 -c '
import sys,json
rows=json.load(sys.stdin)["data"]["result"]["rows"]
want=["Support Essentials","Support Advanced","Support Premium","Sell Essentials","Sell Advanced","Sell Premium"]
got={p["plan_name"]:p for p in rows}
bad=0
for n in want:
    p=got.get(n)
    if not p: print("   MISSING", n); bad=1; continue
    m={c["type"]:c for c in p.get("cost") or []}
    print("   live  %-19s %-4s $%s sales_led=%s trial=%s" % (n, p["product_line"], m.get("MONTHLY",{}).get("original_price"), p.get("sales_led"), p.get("is_trial")))
sys.exit(bad)'
