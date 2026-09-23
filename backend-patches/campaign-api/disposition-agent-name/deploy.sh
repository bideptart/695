#!/usr/bin/env bash
# mcm:disposition-agent-name:v1 (CC-13) — one service, one file.
#
# campaign-api keeps WHO chose a wrap-up code, by mapping the wire's
# `name`/`uuid` onto the storage schema's `fullName`/`user_uuid` at the single
# place that writes them. default-api is NOT touched: it forwards the body
# verbatim and has no say in the shape.
#
# --check is the DEFAULT. It writes nothing and restarts nothing.
# --apply writes the file. --reload restarts campaign-api. They are SEPARATE on
# purpose: board P0-21 exists because two scripts in this repository had
# opposite defaults and a live call-path deploy happened when a dry run was
# intended.
#
#   ./deploy.sh                    # dry run
#   ./deploy.sh --apply            # write the file, restart nothing
#   ./deploy.sh --apply --reload   # write the file, then restart campaign-api
#
# Run on 181 (104.194.8.181). Nothing here touches 215 or the frontend.
#
# RESTARTING campaign-api IS CUSTOMER-VISIBLE. It runs the outbound dialler and
# the campaign live state. Restart in a quiet window, with the owner's approval,
# and not while another agent is deploying.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE="${BUNDLE:-/var/www/prod/campaign-api/dist/src/index.js}"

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
echo " mcm:disposition-agent-name:v1   (CC-13)"
echo " mode        : $([[ $APPLY -eq 1 ]] && echo APPLY || echo 'CHECK (default — nothing is written)')"
echo " reload      : $([[ $RELOAD -eq 1 ]] && echo YES || echo 'no')"
echo " host        : $(hostname)  ($(hostname -I 2>/dev/null | awk '{print $1}'))"
echo " campaign-api: $BUNDLE"
echo "==================================================================="
echo

python3 "$HERE/patch_disposition_agent_name.py" $([[ $APPLY -eq 1 ]] && echo --apply) "$BUNDLE"

if [[ "$APPLY" -ne 1 ]]; then
  echo
  echo "CHECK ONLY — nothing was written and nothing was restarted."
  echo "Re-run with --apply (and then --reload) once the owner has approved."
  exit 0
fi

if [[ "$RELOAD" -ne 1 ]]; then
  echo
  echo "WRITTEN BUT NOT RELOADED."
  echo "The file on disk carries the patch; the RUNNING process does not."
  echo "Nothing has changed for a customer yet. Re-run with --apply --reload."
  exit 0
fi

echo
echo "--- reloading campaign-api -----------------------------------------"
pm2 restart campaign-api --update-env
sleep 4

echo
echo "--- process newer than file? (the only proof the patch is RUNNING) --"
echo "  file    : $(stat -c '%y' "$BUNDLE")"
echo "  process : $(pm2 jlist | python3 -c "
import sys, json, datetime
for p in json.load(sys.stdin):
    if p['name'] == 'campaign-api':
        t = p['pm2_env'].get('pm_uptime')
        print(datetime.datetime.fromtimestamp(t/1000).isoformat() if t else 'unknown', '(pid', p['pid'], ', restarts', p['pm2_env'].get('restart_time'), ')')
" 2>/dev/null || echo unknown)"
echo
echo "A newer file than process means the patch is on disk but NOT running."
echo
echo "Now run the live verification. Read its header first — it WRITES two"
echo "marked rows and it must not be run with a real on-duty agent's token:"
echo "  bash $HERE/verify-live.sh"
