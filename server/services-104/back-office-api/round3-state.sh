# shellcheck shell=bash
# Sourced, not run: by apply-back-office-api.sh and apply-back-office-api-2.sh.
#
# IS THE THIRD ROUND ON A TREE? Its own patcher says - this checkout's cut of
# it. The answer is its EDITS: every file it patches must be reported "already
# patched", by this cut, and none "would patch".
#
# One thing it may still report is NOT a reason to stop. The third round's
# helpers have one source each, and the number-ageing patch (apply-number-
# ageing.sh) brings one of them - helpers/exposure.js - up to the form IT
# needs; it installs that file itself. So from a checkout that carries the
# number-ageing patch, on a tree that patch has not been applied to yet, the
# third round's patcher says "would install: helpers/exposure.js". That is the
# third round's helper one commit behind, not the third round absent - and
# putting it right is the number-ageing script's job, not a re-run of the third
# round's. (apply-number-ageing.sh reads the same line the same way.)
#
#   round3_state <dist> <a file to keep the patcher's words in>
#
# sets
#   ROUND3_STATE     on          every edit is there; nothing to install
#                    behind      every edit is there; only the helper(s) the
#                                number-ageing patch brings are still to be
#                                installed (named in ROUND3_BEHIND)
#                    absent      some of it is still to be written
#                                (ROUND3_PENDING says how many files)
#                    no-ground   it is not there, nor what it stands on
#                    other-cut   the tree carries another cut of it
#                    unreadable  its patcher could not read the tree
#   ROUND3_BEHIND    the helpers that are behind, space-separated
#   ROUND3_PENDING   how many other files are still to be written
#
# $ROUND3 is the third round's folder; $HERE the folder of the scripts.

# The helpers of the third round that the number-ageing patch installs: named
# here, and counted only if that patch's own patcher - when this checkout has
# it - says it installs them.
ROUND3_AGEING_BRINGS=""
for helper in helpers/exposure.js; do
  if [ -f "$HERE/number-ageing/patch_dist.py" ] && python3 "$HERE/number-ageing/patch_dist.py" . --list 2> /dev/null | grep -qx "helper $helper"; then
    ROUND3_AGEING_BRINGS="$ROUND3_AGEING_BRINGS $helper"
  fi
done

round3_state() {
  local dist="$1" out="$2" rc line rel
  ROUND3_STATE=unreadable; ROUND3_BEHIND=""; ROUND3_PENDING=0
  python3 "$ROUND3/patch_dist.py" "$dist" --check > "$out" 2> "$out.err"; rc=$?
  case $rc in
    0) ;;
    4) ROUND3_STATE=no-ground; return 0 ;;
    5) ROUND3_STATE=other-cut; return 0 ;;
    *) return 0 ;;
  esac
  while IFS= read -r line; do
    rel="${line#   would install: }"
    if [ "$rel" != "$line" ] && case " $ROUND3_AGEING_BRINGS " in *" $rel "*) true ;; *) false ;; esac; then
      ROUND3_BEHIND="${ROUND3_BEHIND:+$ROUND3_BEHIND }$rel"
    else
      ROUND3_PENDING=$((ROUND3_PENDING + 1))
    fi
  done < <(grep 'would' "$out")
  if [ "$ROUND3_PENDING" != 0 ]; then ROUND3_STATE=absent
  elif [ -n "$ROUND3_BEHIND" ]; then ROUND3_STATE=behind
  else ROUND3_STATE=on
  fi
  return 0
}

# What is said of a helper that is behind: its name without the folder.
round3_behind_words() {
  local names="" helper
  for helper in $ROUND3_BEHIND; do names="${names:+$names, }${helper##*/}"; done
  echo "round 3's helper $names is one commit behind; apply-number-ageing.sh brings it up to date - not a reason to stop"
}
