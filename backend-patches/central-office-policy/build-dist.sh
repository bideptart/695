#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
API_SOURCE="${1:?usage: build-dist.sh /path/to/default-api-source [output-dir]}"
OUT="${2:-$HERE/build}"
WORK="$(mktemp -d /tmp/central-office-policy-build.XXXXXX)"
COMPILED="$WORK/compiled"
DIAGNOSTICS="$WORK/tsc-diagnostics.txt"

rsync -a --exclude .git --exclude node_modules --exclude dist "$API_SOURCE/" "$WORK/source/"
ln -s "$API_SOURCE/node_modules" "$WORK/source/node_modules"

cp "$HERE/default-api/src/services/sitePolicyEvent.ts" "$WORK/source/src/services/sitePolicyEvent.ts"
cp "$HERE/default-api/src/services/settingsHierarchy.ts" "$WORK/source/src/services/settingsHierarchy.ts"
cp "$HERE/default-api/src/services/policyRegistry.ts" "$WORK/source/src/services/policyRegistry.ts"
cp "$HERE/default-api/src/services/policyResponse.ts" "$WORK/source/src/services/policyResponse.ts"
cp "$HERE/../propagation-dashboard/backend/propagationHealth.ts" "$WORK/source/src/services/propagationHealth.ts"
cp "$HERE/default-api/src/services/ProjectionVerificationService.ts" "$WORK/source/src/services/ProjectionVerificationService.ts"
cp "$HERE/default-api/src/services/SitePolicyService.ts" "$WORK/source/src/services/SitePolicyService.ts"
cp "$HERE/default-api/src/services/SettingsHierarchyService.ts" "$WORK/source/src/services/SettingsHierarchyService.ts"
cp "$HERE/default-api/src/services/CompanyPolicyService.ts" "$WORK/source/src/services/CompanyPolicyService.ts"
cp "$HERE/default-api/src/services/PropagationAuditService.ts" "$WORK/source/src/services/PropagationAuditService.ts"
cp "$HERE/default-api/src/controllers/SitePolicyController.ts" "$WORK/source/src/controllers/SitePolicyController.ts"
cp "$HERE/default-api/src/middlewares/CompanyPolicyLock.ts" "$WORK/source/src/middlewares/CompanyPolicyLock.ts"
cp "$HERE/default-api/src/routers/siteRoute.ts" "$WORK/source/src/routers/siteRoute.ts"
node "$HERE/patch-user-controller.cjs" "$WORK/source/src/controllers/UserController.ts"

set +e
(cd "$WORK/source" && ./node_modules/.bin/tsc -p . --outDir "$COMPILED" --noEmitOnError false) >"$DIAGNOSTICS" 2>&1
TSC_STATUS=$?
set -e
(cd "$WORK/source" && ./node_modules/.bin/tsc-alias -p tsconfig.json --outDir "$COMPILED")

if grep -E 'SitePolicyController\.ts|SitePolicyService\.ts|SettingsHierarchyService\.ts|settingsHierarchy\.ts|policyRegistry\.ts|sitePolicyEvent\.ts|CompanyPolicyService\.ts|ProjectionVerificationService\.ts|PropagationAuditService\.ts|CompanyPolicyLock\.ts|siteRoute\.ts' "$DIAGNOSTICS"; then
  echo "central-office-policy TypeScript diagnostics found"
  cat "$DIAGNOSTICS"
  exit 1
fi
if grep 'UserController\.ts' "$DIAGNOSTICS" | grep -v 'UserController\.ts(1311,70)' >/dev/null; then
  echo "central-office-policy UserController diagnostics found outside the known baseline error"
  cat "$DIAGNOSTICS"
  exit 1
fi

FILES=(
  controllers/SitePolicyController.js
  controllers/UserController.js
  services/sitePolicyEvent.js
  services/settingsHierarchy.js
  services/policyRegistry.js
  services/policyResponse.js
  services/propagationHealth.js
  services/ProjectionVerificationService.js
  services/SitePolicyService.js
  services/SettingsHierarchyService.js
  services/CompanyPolicyService.js
  middlewares/CompanyPolicyLock.js
  routers/siteRoute.js
)
for relative in "${FILES[@]}"; do
  file="$COMPILED/$relative"
  if [ ! -f "$file" ]; then
    echo "missing compiled office-policy file: $file (tsc status $TSC_STATUS)"
    exit 1
  fi
  node --check "$file"
done

ln -s "$API_SOURCE/node_modules" "$COMPILED/node_modules"
node -e "require(process.argv[1]); require(process.argv[2]); require(process.argv[3]); require(process.argv[4]);" \
  "$COMPILED/services/sitePolicyEvent.js" \
  "$COMPILED/services/settingsHierarchy.js" \
  "$COMPILED/services/SitePolicyService.js" \
  "$COMPILED/controllers/SitePolicyController.js"

mkdir -p "$OUT/dist/controllers" "$OUT/dist/services" "$OUT/dist/middlewares" "$OUT/dist/routers" "$OUT/migrations"
for relative in "${FILES[@]}"; do
  cp "$COMPILED/$relative" "$OUT/dist/$relative"
done
cp "$HERE/default-api/migrations/20260917190000-central-office-policy.js" "$OUT/migrations/"
cp "$DIAGNOSTICS" "$OUT/tsc-diagnostics.txt"

(cd "$OUT" && sha256sum \
  "${FILES[@]/#/dist/}" \
  migrations/20260917190000-central-office-policy.js \
  > SHA256SUMS)

echo "central-office-policy deployment bundle built at $OUT"
