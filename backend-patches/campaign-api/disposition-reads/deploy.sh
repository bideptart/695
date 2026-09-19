#!/usr/bin/env bash
# mcm:disposition-reads:v1 — deploy both halves, in the only order that is safe.
#
#   1. campaign-api   gets the three reads
#   2. default-api    gets the gateway lines that reach them
#
# That order matters: a gateway line pointing at a campaign-api route that does
# not exist yet answers 404 through the gateway. The reverse order is never
# briefly wrong, so campaign-api goes first and default-api second.
#
# --check is the DEFAULT. It writes nothing and restarts nothing.
# --apply writes the files. --reload restarts the services. They are SEPARATE
# on purpose: board P0-21 exists because two scripts in this repository had
# opposite defaults and a live call-path deploy happened when a dry run was
# intended.
#
#   ./deploy.sh                    # dry run, both halves
#   ./deploy.sh --apply            # write both halves, restart nothing
#   ./deploy.sh --apply --reload   # write both halves, then restart both services
#
# Run on 181 (104.194.8.181). Nothing here touches 215 or the frontend.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GATEWAY_DIR="${GATEWAY_DIR:-$HERE/../../default-api/disposition-reads}"

BUNDLE="${BUNDLE:-/var/www/prod/campaign-api/dist/src/index.js}"
GW_ROOT="${GW_ROOT:-/var/www/prod/default-api/dist}"

APPLY=0; RELOAD=0
for a in "$@"; do
  case "$a" in
    --apply)  APPLY=1 ;;
    --reload) RELOAD=1 ;;
    --check)  APPLY=0 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

if [[ "$RELOAD" -eq 1 && "$APPLY" -ne 1 ]]; then
  echo "--reload without --apply does nothing useful. Refusing." >&2
  exit 2
fi

echo "==================================================================="
echo " mcm:disposition-reads:v1"
echo " mode        : $([[ $APPLY -eq 1 ]] && echo APPLY || echo 'CHECK (default — nothing is written)')"
echo " reload      : $([[ $RELOAD -eq 1 ]] && echo YES || echo 'no')"
echo " host        : $(hostname)  ($(hostname -I 2>/dev/null | awk '{print $1}'))"
echo " campaign-api: $BUNDLE"
echo " default-api : $GW_ROOT"
echo "==================================================================="

echo
echo "--- 1/2  campaign-api: the three reads -----------------------------"
python3 "$HERE/patch_disposition_reads.py" $([[ $APPLY -eq 1 ]] && echo --apply) "$BUNDLE"

echo
echo "--- 2/2  default-api: the gateway lines ----------------------------"
python3 "$GATEWAY_DIR/patch_gateway_disposition_reads.py" $([[ $APPLY -eq 1 ]] && echo --apply) --root "$GW_ROOT"

if [[ "$APPLY" -ne 1 ]]; then
  echo
  echo "CHECK ONLY — nothing was written and nothing was restarted."
  echo "Re-run with --apply (and then --reload) once the owner has approved."
  exit 0
fi

if [[ "$RELOAD" -ne 1 ]]; then
  echo
  echo "WRITTEN BUT NOT RELOADED."
  echo "The files on disk carry the patch; the RUNNING processes do not."
  echo "Nothing has changed for a customer yet. Re-run with --apply --reload."
  exit 0
fi

echo
echo "--- reloading ------------------------------------------------------"
for svc in campaign-api default-api; do
  echo "restarting $svc ..."
  pm2 restart "$svc" --update-env
done
sleep 4

echo
echo "--- process newer than file? (the only proof the patch is RUNNING) --"
for pair in "campaign-api|$BUNDLE" "default-api|$GW_ROOT/routers/campaignRoute.js"; do
  svc="${pair%%|*}"; f="${pair##*|}"
  echo "  $svc"
  echo "    file    : $(stat -c '%y' "$f")"
  echo "    process : $(pm2 jlist | python3 -c "
import sys, json, datetime
for p in json.load(sys.stdin):
    if p['name'] == '$svc':
        t = p['pm2_env'].get('pm_uptime')
        print(datetime.datetime.fromtimestamp(t/1000).isoformat() if t else 'unknown', '(pid', p['pid'], ', restarts', p['pm2_env'].get('restart_time'), ')')
" 2>/dev/null || echo unknown)"
done

echo
echo "Now run the live verification (it needs a real token):"
echo "  bash $HERE/verify-live.sh"
