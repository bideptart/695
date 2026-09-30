#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WEB="${MCM_WEB:?set MCM_WEB to the canonical web repository}"
ESBUILD="$WEB/node_modules/.bin/esbuild"
BUILD_DIR="${BUILD_DIR:-$(mktemp -d /tmp/company-profile-tests.XXXXXX)}"

"$ESBUILD" "$ROOT/default-api/src/services/companyProfileEvent.ts" \
  --bundle --platform=node --format=cjs --target=node18 \
  --outfile="$BUILD_DIR/companyProfileEvent.js" --log-level=warning

BUILD_DIR="$BUILD_DIR" node --test "$HERE"/*.test.cjs
