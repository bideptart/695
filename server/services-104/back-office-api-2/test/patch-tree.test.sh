#!/usr/bin/env bash
# What happens to a tree when the second back-office patcher does not finish,
# when it is put back, and when the tree under it is not what it was. Run by
# apply-back-office-api-2.sh on a copy, before anything is applied; it never
# touches the tree it is given.
#
#   bash test/patch-tree.test.sh <a default-api dist directory that carries the first back-office patch and not this one>
#
# It drives numbers-round-3/patch-tree.sh - the very functions the apply script
# patches the live tree with, here handed THIS patch's patcher - on a scratch
# copy, with the real patcher made to die (test/dying_patcher.py) at every one
# of its steps: killed before the step, and killed half-way through it. After
# each, the tree must be what it was before - WHICH IS THE TREE AS THE FIRST
# PATCH LEFT IT: the same files, the same bytes, the same modes and owners. The
# only thing an apply may leave behind is the originals it kept
# (*.bak-backoffice2-<stamp>).
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$HERE")"
SERVICES="$(dirname "$RULES")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PATCHER="$RULES/patch_dist.py"
FIRST="$SERVICES/back-office-api/patch_dist.py"
# The third round's two functions, which patch a tree with whichever patcher
# this variable names and put it back if that patcher does not finish.
NUMBERS3_PATCHER="$PATCHER"
# shellcheck source=../../numbers-round-3/patch-tree.sh
. "$SERVICES/numbers-round-3/patch-tree.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -20; }
finish() { echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"; [ "$FAIL" = 0 ]; }

cp -a "$SOURCE" "$WORK/pristine" && cp -a "$SOURCE" "$WORK/tree" || { echo "could not copy $SOURCE" >&2; exit 1; }

# Every file but the kept originals: its path, mode, owner, group and size, and its contents.
listing() { (cd "$1" && { find . -type f ! -name "*.bak-backoffice2-$2" -printf '%p %m %U %G %s\n'; find . -type f ! -name "*.bak-backoffice2-$2" -exec sha256sum {} +; } | sort); }
same_as() { # <a tree> <stamp>: what differs between it and the working tree
  listing "$1" none > "$WORK/expected.list"
  listing "$WORK/tree" "$2" > "$WORK/tree.list"
  diff "$WORK/expected.list" "$WORK/tree.list"
}
# The tree as it was is listed once: it is never written to.
listing "$WORK/pristine" none > "$WORK/pristine.list"
same_as_pristine() { listing "$WORK/tree" "$1" > "$WORK/tree.list"; diff "$WORK/pristine.list" "$WORK/tree.list"; }
forget_kept() { find "$WORK/tree" -type f -name "*.bak-backoffice2-$1" -delete; }
leftovers() { find "$WORK/tree" \( -name '*backoffice2*' -o -name '.back-office-api-2-*' \) ! -name "*.bak-backoffice2-*" | sort; }

FILES="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^[a-z]* //p' | tr '\n' ' ')"
EDITED="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^patched //p' | tr '\n' ' ')"
[ -n "$FILES" ] && [ "$(echo $EDITED | wc -w)" = 3 ] && [ "$(echo $FILES | wc -w)" = 7 ] || { echo "the patcher could not say which files it touches" >&2; exit 1; }
# How many of the four helpers this tree still has in the first patch's earlier
# form: four on a tree the first patch was applied to before this round, none
# on one where the first patch's own script has already brought them up to date.
HELPERS_OLD=$(python3 "$PATCHER" "$WORK/tree" --check 2> /dev/null | grep -c 'would install')
WRITES=$((3 + HELPERS_OLD))

# --- strict arguments: nothing is done on a word it does not know -------------------------
for args in "--nope" "--check --apply" "--restore" "--restore a b" "--restore ../x"; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/tree" $args > "$WORK/out" 2>&1; rc=$?
  if [ "$rc" = 2 ] && grep -q 'Nothing was changed' "$WORK/out" && [ -z "$(same_as_pristine none)" ]; then
    ok "an argument it does not know ('$args') is refused, and nothing is changed"
  else
    bad "'$args': rc=$rc" "$(cat "$WORK/out"; same_as_pristine none)"
  fi
done

# --- a tree that does not carry the first back-office patch -----------------------------------
cp -a "$WORK/pristine" "$WORK/bare"
sed -i 's/MCM_BACK_OFFICE_API_V1/MCM_SOMETHING_ELSE/g' "$WORK/bare/routers/Admin/index.js"
rm -f "$WORK/bare/helpers/backOfficeStore.js"
cp -a "$WORK/bare" "$WORK/bare.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/bare" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 4 ] && grep -q 'goes on top of the back-office API patch (MCM_BACK_OFFICE_API_V1)' "$WORK/err" && grep -q 'routers/Admin/index.js (MCM_BACK_OFFICE_API_V1)' "$WORK/err" \
     && grep -q 'helpers/backOfficeStore.js (MCM_BACK_OFFICE_API_V1)' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/bare.before" "$WORK/bare" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree without the first back-office patch is REFUSED${mode:+ ($mode)} - it names what is missing and writes nothing"
  else
    bad "a tree without the first patch${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
rm -rf "$WORK/bare" "$WORK/bare.before"

# --- how many steps a whole run takes: originals kept, the note, then files written ---------------
STEPS=$(DIE_AT=0 COUNT_STEPS=1 PATCH_STAMP=count python3 "$HERE/dying_patcher.py" "$WORK/tree" 2>&1 >/dev/null | sed -n 's/^steps //p')
restore_tree "$WORK/tree" count > /dev/null
forget_kept count
if [ -n "$STEPS" ] && [ "$STEPS" = $((2 * WRITES + 1)) ] && [ -z "$(same_as_pristine count)" ] && [ -z "$(leftovers)" ]; then
  ok "a whole run takes $STEPS steps ($WRITES originals kept, the note, $WRITES files written), and --restore of a finished apply gives back the tree as the first patch left it, byte for byte"
else
  bad "a finished apply could not be counted or was not restored to what it started from (steps: ${STEPS:-none})" "$(same_as_pristine count; leftovers)"
  finish; exit 1
fi

# --- killed at EVERY step, before it and half-way through it -------------------------------------
N=0; KILLS_OK=1
for at in $(seq 1 "$STEPS"); do
  for how in between midway; do
    N=$((N + 1)); stamp="kill$N"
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
[ $KILLS_OK = 1 ] && ok "killed at each of the $STEPS steps, before it and half-way through it ($N deaths): patch_tree says the patcher failed every time, and the tree is byte for byte what the first patch left"

# The control for the above: the same death, WITHOUT the restore, does leave the
# tree changed - so "byte for byte what it was" is the restore's doing.
{ ( DIE_AT=$((STEPS - 2)) DIE_HOW=midway PATCH_STAMP=control python3 "$HERE/dying_patcher.py" "$WORK/tree" > /dev/null 2>&1 ); } 2> /dev/null
if [ -n "$(same_as_pristine control)" ]; then
  ok "NEGATIVE CONTROL: the same death with no restore leaves the tree half-patched"
else
  bad "a patcher killed half-way left nothing changed - the kills above prove nothing"
fi
restore_tree "$WORK/tree" control > /dev/null; forget_kept control
[ -z "$(same_as_pristine control)" ] && [ -z "$(leftovers)" ] && ok "and --restore, run afterwards by hand, puts that tree back too" || bad "--restore did not put the half-patched tree back" "$(same_as_pristine control; leftovers)"

# --- the patcher "succeeds" and a file does not parse: restored, and said -------------------------
for which in 1 2 3; do
  NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT=$which DIE_HOW=garbage patch_tree "$WORK/tree" "parse$which" $FILES > "$WORK/out" 2>&1; rc=$?
  difference="$(same_as_pristine "parse$which"; leftovers)"
  if [ "$rc" = 2 ] && [ -z "$difference" ] && grep -q 'does not parse after patching' "$WORK/out"; then
    ok "edited file $which of 3 does not parse after patching (the guard, the sign-in, the company record - each in turn): patch_tree says so, and the tree is byte for byte what it was"
  else
    bad "a file that does not parse ($which): rc=$rc" "$difference"
  fi
  forget_kept "parse$which"
done

# --- a tree the patch was not cut for (an anchor that is not there) -------------------------------
cp -a "$WORK/tree/controllers/Admin/Admin.js" "$WORK/admin.kept"
sed -i 's|                        auth: model.dataValues,|                        auth: model.get(),|' "$WORK/tree/controllers/Admin/Admin.js"
cp -a "$WORK/tree" "$WORK/changed.before"
patch_tree "$WORK/tree" refuse $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 1 ] && diff -r "$WORK/changed.before" "$WORK/tree" > /dev/null && grep -q "anchor 'admin sign-in: the answer' found 0 times" "$WORK/out" && grep -q 'Nothing was written' "$WORK/out"; then
  ok "a tree the patch was not cut for is refused before anything is written: it names the anchor, keeps no originals and changes nothing"
else
  bad "a refused tree: rc=$rc" "$(diff -r "$WORK/changed.before" "$WORK/tree" | head -5; tail -3 "$WORK/out")"
fi
cp -a "$WORK/admin.kept" "$WORK/tree/controllers/Admin/Admin.js"; rm -rf "$WORK/changed.before"

# --- the ordinary case: patched, parsing, then put back by --restore ------------------------------
patch_tree "$WORK/tree" whole $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -n "$(same_as_pristine whole)" ] && ! python3 "$PATCHER" "$WORK/tree" --check | grep -q would && [ -f "$WORK/tree/.back-office-api-2-whole.json" ]; then
  ok "an apply that is not interrupted patches the tree, notes what it wrote, and a second run finds nothing left to do"
else
  bad "the uninterrupted apply: rc=$rc" "$(tail -5 "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/patched"

# --- every other patcher on the tree that carries this patch --------------------------------------
# Each must find its own files up to date: this patch's stamp sits under theirs
# and does not hide it, and the four helpers are the first patch's one source.
python3 "$FIRST" "$WORK/tree" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 0 ] && ! grep -q would "$WORK/out" && [ "$(grep -c 'already patched' "$WORK/out")" = 5 ]; then
  ok "the FIRST back-office patcher finds its five files up to date and the helpers the ones it would install: nothing to do"
else
  bad "the first patcher on a tree carrying this patch: rc=$rc" "$(grep would "$WORK/out"; tail -3 "$WORK/err")"
fi
# The third round's patcher: none of its edits to make, and of its helpers it
# says exactly what it said of the tree before this patch. (One of them may be
# a commit behind, waiting for the number-ageing script: that is not this
# patch's doing, and this patch does not change it.)
python3 "$SERVICES/numbers-round-3/patch_dist.py" "$WORK/pristine" --check > "$WORK/round3.before" 2>&1
python3 "$SERVICES/numbers-round-3/patch_dist.py" "$WORK/tree" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 0 ] && ! grep -q 'would patch' "$WORK/out" && diff "$WORK/round3.before" "$WORK/out" > /dev/null; then
  ok "the third round's patcher finds none of its edits to make on it, and says of it word for word what it said before this patch$(grep -q 'would install' "$WORK/out" && echo " ($(grep -c 'would install' "$WORK/out") helper of its own still a commit behind, as it was)")"
else
  bad "the third round's patcher on a tree carrying this patch: rc=$rc" "$(diff "$WORK/round3.before" "$WORK/out" | head -5; tail -3 "$WORK/err")"
fi
if grep -q 'MCM_PLAN_ID_V1' "$WORK/pristine/controllers/Admin/CompanyController.js"; then
  python3 "$SERVICES/plan-id-fix/patch_dist.py" "$WORK/tree" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 0 ] && ! grep -q would "$WORK/out" && grep -q 'already patched: controllers/Admin/CompanyController.js' "$WORK/out"; then
    ok "the plan-id fix's patcher finds the file it shares with this patch (the company controller) up to date, and nothing to do"
  else
    bad "the plan-id fix's patcher on a tree carrying this patch: rc=$rc" "$(grep would "$WORK/out"; tail -3 "$WORK/err")"
  fi
else
  ok "the plan-id fix is not on this tree: this patch went on without it (its anchors are on lines that fix does not write)"
fi

# --- the first patch cannot be put back from under this one ------------------------------------
# Its note and its kept originals are on a tree it was applied to with a stamp.
FIRST_NOTE="$(cd "$WORK/pristine" && ls .back-office-api-[0-9]*.json 2> /dev/null | sort | tail -1)"
if [ -n "$FIRST_NOTE" ]; then
  FIRST_STAMP="${FIRST_NOTE#.back-office-api-}"; FIRST_STAMP="${FIRST_STAMP%.json}"
  python3 "$FIRST" "$WORK/tree" --restore "$FIRST_STAMP" > "$WORK/out" 2>&1; rc=$?
  if [ "$rc" = 6 ] && diff -r "$WORK/patched" "$WORK/tree" > /dev/null && grep -q 'Nothing was put back' "$WORK/out"; then
    ok "NEGATIVE CONTROL: putting the FIRST patch back while this one is on is REFUSED by the first patch's own patcher (stamp $FIRST_STAMP) - nothing is put back: this patch comes off first"
  else
    bad "the first patch's --restore under this patch: rc=$rc" "$(diff -r "$WORK/patched" "$WORK/tree" | head -5; cat "$WORK/out")"
    rm -rf "$WORK/tree"; cp -a "$WORK/patched" "$WORK/tree"
  fi
else
  ok "this tree carries no note of the first patch's apply (it was patched without a stamp): there is nothing to try to put back from under this patch"
fi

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
restore_tree "$WORK/tree" whole > "$WORK/out" 2>&1
[ -z "$(same_as_pristine whole)" ] && [ -z "$(leftovers)" ] && grep -q "$WRITES files put back, 0 new files removed" "$WORK/out" \
  && ok "and --restore gives back the tree as the first patch left it, byte for byte: the three edited files and the $HELPERS_OLD helpers it had brought up to date, put back" || bad "--restore after a whole apply" "$(same_as_pristine whole; leftovers; cat "$WORK/out")"
forget_kept whole
# ... after which the first patch's own patcher finds ITS tree again - less the helpers, which have one source and are newer there.
python3 "$FIRST" "$WORK/tree" --check > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'already patched' "$WORK/out")" = 5 ] && ! grep -q 'would patch' "$WORK/out"; then
  ok "after the put-back the first patch's five edits are as it wrote them"
else
  bad "the first patcher after this patch was put back: rc=$rc" "$(cat "$WORK/out")"
fi

# --- the helpers by the first patch's own script, then this patch ---------------------------------
# On a new host the first patch's script installs the four helpers as they are
# now; this patch then has only its three edits to write - and the tree is the
# same tree, file for file, as the one this patch brought up to date itself.
cp -a "$WORK/pristine" "$WORK/byfirst" && python3 "$FIRST" "$WORK/byfirst" > "$WORK/out" 2>&1; rc1=$?
python3 "$PATCHER" "$WORK/byfirst" --check > "$WORK/check" 2>&1
python3 "$PATCHER" "$WORK/byfirst" > "$WORK/out2" 2>&1; rc2=$?
SAME=1; for f in $FILES; do cmp -s "$WORK/byfirst/$f" "$WORK/patched/$f" || SAME=0; done
if [ "$rc1" = 0 ] && [ "$rc2" = 0 ] && [ "$(grep -c 'installed' "$WORK/out")" = "$HELPERS_OLD" ] && [ "$(grep -c 'would patch' "$WORK/check")" = 3 ] && ! grep -q 'would install' "$WORK/check" && [ $SAME = 1 ]; then
  ok "when the first patch's own patcher has brought the four helpers up to date, this patch writes its three edits and nothing else - and the seven files are the same either way"
else
  bad "the helpers by the first patch, then this one: rc=$rc1, $rc2" "$(cat "$WORK/out" "$WORK/check" | tail -8)"
fi
rm -rf "$WORK/byfirst"

# --- --restore looks before it puts back -----------------------------------------------------
# (a) A patch UNDER this one was put back, or cut again: the file they share is
#     no longer this patch's. It is left alone - putting this patch's kept copy
#     over it would bring back the OLD file - and the rest is put back.
patch_tree "$WORK/tree" under $FILES > /dev/null 2>&1
{ cat "$WORK/pristine/controllers/Admin/CompanyController.js"; echo "/* the plan-id fix, cut again */"; } > "$WORK/tree/controllers/Admin/CompanyController.js"
cp -a "$WORK/pristine" "$WORK/expected"; cp -a "$WORK/tree/controllers/Admin/CompanyController.js" "$WORK/expected/controllers/Admin/CompanyController.js"
restore_tree "$WORK/tree" under > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(same_as "$WORK/expected" under)" ] && [ -z "$(leftovers)" ] && [ "$(grep -c 'left alone:' "$WORK/out")" = 1 ] && grep -q "$((WRITES - 1)) files put back, 0 new files removed" "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file another patch has rewritten since is LEFT ALONE by --restore - this patch's kept copy of the old one is not put over it - and the rest is put back"
else
  bad "--restore over a tree another patch rewrote: rc=$rc" "$(same_as "$WORK/expected" under; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/expected"; cp -a "$WORK/pristine" "$WORK/tree"

# (b) A file that is not what the apply wrote AND still carries this patch: refused, whole.
patch_tree "$WORK/tree" touched $FILES > /dev/null 2>&1
echo "/* something else, written on top */" >> "$WORK/tree/middlewares/AdminMiddleware.js"
cp -a "$WORK/tree" "$WORK/touched.before"
restore_tree "$WORK/tree" touched > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/touched.before" "$WORK/tree" > /dev/null && grep -q 'middlewares/AdminMiddleware.js is not what the apply with stamp touched wrote' "$WORK/out" && grep -q 'Nothing was put back' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file changed since the apply that still carries this patch makes --restore REFUSE, whole: nothing is put back"
else
  bad "--restore over a file changed since: rc=$rc" "$(diff -r "$WORK/touched.before" "$WORK/tree" | head -5; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/touched.before"; cp -a "$WORK/pristine" "$WORK/tree"

# (c) Two applies, the second bringing a helper up to date: newest first.
patch_tree "$WORK/tree" first $FILES > /dev/null 2>&1
mkdir "$WORK/newer" && cp -a "$SERVICES/back-office-api" "$WORK/newer/back-office-api" && cp -a "$RULES" "$WORK/newer/back-office-api-2" && echo "/* a later helper */" >> "$WORK/newer/back-office-api/backOfficeStore.js"
PATCH_STAMP=second python3 "$WORK/newer/back-office-api-2/patch_dist.py" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'installed\|patched' "$WORK/out")" = 4 ] && grep -q 'installed: helpers/backOfficeStore.js' "$WORK/out" && [ -f "$WORK/tree/helpers/backOfficeStore.js.bak-backoffice2-second" ]; then
  ok "a helper that has changed is installed again by the same cut, its earlier form kept - and the edited files are left as they are"
else
  bad "an apply that brings a helper up to date: rc=$rc" "$(cat "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/two.before"
restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
if [ "$HELPERS_OLD" -gt 0 ]; then
  # the first apply wrote that helper too: what is there now is not what it wrote
  if [ "$rc" = 6 ] && diff -r "$WORK/two.before" "$WORK/tree" > /dev/null && grep -q 'helpers/backOfficeStore.js is not what the apply with stamp first wrote' "$WORK/out" && grep -q 'put THAT one back first' "$WORK/out"; then
    ok "NEGATIVE CONTROL: putting the OLDER of two applies back first is refused, and says to put the later one back first"
  else
    bad "--restore of the older apply first: rc=$rc" "$(cat "$WORK/out")"
  fi
else
  # the first apply wrote only the three edits (the helpers were up to date
  # already): the two applies wrote different files, and each comes off alone
  if [ "$rc" = 0 ] && grep -q '3 files put back, 0 new files removed' "$WORK/out" && cmp -s "$WORK/two.before/helpers/backOfficeStore.js" "$WORK/tree/helpers/backOfficeStore.js"; then
    ok "two applies that wrote different files (three edits; then one helper): the older comes off by itself and leaves the later one's helper where it is"
  else
    bad "--restore of the older of two applies that wrote different files: rc=$rc" "$(cat "$WORK/out")"
  fi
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
sed -i 's|^/\*MCM_BACK_OFFICE_API_2_CUT [0-9a-f]*\*/$|/*MCM_BACK_OFFICE_API_2_CUT 000000000000*/|' "$WORK/older/controllers/Admin/Admin.js"
sed -i '/^\/\*MCM_BACK_OFFICE_API_2_CUT [0-9a-f]*\*\/$/d' "$WORK/older/middlewares/AdminMiddleware.js"
cp -a "$WORK/older" "$WORK/older.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/older" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 5 ] && ! grep -q 'already patched' "$WORK/out" && grep -q 'ANOTHER cut of this same patch' "$WORK/err" \
     && grep -q 'controllers/Admin/Admin.js (000000000000)' "$WORK/err" && grep -q 'middlewares/AdminMiddleware.js (an unstamped cut)' "$WORK/err" \
     && grep -q -- '--restore <stamp>' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/older.before" "$WORK/older" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree carrying another cut of this patch is REFUSED${mode:+ ($mode)} - not passed off as already patched - names the files, says how to put the originals back, and writes nothing"
  else
    bad "a tree carrying another cut${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done

finish
