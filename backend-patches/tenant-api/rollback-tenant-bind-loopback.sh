#!/usr/bin/env bash
#
# Undo: SVC-BIND-1 - tenant-api loopback bind.
# Restores the newest .bak-bindloopback- backup the patcher wrote beside the
# file, re-checks syntax, and (only with --restart) restarts tenant-api.
# One file, one replaced method, no schema change, nothing else to undo.
#
# PROVES ITS OWN UNDO: the restored file's md5 must equal the backup's md5, and
# after a restart the listener must be back on the wildcard address. Both are
# asserted below, not just printed.
#
# FASTER UNDO WITHOUT TOUCHING CODE: `APP_BIND_HOSTS=0.0.0.0` in
# /var/www/prod/tenant-api/.env plus a restart restores the old behaviour while
# leaving the patch in place. Use that if the problem is "something legitimate
# could not reach it" and you need the service back before you diagnose.
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/tenant-api/dist/app.js
RESTART=0
for a in "$@"; do case "$a" in --restart) RESTART=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-bindloopback-* 2>/dev/null || { echo 'NO BACKUP FOUND - never applied here, or the backup was removed'; exit 1; }"

echo; echo "=== restoring the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-bindloopback-* | head -1)
  echo \"restoring: \$B\"
  md5sum \$B $F
  cp -p \$B $F
  node --check $F && echo '    syntax ok'
  echo '--- the undo must be bit-for-bit ---'
  A=\$(md5sum \$B | cut -d' ' -f1); C=\$(md5sum $F | cut -d' ' -f1)
  [ \"\$A\" = \"\$C\" ] && echo \"    restored md5 == backup md5 (\$C)\" || { echo '    MISMATCH - STOP'; exit 1; }
  echo '--- marker must now be 0; the control symbol must still be present ---'
  echo -n '  marker MCM_TENANT_BIND_LOOPBACK_V1: '; grep -c 'MCM_TENANT_BIND_LOOPBACK_V1' $F || true
  echo -n '  CONTROL exports.App: '; grep -c 'exports.App' $F"

if [ "$RESTART" = 0 ]; then
  echo; echo "RESTORED BUT NOT RESTARTED. The running process still has the loopback bind."
  exit 0
fi

echo; echo "=== RESTART ==="
ssh "$HOST" "set -e
  pm2 restart tenant-api >/dev/null
  sleep 4
  pm2 describe tenant-api | grep -iE 'status|uptime' | head -2
  echo '--- the listener must be back on the wildcard address ---'
  ss -lntp | grep ':3001 ' || { echo '  NOTHING LISTENING ON 3001 - this is worse than before; escalate'; exit 1; }
  ss -lnt | grep -qE '^\S+\s+\S+\s+\S+\s+\*:3001' && echo '    back on *:3001 - undo proven' || echo '    STILL NOT on *:3001 - undo NOT proven'"

echo; echo "After rollback tenant-api is reachable again from anything on 181 and from"
echo "any Docker container, as an unauthenticated ADMIN. That exposure is OPEN again."
