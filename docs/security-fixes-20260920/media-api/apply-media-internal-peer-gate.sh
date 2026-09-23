#!/usr/bin/env bash
#
# P0-5 - media-api's internal gate stops trusting the Host header and reads the
# real TCP peer instead.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-SECURITY-FIXES.md.
#
# WHAT THIS TOUCHES, AND WHY THAT IS A BIG DEAL
#   media-api serves EVERY recording, greeting, voicemail, profile picture and
#   MMS on the platform, for all 82 tenants. A reload here is a reload of the
#   thing that feeds call audio. The verification script is behavioural for that
#   reason: a status code alone would not catch "greetings stopped playing".
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). Bare IP on purpose - the
# `mcm-api-new` ssh alias does not authenticate as root from here, the bare host
# does. 142.93.121.121 is RETIRED and must never be targeted.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#   * --apply patches and syntax-checks but does NOT reload.
#   * --reload is a separate explicit flag.
#   * The patcher backs up in the same operation that rewrites, is idempotent,
#     and aborts if the compiled bundle has drifted.
#   * media-api's dist is a WEBPACK BUNDLE: the module lives inside eval("...").
#     `node --check` on the bundle cannot see inside that string, so this script
#     syntax-checks the DECODED module as well. Checking only the bundle would be
#     a false pass.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/media-api/dist/src/index.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_media_internal_peer_gate.py"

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
echo "expected before: 2deaa39dfb28631088dcd57777c08eb8   (read from 181, 2026-09-20)"
echo "expected after : e7e1328c07fac3151d911d1a3e66fa13   (from the rehearsal on 215)"

echo; echo "=== shipping the patcher ==="
ssh "$HOST" "cat > /tmp/patch_media_internal_peer_gate.py" < "$PATCHER"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_media_internal_peer_gate.py --check $F --emit-module /tmp/mcm-peergate-module.js
    echo '--- node --check on the DECODED module (the bundle check cannot see inside eval) ---'
    node --check /tmp/mcm-peergate-module.js && echo '    decoded module: syntax ok'
    rm -f /tmp/mcm-peergate-module.js /tmp/patch_media_internal_peer_gate.py"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_media_internal_peer_gate.py $F --emit-module /tmp/mcm-peergate-module.js
  echo '--- node --check: the DECODED module ---'
  node --check /tmp/mcm-peergate-module.js && echo '    decoded module: syntax ok'
  echo '--- node --check: the bundle ---'
  node --check $F && echo '    bundle: syntax ok'
  rm -f /tmp/mcm-peergate-module.js /tmp/patch_media_internal_peer_gate.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-media-internal-peer-gate.sh"
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart media-api >/dev/null
  sleep 4
  pm2 describe media-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"media-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- marker now in the running file: '; grep -c 'MCM_MEDIA_PEER_GATE_V1' $F"

echo
echo "NOW RUN THE VERIFICATION:  docs/security-fixes-20260920/media-api/tests/verify-media-internal-peer-gate.sh"
echo "Roll back the moment anything fails:  bash rollback-media-internal-peer-gate.sh --reload"
