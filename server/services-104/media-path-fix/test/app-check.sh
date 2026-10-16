#!/usr/bin/env bash
# App-fix tests on COPIES only. Nothing live is touched.
# usage: app-check.sh <kit dir> <live dist dir>
set -euo pipefail
KIT="$1"; DIST="$2"
APP_NM=/var/www/prod/default-api/node_modules
B="$(mktemp -d)"; trap 'rm -rf "$B"' EXIT
PC="$B/patched/dist"; UC="$B/unpatched/dist"
mkdir -p "$B/patched" "$B/unpatched"
cp -a "$DIST" "$PC"; cp -a "$DIST" "$UC"
python3 "$KIT/app/patch_dist.py" "$PC"
echo "  node --check on the patched copy:"
for f in controllers/Media/MediaController.js routers/mediaRoute.js helpers/mediaPathGuard.js; do node --check "$PC/$f"; done
echo "    ok"
# patcher must refuse a second run
if python3 "$KIT/app/patch_dist.py" "$PC" 2>"$B/second.err"; then echo "  FAIL: patcher did not refuse a second run"; exit 1; fi
echo "  patcher refuses a second run: ok"
echo "  guard unit test:"; node "$KIT/test/guard-unit.cjs" "$PC" | sed 's/^/    /'
echo "  route test (patched copy, stub media-api):"
NODE_PATH="$APP_NM" node "$KIT/test/app-stub-test.cjs" "$PC" --expect patched | sed 's/^/    /'
echo "  negative control (unpatched copy must FAIL the patched assertions):"
NODE_PATH="$APP_NM" node "$KIT/test/app-stub-test.cjs" "$UC" --expect unpatched | sed 's/^/    /'
echo "  app CHECK OK"
