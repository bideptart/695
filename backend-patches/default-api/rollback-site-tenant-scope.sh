#!/usr/bin/env bash
#
# Undo TS-1. Restores the newest .bak-sitescope- backup the patcher wrote beside
# SiteController.js, re-checks syntax, and (only with --reload) restarts
# default-api. One file, three edited blocks, no schema change.
#
# AFTER ROLLBACK THE CROSS-TENANT HOLE IS OPEN AGAIN. Re-run only the CONTROL
# cases (a company editing its own office), never the cross-tenant attack.
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/controllers/SiteController.js
RELOAD=0
for a in "$@"; do case "$a" in --reload) RELOAD=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-sitescope-* 2>/dev/null || { echo 'NO BACKUP FOUND - never applied here, or the backup was removed'; exit 1; }"

echo; echo "=== restoring the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-sitescope-* | head -1)
  echo \"restoring: \$B\"
  echo '--- md5 of the backup, then of the file being replaced ---'; md5sum \$B $F
  cp -p \$B $F
  node --check $F && echo '    syntax ok'
  echo '--- the undo proves itself: marker must be 0, controls must still be there ---'
  echo -n '  marker MCM_SITE_TENANT_SCOPE_V1 (want 0): '; grep -c 'MCM_SITE_TENANT_SCOPE_V1' $F || true
  echo -n '  CONTROL scoped list (want 1):             '; grep -c 'where: Object.assign({ company_uuid }' $F
  echo -n '  CONTROL unscoped destroy is back (want 1):'; grep -c 'destroy({ where: { uuid } })' $F
  echo -n '  md5 must equal the backup: '; md5sum $F | cut -d' ' -f1"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. Re-run with --reload to put it back in the running process."
  exit 0
fi
echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e; pm2 restart default-api >/dev/null; sleep 4; pm2 describe default-api | grep -iE 'status|uptime' | head -2"
echo; echo "Rolled back. The cross-tenant office hole is OPEN again."
