#!/usr/bin/env bash
set -euo pipefail

cd /var/www/prod/pbx-identity-consumer
exec node src/server.js
