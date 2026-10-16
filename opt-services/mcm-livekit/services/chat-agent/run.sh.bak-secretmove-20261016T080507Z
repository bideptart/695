#!/bin/bash
# The agent reads real environment variables. Values in the shared secrets file
# may be quoted, and a quoted port makes node throw ERR_SOCKET_BAD_PORT, so the
# surrounding quotes are stripped here.
cd /opt/mcm-livekit/services/chat-agent
while IFS= read -r line; do
  case "$line" in ''|\#*) continue;; esac
  k="${line%%=*}"
  v="${line#*=}"
  v="${v%\"}"; v="${v#\"}"
  v="${v%\'}"; v="${v#\'}"
  export "$k=$v"
done < /opt/mcm-livekit/secrets/.env
export PRIVATE_CALL_SECRET="${PRIVATE_CALL_SECRET:-$MCM_PRIVATE_CALL_SECRET}"
exec node server.mjs
