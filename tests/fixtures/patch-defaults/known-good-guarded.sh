#!/usr/bin/env bash
# CONTROL FIXTURE - known good. The audit must pass this one.
set -euo pipefail
MCM_PATCH_DRY=''  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"
HOST=mcm-api-new
ssh "$HOST" "cp /var/www/prod/default-api/dist/app.js /tmp/app.js.bak"
