#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="/var/www/prod/default-api/dist"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP="/var/backups/unified-policy-registry-$STAMP"

FILES=(
  controllers/SitePolicyController.js
  routers/siteRoute.js
  services/policyRegistry.js
  services/settingsHierarchy.js
  services/SettingsHierarchyService.js
  services/sitePolicyEvent.js
)

for relative in "${FILES[@]}"; do
  test -f "$HERE/dist/$relative" || { echo "missing artifact: $relative"; exit 1; }
  node --check "$HERE/dist/$relative"
done

for relative in \
  controllers/SitePolicyController.js \
  routers/siteRoute.js \
  services/settingsHierarchy.js \
  services/SettingsHierarchyService.js \
  services/sitePolicyEvent.js; do
  test -f "$TARGET/$relative" || { echo "missing live target: $relative"; exit 1; }
done

mkdir -p "$BACKUP/controllers" "$BACKUP/routers" "$BACKUP/services"
for relative in \
  controllers/SitePolicyController.js \
  routers/siteRoute.js \
  services/settingsHierarchy.js \
  services/SettingsHierarchyService.js \
  services/sitePolicyEvent.js; do
  cp "$TARGET/$relative" "$BACKUP/$relative"
done

for relative in "${FILES[@]}"; do
  cp "$HERE/dist/$relative" "$TARGET/$relative"
  node --check "$TARGET/$relative"
done

pm2 restart default-api
pm2 save
echo "central policy registry installed; backup: $BACKUP"
