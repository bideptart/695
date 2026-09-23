#!/usr/bin/env bash
#
# TS-2 - stop every signed-in person reading the company's security policy,
# without breaking the read that every page of the website depends on.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only; owner's explicit approval per occasion.
# Full evidence: docs/BUILD-TENANT-SCOPING-2026-09-20.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
#
# TOUCHES THREE FILES, in this order (the new middleware FIRST, because a router
# that requires a file which is not there yet will not load):
#   dist/middlewares/CompanySettingsReadGuard.js        NEW
#   dist/routers/TenantRouter/tenantCompanySettings.js
#   dist/controllers/Tenant/TenantCompanySettingsController.js
#
# `list` is deliberately NOT gated. The patcher asserts that it stays ungated.
#
# SAFETY: default is --check (dry run); --apply patches without reloading;
# --reload is separate. Backups are written in the same operation as each rewrite.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HOST="${HOST:-root@104.194.8.181}"
D=/var/www/prod/default-api/dist
G=$D/middlewares/CompanySettingsReadGuard.js
R=$D/routers/TenantRouter/tenantCompanySettings.js
C=$D/controllers/Tenant/TenantCompanySettingsController.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_company_settings_read_guard.py"
GUARD="$HERE/CompanySettingsReadGuard.dist.js"

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;; --apply) MODE=apply ;; --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }
[ -f "$GUARD" ]   || { echo "missing middleware: $GUARD" >&2; exit 1; }

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
ssh "$HOST" "for f in $R $C; do stat -c '  %n mtime=%y size=%s' \$f; md5sum \$f; done"
cat <<'EXP'
expected before: router     f4e1d0f0608908409aad6fab15b8f291
expected before: controller e7f7c803d3c9f4b59d0782cb8d840a9b
expected after:  router     c1c80479d7dd0de756af9e2f485f614c
expected after:  controller 339db4a962fff8b204fcea7423db27d6
expected:        new guard  6517a01c8865cdd41e06b536d211be09
(all four predicted from a local dry run on exactly these bytes)
EXP

echo; echo "=== shipping the patcher and the new middleware ==="
ssh "$HOST" "cat > /tmp/patch_company_settings_read_guard.py" < "$PATCHER"
ssh "$HOST" "cat > /tmp/CompanySettingsReadGuard.js" < "$GUARD"
ssh "$HOST" "node --check /tmp/CompanySettingsReadGuard.js && echo '  new middleware: syntax ok'"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_company_settings_read_guard.py --check; rm -f /tmp/patch_company_settings_read_guard.py /tmp/CompanySettingsReadGuard.js"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (each rewrite writes its backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_company_settings_read_guard.py --apply
  echo '--- node --check all three ---'
  for f in $G $R $C; do node --check \$f && echo \"    syntax ok: \$f\"; done
  echo '--- second run must be a no-op ---'
  python3 /tmp/patch_company_settings_read_guard.py --apply
  rm -f /tmp/patch_company_settings_read_guard.py /tmp/CompanySettingsReadGuard.js
  echo '--- md5 now ---'; md5sum $G $R $C
  echo '--- list MUST still be ungated ---'
  grep -n 'company-settings/list' $R"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-company-settings-read-guard.sh"
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null; sleep 4
  pm2 describe default-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the files it runs ---'
  stat -c 'file  mtime: %y  %n' $G $R $C
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"default-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- guard call sites in the running router (want 3): '; grep -c 'RequireAdminForSensitiveSection' $R"

echo
echo "NOW RUN THE VERIFICATION: backend-patches/default-api/tests/verify-company-settings-read-guard.sh"
echo "Rollback if anything fails: bash backend-patches/default-api/rollback-company-settings-read-guard.sh --reload"
