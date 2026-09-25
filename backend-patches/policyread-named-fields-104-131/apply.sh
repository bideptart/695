#!/usr/bin/env bash
# Company rules read again on every signed-in request (MCM_POLICYREAD_V1) - live default-api.
#   bash backend-patches/policyread-named-fields-104-131/apply.sh            # preflight + current failure rate
#   bash backend-patches/policyread-named-fields-104-131/apply.sh --apply    # patch, reload, prove the failures stopped
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"; CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}; D=/var/www/prod/default-api; S=/root/patches-staged/policyread-named-fields
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'
ERRLOG=$(ssh "$R" "pm2 jlist | python3 -c \"import sys,json;[print(p['pm2_env']['pm_err_log_path']) for p in json.load(sys.stdin) if p['name']=='default-api']\"")
rate() { ssh "$R" "python3 - $ERRLOG $1 <<'PY'
import sys,datetime
path,mins=sys.argv[1],int(sys.argv[2]); cut=datetime.datetime.utcnow()-datetime.timedelta(minutes=mins); n=0
for l in open(path,errors='ignore').readlines()[-20000:]:
    if 'could not read the company rules' in l:
        try:
            if datetime.datetime.strptime(l[:19],'%Y-%m-%dT%H:%M:%S')>=cut: n+=1
        except Exception: pass
print(n)
PY"; }
echo "== 0. stage"; ssh "$R" "mkdir -p $S"; scp -q "$HERE/patch_policyread_named_fields.py" "$R:$S/"
echo "== 1. preflight"; ssh "$R" "python3 $S/patch_policyread_named_fields.py $D/dist --check"
echo "   failed company-rule reads in the last 10 minutes: $(rate 10)"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }
echo "== 2. patch"; ssh "$R" "python3 $S/patch_policyread_named_fields.py $D/dist && cd $D && node --check dist/middlewares/AuthMiddleware.js && echo '   syntax ok'"
echo "== 3. reload"; ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""
echo "   plan list: $(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' https://api2.mycountrymobile.com/api/plan/list)"
echo "== 4. prove it: failed reads in the 2 minutes after the reload"; sleep 120
N=$(rate 2); echo "   $N"; [ "$N" = 0 ] || { echo "   STILL FAILING - read the error log before rolling back"; exit 1; }
echo "== done. Roll back: restore dist/middlewares/AuthMiddleware.js.bak-MCM_POLICYREAD_V1-*, pm2 reload default-api."
