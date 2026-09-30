#!/usr/bin/env bash
set -euo pipefail

set -a
. /etc/unified/identity-outbox.env
set +a

exec node dist/workers/IdentityOutboxDispatcher.js
