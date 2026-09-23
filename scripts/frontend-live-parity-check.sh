#!/usr/bin/env bash
# Report-only: does a fresh build still carry what the LIVE site's JS carries?
# The deploy script's step 4b compares stylesheets only; this is the JS half.
# usage: bash scripts/frontend-live-parity-check.sh <build-dir> [live-dir]
set -uo pipefail
BUILD="${1:?build dir}"; LIVE="${2:-/home/mycountrymobile-web/dist}"
[ -f "$BUILD/index.html" ] || { echo "STOPPING: no index.html in $BUILD"; exit 2; }
[ -f "$LIVE/index.html" ]  || { echo "STOPPING: no index.html in $LIVE"; exit 2; }
T=$(mktemp -d); [ -n "$T" ] && [ -d "$T" ] || { echo "STOPPING: mktemp failed"; exit 2; }
# The live assets dir accumulates every past deploy (thousands of files), so take
# only the files that arrived with the current index.html (same deploy, +-10 min).
# Soft edge: a deploy slower than 10 min, or a stray touch in that window, shifts the set.
jsfiles() { local ref; ref=$(stat -c %Y "$1/index.html"); find "$1/assets" -name '*.js' -newermt "@$((ref-600))" ! -newermt "@$((ref+600))" -print0; }
catjs() { jsfiles "$1" | xargs -0 cat 2>/dev/null; }
routes()  { catjs "$1" | grep -oE 'path:"/[A-Za-z0-9_/:*-]*"' | sort -u; }
pages()   { catjs "$1" | grep -oE '"\./[A-Z][A-Za-z0-9]+-[A-Za-z0-9_-]{6,}\.js"' | sed -E 's/-[A-Za-z0-9_-]{6,}\.js"$//' | sort -u; }
fail=0
printf 'live: %s js files from the current deploy; build: %s\n' "$(jsfiles "$LIVE" | tr -cd '\0' | wc -c)" "$(jsfiles "$BUILD" | tr -cd '\0' | wc -c)"
for kind in routes pages; do
  $kind "$LIVE" > "$T/live.$kind"; $kind "$BUILD" > "$T/build.$kind"
  lost=$(comm -23 "$T/live.$kind" "$T/build.$kind"); n=$(printf '%s' "$lost" | grep -c . || true)
  printf '%-7s live=%-4s build=%-4s lost=%s\n' "$kind" "$(wc -l < "$T/live.$kind")" "$(wc -l < "$T/build.$kind")" "$n"
  [ "$n" -gt 0 ] && { printf '%s\n' "$lost" | head -25 | sed 's/^/     - /'; fail=1; }
done
# controls: the extraction must see something real, and must not see an invented route
[ -s "$T/live.routes" ] || { echo "CONTROL FAILED: no route literal read from the live bundle"; exit 2; }
grep -q 'path:"/zzqq-not-a-route"' "$T/live.routes" && { echo "CONTROL FAILED: invented route found"; exit 2; }
echo "control: live routes read ($(wc -l < "$T/live.routes")), invented route absent"
rm -rf "$T"
[ $fail = 0 ] && echo "RESULT: every route and page chunk that is live is in the build" || { echo "RESULT: REFUSE - the build drops routes or page chunks that are live"; exit 1; }
