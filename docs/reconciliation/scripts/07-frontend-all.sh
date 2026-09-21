#!/bin/bash
# PA-5 / W1.1 — frontend branch liveness for EVERY branch ahead of origin/main.
#
# Two things make this honest rather than decorative:
#  1. The marker must be a shipping UI literal (src/pages|components|lib|context,
#     no tests/stories), user-visible English, no Tailwind-shaped token. A string
#     that never reaches a bundle cannot prove anything about the bundle.
#  2. The search is limited to the assets written by the CURRENT build. The dist
#     on 215 holds 29,035 asset files accumulated over many builds; only ~465 are
#     served. Grepping the whole directory finds orphaned chunks and reports them
#     as live.
# A branch with no usable marker is "unknown", never "no".
# READ-ONLY: git diff against refs + grep over the deployed dist. No checkout.
set -u
REPO=/home/ucaas/mycountrymobile-web
DIST=/home/mycountrymobile-web/dist
BUILD_AFTER=${BUILD_AFTER:-'2026-09-21 08:00'}
TW='(text|bg|px|py|pt|pb|pl|pr|mt|mb|ml|mr|mx|my|flex|grid|rounded|border|gap|space|items|justify|font|hover|focus|min|max|w|h|overflow|shadow|ring|divide|col|row|absolute|relative|inline|block|truncate|cursor|opacity|z|top|left|right|bottom|whitespace|leading|tracking)([-:]|$)'
REFS=${1:?refs file}
OUT=${2:?out}
TMP=$(mktemp -d)
cd "$REPO" || exit 1

find "$DIST/assets" -name '*.js' -newermt "$BUILD_AFTER" > "$TMP/assets.txt"
echo "current-build assets: $(wc -l < "$TMP/assets.txt")" >&2

: > "$TMP/markers.tsv"
while read -r ref; do
  [ -z "$ref" ] && continue
  mk=""; sf=""
  for fp in $(git diff --name-only "origin/main...$ref" -- src/pages src/components src/lib src/context 2>/dev/null \
              | grep -E '\.(tsx|ts)$' | grep -vE '\.(test|spec|stories)\.' | head -40); do
    cand=$(git diff "origin/main...$ref" -- "$fp" 2>/dev/null | grep '^+' | grep -v '^+++' \
      | grep -aoE '"[A-Z][A-Za-z0-9 ,.:%()'"'"'/@_-]{20,80}"|>[A-Z][A-Za-z0-9 ,.:%()'"'"'/@_-]{20,80}<' \
      | sed 's/^"//;s/"$//;s/^>//;s/<$//' \
      | awk -v tw="$TW" '{bad=0;n=split($0,a," ");if(n<4)next;for(i=1;i<=n;i++)if(a[i]~tw)bad=1;if(!bad)print length"\t"$0}' \
      | sort -rn | head -1 | cut -f2-)
    if [ -n "$cand" ]; then mk=$cand; sf=$fp; break; fi
  done
  printf '%s\t%s\t%s\n' "$ref" "${mk:-}" "${sf:--}" >> "$TMP/markers.tsv"
done < "$REFS"

cut -f2 "$TMP/markers.tsv" | grep -v '^$' | sort -u > "$TMP/pats.txt"
echo "distinct markers: $(wc -l < "$TMP/pats.txt")" >&2
grep -oFf "$TMP/pats.txt" $(cat "$TMP/assets.txt") 2>/dev/null | sed 's/^[^:]*://' | sort -u > "$TMP/hits.txt"

printf 'ref\tmarker\tsource_file\tlive_in_current_bundle\n' > "$OUT"
while IFS=$'\t' read -r ref mk sf; do
  if [ -z "$mk" ]; then printf '%s\t(no shipping UI literal added)\t-\tunknown\n' "$ref" >> "$OUT"
  elif grep -qxF "$mk" "$TMP/hits.txt"; then printf '%s\t%s\t%s\tyes\n' "$ref" "$mk" "$sf" >> "$OUT"
  else printf '%s\t%s\t%s\tno\n' "$ref" "$mk" "$sf" >> "$OUT"; fi
done < "$TMP/markers.tsv"
rm -rf "$TMP"
echo "wrote $OUT" >&2
