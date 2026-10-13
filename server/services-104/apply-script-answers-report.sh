#!/usr/bin/env bash
#
# MCM_SCRIPT_ANSWERS_REPORT_V1 (13 Oct 2026) - supervisors and the account
# owner can read the script answers agents saved.
#
# Since apply-script-answers.sh (MCM_SCRIPT_ANSWERS_V1, installed 13 Oct 03:55)
# every wrap-up keeps the agent's answers on the call record
# (call_notes_with_disposition: script_answers, scriptId) and, on a campaign
# lead, on the lead (campaign_number.script_answers). Nothing could read them
# back. This adds one read-only route and the gateway line that forwards it:
#
#   POST /api/campaign/call-script/answers
#     { scriptId? , campaignNumberIds?, contactIds?, contactPhones?,
#       serviceIds?, from?, to?, max_rows? (<= 2000) }
#
# Company-scoped. ADMIN, SUPER-ADMIN, MANAGER and SUB-ADMIN read every call in
# the company; any other role only the calls they saved themselves. It writes
# nothing. Used by Call scripts › a script › Answers and the Leads person
# drawer's "Script answers".
#
# A separate script rather than a V2 of apply-script-answers.sh: that one is
# installed and changes how answers are SAVED; this one only adds a READ, so it
# can be installed or rolled back on its own without touching the save path.
#
# What --apply changes (everything backed up first):
#   - /var/www/prod/campaign-api/dist/mcm-script-answers.cjs        (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js                  (1 insertion)
#   - /var/www/prod/default-api/dist/routers/campaignRoute.js        (1 insertion)
#   - pm2 restart campaign-api, then default-api
#
# Usage, as root, ideally when no campaign call is in progress:
#   bash server/services-104/apply-script-answers-report.sh            # dry run
#   bash server/services-104/apply-script-answers-report.sh --apply
#   bash server/services-104/apply-script-answers-report.sh --rollback
#
# A rebuild of campaign-api's or default-api's dist removes the patch: run
# --apply again. --rollback refuses while a patch applied after this one is
# still in the bundle or the gateway, so it never silently drops one.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/script-answers-report"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-script-answers.cjs"
GW=/var/www/prod/default-api/dist/routers/campaignRoute.js
MARK=MCM_SCRIPT_ANSWERS_REPORT_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }
[ -f "$GW" ] || { echo "No $GW - is default-api installed here?" >&2; exit 1; }

online() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'][0])"
}
markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }

if [ "$MODE" = "--rollback" ]; then
  B=""; for f in $(ls -t "$BUNDLE".bak-answersreport-* 2>/dev/null); do grep -q "$MARK" "$f" || { B="$f"; break; }; done
  G=""; for f in $(ls -t "$GW".bak-answersreport-* 2>/dev/null); do grep -q "$MARK" "$f" || { G="$f"; break; }; done
  [ -n "$B" ] || [ -n "$G" ] || { echo "No backup found - nothing to roll back."; exit 1; }
  for pair in "$BUNDLE:$B" "$GW:$G"; do
    live="${pair%%:*}"; bak="${pair#*:}"
    [ -n "$bak" ] && grep -q "$MARK" "$live" || continue
    LATER=$(comm -23 <(markers "$live") <(markers "$bak") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "STOPPING: $live also carries patches applied after this one:"; echo "$LATER" | sed 's/^/   /'
      echo "Roll those back first, then run this again."; exit 1
    fi
  done
  if [ -n "$B" ] && grep -q "$MARK" "$BUNDLE"; then
    cp -p "$B" "$BUNDLE"; rm -f "$HELPER"; node --check "$BUNDLE"; pm2 restart campaign-api >/dev/null
  fi
  if [ -n "$G" ] && grep -q "$MARK" "$GW"; then
    cp -p "$G" "$GW"; node --check "$GW"; pm2 restart default-api >/dev/null
  fi
  sleep 8
  echo "campaign-api: $(online campaign-api)  default-api: $(online default-api)"
  echo "rolled back from ${B:-(bundle untouched)} and ${G:-(gateway untouched)}"
  exit 0
fi

grep -q "MCM_SCRIPT_ANSWERS_V1" "$BUNDLE" || echo "   note: apply-script-answers.sh is not installed - there will be no answers to read until it is."

echo "== tests (the route's rules, against fake models)"
node --test "$SRC/test/script-answers-report.test.cjs" >/dev/null 2>&1 && echo "   pass" || { echo "   FAILED - nothing changed"; exit 1; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
echo "== campaign-api bundle"
BUNDLE_DONE=0
if grep -q "$MARK" "$BUNDLE"; then echo "   already patched"; BUNDLE_DONE=1
else
  cp -p "$BUNDLE" "$TMP/index.js"
  python3 "$SRC/patch_bundle.py" "$TMP/index.js" "$HELPER" --apply >/dev/null
  node --check "$TMP/index.js" || { echo "   the patched copy does not parse - nothing changed"; exit 1; }
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check
fi
echo "== gateway (default-api campaign router)"
GW_DONE=0
if grep -q "$MARK" "$GW"; then echo "   already patched"; GW_DONE=1
else python3 "$SRC/patch_gateway.py" "$GW" --check; fi

if [ "$MODE" != "--apply" ]; then
  echo; echo "Dry run - nothing changed. Re-run with --apply."; exit 0
fi

echo "== apply"
install -m 0644 "$SRC/mcm-script-answers.cjs" "$HELPER"
if [ $BUNDLE_DONE = 0 ]; then
  cp -p "$BUNDLE" "$BUNDLE.bak-answersreport-$STAMP"; echo "   backup: $BUNDLE.bak-answersreport-$STAMP"
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
  node --check "$BUNDLE" || { echo "   bundle does not parse - restoring"; cp -p "$BUNDLE.bak-answersreport-$STAMP" "$BUNDLE"; exit 1; }
fi
if [ $GW_DONE = 0 ]; then
  cp -p "$GW" "$GW.bak-answersreport-$STAMP"; echo "   backup: $GW.bak-answersreport-$STAMP"
  python3 "$SRC/patch_gateway.py" "$GW" --apply
  node --check "$GW" || { echo "   gateway does not parse - restoring"; cp -p "$GW.bak-answersreport-$STAMP" "$GW"; exit 1; }
fi
pm2 restart campaign-api >/dev/null
sleep 8
S1=$(online campaign-api); echo "   campaign-api: $S1"
[ "$S1" = online ] || { echo "   not online - rolling back"; bash "$0" --rollback; exit 1; }
pm2 restart default-api >/dev/null
sleep 6
S2=$(online default-api); echo "   default-api: $S2"
[ "$S2" = online ] || { echo "   not online - rolling back"; bash "$0" --rollback; exit 1; }

echo "== route check (no sign-in: must answer 401, not 404)"
PORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:${PORT:-3004}/api/v1/campaign/call-script/answers" -H 'Content-Type: application/json' -d '{}' || true)
echo "   campaign-api call-script/answers -> $code"
if [ "$code" = "404" ]; then echo "   route missing - rolling back"; bash "$0" --rollback; exit 1; fi
echo
echo "Done. Open Campaign › Call scripts, pick a question script, press Answers:"
echo "the calls answered since 13 Oct 03:55 UTC should be listed. Undo: bash $0 --rollback"
