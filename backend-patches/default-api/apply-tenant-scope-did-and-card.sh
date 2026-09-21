#!/usr/bin/env bash
#
# Lane K - apply the did_numbers / cards tenant-scope patch on 181.
#
# This script copies the patcher to 181 and runs it. It does NOT restart
# default-api and it does NOT deploy anything else. A file on disk is not a
# file in the running process: until the owner's developer restarts the
# service, the old bytes keep serving traffic. That restart is deliberately
# not automated here.
#
# Usage:
#   ./apply-tenant-scope-did-and-card.sh --check     # dry run, writes nothing
#   ./apply-tenant-scope-did-and-card.sh             # write the files
#
# Host: 104.194.8.181 (hostname reliablesite). Reach it by the bare IP; the
# `mcm-api-new` ssh alias does not work for this.

set -euo pipefail
MCM_PATCH_DRY='native'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

HOST="${MCM_API_HOST:-root@104.194.8.181}"
DIST="${MCM_API_DIST:-/var/www/prod/default-api/dist}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCHER="$HERE/patch_tenant_scope_did_and_card.py"
REMOTE="/tmp/patch_tenant_scope_did_and_card.py"
# Dry run is the default here too: with no argument the patcher reports and
# writes nothing. Pass --apply to write.
MODE="${1:---check}"

if [[ ! -f "$PATCHER" ]]; then
  echo "missing $PATCHER" >&2
  exit 1
fi

echo "== host        : $HOST"
echo "== dist root   : $DIST"
echo "== mode        : $MODE"
echo

echo "-- before: md5 of every file this patch touches, read from the host --"
ssh -o BatchMode=yes "$HOST" \
  "cd '$DIST' && md5sum controllers/DID/DidController.js controllers/Ai/AIController.js controllers/DID/DidwwControllerOwn.js controllers/Card/CardController.js"
echo

echo "-- the running process, so a later reader can tell disk from memory --"
ssh -o BatchMode=yes "$HOST" \
  "pgrep -f 'dist/app.js' | head -1 | xargs -r -I{} ps -o pid,lstart,etime= -p {}"
echo

scp -q -o BatchMode=yes "$PATCHER" "$HOST:$REMOTE"
# shellcheck disable=SC2029
ssh -o BatchMode=yes "$HOST" "python3 '$REMOTE' ${MODE} '$DIST'"
rc=$?
ssh -o BatchMode=yes "$HOST" "rm -f '$REMOTE'" || true

echo
echo "-- after: md5 of the same files --"
ssh -o BatchMode=yes "$HOST" \
  "cd '$DIST' && md5sum controllers/DID/DidController.js controllers/Ai/AIController.js controllers/DID/DidwwControllerOwn.js controllers/Card/CardController.js"

echo
echo "-- node syntax check on the patched files, before anyone restarts --"
ssh -o BatchMode=yes "$HOST" \
  "cd '$DIST' && for f in controllers/DID/DidController.js controllers/Ai/AIController.js controllers/DID/DidwwControllerOwn.js controllers/Card/CardController.js; do node --check \"\$f\" && echo \"OK \$f\"; done"

echo
echo "NOT RESTARTED. default-api is still running the pre-patch bytes."
echo "Restarting it is the owner's developer's call, not this script's."
exit "$rc"
