#!/usr/bin/env bash
# Log redaction: the gaps the first hour of the logs showed. default-api exists
# only as compiled dist/, patched in place.
#
# WHAT WAS FOUND (the audit of 2 October 2026, an hour after the third round put
# every log default-api writes through one redaction), AND ITS CAUSE in the code
# as it runs:
#
#   a  A stored document's address in the form the platform uses INSIDE itself
#      was not masked: `endpoint: direct/<company>/fax|video_recording/<file>`
#      and `Media server call ...: http://localhost:3005/api/v1/direct/...`.
#      The rule only knew the address as the outside world asks for it
#      (/api/media/direct/...). A fax document is served to whoever has its
#      address, so no log may keep one.
#   b  The body of a sign-in with Google carries a field named `credential` - the
#      person's ID token, signed - and no rule knew that name, nor what a signed
#      token looks like under any other.
#   c  api.log itself was never rewritten by the scrub of old logs, only its
#      rotated copies.                        -> install-log-rotation.sh (below)
#   d  default-api also writes logs into dist/logs/, outside the rotation, the
#      owner-only modes and the scrub.        -> install-log-rotation.sh (below)
#      AND a day's combined-<date>.log is over a gigabyte, with lines of up to
#      5 MB: thirteen service files write every internal call's whole answer
#      (`logger.info("... call successful: <url>", { responseStatus,
#      responseData })`) - a list of users or contacts, row by row.
#   e  pm2's error log names people by their e-mail address: console.warn
#      writes there directly, past every redaction - "[MASTER_OTP] bypass used
#      email=<address> device= ip=", and three lines like it.
#
# WHAT THIS SCRIPT CHANGES IN default-api:
#
#   1  THE RULES (helpers/requestLogRedaction.js - used by the request log, the
#      access log and all thirteen service loggers). Masked from now on:
#        - a document's address in the platform's internal forms, plain and
#          percent-encoded: direct/<company>/fax|video_recording/<file>; and
#          with no `direct/` before it, by the company's id:
#          <uuid>/fax|video_recording/<file> (/api/media/<company>/
#          video_recording/..., the store's own address of a recording)
#        - the document's NAME wherever else the same log entry says it (the
#          `fileName` beside the address), and a stored fax's name by its shape
#          (<uuid>.pdf|tif|tiff), address or no address
#        - `credential` and `credentials` as field names, and a signed token
#          (three runs of base64url, the first two beginning eyJ) under ANY name
#        - on a line tagged [MASTER_OTP], [MFA_REQUIRED], [TRUSTED_DEVICE] or
#          [ADMIN_ACCESS]: the address after email= or by=, written as its first
#          letter and its domain (a*****@example.com)
#   2  THE SERVICE LOG NO LONGER KEEPS THE BODY OF AN INTERNAL ANSWER
#      (helpers/numbersRound3.js: redactedFormat, which every service logger
#      already ends in). Each line is made again before it is redacted: a list
#      is written as "[list of N]", a text over 300 characters is redacted and
#      THEN cut with "...[cut: N characters in all]", an object deeper than four
#      levels or wider than forty fields is summarised - so a line that was
#      2.8 MB is under 300 characters. What a line says about the call - its
#      message, the address called, the status, an error's message and stack -
#      is kept whole.
#      ONE SWITCH, in default-api's .env (a restart reads it):
#        SERVICE_LOG_BODIES   `full` writes whole answers again (still through
#                             the redaction, and up to the ceiling of item 3).
#                             Anything else - and NOT SET, which is how this
#                             patch arrives - is the summary.
#      WHO LOSES WHAT BY THE DEFAULT: anybody who reads combined-<date>.log or
#      errors-<date>.log (on the host, or through the back office's log viewers
#      at /api/logs and /api/didw/logs) TO SEE WHAT AN INTERNAL SERVICE
#      ANSWERED - which rows a list held, a long text, the inside of a deep
#      object, the items of a list inside an error's answer. They now see how
#      many rows, how long, and which fields. To see an answer whole while
#      chasing a fault: SERVICE_LOG_BODIES=full, restart, reproduce, and take
#      the line out again.
#   3  A CEILING: A LOG ENTRY LONGER THAN 256 kB IS NOT SEARCHED, AND NOT KEPT.
#      The request logger runs the rules on the event loop, on whatever a
#      request carried, BEFORE anybody has signed in - and default-api accepts
#      5 MB of JSON. Two of the new rules, and one the live helper has had all
#      along, took time that grew out of hand on text made for it (a 200 kB
#      body held the service for eight seconds). Every rule is now ONE search
#      with a fixed replacement that reads a name once, and is held to a time
#      by a test that runs each of them on 5 MB of text made to be slow
#      (fax-settlement/test/redaction-timing.test.cjs: none may take more than
#      500 ms). THAT TEST IS A LIST of the texts somebody thought of - the
#      second review found one the first list did not have - so what is
#      promised does not rest on it: an entry longer than 256 kB is written as
#      "[withheld: N bytes, too long to scan]" and nothing of it, and the whole
#      redaction of any text at that length takes a few tens of milliseconds
#      (250 ms allowed). The scrub of logs already on disk has no ceiling; its
#      rules try nothing twice, so its time grows with the length of a line
#      and not its square - about half a second for a line of 5 MB. The summary of item 2 is made BEFORE
#      this: an ordinary large answer is summarised to a short line, not
#      withheld. WHO LOSES WHAT: in the request log, a request whose body and
#      answer together are longer than that (a large list's answer; a handful
#      a day) leaves that marker and WHICH REQUEST IT WAS - the time, the
#      method, the address without its query, the status, read from the head
#      the logger itself made - and nothing of either body; and with
#      SERVICE_LOG_BODIES=full, a whole answer longer than that is not kept
#      either.
#   4  THE LINES IN pm2's LOG that named a person by their whole address or
#      telephone number write the first letter and the domain, or the last four
#      digits, instead (twelve edited files, 27 lines; log-redaction/
#      patch_dist.py lists them): [MASTER_OTP], [MFA_REQUIRED],
#      [TRUSTED_DEVICE], [ADMIN_ACCESS], [company-self], invitations that
#      failed, a queue alert that could not be delivered, [SMS_OFF],
#      [SMS_BLOCKED], [SMS_KEYWORD], [SMS_NOTIFY], [SMS_OPTOUT], missed-call,
#      voicemail-process. The device, the ip and the time stay, so a use of the
#      support code is still traceable to a sign-in; the rows in the database
#      keep who it was. EVERY ONE OF THOSE CALLS IS GUARDED: if the helper on
#      the tree is an earlier copy with no such function - another patch's
#      --restore can put one back - the line writes a fixed mask and carries
#      on. It cannot throw. (NOT touched: the lines of the nightly job and of
#      the number orders that write one of the COMPANY'S OWN numbers.)
#
# HOW THE FIX REACHES THE LIVE TREE. Items 1 and 2 are in two helpers the third
# round installed (apply-numbers-round-3.sh). Its patcher installs helpers BY
# CONTENT, so they need no new cut of that round and no re-apply of it: this
# patch's patcher brings every helper of the third round whose copy on the tree
# is older than this checkout's up to date - exactly what that round's own
# patcher would install - keeps the original of each, and afterwards that
# patcher finds nothing to do. (So does apply-number-ageing.sh: whichever of the
# two is applied first from this checkout brings the helpers, items 1 and 2
# with them.) Item 3 is three edits of its own, with their own marker
# (MCM_LOG_REDACTION_V1) and cut stamp.
#
#   bash server/services-104/apply-log-redaction.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-log-redaction.sh --apply    # also patch the live files and restart default-api
#
# IT GOES ON TOP OF THE THIRD ROUND - this checkout's cut of it. On live files
# that do not carry it --apply refuses and changes nothing. Number ageing, the
# back office's API (both rounds) and the plan-id fix may be on the tree or not,
# and go on before this or after it: log-redaction/test/patch-tree.test.sh
# proves the orders on a copy each run.
#
# THE REST OF THE FIX IS NOT THIS SCRIPT (each is one command; say so to whoever
# installs it):
#
#   the SMS service   bash server/services-104/install-sms-api-fax.sh --apply
#                     Its copy of the same rules (sms-api-fax/src/helpers/
#                     requestLogRedaction.ts) is part of its ONE webpack bundle:
#                     a rule change there is a rebuild of the bundle, and that
#                     script is the rebuild. It restarts sms-api.
#   c and d           bash server/services-104/install-log-rotation.sh --apply
#                     (dist/logs/ under the daily job and the owner-only modes;
#                     restarts nothing), and then
#                     bash server/services-104/install-log-rotation.sh --scrub-old --apply
#                     which masks what is ALREADY in the logs - api.log and
#                     today's files in place, without losing a line, pm2's own
#                     log of the two services included. Run it AFTER this script
#                     and the SMS one: a file scrubbed in place is only as clean
#                     as the logger that goes on writing to it.
#
# WHAT THE BARE RUN DOES, all of it on a copy:
#   - patches a copy of the live dist/ and checks every file parses
#   - runs the rules' tests, and this patch's tests on the copy: the real
#     service files with their own winston loggers, the real request logger,
#     morgan through the installed stream, and the edited lines as the installed
#     files write them - each gap with its negative control
#   - what the patcher leaves when it is killed at each of its steps, what
#     --restore will and will not put back, and this patch with number ageing
#     and the back office's two rounds in six orders
#   - runs THE OTHER PATCHES' OWN CHECKS against the copy that carries this
#     patch - apply-numbers-round-3.sh, apply-back-office-api.sh,
#     apply-back-office-api-2.sh and apply-plan-id-fix.sh, each with no argument,
#     and number ageing's tests if the tree carries it - so that this patch
#     cannot quietly undo something of theirs
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back, the script
# restores the files it changed and restarts again by itself.
#
# IF THE PATCHER DOES NOT FINISH on the live tree - it stops, fails or is
# killed part-way - every file it had changed is put back before this script
# stops, and nothing is restarted (numbers-round-3/patch-tree.sh, handed this
# patch's patcher; proved on a copy, with a patcher killed at every one of its
# steps, by log-redaction/test/patch-tree.test.sh).
#
# A TREE THAT CARRIES ANOTHER CUT OF THIS PATCH is refused, loudly, and nothing
# is written. Put the originals back first - `python3
# log-redaction/patch_dist.py <dist> --restore <stamp>`, the stamp being the one
# in the *.bak-logredaction-<stamp> names that apply left - then run this again.
# Only the helpers changing is not another cut: they are compared by content
# and installed again.
#
# BACKING OUT puts the twelve edited files and the helpers this apply brought
# back as they were (the script prints the line). It takes nothing of another
# patch with it: a file another patch has written since is left alone, and said.
# The helpers are then the earlier ones - the gaps are open again - until the
# next apply of this script, of number ageing or of the third round from this
# checkout brings them again (each of the three says so when it does). A stamp
# no apply ever had is an error, not "restored". THE ORDER, when other patches
# are on the tree: this patch may come off in any order - its edited lines run
# with whatever copy of the helper is there - but the third round itself comes
# off only after this patch (two of the files this edits are that round's). To have whole answers in the service log without
# backing anything out: SERVICE_LOG_BODIES=full.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the scripts
# then, in order: purchase rules, settlement, licence, the third round, the back
# office's API (two rounds), the plan-id fix, number ageing, this.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/log-redaction"
ROUND3="$HERE/numbers-round-3"
SETTLEMENT="$HERE/fax-settlement"
AGEING="$HERE/number-ageing"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$RULES/test/patched-logs.test.cjs" ] && [ -f "$RULES/test/patch-tree.test.sh" ] && [ -f "$RULES/test/lines.cjs" ] \
  && [ -f "$RULES/test/notice.test.sh" ] && [ -f "$RULES/restore-tree.sh" ] && [ -f "$RULES/summary-notice.sh" ] && [ -f "$SETTLEMENT/test/redaction-timing.test.cjs" ] && [ -f "$SETTLEMENT/test/not-less.cjs" ] \
  && [ -f "$ROUND3/patch_dist.py" ] && [ -f "$ROUND3/patch-tree.sh" ] && [ -f "$ROUND3/numbersRound3.js" ] \
  && [ -f "$SETTLEMENT/requestLogRedaction.js" ] && [ -f "$SETTLEMENT/test/redaction.test.cjs" ] \
  && [ -f "$HERE/apply-numbers-round-3.sh" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $ROUND3, $SETTLEMENT or $LIVE"

# restore_tree and patch_tree: how a tree is patched, and put back if the
# patcher does not finish. They are the third round's two functions, unchanged;
# they act with whichever patcher this variable names - here, this patch's.
NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=numbers-round-3/patch-tree.sh
. "$ROUND3/patch-tree.sh"
# ...with this patch's restore_tree: a stamp under which nothing was ever kept
# is, for this script, "nothing to put back" (log-redaction/restore-tree.sh).
# shellcheck source=log-redaction/restore-tree.sh
. "$RULES/restore-tree.sh"
# What is said, before and after, when an apply brings the helpers that change
# what the logs keep (the same words apply-number-ageing.sh and
# apply-numbers-round-3.sh say).
NOTICE_HERE="$HERE"
# shellcheck source=log-redaction/summary-notice.sh
. "$RULES/summary-notice.sh"

PATCHED_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
HELPER_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$HELPER_FILES" ] || die "the patch could not say which files it touches"

say "what this changes in what default-api does"
echo "   What it WRITES TO ITS LOGS, and nothing else - no request is answered differently:"
echo "   - A stored document's address in the platform's internal forms (direct/<company>/fax|video_recording/<file>, and"
echo "     <company's id>/fax|video_recording/<file> with nothing before it), the document's name beside it, and a stored"
echo "     fax's name are masked in every log default-api writes."
echo "   - The \`credential\` of a sign-in with Google, and a signed token under any name, are masked."
echo "   - THE SERVICE LOG (combined-<date>.log, errors-<date>.log) NO LONGER KEEPS THE BODY OF AN INTERNAL ANSWER:"
echo "     a list is written as \"[list of N]\", a long text is redacted, cut, and says how long it was. The message, the"
echo "     address called, the status and an error's message and stack are kept whole. SERVICE_LOG_BODIES=full in .env, and a"
echo "     restart, writes whole answers again - for somebody chasing a fault who needs to see what a service answered."
echo "   - A LOG ENTRY LONGER THAN 256 kB IS NOT SEARCHED AND NOT KEPT: it is written as its length. A request cannot hold"
echo "     the service by what it sends to be logged; in the request log, a request whose bodies are longer than that leaves"
echo "     its length and which request it was (time, method, address without its query, status) - nothing of either body."
echo "   - The lines default-api writes straight to pm2's log name a person by the first letter of their address and its"
echo "     domain, or the last four digits of their number: \"[MASTER_OTP] bypass used\", the sign-in's and the settings'"
echo "     other lines, invitations, queue alerts, the lines about texts, missed calls and voicemail (27 lines in all)."

say "1. is the third round on the live files, and what would change"
# The third round's own patcher says whether the live files carry it - this
# checkout's cut of it, whole. Its helpers are brought up to date by THIS
# patch: one of them still to be installed does not make the third round
# absent - unless the file is not there at all.
python3 "$ROUND3/patch_dist.py" "$LIVE/dist" --check > "$WORK/round3.check" 2> "$WORK/round3.err"; ROUND3_RC=$?
ROUND3_LIVE=0
OURS_TO_BRING=""
case $ROUND3_RC in
  0) OTHER=0
     while IFS= read -r line; do
       rel="${line#   would install: }"
       if [ "$rel" != "$line" ] && [ -f "$LIVE/dist/$rel" ] && case " $HELPER_FILES " in *" $rel "*) true ;; *) false ;; esac; then
         OURS_TO_BRING="$OURS_TO_BRING $rel"
       else
         OTHER=$((OTHER + 1))
       fi
     done < <(grep 'would' "$WORK/round3.check")
     if [ $OTHER = 0 ]; then
       ROUND3_LIVE=1
       echo "   the live files carry the third round, this checkout's cut of it${OURS_TO_BRING:+ (this patch brings up to date:$OURS_TO_BRING)}"
     else
       echo "   the live files do NOT yet carry the third round ($OTHER files of it are still to be written)."
     fi ;;
  4) echo "   the live files do NOT yet carry the third round, nor the three fax patches it stands on." ;;
  5) echo "   the live files carry ANOTHER cut of the third round than this checkout's:" ; sed 's/^/     /' "$WORK/round3.err" | cut -c1-400 ;;
  *) cat "$WORK/round3.err" >&2; die "the third round's patcher cannot read the live files, so no copy can be made to test on. Nothing was changed." ;;
esac
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
case $LIVE_RC in
  0) cat "$WORK/live.check" ;;
  4) [ $ROUND3_LIVE = 0 ] || { cat "$WORK/live.err" >&2; die "the live files carry the third round but not everything this patch stands on. Nothing was changed."; } ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac
# Would this apply bring the helpers that change what the logs keep? Then it is
# said here, and again when it is done.
LOGS_CHANGE=0
if [ $LIVE_RC = 0 ] && grep -qE 'would install: helpers/(requestLogRedaction|numbersRound3)\.js' "$WORK/live.check" && logs_change_arrives "$LIVE/dist"; then LOGS_CHANGE=1; fi
[ $LOGS_CHANGE = 0 ] || logs_change_notice "$LIVE"
if [ $ROUND3_LIVE = 0 ]; then
  [ $ROUND3_RC = 5 ] && die "the third round on the live files is another cut than this checkout's, so this patch cannot be tested or applied on it from here. Bring the third round up to date first (apply-numbers-round-3.sh says how). Nothing was changed."
  echo "   This run tests a COPY with the third round put on it first. --apply here will refuse until"
  echo "   apply-numbers-round-3.sh --apply has been run."
fi

say "2. patch a copy and test the copy"
# The code only: the log files default-api keeps inside dist/ (dist/logs/) are
# not copied anywhere.
mkdir "$WORK/api" && cp -a "$LIVE/dist" "$WORK/api/dist" && rm -rf "$WORK/api/dist/logs" && ln -s "$LIVE/node_modules" "$WORK/api/node_modules" || die "could not copy $LIVE/dist"
D="$WORK/api/dist"
if [ $ROUND3_LIVE = 0 ]; then
  python3 "$ROUND3/patch_dist.py" "$D" > /dev/null 2> "$WORK/round3.copy.err" || { cat "$WORK/round3.copy.err" >&2; die "the third round could not be put on the copy, so there is nothing to test this patch on. Nothing was changed."; }
  echo "   the third round is on the copy"
fi
# The copy as it stands before this patch: what the patcher is killed on, below.
cp -a "$D" "$WORK/before" || die "could not keep a copy of the tree before this patch"
# What the other patchers say about the tree before this patch: they must say
# the same about it afterwards - bar the third round's helpers, which this
# patch brings up to date and number ageing's patcher would have brought too.
HELPER_LINES=$(for rel in $HELPER_FILES; do printf '   would install: %s\n' "$rel"; done)
others_say() { python3 "$HERE/$1/patch_dist.py" "$2" --check 2>&1 | grep -vxF "$HELPER_LINES"; }
OTHER_PATCHERS=""
for other in number-ageing back-office-api back-office-api-2 plan-id-fix; do
  [ -f "$HERE/$other/patch_dist.py" ] || continue
  OTHER_PATCHERS="$OTHER_PATCHERS $other"
  others_say "$other" "$WORK/before" > "$WORK/$other.before"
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
  others_say "$other" "$D" > "$WORK/$other.after"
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
# The rules as written here; the copy's helpers are these very files (the last
# of this patch's tests compares them byte for byte).
run "the rules:" rules node --test "$SETTLEMENT/test/redaction.test.cjs"
# How long each rule takes on text made to be slow - of the helper AS INSTALLED
# on the copy: every rule on every piece at 1 MB and 5 MB (none over 500 ms),
# and the whole redaction at the ceiling.
run "each rule's time on text made to be slow:" timing env REDACTION_HELPER="$D/helpers/requestLogRedaction.js" REDACTION_TIMING_TABLE=1 node --test "$SETTLEMENT/test/redaction-timing.test.cjs"
grep -E '^# \\?#? ?the whole redaction at the ceiling' "$WORK/timing.out" | sed -E 's/^# \\?#? ?/     (/; s/$/)/' | head -1
# This patch's tests, on the copy: the real service files and their loggers,
# the real request logger, morgan through the installed stream, the edited
# lines as the installed files write them.
run "what the logs hold, gap by gap:" logs env LOG_REDACTION_DIST="$D" node --test "$RULES/test/patched-logs.test.cjs"
# THE NEGATIVE CONTROL: the same, on the tree as it is before this patch. Every
# test of a gap must fail there; the one that passes is the one that says what
# must NOT change (an error's line is kept whole).
python3 "$RULES/patch_dist.py" "$WORK/before" --check > "$WORK/before.check" 2> /dev/null
if grep -q 'would' "$WORK/before.check"; then
  mkdir "$WORK/control" && cp -a "$WORK/before" "$WORK/control/dist" && ln -s "$LIVE/node_modules" "$WORK/control/node_modules" || die "could not make the copy the control runs on"
  LOG_REDACTION_DIST="$WORK/control/dist" node --test "$RULES/test/patched-logs.test.cjs" > "$WORK/control.out" 2>&1
  CONTROL_TESTS=$(sed -n 's/^# tests //p' "$WORK/control.out"); CONTROL_FAIL=$(sed -n 's/^# fail //p' "$WORK/control.out")
  STILL_OK=$(grep -c "^ok [0-9]* - an error's line is the line it was" "$WORK/control.out")
  # A tree with none of it - no edit made, the rules' helper still the earlier
  # one - must fail every test but that one. A tree that has the helpers
  # already (number ageing was applied from this checkout) fails fewer.
  NONE_OF_IT=0
  [ "$(grep -c 'would patch' "$WORK/before.check")" = "$(echo $PATCHED_FILES | wc -w)" ] && grep -q 'would install: helpers/requestLogRedaction.js' "$WORK/before.check" && grep -q 'would install: helpers/numbersRound3.js' "$WORK/before.check" && NONE_OF_IT=1
  if [ -n "$CONTROL_TESTS" ] && [ "${CONTROL_FAIL:-0}" -ge 1 ] && [ "$STILL_OK" = 1 ] && { [ $NONE_OF_IT = 0 ] || [ "$CONTROL_FAIL" = $((CONTROL_TESTS - 1)) ]; }; then
    printf '   %-46s%s\n' "THE CONTROL: the same, BEFORE this patch:" "$CONTROL_FAIL of $CONTROL_TESTS fail, as they must; the one that says what must not change passes"
  else
    grep -E '^(ok|not ok)' "$WORK/control.out" | head -12
    die "the same tests on the tree BEFORE this patch do not fail as they must (${CONTROL_FAIL:-none} of ${CONTROL_TESTS:-none}): they prove nothing. The live files were not touched."
  fi
else
  printf '   %-46s%s\n' "THE CONTROL: the same, BEFORE this patch:" "not run - the live tree already carries the patch"
fi
# The third round's own tests of the logs, on the copy: the format every
# service logger ends in is that round's, and this patch changed it.
run "the third round's tests of the logs, on it:" r3logs env NUMBERS_ROUND3_DIST="$D" node --test "$ROUND3/test/patched-logs.test.cjs"
# What the patcher leaves when it does not finish, what --restore will and will
# not put back, a tree without the third round, a tree carrying another cut,
# and the other patches before this one and after it - on its own scratch copy
# of the tree as it was before this patch. (On a tree that already carries the
# patch there is nothing left to interrupt.)
if [ "$(python3 "$RULES/patch_dist.py" "$WORK/before" --check 2> /dev/null | grep -c 'would patch')" = "$(echo $PATCHED_FILES | wc -w)" ]; then
  run "a patcher that dies; --restore; any order:" tree bash "$RULES/test/patch-tree.test.sh" "$WORK/before"
else
  printf '   %-46s%s\n' "a patcher that dies; --restore; any order:" "not run - the live tree already carries the patch"
fi
# NOT LESS THAN BEFORE: the helper the tree has now and the one on the copy are
# given the same made texts - every secret name, written every way, in JSON, in
# escaped JSON and in an address, a made-up value in each - and wherever the
# one the tree has hid the value, the one on the copy must hide it too.
run "nothing the tree's rules hid is left:" notless node "$SETTLEMENT/test/not-less.cjs" "$WORK/before/helpers/requestLogRedaction.js" "$D/helpers/requestLogRedaction.js"
grep -E '^[0-9]+ texts of ' "$WORK/notless.out" | sed 's/^/     (/; s/$/)/' | cut -c1-200
# That the three scripts which install the helpers say what that changes.
run "what the logs keep: said before and after:" notice bash "$RULES/test/notice.test.sh" "$WORK/before" "$D"
# Number ageing's own tests, if the tree carries it: its nightly job writes its
# lines through the helper this patch brings up to date.
if [ -f "$AGEING/test/patched-ageing.test.cjs" ] && grep -qs 'MCM_NUMBER_AGEING_V1' "$D/app.js"; then
  run "number ageing's nightly job, on it:" ageing env NUMBER_AGEING_DIST="$D" node --test "$AGEING/test/patched-ageing.test.cjs"
fi
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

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
# The logs the tests above wrote beside the copy are not part of the tree.
rm -rf "$WORK/api/logs" "$D/logs"
for other in apply-numbers-round-3.sh apply-back-office-api.sh apply-back-office-api-2.sh apply-plan-id-fix.sh; do
  [ -f "$HERE/$other" ] || continue
  case "$other" in
    apply-numbers-round-3.sh)   label="the third round's own checks, on this copy:"; least=20 ;;
    apply-back-office-api.sh)   label="the back office API's own checks, on it:"; least=2 ;;
    apply-back-office-api-2.sh) label="...its second round's own checks, on it:"; least=2 ;;
    *)                          label="the plan-id fix's own checks, on it:"; least=2 ;;
  esac
  DEFAULT_API_DIR="$WORK/api" bash "$HERE/$other" > "$WORK/$other.out" 2>&1; OTHER_RC=$?
  OTHER_COUNTS=$(suites_of "$WORK/$other.out") || OTHER_COUNTS=""
  if [ $OTHER_RC != 0 ] || [ -z "$OTHER_COUNTS" ] || [ "${OTHER_COUNTS%% *}" -lt $least ]; then
    grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/$other.out" | head -60
    die "$other's own checks do NOT pass on a copy that carries this patch (no argument: exit $OTHER_RC). The live files were not touched."
  fi
  set -- $OTHER_COUNTS
  LEFT_OUT=$(sed -n 's/^ *(\([0-9]*\) tests of the earlier stock rule left out.*/\1/p' "$WORK/$other.out" | head -1)
  printf '   %-46s%s\n' "$label" "$1 suites: # tests $2 # pass $3 # fail 0${LEFT_OUT:+ (the $LEFT_OUT tests of the earlier stock rule left out: the tree carries number ageing)}"
done

# What the switch says now, so that what --apply will mean is in front of
# whoever runs it. (Its name and value only: it is not a secret.)
setting() { { grep -E "^$1=" "$LIVE/.env" 2> /dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r"' | tr -d "'"; }
BODIES_NOW=$(setting SERVICE_LOG_BODIES)
BODIES_WILL=$(SERVICE_LOG_BODIES_NOW="$BODIES_NOW" node -e 'process.stdout.write(require(process.argv[1]).serviceLogBodies(process.env.SERVICE_LOG_BODIES_NOW))' "$D/helpers/requestLogRedaction.js" 2> /dev/null) \
  || die "what SERVICE_LOG_BODIES comes to could not be worked out by the helper on the copy. The live files were not touched."
say "the switch, as $LIVE/.env has it"
echo "   SERVICE_LOG_BODIES=$([ -n "$BODIES_NOW" ] && printf '%s' "$BODIES_NOW" | cut -c1-20 || echo '(not set)')   -> $([ "$BODIES_WILL" = full ] && echo 'WHOLE answers of internal calls are written to the service log (still through the redaction)' || echo 'the service log keeps a summary of an internal answer - a list as its length - and never its rows')"

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  [ $ROUND3_LIVE = 1 ] || echo "   (--apply will refuse until apply-numbers-round-3.sh --apply has been run.)"
  exit 0
fi
[ $ROUND3_LIVE = 1 ] || die "the live files do not carry the third round. Run apply-numbers-round-3.sh --apply first: this patch brings that round's helpers up to date and edits a file it edited. Nothing was changed."
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "3. applying to the live files"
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
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-logredaction-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP - and check with: python3 $RULES/patch_dist.py $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-logredaction-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how). DO NOT RESTART default-api until they are."; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, is it what it was, and does its access log keep the probe's values out?"
# Made-up values, in the address of a route that refuses anybody not signed
# in: one under the name `credential`, a signed token under a name nothing
# would guess, and a document's address in the platform's internal form. The
# access log writes one line per request, so the line must appear - and must
# carry none of the three. (default-api before this patch writes all three.)
PROBE_ID="mcmprobe$STAMP"
PROBE_VALUE="probe-value-$STAMP-$RANDOM"
PROBE_TOKEN="eyJwcm9iZS1oZWFkZXI.eyJwcm9iZS1ib2R5LTEyMzQ1.probe-$STAMP-$RANDOM"
PROBE_FILE="sheet-$RANDOM-$RANDOM.pdf"
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "${2:-POST}" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/fax/list?probe=$PROBE_ID&credential=$PROBE_VALUE&seen=$PROBE_TOKEN&doc=direct/mcmprobe/fax/$PROBE_FILE")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
RESTARTS_THEN=$(restarts)
sleep 6
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
RESTARTS_NOW=$(restarts)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s   restarts since it came up: $(( ${RESTARTS_NOW:-0} - ${RESTARTS_THEN:-0} ))"
# With no session each of these is refused before its handler is reached: 401
# says the route is there and behind sign-in, as it was.
ROUTES_OK=1
for route in "GET /api/did/pending-release" "POST /api/fax/send" "POST /api/media/upload/url" "POST /api/logout"; do
  set -- $route
  answer=$(probe "$2" "$1")
  echo "   $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
PLANS_AFTER=$(plan_ids)
PLANS_OK=0
[ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && PLANS_OK=1
echo "   GET /api/plan/list with no session: ${PLANS_AFTER%% *} plans, $([ $PLANS_OK = 1 ] && echo 'the same ones, in the same order, as before' || echo 'NOT the ones it returned before')"
LOGGED=0; LEAKED=0
grep -a -F -q "probe=$PROBE_ID" "$LIVE/logs/api.log" 2>/dev/null && LOGGED=1
for value in "$PROBE_VALUE" "$PROBE_TOKEN" "$PROBE_FILE"; do
  grep -a -F -q -- "$value" "$LIVE/logs/api.log" 2>/dev/null && LEAKED=1
done
echo "   the probe request is in the access log: $([ $LOGGED = 1 ] && echo yes || echo NO)   one of its three made-up values is in the access log: $([ $LEAKED = 1 ] && echo YES || echo no)"
STILL=0
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check 2>&1 | grep -qE 'would|STOPPING' || STILL=1
echo "   the live files carry this patch, whole: $([ $STILL = 1 ] && echo yes || echo NO)"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
[ "${RESTARTS_NOW:-x}" = "${RESTARTS_THEN:-y}" ] || ALIVE=0
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $PLANS_OK = 1 ] && [ $LOGGED = 1 ] && [ $LEAKED = 0 ] && [ $STILL = 1 ]; then
  say "DONE - the log redaction's gaps are closed in default-api"
  echo
  echo "From now on default-api writes no stored document's internal address, no sign-in \`credential\` and no signed"
  echo "token to any of its logs, searches no log entry longer than 256 kB (it writes its length), and names nobody by"
  echo "their whole address or number on the lines it writes straight to pm2's log."
  echo
  if [ $LOGS_CHANGE = 1 ]; then logs_change_notice "$LIVE" installed; echo; fi
  if [ "$BODIES_WILL" = full ]; then
    echo "SERVICE_LOG_BODIES=full IS SET in $LIVE/.env: the service log still keeps the WHOLE answer of every internal"
    echo "call (through the redaction). Take the line out, and pm2 restart default-api, to keep summaries only."
  elif [ $LOGS_CHANGE = 0 ]; then
    echo "THE SERVICE LOG KEEPS A SUMMARY OF AN INTERNAL ANSWER, NOT ITS BODY (a list as \"[list of N]\"). Somebody who"
    echo "needs to see what a service answered while chasing a fault: SERVICE_LOG_BODIES=full in $LIVE/.env, then"
    echo "pm2 restart default-api - and take the line out again afterwards."
  fi
  echo
  echo "WHAT IS ALREADY IN THE LOGS is not changed by this. Next, in this order:"
  echo "  bash $HERE/install-sms-api-fax.sh              # then --apply: the SMS service's copy of the rules (a rebuild of its bundle; restarts sms-api)"
  echo "  bash $HERE/install-log-rotation.sh             # then --apply: dist/logs/ under the daily job and the owner-only modes (restarts nothing)"
  echo "  bash $HERE/install-log-rotation.sh --scrub-old # then --scrub-old --apply: masks what the logs already hold, api.log and today's files in place"
  echo
  echo "To back out:"
  echo "  python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP && pm2 restart default-api"
  echo "  (puts every *.bak-logredaction-$STAMP original back over its file: the twelve edited files, and the third"
  echo "  round's helpers as they were before this apply. A file another patch has written since is left alone, and"
  echo "  said. The next apply of this script, of number ageing or of the third round from this checkout brings the"
  echo "  helpers again.)"
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api. DO NOT RESTART it before that."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
