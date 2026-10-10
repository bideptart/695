# Sourced, not run: by apply-numbers-round-3.sh, and by test/patch-tree.test.sh,
# which drives these same two functions on a scratch tree with a patcher that
# is killed part-way. There is no pm2 here, no network, and no tree is named:
# both functions act on the directory they are given.
#
#   restore_tree <dist> <stamp>
#       Puts back everything an apply with that stamp changed in <dist>: every
#       original it kept goes back over its file, and every helper it created
#       is removed (patch_dist.py --restore reads what the apply left beside
#       the files, so it works on a tree the patcher died half-way through).
#
#   patch_tree <dist> <stamp> <file to parse-check>...
#       Patches <dist>. If the patcher stops, fails or is killed - at any
#       point - or leaves a file that does not parse, the tree is restored
#       before this returns:
#           0   patched, and every named file parses
#           1   the patcher failed; the tree was restored
#           2   a file did not parse; the tree was restored
#           3   the tree could NOT be restored - nothing may be restarted
#
# $NUMBERS3_PATCHER is the patcher. $NUMBERS3_PATCHER_FOR_PATCHING, when set, is
# used for the patching alone (the test's patcher that dies); the restore is
# always made by the real one.

restore_tree() {
  python3 "$NUMBERS3_PATCHER" "$1" --restore "$2"
}

patch_tree() {
  local dist="$1" stamp="$2" f
  shift 2
  if ! PATCH_STAMP="$stamp" python3 "${NUMBERS3_PATCHER_FOR_PATCHING:-$NUMBERS3_PATCHER}" "$dist"; then
    restore_tree "$dist" "$stamp" || return 3
    return 1
  fi
  for f in "$@"; do
    if ! node --check "$dist/$f"; then
      echo "   $f does not parse after patching" >&2
      restore_tree "$dist" "$stamp" || return 3
      return 2
    fi
  done
  return 0
}
