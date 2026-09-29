#!/usr/bin/env bash
# Email-first sign-up + purchase-did login check on the live default-api (104.131.68.96).
#
#   bash backend-patches/signup-email-first-104-131/apply.sh            # read-only preflight (default)
#   bash backend-patches/signup-email-first-104-131/apply.sh --apply    # patch, check, reload, verify
#
# Verification never calls /purchase-did (it places a real carrier order): the loaded
# router is inspected on the host instead.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}
D=/var/www/prod/default-api
S=/root/patches-staged/signup-email-first
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'
ORG=a894b6f1-9b23-48e7-b3be-36297753d991
probe() { curl -s --max-time 20 -X POST "https://api2.mycountrymobile.com$1" -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -A "$UA" --data "$2" | head -c 160; echo; }

echo "== 0. stage on $R (writes only to $S)"
ssh "$R" "rm -rf $S && mkdir -p $S"
scp -qr "$HERE/patch_signup_email_first.py" "$HERE/inspect_routes.cjs" "$HERE/files" "$R:$S/"
echo "== 1. preflight"
ssh "$R" "python3 $S/patch_signup_email_first.py $D/dist --check"
echo "   /validator/account email-only now: $(probe /api/validator/account '{"email":"preflight-probe@example.invalid"}')"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }

echo "== 2. apply (backs up every file it touches)"
ssh "$R" "python3 $S/patch_signup_email_first.py $D/dist"
ssh "$R" "cd $D && for f in routers/validatorRoute.js routers/authRoute.js middlewares/SignupIdentityValidationGuard.js middlewares/SignupCaptchaGuard.js controllers/ValidatorController.js controllers/AuthController.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'"
echo "== 3. the routers as they load (no request made)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node $S/inspect_routes.cjs $D/dist 2>/dev/null | grep -E 'purchase-did|send-otp-signup|/account|LOAD FAILED'" | sed 's/^/   /'
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node $S/inspect_routes.cjs $D/dist 2>/dev/null | grep -qE '/purchase-did: auth( |$)'" \
  || { echo "FAIL: /purchase-did does not show the auth middleware (named "auth") - restoring"; ssh "$R" "cd $D/dist && for f in \$(ls *.bak-signup-email-first-* */*.bak-signup-email-first-* 2>/dev/null); do cp \$f \${f%.bak-signup-email-first-*}; done; rm -f middlewares/SignupCaptchaGuard.js"; exit 1; }
echo "== 4. reload"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 5. verify on the live API (.invalid addresses, nothing created)"
echo "   /validator/account email-only:  $(probe /api/validator/account '{"email":"verify-probe@example.invalid"}')"
echo "   /signup with a landline:        $(probe /api/signup '{"email":"verify-probe@example.invalid","phone":"+12125550100"}')"
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)"
echo "== done. Roll back: restore dist/**/*.bak-signup-email-first-<stamp>, delete dist/middlewares/SignupCaptchaGuard.js, pm2 reload default-api."
