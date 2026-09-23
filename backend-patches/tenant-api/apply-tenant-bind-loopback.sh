#!/usr/bin/env bash
#
# SVC-BIND-1 - tenant-api stops listening on every interface and binds the two
# loopback addresses instead (127.0.0.1 and ::1).
#
# *** NOT APPLIED. This script has never been run against 181. ***
# "NOT APPLIED" is a status note, not a promise that running it is safe.
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-SERVICE-HARDENING-2026-09-20.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite) - the only box running this
# product's API. Bare IP on purpose: the `mcm-api-new` ssh alias does not
# authenticate as root from here, the bare host does. 142.93.121.121 is RETIRED.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, restarts nothing.
#   * --apply patches and syntax-checks but does NOT restart.
#   * --restart is a separate explicit flag.
#   * The patcher backs up in the same operation that rewrites, is idempotent,
#     and aborts if the compiled file has drifted.
#
# WHY RESTART AND NOT RELOAD: a listener's bind address is fixed when the
# process starts. Patching the file changes nothing until tenant-api restarts.
# pm2 runs tenant-api in fork mode, so "reload" is a restart anyway - in-flight
# requests are dropped. tenant-api served 818 requests on 20 Sep up to 05:42 UTC,
# so the window is small, but it is not zero. Pick a quiet minute.
#
set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/tenant-api/dist/app.js
EXPECT_MD5=7d064acf9cccd6debc63579a847deece   # read live 20 Sep 2026, size 1564
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_tenant_bind_loopback.py"

MODE=check; RESTART=0
for a in "$@"; do
  case "$a" in
    --check)   MODE=check ;;
    --apply)   MODE=apply ;;
    --restart) RESTART=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done
[ -f "$PATCHER" ] || { echo "missing patcher: $PATCHER" >&2; exit 1; }

echo "=== target ==="
ssh "$HOST" "hostname; date -u"
echo "file: $F"
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F"

echo; echo "=== bind address BEFORE (this is what we are changing) ==="
ssh "$HOST" "ss -lntp | grep ':3001 ' || echo '  nothing listening on 3001'"

echo; echo "=== who dials tenant-api, from its own request log (not from code) ==="
ssh "$HOST" "for d in 2026-09-18 2026-09-19 2026-09-20; do
  f=/var/www/prod/tenant-api/logs/requests-\$d.log
  [ -f \"\$f\" ] || continue
  echo \"  -- \$d\"
  grep -oE 'Request: [A-Z]+ [^/[:space:]]*' \"\$f\" | awk '{print \$3}' | sort | uniq -c | sort -rn | head -5 | sed 's/^/    /'
done"
echo "  (anything that is not localhost:3001 / 127.0.0.1:3001 would break on restart)"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_tenant_bind_loopback.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing restarted) ==="
  ssh "$HOST" "python3 /tmp/patch_tenant_bind_loopback.py --check $F; rm -f /tmp/patch_tenant_bind_loopback.py"
  echo; echo "Dry run only. Re-run with --apply (then --restart) once the owner has approved."
  exit 0
fi

echo; echo "=== drift check against the bytes this patch was written for ==="
ssh "$HOST" "set -e
  GOT=\$(md5sum $F | cut -d' ' -f1)
  if [ \"\$GOT\" != '$EXPECT_MD5' ] && ! grep -q MCM_TENANT_BIND_LOOPBACK_V1 $F; then
    echo \"ABORT: $F is md5 \$GOT, expected $EXPECT_MD5 and the marker is absent.\" >&2
    echo '       Somebody else changed this file. Re-read it before patching.' >&2
    exit 1
  fi
  echo '  ok'"

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_tenant_bind_loopback.py --apply $F
  echo '--- node --check ---'
  node --check $F && echo '    syntax ok'
  rm -f /tmp/patch_tenant_bind_loopback.py"

if [ "$RESTART" = 0 ]; then
  echo; echo "PATCHED BUT NOT RESTARTED. The running process is still bound to *:3001."
  echo "Re-run with --restart when ready, then run tests/verify-tenant-bind-loopback.sh"
  exit 0
fi

echo; echo "=== RESTART ==="
ssh "$HOST" "set -e
  pm2 restart tenant-api >/dev/null
  sleep 4
  pm2 describe tenant-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"tenant-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo '--- bind address AFTER ---'
  ss -lntp | grep ':3001 ' || echo '  NOTHING LISTENING ON 3001 - ROLL BACK NOW'"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/tenant-api/tests/verify-tenant-bind-loopback.sh"
echo "Rollback if anything fails:  bash rollback-tenant-bind-loopback.sh --restart"
