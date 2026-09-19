#!/usr/bin/env bash
set -euo pipefail

cd /var/www/prod/ai-central-consumer
exec node src/server.js
