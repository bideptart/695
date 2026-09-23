#!/usr/bin/env bash
#
# Undo the API guard truth dist patches. Restores the newest .bak-apiguard-* the
# patcher wrote beside each file, re-checks syntax, and proves the undo by md5.
# Does NOT reload unless --reload is passed.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite).
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
ROOT=/var/www/prod/default-api/dist
F1="$ROOT/routers/didWRoute.js"
F2="$ROOT/routers/TenantRouter/tenantCompanySettings.js"
F3="$ROOT/routers/didRoute.js"
F4="$ROOT/routers/callQueueRoute.js"
ALL="$F1 $F2 $F3 $F4"
MARKER=MCM_API_GUARD_TRUTH_V1

RELOAD=0
for a in "$@"; do
  case "$a" in
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== target ==="
ssh "$HOST" "hostname; date -u"

echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $F1.bak-apiguard-* $F2.bak-apiguard-* $F3.bak-apiguard-* $F4.bak-apiguard-* 2>/dev/null || {
  echo 'NO BACKUP FOUND - never applied here, or the backups were removed'; exit 1; }"

echo; echo "=== restoring the newest backup of each file ==="
ssh "$HOST" "set -e
  for F in $ALL; do
    B=\$(ls -1t \$F.bak-apiguard-* 2>/dev/null | head -1) || true
    if [ -z \"\$B\" ]; then echo \"  \$F: no backup, skipped\"; continue; fi
    echo \"  restoring \$B\"
    cp -p \$B \$F
    node --check \$F && echo '    syntax ok'
    echo -n '    marker must now be 0: '; grep -c $MARKER \$F || true
  done
  echo '--- CONTROL: a symbol that must still be present in each file ---'
  echo -n '  didWRoute  AuthMiddleware_1: '; grep -c 'AuthMiddleware_1' $F1
  echo -n '  tenantCS   RequirePermission: '; grep -c 'RequirePermission' $F2
  echo -n '  didRoute   RequirePermission (expect 11): '; grep -c 'RequirePermission' $F3
  echo -n '  callQueue  mcmShadow: '; grep -c 'mcmShadow' $F4
  echo '--- the OLD key shape must be BACK after a key rollback ---'
  echo -n '  didRoute  virtual_numbers.access.VIRTUAL_NUMBER (expect 11): '; grep -c 'virtual_numbers.access.VIRTUAL_NUMBER' $F3 || true
  echo '--- md5 after rollback (compare against the README table) ---'
  md5sum $ALL"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. The running process still has the patched code."
  echo "Re-run with --reload to put the rollback into the running process."
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime' | head -2"

echo
echo "After rollback POST /api/didw/list answers the open internet again, and a"
echo "non-admin can reach the company-settings save path again. Re-run only the"
echo "CONTROL half of each pair in the README, not the attack half."
