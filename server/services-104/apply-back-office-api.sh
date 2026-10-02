#!/usr/bin/env bash
# The read-only API the provider's back office needs to show plans, add-ons, a
# company's plan, the number stock and fax lines properly. The specification is
# docs/BACK-OFFICE-PLANS.md, "What the admin API adds"; the numbers below are
# its items. default-api exists only as compiled dist/, patched in place.
#
# WHAT IT ADDS - every answer for the provider's administrator only, and every
# one of them a view: nothing here writes to the database, and the carrier and
# the SMS service are only asked questions.
#
#   1  POST /api/admin/plan/list (existing): each plan also says how many
#      companies are on it (companies_count, companies_active_count), whether
#      the signed-out plan list returns it and why not (on_pricing_page:
#      { shown, reason }), and how it sells each add-on - the public list's own
#      cell with the setting stored for that plan beside it (addons[].override,
#      override_price). The companies are counted in ONE grouped statement for
#      the page and the settings read in one.
#        controllers/Admin/PlansController.js
#      "Shown" is not a second copy of the rule: the signed-out list
#      (GET /api/plan/list) now asks helpers/backOffice what "for sale" means,
#      and the back office holds that same object against each plan's row. The
#      statement the public list sends is the one it sent before.
#        controllers/PlanController.js
#   2  POST /api/admin/addon/list (existing): each add-on also says whether it
#      DOES anything (does_something) - a switch some code reads, or a reader
#      of what companies hold. False is an add-on that can be bought and
#      changes nothing.
#        controllers/Admin/AdminAddonController.js
#   3  POST /api/admin/company-ops/overview { company_uuid } (new): what the
#      company is on, what it holds, what it will be billed next - by the very
#      function the tenant's own current-plan answer calls - a plan change that
#      is waiting, and the last twenty things administrators did to it.
#   4  POST /api/admin/fax/lines { company_uuid?, state?, search?, page?, limit? }
#      (new): every fax line on the platform - live, released and waiting out
#      its 30 days, or gone - with the company, the person, the licence behind
#      it and this month's pages. One statement for the lines; the SMS service
#      asked once for each company on the page, and the list still answered
#      when it cannot be asked (the figures are then null). No document, file
#      name, address or fax content is in the answer.
#   5  POST /api/admin/fax/lines/carrier { uuid } (new): what the carrier says
#      about one line, looked up by its number when somebody asks; 502 and a
#      sentence when the carrier cannot be asked - never a guess.
#        controllers/Admin/BackOfficeController.js   new: the three handlers
#        routers/Admin/faxLinesRoute.js              new
#        routers/Admin/companyOverviewRoute.js       new
#        routers/Admin/index.js                      the two routers, each mounted
#                                                    behind AdminMiddleware (and
#                                                    every route in them carries
#                                                    it itself, first)
#   6  GET /api/admin/did/inventory/list (existing): each number also says
#      whether it is a fax line (is_fax_line) and, while it is on a company's
#      account, who it is sold to (sold_to). Its `state`, `stage` and `status`
#      are left exactly as they were.
#        controllers/Admin/DidController.js
#
#   helpers/backOffice.js, helpers/backOfficeStore.js   new: the decisions,
#                                                       and the reads they need
#
# THE SECOND ROUND is apply-back-office-api-2.sh (MCM_BACK_OFFICE_API_V2), which
# goes on top of this and leaves it in place. Four of the files this script
# installs - the two helpers, the controller and the fax router - have ONE
# source, this patch's folder, and were brought up to date for that round:
# both patchers compare them by content. So on a tree that was patched before
# the second round, this script reports those four as "would install"; run the
# second round's script, which installs them and makes its three edits in one
# go. (Run here instead, --apply installs the four and nothing else: they work
# with this patch's five edits as they are.) Since that round the companies on
# a plan are counted across the platform, whichever organisation the back
# office is open for.
#
#   bash server/services-104/apply-back-office-api.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-back-office-api.sh --apply    # also patch the live files and restart default-api
#
# IT GOES ON TOP OF THE THIRD ROUND (apply-numbers-round-3.sh). It calls that
# round's helpers and edits two files that round edits. On live files that do
# not carry the third round - this checkout's cut of it, whole - --apply
# refuses and changes nothing. The bare run still tests everything: it puts
# the third round on its COPY first, and says so.
#
# WHAT THE BARE RUN DOES, all of it on a copy:
#   - patches a copy of the live dist/ (the third round first, if the live
#     files do not carry it) and checks every file parses
#   - runs this patch's tests on the copy, and what the patcher leaves when it
#     is killed at each of its steps
#   - runs THE THIRD ROUND'S OWN CHECKS - apply-numbers-round-3.sh, with no
#     argument - against the copy that carries this patch, so that this patch
#     cannot quietly undo something of that round
#   - asks this server's own database the new SELECT statements (and nothing
#     else: back-office-api/test/live-statements.cjs loads no model, sends
#     nothing that is not a plain SELECT, reads five rows at most and prints
#     no row), so that a column that is not there is found now
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back, a new route is
# not behind the administrator's guard, or the signed-out plan list no longer
# returns the plans it returned before, the script restores the files it
# changed and restarts again by itself.
#
# IF THE PATCHER DOES NOT FINISH on the live tree - it stops, fails or is
# killed part-way - every file it had changed is put back before this script
# stops, and nothing is restarted (numbers-round-3/patch-tree.sh, handed this
# patch's patcher; proved on a copy, with a patcher killed at every one of its
# steps, by back-office-api/test/patch-tree.test.sh in step 2).
#
# A TREE THAT CARRIES ANOTHER CUT OF THIS PATCH is refused, loudly, and nothing
# is written. Put the originals back first - `python3
# back-office-api/patch_dist.py <dist> --restore <stamp>`, the stamp being the
# one in the *.bak-backoffice-<stamp> names that apply left - then run this
# again. Only the new files changing is not another cut: they are compared by
# content and installed again.
#
# BACKING OUT HAS AN ORDER: THIS PATCH FIRST, THEN the third round - never the
# third round alone. This patch's kept originals of the two shared files ARE
# the third round's files, and its helpers call the third round's. (If the
# third round is put back or cut again under it all the same, --restore here
# leaves those two files alone and says so; see back-office-api/patch_dist.py.)
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the
# scripts then, in order: purchase rules, settlement, licence, the third
# round, this.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/back-office-api"
ROUND3="$HERE/numbers-round-3"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$RULES/backOffice.js" ] && [ -f "$RULES/backOfficeStore.js" ] && [ -f "$ROUND3/patch_dist.py" ] && [ -f "$ROUND3/patch-tree.sh" ] \
  && [ -f "$HERE/apply-numbers-round-3.sh" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $ROUND3 or $LIVE"

# restore_tree and patch_tree: how a tree is patched, and put back if the
# patcher does not finish. They are the third round's two functions, unchanged;
# they act with whichever patcher this variable names - here, this patch's.
NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=numbers-round-3/patch-tree.sh
. "$ROUND3/patch-tree.sh"
# round3_state: whether a tree carries the third round - its edits, by this
# checkout's cut. A helper of it that a later patch (number ageing, the log
# redaction) brings up to date and has not yet installed is "behind", not
# "absent".
[ -f "$RULES/round3-state.sh" ] || die "missing $RULES/round3-state.sh"
# shellcheck source=back-office-api/round3-state.sh
. "$RULES/round3-state.sh"

PATCHED_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
NEW_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$NEW_FILES" ] || die "the patch could not say which files it touches"

say "1. is the third round on the live files, and what would change"
# The third round's own patcher says whether the live files carry it - this
# checkout's cut of it: every one of its edits. (A helper of it may be a
# commit behind, waiting for the number-ageing or the log-redaction script:
# round3-state.sh.)
round3_state "$LIVE/dist" "$WORK/round3.check"
ROUND3_LIVE=0
ROUND3_WAS="$ROUND3_STATE"
case $ROUND3_STATE in
  on)        ROUND3_LIVE=1; echo "   the live files carry the third round, this checkout's cut of it" ;;
  behind)    ROUND3_LIVE=1; echo "   the live files carry the third round, this checkout's cut of it"
             echo "   ($(round3_behind_words))" ;;
  absent)    echo "   the live files do NOT yet carry the third round ($ROUND3_PENDING files of it are still to be written)." ;;
  no-ground) echo "   the live files do NOT yet carry the third round, nor the three fax patches it stands on." ;;
  other-cut) echo "   the live files carry ANOTHER cut of the third round than this checkout's:" ; sed 's/^/     /' "$WORK/round3.check.err" | cut -c1-400 ;;
  *)         cat "$WORK/round3.check.err" >&2; die "the third round's patcher cannot read the live files, so no copy can be made to test on. Nothing was changed." ;;
esac
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
case $LIVE_RC in
  0) cat "$WORK/live.check" ;;
  4) [ $ROUND3_LIVE = 0 ] || { cat "$WORK/live.err" >&2; die "the live files carry the third round but not everything this patch stands on. Nothing was changed."; } ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac
if [ $ROUND3_LIVE = 0 ]; then
  [ "$ROUND3_WAS" = other-cut ] && die "the third round on the live files is another cut than this checkout's, so this patch cannot be tested or applied on it from here. Bring the third round up to date first (apply-numbers-round-3.sh says how). Nothing was changed."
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
python3 "$RULES/patch_dist.py" "$D" > /dev/null || die "the copy could not be patched"
COUNT=0
for f in $PATCHED_FILES $NEW_FILES; do
  node --check "$D/$f" || die "$f does not parse after patching"
  COUNT=$((COUNT + 1))
done
echo "   all $COUNT files parse"
python3 "$RULES/patch_dist.py" "$D" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
# The third round's patcher must say of the copy that carries this patch what
# it said before: every edit of its own there, nothing of its own to write -
# bar a helper that is waiting for the number-ageing or the log-redaction
# script, if it was.
round3_state "$D" "$WORK/round3.after"
case $ROUND3_STATE in
  on)     echo "   the third round's patcher finds nothing to do on it either" ;;
  behind) echo "   the third round's patcher finds none of its edits to make on it either ($(round3_behind_names) still behind, as before)" ;;
  *)      cat "$WORK/round3.after" "$WORK/round3.after.err" 2> /dev/null | grep -E 'would|STOPPING' | head -8 >&2
          die "the third round's patcher would change, or refuses, a tree that carries this patch" ;;
esac

summary() { grep -E '^# (tests|pass|fail|skipped) ' "$1" | tr '\n' ' '; echo; }
FAILED=0
OUTS=""
run() { # <label> <name> <command...>
  local label="$1" out="$WORK/$2.out"; shift 2
  "$@" > "$out" 2>&1 || FAILED=1
  OUTS="$OUTS $out"
  printf '   %-46s' "$label"; summary "$out"
}
# The rules as written here, and the same file as installed on the copy.
run "the rules:" rules node --test "$RULES/test/rules.test.cjs"
run "the rules, as installed:" installed env BACK_OFFICE_HELPER="$D/helpers/backOffice.js" PLAN_WIRING_HELPER="$D/helpers/planWiring.js" FAX_LICENCE_HELPER="$D/helpers/faxLicence.js" node --test "$RULES/test/rules.test.cjs"
run "who may reach what - the administrator alone:" routes env BACK_OFFICE_DIST="$D" node --test "$RULES/test/patched-routes.test.cjs"
run "what the back office is told:" admin env BACK_OFFICE_DIST="$D" node --test "$RULES/test/patched-admin.test.cjs"
# How "is the third round on this tree" is read - a helper of it waiting for
# the number-ageing or the log-redaction script is not the third round absent - on copies of the
# tree as it was before this patch.
run "is the third round there: how that is read:" r3state bash "$RULES/test/round3-state.test.sh" "$WORK/before"
# What the patcher leaves when it does not finish, what --restore will and will
# not put back, a tree without the third round and a tree carrying another cut
# - on its own scratch copy of the tree as it was before this patch.
# (On a tree that already carries the patch, or part of it, there is nothing
# left to interrupt.)
if [ "$(python3 "$RULES/patch_dist.py" "$WORK/before" --check 2> /dev/null | grep -c 'would patch')" = "$(echo $PATCHED_FILES | wc -w)" ]; then
  run "a patcher that dies; --restore; another cut:" tree bash "$RULES/test/patch-tree.test.sh" "$WORK/before"
else
  printf '   %-46s%s\n' "a patcher that dies; --restore; another cut:" "not run - the live tree already carries the patch"
fi
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

# The third round's own checks, by its own script with NO argument, pointed at
# the copy that carries this patch: its patcher's report, its tests and the
# tests of the three patches under it. It changes nothing (no argument is its
# report-only run), and it is told where "live" is: the copy.
DEFAULT_API_DIR="$WORK/api" bash "$HERE/apply-numbers-round-3.sh" > "$WORK/round3.out" 2>&1; ROUND3_OWN_RC=$?
ROUND3_SUITES=$(grep -cE '# tests [0-9]+ # pass [0-9]+ # fail 0 ' "$WORK/round3.out")
ROUND3_FAILS=$(grep -E '# tests [0-9]+ ' "$WORK/round3.out" | grep -cvE '# fail 0 ')
if [ $ROUND3_OWN_RC != 0 ] || [ "$ROUND3_FAILS" != 0 ] || [ "$ROUND3_SUITES" -lt 20 ] || ! grep -q '^== report only' "$WORK/round3.out"; then
  grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/round3.out" | head -60
  die "the third round's own checks do NOT pass on a copy that carries this patch (apply-numbers-round-3.sh, no argument: exit $ROUND3_OWN_RC). The live files were not touched."
fi
ROUND3_TESTS=$(grep -oE '# tests [0-9]+' "$WORK/round3.out" | awk '{ total += $3 } END { print total + 0 }')
ROUND3_PASSED=$(grep -oE '# pass [0-9]+' "$WORK/round3.out" | awk '{ total += $3 } END { print total + 0 }')
printf '   %-46s%s\n' "the third round's own checks, on this copy:" "$ROUND3_SUITES suites: # tests $ROUND3_TESTS # pass $ROUND3_PASSED # fail 0"

say "3. the new statements, asked of this server's own database (SELECT only, five rows at most, no row printed)"
# Run in the live directory so that default-api's own configuration names the
# database; the code is the copy's. It loads no model.
if [ -f "$LIVE/.env" ]; then
  ( cd "$LIVE" && node "$RULES/test/live-statements.cjs" "$D" ) > "$WORK/statements.out" 2>&1; STATEMENTS_RC=$?
else
  # No configuration, no database to name: nothing is tried (default-api's own
  # fallback would knock on the local database as root).
  echo "# the database could not be reached: there is no .env in $LIVE" > "$WORK/statements.out"; STATEMENTS_RC=3
fi
case $STATEMENTS_RC in
  0) printf '   %-46s' "every statement runs, and answers in shape:"; summary "$WORK/statements.out"; STATEMENTS_OK=1 ;;
  3) echo "   the database could not be reached from here, so the statements were NOT asked:"
     grep -E '^# the database' "$WORK/statements.out" | sed 's/^# /     /'
     echo "   (--apply will refuse until they have been.)"; STATEMENTS_OK=0 ;;
  *) grep -E '^not ok' -A2 "$WORK/statements.out" | head -40
     die "a statement the back office would read with does not run on this server's database. The live files were not touched." ;;
esac

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  [ $ROUND3_LIVE = 1 ] || echo "   (--apply will refuse until apply-numbers-round-3.sh --apply has been run.)"
  exit 0
fi
[ $ROUND3_LIVE = 1 ] || die "the live files do not carry the third round. Run apply-numbers-round-3.sh --apply first: this patch calls that round's helpers and edits two of its files. Nothing was changed."
[ $STATEMENTS_OK = 1 ] || die "the new statements could not be asked of this server's database, so they are not known to run on it. Nothing was changed."
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "4. applying to the live files"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
# What the signed-out plan list returns NOW, before anything is changed: the
# plans' ids, in order. After the restart it must return the same.
plan_ids() { curl -s -m 10 "http://127.0.0.1:$PORT/api/plan/list" | python3 -c 'import sys, json
try:
    rows = json.load(sys.stdin)["data"]["result"]["rows"]
    print(len(rows), " ".join(str(row.get("uuid")) for row in rows))
except Exception:
    print("unreadable")'; }
PLANS_BEFORE=$(plan_ids)
case "$PLANS_BEFORE" in unreadable|"") die "the signed-out plan list could not be read from the running default-api before applying, so there would be nothing to compare it with afterwards. Nothing was changed." ;; esac
echo "   the signed-out plan list returns ${PLANS_BEFORE%% *} plans now"

# Defined BEFORE the patcher runs, and called if it does not finish.
restore() {
  restore_tree "$LIVE/dist" "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. By hand: python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP" >&2
  return 1
}
# shellcheck disable=SC2086
patch_tree "$LIVE/dist" "$STAMP" $PATCHED_FILES $NEW_FILES; PATCH_RC=$?
case $PATCH_RC in
  0) ;;
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-backoffice-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP - and check with: python3 $RULES/patch_dist.py $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-backoffice-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how). DO NOT RESTART default-api until they are."; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "5. is default-api up, are the routes the administrator's alone, and is the pricing page's list what it was?"
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "${2:-POST}" -H 'Content-Type: application/json' ${3:+-H "$3"} -d "${4:-{\}}" "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/admin/fax/lines")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/admin/fax/lines with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
# With no session each of these is refused before its handler is reached: 401
# says the route exists and is behind the administrator's guard. A route that
# is not there is 404. A body that the handler would refuse (422) must not be
# what an outsider is told: it is sent, and the answer must still be 401.
ROUTES_OK=1
for route in "POST /api/admin/company-ops/overview" "POST /api/admin/fax/lines" "POST /api/admin/fax/lines/carrier" \
             "POST /api/admin/plan/list" "POST /api/admin/addon/list" "GET /api/admin/did/inventory/list" "GET /api/admin/company-ops/history/0"; do
  set -- $route
  answer=$(probe "$2" "$1" "" '{"state":"everything"}')
  echo "   $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
  answer=$(probe "$2" "$1" "Authorization: Bearer not-a-session" '{"state":"everything"}')
  echo "   $route with something that is not a session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
# The plan list, as the pricing page asks for it: no session. The same plans,
# in the same order, as before this patch - and nothing of the back office in it.
PLANS_AFTER=$(plan_ids)
PLANS_OK=0
[ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && PLANS_OK=1
PUBLIC=$(curl -s -m 10 "http://127.0.0.1:$PORT/api/plan/list")
if printf '%s' "$PUBLIC" | grep -qE '"(companies_count|on_pricing_page|override)"'; then PLANS_OK=0; echo "   the signed-out plan list carries something of the back office's - it must not"; fi
echo "   GET /api/plan/list with no session: ${PLANS_AFTER%% *} plans, $([ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && echo 'the same ones, in the same order, as before' || echo 'NOT the ones it returned before')"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $PLANS_OK = 1 ]; then
  say "DONE - the back-office API is live in default-api"
  echo
  echo "The back office's screens (admin-portal/, installed by install-admin-portal.sh) read these additions; a"
  echo "build from before them goes on working, saying less."
  echo
  echo "To back out:"
  echo "  python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP && pm2 restart default-api"
  echo "  (puts every *.bak-backoffice-$STAMP original back over its file and removes the five files that were new)"
  echo "  THE ORDER MATTERS: back out THIS patch FIRST, and only THEN the third round (apply-numbers-round-3.sh"
  echo "  printed its line). Never the third round alone: this patch's helpers call that round's, and its kept"
  echo "  originals of controllers/PlanController.js and controllers/Admin/PlansController.js are that round's files."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api. DO NOT RESTART it before that."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
