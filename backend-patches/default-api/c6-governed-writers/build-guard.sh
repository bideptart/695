#!/usr/bin/env bash
# Compile the guard source to the CommonJS the patchers install.
#
# Per FILE, not bundled: the module requires nothing, and bundling would inline
# the type-only imports into a file that has to sit inside default-api's dist
# and be readable by whoever has to maintain it.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"

for name in governedWriteGuard queueMailboxRetention; do
  src="$here/src/$name.ts"
  [ -f "$src" ] || continue
  "$repo/node_modules/.bin/esbuild" "$src" \
    --platform=node --format=cjs --target=node18 \
    --outfile="$here/src/$name.js"
  node --check "$here/src/$name.js"
  echo "built $here/src/$name.js  (md5 $(md5sum "$here/src/$name.js" | cut -d' ' -f1))"
done
