#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
API_SOURCE="${API_SOURCE:?set API_SOURCE to the default-api source tree}"
ESBUILD="${MCM_WEB:?set MCM_WEB to the canonical web repository}/node_modules/.bin/esbuild"
BUILD_DIR="${BUILD_DIR:-$(mktemp -d /tmp/office-policy-tests.XXXXXX)}"
mkdir -p "$BUILD_DIR/source/services" "$BUILD_DIR/source/helpers"
cp "$ROOT/default-api/src/services/settingsHierarchy.ts" "$BUILD_DIR/source/services/"
cp "$ROOT/default-api/src/services/policyRegistry.ts" "$BUILD_DIR/source/services/"
cp "$ROOT/default-api/src/services/policyResponse.ts" "$BUILD_DIR/source/services/"
cp "$ROOT/default-api/src/services/sitePolicyEvent.ts" "$BUILD_DIR/source/services/"
cp "$API_SOURCE/src/helpers/companyRuleFlags.ts" "$BUILD_DIR/source/helpers/"

"$ESBUILD" "$BUILD_DIR/source/services/settingsHierarchy.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/settingsHierarchy.js" --log-level=warning

"$ESBUILD" "$BUILD_DIR/source/services/policyRegistry.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/policyRegistry.js" --log-level=warning

"$ESBUILD" "$BUILD_DIR/source/services/sitePolicyEvent.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/sitePolicyEvent.js" --log-level=warning

"$ESBUILD" "$BUILD_DIR/source/services/policyResponse.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/policyResponse.js" --log-level=warning

BUILD_DIR="$BUILD_DIR" node --test "$HERE"/*.test.cjs
