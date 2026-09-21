#!/usr/bin/env bash
#
# TS-1 - stop one company renaming or deleting another company's offices.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# "NOT APPLIED" is a status note, not a promise that running it is safe.
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-TENANT-SCOPING-2026-09-20.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite) - the only box running this
# product's API. Bare IP on purpose: the `mcm-api-new` ssh alias does not
# authenticate as root from here, the bare host does. 142.93.121.121 is RETIRED.
#
# TOUCHES ONE FILE: dist/controllers/SiteController.js
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#   * --apply patches and syntax-checks but does NOT reload.
#   * --reload is a separate explicit flag.
#   * The patcher writes its backup in the same operation that rewrites, asserts
#     every anchor appears exactly once, and is idempotent.
#
# BEFORE APPROVING, RUN THE PRECONDITION IN THE PATCHER'S HEADER:
#   any `sites` row with company_uuid IS NULL becomes unreachable to its owner.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/controllers/SiteController.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_site_tenant_scope.py"
EXPECT_BEFORE=8cb9768767e92020f6e18a276e8d2362
EXPECT_AFTER=91403457accfbac9c1e3993eb1df7b11

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "file: $F"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F"
echo "expected before: $EXPECT_BEFORE"
echo "expected after:  $EXPECT_AFTER   (predicted from a local dry run on the same bytes)"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_site_tenant_scope.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_site_tenant_scope.py --check; rm -f /tmp/patch_site_tenant_scope.py"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_site_tenant_scope.py --apply
  echo '--- node --check ---'
  node --check $F && echo '    syntax ok'
  echo '--- second run must be a no-op ---'
  python3 /tmp/patch_site_tenant_scope.py --apply
  rm -f /tmp/patch_site_tenant_scope.py
  echo '--- md5 now ---'; md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-site-tenant-scope.sh"
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart default-api >/dev/null
  sleep 4
  pm2 describe default-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"default-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- markers in the running file: '; grep -c 'MCM_SITE_TENANT_SCOPE_V1' $F"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/default-api/tests/verify-site-tenant-scope.sh"
echo "Rollback if anything fails: bash backend-patches/default-api/rollback-site-tenant-scope.sh --reload"
