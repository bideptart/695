#!/usr/bin/env bash
set -euo pipefail

# Build with default-api's own TypeScript compiler and tsconfig. A generic TS
# transpiler is not safe here: BaseController's CommonJS/default-export shape
# must match the rest of the live dist exactly.

HERE="$(cd "$(dirname "$0")" && pwd)"
API_SOURCE="${1:?usage: build-dist.sh /path/to/default-api-source [output-dir]}"
OUT="${2:-$HERE/build}"
WORK="$(mktemp -d /tmp/central-identity-api-build.XXXXXX)"
COMPILED="$WORK/compiled"
DIAGNOSTICS="$WORK/tsc-diagnostics.txt"

if [ ! -x "$API_SOURCE/node_modules/.bin/tsc" ]; then
  echo "default-api TypeScript compiler not found under $API_SOURCE/node_modules"
  exit 1
fi

rsync -a --exclude .git --exclude node_modules --exclude dist "$API_SOURCE/" "$WORK/source/"
ln -s "$API_SOURCE/node_modules" "$WORK/source/node_modules"

cp "$HERE/default-api/src/services/identityProfileEvent.ts" "$WORK/source/src/services/identityProfileEvent.ts"
cp "$HERE/default-api/src/services/ProfileSelfService.ts" "$WORK/source/src/services/ProfileSelfService.ts"
cp "$HERE/default-api/src/controllers/ProfileSelfController.ts" "$WORK/source/src/controllers/ProfileSelfController.ts"
cp "$HERE/default-api/src/services/identityOutboxLogic.ts" "$WORK/source/src/services/identityOutboxLogic.ts"
mkdir -p "$WORK/source/src/workers"
cp "$HERE/default-api/src/workers/IdentityOutboxDispatcher.ts" "$WORK/source/src/workers/IdentityOutboxDispatcher.ts"
node "$HERE/patch-profile-writers.cjs" \
  "$WORK/source/src/controllers/UserController.ts" \
  "$WORK/source/src/services/ScimService.ts"

set +e
(cd "$WORK/source" && ./node_modules/.bin/tsc -p . --outDir "$COMPILED" --noEmitOnError false) >"$DIAGNOSTICS" 2>&1
TSC_STATUS=$?
set -e

# default-api's normal build is `tsc && tsc-alias`. Even when unrelated
# baseline diagnostics make tsc return non-zero, emitted files still need the
# same alias rewrite before any module-load smoke test.
(cd "$WORK/source" && ./node_modules/.bin/tsc-alias -p tsconfig.json --outDir "$COMPILED")
node "$HERE/patch-profile-creation-hook.cjs" "$COMPILED/models/User.js"
node "$HERE/patch-crm-profile-writer.cjs" "$COMPILED/controllers/CRMController.js"

# The shared source mirror currently has unrelated baseline errors. They may be
# emitted into diagnostics, but this build refuses any error in our files
# and refuses missing output.
if grep -E 'ProfileSelfController\.ts|ProfileSelfService\.ts|identityProfileEvent\.ts|identityOutboxLogic\.ts|IdentityOutboxDispatcher\.ts' "$DIAGNOSTICS"; then
  echo "central-identity TypeScript diagnostics found"
  cat "$DIAGNOSTICS"
  exit 1
fi
if grep 'UserController\.ts' "$DIAGNOSTICS" | grep -Ev 'UserController\.ts\((1311|1312),70\)' >/dev/null; then
  echo "central-identity UserController diagnostics found outside the known baseline error"
  cat "$DIAGNOSTICS"
  exit 1
fi

for file in \
  "$COMPILED/controllers/ProfileSelfController.js" \
  "$COMPILED/services/ProfileSelfService.js" \
  "$COMPILED/services/ScimService.js" \
  "$COMPILED/models/User.js" \
  "$COMPILED/controllers/UserController.js" \
  "$COMPILED/controllers/CRMController.js" \
  "$COMPILED/services/identityProfileEvent.js" \
  "$COMPILED/services/identityOutboxLogic.js" \
  "$COMPILED/workers/IdentityOutboxDispatcher.js"; do
  if [ ! -f "$file" ]; then
    echo "missing compiled central-identity file: $file (tsc status $TSC_STATUS)"
    cat "$DIAGNOSTICS"
    exit 1
  fi
  node --check "$file"
done

# Module-load smoke test catches CommonJS/default-export incompatibility before
# a bundle can reach PM2. The whole compiled tree is available for relatives;
# dependencies resolve through this symlink.
ln -s "$API_SOURCE/node_modules" "$COMPILED/node_modules"
node -e "require(process.argv[1]); require(process.argv[2]); require(process.argv[3]);" \
  "$COMPILED/controllers/ProfileSelfController.js" \
  "$COMPILED/services/ProfileSelfService.js" \
  "$COMPILED/services/identityProfileEvent.js"

# The worker module is safe to require: it runs only when invoked as the main
# process. This catches dependency and path-alias drift before deployment.
node -e "require(process.argv[1]); require(process.argv[2]);" \
  "$COMPILED/services/identityOutboxLogic.js" \
  "$COMPILED/workers/IdentityOutboxDispatcher.js"

mkdir -p "$OUT/dist/controllers" "$OUT/dist/models" "$OUT/dist/services" "$OUT/dist/workers" "$OUT/migrations"
cp "$COMPILED/controllers/ProfileSelfController.js" "$OUT/dist/controllers/ProfileSelfController.js"
cp "$COMPILED/services/ProfileSelfService.js" "$OUT/dist/services/ProfileSelfService.js"
cp "$COMPILED/services/ScimService.js" "$OUT/dist/services/ScimService.js"
cp "$COMPILED/controllers/UserController.js" "$OUT/dist/controllers/UserController.js"
cp "$COMPILED/controllers/CRMController.js" "$OUT/dist/controllers/CRMController.js"
cp "$COMPILED/models/User.js" "$OUT/dist/models/User.js"
cp "$COMPILED/services/identityProfileEvent.js" "$OUT/dist/services/identityProfileEvent.js"
cp "$COMPILED/services/identityOutboxLogic.js" "$OUT/dist/services/identityOutboxLogic.js"
cp "$COMPILED/workers/IdentityOutboxDispatcher.js" "$OUT/dist/workers/IdentityOutboxDispatcher.js"
cp "$HERE/default-api/migrations/20260916120000-central-identity-profile-outbox.js" "$OUT/migrations/"
cp "$HERE/default-api/migrations/20260916210000-domain-outbox-deliveries.js" "$OUT/migrations/"
cp "$DIAGNOSTICS" "$OUT/tsc-diagnostics.txt"

(cd "$OUT" && sha256sum \
  dist/services/identityProfileEvent.js \
  dist/services/ProfileSelfService.js \
  dist/services/ScimService.js \
  dist/controllers/UserController.js \
  dist/controllers/CRMController.js \
  dist/models/User.js \
  dist/controllers/ProfileSelfController.js \
  dist/services/identityOutboxLogic.js \
  dist/workers/IdentityOutboxDispatcher.js \
  migrations/20260916120000-central-identity-profile-outbox.js \
  migrations/20260916210000-domain-outbox-deliveries.js \
  > SHA256SUMS)

echo "central-identity deployment bundle built with default-api tsc at $OUT"
