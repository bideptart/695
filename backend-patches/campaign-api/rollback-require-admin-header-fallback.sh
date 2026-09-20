#!/usr/bin/env bash
#
# Undo for CC-5's RequireAdmin dist patch. Restores the newest
# .bak-requireadmin-* the patcher wrote beside the bundle, syntax-checks it, and
# PROVES the undo by marker count rather than claiming it.
#
# Default action is --check: it shows what it would restore and changes nothing.
# --apply restores. --reload is separate.
#
# NOTE: rolling this back puts the x-user-role fallback BACK. That is only the
# right thing to do if the patch broke something, and on the evidence in
# patch_require_admin_header_fallback.py it cannot - every route that reaches
# RequireAdmin has Auth in front of it, and Auth sets req.user.role from that
# same header. If an admin route starts refusing real admins after this patch,
# the cause is somewhere else and rolling back will not fix it.
#
# HOST: 104.194.8.181 ("181"). 142.93.121.121 is RETIRED.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/campaign-api/dist/src/index.js
MARKER=MCM_REQUIRE_ADMIN_NO_HEADER_V1
CONTROL='exports.RequireAdmin = RequireAdmin;'

MODE=check; RELOAD=0
for a in "$@"; do
  case "$a" in
    --check) MODE=check ;;
    --apply) MODE=apply ;;
    --reload) MODE=apply; RELOAD=1 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

echo "=== what is there now ==="
ssh "$HOST" "hostname; date -u
  stat -c 'file  mtime=%y size=%s' $F; md5sum $F
  echo -n 'marker in the live file: '; grep -c '$MARKER' $F || true
  echo 'backups available:'
  ls -1t ${F}.bak-requireadmin-* 2>/dev/null || echo '  (none - this patch has never been applied here)'"

if [ "$MODE" = check ]; then
  echo; echo "CHECK ONLY. Nothing restored, nothing reloaded."
  exit 0
fi

echo; echo "=== RESTORING the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t ${F}.bak-requireadmin-* 2>/dev/null | head -1)
  [ -n \"\$B\" ] || { echo 'ABORT: no .bak-requireadmin-* backup to restore'; exit 1; }
  echo \"restoring: \$B\"
  cp -a \"\$B\" $F
  node --check $F && echo '    bundle: syntax ok'
  echo -n '--- PROOF the undo happened - marker count must be 0: '
  grep -c '$MARKER' $F || true
  echo -n '--- CONTROL - the guard is still exported, count must be 1: '
  grep -c '$CONTROL' $F || true
  md5sum $F"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. The running process is still on the patched code."
  exit 0
fi

echo; echo "=== RELOAD (this restarts the dialer) ==="
ssh "$HOST" "set -e
  pm2 restart campaign-api >/dev/null
  sleep 4
  pm2 describe campaign-api | grep -iE 'status|uptime|restarts' | head -3
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"campaign-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\""
