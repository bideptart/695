#!/usr/bin/env bash
# mcm:disposition-caveat-scope:v1 (CC-18) — one file, one service, on 181.
#
# campaign-api only. No gateway half: this changes the wording of a field in a
# reply that is already routed and already live, so nothing new has to be
# reachable. The frontend is not touched and neither is the phone system.
#
# --check is the DEFAULT. It writes nothing and restarts nothing.
# --apply writes the file. --reload restarts campaign-api. They are SEPARATE on
# purpose: board P0-21 exists because two scripts in this repository had opposite
# defaults and a live call-path deploy happened when a dry run was intended.
#
#   ./deploy.sh                    # dry run
#   ./deploy.sh --apply            # write, restart nothing
#   ./deploy.sh --apply --reload   # write, then restart campaign-api
#
# THE RESTART IS THE CUSTOMER-VISIBLE PART. campaign-api also runs the outbound
# dialler, so --reload belongs in a quiet window, exactly as CC-13's did.
#
# Run on 181 (104.194.8.181). Nothing here touches 215 or the frontend.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUNDLE="${BUNDLE:-/var/www/prod/campaign-api/dist/src/index.js}"
SERVICE="${SERVICE:-campaign-api}"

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
echo " CC-18  scope the agent-name caveat to the rows actually counted"
echo " host   $(hostname)   $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo " bundle $BUNDLE"
echo " mode   $([[ "$APPLY" -eq 1 ]] && echo APPLY || echo 'CHECK (default) — nothing will be written')"
echo "==================================================================="

[[ -f "$BUNDLE" ]] || { echo "BUNDLE MISSING: $BUNDLE" >&2; exit 2; }

echo
echo "--- before ---"
md5sum "$BUNDLE"
ls -l --time-style=full-iso "$BUNDLE"

echo
echo "--- patch ---"
if [[ "$APPLY" -eq 1 ]]; then
  python3 "$HERE/patch_disposition_caveat_scope.py" --apply "$BUNDLE"
else
  python3 "$HERE/patch_disposition_caveat_scope.py" "$BUNDLE"
fi

if [[ "$APPLY" -ne 1 ]]; then
  echo
  echo "CHECK ONLY — nothing was written and nothing was restarted."
  echo "Re-run with --apply (and --reload, in a quiet window) to deploy."
  exit 0
fi

echo
echo "--- after ---"
md5sum "$BUNDLE"

if [[ "$RELOAD" -ne 1 ]]; then
  echo
  echo "WRITTEN BUT NOT RELOADED."
  echo "The file on disk has the change; the RUNNING process does not."
  echo "Until $SERVICE is restarted, the live reply is unchanged."
  echo "Restart with: ./deploy.sh --apply --reload   (or restart $SERVICE yourself)"
  exit 0
fi

echo
echo "--- reload $SERVICE ---"
if command -v pm2 >/dev/null 2>&1 && pm2 describe "$SERVICE" >/dev/null 2>&1; then
  pm2 restart "$SERVICE" --update-env
else
  systemctl restart "$SERVICE"
fi
sleep 3

echo
echo "--- the process must be NEWER than the file, or nothing changed ---"
ls -l --time-style=full-iso "$BUNDLE"
if command -v pm2 >/dev/null 2>&1; then
  pm2 jlist 2>/dev/null | python3 -c '
import sys, json, datetime
try:
    procs = json.load(sys.stdin)
except Exception:
    sys.exit()
for p in procs:
    if "campaign-api" == p.get("name"):
        env = p.get("pm2_env", {})
        up = env.get("pm_uptime")
        started = datetime.datetime.fromtimestamp(up / 1000, datetime.timezone.utc) if up else None
        print("  status            :", env.get("status"))
        print("  unstable_restarts :", env.get("unstable_restarts"))
        if started:
            print("  started (UTC)     :", started.strftime("%Y-%m-%d %H:%M:%S"))
'
fi

echo
echo "DEPLOYED — and that is all this proves. It is NOT live verified."
echo "Live verification is a real queue wrap-up read back through the screen:"
echo "  - with rows saved BEFORE CC-13 in range, the caveat must still appear;"
echo "  - with only rows saved AFTER CC-13 in range, it must be gone;"
echo "  - totals.named_rows must agree with the number in the sentence."
echo
echo "Undo: bash $HERE/rollback_disposition_caveat_scope.sh --apply --reload"
