#!/usr/bin/env bash
# Number ageing: a call number that came from the provider's own stock is not
# given back to the carrier when its company has released it - it ages, and
# the nightly job puts it back on sale. default-api exists only as compiled
# dist/, patched in place.
#
# THE RULE (the product owner, 2 October 2026; it replaces "a released number
# never goes back on sale"). A number taken off a person stays on the
# company's account. A number the company releases is kept 30 days and can be
# brought back with Undo. After that a fax number goes back to its carrier, as
# before. A CALL number that came from the provider's stock goes back ON SALE -
# but not before it has AGED: in the United States a number may not be given
# to a different customer until at least 45 days after the last one released
# it (47 CFR 52.15(f)(1)(ii)).
#
# WHAT IT CHANGES - all of it in the nightly job (02:30 UTC):
#
#   1  THE NIGHT A STOCK NUMBER'S 30 DAYS ARE UP. A released call number that
#      has a row in the provider's stock (did_inventory) is NEVER terminated
#      at the carrier by the nightly job, whatever VOICE_NUMBER_RELEASE_MODE
#      says: only a call number with no stock row follows that switch. Its
#      number row is archived as any released number's is, its routing is
#      cleared, and its stock row says `released` - not on sale, and nobody's -
#      with a note of when it was released (NUMBER_AGEING_STARTED). Before
#      this patch such a number was terminated at the carrier when that
#      switch was `release`, and kept and reported each night when it was not.
#      A stock row is found by its number in either stored form - bare digits,
#      or with a "+" before them, as a row entered by hand may be.
#      AND NO ROW IS STARTED ON THAT COULD NOT BE ARCHIVED. The archive of
#      released numbers requires a country, which a number row may not have
#      (4 released rows on 2 October 2026, one of them a stock number): such a
#      row had its routing cleared and its archive refused, every night. The
#      country is supplied on what is archived - "US" for a +1 number, the
#      value +1 rows carry; none ("") for any other - and said once
#      (NUMBER_ARCHIVE_COUNTRY_DEFAULTED); the number row is not changed. A
#      row that still lacks something the archive requires is kept untouched:
#      no carrier is asked, no routing is cleared (NUMBER_NOT_ARCHIVABLE).
#        controllers/CronController.js   cleanupDeletedDIDNumbersCron
#   2  THE NIGHT IT HAS AGED. A new step, after the release work: every stock
#      row that says `released` is looked at. A number is put back on sale -
#      its row says `free` again - when
#        - no number row holds it: not on an account, and not released and
#          still inside its 30 days
#        - its LATEST release (did_numbers, deleted_did_numbers) is at least
#          the ageing time ago, counted from the moment of the release, in
#          days of 24 hours. A row with no dated release is NOT put back: it
#          is reported (NUMBER_RELIST_UNDATED), every night, in the error log
#        - the voice carrier still holds it, under the id the stock row
#          recorded when the provider bought it (didww_did_id). The carrier is
#          asked - a read - as the release work asks. A number it no longer
#          lists, has down as terminated, or holds under ANOTHER id (it was
#          let go and taken again: somebody else's holding now - the carrier
#          account is shared with another deployment) is not offered. BUT ONE
#          ANSWER IS NOT FINAL: the first night its note says "absent at the
#          carrier since <date>" (NUMBER_RELIST_ABSENT); only if it is not
#          there again on a LATER night does it say "gone at the carrier since
#          <first date>" (NUMBER_RELIST_GONE); whatever its note says it is
#          asked about again every night, and goes back on sale the night the
#          carrier holds it under its row's id; and on a night when EVERY
#          number asked about comes back as not there - up to three numbers
#          the stock knows to be held are asked about then, to tell - nothing
#          is written about any of them (NUMBER_RELIST_CARRIER_SUSPECT): that
#          is what a wrong key, or another account, answers. A row that
#          recorded no id cannot be confirmed, and is not put back either
#          (NUMBER_RELIST_UNCONFIRMED, in the error log). If the carrier
#          cannot be asked the number is left for the next night
#      in ONE statement that carries those conditions itself, so that a number
#      row written, or a release made, between the look and the write is seen.
#      One line for each number (NUMBER_RELISTED number=<last four digits>
#      released=<date> aged=<days>) and one for the run (NUMBER_RELIST_SUMMARY).
#      THE STEP RUNS EVEN ON A NIGHT THE RELEASE WORK THROWS (a database that
#      cannot be read while it looks a company up): the release work's error
#      is written (NUMBER_RELEASE_WORK_THREW), the step runs, and the error is
#      then thrown on exactly as it was before this patch.
#        controllers/CronController.js   relistAgedNumbersCron (new)
#        app.js                          the 02:30 job runs it after the release work
#        helpers/numberAgeing.js         new: the decisions
#        helpers/numberAgeingStore.js    new: the stock, the number rows, the carrier (asked only)
#   3  Call numbers ordered straight from the carrier (no stock row) are dealt
#      with as before. The run's line counts how many of them have aged and
#      are still held at the carrier (carrier_origin_past_ageing): they are
#      not put on sale by this job, and each is still paid for. (What the
#      release work was told about a number a moment earlier is used: the
#      carrier is not asked twice in one night.)
#   4  The line written for an ignored number callback (NUMBER_CALLBACK_IGNORED)
#      no longer lets the order id it was sent begin a second log line.
#        helpers/exposure.js             the third round's helper, brought up to date
#      That is how a change to one of the third round's helpers reaches the
#      live tree: they are compared by content, and this patch installs every
#      one of them whose copy on the tree is older than this checkout's -
#      exactly what that round's own patcher would install. Afterwards that
#      round's patcher finds nothing to do.
#      FROM A CHECKOUT THAT ALSO HAS THE LOG-REDACTION WORK that is three files,
#      and two of them (requestLogRedaction.js, numbersRound3.js) change what
#      default-api's logs keep: the service log no longer keeps the body of an
#      internal answer, and an entry longer than 256 kB is written as its
#      length. This script SAYS SO whenever it is about to install them - in
#      its report-only run and again when it is done - with who loses what and
#      the switch that gives whole answers back (SERVICE_LOG_BODIES=full).
#
# Undo and the purchase paths are not touched, and keep working: while a
# number ages its stock row says `released`, which no claim takes; whoever
# buys it once it is on sale again goes through the number row's own check as
# for any stock number. The company that released it cannot bring it back by
# then: Undo looks among the numbers released in the last 30 days, a number
# that has aged was released 45 or more days ago, and the answer is the one
# Undo has always given for that - 404, "That number is not waiting to be
# released, or its 30 days are over and it can no longer be brought back."
# (Were its released row ever found all the same, the number's being in stock
# again refuses it: "given out again, or returned to stock".)
#
# TWO SETTINGS, both in default-api's .env (a restart reads them):
#   NUMBER_RELIST_MODE    `relist` lets the nightly job put aged numbers back
#                         on sale. Anything else - and NOT SET, which is how
#                         this patch arrives - is report mode: the job writes
#                         what it would have put back (NUMBER_RELIST_REPORT)
#                         and changes no stock row. Item 1 above does not wait
#                         for this switch: a stock number is not given back
#                         to the carrier from the moment this patch is in.
#   NUMBER_AGEING_DAYS    how long a number ages; 45 when it is not set. For a
#                         +1 number a smaller figure is raised to 45 and one
#                         over 365 is brought down to 365 (the regulator's
#                         floor, and its ceiling for a number a business had),
#                         and for any number a figure under 30 (the Undo time)
#                         is raised to 30 - each said in the log, once a run
#                         (NUMBER_AGEING_DAYS_RAISED, _CAPPED). A SETTING THAT
#                         IS THERE AND IS NOT A WHOLE NUMBER OF DAYS - "90d",
#                         "90 days", "60.0", six digits - is not replaced by
#                         45: NOTHING is put back on sale until it is
#                         corrected, and every night's error log says so
#                         (NUMBER_AGEING_DAYS_UNREADABLE). Write digits only.
#                         default-api has no table of platform settings the
#                         back office edits, so there is nowhere in the
#                         database to keep it yet.
#   The Undo time itself (30 days) is not a setting: it is typed into
#   default-api's own code (controllers/DID/DidController:
#   RELEASE_COOLING_OFF_DAYS; controllers/CronController: the nightly cut-off).
#
#   bash server/services-104/apply-number-ageing.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-number-ageing.sh --apply    # also patch the live files and restart default-api
#
# IT GOES ON TOP OF THE THIRD ROUND (apply-numbers-round-3.sh) - this
# checkout's cut of it, whole. On live files that do not carry it --apply
# refuses and changes nothing. The bare run still tests everything: it puts
# the third round on its COPY first, and says so. (A helper of the third
# round that this patch brings up to date is not counted against it.)
#
# RUN THIS BEFORE apply-back-office-api-2.sh ON A TREE WHOSE THIRD ROUND WAS
# INSTALLED FROM AN EARLIER CHECKOUT. That script, and the first back-office
# one, ask the third round's patcher whether the round is whole, and take a
# helper that is still to be brought up to date for "not whole": they stop,
# or refuse --apply, until it has been - by this script, or by running
# apply-numbers-round-3.sh --apply again. Once this patch is in they find
# nothing amiss, in any order.
#
# WHAT THE BARE RUN DOES, all of it on a copy:
#   - patches a copy of the live dist/ and checks every file parses
#   - runs this patch's tests on the copy - the real CronController and the
#     02:30 job as app.js schedules it, with stand-ins for the tables and the
#     carrier and the clock set for each night - and what the patcher leaves
#     when it is killed at each of its steps, what --restore will and will not
#     put back, and the back office's API (both its rounds) and the plan-id fix
#     applied before this patch and after it
#   - proves which of the third round's tests state the EARLIER rule for a
#     stock number: on the copy exactly the tests listed in
#     number-ageing/test/superseded-round-3-tests.txt fail, no more and no
#     fewer. This patch's tests state the new rule in their place
#   - runs THE OTHER PATCHES' OWN CHECKS against the copy that carries this
#     patch - apply-numbers-round-3.sh (which leaves those listed tests out on
#     such a tree, and says so), apply-back-office-api.sh,
#     apply-back-office-api-2.sh and apply-plan-id-fix.sh, each with no
#     argument - so that this patch cannot quietly undo something of theirs
#   - asks this server's own database the statements the nightly step reads
#     with, and the conditions of the statement it writes with as a count
#     (number-ageing/test/live-statements.cjs: SELECT only, no row printed)
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back, the script
# restores the files it changed and restarts again by itself.
#
# IF THE PATCHER DOES NOT FINISH on the live tree - it stops, fails or is
# killed part-way - every file it had changed is put back before this script
# stops, and nothing is restarted (numbers-round-3/patch-tree.sh, handed this
# patch's patcher; proved on a copy, with a patcher killed at every one of its
# steps, by number-ageing/test/patch-tree.test.sh in step 2).
#
# A TREE THAT CARRIES ANOTHER CUT OF THIS PATCH is refused, loudly, and nothing
# is written. Put the originals back first - `python3
# number-ageing/patch_dist.py <dist> --restore <stamp>`, the stamp being the
# one in the *.bak-ageing-<stamp> names that apply left - then run this again.
# Only the helpers changing is not another cut: they are compared by content
# and installed again.
#
# BACKING OUT HAS AN ORDER: THIS PATCH FIRST, THEN the third round - never the
# third round alone. This patch's kept originals of the two edited files ARE
# the third round's files. Putting this patch back never takes anything of
# the third round's with it (number-ageing/patch_dist.py says what it will not
# put back). AFTER BACKING OUT, a stock number is again given back to the
# carrier when VOICE_NUMBER_RELEASE_MODE=release is set: do not leave that
# switch on without this patch.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the
# scripts then, in order: purchase rules, settlement, licence, the third
# round, the back office's API (apply-back-office-api.sh, then its second
# round, apply-back-office-api-2.sh), the plan-id fix, this. (This patch and
# the back office's two rounds and the plan-id fix touch none of each other's
# files and go on in any order - the second round of the back office after its
# first; number-ageing/test/patch-tree.test.sh proves it on a copy each run.)
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/number-ageing"
ROUND3="$HERE/numbers-round-3"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$RULES/numberAgeing.js" ] && [ -f "$RULES/numberAgeingStore.js" ] && [ -f "$RULES/test/superseded-round-3-tests.txt" ] \
  && [ -f "$ROUND3/patch_dist.py" ] && [ -f "$ROUND3/patch-tree.sh" ] && [ -f "$ROUND3/exposure.js" ] \
  && [ -f "$HERE/apply-numbers-round-3.sh" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $ROUND3 or $LIVE"

# restore_tree and patch_tree: how a tree is patched, and put back if the
# patcher does not finish. They are the third round's two functions, unchanged;
# they act with whichever patcher this variable names - here, this patch's.
NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=numbers-round-3/patch-tree.sh
. "$ROUND3/patch-tree.sh"

PATCHED_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
HELPER_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$HELPER_FILES" ] || die "the patch could not say which files it touches"

say "what this changes in what default-api does"
echo "   The nightly job (02:30 UTC), and nothing else:"
echo "   - A released call number that has a row in the provider's stock is NEVER terminated at the carrier by"
echo "     the nightly job, whatever VOICE_NUMBER_RELEASE_MODE says - it ages and is put back on sale; only a"
echo "     call number with no stock row follows that switch."
echo "   - When its 30 days are up its number row is archived and its stock row says released (NUMBER_AGEING_STARTED)."
echo "   - A number row with no country - which the archive requires - is archived with one (\"US\" for a +1 number),"
echo "     instead of having its routing cleared and its archive refused every night; a row that still cannot be"
echo "     archived is not started on at all (NUMBER_NOT_ARCHIVABLE)."
echo "   - Once it has aged - NUMBER_AGEING_DAYS, 45 when not set and never less for a +1 number, counted from"
echo "     the moment of its release - and the carrier still holds it (the provider's own holding) and nobody has it, a new step of the job"
echo "     puts it back on sale (NUMBER_RELISTED). Only with NUMBER_RELIST_MODE=relist in .env: until that is"
echo "     set the step writes what it would have put back (NUMBER_RELIST_REPORT) and changes no stock row."
echo "   - A number the carrier does not hold is not offered - but one answer is not final: absent the first night,"
echo "     gone only if absent again on a later night, asked about every night after, and back on sale the night"
echo "     the carrier holds it again. On a night when every number asked about is 'not there', nothing is written."
echo "   - The step runs even on a night the release work throws, whose error is then thrown on as before."
echo "   - Call numbers ordered straight from the carrier, fax numbers, Undo and the purchase paths: as before."

say "1. is the third round on the live files, and what would change"
# The third round's own patcher says whether the live files carry it - this
# checkout's cut of it, whole. One of its helpers is brought up to date by
# THIS patch (helpers/exposure.js): that file still to be installed does not
# make the third round absent.
python3 "$ROUND3/patch_dist.py" "$LIVE/dist" --check > "$WORK/round3.check" 2> "$WORK/round3.err"; ROUND3_RC=$?
ROUND3_LIVE=0
OURS_TO_BRING=""
case $ROUND3_RC in
  0) OTHER=0
     while IFS= read -r line; do
       rel="${line#   would install: }"
       case " $HELPER_FILES " in
         *" $rel "*) [ "$rel" != "$line" ] && OURS_TO_BRING="$OURS_TO_BRING $rel" || OTHER=$((OTHER + 1)) ;;
         *) OTHER=$((OTHER + 1)) ;;
       esac
     done < <(grep 'would' "$WORK/round3.check")
     if [ $OTHER = 0 ]; then
       ROUND3_LIVE=1
       echo "   the live files carry the third round, this checkout's cut of it${OURS_TO_BRING:+ (its helper$OURS_TO_BRING is brought up to date by this patch)}"
     else
       echo "   the live files do NOT yet carry the third round ($OTHER files of it are still to be written)."
     fi ;;
  4) echo "   the live files do NOT yet carry the third round, nor the three fax patches it stands on." ;;
  5) echo "   the live files carry ANOTHER cut of the third round than this checkout's:" ; sed 's/^/     /' "$WORK/round3.err" | cut -c1-400 ;;
  *) cat "$WORK/round3.err" >&2; die "the third round's patcher cannot read the live files, so no copy can be made to test on. Nothing was changed." ;;
esac
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
# Two of the third round's helpers carry the log redaction's later rules, and
# with them a change in what the logs keep. If this run would install them on
# the live files, that is said here and again when it is done (log-redaction/
# summary-notice.sh; apply-log-redaction.sh and apply-numbers-round-3.sh say
# the same words).
LOGS_CHANGE=0
NOTICE_HERE="$HERE"
if [ -f "$HERE/log-redaction/summary-notice.sh" ]; then
  # shellcheck source=log-redaction/summary-notice.sh
  . "$HERE/log-redaction/summary-notice.sh"
  if [ $LIVE_RC = 0 ] && grep -qE 'would install: helpers/(requestLogRedaction|numbersRound3)\.js' "$WORK/live.check" && logs_change_arrives "$LIVE/dist"; then LOGS_CHANGE=1; fi
fi
case $LIVE_RC in
  0) cat "$WORK/live.check"; [ $LOGS_CHANGE = 0 ] || logs_change_notice "$LIVE" ;;
  4) [ $ROUND3_LIVE = 0 ] || { cat "$WORK/live.err" >&2; die "the live files carry the third round but not everything this patch stands on. Nothing was changed."; } ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac
if [ $ROUND3_LIVE = 0 ]; then
  [ $ROUND3_RC = 5 ] && die "the third round on the live files is another cut than this checkout's, so this patch cannot be tested or applied on it from here. Bring the third round up to date first (apply-numbers-round-3.sh says how). Nothing was changed."
  echo "   This run tests a COPY with the third round put on it first. --apply here will refuse until"
  echo "   apply-numbers-round-3.sh --apply has been run."
fi

say "2. patch a copy and test the copy"
mkdir "$WORK/api" && cp -a "$LIVE/dist" "$WORK/api/dist" && ln -s "$LIVE/node_modules" "$WORK/api/node_modules" || die "could not copy $LIVE/dist"
D="$WORK/api/dist"
if [ $ROUND3_LIVE = 0 ]; then
  python3 "$ROUND3/patch_dist.py" "$D" > /dev/null 2> "$WORK/round3.copy.err" || { cat "$WORK/round3.copy.err" >&2; die "the third round could not be put on the copy, so there is nothing to test this patch on. Nothing was changed."; }
  echo "   the third round is on the copy"
fi
# The copy as it stands before this patch: what the patcher is killed on, below.
cp -a "$D" "$WORK/before" || die "could not keep a copy of the tree before this patch"
# What the other patchers say about the tree before this patch: they must say
# the same about it afterwards.
OTHER_PATCHERS=""
for other in back-office-api back-office-api-2 plan-id-fix; do
  [ -f "$HERE/$other/patch_dist.py" ] || continue
  OTHER_PATCHERS="$OTHER_PATCHERS $other"
  python3 "$HERE/$other/patch_dist.py" "$WORK/before" --check > "$WORK/$other.before" 2>&1
done
python3 "$RULES/patch_dist.py" "$D" > /dev/null || die "the copy could not be patched"
COUNT=0
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$D/$f" || die "$f does not parse after patching"
  COUNT=$((COUNT + 1))
done
echo "   all $COUNT files parse"
python3 "$RULES/patch_dist.py" "$D" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
python3 "$ROUND3/patch_dist.py" "$D" --check 2>&1 | grep -qE 'would|STOPPING' && die "the third round's patcher would change, or refuses, a tree that carries this patch"
echo "   the third round's patcher finds nothing to do on it either"
for other in $OTHER_PATCHERS; do
  python3 "$HERE/$other/patch_dist.py" "$D" --check > "$WORK/$other.after" 2>&1
  diff "$WORK/$other.before" "$WORK/$other.after" > /dev/null || { diff "$WORK/$other.before" "$WORK/$other.after" | head -10; die "$other/patch_dist.py says something else about the tree once it carries this patch"; }
done
[ -z "$OTHER_PATCHERS" ] || echo "   the other patchers ($(echo $OTHER_PATCHERS | sed 's/ /, /g')) say of it what they said before this patch"

summary() { grep -E '^# (tests|pass|fail|skipped) ' "$1" | tr '\n' ' '; echo; }
FAILED=0
OUTS=""
run() { # <label> <name> <command...>
  local label="$1" out="$WORK/$2.out"; shift 2
  "$@" > "$out" 2>&1 || FAILED=1
  OUTS="$OUTS $out"
  printf '   %-46s' "$label"; summary "$out"
}
# The rules as written here, and the same files as installed on the copy.
run "the rules:" rules node --test "$RULES/test/rules.test.cjs"
run "the rules, as installed:" installed env NUMBER_AGEING_HELPER="$D/helpers/numberAgeing.js" EXPOSURE_HELPER="$D/helpers/exposure.js" node --test "$RULES/test/rules.test.cjs"
run "the nightly job, night by night:" ageing env NUMBER_AGEING_DIST="$D" node --test "$RULES/test/patched-ageing.test.cjs"
# What the patcher leaves when it does not finish, what --restore will and will
# not put back, a tree without the third round, a tree carrying another cut,
# and the two other patches before this one and after it - on its own scratch
# copy of the tree as it was before this patch. (On a tree that already
# carries the patch there is nothing left to interrupt.)
if [ "$(python3 "$RULES/patch_dist.py" "$WORK/before" --check 2> /dev/null | grep -c 'would patch')" = "$(echo $PATCHED_FILES | wc -w)" ]; then
  run "a patcher that dies; --restore; either order:" tree bash "$RULES/test/patch-tree.test.sh" "$WORK/before"
else
  printf '   %-46s%s\n' "a patcher that dies; --restore; either order:" "not run - the live tree already carries the patch"
fi
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

# WHICH OF THE THIRD ROUND'S TESTS STATE THE EARLIER RULE. Its nightly-release
# suite is run here whole, on the copy that carries this patch. The tests that
# fail must be exactly the ones listed - each states that a stock number is
# given back to the carrier, or never sold again, and each is replaced by a
# test of this patch's. One more, or one fewer, stops this script.
NUMBERS_ROUND3_DIST="$D" node --test "$ROUND3/test/patched-cron.test.cjs" > "$WORK/round3-cron.out" 2>&1
sed -n 's/^not ok [0-9]* - //p' "$WORK/round3-cron.out" | sort > "$WORK/superseded.found"
grep -v -E '^(#|$)' "$RULES/test/superseded-round-3-tests.txt" | sort > "$WORK/superseded.listed"
if ! diff "$WORK/superseded.listed" "$WORK/superseded.found" > "$WORK/superseded.diff"; then
  sed 's/^</   listed, and it does NOT fail:/; s/^>/   NOT listed, and it fails:/' "$WORK/superseded.diff" | grep -v '^[0-9]' | head -20
  die "the third round's tests that fail on a copy carrying this patch are not exactly the ones number-ageing/test/superseded-round-3-tests.txt lists. The live files were not touched."
fi
printf '   %-46s%s\n' "the third round's tests of the earlier rule:" "exactly the $(wc -l < "$WORK/superseded.listed" | tr -d ' ') listed fail on this copy, and no other"

# The other patches' own checks, by their own scripts with NO argument, pointed
# at the copy that carries this patch. Each changes nothing (no argument is its
# report-only run), and is told where "live" is: the copy.
suites_of() { # <output file>: "<suites> <tests> <passed>", or nothing if anything failed
  # (a line that sums up another script's suites - "N suites: # tests ..." - is
  # not a suite of this one: it is held to "fail 0" and left out of the sums)
  local out="$1" fails suites
  grep -E '# tests [0-9]+ # pass [0-9]+ # fail [0-9]+' "$out" > "$out.suites"
  fails=$(grep -cvE '# fail 0( |$)' "$out.suites")
  grep -v ' suites: ' "$out.suites" > "$out.own"
  suites=$(wc -l < "$out.own" | tr -d ' ')
  [ "$fails" = 0 ] && grep -q '^== report only' "$out" || return 1
  echo "$suites $(grep -oE '# tests [0-9]+' "$out.own" | awk '{ t += $3 } END { print t + 0 }') $(grep -oE '# pass [0-9]+' "$out.own" | awk '{ t += $3 } END { print t + 0 }')"
}
DEFAULT_API_DIR="$WORK/api" bash "$HERE/apply-numbers-round-3.sh" > "$WORK/round3.out" 2>&1; ROUND3_OWN_RC=$?
ROUND3_COUNTS=$(suites_of "$WORK/round3.out") || ROUND3_COUNTS=""
if [ $ROUND3_OWN_RC != 0 ] || [ -z "$ROUND3_COUNTS" ] || [ "${ROUND3_COUNTS%% *}" -lt 20 ]; then
  grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/round3.out" | head -60
  die "the third round's own checks do NOT pass on a copy that carries this patch (apply-numbers-round-3.sh, no argument: exit $ROUND3_OWN_RC). The live files were not touched."
fi
LEFT_OUT=$(sed -n 's/^ *(\([0-9]*\) tests of the earlier stock rule left out.*/\1/p' "$WORK/round3.out" | head -1)
[ "${LEFT_OUT:-0}" = "$(wc -l < "$WORK/superseded.listed" | tr -d ' ')" ] || die "the third round's own checks did not leave out the tests of the earlier rule that this patch replaces (left out: ${LEFT_OUT:-0}). The live files were not touched."
set -- $ROUND3_COUNTS
printf '   %-46s%s\n' "the third round's own checks, on this copy:" "$1 suites: # tests $2 # pass $3 # fail 0 (the $LEFT_OUT tests of the earlier rule left out)"
for other in apply-back-office-api.sh apply-back-office-api-2.sh apply-plan-id-fix.sh; do
  [ -f "$HERE/$other" ] || continue
  case "$other" in
    apply-back-office-api.sh)   label="the back office API's own checks, on it:" ;;
    apply-back-office-api-2.sh) label="...its second round's own checks, on it:" ;;
    *)                          label="the plan-id fix's own checks, on it:" ;;
  esac
  DEFAULT_API_DIR="$WORK/api" bash "$HERE/$other" > "$WORK/$other.out" 2>&1; OTHER_RC=$?
  OTHER_COUNTS=$(suites_of "$WORK/$other.out") || OTHER_COUNTS=""
  if [ $OTHER_RC != 0 ] || [ -z "$OTHER_COUNTS" ] || [ "${OTHER_COUNTS%% *}" -lt 2 ]; then
    grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/$other.out" | head -60
    die "$other's own checks do NOT pass on a copy that carries this patch (no argument: exit $OTHER_RC). The live files were not touched."
  fi
  set -- $OTHER_COUNTS
  printf '   %-46s%s\n' "$label" "$1 suites: # tests $2 # pass $3 # fail 0"
done

say "3. the statements, asked of this server's own database (SELECT only, no row printed)"
# Run in the live directory so that default-api's own configuration names the
# database; the code is the copy's. It loads no model, and asks no carrier.
if [ -f "$LIVE/.env" ]; then
  ( cd "$LIVE" && node "$RULES/test/live-statements.cjs" "$D" ) > "$WORK/statements.out" 2>&1; STATEMENTS_RC=$?
else
  # No configuration, no database to name: nothing is tried (default-api's own
  # fallback would knock on the local database as root).
  echo "# the database could not be reached: there is no .env in $LIVE" > "$WORK/statements.out"; STATEMENTS_RC=3
fi
case $STATEMENTS_RC in
  0) printf '   %-46s' "every statement runs, and answers in shape:"; summary "$WORK/statements.out"
     grep -E '^ok .*the statement and the code agree' "$WORK/statements.out" | sed 's/^ok [0-9]* - /   /'
     STATEMENTS_OK=1 ;;
  3) echo "   the database could not be reached from here, so the statements were NOT asked:"
     grep -E '^# the database' "$WORK/statements.out" | sed 's/^# /     /'
     echo "   (--apply will refuse until they have been.)"; STATEMENTS_OK=0 ;;
  *) grep -E '^not ok' -A2 "$WORK/statements.out" | head -40
     die "a statement the nightly step would read or write with does not run on this server's database, or does not agree with the code on when a number has aged. The live files were not touched." ;;
esac

# What the two switches say now, so that what --apply will mean is in front of
# whoever runs it. (Their names and values only: they are not secrets.)
setting() { { grep -E "^$1=" "$LIVE/.env" 2> /dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r"' | tr -d "'"; }
RELIST_NOW=$(setting NUMBER_RELIST_MODE); AGEING_NOW=$(setting NUMBER_AGEING_DAYS); VOICE_NOW=$(setting VOICE_NUMBER_RELEASE_MODE)
say "the switches, as $LIVE/.env has them"
echo "   NUMBER_RELIST_MODE=${RELIST_NOW:-(not set)}   -> $([ "$(printf '%s' "$RELIST_NOW" | tr 'A-Z' 'a-z')" = relist ] && echo 'aged stock numbers ARE put back on sale by the nightly job' || echo 'report mode: the nightly job writes what it would put back on sale, and changes no stock row')"
# What the ageing setting comes to, worked out by the helper the job will run - never "as set" for a value it cannot read.
AGEING_WILL=$(NUMBER_AGEING_DAYS_NOW="$AGEING_NOW" node -e 'process.stdout.write(require(process.argv[1]).ageingSettingInWords(process.env.NUMBER_AGEING_DAYS_NOW))' "$D/helpers/numberAgeing.js" 2> /dev/null) \
  || die "what NUMBER_AGEING_DAYS comes to could not be worked out by the helper on the copy. The live files were not touched."
echo "   NUMBER_AGEING_DAYS=$([ -n "$AGEING_NOW" ] && printf '%s' "$AGEING_NOW" | cut -c1-20 || echo '(not set)')   -> $AGEING_WILL"
case "$AGEING_WILL" in UNREADABLE*) echo "   CORRECT IT before or after --apply (digits only, such as 60) and restart default-api: until then the nightly job puts nothing back on sale, and says so in the error log each night." ;; esac
echo "   VOICE_NUMBER_RELEASE_MODE=${VOICE_NOW:-(not set)}   -> for call numbers with NO stock row only, once this patch is in"

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  [ $ROUND3_LIVE = 1 ] || echo "   (--apply will refuse until apply-numbers-round-3.sh --apply has been run.)"
  exit 0
fi
[ $ROUND3_LIVE = 1 ] || die "the live files do not carry the third round. Run apply-numbers-round-3.sh --apply first: this patch edits two of that round's files and calls its helpers. Nothing was changed."
[ $STATEMENTS_OK = 1 ] || die "the statements could not be asked of this server's database, so they are not known to run on it. Nothing was changed."
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "4. applying to the live files"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
# What the signed-out plan list returns NOW, before anything is changed: after
# the restart it must return the same. (This patch touches nothing it reads;
# it is the plainest sign that default-api came back as it was.)
plan_ids() { curl -s -m 10 "http://127.0.0.1:$PORT/api/plan/list" | python3 -c 'import sys, json
try:
    rows = json.load(sys.stdin)["data"]["result"]["rows"]
    print(len(rows), " ".join(str(row.get("uuid")) for row in rows))
except Exception:
    print("unreadable")'; }
PLANS_BEFORE=$(plan_ids)
case "$PLANS_BEFORE" in unreadable|"") die "the signed-out plan list could not be read from the running default-api before applying, so there would be nothing to compare it with afterwards. Nothing was changed." ;; esac
echo "   the signed-out plan list returns ${PLANS_BEFORE%% *} plans now"
restarts() { pm2 jlist 2>/dev/null | python3 -c 'import sys,json
for p in json.load(sys.stdin):
    if p["name"]=="default-api": print(p["pm2_env"]["restart_time"])' 2>/dev/null; }

# Defined BEFORE the patcher runs, and called if it does not finish.
restore() {
  restore_tree "$LIVE/dist" "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. By hand: python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP" >&2
  return 1
}
# shellcheck disable=SC2086
patch_tree "$LIVE/dist" "$STAMP" $PATCHED_FILES $HELPER_FILES; PATCH_RC=$?
case $PATCH_RC in
  0) ;;
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-ageing-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP - and check with: python3 $RULES/patch_dist.py $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-ageing-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how). DO NOT RESTART default-api until they are."; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "5. is default-api up, and is it what it was?"
# The job's controller and both new helpers are loaded when default-api starts
# (app.js loads the controller, which loads them): a file that cannot be
# loaded stops the start, and is seen here as a process that does not stay up.
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "${2:-POST}" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/did/pending-release" GET)
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
RESTARTS_THEN=$(restarts)
sleep 6
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
RESTARTS_NOW=$(restarts)
echo "   GET /api/did/pending-release with no session: ${code:-no answer}   process: ${STATE:-unknown} s   restarts since it came up: $(( ${RESTARTS_NOW:-0} - ${RESTARTS_THEN:-0} ))"
# With no session each of these is refused before its handler is reached: 401
# says the route is there and behind sign-in, as it was. Undo and the claim
# are the two this patch's rule leans on.
ROUTES_OK=1
for route in "GET /api/did/pending-release" "POST /api/did/undo-release/0" "POST /api/did/inventory/claim" "POST /api/did/inventory/hold"; do
  set -- $route
  answer=$(probe "$2" "$1")
  echo "   $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
PLANS_AFTER=$(plan_ids)
PLANS_OK=0
[ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && PLANS_OK=1
echo "   GET /api/plan/list with no session: ${PLANS_AFTER%% *} plans, $([ $PLANS_OK = 1 ] && echo 'the same ones, in the same order, as before' || echo 'NOT the ones it returned before')"
STILL=0
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check 2>&1 | grep -qE 'would|STOPPING' || STILL=1
echo "   the live files carry this patch, whole: $([ $STILL = 1 ] && echo yes || echo NO)"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
[ "${RESTARTS_NOW:-x}" = "${RESTARTS_THEN:-y}" ] || ALIVE=0
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $PLANS_OK = 1 ] && [ $STILL = 1 ]; then
  say "DONE - number ageing is live in default-api"
  echo
  if [ $LOGS_CHANGE = 1 ]; then logs_change_notice "$LIVE" installed; echo; fi
  echo "From tonight's run (02:30 UTC) a released call number that has a stock row is no longer given back to"
  echo "the carrier, whatever VOICE_NUMBER_RELEASE_MODE says: when its 30 days are up it is archived and its"
  echo "stock row says released (NUMBER_AGEING_STARTED)."
  if [ "$(printf '%s' "$RELIST_NOW" | tr 'A-Z' 'a-z')" = relist ]; then
    echo "NUMBER_RELIST_MODE=relist IS SET in $LIVE/.env: from tonight a stock number that has aged, that the"
    echo "carrier still holds and that nobody has goes back on sale (NUMBER_RELISTED), and each run ends with one"
    echo "NUMBER_RELIST_SUMMARY line:"
    echo "    pm2 logs default-api --lines 400 --nostream | grep -E 'NUMBER_RELIST|NUMBER_AGEING'"
    echo "To stop that and only be told what it would do: take the line out (or set it to report), then pm2 restart default-api."
  else
    echo "NOTHING IS PUT BACK ON SALE YET: NUMBER_RELIST_MODE is $([ -n "$RELIST_NOW" ] && echo "'$RELIST_NOW'" || echo 'not set'), which is report mode. Each night"
    echo "the job writes one line for each number it would put back (NUMBER_RELIST_REPORT) and one for the run:"
    echo "    pm2 logs default-api --lines 400 --nostream | grep -E 'NUMBER_RELIST|NUMBER_AGEING'"
    echo "When those lines have been read: NUMBER_RELIST_MODE=relist in $LIVE/.env, then pm2 restart default-api."
  fi
  echo "The ageing time is NUMBER_AGEING_DAYS there (45 when not set; never under 45 for a +1 number)."
  echo "retire-released-stock.sh is a one-off: once the job has put a number back on sale, do not run it with"
  echo "--apply again - it would take that number off sale a second time."
  echo
  echo "To back out:"
  echo "  python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP && pm2 restart default-api"
  echo "  (puts every *.bak-ageing-$STAMP original back over its file and removes the two files that were new)"
  echo "  THE ORDER MATTERS: back out THIS patch FIRST, and only THEN the third round (apply-numbers-round-3.sh"
  echo "  printed its line). And once this patch is out, do not leave VOICE_NUMBER_RELEASE_MODE=release set:"
  echo "  without this patch that switch gives stock numbers back to the carrier too."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api. DO NOT RESTART it before that."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
