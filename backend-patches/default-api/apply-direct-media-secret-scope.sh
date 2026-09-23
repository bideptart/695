#!/usr/bin/env bash
#
# B-NEW-3 - scope the switch's shared secret to greeting/prompt, so it can no longer open call recordings, voicemail or MMS.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-SECURITY-FIXES.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite) - the only box running this
# product's API. Bare IP on purpose: the `mcm-api-new` ssh alias does not
# authenticate as root from here, the bare host does. 142.93.121.121 is RETIRED.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#   * --apply patches and syntax-checks but does NOT reload.
#   * --reload is a separate explicit flag.
#   * The patcher backs up in the same operation that rewrites, is idempotent,
#     and aborts if the compiled file has drifted.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/default-api/dist/routers/mediaRoute.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_direct_media_secret_scope.py"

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

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_direct_media_secret_scope.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_direct_media_secret_scope.py --check $F; rm -f /tmp/patch_direct_media_secret_scope.py"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_direct_media_secret_scope.py $F
  echo '--- node --check ---'
  node --check $F && echo '    syntax ok'
  rm -f /tmp/patch_direct_media_secret_scope.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-direct-media-secret-scope.sh"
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
  echo -n '--- marker now in the running file: '; grep -c 'MCM_DIRECT_SECRET_SCOPE_V1' $F"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/default-api/tests/verify-direct-media-secret-scope.sh"
echo "Rollback if anything fails:  bash rollback-direct-media-secret-scope.sh --reload"
