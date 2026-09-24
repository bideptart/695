#!/usr/bin/env bash
# Step 4 of the claim protocol: prove you are not a duplicate, before a pull request.
# Usage:  scripts/check-duplicate.sh <your-branch> [<other> ...]
# With no <other>, it tests against every remote branch touched in the last 7 days.
# It performs a real merge in memory. It writes nothing and touches no worktree.
set -uo pipefail
DAYS="${DAYS:-7}"

MINE="${1:-}"
[ -z "$MINE" ] && { echo "usage: $0 <your-branch> [<other-branch> ...]" >&2; exit 2; }
shift || true

git rev-parse --verify "$MINE" >/dev/null 2>&1 || { echo "no such branch: $MINE" >&2; exit 2; }

if [ $# -gt 0 ]; then
  OTHERS="$*"
else
  OTHERS=$(git for-each-ref --sort=-committerdate \
    --format='%(committerdate:short) %(refname:short)' refs/remotes/origin refs/remotes/unified \
    | awk -v cut="$(date -u -d "${DAYS} days ago" +%F)" '$1 >= cut {print $2}' \
    | grep -v HEAD | head -40)
fi

echo "testing $MINE against $(echo "$OTHERS" | wc -w) candidate(s)"
echo
clean=0; conf=0
for o in $OTHERS; do
  [ "$o" = "$MINE" ] && continue
  out=$(git merge-tree --write-tree --name-only "$MINE" "$o" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then
    clean=$((clean+1))
  else
    conf=$((conf+1))
    echo "CONFLICT  $o"
    echo "$out" | grep 'CONFLICT' | sed 's/^/    /' | head -6
    if echo "$out" | grep -q 'add/add'; then
      echo "    *** add/add — somebody has ALREADY BUILT what you built."
      echo "    *** Resolve it with that author BEFORE merging, not after."
    fi
    echo
  fi
done
echo "clean: $clean   conflicting: $conf"
[ $conf -gt 0 ] && exit 1 || exit 0
