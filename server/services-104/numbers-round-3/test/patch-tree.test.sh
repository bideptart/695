#!/usr/bin/env bash
# What happens to a tree when the patcher does not finish. Run by
# apply-numbers-round-3.sh on a copy of the live dist/, before anything is
# applied; it never touches the tree it is given.
#
#   bash test/patch-tree.test.sh <a default-api dist directory, unpatched by this round>
#
# It drives numbers-round-3/patch-tree.sh - the very functions the apply
# script patches the live tree with - on a scratch copy, with the real patcher
# made to die (test/dying_patcher.py): killed before a step, killed half-way
# through writing a file, and "succeeding" while leaving a file that does not
# parse. After each, the tree must be what it was before: the same files, the
# same bytes, the same modes and owners. The only thing an apply may leave
# behind is the originals it kept (*.bak-numbers3-<stamp>).
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$HERE")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=../patch-tree.sh
. "$RULES/patch-tree.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -20; }

cp -a "$SOURCE" "$WORK/pristine" && cp -a "$SOURCE" "$WORK/tree" || { echo "could not copy $SOURCE" >&2; exit 1; }

# Every file but the kept originals: its path, mode, owner, group, size and contents.
listing() { (cd "$1" && find . -type f ! -name "*.bak-numbers3-$2" -printf '%p %m %U %G %s ' -exec sha256sum {} \; | awk '{ print $1, $2, $3, $4, $5, $6 }' | sort); }
same_as_pristine() { # <stamp>
  listing "$WORK/pristine" none > "$WORK/pristine.list"
  listing "$WORK/tree" "$1" > "$WORK/tree.list"
  diff "$WORK/pristine.list" "$WORK/tree.list"
}
forget_kept() { find "$WORK/tree" -type f -name "*.bak-numbers3-$1" -delete; }

FILES="$(python3 "$NUMBERS3_PATCHER" "$WORK/tree" --list | sed -n 's/^[a-z]* //p' | tr '\n' ' ')"
[ -n "$FILES" ] || { echo "the patcher could not say which files it touches" >&2; exit 1; }

# How many steps a whole run takes on this tree: originals kept, then files written.
STEPS=$(DIE_AT=0 COUNT_STEPS=1 PATCH_STAMP=count python3 "$HERE/dying_patcher.py" "$WORK/tree" 2>&1 >/dev/null | sed -n 's/^steps //p')
restore_tree "$WORK/tree" count > /dev/null
forget_kept count
if [ -n "$STEPS" ] && [ "$STEPS" -gt 10 ] && same_as_pristine count > /dev/null; then
  ok "a whole run takes $STEPS steps, and --restore of a finished apply gives back the tree it started from, byte for byte"
else
  bad "a finished apply could not be counted or was not restored to what it started from (steps: ${STEPS:-none})" "$(same_as_pristine count)"
  echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"; exit 1
fi
KEEPS=$(find "$WORK/pristine" -type f | wc -l)   # only to say something if the count is absurd
[ "$STEPS" -lt "$KEEPS" ] || bad "a run takes more steps ($STEPS) than the tree has files"

# Where to kill it: the first and a middle original being kept, the last one,
# the first file written (a helper), a patched file in the middle, the last.
HALF=$((STEPS / 2))
N=0
for at in 1 $((HALF / 2)) $((HALF - 2)) $((HALF + 1)) $((HALF + 4)) $((HALF + 9)) $((STEPS - 6)) "$STEPS"; do
  for how in between midway; do
    N=$((N + 1)); stamp="kill$N"
    NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT="$at" DIE_HOW="$how" patch_tree "$WORK/tree" "$stamp" $FILES > "$WORK/out" 2>&1; rc=$?
    difference="$(same_as_pristine "$stamp")"
    if [ "$rc" = 1 ] && [ -z "$difference" ]; then
      ok "killed at step $at of $STEPS ($how): patch_tree says the patcher failed, and the tree is byte for byte what it was"
    else
      bad "killed at step $at of $STEPS ($how): rc=$rc, and the tree is NOT what it was" "$difference"
      cp -a "$WORK/pristine/." "$WORK/tree/" 2>/dev/null
    fi
    forget_kept "$stamp"
  done
done

# The control for the above: the same death, WITHOUT the restore, does leave the
# tree changed - so "byte for byte what it was" is the restore's doing.
( DIE_AT=$((HALF + 9)) DIE_HOW=midway PATCH_STAMP=control python3 "$HERE/dying_patcher.py" "$WORK/tree" > /dev/null 2>&1 ) 2> /dev/null
if [ -n "$(same_as_pristine control)" ]; then
  ok "NEGATIVE CONTROL: the same death with no restore leaves the tree half-patched"
else
  bad "a patcher killed half-way left nothing changed - the kills above prove nothing"
fi
restore_tree "$WORK/tree" control > /dev/null; forget_kept control
[ -z "$(same_as_pristine control)" ] && ok "and --restore, run afterwards by hand, puts that tree back too" || bad "--restore did not put the half-patched tree back" "$(same_as_pristine control)"

# The patcher "succeeds" and a file does not parse: restored, and said.
NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT=3 DIE_HOW=garbage patch_tree "$WORK/tree" parse $FILES > "$WORK/out" 2>&1; rc=$?
difference="$(same_as_pristine parse)"
if [ "$rc" = 2 ] && [ -z "$difference" ] && grep -q 'does not parse after patching' "$WORK/out"; then
  ok "a file that does not parse after patching: patch_tree says so, and the tree is byte for byte what it was"
else
  bad "a file that does not parse: rc=$rc" "$difference"
fi
forget_kept parse

# A patcher that refuses before writing anything (an anchor that is not there) leaves nothing to restore, and nothing changed.
printf '\n/* changed underneath */\n' >> "$WORK/tree/app.js"; cp -a "$WORK/tree/app.js" "$WORK/pristine/app.js"
sed -i 's/morgan/morgan_renamed/g' "$WORK/tree/app.js"; cp -a "$WORK/tree/app.js" "$WORK/pristine/app.js"
patch_tree "$WORK/tree" refuse $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 1 ] && [ -z "$(same_as_pristine refuse)" ] && grep -q 'Nothing was written' "$WORK/out" && [ -z "$(find "$WORK/tree" -name '*numbers3*')" ]; then
  ok "a tree the patch was not cut for is refused before anything is written: no originals kept, nothing changed"
else
  bad "a refused tree: rc=$rc" "$(same_as_pristine refuse; find "$WORK/tree" -name '*numbers3*' | head -5; tail -3 "$WORK/out")"
fi
cp -a "$SOURCE/app.js" "$WORK/tree/app.js"; cp -a "$SOURCE/app.js" "$WORK/pristine/app.js"

# And the ordinary case, last: patched, parsing, then put back by --restore (what the apply script does if default-api does not come back).
patch_tree "$WORK/tree" whole $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -n "$(same_as_pristine whole)" ] && ! python3 "$NUMBERS3_PATCHER" "$WORK/tree" --check | grep -q would; then
  ok "an apply that is not interrupted patches the tree, and a second run finds nothing left to do"
else
  bad "the uninterrupted apply: rc=$rc" "$(tail -5 "$WORK/out")"
fi
restore_tree "$WORK/tree" whole > /dev/null
[ -z "$(same_as_pristine whole)" ] && ok "and --restore gives back the tree it started from, byte for byte, helpers that were new removed" || bad "--restore after a whole apply" "$(same_as_pristine whole)"
forget_kept whole

# --- a tree that carries ANOTHER cut of this same patch -----------------------------------
# Patched by this cut, then the stamp in one file changed to another cut's, and
# in another file removed (a cut from before files were stamped).
cp -a "$WORK/pristine" "$WORK/older" && python3 "$NUMBERS3_PATCHER" "$WORK/older" > /dev/null
sed -i 's|^/\*MCM_NUMBERS_ROUND3_CUT [0-9a-f]*\*/$|/*MCM_NUMBERS_ROUND3_CUT 000000000000*/|' "$WORK/older/controllers/CronController.js"
sed -i '/^\/\*MCM_NUMBERS_ROUND3_CUT [0-9a-f]*\*\/$/d' "$WORK/older/controllers/DID/DidController.js"
cp -a "$WORK/older" "$WORK/older.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$NUMBERS3_PATCHER" "$WORK/older" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 5 ] && ! grep -q 'already patched' "$WORK/out" && grep -q 'ANOTHER cut of this same patch' "$WORK/err" \
     && grep -q 'controllers/CronController.js (000000000000)' "$WORK/err" && grep -q 'controllers/DID/DidController.js (an unstamped cut)' "$WORK/err" \
     && grep -q -- '--restore <stamp>' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/older.before" "$WORK/older" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree carrying another cut of this patch is REFUSED${mode:+ ($mode)} - not passed off as already patched - names the files, says how to put the originals back, and writes nothing"
  else
    bad "a tree carrying another cut${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
# The helpers alone changing is not another cut: they are brought up to date, and the patched files are left.
cp -a "$WORK/pristine" "$WORK/helpers" && python3 "$NUMBERS3_PATCHER" "$WORK/helpers" > /dev/null
echo "/* an older helper */" >> "$WORK/helpers/helpers/numbersRound3Store.js"
python3 "$NUMBERS3_PATCHER" "$WORK/helpers" --check > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'would' "$WORK/out")" = 1 ] && grep -q 'would install: helpers/numbersRound3Store.js' "$WORK/out"; then
  ok "a tree whose patched files are this cut's and whose helper is not: the helper is installed again, nothing else"
else
  bad "an out-of-date helper: rc=$rc" "$(grep would "$WORK/out")"
fi

echo "# tests $((PASS + FAIL))"
echo "# pass $PASS"
echo "# fail $FAIL"
[ "$FAIL" = 0 ]
