#!/usr/bin/env bash
#
# CC-1 part 1 of 3 - tenant-api: POST /api/v1/internal/agent-call-seconds
# Queue and direct talk time out of the tenant's MySQL call_history, for
# campaign-api's agent-day report. Read-only endpoint; no writes anywhere.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-CC1-OCCUPANCY.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite) - the only box running
# this product's API. Bare IP on purpose: the `mcm-api-new` ssh alias does not
# authenticate as root from here, the bare host does. 142.93.121.121 is RETIRED.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#     (Board P0-21: every deploy script in this repo defaults to doing nothing.)
#   * --apply patches and syntax-checks but does NOT reload.
#   * --reload is a separate explicit flag.
#   * The patcher backs up in the same operation that rewrites, is idempotent,
#     and aborts if the compiled file has drifted.
#
# ORDER: this one first. Part 2 (campaign-api) only warns without it.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
DIST=/var/www/prod/tenant-api/dist
ROUTER=$DIST/routers/api.js
NEWFILE=$DIST/controllers/AgentCallSecondsController.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_agent_call_seconds.py"

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "router: $ROUTER"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $ROUTER; md5sum $ROUTER"
echo -n "new controller present already: "; ssh "$HOST" "test -f $NEWFILE && echo yes || echo no"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_agent_call_seconds.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_agent_call_seconds.py --check $DIST; rm -f /tmp/patch_agent_call_seconds.py"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_agent_call_seconds.py $DIST
  echo '--- node --check ---'
  node --check $ROUTER && echo '    router syntax ok'
  node --check $NEWFILE && echo '    controller syntax ok'
  rm -f /tmp/patch_agent_call_seconds.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready."
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart tenant-api >/dev/null
  sleep 4
  pm2 describe tenant-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'router mtime: %y' $ROUTER
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"tenant-api\"))')
  echo \"proc   start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo '--- the route must exist (401 without the secret) and an invented one must not (404) ---'
  for p in internal/agent-call-seconds internal/zzznotaroute; do
    printf '  %-34s ' \"\$p\"
    curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3001/api/v1/\$p
  done"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/campaign-api/tests/verify-cc1-occupancy.sh"
echo "Rollback if anything fails:  bash rollback-agent-call-seconds.sh --reload"
