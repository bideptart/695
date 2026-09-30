#!/usr/bin/env bash
#
# Skills in categories on the live queue picker (step 7 of queue routing).
#
# Run ON mcm-new (the picker's own box), from a checkout of this directory:
#   bash apply-skill-categories.sh
#
# Reads settings.routing.requirements[] (one row per category) and
# settings.routing.order off the queue record; a queue without the list
# behaves byte-for-byte as before (proven by the 8 existing suites plus
# tests/skill_categories_test.py on the patched copy). The service is
# restarted: about a second, during which the switch treats a failed poll as
# "nobody free yet" and asks again.
#
# VERIFY: journalctl -u queue-agent-service -n 5 shows the service up and a
# poll of a real queue answers 200; a queue saved with two rows names only
# people who meet both in its first answer.
#
# REVERT: cp queue_agent_service.py.bak-categories-<stamp> back, restart.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET=/opt/queue-agent-service/queue_agent_service.py
STAMP=$(date +%Y%m%d-%H%M%S)

test -f "$TARGET"
cp -a "$TARGET" "$TARGET.bak-categories-$STAMP"
echo "backup: $TARGET.bak-categories-$STAMP"
python3 "$HERE/patch_skill_categories.py" "$TARGET"
python3 -m py_compile "$TARGET"
systemctl restart queue-agent-service
sleep 1
systemctl is-active queue-agent-service
curl -sS --max-time 5 http://127.0.0.1:9006/health; echo
md5sum "$TARGET"
