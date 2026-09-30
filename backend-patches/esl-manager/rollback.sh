#!/usr/bin/env bash
# Undo the queue-figures change.   bash backend-patches/esl-manager/rollback.sh <STAMP>
set -euo pipefail
STAMP="${1:?usage: rollback.sh <STAMP>}"
# 17 Sep 2026: 142.93.121.121 (mcm-new) is the PBX box - a separate product with its own
# backend and scoped developer access. It is not a unified target. No default host here:
# pass it as an argument or set MCM_TARGET_HOST.
HOST=${MCM_TARGET_HOST:?not set - 142.93.121.121 is the PBX box, not a unified target; name the host}
DIR=/opt/esl-manager
ssh "$HOST" "cd $DIR \
  && mv src/controllers/CallCenterController.ts.bak-$STAMP src/controllers/CallCenterController.ts \
  && mv src/app.ts.bak-$STAMP src/app.ts \
  && rm -f src/controllers/QueueStatsController.ts \
  && mv lib/index.js.bak-$STAMP lib/index.js \
  && systemctl restart esl-manager && sleep 4 && systemctl is-active esl-manager"
echo "rolled back to $STAMP"
