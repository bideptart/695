#!/usr/bin/env bash
#
# MCM_SCRIPT_ANSWERS_V1 (12 Oct 2026) - campaign-api takes a call's script
# answers.
#
# The problem: the portal's wrap-up save (POST /api/campaign/notes-disposition/
# save) sends the agent's script answers as `script_answers` and the open
# script as `scriptId`. The deployed Joi rule for that route allows neither,
# so campaign-api refuses the whole save with 422 '"scriptId" is not allowed'.
# The portal now works around it (it retries without those two keys and puts
# the answers into a note on the call and the lead), so nothing is lost - but
# the answers are a line of text, not answers a report can count.
#
# What --apply changes in /var/www/prod/campaign-api/dist/src/index.js (backed
# up first), four insertions:
#   A. the notes-disposition Joi rule allows `script_answers` (at most 50
#      keys, each [a-z][a-z0-9_]*, each value text <= 500 / number / yes-no /
#      null) and `scriptId` (24-hex id or empty)
#   B. the call's notes/disposition row keeps both
#   C. the campaign lead gets each answer merged in as script_answers.<key>
#   D. the lead schema declares `script_answers` (it is a strict schema)
# then `pm2 restart campaign-api` and checks it comes back online.
#
# Usage, as root, ideally when no campaign call is in wrap-up:
#   bash server/services-104/apply-script-answers.sh            # dry run
#   bash server/services-104/apply-script-answers.sh --apply
#   bash server/services-104/apply-script-answers.sh --rollback
#
# A rebuild of campaign-api's dist removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/script-answers"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
JOI="$APP/node_modules/joi"
MARK=MCM_SCRIPT_ANSWERS_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }

online() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='campaign-api'][0])"
}

if [ "$MODE" = "--rollback" ]; then
  B=$(ls -t "$BUNDLE".bak-scriptanswers-* 2>/dev/null | head -1 || true)
  [ -n "$B" ] || { echo "No backup of the bundle found."; exit 1; }
  cp -p "$B" "$BUNDLE"
  node --check "$BUNDLE"
  pm2 restart campaign-api --update-env >/dev/null
  sleep 6
  echo "campaign-api: $(online) - rolled back from $B"
  exit 0
fi

if grep -q "$MARK" "$BUNDLE"; then
  echo "== bundle: already patched ($MARK present) - nothing to do"
  exit 0
fi

echo "== patch a copy and test it"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
cp -p "$BUNDLE" "$TMP/index.js"
python3 "$SRC/patch_bundle.py" "$TMP/index.js" --apply
node --check "$TMP/index.js" || { echo "   the patched copy does not parse - nothing changed"; exit 1; }
[ -d "$JOI" ] || { echo "   STOPPING: no $JOI to test the rule with"; exit 1; }
if BUNDLE="$TMP/index.js" JOI="$JOI" node --test "$SRC/test/script-answers.test.cjs" >"$TMP/test.log" 2>&1; then
  echo "   tests pass ($(grep -c '^ok ' "$TMP/test.log") checks)"
else
  echo "   tests FAILED - nothing changed"; grep -E '^not ok' "$TMP/test.log" || true; exit 1
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

echo "== apply"
cp -p "$BUNDLE" "$BUNDLE.bak-scriptanswers-$STAMP"
echo "   backup: $BUNDLE.bak-scriptanswers-$STAMP"
python3 "$SRC/patch_bundle.py" "$BUNDLE" --apply
if ! node --check "$BUNDLE"; then
  echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-scriptanswers-$STAMP" "$BUNDLE"; exit 1
fi
pm2 restart campaign-api --update-env >/dev/null
sleep 8
STATUS=$(online)
echo "   campaign-api: $STATUS"
if [ "$STATUS" != "online" ]; then
  echo "   not online - rolling back"; bash "$0" --rollback; exit 1
fi
echo
echo "Done. On a campaign call with a question script, answer a question, pick an"
echo "outcome and finish wrap-up: the save should go through first time (no note"
echo "\"Script answers — …\" is added) and the lead should carry script_answers."
echo "Undo: bash $0 --rollback"
