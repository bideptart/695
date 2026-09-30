#!/usr/bin/env bash
# Phase 1: the fax country list answers from carrier coverage, not the price list.
#
# Order matters. The patched controller offers nothing when the coverage table is
# empty, so the table must exist AND be populated before the patch goes live.
# Doing it the other way round would black out the fax shelf between steps.
set -euo pipefail

API=/var/www/prod/default-api
DIST=$API/dist
CTRL=$DIST/controllers/FaxController.js
EXPECT_MD5=360af3efa638e816da1d7da5618f1477
TS=$(date +%Y%m%d-%H%M%S)
HERE=$(cd "$(dirname "$0")" && pwd)

echo "== 1. guard: is the live controller the one this patch was written against?"
GOT=$(md5sum "$CTRL" | cut -d' ' -f1)
if [ "$GOT" != "$EXPECT_MD5" ]; then
  echo "REFUSING: FaxController.js is $GOT, expected $EXPECT_MD5."
  echo "Another session has edited it. Re-check the anchors before proceeding."
  exit 1
fi
echo "   ok"

echo "== 2. schema: create and seed fax_number_coverage"
set +u; . "$API/.env"; set -u
mysql -h "${DB_HOST}" -u "${DB_USER}" -p"${DB_PASSWORD}" -P "${DB_PORT:-3306}" "${DB_NAME}" < "$HERE/01-schema.sql"
echo "   rows: $(mysql -N -B -h "${DB_HOST}" -u "${DB_USER}" -p"${DB_PASSWORD}" -P "${DB_PORT:-3306}" "${DB_NAME}" -e 'SELECT COUNT(*) FROM fax_number_coverage')"

echo "== 3. install the refresher and fill in what the carrier actually covers"
install -m 755 "$HERE/fax-coverage-refresh.js" /opt/fax-coverage-refresh.js
# One full survey at install time, so the table holds real coverage for every
# country. We sell the US alone today, but the survey is what makes a future
# decision to open another country a fact rather than a guess. Takes a few
# minutes. The nightly cron below re-checks only what is actually enabled.
node /opt/fax-coverage-refresh.js --all

echo "== 4. refuse to go live on an empty shelf"
SELLABLE=$(mysql -N -B -h "${DB_HOST}" -u "${DB_USER}" -p"${DB_PASSWORD}" -P "${DB_PORT:-3306}" "${DB_NAME}" \
  -e 'SELECT COUNT(*) FROM fax_number_coverage WHERE is_enabled=1 AND is_covered=1')
echo "   sellable country/type combinations: $SELLABLE"
if [ "$SELLABLE" -lt 1 ]; then
  echo "REFUSING: nothing is sellable, so the patch would empty the fax shelf."
  echo "The table and refresher are installed; the controller is untouched."
  exit 1
fi

echo "== 5. back up and patch the controller"
cp -a "$CTRL" "$CTRL.bak-faxcoverage-$TS"
python3 "$HERE/patch_fax_country_coverage.py" --apply "$CTRL"
node --check "$CTRL"

echo "== 6. nightly refresh"
CRON=/etc/cron.d/fax-coverage-refresh
# Nightly: only what we sell. Weekly: the full survey, so the widening data
# never goes more than seven days stale.
{
  printf '17 4 * * * root /usr/bin/node /opt/fax-coverage-refresh.js >> /var/log/fax-coverage-refresh.log 2>&1\n'
  printf '41 5 * * 0 root /usr/bin/node /opt/fax-coverage-refresh.js --all >> /var/log/fax-coverage-refresh.log 2>&1\n'
} > "$CRON"
chmod 644 "$CRON"

echo "== 7. restart"
pm2 restart default-api --update-env >/dev/null
sleep 4
pm2 describe default-api | grep -E 'status|restarts' | head -3

echo
echo "DONE. Rollback:"
echo "  cp -a $CTRL.bak-faxcoverage-$TS $CTRL && pm2 restart default-api"
echo "  (the coverage table and cron can stay; nothing else reads them)"
