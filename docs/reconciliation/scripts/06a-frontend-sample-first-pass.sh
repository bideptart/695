#!/bin/bash
# PA-5 / W1.1 — for a sample of frontend branches, pull a distinctive literal the
# branch ADDS under src/ and look for it in the live bundle served from
# /home/mycountrymobile-web/dist on 215.
#
# Marker choice is the whole game here. Minification keeps string literals and
# throws identifiers away, and Tailwind class strings appear in every build
# whatever the branch - a match on one proves nothing. So the marker must be
# user-visible English: starts with a capital, three or more spaces, and no
# Tailwind-shaped token. A branch with no such literal is reported "unknown",
# not "no".
# READ-ONLY: git diff against refs, grep over the deployed dist. No checkout.
set -u
REPO=/home/ucaas/mycountrymobile-web
DIST=/home/mycountrymobile-web/dist
TW='(text|bg|px|py|pt|pb|pl|pr|mt|mb|ml|mr|mx|my|flex|grid|rounded|border|gap|space|items|justify|font|hover|focus|min|max|w|h|overflow|shadow|ring|divide|col|row|absolute|relative|inline|block|truncate|cursor|opacity|z|top|left|right|bottom|whitespace|leading|tracking)([-:]|$)'
OUT=${1:?absolute out}
shift
cd "$REPO" || exit 1
printf 'ref\tmarker\tfound_in_live_dist\tdist_file\n' > "$OUT"
for ref in "$@"; do
  mk=$(git diff "origin/main...$ref" -- src 2>/dev/null \
       | grep '^+' | grep -v '^+++' \
       | grep -aoE '"[A-Z][A-Za-z0-9 ,.:%()'"'"'/@_-]{22,90}"' \
       | sed 's/^"//;s/"$//' \
       | awk -v tw="$TW" '{bad=0; n=split($0,a," "); if(n<4) next; for(i=1;i<=n;i++) if(a[i] ~ tw) bad=1; if(!bad) print length"\t"$0}' \
       | sort -rn | head -1 | cut -f2-)
  if [ -z "$mk" ]; then
    printf '%s\t(no distinctive English literal added under src)\tunknown\t-\n' "$ref" >> "$OUT"; continue
  fi
  hit=$(grep -rlF "$mk" "$DIST" 2>/dev/null | head -1)
  if [ -n "$hit" ]; then printf '%s\t%s\tyes\t%s\n' "$ref" "$mk" "$hit" >> "$OUT"
  else printf '%s\t%s\tno\t-\n' "$ref" "$mk" >> "$OUT"; fi
done
cat "$OUT"
