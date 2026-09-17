#!/usr/bin/env bash
set -euo pipefail

set -a
. /etc/unified/office-policy-outbox.env
set +a

exec node dist/workers/OfficePolicyOutboxDispatcher.js
