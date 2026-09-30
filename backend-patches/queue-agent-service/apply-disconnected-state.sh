#!/usr/bin/env bash
# A disconnected person (disconnected_at set by campaign-api) keeps their
# status but is not rung. Run ON mcm-new:  bash apply-disconnected-state.sh
# Restarts the picker (about a second; the switch retries a failed poll).
# REVERT: cp queue_agent_service.py.bak-disc-<stamp> back, restart.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET=/opt/queue-agent-service/queue_agent_service.py
STAMP=$(date +%Y%m%d-%H%M%S)
test -f "$TARGET"
cp -a "$TARGET" "$TARGET.bak-disc-$STAMP"
echo "backup: $TARGET.bak-disc-$STAMP"
python3 "$HERE/patch_disconnected_state.py" "$TARGET"
python3 -m py_compile "$TARGET"
systemctl restart queue-agent-service
sleep 3
systemctl is-active queue-agent-service
curl -sS --max-time 5 http://127.0.0.1:9006/health; echo
md5sum "$TARGET"
