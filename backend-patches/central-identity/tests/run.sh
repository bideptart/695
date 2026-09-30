#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WEB="${MCM_WEB:-$(cd "$ROOT/../.." && pwd)}"
ESBUILD="$WEB/node_modules/.bin/esbuild"
BUILD_DIR="${BUILD_DIR:-$(mktemp -d /tmp/central-identity-tests.XXXXXX)}"

if [ ! -x "$ESBUILD" ]; then
  echo "esbuild not found at $ESBUILD"
  exit 1
fi

"$ESBUILD" "$ROOT/default-api/src/services/identityProfileEvent.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/identityProfileEvent.js" --log-level=warning

"$ESBUILD" "$ROOT/default-api/src/services/identityOutboxLogic.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/identityOutboxLogic.js" --log-level=warning

# The web repository is `type: module`, while Sequelize migrations in the API
# are CommonJS. Copy with .cjs for the isolated Node test, matching the API's
# own package boundary without changing the deployable migration filename.
cp "$ROOT/default-api/migrations/20260916120000-central-identity-profile-outbox.js" \
  "$BUILD_DIR/centralIdentityMigration.cjs"

BUILD_DIR="$BUILD_DIR" node --test "$HERE"/*.test.cjs
