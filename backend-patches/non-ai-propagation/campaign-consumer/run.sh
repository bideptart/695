#!/usr/bin/env bash
set -euo pipefail

set -a
. /etc/unified/identity-outbox.env
set +a

export IDENTITY_CONSUMER_SECRET="$IDENTITY_CONSUMER_SECRET_CAMPAIGN"
export IDENTITY_CONSUMER_HOST="127.0.0.1"
export IDENTITY_CONSUMER_PORT="3031"
export CAMPAIGN_ENV_FILE="/var/www/prod/campaign-api/.env"

exec node src/server.js
