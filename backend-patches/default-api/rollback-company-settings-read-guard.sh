#!/usr/bin/env bash
#
# Undo TS-2. Restores the newest .bak-csreadguard- backups beside BOTH patched
# files and removes the middleware this patch installed. The router must be
# restored BEFORE the middleware is removed, or a reload in between would find a
# require() pointing at a file that is gone.
#
# AFTER ROLLBACK the company's security policy is readable by everyone signed in
# again. Re-run only the CONTROL cases, not the attacks.
#
set -euo pipefail
HOST="${HOST:-root@104.194.8.181}"
D=/var/www/prod/default-api/dist
G=$D/middlewares/CompanySettingsReadGuard.js
R=$D/routers/TenantRouter/tenantCompanySettings.js
C=$D/controllers/Tenant/TenantCompanySettingsController.js
RELOAD=0
for a in "$@"; do case "$a" in --reload) RELOAD=1 ;; *) echo "unknown argument: $a" >&2; exit 2 ;; esac; done

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo; echo "=== backups available ==="
ssh "$HOST" "ls -1t $R.bak-csreadguard-* $C.bak-csreadguard-* 2>/dev/null || { echo 'NO BACKUP FOUND - never applied here, or the backups were removed'; exit 1; }"

echo; echo "=== restoring, router and controller first, middleware removed last ==="
ssh "$HOST" "set -e
  BR=\$(ls -1t $R.bak-csreadguard-* | head -1)
  BC=\$(ls -1t $C.bak-csreadguard-* | head -1)
  echo \"restoring: \$BR\"; echo \"restoring: \$BC\"
  md5sum \$BR \$BC
  cp -p \$BR $R
  cp -p \$BC $C
  node --check $R && node --check $C && echo '    syntax ok, both'
  rm -f $G
  echo '--- the undo proves itself ---'
  echo -n '  marker in router (want 0):        '; grep -c 'MCM_COMPANY_SETTINGS_READ_GUARD_V1' $R || true
  echo -n '  marker in controller (want 0):    '; grep -c 'MCM_COMPANY_SETTINGS_READ_GUARD_V1' $C || true
  echo -n '  middleware removed (want absent): '; test -e $G && echo 'STILL PRESENT - PROBLEM' || echo 'absent'
  echo -n '  CONTROL save guard still there (want 1): '; grep -c 'RequireCompanySectionPermission' $R
  echo -n '  CONTROL queue mirror still there (want 1): '; grep -c 'section) || \"\") === \"queue\"' $C
  md5sum $R $C"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. Re-run with --reload to put it back in the running process."
  exit 0
fi
echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e; pm2 restart default-api >/dev/null; sleep 4; pm2 describe default-api | grep -iE 'status|uptime' | head -2"
echo; echo "Rolled back. The company security section is readable by everyone signed in again."
