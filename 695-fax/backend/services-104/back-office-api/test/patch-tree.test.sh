#!/usr/bin/env bash
# What happens to a tree when the back-office patcher does not finish, when it
# is put back, and when the tree under it is not what it was. Run by
# apply-back-office-api.sh on a copy, before anything is applied; it never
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
# originals it kept (*.bak-backoffice-<stamp>).
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$HERE")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PATCHER="$RULES/patch_dist.py"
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
listing() { (cd "$1" && { find . -type f ! -name "*.bak-backoffice-$2" -printf '%p %m %U %G %s\n'; find . -type f ! -name "*.bak-backoffice-$2" -exec sha256sum {} +; } | sort); }
same_as() { # <a tree> <stamp>: what differs between it and the working tree
  listing "$1" none > "$WORK/expected.list"
  listing "$WORK/tree" "$2" > "$WORK/tree.list"
  diff "$WORK/expected.list" "$WORK/tree.list"
}
# The tree as it was is listed once: it is never written to.
listing "$WORK/pristine" none > "$WORK/pristine.list"
same_as_pristine() { listing "$WORK/tree" "$1" > "$WORK/tree.list"; diff "$WORK/pristine.list" "$WORK/tree.list"; }
forget_kept() { find "$WORK/tree" -type f -name "*.bak-backoffice-$1" -delete; }
leftovers() { find "$WORK/tree" \( -name '*backoffice*' -o -name '.back-office-api-*' \) ! -name "*.bak-backoffice-*" | sort; }

FILES="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^[a-z]* //p' | tr '\n' ' ')"
[ -n "$FILES" ] || { echo "the patcher could not say which files it touches" >&2; exit 1; }

# --- strict arguments: nothing is done on a word it does not know -------------------------
for args in "--nope" "--check --apply" "--restore" "--restore a b" "--restore ../x" "--restore"; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/tree" $args > "$WORK/out" 2>&1; rc=$?
  if [ "$rc" = 2 ] && grep -q 'Nothing was changed' "$WORK/out" && [ -z "$(same_as_pristine none)" ]; then
    ok "an argument it does not know ('$args') is refused, and nothing is changed"
  else
    bad "'$args': rc=$rc" "$(cat "$WORK/out"; same_as_pristine none)"
  fi
done

# --- a tree that does not carry the third round ------------------------------------------------
cp -a "$WORK/pristine" "$WORK/bare"
sed -i 's/MCM_NUMBERS_ROUND3_V1/MCM_SOMETHING_ELSE/g' "$WORK/bare/controllers/PlanController.js"
rm -f "$WORK/bare/helpers/planWiringStore.js"
cp -a "$WORK/bare" "$WORK/bare.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/bare" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 4 ] && grep -q 'goes on top of the third round' "$WORK/err" && grep -q 'controllers/PlanController.js (MCM_NUMBERS_ROUND3_V1)' "$WORK/err" \
     && grep -q 'helpers/planWiringStore.js (plansWithAddons)' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/bare.before" "$WORK/bare" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree without the third round is REFUSED${mode:+ ($mode)} - it names what is missing and writes nothing"
  else
    bad "a tree without the third round${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done

# --- how many steps a whole run takes: originals kept, the note, then files written ---------------
STEPS=$(DIE_AT=0 COUNT_STEPS=1 PATCH_STAMP=count python3 "$HERE/dying_patcher.py" "$WORK/tree" 2>&1 >/dev/null | sed -n 's/^steps //p')
restore_tree "$WORK/tree" count > /dev/null
forget_kept count
if [ -n "$STEPS" ] && [ "$STEPS" -ge 12 ] && [ -z "$(same_as_pristine count)" ] && [ -z "$(leftovers)" ]; then
  ok "a whole run takes $STEPS steps, and --restore of a finished apply gives back the tree it started from, byte for byte"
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
[ $KILLS_OK = 1 ] && ok "killed at each of the $STEPS steps, before it and half-way through it ($N deaths): patch_tree says the patcher failed every time, and the tree is byte for byte what it was"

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
NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT=3 DIE_HOW=garbage patch_tree "$WORK/tree" parse $FILES > "$WORK/out" 2>&1; rc=$?
difference="$(same_as_pristine parse; leftovers)"
if [ "$rc" = 2 ] && [ -z "$difference" ] && grep -q 'does not parse after patching' "$WORK/out"; then
  ok "a file that does not parse after patching: patch_tree says so, and the tree is byte for byte what it was"
else
  bad "a file that does not parse: rc=$rc" "$difference"
fi
forget_kept parse

# --- a tree the patch was not cut for (an anchor that is not there) -------------------------------
cp -a "$WORK/tree/routers/Admin/index.js" "$WORK/index.kept"
sed -i 's|adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default);|adminRoute.use("/company-ops", companyOpsRoute_1.default);|' "$WORK/tree/routers/Admin/index.js"
cp -a "$WORK/tree" "$WORK/changed.before"
patch_tree "$WORK/tree" refuse $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 1 ] && diff -r "$WORK/changed.before" "$WORK/tree" > /dev/null && grep -q "anchor 'back-office index: the two routers are mounted' found 0 times" "$WORK/out" && grep -q 'Nothing was written' "$WORK/out"; then
  ok "a tree the patch was not cut for is refused before anything is written: it names the anchor, keeps no originals and changes nothing"
else
  bad "a refused tree: rc=$rc" "$(diff -r "$WORK/changed.before" "$WORK/tree" | head -5; tail -3 "$WORK/out")"
fi
cp -a "$WORK/index.kept" "$WORK/tree/routers/Admin/index.js"; rm -rf "$WORK/changed.before"

# --- the ordinary case: patched, parsing, then put back by --restore ------------------------------
patch_tree "$WORK/tree" whole $FILES > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -n "$(same_as_pristine whole)" ] && ! python3 "$PATCHER" "$WORK/tree" --check | grep -q would && [ -f "$WORK/tree/.back-office-api-whole.json" ]; then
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
restore_tree "$WORK/tree" whole > "$WORK/out" 2>&1
[ -z "$(same_as_pristine whole)" ] && [ -z "$(leftovers)" ] && grep -q '5 files put back, 5 new files removed' "$WORK/out" \
  && ok "and --restore gives back the tree it started from, byte for byte: the five edited files put back, the five new files removed" || bad "--restore after a whole apply" "$(same_as_pristine whole; leftovers; cat "$WORK/out")"
forget_kept whole

# --- --restore looks before it puts back -----------------------------------------------------
# (a) The third round was put back, or cut again, UNDER this patch: the two
#     shared files are no longer this patch's. They are left alone - putting
#     this patch's kept originals over them would bring back the OLD third
#     round - and everything else of this patch is put back.
patch_tree "$WORK/tree" under $FILES > /dev/null 2>&1
for shared in controllers/PlanController.js controllers/Admin/PlansController.js; do
  { cat "$WORK/pristine/$shared"; echo "/* the third round, cut again */"; } > "$WORK/tree/$shared"
done
cp -a "$WORK/pristine" "$WORK/expected"
for shared in controllers/PlanController.js controllers/Admin/PlansController.js; do cp -a "$WORK/tree/$shared" "$WORK/expected/$shared"; done
restore_tree "$WORK/tree" under > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(same_as "$WORK/expected" under)" ] && [ -z "$(leftovers)" ] && [ "$(grep -c 'left alone:' "$WORK/out")" = 2 ] && grep -q '3 files put back, 5 new files removed' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a shared file the third round has rewritten since is LEFT ALONE by --restore - this patch's kept copy of the old one is not put over it - and the rest is put back"
else
  bad "--restore over a tree the third round rewrote: rc=$rc" "$(same_as "$WORK/expected" under; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/expected"; cp -a "$WORK/pristine" "$WORK/tree"

# (b) A file that is not what the apply wrote AND still carries this patch:
#     refused, whole - removing the helpers would break the file that calls them.
patch_tree "$WORK/tree" touched $FILES > /dev/null 2>&1
echo "/* something else, written on top */" >> "$WORK/tree/controllers/Admin/AdminAddonController.js"
cp -a "$WORK/tree" "$WORK/touched.before"
restore_tree "$WORK/tree" touched > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/touched.before" "$WORK/tree" > /dev/null && grep -q 'controllers/Admin/AdminAddonController.js is not what the apply with stamp touched wrote' "$WORK/out" && grep -q 'Nothing was put back' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file changed since the apply that still carries this patch makes --restore REFUSE, whole: nothing is put back and no helper is removed from under it"
else
  bad "--restore over a file changed since: rc=$rc" "$(diff -r "$WORK/touched.before" "$WORK/tree" | head -5; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/touched.before"; cp -a "$WORK/pristine" "$WORK/tree"

# (c) Two applies, the second bringing a helper up to date: they are put back
#     newest first. The older one, asked first, is refused.
patch_tree "$WORK/tree" first $FILES > /dev/null 2>&1
cp -a "$RULES" "$WORK/newer" && echo "/* a later helper */" >> "$WORK/newer/backOfficeStore.js"
PATCH_STAMP=second python3 "$WORK/newer/patch_dist.py" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'installed\|patched' "$WORK/out")" = 6 ] && grep -q 'installed: helpers/backOfficeStore.js' "$WORK/out" && [ -f "$WORK/tree/helpers/backOfficeStore.js.bak-backoffice-second" ]; then
  ok "a helper that has changed is installed again by the same cut, its earlier form kept - and the edited files are left as they are"
else
  bad "an apply that brings a helper up to date: rc=$rc" "$(cat "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/two.before"
restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/two.before" "$WORK/tree" > /dev/null && grep -q 'helpers/backOfficeStore.js is not what the apply with stamp first wrote' "$WORK/out" && grep -q 'put THAT one back first' "$WORK/out"; then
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
sed -i 's|^/\*MCM_BACK_OFFICE_API_CUT [0-9a-f]*\*/$|/*MCM_BACK_OFFICE_API_CUT 000000000000*/|' "$WORK/older/controllers/PlanController.js"
sed -i '/^\/\*MCM_BACK_OFFICE_API_CUT [0-9a-f]*\*\/$/d' "$WORK/older/routers/Admin/index.js"
cp -a "$WORK/older" "$WORK/older.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/older" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 5 ] && ! grep -q 'already patched' "$WORK/out" && grep -q 'ANOTHER cut of this same patch' "$WORK/err" \
     && grep -q 'controllers/PlanController.js (000000000000)' "$WORK/err" && grep -q 'routers/Admin/index.js (an unstamped cut)' "$WORK/err" \
     && grep -q -- '--restore <stamp>' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/older.before" "$WORK/older" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree carrying another cut of this patch is REFUSED${mode:+ ($mode)} - not passed off as already patched - names the files, says how to put the originals back, and writes nothing"
  else
    bad "a tree carrying another cut${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done

# --- the third round's own patcher on a tree that carries this patch ----------------------------
# It must find its files up to date - this patch's stamp sits under the third
# round's, and does not hide it.
cp -a "$WORK/pristine" "$WORK/both" && python3 "$PATCHER" "$WORK/both" > /dev/null
# Of its helpers it must say exactly what it said of the tree before this
# patch: one of them may be a commit behind, waiting for the number-ageing
# script - not this patch's doing, and not changed by it.
python3 "$RULES/../numbers-round-3/patch_dist.py" "$WORK/pristine" --check > "$WORK/round3.before" 2>&1
python3 "$RULES/../numbers-round-3/patch_dist.py" "$WORK/both" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 0 ] && ! grep -q 'would patch' "$WORK/out" && diff "$WORK/round3.before" "$WORK/out" > /dev/null && grep -q 'already patched: controllers/PlanController.js' "$WORK/out" && grep -q 'already patched: controllers/Admin/PlansController.js' "$WORK/out"; then
  ok "the third round's patcher finds the two shared files up to date on a tree that carries this patch, none of its edits to make, and says of it word for word what it said before"
else
  bad "the third round's patcher on a tree carrying this patch: rc=$rc" "$(diff "$WORK/round3.before" "$WORK/out" | head -5; tail -3 "$WORK/err")"
fi

# --- another patch in files this one does not touch: before it, and after it -------------------
# A separate fix (apply-plan-id-fix.sh, marker MCM_PLAN_ID_V1) rewrites the id
# checks in three files. None is a file of this patch, so this patch must go on
# the same whether that fix is there or not, and each must come off without
# disturbing the other. The fix is stood in for here by an edit of its three
# files that leaves its marker and a last line of its own.
OTHERS="controllers/Admin/CompanyOpsController.js controllers/Admin/CompanyController.js validators/AddonValidator.js"
other_fix() { # <tree>
  local f
  for f in $OTHERS; do
    sed -i 's/\.uuid()/.pattern(\/^[A-Za-z0-9_-]{1,64}$\/) \/*MCM_PLAN_ID_V1*\//g' "$1/$f"
    echo "/*MCM_PLAN_ID_CUT 0123456789ab*/" >> "$1/$f"
  done
}
MISSING=""; for f in $OTHERS; do [ -f "$WORK/pristine/$f" ] || MISSING="$MISSING $f"; done
for f in $OTHERS; do case " $FILES " in *" $f "*) MISSING="$MISSING $f(a file of this patch)" ;; esac; done
if [ -n "$MISSING" ]; then
  bad "the three files of the plan-id fix are not all there, or one of them is a file of this patch:$MISSING"
else
  python3 "$PATCHER" "$WORK/pristine" --check > "$WORK/without.check" 2>&1
  # the fix first, then this patch
  cp -a "$WORK/pristine" "$WORK/fixed" && other_fix "$WORK/fixed" && cp -a "$WORK/fixed" "$WORK/fixed.before"
  python3 "$PATCHER" "$WORK/fixed" --check > "$WORK/with.check" 2>&1; rc_check=$?
  PATCH_STAMP=onfix python3 "$PATCHER" "$WORK/fixed" > "$WORK/out" 2>&1; rc=$?
  PARSES=1; for f in $FILES $OTHERS; do node --check "$WORK/fixed/$f" 2> /dev/null || PARSES=0; done
  UNTOUCHED=1; for f in $OTHERS; do cmp -s "$WORK/fixed/$f" "$WORK/fixed.before/$f" || UNTOUCHED=0; done
  if [ "$rc_check" = 0 ] && [ "$rc" = 0 ] && diff "$WORK/without.check" "$WORK/with.check" > /dev/null && [ "$(grep -c 'would' "$WORK/with.check")" = 10 ] \
     && [ $PARSES = 1 ] && [ $UNTOUCHED = 1 ] && grep -q 'MCM_PLAN_ID_V1' "$WORK/fixed/validators/AddonValidator.js" && ! python3 "$PATCHER" "$WORK/fixed" --check | grep -q would; then
    ok "with the plan-id fix on the tree FIRST this patch finds the same ten files to write as without it, writes them, and leaves the fix's three files as they were"
  else
    bad "this patch on a tree that carries the plan-id fix: rc=$rc_check, $rc" "$(diff "$WORK/without.check" "$WORK/with.check"; tail -3 "$WORK/out")"
  fi
  python3 "$PATCHER" "$WORK/fixed" --restore onfix > "$WORK/out" 2>&1; rc=$?
  find "$WORK/fixed" -type f -name '*.bak-backoffice-onfix' -delete
  if [ "$rc" = 0 ] && diff -r "$WORK/fixed.before" "$WORK/fixed" > /dev/null; then
    ok "and --restore takes this patch off and leaves the plan-id fix exactly as it was"
  else
    bad "--restore on a tree that carries the plan-id fix: rc=$rc" "$(diff -r "$WORK/fixed.before" "$WORK/fixed" | head -5; cat "$WORK/out")"
  fi
  # this patch first, then the fix: this patch is still up to date, and still comes off alone
  cp -a "$WORK/pristine" "$WORK/later" && PATCH_STAMP=before python3 "$PATCHER" "$WORK/later" > /dev/null 2>&1 && other_fix "$WORK/later"
  python3 "$PATCHER" "$WORK/later" --check > "$WORK/out" 2>&1; rc_check=$?
  python3 "$PATCHER" "$WORK/later" --restore before > "$WORK/out2" 2>&1; rc=$?
  find "$WORK/later" -type f -name '*.bak-backoffice-before' -delete
  if [ "$rc_check" = 0 ] && ! grep -q would "$WORK/out" && [ "$(grep -c 'already patched' "$WORK/out")" = 5 ] && [ "$rc" = 0 ] && diff -r "$WORK/fixed.before" "$WORK/later" > /dev/null; then
    ok "with the plan-id fix put on AFTER this patch, this patch is still up to date - and comes off by itself, leaving the fix"
  else
    bad "the plan-id fix after this patch: rc=$rc_check, $rc" "$(cat "$WORK/out" "$WORK/out2" | tail -6; diff -r "$WORK/fixed.before" "$WORK/later" | head -5)"
  fi
fi

finish
