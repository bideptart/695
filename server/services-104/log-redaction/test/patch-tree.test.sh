#!/usr/bin/env bash
# What happens to a tree when the log-redaction patcher does not finish, when
# it is put back, and when the tree under it is not what it was. Run by
# apply-log-redaction.sh on a copy, before anything is applied; it never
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
# originals it kept (*.bak-logredaction-<stamp>).
#
# It also proves that this patch and the others that go on the third round -
# number ageing (number-ageing/), the back office's API in its two rounds
# (back-office-api/, back-office-api-2/) and the plan-id fix (plan-id-fix/) -
# can be applied in any order and come off without disturbing each other.
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$HERE")"
SERVICES="$(dirname "$RULES")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PATCHER="$RULES/patch_dist.py"
ROUND3="$SERVICES/numbers-round-3/patch_dist.py"
AGEING="$SERVICES/number-ageing/patch_dist.py"
BACK_OFFICE="$SERVICES/back-office-api/patch_dist.py"
BACK_OFFICE_2="$SERVICES/back-office-api-2/patch_dist.py"
PLAN_ID="$SERVICES/plan-id-fix/patch_dist.py"
# The third round's two functions, which patch a tree with whichever patcher
# this variable names and put it back if that patcher does not finish.
NUMBERS3_PATCHER="$PATCHER"
# shellcheck source=../../numbers-round-3/patch-tree.sh
. "$SERVICES/numbers-round-3/patch-tree.sh"
# ...with this patch's restore_tree in place of that file's: a stamp under which
# nothing was ever kept is, for the script, "nothing to put back" (restore-tree.sh).
# shellcheck source=../restore-tree.sh
. "$RULES/restore-tree.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -20; }
finish() { echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"; [ "$FAIL" = 0 ]; }

# The tree's own log files are not part of what a patch is: a copy of a live
# tree brings some along, and they are left out of every comparison.
cp -a "$SOURCE" "$WORK/pristine" && rm -rf "$WORK/pristine/logs" && cp -a "$WORK/pristine" "$WORK/tree" || { echo "could not copy $SOURCE" >&2; exit 1; }

# Every file but the kept originals: its path, mode, owner, group, size and contents.
listing() { (cd "$1" && { find . -type f ! -name "*.bak-logredaction-$2" -printf '%p %m %U %G %s\n'; find . -type f ! -name "*.bak-logredaction-$2" -exec sha256sum {} + ; } | sort); }
same_as() { # <a tree> <stamp>: what differs between it and the working tree
  listing "$1" none > "$WORK/expected.list"
  listing "$WORK/tree" "$2" > "$WORK/tree.list"
  diff "$WORK/expected.list" "$WORK/tree.list"
}
listing "$WORK/pristine" none > "$WORK/pristine.list"
same_as_pristine() { listing "$WORK/tree" "$1" > "$WORK/tree.list"; diff "$WORK/pristine.list" "$WORK/tree.list"; }
forget_kept() { find "$WORK/tree" -type f -name "*.bak-logredaction-$1" -delete; }
leftovers() { find "$WORK/tree" \( -name '*-logredaction-*' -o -name '*.tmp-logredaction' -o -name '.log-redaction-*' \) ! -name "*.bak-logredaction-*" | sort; }
# What a tree IS, whatever was kept beside its files while it was made.
what_it_is() { (cd "$1" && find . -type f ! -name '*.bak-*' ! -name '*.new-*' ! -name '*.sum-*' ! -name '.number-ageing-*' ! -name '.log-redaction-*' ! -name '.back-office-api-*' -exec sha256sum {} + | sort -k2); }

FILES="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^[a-z]* //p' | tr '\n' ' ')"
EDITED="$(python3 "$PATCHER" "$WORK/tree" --list | sed -n 's/^patched //p' | tr '\n' ' ')"
[ -n "$FILES" ] && [ -n "$EDITED" ] || { echo "the patcher could not say which files it touches" >&2; exit 1; }
N_EDITED=$(echo $EDITED | wc -w)
# How much there is to write on this tree: the edited files, and every helper
# of the third round whose copy on the tree is not this checkout's (KEPT).
python3 "$PATCHER" "$WORK/tree" --check > "$WORK/first.check" 2>&1
WRITES=$(grep -c 'would' "$WORK/first.check")
KEPT="$(sed -n 's/^ *would install: //p' "$WORK/first.check" | tr '\n' ' ')"
N_KEPT=$(echo $KEPT | wc -w)
if [ "$(grep -c 'would patch' "$WORK/first.check")" != "$N_EDITED" ] || [ "$WRITES" != $((N_EDITED + N_KEPT)) ]; then
  echo "the tree given already carries this patch, or part of it: there is nothing to interrupt" >&2; cat "$WORK/first.check" >&2; exit 1
fi
PARSE="$FILES"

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

# --- a tree that does not carry the third round ------------------------------------------------
cp -a "$WORK/pristine" "$WORK/bare"
sed -i 's/MCM_NUMBERS_ROUND3_V1/MCM_SOMETHING_ELSE/g' "$WORK/bare/controllers/AuthController.js"
sed -i 's/redactedFormat/someOtherFormat/g' "$WORK/bare/helpers/responseHelper.js"
cp -a "$WORK/bare" "$WORK/bare.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/bare" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 4 ] && grep -q 'goes on top of the third round' "$WORK/err" && grep -q 'controllers/AuthController.js (MCM_NUMBERS_ROUND3_V1)' "$WORK/err" \
     && grep -q 'helpers/responseHelper.js (redactedFormat' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/bare.before" "$WORK/bare" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree without the third round is REFUSED${mode:+ ($mode)} - it names what is missing and writes nothing"
  else
    bad "a tree without the third round${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
rm -rf "$WORK/bare" "$WORK/bare.before"

# --- how many steps a whole run takes: originals kept, the note, then files written ---------------
STEPS=$(DIE_AT=0 COUNT_STEPS=1 PATCH_STAMP=count python3 "$HERE/dying_patcher.py" "$WORK/tree" 2>&1 >/dev/null | sed -n 's/^steps //p')
restore_tree "$WORK/tree" count > /dev/null
forget_kept count
WANT_STEPS=$((WRITES + 1 + WRITES))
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
    NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT="$at" DIE_HOW="$how" patch_tree "$WORK/tree" "$stamp" $PARSE > "$WORK/out" 2>&1; rc=$?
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

{ ( DIE_AT=$((STEPS - 1)) DIE_HOW=midway PATCH_STAMP=control python3 "$HERE/dying_patcher.py" "$WORK/tree" > /dev/null 2>&1 ); } 2> /dev/null
if [ -n "$(same_as_pristine control)" ]; then
  ok "NEGATIVE CONTROL: the same death with no restore leaves the tree half-patched"
else
  bad "a patcher killed half-way left nothing changed - the kills above prove nothing"
fi
restore_tree "$WORK/tree" control > /dev/null; forget_kept control
[ -z "$(same_as_pristine control)" ] && [ -z "$(leftovers)" ] && ok "and --restore, run afterwards by hand, puts that tree back too" || bad "--restore did not put the half-patched tree back" "$(same_as_pristine control; leftovers)"

# --- the patcher "succeeds" and a file does not parse: restored, and said -------------------------
for which in $(seq 1 "$N_EDITED"); do
  # shellcheck disable=SC2086
  NUMBERS3_PATCHER_FOR_PATCHING="$HERE/dying_patcher.py" DIE_AT=$which DIE_HOW=garbage patch_tree "$WORK/tree" parse$which $PARSE > "$WORK/out" 2>&1; rc=$?
  difference="$(same_as_pristine parse$which; leftovers)"
  if [ "$rc" = 2 ] && [ -z "$difference" ] && grep -q 'does not parse after patching' "$WORK/out"; then
    ok "an edited file ($which of $N_EDITED) that does not parse after patching: patch_tree says so, and the tree is byte for byte what it was"
  else
    bad "a file that does not parse: rc=$rc" "$difference"
  fi
  forget_kept parse$which
done

# --- a tree the patch was not cut for (an anchor that is not there, or there once too few) --------
cp -a "$WORK/tree/controllers/AuthController.js" "$WORK/auth.kept"
python3 - "$WORK/tree/controllers/AuthController.js" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
at = s.index("console.warn(`[MASTER_OTP] bypass used email=${normalizedEmail}")
open(p, "w").write(s[:at] + s[at:].replace("bypass used email=${normalizedEmail}", "bypass used  email=${normalizedEmail}", 1))
PY
cp -a "$WORK/tree" "$WORK/changed.before"
# shellcheck disable=SC2086
patch_tree "$WORK/tree" refuse $PARSE > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 1 ] && diff -r "$WORK/changed.before" "$WORK/tree" > /dev/null && grep -q "anchor 'sign-in: the line written when the support code is used' found 1 times, wanted exactly 2" "$WORK/out" && grep -q 'Nothing was written' "$WORK/out"; then
  ok "a tree the patch was not cut for - one of the two places is not as it was - is refused before anything is written: it names the anchor and changes nothing"
else
  bad "a refused tree: rc=$rc" "$(diff -r "$WORK/changed.before" "$WORK/tree" | head -5; tail -3 "$WORK/out")"
fi
cp -a "$WORK/auth.kept" "$WORK/tree/controllers/AuthController.js"; rm -rf "$WORK/changed.before"

# --- the ordinary case: patched, parsing, then put back by --restore ------------------------------
# shellcheck disable=SC2086
patch_tree "$WORK/tree" whole $PARSE > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -n "$(same_as_pristine whole)" ] && ! python3 "$PATCHER" "$WORK/tree" --check | grep -q would && [ -f "$WORK/tree/.log-redaction-whole.json" ]; then
  ok "an apply that is not interrupted patches the tree, notes what it wrote, and a second run finds nothing left to do"
else
  bad "the uninterrupted apply: rc=$rc" "$(tail -5 "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/patched"
PATCH_STAMP=again python3 "$PATCHER" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(find "$WORK/tree" -name '*again*')" ] && diff -r "$WORK/patched" "$WORK/tree" > /dev/null; then
  ok "a second apply on a tree that is up to date writes nothing and keeps nothing"
else
  bad "a second apply: rc=$rc" "$(find "$WORK/tree" -name '*again*' | head -3)"
fi
python3 "$PATCHER" "$WORK/tree" --restore nosuchstamp > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 7 ] && grep -q 'STOPPING: nothing on this tree was left by an apply with stamp nosuchstamp' "$WORK/out" && grep -q 'Nothing was put back' "$WORK/out" && ! grep -q 'restored:' "$WORK/out" && diff -r "$WORK/patched" "$WORK/tree" > /dev/null; then
  ok "NEGATIVE CONTROL: --restore with a stamp no apply ever had is an ERROR (exit 7): it does not say 'restored', and changes nothing"
else
  bad "--restore with an unknown stamp: rc=$rc" "$(cat "$WORK/out")"
fi
restore_tree "$WORK/tree" nosuchstamp > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && grep -q 'the patcher had not begun' "$WORK/out" && diff -r "$WORK/patched" "$WORK/tree" > /dev/null; then
  ok "...and for the script, which asks about a stamp it made itself after a patcher that did not finish, that answer is 'nothing to put back'"
else
  bad "restore_tree with a stamp under which nothing was kept: rc=$rc" "$(cat "$WORK/out")"
fi
# The third round's own patcher on the tree as this patch leaves it: its files
# are up to date, and so is every one of its helpers - it has nothing to write.
python3 "$ROUND3" "$WORK/tree" --check > "$WORK/out" 2> "$WORK/err"; rc=$?
if [ "$rc" = 0 ] && ! grep -q would "$WORK/out" && grep -q 'already patched: controllers/AuthController.js' "$WORK/out"; then
  ok "the third round's patcher finds its file up to date on a tree that carries this patch, and nothing to do - not a helper to install"
else
  bad "the third round's patcher on a tree carrying this patch: rc=$rc" "$(grep would "$WORK/out"; tail -3 "$WORK/err")"
fi
restore_tree "$WORK/tree" whole > "$WORK/out" 2>&1
[ -z "$(same_as_pristine whole)" ] && [ -z "$(leftovers)" ] && grep -q "$WRITES files put back, 0 new files removed" "$WORK/out" \
  && ok "and --restore gives back the tree it started from, byte for byte: the edited files and the helpers it brought up to date put back" || bad "--restore after a whole apply" "$(same_as_pristine whole; leftovers; cat "$WORK/out")"
forget_kept whole
rm -rf "$WORK/patched"

# --- --restore looks before it puts back: IT DOES NOT DISTURB WHAT ANOTHER PATCH WROTE ----------
# (a) Every file this patch wrote has been written by something else since -
#     the third round cut again, a helper brought up to date once more. None
#     carries this patch any more: all are left alone.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" under $PARSE > /dev/null 2>&1
for shared in $EDITED $KEPT; do
  { cat "$WORK/pristine/$shared"; echo "/* written again by another patch */"; } > "$WORK/tree/$shared"
done
cp -a "$WORK/pristine" "$WORK/expected"
for shared in $EDITED $KEPT; do cp -a "$WORK/tree/$shared" "$WORK/expected/$shared"; done
restore_tree "$WORK/tree" under > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ -z "$(same_as "$WORK/expected" under)" ] && [ -z "$(leftovers)" ] && [ "$(grep -c 'left alone:' "$WORK/out")" = "$WRITES" ] && grep -q '0 files put back, 0 new files removed' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file another patch has written since is LEFT ALONE by --restore - this patch's kept copy of the old one is not put over it"
else
  bad "--restore over a tree another patch rewrote: rc=$rc" "$(same_as "$WORK/expected" under; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/expected"; cp -a "$WORK/pristine" "$WORK/tree"

# (b) A file that is not what the apply wrote AND still carries this patch: refused, whole.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" touched $PARSE > /dev/null 2>&1
echo "/* something else, written on top */" >> "$WORK/tree/controllers/AuthController.js"
cp -a "$WORK/tree" "$WORK/touched.before"
restore_tree "$WORK/tree" touched > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 6 ] && diff -r "$WORK/touched.before" "$WORK/tree" > /dev/null && grep -q 'controllers/AuthController.js is not what the apply with stamp touched wrote' "$WORK/out" && grep -q 'Nothing was put back' "$WORK/out"; then
  ok "NEGATIVE CONTROL: a file changed since the apply that still carries this patch makes --restore REFUSE, whole: nothing is put back"
else
  bad "--restore over a file changed since: rc=$rc" "$(diff -r "$WORK/touched.before" "$WORK/tree" | head -5; cat "$WORK/out")"
fi
rm -rf "$WORK/tree" "$WORK/touched.before"; cp -a "$WORK/pristine" "$WORK/tree"

# (c) Two applies, the second bringing a helper up to date again: they are put
#     back newest first. The older one, asked first, is refused.
# shellcheck disable=SC2086
patch_tree "$WORK/tree" first $PARSE > /dev/null 2>&1
mkdir "$WORK/newer" && for beside in log-redaction numbers-round-3 plan-wiring fax-licence fax-settlement; do cp -a "$SERVICES/$beside" "$WORK/newer/$beside"; done \
  && echo "/* a later helper */" >> "$WORK/newer/fax-settlement/requestLogRedaction.js"
PATCH_STAMP=second python3 "$WORK/newer/log-redaction/patch_dist.py" "$WORK/tree" > "$WORK/out" 2>&1; rc=$?
if [ "$rc" = 0 ] && [ "$(grep -c 'installed\|patched' "$WORK/out")" = $((N_EDITED + 1)) ] && grep -q 'installed: helpers/requestLogRedaction.js' "$WORK/out" && [ -f "$WORK/tree/helpers/requestLogRedaction.js.bak-logredaction-second" ]; then
  ok "a helper that has changed is installed again by the same cut, its earlier form kept - and the edited files are left as they are"
else
  bad "an apply that brings a helper up to date: rc=$rc" "$(cat "$WORK/out")"
fi
cp -a "$WORK/tree" "$WORK/two.before"
if case " $KEPT " in *" helpers/requestLogRedaction.js "*) true ;; *) false ;; esac; then
  # The first apply wrote that helper too: the second wrote over what the first wrote.
  restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
  if [ "$rc" = 6 ] && diff -r "$WORK/two.before" "$WORK/tree" > /dev/null && grep -q 'helpers/requestLogRedaction.js is not what the apply with stamp first wrote' "$WORK/out" && grep -q 'put THAT one back first' "$WORK/out"; then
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
else
  # The helper was this checkout's already when the first apply went on (number
  # ageing had brought it): the first wrote the edited files, the second the
  # helper - different files. Either comes off first, and takes only its own.
  restore_tree "$WORK/tree" first > "$WORK/out" 2>&1; rc=$?
  GOOD=1
  for f in $EDITED; do cmp -s "$WORK/tree/$f" "$WORK/pristine/$f" || GOOD=0; done
  cmp -s "$WORK/tree/helpers/requestLogRedaction.js" "$WORK/two.before/helpers/requestLogRedaction.js" || GOOD=0
  if [ "$rc" = 0 ] && [ $GOOD = 1 ] && [ -f "$WORK/tree/.log-redaction-second.json" ]; then
    ok "two applies that wrote different files (the helper was already brought when the first went on): the older comes off first, takes its edits with it and leaves the later one's helper alone"
  else
    bad "--restore of the older apply first, the two having written different files: rc=$rc" "$(cat "$WORK/out")"
  fi
  restore_tree "$WORK/tree" second > "$WORK/out2" 2>&1; rc2=$?
  forget_kept second
  if [ "$rc2" = 0 ] && [ -z "$(same_as_pristine first)" ] && [ -z "$(leftovers)" ]; then
    ok "and with the later one off too, the tree is byte for byte what it started as"
  else
    bad "--restore of the later apply after the older: rc=$rc2" "$(same_as_pristine first; leftovers; cat "$WORK/out2")"
  fi
fi
forget_kept first; rm -rf "$WORK/two.before" "$WORK/newer"

# --- a tree that carries ANOTHER cut of this same patch -----------------------------------
cp -a "$WORK/pristine" "$WORK/older" && python3 "$PATCHER" "$WORK/older" > /dev/null
sed -i 's|^/\*MCM_LOG_REDACTION_CUT [0-9a-f]*\*/$|/*MCM_LOG_REDACTION_CUT 000000000000*/|' "$WORK/older/controllers/AuthController.js"
sed -i '/^\/\*MCM_LOG_REDACTION_CUT [0-9a-f]*\*\/$/d' "$WORK/older/services/MasterOtpSettingService.js"
cp -a "$WORK/older" "$WORK/older.before"
for mode in --check ""; do
  # shellcheck disable=SC2086
  python3 "$PATCHER" "$WORK/older" $mode > "$WORK/out" 2> "$WORK/err"; rc=$?
  if [ "$rc" = 5 ] && grep -q 'ANOTHER cut of this same patch' "$WORK/err" && grep -q 'controllers/AuthController.js (000000000000)' "$WORK/err" && grep -q 'services/MasterOtpSettingService.js (an unstamped cut)' "$WORK/err" \
     && grep -q -- '--restore <stamp>' "$WORK/err" && grep -q 'Nothing was written' "$WORK/err" && diff -r "$WORK/older.before" "$WORK/older" > /dev/null; then
    ok "NEGATIVE CONTROL: a tree carrying another cut of this patch is REFUSED${mode:+ ($mode)} - names the files, says how to put the originals back, and writes nothing"
  else
    bad "a tree carrying another cut${mode:+ ($mode)}: rc=$rc" "$(cat "$WORK/out" "$WORK/err" | tail -5)"
  fi
done
rm -rf "$WORK/older" "$WORK/older.before"

# --- the other patches that go on the third round: before this one, and after it ------------------
# Their REAL patchers. Number ageing brings the third round's helpers up to
# date as this patch does, so the two share those files; the back office's two
# rounds and the plan-id fix share none with it. A tree that already carries
# one of them is first taken back to what it was before (their own --restore,
# on a scratch copy, the last put on taken off first) where that can be done.
newest_note() { (cd "$1" && ls -1 $2 2> /dev/null | sort | tail -1); }
stamp_of_note() { local note="$1"; note="${note%.json}"; echo "${note##*-}" | grep -q . && echo "$note" | sed -E "s/^$2//"; }
rm -rf "$WORK/base"; cp -a "$WORK/pristine" "$WORK/base"; BASE_NOTE=""
if grep -qs 'MCM_NUMBER_AGEING_V1' "$WORK/base/app.js"; then
  note="$(newest_note "$WORK/base" '.number-ageing-*.json')"; stamp="${note#.number-ageing-}"; stamp="${stamp%.json}"
  { [ -n "$note" ] && python3 "$AGEING" "$WORK/base" --restore "$stamp" > "$WORK/out" 2>&1 && ! grep -qs 'MCM_NUMBER_AGEING_V1' "$WORK/base/app.js"; } || BASE_NOTE="number ageing could not be taken off a scratch copy"
fi
if [ -z "$BASE_NOTE" ] && grep -rqs 'MCM_BACK_OFFICE_API_V2' "$WORK/base/controllers/Admin/Admin.js" "$WORK/base/middlewares/AdminMiddleware.js"; then
  note="$(newest_note "$WORK/base" '.back-office-api-2-*.json')"; stamp="${note#.back-office-api-2-}"; stamp="${stamp%.json}"
  { [ -n "$note" ] && [ -f "$BACK_OFFICE_2" ] && python3 "$BACK_OFFICE_2" "$WORK/base" --restore "$stamp" > "$WORK/out" 2>&1 && ! grep -rqs 'MCM_BACK_OFFICE_API_V2' "$WORK/base/controllers/Admin/Admin.js" "$WORK/base/middlewares/AdminMiddleware.js"; } || BASE_NOTE="the second round of the back office's API could not be taken off a scratch copy"
fi
if [ -z "$BASE_NOTE" ] && grep -qs 'MCM_BACK_OFFICE_API_V1' "$WORK/base/routers/Admin/index.js"; then
  note="$(newest_note "$WORK/base" '.back-office-api-[0-9]*.json')"; stamp="${note#.back-office-api-}"; stamp="${stamp%.json}"
  { [ -n "$note" ] && python3 "$BACK_OFFICE" "$WORK/base" --restore "$stamp" > "$WORK/out" 2>&1 && ! grep -qs 'MCM_BACK_OFFICE_API_V1' "$WORK/base/routers/Admin/index.js"; } || BASE_NOTE="the back office's API could not be taken off a scratch copy"
fi
if [ -n "$BASE_NOTE" ]; then
  bad "$BASE_NOTE, so the orders cannot be proved" "$(tail -3 "$WORK/out")"
else
  on() { # <tree> <patch: v1 | v2 | age | log>...   - each put on in turn, with a stamp of its own
    local tree="$1" what; shift
    for what in "$@"; do
      case "$what" in
        v1)  PATCH_STAMP=bo python3 "$BACK_OFFICE" "$tree" ;;
        v2)  [ ! -f "$BACK_OFFICE_2" ] || PATCH_STAMP=bo2 python3 "$BACK_OFFICE_2" "$tree" ;;
        age) [ ! -f "$AGEING" ] || PATCH_STAMP=age python3 "$AGEING" "$tree" ;;
        log) PATCH_STAMP=log python3 "$PATCHER" "$tree" ;;
      esac > "$WORK/on.out" 2>&1 || { cat "$WORK/on.out" >> "$WORK/out"; return 1; }
    done
  }
  : > "$WORK/out"; RC_ALL=0
  ORDERS="log_age_v1_v2 age_log_v1_v2 age_v1_v2_log v1_log_v2_age v1_v2_age_log v1_age_log_v2"
  for order in $ORDERS; do
    cp -a "$WORK/base" "$WORK/o.$order"
    # shellcheck disable=SC2046
    on "$WORK/o.$order" $(echo "$order" | tr '_' ' ') || RC_ALL=1
    what_it_is "$WORK/o.$order" > "$WORK/o.$order.is"
  done
  SAME=1; QUIET=1; PARSES=1
  first="log_age_v1_v2"
  for order in $ORDERS; do
    diff "$WORK/o.$first.is" "$WORK/o.$order.is" > "$WORK/order.diff" || { SAME=0; echo "$order differs from $first:" >> "$WORK/out"; head -4 "$WORK/order.diff" >> "$WORK/out"; }
    for patcher in "$PATCHER" "$ROUND3" "$BACK_OFFICE" $([ -f "$BACK_OFFICE_2" ] && echo "$BACK_OFFICE_2") $([ -f "$AGEING" ] && echo "$AGEING") $([ -f "$PLAN_ID" ] && grep -qs MCM_PLAN_ID_V1 "$WORK/base/validators/AddonValidator.js" && echo "$PLAN_ID"); do
      python3 "$patcher" "$WORK/o.$order" --check 2>&1 | grep -qE 'would|STOPPING' && { QUIET=0; echo "$patcher is not quiet on $order" >> "$WORK/out"; }
    done
  done
  for f in $PARSE controllers/CronController.js app.js; do node --check "$WORK/o.$first/$f" 2> /dev/null || PARSES=0; done
  if [ $RC_ALL = 0 ] && [ -s "$WORK/o.$first.is" ] && [ $SAME = 1 ] && [ $QUIET = 1 ] && [ $PARSES = 1 ]; then
    ok "this patch, number ageing and the back office's two rounds in six orders - this one first, last and between the others: the same tree, file for file, every file parses, and no patcher finds anything left to do"
  else
    bad "this patch with number ageing and the back office's API, in six orders" "$(tail -12 "$WORK/out")"
  fi
  # LAST ON, it comes off by itself and leaves the others exactly as they were.
  cp -a "$WORK/base" "$WORK/others" && on "$WORK/others" age v1 v2 && cp -a "$WORK/others" "$WORK/t" && on "$WORK/t" log
  python3 "$PATCHER" "$WORK/t" --restore log > "$WORK/out" 2>&1; rc=$?
  find "$WORK/t" -type f -name '*.bak-logredaction-log' -delete
  if [ "$rc" = 0 ] && diff -r "$WORK/others" "$WORK/t" > /dev/null; then
    ok "put on after number ageing and the back office's API, this patch comes off by itself and leaves them exactly as they were"
  else
    bad "--restore of this patch from on top of the others: rc=$rc" "$(diff -r "$WORK/others" "$WORK/t" | head -5; cat "$WORK/out")"
  fi
  rm -rf "$WORK/t" "$WORK/others"
  # FIRST ON, with the others put on after it: it still comes off by itself.
  # Its three edited files go back to what they were; the others' own files
  # are not touched; and the third round's helpers, which THIS apply brought
  # up to date, go back to what they were before it - as --restore always does.
  cp -a "$WORK/base" "$WORK/t" && on "$WORK/t" log age v1 v2
  cp -a "$WORK/t" "$WORK/t.before"
  python3 "$PATCHER" "$WORK/t" --restore log > "$WORK/out" 2>&1; rc=$?
  GOOD=1
  for f in $EDITED $KEPT; do cmp -s "$WORK/t/$f" "$WORK/base/$f" || GOOD=0; done
  for f in controllers/CronController.js app.js helpers/numberAgeing.js helpers/numberAgeingStore.js routers/Admin/index.js controllers/Admin/Admin.js middlewares/AdminMiddleware.js helpers/backOffice.js; do
    [ ! -f "$WORK/t.before/$f" ] || cmp -s "$WORK/t/$f" "$WORK/t.before/$f" || GOOD=0
  done
  if [ "$rc" = 0 ] && [ $GOOD = 1 ] && [ -z "$(find "$WORK/t" -name '.log-redaction-*')" ]; then
    ok "put on BEFORE number ageing and the back office's API, this patch still comes off by itself: its edits and the helpers it brought are put back, and not a file of the others' own is touched"
  else
    bad "--restore of this patch from under the others: rc=$rc" "$(cat "$WORK/out" | tail -5)"
  fi
  # ...and the others then come off as well, and the tree is what it was before any.
  rc=0
  if [ -f "$BACK_OFFICE_2" ]; then python3 "$BACK_OFFICE_2" "$WORK/t" --restore bo2 > "$WORK/out" 2>&1 || rc=1; fi
  python3 "$BACK_OFFICE" "$WORK/t" --restore bo >> "$WORK/out" 2>&1 || rc=1
  if [ -f "$AGEING" ]; then python3 "$AGEING" "$WORK/t" --restore age >> "$WORK/out" 2>&1 || rc=1; fi
  find "$WORK/t" -type f \( -name '*.bak-logredaction-log' -o -name '*.bak-ageing-age' -o -name '*.bak-backoffice-bo' -o -name '*.bak-backoffice2-bo2' \) -delete
  if [ "$rc" = 0 ] && diff -r "$WORK/base" "$WORK/t" > /dev/null; then
    ok "and with the others taken off as well, the tree is what it was before any of them"
  else
    bad "all taken off: rc=$rc" "$(diff -r "$WORK/base" "$WORK/t" | head -5; tail -4 "$WORK/out")"
  fi
  # NUMBER AGEING FIRST (it brings the third round's helpers), THEN THIS PATCH,
  # THEN NUMBER AGEING PUT BACK: its --restore puts the helper back as it was
  # before it - an earlier copy, with no maskEmail in it - under this patch's
  # edited lines. Every one of those lines must still run: none may throw (the
  # [TRUSTED_DEVICE] line stands in the try whose catch sends a code after
  # all), and each writes a fixed mask in place of the address or the number.
  if [ -f "$AGEING" ]; then
    rm -rf "$WORK/t"; cp -a "$WORK/base" "$WORK/t" && on "$WORK/t" age log
    python3 "$AGEING" "$WORK/t" --restore age > "$WORK/out" 2>&1; rc=$?
    node "$HERE/lines.cjs" "$WORK/t" > "$WORK/lines.out" 2>&1; rc_lines=$?
    PARSES=1; for f in $EDITED; do node --check "$WORK/t/$f" 2> /dev/null || PARSES=0; done
    if grep -q 'maskEmail' "$WORK/t/helpers/requestLogRedaction.js"; then WANT='written by the helper'; else WANT=' 0 written by the helper.s functions, [0-9]* with the fixed mask, 0 wrong'; fi
    if [ "$rc" = 0 ] && [ "$rc_lines" = 0 ] && [ $PARSES = 1 ] && grep -q "$WANT" "$WORK/lines.out" && grep -q ', 0 wrong$' "$WORK/lines.out" && grep -q 'MCM_LOG_REDACTION_V1' "$WORK/t/controllers/AuthController.js"; then
      ok "NEGATIVE CONTROL: number ageing first, this patch, then number ageing put back - the helper is an earlier copy again, and every edited line still runs: none throws, each writes a fixed mask ($(tail -1 "$WORK/lines.out"))"
    else
      bad "number ageing put back from under this patch: rc=$rc, the lines: rc=$rc_lines" "$(cat "$WORK/lines.out"; tail -3 "$WORK/out")"
    fi
    # THE CONTROL: the same order with the call as the first cut of this patch made it - unguarded.
    sed -i -E 's/\(\(value\) => \{ try \{ const mask = require\("([^"]*)"\)\.(mask[A-Za-z]+); return typeof mask === "function" \? mask\(value\) : "\*{5}"; \} catch \(error\) \{ return "\*{5}"; \} \}\)\(/require("\1").\2(/g' "$WORK/t/controllers/AuthController.js"
    node "$HERE/lines.cjs" "$WORK/t" > "$WORK/lines.out" 2>&1; rc_lines=$?
    if grep -q 'maskEmail' "$WORK/t/helpers/requestLogRedaction.js"; then
      ok "THE CONTROL: (this tree's helper already has the function: the unguarded call cannot be shown to throw here)"
    elif [ "$rc_lines" != 0 ] && grep -q 'controllers/AuthController.js: THREW .*maskEmail is not a function' "$WORK/lines.out"; then
      ok "THE CONTROL: the same order with the call unguarded, as the first cut made it - the sign-in's lines THROW 'maskEmail is not a function'"
    else
      bad "the unguarded call on a tree whose helper was put back did not throw - the test above proves nothing" "$(cat "$WORK/lines.out")"
    fi
  fi
  rm -rf "$WORK"/o.* "$WORK/t" "$WORK/t.before" "$WORK/base"
fi

# --- the plan-id fix: none of its files is this patch's ---------------------------------------
OTHERS="controllers/Admin/CompanyOpsController.js controllers/Admin/CompanyController.js validators/AddonValidator.js helpers/planId.js"
SHARED=""; for f in $OTHERS; do case " $FILES " in *" $f "*) SHARED="$SHARED $f" ;; esac; done
cp -a "$WORK/pristine" "$WORK/fixed"
if [ -f "$PLAN_ID" ] && ! grep -qs 'MCM_PLAN_ID_V1' "$WORK/fixed/validators/AddonValidator.js"; then PATCH_STAMP=pid python3 "$PLAN_ID" "$WORK/fixed" > /dev/null 2>&1; fi
cp -a "$WORK/fixed" "$WORK/fixed.before"
PATCH_STAMP=onfix python3 "$PATCHER" "$WORK/fixed" > "$WORK/out" 2>&1; rc=$?
UNTOUCHED=1; for f in $OTHERS; do [ ! -f "$WORK/fixed.before/$f" ] || cmp -s "$WORK/fixed/$f" "$WORK/fixed.before/$f" || UNTOUCHED=0; done
python3 "$PLAN_ID" "$WORK/fixed" --check > "$WORK/pid.check" 2>&1; rc_pid=$?
python3 "$PATCHER" "$WORK/fixed" --restore onfix > "$WORK/out2" 2>&1; rc_back=$?
find "$WORK/fixed" -type f -name '*.bak-logredaction-onfix' -delete
if [ -z "$SHARED" ] && [ "$rc" = 0 ] && [ $UNTOUCHED = 1 ] && [ "$rc_pid" = 0 ] && ! grep -qE 'would|STOPPING' "$WORK/pid.check" && [ "$rc_back" = 0 ] && diff -r "$WORK/fixed.before" "$WORK/fixed" > /dev/null; then
  ok "on a tree that carries the plan-id fix this patch touches none of the fix's files, the fix's own patcher still finds nothing to do, and --restore leaves the fix exactly as it was"
else
  bad "this patch on a tree that carries the plan-id fix: rc=$rc, $rc_pid, $rc_back; shared:$SHARED" "$(tail -3 "$WORK/pid.check" "$WORK/out" "$WORK/out2")"
fi

finish
