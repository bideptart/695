#!/usr/bin/env bash
# What happens to a tree when the number-ageing patcher does not finish, when
# it is put back, and when the tree under it is not what it was. Run by
# apply-number-ageing.sh on a copy, before anything is applied; it never
# touches the tree it is given.
#
#   bash test/patch-tree.test.sh <a default-api dist directory that carries the third round and not this patch>
#
# It drives numbers-round-3/patch-tree.sh - the very functions the apply script
# patches the live tree with, here handed THIS patch's patcher - on a scratch
# copy, with the real patcher made to die (test/dying_patcher.py) at every one
# of its steps: killed before the step, and killed half-way through it. After
# each, the tree must be what it was before: the same files, the same bytes,
# the same modes and owners. The only thing an apply may leave behind is the
# originals it kept (*.bak-ageing-<stamp>).
#
# It also proves that this patch and the others that go on the third round -
# the back office's API in its two rounds (back-office-api/,
# back-office-api-2/) and the plan-id fix (plan-id-fix/) - can be applied in
# any order and come off without disturbing each other.
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$HERE")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PATCHER="$RULES/patch_dist.py"
ROUND3="$RULES/../numbers-round-3/patch_dist.py"
BACK_OFFICE="$RULES/../back-office-api/patch_dist.py"
PLAN_ID="$RULES/../plan-id-fix/patch_dist.py"
# The third round's two functions, which patch a tree with whichever patcher
# this variable names and put it back if that patcher does not finish.
NUMBERS3_PATCHER="$PATCHER"
# shellcheck source=../../numbers-round-3/patch-tree.sh
. "$RULES/../numbers-round-3/patch-tree.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -20; }
finish() { echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"; [ "$FAIL" = 0 ]; }

cp -a "$SOURCE" "$WORK/pristine" && cp -a "$SOURCE" "$WORK/tree" || { echo "could not copy $SOURCE" >&2; exit 1; }

# Every file but the kept originals: its path, mode, owner, group, size and contents.
listing() { (cd "$1" && { find . -type f ! -name "*.bak-ageing-$2" -printf '%p %m %U %G %s\n'; find . -type f ! -name "*.bak-ageing-$2" -exec sha256sum {} +; } | sort); }
same_as() { # <a tree> <stamp>: what differs between it and the working tree
  listing "$1" none > "$WORK/expected.list"
  listing "$WORK/tree" "$2" > "$WORK/tree.list"
  diff "$WORK/expected.list" "$WORK/tree.list"
}
# The tree as it was is listed once: it is never written to.
listing "$WORK/pristine" none > "$WORK/pristine.list"
same_as_pristine() { listing "$WORK/tree" "$1" > "$WORK/tree.list"; diff "$WORK/pristine.list" "$WORK/tree.list"; }
forget_kept() { find "$WORK/tree" -type f -name "*.bak-ageing-$1" -delete; }
leftovers() { find "$WORK/tree" \( -name '*-ageing-*' -o -name '*.tmp-ageing' -o -name '.number-ageing-*' \) ! -name "*.bak-ageing-*" | sort; }
# What a tree IS, whatever was kept beside its files while it was made: every
# file that is not an original some patcher kept or a note some patcher left.
what_it_is() { (cd "$1" && find . -type f ! -name '*.bak-*' ! -name '*.new-*' ! -name '*.sum-*' ! -name '.number-ageing-*' ! -name '.back-office-api-*' ! -name '.back-office-api-2-*' -exec sha256sum {} + | sort -k2); }

FILES="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^[a-z]* //p' | tr '\n' ' ')"
[ -n "$FILES" ] || { echo "the patcher could not say which files it touches" >&2; exit 1; }
# How much there is to write on this tree: the two edited files, the two new
# helpers, and every helper of the third round whose copy on the tree is not
# up to date (KEPT: the ones that are there already, and so are kept first).
python3 "$PATCHER" "$WORK/tree" --check > "$WORK/first.check" 2>&1
WRITES=$(grep -c 'would' "$WORK/first.check")
KEPT="$(sed -n 's/^ *would install: //p' "$WORK/first.check" | grep -v -x -e 'helpers/numberAgeing.js' -e 'helpers/numberAgeingStore.js' | tr '\n' ' ')"
HELPER_KEPT=$(echo $KEPT | wc -w)
if [ "$(grep -c 'would patch' "$WORK/first.check")" != 2 ] || [ "$WRITES" != $((4 + HELPER_KEPT)) ]; then
  echo "the tree given already carries this patch, or part of it: there is nothing to interrupt" >&2; cat "$WORK/first.check" >&2; exit 1
fi

# --- strict arguments: nothing is done on a word it does not know -------------------------
for args in "--nope" "--check --apply" "--restore" "--restore a b" "--restore ../x" "--apply"; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/tree" $args > "$WORK/out" 2>&1; rc=$?
  if [ "$rc" = 2 ] && grep -q 'Nothing was changed' "$WORK/out" && [ -z "$(same_as_pristine none)" ]; then
    ok "an argument it does not know ('$args') is refused, and nothing is changed"
  else
    bad "'$args': rc=$rc" "$(cat "$WORK/out"; same_as_pristine none)"
  fi
done

# --- a tree that does not carry the third round, or carries an earlier cut of it ---------------
cp -a "$WORK/pristine" "$WORK/bare"
sed -i 's/MCM_NUMBERS_ROUND3_V1/MCM_SOMETHING_ELSE/g' "$WORK/bare/controllers/CronController.js"
rm -f "$WORK/bare/helpers/voiceCarrier.js"
cp -a "$WORK/bare" "$WORK/bare.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/bare" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 4 ] && grep -q 'goes on top of the third round' "$WORK/err" && grep -q 'controllers/CronController.js (MCM_NUMBERS_ROUND3_V1)' "$WORK/err" \
     && grep -q 'helpers/voiceCarrier.js (findNumber)' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/bare.before" "$WORK/bare" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree without the third round is REFUSED${mode:+ ($mode)} - it names what is missing and writes nothing"
  else
    bad "a tree without the third round${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
rm -rf "$WORK/bare" "$WORK/bare.before"
# (an earlier cut of the third round: its put-back did not look for a number row inside its own statement)
cp -a "$WORK/pristine" "$WORK/early"
sed -i 's/ AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))//' "$WORK/early/helpers/numbersRound3Store.js"
cp -a "$WORK/early" "$WORK/early.before"
python3 "$PATCHER" "$WORK/early" > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 4 ] && grep -q 'helpers/numbersRound3Store.js (NOT EXISTS' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/early.before" "$WORK/early" > /dev/null; then
  ok "NEGATIVE CONTROL: a tree that carries an EARLIER cut of the third round is refused too, and nothing is written"
else
  bad "a tree carrying an earlier cut of the third round: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
fi
rm -rf "$WORK/early" "$WORK/early.before"

# --- how many steps a whole run takes: originals kept, the note, then files written ---------------
STEPS=$(DIE_AT=0 COUNT_STEPS=1 PATCH_STAMP=count python3 "$HERE/dying_patcher.py" "$WORK/tree" 2>&1 >/dev/null | sed -n 's/^steps //p')
restore_tree "$WORK/tree" count > /dev/null
forget_kept count
# originals kept (the two edited files, and the helper that was there), the note, every file written
WANT_STEPS=$((2 + HELPER_KEPT + 1 + WRITES))
if [ -n "$STEPS" ] && [ "$STEPS" = "$WANT_STEPS" ] && [ -z "$(same_as_pristine count)" ] && [ -z "$(leftovers)" ]; then
  ok "a whole run takes $STEPS steps, and --restore of a finished apply gives back the tree it started from, byte for byte"
else
  bad "a finished apply could not be counted or was not restored to what it started from (steps: ${STEPS:-none}, wanted $WANT_STEPS)" "$(same_as_pristine count; leftovers)"
  finish; exit 1
fi

# --- killed at EVERY step, before it and half-way through it -------------------------------------
N=0; KILLS_OK=1
for at in $(seq 1 "$STEPS"); do
  for how in between midway; do
    N=$((N + 1)); stamp="kill$N"
    # shellcheck disable=SC2086
    NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT="$at" DIE_HOW="$how" patch_tree "$WORK/tree" "$stamp" $FILES > "$WORK/out" 2>&1; rc=$?
    difference="$(same_as_pristine "$stamp"; leftovers)"
    if [ "$rc" != 1 ] || [ -n "$difference" ]; then
      KILLS_OK=0
      bad "killed at step $at of $STEPS ($how): rc=$rc, and the tree is NOT what it was" "$difference"
      rm -rf "$WORK/tree"; cp -a "$WORK/pristine" "$WORK/tree"
    fi
    forget_kept "$stamp"
  done
done
[ $KILLS_OK = 1 ] && ok "killed at each of the $STEPS steps, before it and half-way through it ($N deaths): patch_tree says the patcher failed every time, and the tree is byte for byte what it was"

# The control for the above: the same death, WITHOUT the restore, does leave the
# tree changed - so "byte for byte what it was" is the restore's doing.
{ ( DIE_AT=$((STEPS - 1)) DIE_HOW=midway PATCH_STAMP=control python3 "$HERE/dying_patcher.py" "$WORK/tree" > /dev/null 2>&1 ); } 2> /dev/null
if [ -n "$(same_as_pristine control)" ]; then
  ok "NEGATIVE CONTROL: the same death with no restore leaves the tree half-patched"
else
  bad "a patcher killed half-way left nothing changed - the kills above prove nothing"
fi
restore_tree "$WORK/tree" control > /dev/null; forget_kept control
[ -z "$(same_as_pristine control)" ] && [ -z "$(leftovers)" ] && ok "and --restore, run afterwards by hand, puts that tree back too" || bad "--restore did not put the half-patched tree back" "$(same_as_pristine control; leftovers)"

# --- the patcher "succeeds" and a file does not parse: restored, and said -------------------------
for which in 1 2; do
  # shellcheck disable=SC2086
  NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT=$which DIE_HOW=garbage patch_tree "$WORK/tree" parse$which $FILES > "$WORK/out" 2>&1; rc=$?
  difference="$(same_as_pristine parse$which; leftovers)"
  if [ "$rc" = 2 ] && [ -z "$difference" ] && grep -q 'does not parse after patching' "$WORK/out"; then
    ok "an edited file ($which of 2) that does not parse after patching: patch_tree says so, and the tree is byte for byte what it was"
  else
    bad "a file that does not parse: rc=$rc" "$difference"
  fi
  forget_kept parse$which
done

# --- a tree the patch was not cut for (an anchor that is not there) -------------------------------
cp -a "$WORK/tree/app.js" "$WORK/app.kept"
sed -i 's|yield cronHandle.cleanupDeletedDIDNumbersCron();|yield cronHandle.cleanupDeletedDIDNumbersCron( );|' "$WORK/tree/app.js"
cp -a "$WORK/tree" "$WORK/changed.before"
# shellcheck disable=SC2086
patch_tree "$WORK/tree" refuse $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 1 ] && diff -r "$WORK/changed.before" "$WORK/tree" > /dev/null && grep -q "anchor 'app: the nightly job puts aged numbers back on sale after the release work, whatever became of it' found 0 times" "$WORK/out" && grep -q 'Nothing was written' "$WORK/out"; then
  ok "a tree the patch was not cut for is refused before anything is written: it names the anchor, keeps no originals and changes nothing"
else
  bad "a refused tree: rc=$rc" "$(diff -r "$WORK/changed.before" "$WORK/tree" | head -5; tail -3 "$WORK/out")"
fi
cp -a "$WORK/app.kept" "$WORK/tree/app.js"; rm -rf "$WORK/changed.before"

# --- the ordinary case: patched, parsing, then put back by --restore ------------------------------
# shellcheck disable=SC2086
patch_tree "$WORK/tree" whole $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -n "$(same_as_pristine whole)" ] && ! python3 "$PATCHER" "$WORK/tree" --check | grep -q would && [ -f "$WORK/tree/.number-ageing-whole.json" ]; then
  ok "an apply that is not interrupted patches the tree, notes what it wrote, and a second run finds nothing left to do"
else
  bad "the uninterrupted apply: rc=$rc" "$(tail -5 "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/patched"
# A second apply on a tree that is up to date writes nothing and keeps nothing.
PATCH_STAMP=again python3 "$PATCHER" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(find "$WORK/tree" -name '*again*')" ] && diff -r "$WORK/patched" "$WORK/tree" > /dev/null; then
  ok "a second apply on a tree that is up to date writes nothing and keeps nothing"
else
  bad "a second apply: rc=$rc" "$(find "$WORK/tree" -name '*again*' | head -3)"
fi
# A stamp no apply had: nothing to put back, nothing changed.
restore_tree "$WORK/tree" nosuchstamp > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && grep -q '0 files put back, 0 new files removed' "$WORK/out" && diff -r "$WORK/patched" "$WORK/tree" > /dev/null; then
  ok "--restore with a stamp no apply had puts nothing back and changes nothing"
else
  bad "--restore with an unknown stamp: rc=$rc" "$(cat "$WORK/out")"
fi
# The third round's own patcher on the tree as this patch leaves it: its files
# are up to date - this patch's stamp sits under the third round's and does
# not hide it - and it has nothing to write, its own helper included.
python3 "$ROUND3" "$WORK/tree" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 0 ] && ! grep -q would "$WORK/out" && grep -q 'already patched: controllers/CronController.js' "$WORK/out" && grep -q 'already patched: app.js' "$WORK/out"; then
  ok "the third round's patcher finds the two shared files up to date on a tree that carries this patch, and nothing to do"
else
  bad "the third round's patcher on a tree carrying this patch: rc=$rc" "$(grep would "$WORK/out"; tail -3 "$WORK/err")"
fi
restore_tree "$WORK/tree" whole > "$WORK/out" 2>&1
[ -z "$(same_as_pristine whole)" ] && [ -z "$(leftovers)" ] && grep -q "$((2 + HELPER_KEPT)) files put back, 2 new files removed" "$WORK/out" \
  && ok "and --restore gives back the tree it started from, byte for byte: the edited files (and the helper it brought up to date) put back, the two new files removed" || bad "--restore after a whole apply" "$(same_as_pristine whole; leftovers; cat "$WORK/out")"
forget_kept whole
rm -rf "$WORK/patched"

# --- --restore looks before it puts back: IT DOES NOT DISTURB THE THIRD ROUND -------------------
# (a) The third round was put back, or cut again, UNDER this patch: the two
#     edited files are no longer this patch's - and the third round has
#     written its own helper again. All three are left alone: putting this
#     patch's kept originals over them would bring back the OLD third round.
#     What is this patch's alone - its two helpers - is removed.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" under $FILES > /dev/null 2>&1
for shared in controllers/CronController.js app.js $KEPT; do
  { cat "$WORK/pristine/$shared"; echo "/* the third round, cut again */"; } > "$WORK/tree/$shared"
done
cp -a "$WORK/pristine" "$WORK/expected"
for shared in controllers/CronController.js app.js $KEPT; do cp -a "$WORK/tree/$shared" "$WORK/expected/$shared"; done
restore_tree "$WORK/tree" under > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(same_as "$WORK/expected" under)" ] && [ -z "$(leftovers)" ] && [ "$(grep -c 'left alone:' "$WORK/out")" = $((2 + HELPER_KEPT)) ] && grep -q '0 files put back, 2 new files removed' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file the third round has rewritten since is LEFT ALONE by --restore - this patch's kept copy of the old one is not put over it - and this patch's own two helpers are removed"
else
  bad "--restore over a tree the third round rewrote: rc=$rc" "$(same_as "$WORK/expected" under; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/expected"; cp -a "$WORK/pristine" "$WORK/tree"

# (b) A file that is not what the apply wrote AND still carries this patch:
#     refused, whole - removing the helpers would break the file that calls them.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" touched $FILES > /dev/null 2>&1
echo "/* something else, written on top */" >> "$WORK/tree/controllers/CronController.js"
cp -a "$WORK/tree" "$WORK/touched.before"
restore_tree "$WORK/tree" touched > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/touched.before" "$WORK/tree" > /dev/null && grep -q 'controllers/CronController.js is not what the apply with stamp touched wrote' "$WORK/out" && grep -q 'Nothing was put back' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file changed since the apply that still carries this patch makes --restore REFUSE, whole: nothing is put back and no helper is removed from under it"
else
  bad "--restore over a file changed since: rc=$rc" "$(diff -r "$WORK/touched.before" "$WORK/tree" | head -5; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/touched.before"; cp -a "$WORK/pristine" "$WORK/tree"

# (c) Two applies, the second bringing a helper up to date: they are put back
#     newest first. The older one, asked first, is refused.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" first $FILES > /dev/null 2>&1
mkdir "$WORK/newer" && cp -a "$RULES" "$WORK/newer/number-ageing" && for beside in numbers-round-3 plan-wiring fax-licence fax-settlement; do cp -a "$RULES/../$beside" "$WORK/newer/$beside"; done \
  && echo "/* a later helper */" >> "$WORK/newer/number-ageing/numberAgeingStore.js"
PATCH_STAMP=second python3 "$WORK/newer/number-ageing/patch_dist.py" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'installed\|patched' "$WORK/out")" = 3 ] && grep -q 'installed: helpers/numberAgeingStore.js' "$WORK/out" && [ -f "$WORK/tree/helpers/numberAgeingStore.js.bak-ageing-second" ]; then
  ok "a helper that has changed is installed again by the same cut, its earlier form kept - and the edited files are left as they are"
else
  bad "an apply that brings a helper up to date: rc=$rc" "$(cat "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/two.before"
restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/two.before" "$WORK/tree" > /dev/null && grep -q 'helpers/numberAgeingStore.js is not what the apply with stamp first wrote' "$WORK/out" && grep -q 'put THAT one back first' "$WORK/out"; then
  ok "NEGATIVE CONTROL: putting the OLDER of two applies back first is refused, and says to put the later one back first"
else
  bad "--restore of the older apply first: rc=$rc" "$(cat "$WORK/out")"
fi
restore_tree "$WORK/tree" second > "$WORK/out2" 2>&1; rc2=$?
restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
forget_kept second
if [ "$rc2" = 0 ] && [ "$rc" = 0 ] && [ -z "$(same_as_pristine first)" ] && [ -z "$(leftovers)" ]; then
  ok "newest first, both are put back, and the tree is byte for byte what it started as"
else
  bad "--restore of two applies, newest first: rc=$rc2, $rc" "$(same_as_pristine first; leftovers; cat "$WORK/out2" "$WORK/out")"
fi
forget_kept first; rm -rf "$WORK/two.before" "$WORK/newer"

# --- a tree that carries ANOTHER cut of this same patch -----------------------------------
cp -a "$WORK/pristine" "$WORK/older" && python3 "$PATCHER" "$WORK/older" > /dev/null
sed -i 's|^/\*MCM_NUMBER_AGEING_CUT [0-9a-f]*\*/$|/*MCM_NUMBER_AGEING_CUT 000000000000*/|' "$WORK/older/controllers/CronController.js"
sed -i '/^\/\*MCM_NUMBER_AGEING_CUT [0-9a-f]*\*\/$/d' "$WORK/older/app.js"
cp -a "$WORK/older" "$WORK/older.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/older" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 5 ] && ! grep -q 'already patched' "$WORK/out" && grep -q 'ANOTHER cut of this same patch' "$WORK/err" \
     && grep -q 'controllers/CronController.js (000000000000)' "$WORK/err" && grep -q 'app.js (an unstamped cut)' "$WORK/err" \
     && grep -q -- '--restore <stamp>' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/older.before" "$WORK/older" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree carrying another cut of this patch is REFUSED${mode:+ ($mode)} - not passed off as already patched - names the files, says how to put the originals back, and writes nothing"
  else
    bad "a tree carrying another cut${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
rm -rf "$WORK/older" "$WORK/older.before"

# --- the back office's API, both rounds of it: before this patch, and after it --------------------
# The REAL patchers of those patches: the first round (back-office-api/, marker
# MCM_BACK_OFFICE_API_V1) and the second (back-office-api-2/,
# MCM_BACK_OFFICE_API_V2), which goes on top of the first. Neither touches a
# file of this patch. In whichever order the three go on - the second round
# always after the first - the tree that results must be the same, each
# patcher must find nothing left to do on it, and each must come off without
# disturbing the others. A tree that already carries them is first taken back
# to what it was before them, on a scratch copy, by their own --restore: the
# second round off first, then the first. (Each keeps a note of what it wrote
# in the tree: .back-office-api-<stamp>.json for the first round and
# .back-office-api-2-<stamp>.json for the second - told apart here by what
# follows "api-".)
BACK_OFFICE_2="$RULES/../back-office-api-2/patch_dist.py"
newest_note() { (cd "$1" && ls -1 $2 2> /dev/null | sort | tail -1); }
if [ ! -f "$BACK_OFFICE" ]; then
  bad "the back office's patcher is not in this checkout ($BACK_OFFICE): the orders cannot be proved"
else
  [ -f "$BACK_OFFICE_2" ] && HAVE_V2=1 || HAVE_V2=0
  rm -rf "$WORK/base"; cp -a "$WORK/pristine" "$WORK/base"; BASE_OK=1; : > "$WORK/out"
  if grep -rqs 'MCM_BACK_OFFICE_API_V2' "$WORK/base/controllers/Admin/Admin.js" "$WORK/base/controllers/Admin/CompanyController.js" "$WORK/base/middlewares/AdminMiddleware.js"; then
    note="$(newest_note "$WORK/base" '.back-office-api-2-*.json')"
    stamp="${note#.back-office-api-2-}"; stamp="${stamp%.json}"
    if [ $HAVE_V2 = 0 ] || [ -z "$note" ] || ! python3 "$BACK_OFFICE_2" "$WORK/base" --restore "$stamp" > "$WORK/out" 2>&1 \
       || grep -rqs 'MCM_BACK_OFFICE_API_V2' "$WORK/base/controllers/Admin/Admin.js" "$WORK/base/controllers/Admin/CompanyController.js" "$WORK/base/middlewares/AdminMiddleware.js"; then BASE_OK=0; fi
  fi
  if [ $BASE_OK = 1 ] && grep -q 'MCM_BACK_OFFICE_API_V1' "$WORK/base/routers/Admin/index.js"; then
    note="$(newest_note "$WORK/base" '.back-office-api-[0-9]*.json')"
    stamp="${note#.back-office-api-}"; stamp="${stamp%.json}"
    if [ -z "$note" ] || ! python3 "$BACK_OFFICE" "$WORK/base" --restore "$stamp" > "$WORK/out" 2>&1 || grep -q 'MCM_BACK_OFFICE_API_V1' "$WORK/base/routers/Admin/index.js"; then BASE_OK=0; fi
  fi
  if [ $BASE_OK = 0 ]; then
    bad "the tree carries the back office's API and it could not be taken off a scratch copy, so the orders cannot be proved" "$(tail -3 "$WORK/out")"
  else
    on() { # <tree> <patch: v1 | v2 | age>...   - each put on in turn, with a stamp of its own
      local tree="$1" what; shift
      for what in "$@"; do
        case "$what" in
          v1)  PATCH_STAMP=bo python3 "$BACK_OFFICE" "$tree" ;;
          v2)  [ $HAVE_V2 = 0 ] || PATCH_STAMP=bo2 python3 "$BACK_OFFICE_2" "$tree" ;;
          age) PATCH_STAMP=age python3 "$PATCHER" "$tree" ;;
        esac > "$WORK/on.out" 2>&1 || { cat "$WORK/on.out" >> "$WORK/out"; return 1; }
      done
    }
    for tree in a b c; do cp -a "$WORK/base" "$WORK/$tree"; done
    : > "$WORK/out"
    on "$WORK/a" v1 v2 && cp -a "$WORK/a" "$WORK/a.backoffice" && on "$WORK/a" age; rc_a=$?   # both rounds first, this patch last
    on "$WORK/b" age && cp -a "$WORK/b" "$WORK/b.ageing" && on "$WORK/b" v1 v2; rc_b=$?        # this patch first
    on "$WORK/c" v1 age v2; rc_c=$?                                                           # this patch between the two rounds
    for tree in a b c; do what_it_is "$WORK/$tree" > "$WORK/$tree.is"; done
    QUIET=1
    for tree in a b c; do
      for patcher in "$PATCHER" "$BACK_OFFICE" "$ROUND3" $([ $HAVE_V2 = 1 ] && echo "$BACK_OFFICE_2"); do python3 "$patcher" "$WORK/$tree" --check 2>&1 | grep -qE 'would|STOPPING' && QUIET=0; done
    done
    PARSES=1
    for f in $FILES $(python3 "$BACK_OFFICE" "$WORK/a" --list | sed -n 's/^[a-z]* //p') $([ $HAVE_V2 = 1 ] && python3 "$BACK_OFFICE_2" "$WORK/a" --list | sed -n 's/^[a-z]* //p'); do node --check "$WORK/a/$f" 2> /dev/null || PARSES=0; done
    ROUNDS="$([ $HAVE_V2 = 1 ] && echo 'both rounds of the back office'"'"'s API' || echo 'the back office'"'"'s API (its second round is not in this checkout)')"
    if [ "$rc_a" = 0 ] && [ "$rc_b" = 0 ] && [ "$rc_c" = 0 ] && [ -s "$WORK/a.is" ] && diff "$WORK/a.is" "$WORK/b.is" > /dev/null && diff "$WORK/a.is" "$WORK/c.is" > /dev/null && [ $QUIET = 1 ] && [ $PARSES = 1 ]; then
      ok "$ROUNDS before this patch, after it, or one round on either side of it: the same tree, file for file, every file parses, and no patcher - nor the third round's - finds anything left to do"
    else
      bad "this patch and $ROUNDS in three orders: rc=$rc_a, $rc_b, $rc_c" "$(diff "$WORK/a.is" "$WORK/b.is" | head -4; diff "$WORK/a.is" "$WORK/c.is" | head -4; tail -4 "$WORK/out")"
    fi
    # each comes off alone, and leaves the others exactly as they were
    python3 "$PATCHER" "$WORK/a" --restore age > "$WORK/out" 2>&1; rc=$?
    find "$WORK/a" -type f -name '*.bak-ageing-age' -delete
    if [ "$rc" = 0 ] && diff -r "$WORK/a.backoffice" "$WORK/a" > /dev/null; then
      ok "this patch, put on after the back office's API, comes off by itself and leaves that exactly as it was"
    else
      bad "--restore of this patch over the back office's API: rc=$rc" "$(diff -r "$WORK/a.backoffice" "$WORK/a" | head -5; cat "$WORK/out")"
    fi
    rc=0
    if [ $HAVE_V2 = 1 ]; then python3 "$BACK_OFFICE_2" "$WORK/b" --restore bo2 > "$WORK/out" 2>&1 || rc=1; find "$WORK/b" -type f -name '*.bak-backoffice2-bo2' -delete; fi
    python3 "$BACK_OFFICE" "$WORK/b" --restore bo >> "$WORK/out" 2>&1 || rc=1
    find "$WORK/b" -type f -name '*.bak-backoffice-bo' -delete
    if [ "$rc" = 0 ] && diff -r "$WORK/b.ageing" "$WORK/b" > /dev/null; then
      ok "the back office's API, put on after this patch, comes off by itself - its second round first, then its first - and leaves this patch exactly as it was"
    else
      bad "--restore of the back office's API over this patch: rc=$rc" "$(diff -r "$WORK/b.ageing" "$WORK/b" | head -5; cat "$WORK/out")"
    fi
    python3 "$PATCHER" "$WORK/b" --restore age > "$WORK/out" 2>&1; rc=$?
    find "$WORK/b" -type f -name '*.bak-ageing-age' -delete
    if [ "$rc" = 0 ] && diff -r "$WORK/base" "$WORK/b" > /dev/null; then
      ok "and with all of them taken off, the tree is what it was before any"
    else
      bad "all taken off: rc=$rc" "$(diff -r "$WORK/base" "$WORK/b" | head -5; cat "$WORK/out")"
    fi
    # from between the two rounds: this patch comes off and leaves both rounds as the first tree had them
    python3 "$PATCHER" "$WORK/c" --restore age > "$WORK/out" 2>&1; rc=$?
    what_it_is "$WORK/c" > "$WORK/c.is"; what_it_is "$WORK/a.backoffice" > "$WORK/a.backoffice.is"
    if [ "$rc" = 0 ] && diff "$WORK/a.backoffice.is" "$WORK/c.is" > /dev/null; then
      ok "put on BETWEEN the two rounds of the back office's API, this patch still comes off by itself and leaves both rounds as they are"
    else
      bad "--restore of this patch from between the two rounds: rc=$rc" "$(diff "$WORK/a.backoffice.is" "$WORK/c.is" | head -5; cat "$WORK/out")"
    fi
  fi
  rm -rf "$WORK/a" "$WORK/b" "$WORK/c" "$WORK/a.backoffice" "$WORK/b.ageing" "$WORK/base"
fi

# --- the plan-id fix: before this patch, and after it -------------------------------------------
# (apply-plan-id-fix.sh, marker MCM_PLAN_ID_V1: three files and one helper,
# none a file of this patch.) On a tree that does not carry it, its REAL
# patcher is put on before this patch and after it. On a tree that carries it
# already - it cannot be taken off a tree the third round was put on after it,
# for the two share a file - the tree as given IS "the fix first", and "the
# fix after" is stood in for by a later write to its three files that leaves
# its marker and a last line of its own.
OTHERS="controllers/Admin/CompanyOpsController.js controllers/Admin/CompanyController.js validators/AddonValidator.js"
MISSING=""; for f in $OTHERS; do [ -f "$WORK/pristine/$f" ] || MISSING="$MISSING $f"; done
for f in $OTHERS helpers/planId.js; do case " $FILES " in *" $f "*) MISSING="$MISSING $f(a file of this patch)" ;; esac; done
if [ -n "$MISSING" ] || [ ! -f "$PLAN_ID" ]; then
  bad "the plan-id fix's patcher or its three files are not all there, or one of them is a file of this patch:$MISSING"
elif ! grep -q 'MCM_PLAN_ID_V1' "$WORK/pristine/validators/AddonValidator.js"; then
  cp -a "$WORK/pristine" "$WORK/a" && cp -a "$WORK/pristine" "$WORK/b"
  PATCH_STAMP=pid python3 "$PLAN_ID" "$WORK/a" > "$WORK/out" 2>&1 && cp -a "$WORK/a" "$WORK/a.fix" && PATCH_STAMP=age python3 "$PATCHER" "$WORK/a" >> "$WORK/out" 2>&1; rc_a=$?
  PATCH_STAMP=age python3 "$PATCHER" "$WORK/b" > "$WORK/out2" 2>&1 && PATCH_STAMP=pid python3 "$PLAN_ID" "$WORK/b" >> "$WORK/out2" 2>&1; rc_b=$?
  what_it_is "$WORK/a" > "$WORK/a.is"; what_it_is "$WORK/b" > "$WORK/b.is"
  QUIET=1
  for tree in a b; do for patcher in "$PATCHER" "$PLAN_ID"; do python3 "$patcher" "$WORK/$tree" --check 2>&1 | grep -qE 'would|STOPPING' && QUIET=0; done; done
  if [ "$rc_a" = 0 ] && [ "$rc_b" = 0 ] && [ -s "$WORK/a.is" ] && diff "$WORK/a.is" "$WORK/b.is" > /dev/null && [ $QUIET = 1 ]; then
    ok "the plan-id fix (its real patcher) first and this patch second, or the other way round: the same tree, file for file, and neither patcher finds anything left to do"
  else
    bad "this patch and the plan-id fix in the two orders: rc=$rc_a, $rc_b" "$(diff "$WORK/a.is" "$WORK/b.is" | head -6; tail -3 "$WORK/out" "$WORK/out2")"
  fi
  python3 "$PATCHER" "$WORK/a" --restore age > "$WORK/out" 2>&1; rc=$?
  find "$WORK/a" -type f -name '*.bak-ageing-age' -delete
  if [ "$rc" = 0 ] && diff -r "$WORK/a.fix" "$WORK/a" > /dev/null; then
    ok "and --restore takes this patch off and leaves the plan-id fix exactly as it was"
  else
    bad "--restore on a tree that carries the plan-id fix: rc=$rc" "$(diff -r "$WORK/a.fix" "$WORK/a" | head -5; cat "$WORK/out")"
  fi
  rm -rf "$WORK/a" "$WORK/b" "$WORK/a.fix"
else
  later_fix() { local f; for f in $OTHERS; do echo "/*MCM_PLAN_ID_V1 written again, after number ageing*/" >> "$1/$f"; done; }
  # the fix first (the tree as it is), then this patch
  python3 "$PATCHER" "$WORK/pristine" --check > "$WORK/with.check" 2>&1; rc_check=$?
  cp -a "$WORK/pristine" "$WORK/fixed"
  PATCH_STAMP=onfix python3 "$PATCHER" "$WORK/fixed" > "$WORK/out" 2>&1; rc=$?
  UNTOUCHED=1; for f in $OTHERS helpers/planId.js; do cmp -s "$WORK/fixed/$f" "$WORK/pristine/$f" || UNTOUCHED=0; done
  python3 "$PLAN_ID" "$WORK/fixed" --check > "$WORK/pid.check" 2>&1; rc_pid=$?
  if [ "$rc_check" = 0 ] && [ "$rc" = 0 ] && [ "$(grep -c 'would' "$WORK/with.check")" = "$WRITES" ] && [ $UNTOUCHED = 1 ] && [ "$rc_pid" = 0 ] && ! grep -qE 'would|STOPPING' "$WORK/pid.check" \
     && ! python3 "$PATCHER" "$WORK/fixed" --check | grep -q would; then
    ok "with the plan-id fix on the tree FIRST (as the tree given is) this patch writes its $WRITES files, leaves the fix's four as they were, and the fix's own patcher still finds nothing to do"
  else
    bad "this patch on a tree that carries the plan-id fix: rc=$rc_check, $rc, $rc_pid" "$(cat "$WORK/pid.check" | tail -3; tail -3 "$WORK/out")"
  fi
  python3 "$PATCHER" "$WORK/fixed" --restore onfix > "$WORK/out" 2>&1; rc=$?
  find "$WORK/fixed" -type f -name '*.bak-ageing-onfix' -delete
  if [ "$rc" = 0 ] && diff -r "$WORK/pristine" "$WORK/fixed" > /dev/null; then
    ok "and --restore takes this patch off and leaves the plan-id fix exactly as it was"
  else
    bad "--restore on a tree that carries the plan-id fix: rc=$rc" "$(diff -r "$WORK/pristine" "$WORK/fixed" | head -5; cat "$WORK/out")"
  fi
  # this patch first, then the fix's files written again: this patch is still up to date, and still comes off alone
  cp -a "$WORK/pristine" "$WORK/expected" && later_fix "$WORK/expected"
  PATCH_STAMP=before python3 "$PATCHER" "$WORK/fixed" > /dev/null 2>&1 && later_fix "$WORK/fixed"
  python3 "$PATCHER" "$WORK/fixed" --check > "$WORK/out" 2>&1; rc_check=$?
  python3 "$PATCHER" "$WORK/fixed" --restore before > "$WORK/out2" 2>&1; rc=$?
  find "$WORK/fixed" -type f -name '*.bak-ageing-before' -delete
  if [ "$rc_check" = 0 ] && ! grep -q would "$WORK/out" && [ "$(grep -c 'already patched' "$WORK/out")" = 2 ] && [ "$rc" = 0 ] && diff -r "$WORK/expected" "$WORK/fixed" > /dev/null; then
    ok "with the plan-id fix's files written again AFTER this patch, this patch is still up to date - and comes off by itself, leaving them"
  else
    bad "the plan-id fix after this patch: rc=$rc_check, $rc" "$(cat "$WORK/out" "$WORK/out2" | tail -6; diff -r "$WORK/expected" "$WORK/fixed" | head -5)"
  fi
  rm -rf "$WORK/fixed" "$WORK/expected"
fi

finish
