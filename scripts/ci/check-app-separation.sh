#!/usr/bin/env bash
# 695 must not call another app (Unified, Acepeak) at runtime: no host, server
# or account of theirs in what ships. Owner's rule, 15 Oct 2026.
#
# Scans the BUILT bundle (comments are gone by then, so a hit is something the
# browser will really load or call) for the other apps' hosts. A hit that is
# already known and has an owner-approved plan is listed, with its reason, in
# ops/app-separation-allowlist.txt; anything else fails the check.
#
#   scripts/ci/check-app-separation.sh [dist-dir]      (default: dist)
set -euo pipefail
DIST=${1:-dist}
ALLOW=$(dirname "$0")/../../ops/app-separation-allowlist.txt
[ -d "$DIST" ] || { echo "app separation: no $DIST - build first" >&2; exit 2; }

# Hosts that belong to Unified or Acepeak (or to the shared mycountrymobile.com
# services that are not 695's own 695*.mycountrymobile.com hosts).
RX='104\.131\.68\.96|134\.119\.214\.215|157\.245\.10\.56|142\.93\.121\.121|(?<![a-z0-9-])(?:[a-z0-9-]+\.)?acepeak\.com|(?<![a-z0-9-])(?:api2|socket2|ai2|meet2|meet|unified|api|socket|ai|smsapi|inbox-api|api-qa|admin-captain|captain)\.mycountrymobile\.com|unified-ucaas[a-z0-9-]*\.livekit\.cloud'

allowed() { [ -f "$ALLOW" ] && grep -vE '^\s*(#|$)' "$ALLOW" | awk '{print $1}' | grep -qxF "$1"; }

bad=0
while read -r host; do
  [ -n "$host" ] || continue
  if allowed "$host"; then
    echo "app separation: known, listed in the allowlist: $host"
  else
    echo "app separation: FAIL - the bundle refers to another app's host: $host" >&2
    grep -rlF "$host" "$DIST" | sed 's/^/    in /' >&2
    bad=1
  fi
done < <(grep -rhoP "$RX" "$DIST" --include='*.js' --include='*.html' --include='*.css' --include='*.json' 2>/dev/null | sort -u)

[ "$bad" = 0 ] && echo "app separation: ok"
exit "$bad"
