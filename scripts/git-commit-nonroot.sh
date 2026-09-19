#!/usr/bin/env bash
# Commit in a repo whose .git/objects contains root-owned directories.
#
# Why this exists
# ---------------
# Agents ran as root in this repo and left .git/objects/cc and .git/objects/74
# owned by root. The 'ucaas' account is not in sudoers, so any git operation that
# writes a LOOSE object (add, commit, merge, stash) fails the moment an object's
# SHA-1 happens to start with cc or 74 -- about 1 in 128 objects, so it fails
# unpredictably and partway through.
#
# Packfiles are written to .git/objects/pack/, which IS writable. So: build the
# commit in a throwaway --shared clone, then fetch it back. The fetch arrives as
# a packfile and never touches the root-owned directories.
#
# The proper fix is `sudo chown -R ucaas:ucaas /home/ucaas/mycountrymobile-web`,
# run by someone with root. This is the workaround until that happens.
#
# Usage:
#   scripts/git-commit-nonroot.sh -m "message" [pathspec ...]
#   scripts/git-commit-nonroot.sh -F msgfile   [pathspec ...]
# With no pathspec, commits every change in the working tree.

set -euo pipefail

REPO="$(git rev-parse --show-toplevel)"
MSG_FILE=""; CLEANUP_MSG=0
case "${1:-}" in
  -m) MSG_FILE="$(mktemp)"; CLEANUP_MSG=1; printf '%s\n' "$2" > "$MSG_FILE"; shift 2 ;;
  -F) MSG_FILE="$2"; shift 2 ;;
  *)  echo "usage: $0 -m <message> | -F <msgfile> [pathspec ...]" >&2; exit 2 ;;
esac
[ -s "$MSG_FILE" ] || { echo "error: empty commit message" >&2; exit 2; }

BRANCH="$(git -C "$REPO" rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" != "HEAD" ] || { echo "error: detached HEAD; checkout a branch first" >&2; exit 2; }

CLONE="$(mktemp -d)"
cleanup() { rm -rf "$CLONE"; [ "$CLEANUP_MSG" = 1 ] && rm -f "$MSG_FILE"; }
trap cleanup EXIT

echo "-> branch $BRANCH, staging area bypassed (root-owned object dirs)"
git -C "$REPO" clone --shared --quiet --branch "$BRANCH" "$REPO" "$CLONE"

# Mirror the working tree into the clone: modified/added get copied, deleted get removed.
mapfile -d '' CHANGED < <(git -C "$REPO" status --porcelain -z -uall -- "$@" | \
  awk 'BEGIN{RS="\0";ORS="\0"} {st=substr($0,1,2); path=substr($0,4); if (st !~ /^D/ && substr(st,2,1) != "D") print path}')
mapfile -d '' DELETED < <(git -C "$REPO" status --porcelain -z -uall -- "$@" | \
  awk 'BEGIN{RS="\0";ORS="\0"} {st=substr($0,1,2); path=substr($0,4); if (st ~ /^D/ || substr(st,2,1) == "D") print path}')

if [ "${#CHANGED[@]}" -eq 0 ] && [ "${#DELETED[@]}" -eq 0 ]; then
  echo "nothing to commit"; exit 0
fi

[ "${#CHANGED[@]}" -gt 0 ] && printf '%s\0' "${CHANGED[@]}" | \
   tar -C "$REPO" --null -T - -cf - | tar -xf - -C "$CLONE"
for d in "${DELETED[@]:-}"; do [ -n "$d" ] && rm -f "$CLONE/$d"; done

echo "-> ${#CHANGED[@]} file(s) copied, ${#DELETED[@]} deletion(s) applied"

cd "$CLONE"
git add -A -- "$@" 2>/dev/null || git add -A
if git diff --cached --quiet; then echo "nothing to commit"; exit 0; fi
git -c user.name="$(git -C "$REPO" config user.name || echo bideptart)" \
    -c user.email="$(git -C "$REPO" config user.email || echo sk3group@gmail.com)" \
    commit -q -F "$MSG_FILE"
NEW="$(git rev-parse HEAD)"
echo "-> built $(git rev-parse --short HEAD) in scratch clone"

cd "$REPO"
# Force git to KEEP the transfer as a packfile. Below transfer.unpackLimit (100)
# git explodes it into loose objects instead, which lands in the root-owned
# directories and fails. Small commits hit this; large ones do not.
git -c fetch.unpackLimit=1 -c transfer.unpackLimit=1 fetch --quiet "file://$CLONE" "$BRANCH"
git reset --mixed --quiet "$NEW"

echo "-> landed on $BRANCH as $(git rev-parse --short HEAD)"
git --no-pager show --stat --oneline HEAD | tail -3
