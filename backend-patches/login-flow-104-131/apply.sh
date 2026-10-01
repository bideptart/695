#!/usr/bin/env bash
# Sign-in on the new backend: no lockouts, Google sign-in, guards on /update-user-setting.
#   bash backend-patches/login-flow-104-131/apply.sh            # preflight (default)
#   bash backend-patches/login-flow-104-131/apply.sh --apply    # vendor the Google library, patch, reload, verify
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/login-flow
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
post() { curl -s --max-time 20 -X POST "https://api2.mycountrymobile.com$1" -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -A "$UA" --data "$2" | head -c 220; echo; }
# Bodies valid in every other respect, so the only thing the schema could object to is the field
# under test (this host's validator reports just the first error). example.com is reserved and has
# no account here: send-otp answers "Email does not exist" before it creates or sends anything.
probe_send()   { post /api/send-otp   '{"email":"loginflow-probe@example.com","device_id":"probe","device_token":"probe"}'; }
probe_verify() { post /api/verify-otp '{"email":"loginflow-probe@example.com","otp":"000000","device_id":"probe","remember_device":true}'; }
echo "== 0. stage"; ssh "$R" "rm -rf $S && mkdir -p $S"; scp -qr "$HERE/patch_login_flow.py" "$HERE/inspect_routes.cjs" "$HERE/files" "$R:$S/"
echo "== 1. preflight"; ssh "$R" "python3 $S/patch_login_flow.py $D/dist $S/files --check"
echo "   send-otp now:   $(probe_send)"; echo "   verify-otp now: $(probe_verify)"
echo "   auth/google now: $(post /api/auth/google '{"credential":"forged.token.value"}')"
echo "   vendored Google library: $(ssh "$R" "[ -d $D/vendor/google-auth-library/node_modules/google-auth-library ] && echo present || echo 'will install google-auth-library@11.0.2'")"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. vendor google-auth-library@11.0.2 (outside node_modules; node_modules is not touched)"
ssh "$R" "set -e; V=$D/vendor/google-auth-library; if [ ! -d \$V/node_modules/google-auth-library ]; then mkdir -p \$V && cd \$V && npm init -y >/dev/null && npm install google-auth-library@11.0.2 --omit=dev --no-audit --no-fund 2>&1 | tail -1; fi; cd $D && node -e 'require(\"./vendor/google-auth-library/node_modules/google-auth-library\"); console.log(\"   loads\")'"
echo "== 3. patch"; ssh "$R" "python3 $S/patch_login_flow.py $D/dist $S/files && cd $D && for f in validators/AuthValidator.js controllers/AuthController.js routers/authRoute.js; do node --check dist/\$f || exit 1; done && echo '   syntax ok'"
echo "== 4. the routes as they load (no request made)"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 60 node $S/inspect_routes.cjs $D/dist 2>/dev/null" | sed 's/^/   /' | tee /tmp/login-flow-inspect.txt
grep -q "googleLogin is a function: true" /tmp/login-flow-inspect.txt && grep -q "update-user-setting: .*CompanyPolicyLock > VoicemailPinPolicy" /tmp/login-flow-inspect.txt \
  || { echo "FAIL: routes not as expected - restoring"; ssh "$R" "cd $D/dist && for f in validators/AuthValidator.js controllers/AuthController.js routers/authRoute.js; do b=\$(ls -t \$f.bak-login-flow-* 2>/dev/null | head -1); [ -n \"\$b\" ] && cp \$b \$f; done"; exit 1; }
echo "== 5. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 6. verify on the live API"
S1=$(probe_send); S2=$(probe_verify); G=$(post /api/auth/google '{"credential":"forged.token.value"}')
echo "   send-otp:    $S1"; echo "   verify-otp:  $S2"; echo "   auth/google: $G"
echo "$S1$S2" | grep -qE 'device_token.{0,4}is not allowed|remember_device.{0,4}is not allowed' && { echo "FAIL: a field is still refused"; exit 1; }
echo "$G" | grep -q "Invalid Google token" || { echo "FAIL: /auth/google did not reject a forged token as expected"; exit 1; }
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)   sign-up first step: $(post /api/validator/account '{"email":"verify@example.invalid"}' | head -c 45)"
echo "== done. Roll back: restore dist/**/*.bak-login-flow-<stamp>, pm2 reload default-api (the vendored folder can stay)."
