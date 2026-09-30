#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
API_SOURCE="${1:?usage: build-dist.sh /path/to/default-api-source [output-dir]}"
OUT="${2:-$HERE/build}"
WORK="$(mktemp -d /tmp/company-profile-api-build.XXXXXX)"
COMPILED="$WORK/compiled"
DIAGNOSTICS="$WORK/tsc-diagnostics.txt"

rsync -a --exclude .git --exclude node_modules --exclude dist "$API_SOURCE/" "$WORK/source/"
ln -s "$API_SOURCE/node_modules" "$WORK/source/node_modules"

cp "$HERE/default-api/src/services/companyProfileEvent.ts" "$WORK/source/src/services/companyProfileEvent.ts"
cp "$HERE/default-api/src/services/companySelfLogic.ts" "$WORK/source/src/services/companySelfLogic.ts"
cp "$HERE/default-api/src/services/CompanySelfService.ts" "$WORK/source/src/services/CompanySelfService.ts"
cp "$HERE/default-api/src/controllers/CompanySelfController.ts" "$WORK/source/src/controllers/CompanySelfController.ts"

set +e
(cd "$WORK/source" && ./node_modules/.bin/tsc -p . --outDir "$COMPILED" --noEmitOnError false) >"$DIAGNOSTICS" 2>&1
TSC_STATUS=$?
set -e
(cd "$WORK/source" && ./node_modules/.bin/tsc-alias -p tsconfig.json --outDir "$COMPILED")

# Keep the platform-admin editor behind the same authoritative writer. This
# patches the controller compiled from the supplied production API source and
# fails closed if that legacy controller changes shape.
node "$HERE/patch-company-profile-writer.cjs" \
  "$COMPILED/controllers/Admin/CompanyController.js"
node "$HERE/patch-company-profile-creation-hook.cjs" \
  "$COMPILED/models/Company.js"

if grep -E 'CompanySelfController\.ts|CompanySelfService\.ts|companySelfLogic\.ts|companyProfileEvent\.ts' "$DIAGNOSTICS"; then
  echo "company-profile TypeScript diagnostics found"
  cat "$DIAGNOSTICS"
  exit 1
fi

for file in \
  "$COMPILED/controllers/Admin/CompanyController.js" \
  "$COMPILED/controllers/CompanySelfController.js" \
  "$COMPILED/models/Company.js" \
  "$COMPILED/services/CompanySelfService.js" \
  "$COMPILED/services/companySelfLogic.js" \
  "$COMPILED/services/companyProfileEvent.js"; do
  if [ ! -f "$file" ]; then
    echo "missing compiled company-profile file: $file (tsc status $TSC_STATUS)"
    exit 1
  fi
  node --check "$file"
done

ln -s "$API_SOURCE/node_modules" "$COMPILED/node_modules"
node -e "require(process.argv[1]); require(process.argv[2]); require(process.argv[3]);" \
  "$COMPILED/controllers/CompanySelfController.js" \
  "$COMPILED/services/CompanySelfService.js" \
  "$COMPILED/services/companyProfileEvent.js"

mkdir -p "$OUT/dist/controllers/Admin" "$OUT/dist/controllers" "$OUT/dist/models" "$OUT/dist/services" "$OUT/migrations"
cp "$COMPILED/controllers/Admin/CompanyController.js" "$OUT/dist/controllers/Admin/"
cp "$COMPILED/controllers/CompanySelfController.js" "$OUT/dist/controllers/"
cp "$COMPILED/models/Company.js" "$OUT/dist/models/"
cp "$COMPILED/services/CompanySelfService.js" "$OUT/dist/services/"
cp "$COMPILED/services/companySelfLogic.js" "$OUT/dist/services/"
cp "$COMPILED/services/companyProfileEvent.js" "$OUT/dist/services/"
cp "$HERE/default-api/migrations/20260917170000-central-company-profile.js" "$OUT/migrations/"
cp "$DIAGNOSTICS" "$OUT/tsc-diagnostics.txt"

(cd "$OUT" && sha256sum \
  dist/controllers/Admin/CompanyController.js \
  dist/controllers/CompanySelfController.js \
  dist/models/Company.js \
  dist/services/CompanySelfService.js \
  dist/services/companySelfLogic.js \
  dist/services/companyProfileEvent.js \
  migrations/20260917170000-central-company-profile.js \
  > SHA256SUMS)

echo "company-profile deployment bundle built at $OUT"
