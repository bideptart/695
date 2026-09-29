#!/bin/bash
# PA-5 / W1.1 — pull MARKER constants, target dist dirs and anchor targets out of
# every backend-patches/<dir> patcher, reading blobs from a git ref (never a
# checkout). READ-ONLY: git grep / git ls-tree / git show only.
set -u
REPO=/home/ucaas/mycountrymobile-web
BEST=${1:-origin/integration/customer-account-20260921}
OUT=${2:-/tmp/pa5-bundle-markers.tsv}
cd "$REPO" || exit 1

printf 'bundle\tsource_ref\tpatcher\tkind\tvalue\n' > "$OUT"

emit_ref() {
  local ref=$1 filter=$2
  git ls-tree -r --name-only "$ref" -- backend-patches 2>/dev/null \
  | grep -E '\.(py|sh|js|cjs)$' \
  | while read -r path; do
      bundle=$(echo "$path" | cut -d/ -f2)
      if [ -n "$filter" ] && [ "$bundle" != "$filter" ]; then continue; fi
      git show "$ref:$path" 2>/dev/null \
      | grep -aoE "(MARKER[0-9A-Z_]*|DEFAULT_DIST|DIST|TARGET|FILE)[[:space:]]*=[[:space:]]*[\"'][^\"']+[\"']" \
      | sed -E "s/^([A-Z_0-9]+)[[:space:]]*=[[:space:]]*[\"'](.*)[\"']$/\1\t\2/" \
      | while IFS=$'\t' read -r k v; do
          printf '%s\t%s\t%s\t%s\t%s\n' "$bundle" "$ref" "$path" "$k" "$v" >> "$OUT"
        done
    done
}

emit_ref "$BEST" ""
# the four bundles absent from $BEST, each from the only ref that carries it
emit_ref refs/remotes/origin/build/c1-screens-wiring-20260921 c1-role-model
emit_ref refs/remotes/origin/build/lane-q-main-line-20260920 main-line
emit_ref refs/remotes/origin/claude/remove-credit-cards-unified-b9f591 trial-purchase-lock
emit_ref refs/remotes/origin/feature/webrtc-complete-phone-20260920 webrtc-tenant-park-20260920

echo "wrote $OUT: $(( $(wc -l < "$OUT") - 1 )) rows"
