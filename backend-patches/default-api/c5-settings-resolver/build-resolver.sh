#!/usr/bin/env bash
# Compile the resolver source to the CommonJS twin the patcher installs.
#
# The flags are not a guess: compiling the committed .ts with exactly these
# reproduced the committed .js byte for byte before this script existed, and
# `tests/parity.test.cjs` fails if the two ever drift again.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

"$REPO/node_modules/.bin/tsc" "$HERE/src/services/settingsResolver.ts" \
  --module commonjs --target es2017 --outDir "$OUT" --strict false

node --check "$OUT/settingsResolver.js"
cp "$OUT/settingsResolver.js" "$HERE/src/services/settingsResolver.js"
echo "wrote $HERE/src/services/settingsResolver.js  (md5 $(md5sum "$HERE/src/services/settingsResolver.js" | cut -d' ' -f1))"
