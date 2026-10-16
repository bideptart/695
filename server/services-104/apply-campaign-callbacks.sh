#!/usr/bin/env bash
#
# MCM_CAMPAIGN_CALLBACKS_V1 (12 Oct 2026) - My callbacks: the Team view, Pass
# it on and Reschedule work on the campaign lead itself.
#
# The problem: a campaign callback lives on the lead (campaign_number:
# requestStatus CALLBACK_SCHEDULED, startExecutionDate = when the dialler
# offers it, ownerExtension = who gets it). No route could list those leads,
# move their time or change their owner, so the My callbacks page could only
# show (and move) the calendar reminder - which does not move the dialler.
#
# The fix: three campaign-api routes, behind its own Auth and scoped to the
# caller's company, and the gateway lines that forward them:
#   POST /api/campaign/callbacks/list        { scope: mine | team }
#   POST /api/campaign/callbacks/reschedule  { id, at, note? }  -> startExecutionDate
#   POST /api/campaign/callbacks/pass        { id, to: TEAM | user_uuid } -> ownerExtension
# Owner and supervisor roles (ADMIN, SUPER-ADMIN, MANAGER, SUB-ADMIN) act on the
# company's callbacks; everyone else only on their own. A person given a
# callback must be on that campaign's team. Nothing about how the dialler picks
# leads changes.
#
# What --apply changes (everything backed up first):
#   - /var/www/prod/campaign-api/dist/mcm-campaign-callbacks.cjs     (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js                   (1 insertion)
#   - /var/www/prod/default-api/dist/routers/campaignRoute.js         (1 insertion)
#   - pm2 restart campaign-api, then default-api
#
# Usage, as root, ideally when no campaign call is in progress (the dialer
# rebuilds its live board on restart; the gateway restart is a few seconds):
#   bash server/services-104/apply-campaign-callbacks.sh            # dry run
#   bash server/services-104/apply-campaign-callbacks.sh --apply
#   bash server/services-104/apply-campaign-callbacks.sh --rollback
#
# A rebuild of campaign-api's or default-api's dist removes the patch: run
# --apply again.
#
# Updating the helper (13 Oct 2026, MCM_CAMPAIGN_CALLBACKS_V2 - re-booking a
# closed lead from a stale reminder): when the bundle and the gateway are
# already patched, --apply only replaces
# /var/www/prod/campaign-api/dist/mcm-campaign-callbacks.cjs (the old one is
# kept as .bak-callbacks-<stamp>), restarts campaign-api alone and re-checks the
# routes. The bundle and the gateway are not touched or backed up again.
#
# Rollback order: patches applied to the same bundle AFTER this one must be
# rolled back first (today: apply-script-answers.sh --rollback, then this
# script's --rollback). --rollback refuses while the bundle still carries a
# later patch, so it can never silently drop one. It restores the newest bundle
# backup taken before this patch and removes the helper (nothing requires it then).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/campaign-callbacks"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-campaign-callbacks.cjs"
GW=/var/www/prod/default-api/dist/routers/campaignRoute.js
MARK=MCM_CAMPAIGN_CALLBACKS_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }
[ -f "$GW" ] || { echo "No $GW - is default-api installed here?" >&2; exit 1; }

online() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'][0])"
}

if [ "$MODE" = "--rollback" ]; then
  markers() { grep -oE "MCM_[A-Z_]+_V[0-9]+" "$1" 2>/dev/null | sort -u; }
  # The newest backup taken BEFORE this patch (later backups by other patches
  # contain it and would restore nothing).
  B=""
  for f in $(ls -t "$BUNDLE".bak-callbacks-* 2>/dev/null); do
    grep -q "$MARK" "$f" || { B="$f"; break; }
  done
  G=""
  for f in $(ls -t "$GW".bak-callbacks-* 2>/dev/null); do
    grep -q "$MARK" "$f" || { G="$f"; break; }
  done
  [ -n "$B" ] || [ -n "$G" ] || { echo "No backup found - nothing to roll back."; exit 1; }
  if [ -n "$B" ] && grep -q "$MARK" "$BUNDLE"; then
    LATER=$(comm -23 <(markers "$BUNDLE") <(markers "$B") | grep -v "^$MARK\$" || true)
    if [ -n "$LATER" ]; then
      echo "STOPPING: the bundle also carries patches applied after this one:"
      echo "$LATER" | sed 's/^/   /'
      echo "Roll those back first (e.g. bash $HERE/apply-script-answers.sh --rollback), then run this again."
      exit 1
    fi
  fi
  if [ -n "$B" ] && grep -q "$MARK" "$BUNDLE"; then
    cp -p "$B" "$BUNDLE"
    rm -f "$HELPER"
    node --check "$BUNDLE"
    pm2 restart campaign-api >/dev/null
  fi
  if [ -n "$G" ] && grep -q "$MARK" "$GW"; then
    cp -p "$G" "$GW"
    node --check "$GW"
    pm2 restart default-api >/dev/null
  fi
  sleep 8
  echo "campaign-api: $(online campaign-api)  default-api: $(online default-api)"
  echo "rolled back from ${B:-(bundle untouched)} and ${G:-(gateway untouched)}"
  exit 0
fi

route_check() {
  echo "== route check (no sign-in: each must answer 401, not 404)"
  PORT=$(grep -E '^PORT=' "$APP/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -d '"' || true)
  PORT=${PORT:-3004}
  for r in list reschedule pass; do
    code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$PORT/api/v1/campaign/callbacks/$r" -H 'Content-Type: application/json' -d '{}' || true)
    echo "   campaign-api callbacks/$r -> $code"
    [ "$code" = "404" ] && return 1
  done
  return 0
}

echo "== tests (the helper's rules and routes, against fake models)"
node --test "$SRC/test/campaign-callbacks.test.cjs" >/dev/null 2>&1 && echo "   pass" || { echo "   FAILED - nothing changed"; exit 1; }

echo "== campaign-api bundle"
BUNDLE_DONE=0
if grep -q "$MARK" "$BUNDLE"; then
  echo "   already patched"; BUNDLE_DONE=1
else
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check
fi

echo "== gateway (default-api campaign router)"
GW_DONE=0
if grep -q "$MARK" "$GW"; then
  echo "   already patched"; GW_DONE=1
else
  python3 "$SRC/patch_gateway.py" "$GW" --check
fi

echo "== helper"
if [ ! -f "$HELPER" ]; then
  echo "   not installed - --apply installs it"
elif cmp -s "$SRC/mcm-campaign-callbacks.cjs" "$HELPER"; then
  echo "   installed and up to date"
else
  echo "   installed: $(grep -o 'MCM_CAMPAIGN_CALLBACKS_V[0-9]*' "$HELPER" | sort -u | tail -1); new: $(grep -o 'MCM_CAMPAIGN_CALLBACKS_V[0-9]*' "$SRC/mcm-campaign-callbacks.cjs" | sort -u | tail -1)"
  if [ $BUNDLE_DONE = 1 ] && [ $GW_DONE = 1 ]; then
    echo "   --apply replaces the helper only and restarts campaign-api only"
  fi
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

if [ $BUNDLE_DONE = 1 ] && [ $GW_DONE = 1 ]; then
  if cmp -s "$SRC/mcm-campaign-callbacks.cjs" "$HELPER"; then
    echo; echo "Nothing to do - already applied, helper up to date."; exit 0
  fi
  echo "== update the helper only (bundle and gateway already patched - not touched)"
  [ -f "$HELPER" ] && cp -p "$HELPER" "$HELPER.bak-callbacks-$STAMP" && echo "   backup: $HELPER.bak-callbacks-$STAMP"
  install -m 0644 "$SRC/mcm-campaign-callbacks.cjs" "$HELPER.new"
  node -e "require('$HELPER.new')" || { echo "   the new helper does not load - nothing changed"; rm -f "$HELPER.new"; exit 1; }
  mv -f "$HELPER.new" "$HELPER"
  restore_helper() {
    if [ -f "$HELPER.bak-callbacks-$STAMP" ]; then cp -p "$HELPER.bak-callbacks-$STAMP" "$HELPER"; fi
    pm2 restart campaign-api >/dev/null; sleep 8
    echo "   previous helper restored - campaign-api: $(online campaign-api)"
  }
  pm2 restart campaign-api >/dev/null
  sleep 8
  STATUS=$(online campaign-api)
  echo "   campaign-api: $STATUS"
  if [ "$STATUS" != "online" ]; then echo "   not online - restoring the previous helper"; restore_helper; exit 1; fi
  if ! route_check; then echo "   a route is missing - restoring the previous helper"; restore_helper; exit 1; fi
  echo
  echo "Done - helper updated ($(grep -o 'MCM_CAMPAIGN_CALLBACKS_V[0-9]*' "$HELPER" | sort -u | tail -1))."
  echo "Undo the helper only: cp -p $HELPER.bak-callbacks-$STAMP $HELPER && pm2 restart campaign-api"
  exit 0
fi

echo "== apply"
cp -p "$BUNDLE" "$BUNDLE.bak-callbacks-$STAMP"
cp -p "$GW" "$GW.bak-callbacks-$STAMP"
echo "   backups: $BUNDLE.bak-callbacks-$STAMP"
echo "            $GW.bak-callbacks-$STAMP"
install -m 0644 "$SRC/mcm-campaign-callbacks.cjs" "$HELPER"
node -e "require('$HELPER')" || { echo "   the helper does not load - restoring"; rm -f "$HELPER"; exit 1; }
[ $BUNDLE_DONE = 1 ] || python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
[ $GW_DONE = 1 ] || python3 "$SRC/patch_gateway.py" "$GW" --apply
if ! node --check "$BUNDLE" || ! node --check "$GW"; then
  echo "   a patched file does not parse - restoring"
  cp -p "$BUNDLE.bak-callbacks-$STAMP" "$BUNDLE"; cp -p "$GW.bak-callbacks-$STAMP" "$GW"; rm -f "$HELPER"; exit 1
fi

pm2 restart campaign-api >/dev/null
sleep 8
STATUS=$(online campaign-api)
echo "   campaign-api: $STATUS"
if [ "$STATUS" != "online" ]; then
  echo "   not online - rolling back"; bash "$0" --rollback; exit 1
fi
if [ $GW_DONE = 0 ]; then
  pm2 restart default-api >/dev/null
  sleep 8
  STATUS=$(online default-api)
  echo "   default-api: $STATUS"
  if [ "$STATUS" != "online" ]; then
    echo "   not online - rolling back"; bash "$0" --rollback; exit 1
  fi
fi
if ! route_check; then echo "   the route is missing - rolling back"; bash "$0" --rollback; exit 1; fi
echo
echo "Done. Open Campaign > My callbacks: the Team switch (owners and supervisors),"
echo "Pass it on and Reschedule now change the lead. Undo: bash $0 --rollback"
