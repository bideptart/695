#!/usr/bin/env bash
set -euo pipefail

cd /var/www/prod/billing-identity-consumer
exec node src/server.js
