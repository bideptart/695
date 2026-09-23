#!/usr/bin/env bash
#
# Undo CC-1 part 1 on tenant-api: restore the router from the backup the
# patcher wrote, and remove the controller file it created.
#
# Default is --check: it shows what it WOULD restore and proves the backup
# exists and is the unpatched shape. --apply restores. --reload restarts.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
DIST=/var/www/prod/tenant-api/dist
ROUTER=$DIST/routers/api.js
NEWFILE=$DIST/controllers/AgentCallSecondsController.js
MARKER=MCM_AGENT_CALL_SECONDS_V1

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== what is there now ==="
ssh "$HOST" "hostname; date -u
  md5sum $ROUTER
  echo -n 'marker in router now: '; grep -c $MARKER $ROUTER || true
  echo -n 'controller present:   '; test -f $NEWFILE && echo yes || echo no
  echo '--- backups, newest last ---'
  ls -1t $ROUTER.bak-agentcallseconds-* 2>/dev/null | tail -5 || echo '  NONE - nothing to roll back to'"

BACKUP=$(ssh "$HOST" "ls -1t $ROUTER.bak-agentcallseconds-* 2>/dev/null | head -1" || true)
if [ -z "$BACKUP" ]; then
  echo; echo "ABORT: no backup found. Nothing to restore." >&2
  exit 1
fi
echo; echo "would restore from: $BACKUP"

echo; echo "=== proving the backup is the UNPATCHED shape ==="
ssh "$HOST" "set -e
  echo -n '  marker in backup (must be 0): '; grep -c $MARKER $BACKUP || true
  echo -n '  live-call-today-summary route in backup (must be 1): '
  grep -c 'internal/live-call-today-summary' $BACKUP
  echo -n '  backup parses: '; node --check $BACKUP && echo yes"

if [ "$MODE" = check ]; then
  echo; echo "Dry run only. Re-run with --apply (then --reload) to actually undo."
  exit 0
fi

echo; echo "=== RESTORING ==="
ssh "$HOST" "set -e
  cp -a $ROUTER $ROUTER.beforerollback-\$(date -u +%Y%m%d-%H%M%S)
  cp -a $BACKUP $ROUTER
  rm -f $NEWFILE
  node --check $ROUTER && echo '  router syntax ok'
  echo -n '  marker now (must be 0): '; grep -c $MARKER $ROUTER || true
  echo -n '  controller now: '; test -f $NEWFILE && echo 'STILL PRESENT - wrong' || echo removed
  md5sum $ROUTER"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. Re-run with --reload."
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart tenant-api >/dev/null
  sleep 4
  pm2 describe tenant-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the removed route must be gone (404), the one beside it must remain (401) ---'
  for p in internal/agent-call-seconds internal/live-call-today-summary; do
    printf '  %-38s ' \"\$p\"
    curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3001/api/v1/\$p
  done"
echo
echo "Expected after a good rollback: agent-call-seconds 404, live-call-today-summary 401."
