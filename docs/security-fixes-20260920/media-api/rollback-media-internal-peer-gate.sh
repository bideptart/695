#!/usr/bin/env bash
#
# Undo for P0-5's media-api peer gate. Restores the newest .bak-peergate-* that
# the patcher wrote beside the bundle, syntax-checks it, and PROVES the undo by
# marker count rather than by claiming it.
#
# Default action is --check: it shows you what it would restore and changes
# nothing. --apply restores. --reload is separate again.
#
# HOST: 104.194.8.181 ("181"). 142.93.121.121 is RETIRED.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/media-api/dist/src/index.js
MARKER=MCM_MEDIA_PEER_GATE_V1
CONTROL='exports[\"default\"] = InternalServerCall;'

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
  ls -1t ${F}.bak-peergate-* 2>/dev/null || echo '  (none)'"

if [ "$MODE" = check ]; then
  echo; echo "CHECK ONLY. Nothing restored, nothing reloaded."
  echo "Re-run with --apply (then --reload) to undo."
  exit 0
fi

echo; echo "=== RESTORING the newest backup ==="
ssh "$HOST" "set -e
  B=\$(ls -1t ${F}.bak-peergate-* 2>/dev/null | head -1)
  [ -n \"\$B\" ] || { echo 'ABORT: no .bak-peergate-* backup to restore'; exit 1; }
  echo \"restoring: \$B\"
  cp -a \"\$B\" $F
  node --check $F && echo '    bundle: syntax ok'
  echo -n '--- PROOF the undo happened - marker count must be 0: '
  grep -c '$MARKER' $F || true
  echo -n '--- CONTROL - the module is still there, count must be 1: '
  grep -c '$CONTROL' $F || true
  md5sum $F
  echo 'expected after rollback: 2deaa39dfb28631088dcd57777c08eb8'"

if [ "$RELOAD" = 0 ]; then
  echo; echo "RESTORED BUT NOT RELOADED. The running process is still on the patched code."
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart media-api >/dev/null
  sleep 4
  pm2 describe media-api | grep -iE 'status|uptime|restarts' | head -3
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"media-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\""

echo
echo "Rolled back. Re-run the greeting control in tests/verify-media-internal-peer-gate.sh"
echo "to confirm audio is being served again."
