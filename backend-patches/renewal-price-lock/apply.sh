#!/usr/bin/env bash
# Install renewal-honours-snapshot (renewal charges the purchased price) and
# addon-list-accepts-limit (super-admin Add-ons 422) on the live default-api.
#
#   bash backend-patches/renewal-price-lock/apply.sh            # read-only preflight (default)
#   bash backend-patches/renewal-price-lock/apply.sh --apply    # patch, check, reload, verify
#
# Both patchers are anchored and back up every file they touch
# (*.bak-<marker>-<stamp>). Nothing is written unless every anchor of both is found.
set -euo pipefail
MCM_PATCH_DRY='--check'
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
R=${MCM_API_HOST:-mcm-backend-new}
D=/var/www/prod/default-api
S=/root/patches-staged/renewal-and-addon
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'

echo "== 0. stage on $R (writes only to $S)"
ssh "$R" "mkdir -p $S"
scp -q "$HERE/patch_default_api_renewal_honours_snapshot.py" "$ROOT/addon-list-limit/patch_addon_list_accepts_limit.py" "$R:$S/"
echo "   renewal lock prerequisite (CronController passes the purchased price): $(ssh "$R" "grep -c 'charged its purchased price' $D/dist/controllers/CronController.js || true")"

echo "== 1. preflight - both must pass or nothing is written"
ssh "$R" "python3 $S/patch_default_api_renewal_honours_snapshot.py $D/dist --check"
ssh "$R" "python3 $S/patch_addon_list_accepts_limit.py $D/dist --check"
[ "$CHECK" = 1 ] && { echo "== --check: nothing written. Re-run with --apply."; exit 0; }

echo "== 2. apply (each patcher backs up what it touches)"
ssh "$R" "python3 $S/patch_default_api_renewal_honours_snapshot.py $D/dist"
ssh "$R" "python3 $S/patch_addon_list_accepts_limit.py $D/dist"
ssh "$R" "cd $D && node --check dist/helpers/CommonHelper.js && node --check dist/validators/AddonValidator.js && node --check dist/controllers/Admin/AdminAddonController.js && echo '   syntax ok'"

echo "== 3. reload"
ssh "$R" "pm2 reload default-api --update-env >/dev/null && sleep 6 && pm2 jlist | python3 -c \"import sys,json;[print('   default-api', p['pm2_env']['status']) for p in json.load(sys.stdin) if p['name']=='default-api']\""

echo "== 4. verify"
ssh "$R" "cd $D/dist && for m in renewal-honours-snapshot addon-list-accepts-limit; do printf '   %-28s %s file(s)\n' \$m \$(grep -rl \$m . --include=*.js | grep -vc '\.bak'); done"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 -A "$UA" -H 'X-ORG-ID: a894b6f1-9b23-48e7-b3be-36297753d991' https://api2.mycountrymobile.com/api/plan/list)
echo "   public plan list -> $code"; [ "$code" = 200 ] || { echo "FAIL"; exit 1; }
echo "== done. Roll back: restore the *.bak-renewal-honours-snapshot-* and *.bak-addon-list-accepts-limit-* files, pm2 reload default-api."
