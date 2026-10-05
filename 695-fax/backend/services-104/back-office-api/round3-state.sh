# Sourced, not run: by apply-back-office-api.sh and apply-back-office-api-2.sh.
#
# IS THE THIRD ROUND ON A TREE? Its own patcher says - this checkout's cut of
# it. The answer is its EDITS: every file it patches must be reported "already
# patched", by this cut, and none "would patch".
#
# One thing it may still report is NOT a reason to stop. The third round's
# helpers have one source each, and two later patches change some of them:
# number ageing (apply-number-ageing.sh) brings helpers/exposure.js up to the
# form IT needs, and the log-redaction patch (apply-log-redaction.sh) brings
# helpers/requestLogRedaction.js and helpers/numbersRound3.js. Each of those
# two installs every helper of the third round that is behind, so either
# script brings all three. So from a checkout that carries those patches, on a
# tree neither has been applied to yet, the third round's patcher says "would
# install: helpers/exposure.js" (and the other two). That is the third
# round's helper a commit behind, not the third round absent - and putting it
# right is those scripts' job, not a re-run of the third round's.
# (apply-number-ageing.sh and apply-log-redaction.sh read the same line the
# same way.) A helper that is NOT ON THE TREE AT ALL is not behind: it is
# missing, and the third round is not whole.
#
#   round3_state <dist> <a file to keep the patcher's words in>
#
# sets
#   ROUND3_STATE     on          every edit is there; nothing to install
#                    behind      every edit is there; only the helper(s) a
#                                later patch brings are still to be brought
#                                up to date (named in ROUND3_BEHIND)
#                    absent      some of it is still to be written
#                                (ROUND3_PENDING says how many files)
#                    no-ground   it is not there, nor what it stands on
#                    other-cut   the tree carries another cut of it
#                    unreadable  its patcher could not read the tree
#   ROUND3_BEHIND    the helpers that are behind, space-separated
#   ROUND3_PENDING   how many other files are still to be written
#
# $ROUND3 is the third round's folder; $HERE the folder of the scripts.

# The helpers of the third round that a later patch changes: named here, and
# counted only if such a patch's own patcher - when this checkout has it - says
# it installs them. ROUND3_BROUGHT_BY names the scripts that do.
ROUND3_LATER_BRING=""
ROUND3_BROUGHT_BY=""
for later in number-ageing log-redaction; do
  [ -f "$HERE/$later/patch_dist.py" ] && [ -f "$HERE/apply-$later.sh" ] || continue
  ROUND3_LISTED="$(python3 "$HERE/$later/patch_dist.py" . --list 2> /dev/null)"
  for helper in helpers/exposure.js helpers/requestLogRedaction.js helpers/numbersRound3.js; do
    if echo "$ROUND3_LISTED" | grep -qx "helper $helper"; then
      case " $ROUND3_LATER_BRING " in *" $helper "*) ;; *) ROUND3_LATER_BRING="$ROUND3_LATER_BRING $helper" ;; esac
      case " $ROUND3_BROUGHT_BY " in *" apply-$later.sh "*) ;; *) ROUND3_BROUGHT_BY="${ROUND3_BROUGHT_BY:+$ROUND3_BROUGHT_BY }apply-$later.sh" ;; esac
    fi
  done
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
    if [ "$rel" != "$line" ] && [ -f "$dist/$rel" ] && case " $ROUND3_LATER_BRING " in *" $rel "*) true ;; *) false ;; esac; then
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

# The helpers that are behind, by name without the folder: "a.js, b.js".
round3_behind_names() {
  local names="" helper
  for helper in $ROUND3_BEHIND; do names="${names:+$names, }${helper##*/}"; done
  echo "$names"
}

# What is said of the helper, or helpers, that are behind, and which script
# brings them.
round3_behind_words() {
  local names by
  names="$(round3_behind_names)"; by="${ROUND3_BROUGHT_BY// / or }"
  case "$names" in
    *,*) echo "round 3's helpers $names are behind; $by brings them up to date - not a reason to stop" ;;
    *)   echo "round 3's helper $names is one commit behind; $by brings it up to date - not a reason to stop" ;;
  esac
}
