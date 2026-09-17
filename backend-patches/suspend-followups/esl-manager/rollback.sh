#!/usr/bin/env bash
# Put esl-manager back the way apply.sh found it.  bash rollback.sh <stamp> [host]
set -euo pipefail
STAMP=${1:?stamp, e.g. 20260903-120000}
# 17 Sep 2026: 142.93.121.121 (mcm-new) is the PBX box - a separate product with its own
# backend and scoped developer access. It is not a unified target. No default host here:
# pass it as an argument or set MCM_TARGET_HOST.
HOST=${2:-${MCM_TARGET_HOST:?not set - 142.93.121.121 is the PBX box, not a unified target; name the host}}
DIR=/opt/esl-manager
ssh "$HOST" "cd $DIR \
  && mv src/app.ts.bak-$STAMP src/app.ts \
  && rm -f src/utils/registrationFlush.ts src/controllers/RegistrationController.ts \
  && mv lib/index.js.bak-$STAMP lib/index.js \
  && systemctl restart esl-manager && sleep 3 && systemctl is-active esl-manager"
echo "rolled back to $STAMP"
