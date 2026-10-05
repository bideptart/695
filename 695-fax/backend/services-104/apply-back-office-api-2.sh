#!/usr/bin/env bash
# The second round of the back office's API: what the review of the live patch
# (apply-back-office-api.sh, MCM_BACK_OFFICE_API_V1) asked for. default-api
# exists only as compiled dist/, patched in place.
#
# IT GOES ON TOP OF THE FIRST AND LEAVES IT IN PLACE. Nothing of the first patch
# is put back to make room for it: three more files are edited, and four files
# the first patch installed are brought up to date. Putting THIS patch back
# gives exactly the tree the first patch left - which is what this script does,
# by itself, if default-api does not come back as expected.
#
# WHAT IT CLOSES:
#
#   1  TWO ANSWERS THAT HANDED THE BROWSER A WHOLE ROW.
#      GET /api/admin/company/info/:uuid answered the company's whole row: the
#      payment provider's customer id (stripe_token), the name of the company's
#      own database (db_name), the row's internal id, a second copy of its
#      feature tree and the two proof columns. It answers the fields the back
#      office's screens read, by name (helpers/backOffice.companyInfo lists the
#      screens and what each reads; no screen shows a proof).
#        controllers/Admin/CompanyController.js
#      POST /api/admin/login answered the administrator's row WITH the bcrypt
#      hash of their password, and the portal keeps that answer in the
#      browser's storage. It answers the other seven fields. (Nothing else
#      answers that row: two files read the `admins` table, the sign-in and the
#      guard.)
#        controllers/Admin/Admin.js
#   2  A FAX LINE'S LICENCE SAYS WHETHER THE PLAN INCLUDES IT. An included
#      licence is stored at the list price and renewed at nothing; `licence`
#      gains `included`, asked the way the renewal asks it. `unit_price` stays
#      the stored price.
#   3  "COULD NOT BE READ" IS NOT THE SAME NULL AS "NONE". The overview's `data`,
#      the fax lines' answer and each of its rows gain `unread`: the names of
#      the parts that could not be read ([] when all were). Every key and every
#      null that was there is still there.
#   4  THE ORGANISATION. A X-ORG-ID header that is there and cannot be read -
#      blank, over 64 letters, other characters - is refused (422) on the three
#      new routes; it used to narrow nothing. And the companies on a plan are
#      counted across the platform: a plan is the platform's.
#   5  ASKING THE CARRIER. One try, waited for 8 seconds and no longer (the
#      same 502 sentence as a carrier that refuses), and ten questions a minute
#      for one administrator (429 beyond that).
#   6  A page beyond 10000 is refused (422), and whatever goes wrong inside one
#      of the three new handlers is answered in a sentence of the patch's own
#      (500) with the reason in the log - never the database's words.
#   7  THE ADMINISTRATOR'S GUARD. A session that names no administrator - no
#      uuid, or one that is not text - is not a session (401). It made the
#      lookup throw (500, with the database library's words), and `uuid: null`
#      would have matched an `admins` row whose uuid is NULL.
#        middlewares/AdminMiddleware.js
#
#   helpers/backOffice.js, helpers/backOfficeStore.js,          brought up to date
#   controllers/Admin/BackOfficeController.js,                  (2-6): ONE source,
#   routers/Admin/faxLinesRoute.js                              ../back-office-api/
#
# NOT DONE, and why: the administrator's guard still runs more than once on the
# new routes (at the mount and on the route; three times for the overview,
# whose router is a second mount on /company-ops). Running it once means either
# taking it off the mount - which adds to the third round's pinned list of
# mounts with no guard - or off the route, or teaching the guard itself to
# remember a request it has passed. None is a one-line change to the guard, so
# it is left: it costs two lookups of one row by its key.
#
#   bash server/services-104/apply-back-office-api-2.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-back-office-api-2.sh --apply    # also patch the live files and restart default-api
#
# WHY A SECOND PATCH AND NOT A NEW CUT OF THE FIRST. The first patch is live at
# cut 22b8deea0512; its patcher is not touched, so its own script goes on
# saying "already patched" of the live tree. A new cut would have had to put
# the first one back and write itself in one run - two patchers, and, if the
# new one then failed its probe, a way back to the OLD cut that the new patcher
# does not have. This patch keeps its own originals - which ARE the first
# patch's files - so its way back is one --restore, proved byte for byte on a
# copy with the patcher killed at every one of its steps.
#
# THE FOUR HELPERS HAVE ONE SOURCE, the first patch's folder: both patchers
# compare them by content. So on a tree this patch has been applied to, the
# first patch's script finds nothing to do; on a new host it installs them as
# they are now, and this patch then writes only its three edits.
#
# WHAT THE BARE RUN DOES, all of it on a copy:
#   - patches a copy of the live dist/ and checks every file parses
#   - runs the first patch's tests and this patch's on the copy; this patch's
#     tests on the tree as it is BEFORE the patch, where each must show the
#     fault (the negative control); and what the patcher leaves when it is
#     killed at each of its steps
#   - runs THE EARLIER PATCHES' OWN CHECKS against the copy that carries this
#     one - apply-back-office-api.sh (which runs apply-numbers-round-3.sh) and
#     apply-plan-id-fix.sh, each with no argument - so that this patch cannot
#     quietly undo something of theirs
#   - asks this server's own database the SELECT statements (and nothing else:
#     no model is loaded, five rows at most, no row printed)
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back, a route is not
# behind the administrator's guard, the guard does not answer a session that
# names nobody as it should (it is asked with one signed here, for no
# administrator: see guard_probe), the sign-in no longer answers, or the
# signed-out plan list is not what it was, the script restores the files it
# changed - the tree is then what the first patch left - and restarts again by
# itself. What no probe can show is that an administrator IS let through: the
# last lines ask for one to sign in while somebody watches.
#
# IF THE PATCHER DOES NOT FINISH on the live tree, every file it had changed is
# put back before this script stops, and nothing is restarted.
#
# BACKING OUT HAS AN ORDER: THIS patch first; then the first back-office patch;
# then the number-ageing patch, if it is on the tree (its own rule: that patch
# first, then the third round - never the third round alone); then the third
# round (and only then the SMS service - that script says why); then the
# plan-id fix, which went live before the third round. The last lines of an
# --apply print the commands for the patches the tree carries. Each
# patcher refuses or leaves alone what a later one has written, so the order
# cannot be got wrong silently - but it is the order.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the scripts
# then, in order: purchase rules, settlement, licence, the plan-id fix, the
# third round, the first back-office patch, this.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/back-office-api-2"
FIRST="$HERE/back-office-api"
ROUND3="$HERE/numbers-round-3"
PLANID="$HERE/plan-id-fix"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$FIRST/patch_dist.py" ] && [ -f "$FIRST/backOffice.js" ] && [ -f "$FIRST/backOfficeStore.js" ] && [ -f "$FIRST/BackOfficeController.js" ] && [ -f "$FIRST/faxLinesRoute.js" ] \
  && [ -f "$ROUND3/patch_dist.py" ] && [ -f "$ROUND3/patch-tree.sh" ] && [ -f "$HERE/apply-back-office-api.sh" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $FIRST, $ROUND3 or $LIVE"
# The limit on asking the carrier is the library default-api already limits its sign-in with.
[ -d "$LIVE/node_modules/express-rate-limit" ] || die "default-api has no express-rate-limit to limit the carrier lookup with ($LIVE/node_modules). Nothing was changed."

# restore_tree and patch_tree: how a tree is patched, and put back if the
# patcher does not finish. They are the third round's two functions, unchanged;
# they act with whichever patcher this variable names - here, this patch's.
NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=numbers-round-3/patch-tree.sh
. "$ROUND3/patch-tree.sh"
# round3_state: whether a tree carries the third round - its edits, by this
# checkout's cut. A helper of it that a later patch (number ageing, the log
# redaction) brings up to date and has not yet installed is "behind", not
# "absent" - and not a reason to stop.
[ -f "$FIRST/round3-state.sh" ] || die "missing $FIRST/round3-state.sh"
# shellcheck source=back-office-api/round3-state.sh
. "$FIRST/round3-state.sh"

PATCHED_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
HELPER_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$HELPER_FILES" ] || die "the patch could not say which files it touches"

say "1. is the first back-office patch on the live files, and what would change"
# The first patch's own patcher says whether the live files carry it - the cut
# that is live, whole. (Its helpers may differ: they are what this patch brings
# up to date.)
python3 "$FIRST/patch_dist.py" "$LIVE/dist" --check > "$WORK/first.check" 2> "$WORK/first.err"; FIRST_RC=$?
FIRST_LIVE=0
case $FIRST_RC in
  0) if grep -q 'would patch' "$WORK/first.check"; then
       echo "   the live files do NOT yet carry the first back-office patch."
     else
       FIRST_LIVE=1
       echo "   the live files carry the first back-office patch, the cut this checkout has"
     fi ;;
  4) echo "   the live files do NOT yet carry the first back-office patch, nor the third round it stands on." ;;
  5) cat "$WORK/first.err" >&2; die "the live files carry ANOTHER cut of the first back-office patch than this checkout's, so this patch cannot be tested or applied on it from here. Nothing was changed." ;;
  *) cat "$WORK/first.err" >&2; die "the first back-office patch's patcher cannot read the live files, so no copy can be made to test on. Nothing was changed." ;;
esac
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
case $LIVE_RC in
  0) cat "$WORK/live.check" ;;
  4) [ $FIRST_LIVE = 0 ] || { cat "$WORK/live.err" >&2; die "the live files carry the first back-office patch but not everything this one stands on. Nothing was changed."; } ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac
if [ $FIRST_LIVE = 0 ]; then
  echo "   This run tests a COPY with what is missing put on it first. --apply here will refuse until"
  echo "   apply-back-office-api.sh --apply has been run."
fi

say "2. patch a copy and test the copy"
mkdir "$WORK/api" && cp -a "$LIVE/dist" "$WORK/api/dist" && ln -s "$LIVE/node_modules" "$WORK/api/node_modules" || die "could not copy $LIVE/dist"
D="$WORK/api/dist"
if [ $FIRST_LIVE = 0 ]; then
  # What this patch stands on, put on the copy in its order: the third round if
  # it is not there, then the first back-office patch.
  if ! python3 "$FIRST/patch_dist.py" "$D" > /dev/null 2> "$WORK/first.copy.err"; then
    python3 "$ROUND3/patch_dist.py" "$D" > /dev/null 2> "$WORK/round3.copy.err" || { cat "$WORK/round3.copy.err" >&2; die "the third round could not be put on the copy, so there is nothing to test this patch on. Nothing was changed."; }
    python3 "$FIRST/patch_dist.py" "$D" > /dev/null 2> "$WORK/first.copy.err" || { cat "$WORK/first.copy.err" >&2; die "the first back-office patch could not be put on the copy, so there is nothing to test this patch on. Nothing was changed."; }
  fi
  echo "   the first back-office patch is on the copy"
fi
# The copy as it stands BEFORE this patch - the tree a put-back must give, the
# tree the patcher is killed on, and the tree the negative control is run on.
cp -a "$WORK/api" "$WORK/before" || die "could not keep a copy of the tree before this patch"
BEFORE_CLEAN=0
[ "$(python3 "$RULES/patch_dist.py" "$WORK/before/dist" --check 2> /dev/null | grep -c 'would patch')" = "$(echo $PATCHED_FILES | wc -w)" ] && BEFORE_CLEAN=1
python3 "$RULES/patch_dist.py" "$D" > /dev/null || die "the copy could not be patched"
COUNT=0
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$D/$f" || die "$f does not parse after patching"
  COUNT=$((COUNT + 1))
done
echo "   all $COUNT files parse"
python3 "$RULES/patch_dist.py" "$D" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
python3 "$FIRST/patch_dist.py" "$D" --check 2>&1 | grep -qE 'would|STOPPING' && die "the first back-office patch's patcher would change, or refuses, a tree that carries this patch"
# The third round's patcher: every edit of its own there, nothing of its own to
# write. A helper of it may be a commit behind - the number-ageing script or
# the log-redaction script brings it - which is said, and is not a reason to stop.
round3_state "$D" "$WORK/round3.after"
case $ROUND3_STATE in
  on)     ROUND3_NOTE="" ;;
  behind) ROUND3_NOTE="$(round3_behind_words)" ;;
  *)      cat "$WORK/round3.after" "$WORK/round3.after.err" 2> /dev/null | grep -E 'would|STOPPING' | head -8 >&2
          die "the third round's patcher would change, or refuses, a tree that carries this patch" ;;
esac
PLANID_ON=0
if [ -f "$PLANID/patch_dist.py" ] && grep -q 'MCM_PLAN_ID_V1' "$D/controllers/Admin/CompanyController.js"; then
  PLANID_ON=1
  python3 "$PLANID/patch_dist.py" "$D" --check 2>&1 | grep -qE 'would|STOPPING' && die "the plan-id fix's patcher would change, or refuses, a tree that carries this patch"
  echo "   the first back-office patch, the third round and the plan-id fix find nothing to do on it either"
else
  echo "   the first back-office patch and the third round find nothing to do on it either (the plan-id fix is not on this tree)"
fi
[ -z "$ROUND3_NOTE" ] || echo "   ($ROUND3_NOTE)"

# The back-office portal's own source, when this server or this checkout has
# it: its screens are read again for the fields they take from the company
# record.
# EVERY source there is is read - this checkout's, the back-office integration
# worktree's, and the source of the build that is deployed - and which were
# read is said.
PORTAL_SRC=""
for candidate in "$HERE/../../admin-portal/src" /root/UCAAS/worktrees/695-admin-int/admin-portal/src /home/admin-portal-695/src; do
  [ -d "$candidate" ] && PORTAL_SRC="${PORTAL_SRC:+$PORTAL_SRC:}$(cd "$candidate" && pwd)"
done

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
run "the rules:" rules node --test "$FIRST/test/rules.test.cjs"
run "the rules, as installed:" installed env BACK_OFFICE_HELPER="$D/helpers/backOffice.js" PLAN_WIRING_HELPER="$D/helpers/planWiring.js" FAX_LICENCE_HELPER="$D/helpers/faxLicence.js" node --test "$FIRST/test/rules.test.cjs"
run "who may reach what; the limit; the organisation:" routes env BACK_OFFICE_DIST="$D" node --test "$FIRST/test/patched-routes.test.cjs"
run "what the back office is told:" admin env BACK_OFFICE_DIST="$D" node --test "$FIRST/test/patched-admin.test.cjs"
run "the company record, the sign-in, the guard:" exposure env BACK_OFFICE_DIST="$D" BACK_OFFICE_PORTAL_SRC="$PORTAL_SRC" node --test "$RULES/test/patched-exposure.test.cjs"
if [ -n "$PORTAL_SRC" ]; then
  echo "     (the portal's screens were read again in: $(echo "$PORTAL_SRC" | sed 's/:/, /g'))"
else
  echo "     (no back-office portal source was found here: its screens were NOT read again - the lists in helpers/backOffice stand as written)"
fi
# How "is the third round on this tree" is read - a helper of it waiting for
# the number-ageing or the log-redaction script is not the third round absent - on copies of the
# tree as it was before this patch.
run "is the third round there: how that is read:" r3state bash "$FIRST/test/round3-state.test.sh" "$WORK/before/dist"
if [ $BEFORE_CLEAN = 1 ]; then
  # THE NEGATIVE CONTROL: the same requests, on the tree as it is before this
  # patch. Each must show the fault.
  run "THE CONTROL: the same, BEFORE this patch:" control env BACK_OFFICE_DIST="$WORK/before/dist" BACK_OFFICE_2_CONTROL=1 node --test "$RULES/test/patched-exposure.test.cjs"
  # The four helpers alone on the first patch's tree - what the first patch's
  # own script would leave if it were run instead of this one: its five edits
  # must work with them unchanged.
  cp -a "$WORK/before" "$WORK/helpers" && python3 "$FIRST/patch_dist.py" "$WORK/helpers/dist" > /dev/null || die "the first patch's patcher could not bring its helpers up to date on a copy"
  run "the helpers alone, under the first patch:" h-routes env BACK_OFFICE_DIST="$WORK/helpers/dist" node --test "$FIRST/test/patched-routes.test.cjs"
  run "  and what it is told with them:" h-admin env BACK_OFFICE_DIST="$WORK/helpers/dist" node --test "$FIRST/test/patched-admin.test.cjs"
  # What the patcher leaves when it does not finish, what --restore will and
  # will not put back, and the other patchers on a tree that carries this one.
  run "a patcher that dies; --restore; the others:" tree bash "$RULES/test/patch-tree.test.sh" "$WORK/before/dist"
else
  printf '   %-46s%s\n' "THE CONTROL, the helpers alone, the patcher:" "not run - the live tree already carries the patch"
fi
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

# The earlier patches' own checks, by their own scripts with NO argument,
# pointed at the copy that carries this patch. Neither changes anything (no
# argument is its report-only run), and each is told where "live" is: the copy.
# The first back-office patch's script runs the third round's inside it.
DEFAULT_API_DIR="$WORK/api" bash "$HERE/apply-back-office-api.sh" > "$WORK/first.out" 2>&1; FIRST_OWN_RC=$?
if [ $FIRST_OWN_RC != 0 ] || ! grep -q '^== report only' "$WORK/first.out" || grep -qE '# fail [1-9]' "$WORK/first.out" || ! grep -q "the third round's own checks, on this copy:" "$WORK/first.out"; then
  grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/first.out" | head -60
  die "the first back-office patch's own checks (and the third round's, which it runs) do NOT pass on a copy that carries this patch (apply-back-office-api.sh, no argument: exit $FIRST_OWN_RC). The live files were not touched."
fi
FIRST_SUITES=$(grep -cE '^   .*# tests [0-9]+ # pass [0-9]+ # fail 0' "$WORK/first.out")
printf '   %-46s%s\n' "the first patch's own script, on this copy:" "passes ($((FIRST_SUITES - 1)) suites of its own)"
printf '   %-46s%s\n' "the third round's own checks, on this copy:" "$(sed -n "s/^   the third round's own checks, on this copy: *//p" "$WORK/first.out")"
if [ $PLANID_ON = 1 ] && [ -f "$HERE/apply-plan-id-fix.sh" ]; then
  DEFAULT_API_DIR="$WORK/api" bash "$HERE/apply-plan-id-fix.sh" > "$WORK/planid.out" 2>&1; PLANID_OWN_RC=$?
  if [ $PLANID_OWN_RC != 0 ] || ! grep -q '^== report only' "$WORK/planid.out" || grep -qE '# fail [1-9]' "$WORK/planid.out"; then
    grep -E 'STOPPING|^not ok|# fail [1-9]' -A6 "$WORK/planid.out" | head -40
    die "the plan-id fix's own checks do NOT pass on a copy that carries this patch (apply-plan-id-fix.sh, no argument: exit $PLANID_OWN_RC). The live files were not touched."
  fi
  printf '   %-46s%s\n' "the plan-id fix's own checks, on this copy:" "pass ($(grep -cE '# tests [0-9]+ # pass [0-9]+ # fail 0' "$WORK/planid.out") suites)"
fi

say "3. the statements, asked of this server's own database (SELECT only, five rows at most, no row printed)"
# Run in the live directory so that default-api's own configuration names the
# database; the code is the copy's. It loads no model.
if [ -f "$LIVE/.env" ]; then
  ( cd "$LIVE" && node "$FIRST/test/live-statements.cjs" "$D" ) > "$WORK/statements.out" 2>&1; STATEMENTS_RC=$?
else
  # No configuration, no database to name: nothing is tried.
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
  [ $FIRST_LIVE = 1 ] || echo "   (--apply will refuse until apply-back-office-api.sh --apply has been run.)"
  exit 0
fi
[ $FIRST_LIVE = 1 ] || die "the live files do not carry the first back-office patch. Run apply-back-office-api.sh --apply first. Nothing was changed."
[ $STATEMENTS_OK = 1 ] || die "the statements could not be asked of this server's database, so they are not known to run on it. Nothing was changed."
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

# THE ADMINISTRATOR'S GUARD, ASKED WITH A SESSION THIS SERVER WOULD ACCEPT THE
# SIGNATURE OF. The other probes send no session, or something that is not one:
# both are refused before the line this patch adds and before the `admins`
# table is asked - so they would be refused just the same by a guard that had
# come to refuse everybody, or to fail. These two get past the signature:
#
#   nobody    a session for a uuid that is no administrator's. The guard must
#             look it up and answer that there is no such administrator: 401,
#             with the words it answers AFTER the lookup.
#   no-uuid   a session that names nobody at all. The guard used to answer 500
#             ("#4", with the database library's words); it must answer 401.
#
# The session is signed with default-api's own JWT_SECRET, read from its .env
# INSIDE the one node process that signs, sends and forgets it: the secret and
# the session are not printed, not written, and not handed to any other
# command. It is good for sixty seconds and names no administrator, so it
# opens nothing. What is printed is the answer: "<status> <body>".
guard_probe() { # <nobody|no-uuid>
  ( cd "$LIVE" && PROBE_PORT="$PORT" PROBE_KIND="$1" node -e '
    require("dotenv").config({ quiet: true });
    const jwt = require("jsonwebtoken");
    const secret = process.env.JWT_SECRET;
    if (!secret) { console.log("000 there is no JWT_SECRET in .env"); process.exit(0); }
    const claims = process.env.PROBE_KIND === "no-uuid"
        ? { probe: "apply-back-office-api-2" }
        : { uuid: "00000000-0000-4000-8000-00000000b0b0", probe: "apply-back-office-api-2" };
    const session = jwt.sign(claims, secret, { expiresIn: 60 });
    fetch("http://127.0.0.1:" + process.env.PROBE_PORT + "/api/admin/fax/lines", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + session }, body: "{}", signal: AbortSignal.timeout(5000),
    }).then(async (answer) => console.log(String(answer.status), (await answer.text()).replace(/\s+/g, " ").slice(0, 200)))
      .catch((error) => console.log("000", String((error && error.message) || error).replace(/\s+/g, " ").slice(0, 120)));
  ' 2> /dev/null ) || echo "000 the probe could not be run"
}
# What the guard answers a session that names no administrator, after it has
# looked: its own words (middlewares/AdminMiddleware.js).
GUARD_SAYS='401 {"message":"Unauthorized #2: Un-authenticate or deleted User"}'
# BEFORE anything is changed: the first probe must already be answered so by
# the guard that is running. If it is not, the probe itself does not work here
# (the server signs with another secret than its .env's, or is not answering) -
# and then the guard could not be checked after the restart either.
GUARD_BEFORE=$(guard_probe nobody)
[ "$GUARD_BEFORE" = "$GUARD_SAYS" ] || die "the administrator's guard could not be asked before applying: a session signed here for nobody was answered [$GUARD_BEFORE], not [$GUARD_SAYS]. So it could not be checked after the restart either. Nothing was changed."
echo "   the administrator's guard, asked with a session signed here for nobody: ${GUARD_BEFORE%% *}, after its lookup (the probe works)"

# The stamp of the newest original an earlier patch kept beside one of its
# files - what its --restore is asked for - or how to find it.
kept_stamp() { # <file> <patch's word>
  local newest
  newest=$(ls "$LIVE/dist/$1".bak-"$2"-* 2> /dev/null | sed "s/.*\.bak-$2-//" | sort | tail -1)
  echo "${newest:-<the stamp in the names of its *.bak-$2-* files>}"
}
# The patches on this tree, newest first: what to put back, in what order.
back_out_order() { # <this patch's stamp>
  local n=2
  echo "  1. this patch            python3 $RULES/patch_dist.py $LIVE/dist --restore $1"
  echo "  2. the first back-office python3 $FIRST/patch_dist.py $LIVE/dist --restore $(kept_stamp routers/Admin/index.js backoffice)"
  if grep -q 'MCM_NUMBER_AGEING_V1' "$LIVE/dist/controllers/CronController.js" 2> /dev/null; then
    n=$((n + 1))
    echo "  $n. number ageing         python3 $HERE/number-ageing/patch_dist.py $LIVE/dist --restore $(kept_stamp controllers/CronController.js ageing)   (the number-ageing patch first, then the third round - never the third round alone)"
  fi
  n=$((n + 1))
  echo "  $n. the third round       python3 $ROUND3/patch_dist.py $LIVE/dist --restore $(kept_stamp controllers/CronController.js numbers3)   (then, and only then, the SMS service)"
  n=$((n + 1))
  echo "  $n. the plan-id fix       python3 $PLANID/patch_dist.py $LIVE/dist --restore $(kept_stamp validators/AddonValidator.js planid)"
}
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
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-backoffice2-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP - and check with: python3 $RULES/patch_dist.py $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-backoffice2-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how). DO NOT RESTART default-api until they are."; die "pm2 could not restart default-api. The originals were restored: the tree is what the first back-office patch left."; }
echo "   default-api restarted"

say "5. is default-api up, are the routes the administrator's alone, does the sign-in answer, and is the pricing page's list what it was?"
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
# With no session each of these is refused by the administrator's guard - the
# file this patch edits - before its handler is reached: 401 says the route is
# there and the guard answers. A route that is not there is 404; a guard that
# does not load is 500. A header or a body the handler would refuse (422), and
# the limit on the carrier lookup (429), must not be what an outsider is told.
ROUTES_OK=1
for route in "POST /api/admin/company-ops/overview" "POST /api/admin/fax/lines" "POST /api/admin/fax/lines/carrier" "GET /api/admin/company/info/0" \
             "POST /api/admin/plan/list" "POST /api/admin/addon/list" "GET /api/admin/did/inventory/list" "GET /api/admin/company-ops/history/0"; do
  set -- $route
  answer=$(probe "$2" "$1" "X-ORG-ID: not an organisation" '{"state":"everything","page":99999999}')
  echo "   $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
  answer=$(probe "$2" "$1" "Authorization: Bearer not-a-session" '{"state":"everything"}')
  echo "   $route with something that is not a session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
# The sign-in, sent nothing: it must answer that an email is required - the
# handler this patch edits loads and reads its request. Nobody is signed in and
# no password is tried.
SIGNIN=$(curl -s -m 5 -w ' %{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/admin/login")
case "$SIGNIN" in
  *'Email is a required field.'*' 422') SIGNIN_OK=1; echo "   POST /api/admin/login with nothing in it: 422, \"Email is a required field.\"" ;;
  *' 429')                              SIGNIN_OK=1; echo "   POST /api/admin/login with nothing in it: 429 (the sign-in's own limit has been reached from this address; the handler was not asked)" ;;
  *)                                    SIGNIN_OK=0; echo "   POST /api/admin/login with nothing in it: NOT the answer it should give (status ${SIGNIN##* })" ;;
esac
# The guard itself, asked with a session whose signature it accepts (guard_probe,
# above): one that names nobody's uuid, and one that names no uuid. Both must
# be answered 401 in the guard's own words for "no such administrator" - the
# first after the lookup, the second without one. Anything else - 500, the
# words for a bad signature, no answer - is a guard that is not what was tested.
GUARD_NOBODY=$(guard_probe nobody)
GUARD_NO_UUID=$(guard_probe no-uuid)
GUARD_OK=1
[ "$GUARD_NOBODY" = "$GUARD_SAYS" ] || GUARD_OK=0
[ "$GUARD_NO_UUID" = "$GUARD_SAYS" ] || GUARD_OK=0
echo "   the guard, asked with a session signed here for a uuid that is nobody's: $([ "$GUARD_NOBODY" = "$GUARD_SAYS" ] && echo '401, after its lookup' || echo "NOT what it should answer [$GUARD_NOBODY]")"
echo "   the guard, asked with a session signed here that names no uuid: $([ "$GUARD_NO_UUID" = "$GUARD_SAYS" ] && echo '401 (it was 500 before this patch)' || echo "NOT what it should answer [$GUARD_NO_UUID]")"
# The plan list, as the pricing page asks for it: no session. The same plans,
# in the same order, as before this patch.
PLANS_AFTER=$(plan_ids)
PLANS_OK=0
[ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && PLANS_OK=1
echo "   GET /api/plan/list with no session: ${PLANS_AFTER%% *} plans, $([ "$PLANS_AFTER" = "$PLANS_BEFORE" ] && echo 'the same ones, in the same order, as before' || echo 'NOT the ones it returned before')"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $SIGNIN_OK = 1 ] && [ $GUARD_OK = 1 ] && [ $PLANS_OK = 1 ]; then
  say "DONE - the second round of the back-office API is live in default-api"
  echo
  echo "NOW HAVE AN ADMINISTRATOR SIGN IN TO THE BACK OFFICE ONCE, WHILE YOU WATCH, and open a company. The probes"
  echo "above show that the guard refuses who it should and that the sign-in answers; only a real sign-in shows"
  echo "that an administrator is let through. If that fails, the back-out line below puts the first patch's tree back."
  echo
  echo "An administrator who is signed in stays signed in. What the portal kept in the browser from an EARLIER"
  echo "sign-in still holds the hash of that administrator's password until they sign out or sign in again:"
  echo "this patch stops it being answered; it cannot reach into a browser. Ask each administrator to sign out"
  echo "and in once (and consider changing the administrators' passwords)."
  echo
  echo "To back out THIS patch (the tree is then what the first back-office patch left):"
  echo "  python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP && pm2 restart default-api"
  echo
  echo "TO BACK OUT EVERYTHING, THE ORDER MATTERS - newest first, one at a time, each with its own stamp (the"
  echo "stamp is in the names of the originals that apply kept beside the files; the newest of each is shown):"
  back_out_order "$STAMP"
  echo "  then: pm2 restart default-api"
  echo "  The first back-office patch's patcher REFUSES to be put back while this patch is on: this one comes off first."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals (the tree as the first back-office patch left it)"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api. DO NOT RESTART it before that."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the files the first back-office patch left. Look at: pm2 logs default-api --err --lines 40"
