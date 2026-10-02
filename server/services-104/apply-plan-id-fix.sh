#!/usr/bin/env bash
# Lets the back office move a company to the Starter, Professional or Ultimate
# plan, and set an add-on for one of them.
#
# WHAT WAS WRONG. Those three plans - the three most companies are on - were
# seeded with ids that have a GUID's shape and are not one (they contain
# letters past "f"). Everything that stores or looks a plan up takes the id as
# text and has always worked with them. Three validators asked for a GUID:
#
#   POST /api/admin/company-ops/plan     "plan_uuid" must be a valid GUID - a
#                                        company could not be moved to one of
#                                        the three plans
#   POST /api/admin/addon/upsert         the same sentence for
#                                        plan_overrides[].plan_uuid - an add-on
#                                        could not be set for one of them
#   CompanyController.create2            (a handler no route reaches)
#
# The ids cannot be changed in the database: companies, bills, role trees,
# add-on settings and requests all carry them. So the rule becomes what the id
# is - a KEY: text, 1 to 64 characters of letters, digits, "_" and "-", said
# once in helpers/planId.js - and the lookup that follows decides whether there
# is such a plan. An id that matches no plan is answered as it always was
# ("That plan is not active.", "One or more plans in the override list could
# not be found.") and nothing is written; create2 gains the lookup it lacked.
# A list, an object, a number, nothing, or text that is not a key is refused
# 422 in the same shape as before. NO OTHER FIELD IS LOOSENED: a company's id,
# an add-on's id and every other id on those schemas must still be a GUID.
#
#   bash server/services-104/apply-plan-id-fix.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-plan-id-fix.sh --apply    # also patch the live files and restart default-api
#
# IT STANDS ON NOTHING ELSE AND GOES ON EITHER SIDE OF THE THIRD ROUND
# (apply-numbers-round-3.sh). The two patch one file in common
# (controllers/Admin/CompanyOpsController.js), in different lines; each run of
# this script proves, on a copy, that the third round's patcher finds exactly
# the same work to do with this patch on the tree as without it.
#
# Sessions are in the database, so the restart signs nobody out. The API is
# away for a few seconds. If default-api does not come back, the script
# restores the files it changed and restarts again by itself.
#
# IF THE PATCHER DOES NOT FINISH on the live tree - it stops, fails or is
# killed part-way - every file it had changed is put back before this script
# stops, and nothing is restarted. The patcher keeps every original before it
# writes anything, and writes each file whole or not at all.
#
# BACKING OUT. The last lines of an --apply say how. `--restore <stamp>` puts
# a file back only while it is still what this patch wrote: if the third round
# has been applied SINCE, it refuses (putting the original back would undo the
# third round's change to the shared file too) - back the later patch out
# first. Back out in the reverse of the order things were applied in.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run this then.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/plan-id-fix"
PATCHER="$RULES/patch_dist.py"
ROUND3="$HERE/numbers-round-3/patch_dist.py"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$PATCHER" ] && [ -f "$RULES/planId.js" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES or $LIVE"

# How a tree is patched, and put back if the patcher does not finish.
restore_tree() { python3 "$PATCHER" "$1" --restore "$2"; }
#   0 patched, every named file parses   1 the patcher failed; restored
#   2 a file did not parse; restored      3 could NOT be restored
patch_tree() {
  local dist="$1" stamp="$2" f
  shift 2
  if ! PATCH_STAMP="$stamp" python3 "$PATCHER" "$dist"; then
    restore_tree "$dist" "$stamp" || return 3
    return 1
  fi
  for f in "$@"; do
    if ! node --check "$dist/$f"; then
      echo "   $f does not parse after patching" >&2
      restore_tree "$dist" "$stamp" || return 3
      return 2
    fi
  done
  return 0
}
# Every file of a tree but its logs and the originals this patch keeps: what a
# tree IS, for saying two trees are the same.
tree_sums() { ( cd "$1" && find . -type f ! -path './logs/*' ! -name '*.bak-planid-*' -exec sha256sum {} + | sort -k2 ); }

PATCHED_FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
HELPER_FILES=$(python3 "$PATCHER" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$HELPER_FILES" ] || die "the patch could not say which files it touches"

say "1. what would change in the live files"
python3 "$PATCHER" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
case $LIVE_RC in
  0) cat "$WORK/live.check" ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac
grep -q 'would' "$WORK/live.check" || echo "   (nothing: the live files already carry this patch)"

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
D="$WORK/dist"
# The owner's own failure, on the copy as the live files are now: the tree's
# own handler, a stand-in database, the Ultimate plan's id.
if grep -q 'would patch' "$WORK/live.check"; then
  echo "   moving a company to the Ultimate plan, as the live files are NOW (against a stand-in database):"
  node "$RULES/test/owner-failure.cjs" "$D"; BEFORE_RC=$?
  [ $BEFORE_RC = 1 ] || die "the failure this patch is for could not be reproduced on a copy of the live files (the handler did not refuse). Nothing was changed."
fi
# What the third round's patcher would do to this tree, before this patch is on it.
if [ -f "$ROUND3" ]; then python3 "$ROUND3" "$D" --check > "$WORK/round3.before" 2>&1; R3_BEFORE_RC=$?; fi
python3 "$PATCHER" "$D" > /dev/null || die "the copy could not be patched"
COUNT=0
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$D/$f" || die "$f does not parse after patching"
  COUNT=$((COUNT + 1))
done
echo "   all $COUNT files parse"
python3 "$PATCHER" "$D" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
# The three fax patches that are live must find nothing to do on a tree that
# carries this one - unless there was something for them to do before it.
for earlier in fax-purchase-rules fax-settlement fax-licence; do
  [ -f "$HERE/$earlier/patch_dist.py" ] || continue
  python3 "$HERE/$earlier/patch_dist.py" "$LIVE/dist" --check > "$WORK/$earlier.before" 2>&1
  python3 "$HERE/$earlier/patch_dist.py" "$D" --check > "$WORK/$earlier.after" 2>&1
  cmp -s "$WORK/$earlier.before" "$WORK/$earlier.after" || die "$earlier/patch_dist.py finds different work to do on a tree that carries this patch"
  grep -q 'would patch\|STOPPING' "$WORK/$earlier.after" && die "$earlier/patch_dist.py would change, or refuses, a tree that carries this patch"
done
echo "   the three earlier patches find nothing to do on it, as before"
# EITHER ORDER with the third round: its patcher must find exactly the same
# work to do - or the same nothing - with this patch on the tree as without.
if [ -f "$ROUND3" ]; then
  python3 "$ROUND3" "$D" --check > "$WORK/round3.after" 2>&1; R3_AFTER_RC=$?
  [ "$R3_BEFORE_RC" = "$R3_AFTER_RC" ] && cmp -s "$WORK/round3.before" "$WORK/round3.after" || die "the third round's patcher finds different work to do on a tree that carries this patch: the two would no longer apply in either order. Nothing was changed."
  if [ "$R3_AFTER_RC" != 0 ]; then
    echo "   the third round's patcher says of this tree exactly what it said before this patch (it stops: $(head -c 160 "$WORK/round3.after" | tr '\n' ' '))"
  elif grep -q 'would patch' "$WORK/round3.after"; then
    echo "   the third round is not on this tree; its patcher would still patch the same $(grep -c 'would patch' "$WORK/round3.after") files, every anchor found once"
  else
    echo "   the third round is on this tree; its patcher still finds nothing to do"
  fi
fi
# Putting it back: a second copy is patched and restored, and must be the tree
# it was - every file. And a file changed since is NOT put back.
cp -a "$LIVE/dist" "$WORK/round" || die "could not copy $LIVE/dist a second time"
tree_sums "$WORK/round" > "$WORK/round.before"
patch_tree "$WORK/round" trip $PATCHED_FILES $HELPER_FILES > /dev/null || die "the second copy could not be patched"
if grep -q 'would' "$WORK/live.check"; then
  echo "// changed by something else since" >> "$WORK/round/controllers/Admin/CompanyOpsController.js"
  python3 "$PATCHER" "$WORK/round" --restore trip > "$WORK/refused.out" 2>&1; REFUSED_RC=$?
  [ $REFUSED_RC = 6 ] || die "a file changed since the patch was applied was put back - it would undo another patch (exit $REFUSED_RC)"
  sed -i '$ d' "$WORK/round/controllers/Admin/CompanyOpsController.js"
  echo "   a file changed since the patch wrote it is not put back (the restore refuses, and changes nothing)"
fi
restore_tree "$WORK/round" trip > /dev/null || die "the second copy could not be restored"
tree_sums "$WORK/round" > "$WORK/round.after"
cmp -s "$WORK/round.before" "$WORK/round.after" || die "patch then restore does NOT give back the tree it started from: $(diff "$WORK/round.before" "$WORK/round.after" | grep -c '^[<>]') files differ"
echo "   patch, then --restore: the tree it started from, byte for byte"

echo "   moving a company to the Ultimate plan, on the PATCHED copy (against a stand-in database):"
node "$RULES/test/owner-failure.cjs" "$D" || die "on the patched copy the company still could not be moved to the Ultimate plan. The live files were not touched."

summary() { grep -E '^# (tests|pass|fail|skipped) ' "$1" | tr '\n' ' '; echo; }
FAILED=0
OUTS=""
run() { # <label> <name> <command...>
  local label="$1" out="$WORK/$2.out"; shift 2
  "$@" > "$out" 2>&1 || FAILED=1
  OUTS="$OUTS $out"
  printf '   %-46s' "$label"; summary "$out"
}
run "what a plan id is:" rules node --test "$RULES/test/plan-id.test.cjs"
run "the same, as installed, in the validators' library:" installed env PLAN_ID_HELPER="$D/helpers/planId.js" PLAN_ID_JOI="$LIVE/node_modules/joi" node --test "$RULES/test/plan-id.test.cjs"
run "the three handlers, on the patched copy:" dist env PLAN_ID_DIST="$D" node --test "$RULES/test/patched-plan-id.test.cjs"
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  exit 0
fi
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi

say "3. applying to the live files"
restore() {
  restore_tree "$LIVE/dist" "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. By hand: python3 $PATCHER $LIVE/dist --restore $STAMP" >&2
  return 1
}
# shellcheck disable=SC2086
patch_tree "$LIVE/dist" "$STAMP" $PATCHED_FILES $HELPER_FILES; PATCH_RC=$?
case $PATCH_RC in
  0) ;;
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-planid-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $PATCHER $LIVE/dist --restore $STAMP - and check with: python3 $PATCHER $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-planid-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how)."; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, and are the two routes there and behind the administrator's sign-in?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/fax/list")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
# With no session each is refused before its validator is reached: 401 says the
# route is there and behind the administrator's sign-in. (What the validator
# says to an administrator was tested above, on the copy of these very files.)
ROUTES_OK=1
for route in "/api/admin/company-ops/plan" "/api/admin/addon/upsert"; do
  answer=$(probe "$route")
  echo "   POST $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
MARKED=1
for f in $PATCHED_FILES; do grep -q 'MCM_PLAN_ID_V1' "$LIVE/dist/$f" || MARKED=0; done
HELPER_OK=0
node -e 'const p = require(process.argv[1]); process.exit(p.isPlanId("a7b0c1d2-e3f4-5678-g9h0-123456789xyz") && !p.isPlanId(["x"]) ? 0 : 1)' "$LIVE/dist/helpers/planId.js" 2>/dev/null && HELPER_OK=1
echo "   the three live files carry the patch: $([ $MARKED = 1 ] && echo yes || echo NO)   the live helper loads and knows a plan id: $([ $HELPER_OK = 1 ] && echo yes || echo NO)"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $MARKED = 1 ] && [ $HELPER_OK = 1 ]; then
  say "DONE - a company can be moved to the Starter, Professional or Ultimate plan, and an add-on set for one"
  echo
  echo "Try it in the back office: Companies > a company > Change plan > Ultimate."
  echo
  echo "To back out:"
  echo "  python3 $PATCHER $LIVE/dist --restore $STAMP && pm2 restart default-api"
  echo "  (puts every *.bak-planid-$STAMP original back over its file and removes helpers/planId.js)"
  echo "  If the third round (apply-numbers-round-3.sh) has been applied SINCE this, back IT out first: the"
  echo "  restore refuses to put back a file that has been changed since this patch wrote it."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
