#!/usr/bin/env bash
# Install the add-on purchase + renewal slice on the live API (104). Owner runs this.
#   bash apply_addons.sh            # install: files, two patches, SQL, reload
#   bash apply_addons.sh --check    # only syntax-check the staged files
# Everything it touches is backed up to $API/dist.addons-bak-<stamp>/ first.
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
API="${API:-/var/www/prod/default-api}"
DIST="$API/dist"
STAMP="$(date +%Y%m%d-%H%M%S)"

for f in AddonCatalogue.js AddonRenewal.js CompanyAddon.js CompanyAddonController.js companyAddonRoute.js; do
  node --check "$HERE/$f"
done
echo "staged files parse"
if [[ "${1:-}" == "--check" ]]; then exit 0; fi

BAK="$API/dist.addons-bak-$STAMP"
mkdir -p "$BAK/controllers/Stripe"
cp -a "$DIST/app.js" "$BAK/app.js"
cp -a "$DIST/controllers/Stripe/PaymentController.js" "$BAK/controllers/Stripe/PaymentController.js"
cp -a "$DIST/controllers/CronController.js" "$BAK/controllers/CronController.js"
echo "backup: $BAK"

install -m 0644 "$HERE/AddonCatalogue.js"        "$DIST/helpers/AddonCatalogue.js"
install -m 0644 "$HERE/AddonRenewal.js"          "$DIST/helpers/AddonRenewal.js"
install -m 0644 "$HERE/CompanyAddon.js"          "$DIST/models/CompanyAddon.js"
install -m 0644 "$HERE/CompanyAddonController.js" "$DIST/controllers/CompanyAddonController.js"
install -m 0644 "$HERE/companyAddonRoute.js"     "$DIST/routers/companyAddonRoute.js"
python3 "$HERE/patch_addon_app.py" "$DIST/app.js"
python3 "$HERE/patch_addon_webhook.py" "$DIST/controllers/Stripe/PaymentController.js"
python3 "$HERE/patch_addon_cron.py" "$DIST/controllers/CronController.js"
node --check "$DIST/app.js"
node --check "$DIST/controllers/Stripe/PaymentController.js"
node --check "$DIST/controllers/CronController.js"
echo "patched files parse"

# The .env has values with a literal $ in them; sourcing it under set -u aborts.
set +u; set -a; . "$API/.env" 2>/dev/null; set +a; set -u
mysql -h"$DB_HOST" -P"${DB_PORT:-3306}" -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" < "$HERE/company-addons.sql"
mysql -h"$DB_HOST" -P"${DB_PORT:-3306}" -u"$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" -N -e "SHOW TABLES LIKE 'company_addons'; SHOW COLUMNS FROM billings LIKE 'type';" | cut -c1-120
echo "schema ok"

pm2 reload default-api
sleep 3
pm2 logs default-api --lines 30 --nostream | tail -12
echo "done. Roll back: cp -a $BAK/app.js $DIST/app.js; cp -a $BAK/controllers/Stripe/PaymentController.js $DIST/controllers/Stripe/PaymentController.js; cp -a $BAK/controllers/CronController.js $DIST/controllers/CronController.js; pm2 reload default-api"
