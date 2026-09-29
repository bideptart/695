#!/usr/bin/env bash
# SMPP gateway / SMS compliance / RCS compliance admin routes on the live default-api.
#   bash backend-patches/inbox-admin-routes-104-131/apply.sh            # preflight (default)
#   bash backend-patches/inbox-admin-routes-104-131/apply.sh --apply    # install, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; RESCUE="$HERE/../inbox-feature-rescue-20260925"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/inbox-admin-routes
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
URL=https://inbox-api.mycountrymobile.com
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 -X POST -A "$UA" -H "X-ORG-ID: $ORG" -H 'Content-Type: application/json' --data '{}' "https://api2.mycountrymobile.com$1"; }
echo "== 0. stage on $R"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -q "$HERE/patch_inbox_admin_routes.py" "$R:$S/"; scp -qr "$RESCUE/services" "$RESCUE/routers" "$RESCUE/controllers" "$R:$S/"
echo "== 1. preflight"; ssh "$R" "python3 $S/patch_inbox_admin_routes.py $D/dist $S --check"
echo "   env INBOX_API_URL: $(ssh "$R" "grep -qE '^INBOX_API_URL=' $D/.env && echo already-set || echo will-add")"
echo "   inbox-api reachable from the host: $(ssh "$R" "curl -s -o /dev/null -w '%{http_code}' --max-time 15 $URL/")  (521 = its origin is down; the routes will answer, the gateway calls will fail until it is up)"
echo "   before: /api/admin/smpp-gateway/list -> $(code /api/admin/smpp-gateway/list), made-up admin path -> $(code /api/admin/no-such-thing-probe)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. install"; ssh "$R" "python3 $S/patch_inbox_admin_routes.py $D/dist $S"
ssh "$R" "cd $D && grep -qE '^INBOX_API_URL=' .env || { cp .env .env.bak-INBOX_ADMIN_V1-\$(date +%Y%m%d-%H%M%S) && printf 'INBOX_API_URL=$URL\n' >> .env && echo '   .env: INBOX_API_URL added (backup kept)'; }"
ssh "$R" "cd $D && for f in routers/Admin/index.js services/InboxApiService.js routers/Admin/smppGatewayRoute.js routers/Admin/smsComplianceRoute.js routers/Admin/rcsComplianceRoute.js controllers/Admin/SmppGatewayController.js controllers/Admin/SmsComplianceController.js controllers/Admin/RcsComplianceController.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'"
echo "== 3. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 4. verify"
a=$(code /api/admin/smpp-gateway/list); b=$(code /api/admin/sms-compliance/list); c=$(code /api/admin/rcs-compliance/list); z=$(code /api/admin/no-such-thing-probe)
echo "   smpp-gateway/list $a, sms-compliance/list $b, rcs-compliance/list $c (want 401), made-up path $z (want 404)"
[ "$a$b$c" = 401401401 ] || { echo "FAIL: routes not answering 401"; exit 1; }
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)"
echo "== done."
