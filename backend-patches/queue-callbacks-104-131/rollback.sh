#!/usr/bin/env bash
# Undo mcm:queue-callbacks:v1 on the backend host. Run ON the host.
#   bash rollback.sh            both halves (gateway first, then campaign-api)
#   bash rollback.sh gateway    default-api only
#   bash rollback.sh campaign   campaign-api only
# Restores the newest .bak-queuecallbacks-* written by the patchers, and refuses a file
# that no longer carries the marker (someone else may have replaced it since).
set -euo pipefail
WHICH="${1:-both}"
MARK="mcm:queue-callbacks:v1"
restore() { # file
  local f="$1" b
  b="$(ls -t "$f".bak-queuecallbacks-* 2>/dev/null | head -1 || true)"
  [ -n "$b" ] || { echo "  no backup for $f — nothing to restore"; return 1; }
  grep -q "$MARK" "$f" || { echo "  REFUSED: $f no longer carries $MARK — not overwriting"; return 1; }
  cp -p "$b" "$f" && echo "  restored $f  <-  $(basename "$b")"
}
if [ "$WHICH" != "campaign" ]; then
  D=/var/www/prod/default-api/dist
  restore "$D/routers/callQueueRoute.js"; restore "$D/controllers/CallQueue/CallQueueControllerNew.js"
  pm2 restart default-api >/dev/null && echo "  restarted default-api"
fi
if [ "$WHICH" != "gateway" ]; then
  restore /var/www/prod/campaign-api/dist/src/index.js
  pm2 restart campaign-api >/dev/null && echo "  restarted campaign-api"
fi
