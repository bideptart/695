#!/bin/bash
# pm2 does not read .env, and server.js does not load it either - it refuses to
# start without STATUS_MONITOR_PASSWORD. Read the file line by line rather than
# sourcing it, so a secret containing shell characters cannot break the start.
set -u
cd /opt/status-monitor
while IFS= read -r line; do
  case "$line" in ""|\#*) continue ;; esac
  case "$line" in *=*) export "${line%%=*}"="${line#*=}" ;; esac
done < /opt/status-monitor/.env
exec node server.js
