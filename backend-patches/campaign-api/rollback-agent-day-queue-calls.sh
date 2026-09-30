#!/usr/bin/env bash
#
# Undo CC-1 part 2 on campaign-api: restore the bundle from the backup the
# patcher wrote in the same operation that rewrote it.
#
# Default is --check: shows what it WOULD restore and PROVES the backup is the
# unpatched shape before anyone commits to it. --apply restores. --reload
# restarts. (Board P0-21: default to doing nothing.)
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/campaign-api/dist/src/index.js
MARKER=MCM_AGENTDAY_QUEUE_CALLS_V1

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
  md5sum $F
  echo -n 'marker in the live bundle now: '; grep -c $MARKER $F || true
  echo '--- backups from this patch, newest first ---'
  ls -1t $F.bak-agentdayqueuecalls-* 2>/dev/null | head -5 || echo '  NONE - nothing to roll back to'"

BACKUP=$(ssh "$HOST" "ls -1t $F.bak-agentdayqueuecalls-* 2>/dev/null | head -1" || true)
if [ -z "$BACKUP" ]; then
  echo; echo "ABORT: no backup from this patch. Nothing to restore." >&2
  echo "Do NOT substitute one of the other .bak-* files in that directory: they are" >&2
  echo "other patches' backups and restoring one would revert their work too." >&2
  exit 1
fi
echo; echo "would restore from: $BACKUP"

echo; echo "=== proving the backup is the UNPATCHED shape ==="
ssh "$HOST" "set -e
  echo -n '  this patch marker in backup (must be 0): '; grep -c $MARKER $BACKUP || true
  echo -n '  agent-day route still in backup (must be 1): '; grep -c 'queue/agent-day/summary' $BACKUP
  echo -n '  campaign call log read still in backup (must be 1): '
  grep -c 'const CallLog = tenantDB.models.campaign_call_logs' $BACKUP
  echo -n '  backup parses: '; node --check $BACKUP && echo yes"

if [ "$MODE" = check ]; then
  echo; echo "Dry run only. Re-run with --apply (then --reload) to actually undo."
  exit 0
fi

echo; echo "=== RESTORING ==="
ssh "$HOST" "set -e
  cp -a $F $F.beforerollback-\$(date -u +%Y%m%d-%H%M%S)
  cp -a $BACKUP $F
  node --check $F && echo '  syntax ok'
  echo -n '  marker now (must be 0): '; grep -c $MARKER $F || true
  md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. Re-run with --reload."
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart campaign-api >/dev/null
  sleep 5
  pm2 describe campaign-api | grep -iE 'status|uptime|restarts' | head -3
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"campaign-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo '--- agent-day must still answer: 401 without headers, and an invented route 404 ---'
  for p in queue/agent-day/summary queue/zzznotaroute; do
    printf '  %-32s ' \"\$p\"
    curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3008/api/v1/campaign/\$p
  done"
echo
echo "The report is back to campaign-calls-only. tenant-api's endpoint (part 1) is"
echo "harmless if left in place - nothing calls it once this is rolled back."
