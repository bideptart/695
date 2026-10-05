#!/usr/bin/env bash
# How the two back-office scripts read "is the third round on this tree"
# (back-office-api/round3-state.sh). Run by both scripts on a copy; it never
# touches the tree it is given.
#
#   bash test/round3-state.test.sh <a default-api dist directory that carries the third round>
#
# The fault this is here for: from a checkout that carries the number-ageing
# patch, the third round's patcher says of a tree that patch has not been
# applied to "would install: helpers/exposure.js" - its helper, one commit
# behind, which the number-ageing script installs. Both scripts read any
# "would" as "the third round is not there": one stopped, the other told the
# operator to run the third round's apply again. Neither was right. The same
# goes for the two helpers the log-redaction patch changes
# (requestLogRedaction.js, numbersRound3.js), which that patch's script - or
# the number-ageing one - installs.
set -uo pipefail

SOURCE="${1:-}"
[ -n "$SOURCE" ] && [ -d "$SOURCE" ] || { echo "usage: $0 <dist directory>" >&2; exit 2; }
TESTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$(dirname "$TESTS")"
HERE="$(dirname "$RULES")"
ROUND3="$HERE/numbers-round-3"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# shellcheck source=../round3-state.sh
. "$RULES/round3-state.sh"

PASS=0; FAIL=0
ok()  { PASS=$((PASS + 1)); echo "ok $((PASS + FAIL)) - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "not ok $((PASS + FAIL)) - $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/    /' | head -12; }
is() { # <tree> <state wanted> <behind wanted> <what it shows>
  round3_state "$1" "$WORK/check"
  if [ "$ROUND3_STATE" = "$2" ] && [ "$ROUND3_BEHIND" = "$3" ]; then ok "$4"; else bad "$4" "state=$ROUND3_STATE behind=[$ROUND3_BEHIND] pending=$ROUND3_PENDING; wanted state=$2 behind=[$3]"; fi
}

round3_state "$SOURCE" "$WORK/given"
case $ROUND3_STATE in
  on|behind) ok "the tree it was given carries the third round ($ROUND3_STATE)" ;;
  *) bad "the tree it was given does not carry the third round: there is nothing to test on" "state=$ROUND3_STATE pending=$ROUND3_PENDING"; echo "# tests 1"; echo "# pass 0"; echo "# fail 1"; exit 1 ;;
esac

# The third round whole, every helper as this checkout has it.
cp -a "$SOURCE" "$WORK/whole" && python3 "$ROUND3/patch_dist.py" "$WORK/whole" > /dev/null 2>&1
is "$WORK/whole" on "" "every edit there and every helper as this checkout has it: the third round is ON the tree"

# Its helper exposure.js in an earlier form than this checkout's - what a tree
# looks like before the number-ageing script has been run.
cp -a "$WORK/whole" "$WORK/behind" && echo "/* an earlier form */" >> "$WORK/behind/helpers/exposure.js"
if [ -n "$ROUND3_LATER_BRING" ]; then
  is "$WORK/behind" behind "helpers/exposure.js" "NEGATIVE CONTROL: only helpers/exposure.js behind - which the number-ageing script brings - is the third round ON the tree, with that helper named; it is not 'absent'"
  WORDS="$(round3_behind_words)"
  if [ "$WORDS" = "round 3's helper exposure.js is one commit behind; ${ROUND3_BROUGHT_BY// / or } brings it up to date - not a reason to stop" ] && echo "$WORDS" | grep -q 'apply-number-ageing.sh'; then
    ok "and what is said of it names the file and the script that brings it"
  else
    bad "what is said of a helper that is behind" "$WORDS"
  fi
  # THE CONTROL: read the way both scripts read it before - any "would" is "not there" - the same tree is refused.
  if grep -q 'would' "$WORK/check"; then ok "THE CONTROL: the old reading (any 'would' in the patcher's words) takes that same tree for one without the third round"; else bad "the patcher says nothing 'would' change on a tree whose helper is behind - the control proves nothing"; fi
  # The helpers the log-redaction patch changes, the same way - when this
  # checkout has that patch.
  if [ -f "$HERE/log-redaction/patch_dist.py" ]; then
    cp -a "$WORK/behind" "$WORK/three" && echo "/* an earlier form */" >> "$WORK/three/helpers/requestLogRedaction.js" && echo "/* an earlier form */" >> "$WORK/three/helpers/numbersRound3.js"
    round3_state "$WORK/three" "$WORK/check"
    WORDS="$(round3_behind_words)"
    if [ "$ROUND3_STATE" = behind ] && [ "$(echo $ROUND3_BEHIND | tr ' ' '\n' | sort | tr '\n' ' ')" = "helpers/exposure.js helpers/numbersRound3.js helpers/requestLogRedaction.js " ] \
       && echo "$WORDS" | grep -q "^round 3's helpers .* are behind; .*apply-log-redaction.sh.* brings them up to date - not a reason to stop$"; then
      ok "the three helpers the later patches change, all behind: the third round is ON the tree, each named, and the scripts that bring them are named"
    else
      bad "three helpers behind" "state=$ROUND3_STATE behind=[$ROUND3_BEHIND] pending=$ROUND3_PENDING; $WORDS"
    fi
  fi
  # A helper that is not on the tree at all is not behind: it is missing.
  cp -a "$WORK/whole" "$WORK/missing" && rm "$WORK/missing/helpers/exposure.js"
  is "$WORK/missing" absent "" "NEGATIVE CONTROL: helpers/exposure.js NOT THERE AT ALL is not 'behind': the third round is not whole on that tree"
else
  is "$WORK/behind" absent "" "this checkout has no number-ageing patch that brings helpers/exposure.js: a tree where it differs is a tree the third round's own script must be run on"
fi

# Anything ELSE of the third round still to be written is the third round not there.
cp -a "$WORK/whole" "$WORK/other" && echo "/* an earlier form */" >> "$WORK/other/helpers/numbersRound3Store.js"
is "$WORK/other" absent "" "another helper of the third round behind (numbersRound3Store.js) is NOT tolerated: the third round's own script brings that"
cp -a "$WORK/behind" "$WORK/both" && echo "/* an earlier form */" >> "$WORK/both/helpers/voiceCarrier.js"
round3_state "$WORK/both" "$WORK/check"
[ "$ROUND3_STATE" = absent ] && [ "$ROUND3_PENDING" = 1 ] && ok "exposure.js behind AND another helper behind: not there (one file of it still to be written)" || bad "two helpers behind" "state=$ROUND3_STATE pending=$ROUND3_PENDING"
EDITED="$(ls "$WORK/whole"/routers/numberRoute.js.bak-numbers3-* 2> /dev/null | sort | tail -1)"
if [ -n "$EDITED" ]; then
  cp -a "$WORK/behind" "$WORK/unedited" && cp "$EDITED" "$WORK/unedited/routers/numberRoute.js"
  round3_state "$WORK/unedited" "$WORK/check"
  [ "$ROUND3_STATE" = absent ] && ok "one of its EDITS not made (a file as it was before the third round): not there, whatever its helpers are" || bad "an edit of the third round not made" "state=$ROUND3_STATE pending=$ROUND3_PENDING"
else
  ok "this tree keeps no original from before the third round to put back: the 'one edit not made' case cannot be staged here"
fi
cp -a "$WORK/behind" "$WORK/cut" && sed -i 's|^/\*MCM_NUMBERS_ROUND3_CUT [0-9a-f]*\*/$|/*MCM_NUMBERS_ROUND3_CUT 000000000000*/|' "$WORK/cut/routers/numberRoute.js"
is "$WORK/cut" other-cut "" "a file stamped by another cut of the third round: another cut, not 'on' and not 'behind'"
mkdir "$WORK/empty"
round3_state "$WORK/empty" "$WORK/check"
case $ROUND3_STATE in on|behind) bad "an empty directory is read as carrying the third round" ;; *) ok "a directory with none of it: not there ($ROUND3_STATE)" ;; esac

echo "# tests $((PASS + FAIL))"; echo "# pass $PASS"; echo "# fail $FAIL"
[ "$FAIL" = 0 ]
