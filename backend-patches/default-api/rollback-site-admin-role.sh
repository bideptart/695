#!/usr/bin/env bash
#
# Undo TS-1b. Restores the newest .bak-siteadminrole- backup beside siteRoute.js.
# Rolling this back does NOT reopen the cross-tenant hole - that is TS-1, a
# different file. It only lets non-administrators manage offices again.
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/routers/siteRoute.js
RELOAD=0
for a in "$@"; do case "$a" in --reload) RELOAD=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $F.bak-siteadminrole-* 2>/dev/null || { echo 'NO BACKUP FOUND'; exit 1; }"
echo; echo "=== restoring the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t $F.bak-siteadminrole-* | head -1); echo \"restoring: \$B\"
  md5sum \$B $F
  cp -p \$B $F
  node --check $F && echo '    syntax ok'
  echo '--- the undo proves itself ---'
  echo -n '  marker MCM_SITE_ADMIN_ROLE_V1 (want 0):        '; grep -c 'MCM_SITE_ADMIN_ROLE_V1' $F || true
  echo -n '  CONTROL /policy RequireAdminRole (want 14):    '; grep -c 'RoleGuard_1.RequireAdminRole' $F
  echo -n '  CONTROL report modes untouched (want 12):      '; grep -c 'mode: \"report\"' $F
  md5sum $F"
if [ "$RELOAD" = 0 ]; then echo; echo "RESTORED BUT NOT RELOADED."; exit 0; fi
echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e; pm2 restart default-api >/dev/null; sleep 4; pm2 describe default-api | grep -iE 'status|uptime' | head -2"
