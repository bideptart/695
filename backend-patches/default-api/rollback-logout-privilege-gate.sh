#!/usr/bin/env bash
#
# Undo the Q-2 logout privilege gate on the running default-api dist.
#
# Restores the newest .bak-logoutgate-* the patcher wrote beside the file,
# syntax-checks it, and (only with --reload) restarts default-api.
#
# The patch touches ONE file and adds ONE contiguous block. There is no schema
# change, no migration, and nothing to undo anywhere else.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/controllers/AuthController.js
RELOAD=0
for a in "$@"; do
  case "$a" in
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== target ==="
ssh "$HOST" "hostname; date -u"

echo
echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-logoutgate-* 2>/dev/null || { echo 'NO BACKUP FOUND - the patch was never applied here, or the backup was removed'; exit 1; }"

echo
echo "=== restoring the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-logoutgate-* | head -1)
  echo \"restoring: \$B\"
  md5sum \$B $F
  cp -p \$B $F
  node --check $F && echo '    syntax ok'
  echo '--- marker must now be GONE (0), control AuthController must still be there ---'
  echo -n '  MCM_LOGOUT_PRIVILEGE_GATE_V1: '; grep -c 'MCM_LOGOUT_PRIVILEGE_GATE_V1' $F || true
  echo -n '  control logOutUser:           '; grep -c 'logOutUser' $F
  md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo
  echo "RESTORED BUT NOT RELOADED. Re-run with --reload to put it back in the running process."
  exit 0
fi

echo
echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime' | head -2"

echo
echo "After rollback the hole is OPEN again: confirm by re-running the CONTROL only"
echo "(a person signing out their own other devices). Do NOT re-run the attack."
