#!/bin/bash
# PA-5 / W1.1 — frontend branch liveness, second pass. Same idea as 06 but the
# marker must come from a SHIPPING UI file (src/pages, src/components, src/lib)
# and not from a test, a story or a markdown file, because a string that never
# reaches the bundle cannot prove anything about the bundle either way.
set -u
REPO=/home/ucaas/mycountrymobile-web
DIST=/home/mycountrymobile-web/dist
TW='(text|bg|px|py|pt|pb|pl|pr|mt|mb|ml|mr|mx|my|flex|grid|rounded|border|gap|space|items|justify|font|hover|focus|min|max|w|h|overflow|shadow|ring|divide|col|row|absolute|relative|inline|block|truncate|cursor|opacity|z|top|left|right|bottom|whitespace|leading|tracking)([-:]|$)'
OUT=${1:?out}; shift
cd "$REPO" || exit 1
printf 'ref\tmarker\tsource_file\tfound_in_live_dist\tdist_file\n' > "$OUT"
for ref in "$@"; do
  files=$(git diff --name-only "origin/main...$ref" -- src/pages src/components src/lib src/context 2>/dev/null \
          | grep -E '\.(tsx|ts)$' | grep -vE '\.(test|spec|stories)\.' | head -60)
  mk=""; sf=""
  for fp in $files; do
    cand=$(git diff "origin/main...$ref" -- "$fp" 2>/dev/null | grep '^+' | grep -v '^+++' \
      | grep -aoE '"[A-Z][A-Za-z0-9 ,.:%()'"'"'/@_-]{20,80}"|>[A-Z][A-Za-z0-9 ,.:%()'"'"'/@_-]{20,80}<' \
      | sed 's/^"//;s/"$//;s/^>//;s/<$//' \
      | awk -v tw="$TW" '{bad=0;n=split($0,a," ");if(n<4)next;for(i=1;i<=n;i++)if(a[i]~tw)bad=1;if(!bad)print length"\t"$0}' \
      | sort -rn | head -1 | cut -f2-)
    if [ -n "$cand" ]; then mk=$cand; sf=$fp; break; fi
  done
  if [ -z "$mk" ]; then printf '%s\t(no shipping UI literal added)\t-\tunknown\t-\n' "$ref" >> "$OUT"; continue; fi
  hit=$(grep -rlF "$mk" "$DIST" 2>/dev/null | head -1)
  if [ -n "$hit" ]; then printf '%s\t%s\t%s\tyes\t%s\n' "$ref" "$mk" "$sf" "$(basename "$hit")" >> "$OUT"
  else printf '%s\t%s\t%s\tno\t-\n' "$ref" "$mk" "$sf" >> "$OUT"; fi
done
cat "$OUT"
