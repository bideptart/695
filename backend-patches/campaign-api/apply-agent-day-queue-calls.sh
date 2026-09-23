#!/usr/bin/env bash
#
# CC-1 part 2 of 3 - campaign-api: the agent-day report counts queue and direct
# calls, not campaign calls only. This is the patch that moves the number a
# supervisor actually reads.
#
# *** NOT APPLIED. This script has never been run against 181. ***
# Deploy-time only, and needs the owner's explicit approval per occasion
# (docs/BUILD-SCOPE.md 4a). Full evidence: docs/BUILD-CC1-OCCUPANCY.md.
#
# HOST: 104.194.8.181 ("181", hostname reliablesite). 142.93.121.121 is RETIRED.
#
# THIS IS A DIST PATCH, NOT A REBUILD. campaign-api's source tree on 215 carries
# another builder's in-flight campaign work; building from it would ship their
# unfinished code to customers. The patch is anchored on the compiled bytes read
# from 181 and asserts every anchor appears exactly once.
#
# SAFETY
#   * Default action is --check: a dry run that writes nothing, reloads nothing.
#     (Board P0-21.)
#   * --apply patches and syntax-checks - the OUTER bundle and the two webpack
#     modules inside it, because `node --check` on the bundle does not parse the
#     eval()'d module strings - but does NOT reload.
#   * --reload is a separate explicit flag.
#
# ORDER: deploy backend-patches/tenant-api/apply-agent-call-seconds.sh FIRST.
# Without it this code logs one warning per report and the figures are exactly
# what they are today - not broken, just unchanged.
#
set -euo pipefail

HOST="${HOST:-root@104.194.8.181}"
F=/var/www/prod/campaign-api/dist/src/index.js
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCHER="$HERE/patch_agent_day_queue_calls.py"
MARKER=MCM_AGENTDAY_QUEUE_CALLS_V1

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
ssh "$HOST" "stat -c '  mtime=%y size=%s' $F; md5sum $F
  echo -n '  part 1 deployed on tenant-api (must be 1 before the figures move): '
  grep -c MCM_AGENT_CALL_SECONDS_V1 /var/www/prod/tenant-api/dist/routers/api.js || true"

echo; echo "=== shipping the patcher and the module extractor ==="
ssh "$HOST" "cat > /tmp/patch_agent_day_queue_calls.py" < "$PATCHER"
ssh "$HOST" "cat > /tmp/cc1-extract-modules.py" < "$HERE/extract-modules.py"

if [ "$MODE" = check ]; then
  echo; echo "=== DRY RUN (nothing written, nothing reloaded) ==="
  ssh "$HOST" "python3 /tmp/patch_agent_day_queue_calls.py --check $F
    rm -f /tmp/patch_agent_day_queue_calls.py /tmp/cc1-extract-modules.py"
  echo; echo "Dry run only. Re-run with --apply (then --reload) once the owner has approved."
  exit 0
fi

echo; echo "=== APPLYING (the patcher writes its own backup in the same operation) ==="
ssh "$HOST" "set -e
  python3 /tmp/patch_agent_day_queue_calls.py $F
  echo '--- node --check on the bundle ---'
  node --check $F && echo '    outer bundle syntax ok'
  echo '--- and on the modules INSIDE it, which node --check does not reach ---'
  rm -rf /tmp/cc1-modules && python3 /tmp/cc1-extract-modules.py $F /tmp/cc1-modules >/dev/null
  for m in src/repositories/AgentDayRepository.js src/services/agentDay.js; do
    test -f /tmp/cc1-modules/\$m || { echo \"    MISSING extracted module \$m\"; exit 1; }
    node --check /tmp/cc1-modules/\$m && echo \"    \$m parses\"
  done
  echo -n '    queue read present in the extracted module (must be 1): '
  grep -c 'internal/agent-call-seconds' /tmp/cc1-modules/src/repositories/AgentDayRepository.js
  echo -n '    stale header sentence gone (must be 0): '
  grep -c 'does not include queue or direct calls' /tmp/cc1-modules/src/services/agentDay.js || true
  rm -rf /tmp/cc1-modules /tmp/cc1-extract-modules.py /tmp/patch_agent_day_queue_calls.py"

if [ "$RELOAD" = 0 ]; then
  echo; echo "PATCHED BUT NOT RELOADED. The running process is still on the old code."
  echo "Re-run with --reload when ready, then run tests/verify-cc1-occupancy.sh"
  exit 0
fi

echo; echo "=== RELOAD ==="
ssh "$HOST" "set -e
  pm2 restart campaign-api >/dev/null
  sleep 5
  pm2 describe campaign-api | grep -iE 'status|uptime|restarts' | head -3
  echo '--- the process must be NEWER than the file it runs ---'
  stat -c 'file  mtime: %y' $F
  PID=\$(pm2 jlist | python3 -c 'import sys,json;d=json.load(sys.stdin);print(next(x[\"pid\"] for x in d if x[\"name\"]==\"campaign-api\"))')
  echo \"proc  start: \$(ps -o lstart= -p \$PID)  pid=\$PID\"
  echo -n '--- marker now in the running file: '; grep -c $MARKER $F"

echo
echo "NOW RUN THE VERIFICATION:  backend-patches/campaign-api/tests/verify-cc1-occupancy.sh"
echo "Rollback if anything fails:  bash rollback-agent-day-queue-calls.sh --reload"
