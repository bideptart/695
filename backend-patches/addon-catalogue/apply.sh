#!/usr/bin/env bash
# Apply the addon-catalogue foundation: default-api gets a real, super-admin-
# editable price list instead of a hard-coded array, and admin-portal gets
# the screen to edit it. Run from this host as root:
#   bash backend-patches/addon-catalogue/apply.sh --check   # nothing remote is touched
#   bash backend-patches/addon-catalogue/apply.sh           # install
# Every step is its own ssh; the script stops at the first failure.
#
# --check is the same discipline plans-billing/addons/apply_addons.sh uses:
# everything that can be proved without reaching a live host is proved first,
# so a malformed file is caught here rather than after it has been copied
# over a working one on 104.
#
# Prerequisite: this builds on the add-on purchase system from
# backend-patches/plans-billing/addons/ (CompanyAddonController, the
# CompanyAddon model, the Stripe purchase flow). If that has not been
# applied to 104 yet, apply it first - this patch's AddonCatalogue.ts
# rewrite assumes that file already exists on the target. Step 1 refuses to
# go on if it does not, rather than installing a catalogue reader on a host
# with nothing to read it.
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
API_HOST=mcm-api-new                              # 104.194.8.181; never the IP - fail2ban bans it
API_DIR=/var/www/prod/default-api
API_STAGE=/root/patches-staged/addon-catalogue-18sep

# The admin portal is served from 104 - the SAME box as default-api - at
# /var/www/admin-portal, as admin-unified.mycountrymobile.com.
#
# An earlier draft of this script sent the admin half to mcm-new
# (142.93.121.121) and said so emphatically. That was wrong, and the way it was
# established matters: it was inferred from admin-portal's env.example, whose
# values are in fact EMPTY - the file names no host at all. Measured instead, by
# pinning the origin past Cloudflare (admin-unified resolves only to Cloudflare
# addresses, so DNS cannot answer this):
#
#   curl --resolve admin-unified.mycountrymobile.com:443:104.194.8.181
#        -> <title>MyCountry Admin</title>   HTTP 200, 529 bytes
#   curl --resolve admin-unified.mycountrymobile.com:443:142.93.121.121
#        -> <title>Acepeak</title>           HTTP 200, 1379 bytes
#
# 142.93.121.121 answers "Acepeak" for ANY Host - it is a different product, and
# docs/PLATFORM-MAP.md records it as RETIRED. Do not restore the old value.
#
# Step 8 used to `rsync -az --delete` into $ADMIN_DIR/dist, which made the wrong
# value destructive in one direction and this corrected value destructive in the
# other. That step no longer builds or ships anything - see its own note below.
ADMIN_HOST="${ADMIN_HOST:-mcm-api-new}"
# The live admin portal is served from /var/www/admin-unified/dist on 104, NOT
# /var/www/admin-portal. Both directories exist, which is how this went unnoticed:
# /var/www/admin-portal/dist holds a 13 Aug build (6 bundles, no "Plan is active",
# no "Show on the pricing page") that nothing serves. Writing there succeeds and
# changes nothing a customer or admin can see.
#
# Established by locating the bundle the live site actually returns:
#   curl --resolve admin-unified.mycountrymobile.com:443:104.194.8.181 -> index-BXc09kOr.js
#   find / -name index-BXc09kOr.js -> /var/www/admin-unified/dist/assets/
# That tree has 11 bundles, updated 18 Sep 12:15, and does carry "Plan is active",
# "Show on the pricing page" and "Included on these plans".
ADMIN_DIR="${ADMIN_DIR:-/var/www/admin-unified}"
ADMIN_REPO="${ADMIN_PORTAL_CHECKOUT:-/home/ucaas/UCAAS/mcm-repos/admin-portal}"

echo "== 0. pre-flight, all local: nothing here reaches a live host"
for f in "$HERE"/dist-files/helpers/AddonCatalogue.js \
         "$HERE"/dist-files/models/AddonCatalogueEntry.js \
         "$HERE"/dist-files/models/AddonPlanOverride.js \
         "$HERE"/dist-files/controllers/Admin/AdminAddonController.js \
         "$HERE"/dist-files/validators/AddonValidator.js \
         "$HERE"/dist-files/routers/Admin/addonRoute.js; do
  node --check "$f"
done
echo "   staged files parse"
node "$HERE/test_addon_validator.cjs"
node "$HERE/test_addon_shipped.cjs"
[ -d "$ADMIN_REPO/src/components/AddOns" ] || { echo "   FAIL: $ADMIN_REPO has no src/components/AddOns - step 7 would build and ship a bundle with no Add-ons screen in it"; exit 1; }
echo "   admin-portal checkout carries the Add-ons screen"
if [[ "${1:-}" == "--check" ]]; then echo "== --check only; nothing was changed."; exit 0; fi

echo "== 1. prerequisite: plans-billing/addons must already be on the target"
# Installing this patch's AddonCatalogue.js on a host without the purchase
# system leaves a catalogue nothing can buy from, and the rollback backup in
# step 3 would be of a file that was never there.
ssh "$API_HOST" "set -e; cd $API_DIR; \
  for f in dist/helpers/AddonCatalogue.js dist/controllers/CompanyAddonController.js dist/models/CompanyAddon.js dist/routers/companyAddonRoute.js; do \
    [ -f \$f ] || { echo \"MISSING \$f - apply backend-patches/plans-billing/addons/apply_addons.sh first\"; exit 1; }; \
  done; \
  grep -q companyAddonRoute dist/app.js || { echo 'app.js does not mount companyAddonRoute - plans-billing/addons is only half applied'; exit 1; }; \
  echo 'prerequisite present: the add-on purchase system is applied'"

echo "== 2. stage everything on 104"
ssh "$API_HOST" "mkdir -p $API_STAGE/helpers $API_STAGE/models $API_STAGE/controllers/Admin $API_STAGE/validators $API_STAGE/routers/Admin"
scp -q "$HERE/addon-catalogue.sql" "$HERE/patch_addon_route_mount.py" "$API_HOST:$API_STAGE/"
scp -q "$HERE/dist-files/helpers/AddonCatalogue.js" "$API_HOST:$API_STAGE/helpers/"
scp -q "$HERE/dist-files/models/AddonCatalogueEntry.js" "$HERE/dist-files/models/AddonPlanOverride.js" "$API_HOST:$API_STAGE/models/"
scp -q "$HERE/dist-files/controllers/Admin/AdminAddonController.js" "$API_HOST:$API_STAGE/controllers/Admin/"
scp -q "$HERE/dist-files/validators/AddonValidator.js" "$API_HOST:$API_STAGE/validators/"
scp -q "$HERE/dist-files/routers/Admin/addonRoute.js" "$API_HOST:$API_STAGE/routers/Admin/"

echo "== 3. schema: addon_catalogue + addon_plan_overrides (guarded, seeds once)"
ssh "$API_HOST" "set -e; cd $API_DIR; set -a; . ./.env; set +a; mysql -h\"\$DB_HOST\" -P\"\${DB_PORT:-3306}\" -u\"\$DB_USER\" -p\"\$DB_PASSWORD\" \"\$DB_NAME\" < $API_STAGE/addon-catalogue.sql"

echo "== 4. ship the new files (backing up anything already at that path)"
# set -e on the remote side, deliberately: ssh reports only the LAST command's
# status, so a chain joined with ';' can fail in the middle and still look
# like it worked from here.
ssh "$API_HOST" "set -e; cd $API_DIR; \
  if [ -f dist/helpers/AddonCatalogue.js ]; then cp dist/helpers/AddonCatalogue.js dist/helpers/AddonCatalogue.js.bak-addon-catalogue-\$(date +%Y%m%d-%H%M%S); fi; \
  cp $API_STAGE/helpers/AddonCatalogue.js dist/helpers/AddonCatalogue.js; \
  cp $API_STAGE/models/AddonCatalogueEntry.js dist/models/AddonCatalogueEntry.js; \
  cp $API_STAGE/models/AddonPlanOverride.js dist/models/AddonPlanOverride.js; \
  cp $API_STAGE/controllers/Admin/AdminAddonController.js dist/controllers/Admin/AdminAddonController.js; \
  cp $API_STAGE/validators/AddonValidator.js dist/validators/AddonValidator.js; \
  cp $API_STAGE/routers/Admin/addonRoute.js dist/routers/Admin/addonRoute.js"

echo "== 5. dist patch: mount /api/admin/addon on the live router"
ssh "$API_HOST" "python3 $API_STAGE/patch_addon_route_mount.py $API_DIR/dist"

echo "== 6. syntax check every touched or new file"
# '|| exit 1' inside the loop, deliberately: without it a failing node --check
# on an early file is overwritten by the next iteration's success, and the
# loop - and this script - report ok on a broken dist.
ssh "$API_HOST" "set -e; cd $API_DIR; for f in dist/helpers/AddonCatalogue.js dist/models/AddonCatalogueEntry.js dist/models/AddonPlanOverride.js dist/controllers/Admin/AdminAddonController.js dist/validators/AddonValidator.js dist/routers/Admin/addonRoute.js dist/routers/Admin/index.js; do node --check \$f || exit 1; echo \"ok \$f\"; done"

echo "== 7. reload (zero-downtime cluster reload)"
ssh "$API_HOST" "set -e; pm2 reload default-api --update-env >/dev/null; sleep 4; pm2 list | grep -E 'default-api'"

echo "== 8. admin-portal: verify only. This step no longer builds or ships."
# It used to `npx vite build` the admin-portal checkout and rsync -az --delete
# the result into $ADMIN_DIR/dist. Three reasons that is gone:
#
#  1. The Add-ons screen is ALREADY live. The served bundle carries "Included on
#     these plans"; it was deployed 18 Sep 12:15. There is nothing to ship.
#  2. $ADMIN_DIR used to be /var/www/admin-portal, a directory nothing serves, so
#     the rsync was a silent no-op. It now correctly points at the LIVE tree,
#     which turns the same line from harmless into destructive.
#  3. /root/UCAAS/mcm-repos/admin-portal has ~37 uncommitted files of unknown
#     provenance. Building from it would push unreviewed work live, and
#     `--delete` would remove anything the build did not reproduce.
#
# What is missing on production is the API half, not the screen - which is why
# the live screen answers 404 today. Steps 2-7 fix that. If the admin bundle ever
# genuinely needs rebuilding, do it as its own reviewed change, from a clean
# checkout, with its own backup - not as a side effect of an API patch.
ssh "$ADMIN_HOST" "ls -ld $ADMIN_DIR/dist | sed 's/^/   served tree: /'"

echo "== 9. verify: the catalogue table is seeded and the column default is right"
ssh "$API_HOST" "cd $API_DIR && node -e '
require(\"dotenv\").config();
const { Sequelize } = require(\"sequelize\");
const s = new Sequelize(process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD, { host: process.env.DB_HOST, port: process.env.DB_PORT || 3306, dialect: \"mysql\", logging: false });
Promise.all([
  s.query(\"SELECT COUNT(*) AS n FROM addon_catalogue\"),
  s.query(\"SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = \x27addon_catalogue\x27 AND COLUMN_NAME = \x27status\x27\"),
]).then(([[rows1], [rows2]]) => {
  console.log(\"addon_catalogue rows:\", rows1[0].n, \"| status default:\", rows2[0] && rows2[0].COLUMN_DEFAULT);
  process.exit(Number(rows1[0].n) > 0 && rows2[0] && rows2[0].COLUMN_DEFAULT === \"A\" ? 0 : 1);
}).catch((e) => { console.error(e.message); process.exit(1); });
'"

echo "== 10. verify: the admin-portal bundle carries the new screen"
ssh "$ADMIN_HOST" "grep -l 'Included on these plans' $ADMIN_DIR/dist/assets/*.js >/dev/null && echo 'confirmed: Add-ons screen is in the deployed bundle' || echo 'WARNING: not found in the deployed bundle - check the build'"

echo "== 11. verify: the new admin route answers, and answers only to an admin"
# An unauthenticated 401/403 is the pass. A 404 means the mount in step 5 did
# not take; a 200 would mean the catalogue is readable by anyone, which is
# the one thing adminAuth exists to prevent.
# The port comes from the target's own .env (app.ts: APP_PORT || 3000), not
# from a number typed in here.
ssh "$API_HOST" "set -e; cd $API_DIR; set +u; set -a; . ./.env 2>/dev/null; set +a; set -u; P=\${APP_PORT:-3000}; \
  code=\$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:\$P/api/admin/addon/list -H 'Content-Type: application/json' -d '{}'); \
  echo \"unauthenticated admin/addon/list -> \$code\"; \
  case \$code in 401|403) echo 'pass: mounted and guarded';; 404) echo 'FAIL: route not mounted - step 5 did not take'; exit 1;; 200) echo 'FAIL: the admin catalogue answered an unauthenticated caller'; exit 1;; *) echo 'unexpected - check by hand'; exit 1;; esac"

echo "== done. Rollback:"
echo "  default-api: on 104, dist/helpers/AddonCatalogue.js.bak-addon-catalogue-* restores the old data source;"
echo "  dist/routers/Admin/index.js.bak-addon-route-mount-* un-mounts the route; then pm2 reload default-api."
echo "  The new model/controller/validator/route files can simply be deleted - nothing else requires them once"
echo "  the router mount is rolled back."
echo "  admin-portal: on $ADMIN_HOST, $ADMIN_DIR/dist.bak-addon-catalogue-<stamp> -> rename over dist/."
echo "  schema: the two new tables can be dropped; nothing else in this deploy reads them yet (foundation phase)."
