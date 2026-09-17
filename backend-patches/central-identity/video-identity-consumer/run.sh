#!/usr/bin/env bash
set -euo pipefail
set -a
. /etc/unified/identity-outbox.env
set +a
export IDENTITY_CONSUMER_SECRET="$IDENTITY_CONSUMER_SECRET_VIDEO"
export IDENTITY_CONSUMER_HOST="127.0.0.1"
export IDENTITY_CONSUMER_PORT="3034"
export VIDEO_ENV_FILE="/var/www/prod/video-api/.env"
exec node src/server.js
