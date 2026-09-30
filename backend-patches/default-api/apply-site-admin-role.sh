#!/usr/bin/env bash
#
# TS-1b - offices are managed by administrators, like every /policy route in the
# same router.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# *** THIS IS A PRODUCT DECISION, NOT A SECURITY FIX. It is deliberately NOT
#     part of apply-site-tenant-scope.sh. The tenant scoping closes the
#     cross-tenant hole on its own. Approving that one does NOT approve this
#     one. Read the header of patch_site_admin_role.py before running it. ***
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
# TOUCHES ONE FILE: dist/routers/siteRoute.js
#
# SAFETY: default is --check (dry run); --apply patches without reloading;
# --reload is separate. The patcher backs up in the same operation and is idempotent.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/routers/siteRoute.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_site_admin_role.py"
EXPECT_BEFORE=628695f002cbc64388e27a6b0134f9f0
EXPECT_AFTER=1db9325d5a3a927c94892acaae4ebca2

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;; --apply) MODE=apply ;; --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="; ssh "$HOST" "hostname; date -u"
echo "file: $F"; ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F"
echo "expected before: $EXPECT_BEFORE"
echo "expected after:  $EXPECT_AFTER   (predicted from a local dry run on the same bytes)"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_site_admin_role.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_site_admin_role.py --check; rm -f /tmp/patch_site_admin_role.py"
  echo; echo "Dry run only. This one also needs the roles query in the patcher header answered first."
  exit 0
fi

echo; echo "=== APPLYING ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_site_admin_role.py --apply
  echo '--- node --check ---'; node --check $F && echo '    syntax ok'
  echo '--- second run must be a no-op ---'; python3 /tmp/patch_site_admin_role.py --apply
  rm -f /tmp/patch_site_admin_role.py; md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  exit 0
fi
echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null; sleep 4
  pm2 describe default-api | grep -iE 'status|uptime|restarts' | head -3
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"default-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- markers in the running file: '; grep -c 'MCM_SITE_ADMIN_ROLE_V1' $F"
echo; echo "Rollback: bash backend-patches/default-api/rollback-site-admin-role.sh --reload"
