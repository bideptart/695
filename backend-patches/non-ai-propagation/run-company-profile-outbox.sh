#!/usr/bin/env bash
set -euo pipefail
set -a
. /etc/unified/company-profile-outbox.env
set +a
exec node dist/workers/CompanyProfileOutboxDispatcher.js
