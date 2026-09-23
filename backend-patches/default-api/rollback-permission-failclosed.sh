#!/usr/bin/env bash
#
# Undo: B-NEW-4 - make the permission gate fail CLOSED, so a missing PERMISSION_ENFORCE cannot silently disable authorisation platform-wide.
# Restores the newest .bak-failclosed- backup the patcher wrote beside the file, re-checks
# syntax, and (only with --reload) restarts default-api. One file, one inserted
# block, no schema change, nothing else to undo.
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/middlewares/PermissionGuard.js
RELOAD=0
for a in "$@"; do case "$a" in --reload) RELOAD=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-failclosed-* 2>/dev/null || { echo 'NO BACKUP FOUND - never applied here, or the backup was removed'; exit 1; }"

echo; echo "=== restoring the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-failclosed-* | head -1)
  echo \"restoring: \$B\"
  md5sum \$B $F
  cp -p \$B $F
  node --check $F && echo '    syntax ok'
  echo '--- marker must now be 0; the control symbol must still be present ---'
  echo -n '  marker MCM_PERMISSION_FAILCLOSED_V1: '; grep -c 'MCM_PERMISSION_FAILCLOSED_V1' $F || true
  echo -n '  CONTROL directTypeGuard/RequirePermission: '; grep -cE 'directTypeGuard|RequirePermission' $F
  md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. Re-run with --reload to put it back in the running process."
  exit 0
fi
echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e; pm2 restart default-api >/dev/null; sleep 4; pm2 describe default-api | grep -iE 'status|uptime' | head -2"
echo; echo "After rollback the exposure is OPEN again. Re-run only the CONTROL cases, not the attacks."
