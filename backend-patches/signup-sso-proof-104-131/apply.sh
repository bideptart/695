#!/usr/bin/env bash
# Sign up with Google / enterprise SSO on the live default-api. Needs login-flow-104-131 first.
#   bash backend-patches/signup-sso-proof-104-131/apply.sh            # preflight (default)
#   bash backend-patches/signup-sso-proof-104-131/apply.sh --apply    # patch, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/signup-sso-proof
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
echo "== 0. stage"; ssh "$R" "mkdir -p $S"; scp -q "$HERE/patch_signup_sso_proof.py" "$HERE/../login-flow-104-131/inspect_routes.cjs" "$R:$S/"
echo "== 1. preflight"; ssh "$R" "python3 $S/patch_signup_sso_proof.py $D/dist --check"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_signup_sso_proof.py $D/dist && cd $D && node --check dist/controllers/AuthController.js && echo '   syntax ok'"
echo "== 3. the controller loads (no request made)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node $S/inspect_routes.cjs $D/dist 2>/dev/null" | sed 's/^/   /' | tee /tmp/sso-proof-inspect.txt
grep -q "googleLogin is a function: true" /tmp/sso-proof-inspect.txt || { echo "FAIL: controller did not load - restoring"; ssh "$R" "cd $D/dist && cp \$(ls -t controllers/AuthController.js.bak-signup-sso-proof-* | head -1) controllers/AuthController.js"; exit 1; }
echo "== 4. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify"
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)"
echo "   sign-up first step: $(curl -s --max-time 20 -X POST -A "$UA" -H "X-ORG-ID: $ORG" -H 'Content-Type: application/json' --data '{"email":"verify@example.invalid"}' https://api2.mycountrymobile.com/api/validator/account | head -c 45)"
echo "== done. Roll back: restore dist/controllers/AuthController.js.bak-signup-sso-proof-*, pm2 reload default-api."
