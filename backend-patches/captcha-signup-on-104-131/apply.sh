#!/usr/bin/env bash
# Human check on sign-up, as on the old host (CAPTCHA_SIGNUP=on in default-api's .env).
#   bash backend-patches/captcha-signup-on-104-131/apply.sh            # preflight (default)
#   bash backend-patches/captcha-signup-on-104-131/apply.sh --apply    # switch on, reload, prove it enforces
# Guards /send-otp-signup, /signup, /signup-on-trial, and /validator/account for partial (email-first)
# bodies, with one shared Turnstile memo so the pop-up's two back-to-back calls spend one token.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'; ORG=a894b6f1-9b23-48e7-b3be-36297753d991
post() { curl -s --max-time 25 -X POST "https://api2.mycountrymobile.com$1" -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -A "$UA" --data "$2" | head -c 140; echo; }
WEBKEY=$( { grep -rlF "challenges.cloudflare.com/turnstile" /home/mycountrymobile-web/dist/assets --include=*.js 2>/dev/null || true; } | xargs -r grep -hoE '0x4AAAAAAA[A-Za-z0-9_-]{8,40}' 2>/dev/null | sort -u | sed -n 1p || true)
[ -n "$WEBKEY" ] || { echo "STOP: could not read the live website's Turnstile site key"; exit 1; }
echo "== 1. preflight (nothing written)"
ssh "$R" "cd $D && grep -qE '^CAPTCHA_SIGNUP=' .env && echo '   CAPTCHA_SIGNUP already present in .env' || echo '   CAPTCHA_SIGNUP not set - will add CAPTCHA_SIGNUP=on'"
ssh "$R" "cd $D && set -a && . ./.env && set +a && timeout 30 node -e '
const c=require(\"./dist/config/captchaConfig\"); let bad=0;
const say=(ok,m)=>{console.log((ok?\"   ok   \":\"   STOP \")+m); if(!ok) bad=1;};
say(c.CAPTCHA_BYPASS===false, \"bypass is off\");
say(!!c.CAPTCHA_SECRET_KEY, \"secret configured\");
say(/challenges\.cloudflare\.com/.test(c.CAPTCHA_VERIFY_URL), \"verifies with Cloudflare Turnstile\");
say(c.CAPTCHA_SITE_KEY===\"$WEBKEY\", \"server site key equals the live website key ($WEBKEY)\");
const ac=new AbortController(); setTimeout(()=>ac.abort(),15000);
fetch(c.CAPTCHA_VERIFY_URL,{method:\"POST\",body:new URLSearchParams({secret:c.CAPTCHA_SECRET_KEY,response:\"preflight-dummy\"}),signal:ac.signal}).then(r=>r.json()).then(j=>{say((j[\"error-codes\"]||[]).includes(\"invalid-input-response\"), \"Cloudflare accepts our secret (dummy token: \"+JSON.stringify(j[\"error-codes\"])+\")\"); process.exit(bad)}).catch(e=>{say(false,\"Cloudflare unreachable: \"+e.message); process.exit(1)});'"
ssh "$R" "grep -c signup-captcha-shared $D/dist/middlewares/SignupCaptchaGuard.js >/dev/null && echo '   ok   shared captcha memo installed'"
echo "   email-first step now, no token: $(post /api/validator/account '{"email":"captcha-probe@example.invalid"}')"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. switch on (backup kept)"
ssh "$R" "cd $D && if grep -qE '^CAPTCHA_SIGNUP=' .env; then echo '   already present, leaving it'; else B=.env.bak-captcha-signup-on-\$(date +%Y%m%d-%H%M%S); cp .env \$B && printf 'CAPTCHA_SIGNUP=on\n' >> .env && echo \"   added (backup \$B)\"; fi"
echo "== 3. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "== 4. prove it enforces (a real browser token passes; these must not)"
A=$(post /api/validator/account '{"email":"captcha-probe@example.invalid"}'); B=$(post /api/validator/account '{"email":"captcha-probe@example.invalid","captchaToken":"forged-token"}'); C=$(post /api/send-otp-signup '{"email":"captcha-probe@example.invalid","website_uuid":"x"}')
echo "   email-first step, no token:     $A"; echo "   email-first step, forged token: $B"; echo "   send-otp-signup, no token:      $C"
echo "$A$B$C" | grep -qiE '"success":true' && { echo "   FAIL: a request without a valid token got through - restoring .env"; ssh "$R" "cd $D && cp \$(ls -t .env.bak-captcha-signup-on-* | head -1) .env && pm2 reload default-api --update-env >/dev/null"; exit 1; }
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H "X-ORG-ID: $ORG" https://api2.mycountrymobile.com/api/plan/list)   (a full body on /validator/account is not asked for a token, as before)"
echo "== done. Roll back: restore .env.bak-captcha-signup-on-<stamp>, pm2 reload default-api --update-env."
