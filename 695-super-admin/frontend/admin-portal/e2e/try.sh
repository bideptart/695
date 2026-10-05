#!/usr/bin/env bash
# Try the specs on work that is not merged yet.
#
#   e2e/try.sh <label> <path to a worktree's admin-portal> [another ...]
#
# Makes a throwaway copy of this admin-portal's sources, lays over it every
# file the named worktree(s) changed or added under admin-portal/src (COPIED,
# never linked - a build must not be able to write into somebody's work),
# builds the copy with the tests' own env file (e2e/env/.env.e2e - no .env of
# any worktree is read or copied), and says how to run the specs against it.
#
# Several worktrees are laid over each other in the order given, which is how
# to see what two people's work does together before either is merged.
#
# The copies go under E2E_TRY_DIR (default e2e/.build/try).
set -euo pipefail

label=${1:?usage: e2e/try.sh <label> <path to a worktree\'s admin-portal> [another ...]}
shift
[ $# -ge 1 ] || { echo "name at least one admin-portal to try" >&2; exit 2; }

here=$(cd "$(dirname "$0")/.." && pwd)
out=${E2E_TRY_DIR:-$here/e2e/.build/try}/$label
rm -rf "$out"
mkdir -p "$out/app"

# The frame: this admin-portal's own configuration and sources.
for file in index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json tailwind.config.ts components.json package.json; do
  cp "$here/$file" "$out/app/$file"
done
cp -r "$here/public" "$out/app/public"
cp -r "$here/src" "$out/app/src"

for portal in "$@"; do
  portal=$(cd "$portal" && pwd)
  top=$(git -C "$portal" rev-parse --show-toplevel)
  inside=${portal#"$top"/}
  { git -C "$top" diff --name-only HEAD -- "$inside/src"; git -C "$top" ls-files --others --exclude-standard -- "$inside/src"; } | sort -u > "$out/changed.$(basename "$top").txt"
  # Committed work as well: everything that differs from this checkout's sources.
  git -C "$top" diff --name-only "$(git -C "$here" rev-parse HEAD)" HEAD -- "$inside/src" 2>/dev/null | sort -u >> "$out/changed.$(basename "$top").txt" || true
  sort -u -o "$out/changed.$(basename "$top").txt" "$out/changed.$(basename "$top").txt"
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    target="$out/app/${file#"$inside"/}"
    if [ -f "$top/$file" ]; then mkdir -p "$(dirname "$target")"; cp "$top/$file" "$target"; else rm -f "$target"; fi
  done < "$out/changed.$(basename "$top").txt"
  echo "$(basename "$top"): $(wc -l < "$out/changed.$(basename "$top").txt") file(s) laid over, at $(git -C "$top" rev-parse --short HEAD)$(git -C "$top" diff --quiet HEAD -- "$inside/src" || echo ' + uncommitted work')"
done

# The build needs the dependencies; they are read, never written.
ln -s "$here/node_modules" "$out/app/node_modules"
if ls -A "$out/app" | grep -q '^\.env'; then echo "an env file found its way into the copy - refusing to build it" >&2; exit 1; fi

(cd "$here" && E2E_ROOT="$out/app" E2E_DIST="$out/dist" node e2e/build.mjs)
date -u +"taken %Y-%m-%d %H:%M:%S UTC" > "$out/taken.txt"

echo
echo "Built: $out/dist"
echo "Run every spec on it, the pending ones included:"
echo
echo "  E2E_DIST=\"$out/dist\" E2E_FIXME=run npx playwright test --project=mocked"
echo
if [[ "$out" == "$here"/* ]]; then
  echo "or in the Playwright container, with no network at all:"
  echo
  echo "  docker run --rm --ipc=host --network none -v \"$here\":/work -w /work \\"
  echo "    -e E2E_DIST=\"/work/${out#"$here"/}/dist\" -e E2E_FIXME=run \\"
  echo "    mcr.microsoft.com/playwright:v1.55.0-noble npx playwright test --project=mocked"
else
  echo "(in the Playwright container, mount $out as well and point E2E_DIST at it there)"
fi
