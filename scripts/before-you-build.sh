#!/usr/bin/env bash
# Step 1 of the claim protocol: find out whether somebody is already building this.
# Usage:  scripts/before-you-build.sh <path> [<path> ...]
# Run it BEFORE the first edit. It writes nothing.
set -uo pipefail
DAYS="${DAYS:-7}"

if [ $# -eq 0 ]; then
  echo "usage: $0 <path> [<path> ...]" >&2
  echo "  e.g. $0 src/pages/phone backend-patches/default-api" >&2
  exit 2
fi

echo "== fetching both remotes =="
git fetch --quiet origin 2>/dev/null || echo "  (origin fetch failed — results may be stale)"
git fetch --quiet unified 2>/dev/null || true
echo

echo "== branches that moved in the last ${DAYS} days =="
git for-each-ref --sort=-committerdate \
  --format='  %(committerdate:short)  %(refname:short)  %(subject)' \
  refs/remotes/origin refs/remotes/unified \
  | awk -v cut="$(date -u -d "${DAYS} days ago" +%F)" '$1 >= cut' | head -30
echo

echo "== has anyone already touched these files? =="
# One pass over recent branches, not one git log per branch per path.
RECENT=$(git for-each-ref --sort=-committerdate \
  --format='%(committerdate:short) %(refname:short)' refs/remotes/origin refs/remotes/unified \
  | awk -v cut="$(date -u -d "${DAYS} days ago" +%F)" '$1 >= cut {print $2}' | grep -v HEAD)
hits=0
for p in "$@"; do
  echo "  --- $p ---"
  found=""
  for r in $RECENT; do
    c=$(git log "$r" --since="${DAYS} days ago" --format='%cs|%h|%s' -1 -- "$p" 2>/dev/null)
    [ -n "$c" ] && found="${found}    ${c%%|*}  ${r}  $(echo "$c" | cut -d'|' -f3 | cut -c1-58)\n"
  done
  if [ -n "$found" ]; then
    printf "%b" "$found" | sort -r | head -12
    hits=1
  else
    echo "    nothing in the last ${DAYS} days"
  fi
  echo
done
[ "$hits" = 1 ] && echo "  ^ READ those branches before you write anything."
echo

echo "== who has a worktree checked out right now =="
git worktree list | head -20
n=$(git worktree list | wc -l)
[ "$n" -gt 20 ] && echo "  ... and $((n-20)) more"
echo
echo "If anything above touches your files, READ IT before you write anything."
echo "Then claim the area in docs/PROGRAM-BOARD.md (Claims table) and push on your first commit."
