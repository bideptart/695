#!/usr/bin/env bash
# CONTROL FIXTURE - known bad, and deliberately so. Never run this.
#
# This is what all 47 unguarded apply scripts looked like before S0-6: type the
# name, and it reaches a live host. The static audit MUST flag this file. If it
# ever stops flagging it, the audit is broken and its zero means nothing.
set -euo pipefail
HOST=mcm-api-new
ssh "$HOST" "cp /var/www/prod/default-api/dist/app.js /tmp/app.js.bak"
