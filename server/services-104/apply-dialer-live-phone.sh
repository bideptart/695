#!/usr/bin/env bash
#
# MCM_DIALER_LIVE_PHONE_V1 (10 Oct 2026) - Progressive / Predictive dial one
# lead per agent who can really take the call.
#
# The problem: campaign-api's dialer counts an agent as free when their queue
# row says Available and their browser-session row says online. Both rows
# outlive the browser. On 9 Oct a Progressive campaign started with six "free"
# agents and dialled six leads in the same second, while only one or two
# browser phones were registered - the answered calls had nobody to go to and
# ended ABANDONED ("the calls go to all leads at once").
#
# The fix: before counting an agent as free, the dialer also asks FreeSWITCH
# which phones are registered (`show registrations`, read-only, cached 4 s);
# an agent with no registered phone (desk phone `1000` or browser `1000_web`)
# is treated as offline. If the switch cannot be asked, nothing changes - the
# dialer behaves exactly as before.
#
# What --apply changes (everything backed up first):
#   - /var/www/prod/campaign-api/dist/mcm-live-phones.cjs   (new helper)
#   - /var/www/prod/campaign-api/dist/src/index.js          (2 insertions)
#   - /var/www/prod/campaign-api/.env  gets FS_ESL_HOST / FS_ESL_PORT /
#     FS_ESL_PASSWORD copied from default-api's .env when it lacks them
#     (values are never printed)
#   - pm2 restart campaign-api
#
# Usage, as root, ideally when no campaign call is in progress (the dialer
# rebuilds its live board on restart):
#   bash server/services-104/apply-dialer-live-phone.sh            # dry run
#   bash server/services-104/apply-dialer-live-phone.sh --apply
#   bash server/services-104/apply-dialer-live-phone.sh --rollback
#
# A rebuild of campaign-api's dist removes the patch: run --apply again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$HERE/dialer-live-phone"
APP=/var/www/prod/campaign-api
BUNDLE="$APP/dist/src/index.js"
HELPER="$APP/dist/mcm-live-phones.cjs"
ENVF="$APP/.env"
DEFAULT_ENV=/var/www/prod/default-api/.env
MARK=MCM_DIALER_LIVE_PHONE_V1
STAMP=$(date -u +%Y%m%d-%H%M%S)
MODE="${1:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
[ -f "$BUNDLE" ] || { echo "No $BUNDLE - is campaign-api installed here?" >&2; exit 1; }

online() {
  pm2 jlist | python3 -c "import json,sys;print([p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='campaign-api'][0])"
}

if [ "$MODE" = "--rollback" ]; then
  B=$(ls -t "$BUNDLE".bak-livephone-* 2>/dev/null | head -1 || true)
  [ -n "$B" ] || { echo "No backup of the bundle found."; exit 1; }
  cp -p "$B" "$BUNDLE"
  E=$(ls -t "$ENVF".bak-livephone-* 2>/dev/null | head -1 || true)
  [ -n "$E" ] && cp -p "$E" "$ENVF"
  rm -f "$HELPER"
  node --check "$BUNDLE"
  pm2 restart campaign-api --update-env >/dev/null
  sleep 6
  echo "campaign-api: $(online) - rolled back from $B"
  exit 0
fi

echo "== tests (the helper's rules)"
node --test "$SRC/test/live-phones.test.cjs" >/dev/null 2>&1 && echo "   pass" || { echo "   FAILED - nothing changed"; exit 1; }

echo "== bundle"
if grep -q "$MARK" "$BUNDLE"; then
  echo "   already patched"
  [ "$MODE" = "--apply" ] || exit 0
else
  python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --check
fi

echo "== switch settings for campaign-api"
missing=0
for k in FS_ESL_HOST FS_ESL_PORT FS_ESL_PASSWORD; do
  grep -qE "^$k=" "$ENVF" 2>/dev/null || missing=1
done
if [ $missing = 1 ]; then
  for k in FS_ESL_HOST FS_ESL_PORT FS_ESL_PASSWORD; do
    grep -qE "^$k=" "$DEFAULT_ENV" || { echo "   STOPPING: $DEFAULT_ENV has no $k to copy"; exit 1; }
  done
  echo "   will copy FS_ESL_HOST / FS_ESL_PORT / FS_ESL_PASSWORD from default-api (values not shown)"
else
  echo "   already present"
fi

if [ "$MODE" != "--apply" ]; then
  echo
  echo "Dry run - nothing changed. Re-run with --apply."
  exit 0
fi

echo "== apply"
cp -p "$BUNDLE" "$BUNDLE.bak-livephone-$STAMP"
[ -f "$ENVF" ] && cp -p "$ENVF" "$ENVF.bak-livephone-$STAMP"
echo "   backups: $BUNDLE.bak-livephone-$STAMP${ENVF:+ and $ENVF.bak-livephone-$STAMP}"
install -m 0644 "$SRC/mcm-live-phones.cjs" "$HELPER"
if [ $missing = 1 ]; then
  { echo; echo "# $MARK: the dialer asks the switch which phones are registered (read-only)"; grep -E "^FS_ESL_(HOST|PORT|PASSWORD)=" "$DEFAULT_ENV"; } >> "$ENVF"
fi
grep -q "$MARK" "$BUNDLE" || python3 "$SRC/patch_bundle.py" "$BUNDLE" "$HELPER" --apply
if ! node --check "$BUNDLE"; then
  echo "   the patched bundle does not parse - restoring"; cp -p "$BUNDLE.bak-livephone-$STAMP" "$BUNDLE"; exit 1
fi
pm2 restart campaign-api --update-env >/dev/null
sleep 8
STATUS=$(online)
echo "   campaign-api: $STATUS"
if [ "$STATUS" != "online" ]; then
  echo "   not online - rolling back"; bash "$0" --rollback; exit 1
fi
echo
echo "Done. Start a Progressive campaign with one agent signed in: the dialer should"
echo "dial one lead for that agent only. Undo: bash $0 --rollback"
