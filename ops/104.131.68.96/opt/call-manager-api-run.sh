#!/bin/bash
# Do not source .env: the Go-style DSN contains ( ) and bash aborts on it,
# which left HTTP_LISTEN_ADDR unset and the service tried to bind port 80.
cd /opt/call-manager-api
while IFS= read -r line; do
  case "$line" in ""|\#*) continue;; esac
  export "${line%%=*}=${line#*=}"
done < /opt/call-manager-api/.env
exec /opt/call-manager-api/call-manager-api
