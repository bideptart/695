#!/usr/bin/env bash
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

TARGET="${1:?usage: apply.sh /path/to/default-api-source}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP="$TARGET/.bak-central-office-policy-$STAMP"

for required in \
  src/services/CompanyPolicyService.ts \
  src/middlewares/CompanyPolicyLock.ts \
  src/routers/siteRoute.ts \
  src/controllers/UserController.ts; do
  test -f "$TARGET/$required" || { echo "missing $TARGET/$required"; exit 1; }
done

for fresh in \
  src/services/sitePolicyEvent.ts \
  src/services/settingsHierarchy.ts \
  src/services/policyRegistry.ts \
  src/services/policyResponse.ts \
  src/services/SitePolicyService.ts \
  src/services/SettingsHierarchyService.ts \
  src/controllers/SitePolicyController.ts \
  migrations/20260917190000-central-office-policy.js; do
  test ! -e "$TARGET/$fresh" || { echo "refusing to overwrite $TARGET/$fresh"; exit 1; }
done

mkdir -p "$BACKUP/src/services" "$BACKUP/src/middlewares" "$BACKUP/src/routers" "$BACKUP/src/controllers"
cp "$TARGET/src/services/CompanyPolicyService.ts" "$BACKUP/src/services/"
cp "$TARGET/src/middlewares/CompanyPolicyLock.ts" "$BACKUP/src/middlewares/"
cp "$TARGET/src/routers/siteRoute.ts" "$BACKUP/src/routers/"
cp "$TARGET/src/controllers/UserController.ts" "$BACKUP/src/controllers/"

cp "$HERE/default-api/src/services/sitePolicyEvent.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/settingsHierarchy.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/policyRegistry.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/policyResponse.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/SitePolicyService.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/SettingsHierarchyService.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/services/CompanyPolicyService.ts" "$TARGET/src/services/"
cp "$HERE/default-api/src/controllers/SitePolicyController.ts" "$TARGET/src/controllers/"
cp "$HERE/default-api/src/middlewares/CompanyPolicyLock.ts" "$TARGET/src/middlewares/"
cp "$HERE/default-api/src/routers/siteRoute.ts" "$TARGET/src/routers/"
cp "$HERE/default-api/migrations/20260917190000-central-office-policy.js" "$TARGET/migrations/"
node "$HERE/patch-user-controller.cjs" "$TARGET/src/controllers/UserController.ts"

echo "central office policy source installed; backup: $BACKUP"
