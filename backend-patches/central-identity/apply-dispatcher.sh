#!/usr/bin/env bash
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

MODE="apply"
if [ "${1:-}" = "--check" ]; then MODE="check"; shift; fi
TARGET="${1:?usage: apply-dispatcher.sh [--check] /path/to/default-api}"
HERE="$(cd "$(dirname "$0")" && pwd)"

for required in \
  "$TARGET/src/services/identityProfileEvent.ts" \
  "$TARGET/migrations/20260916120000-central-identity-profile-outbox.js"; do
  if [ ! -f "$required" ]; then
    echo "dispatcher requires the deployed central-identity foundation; missing $required"
    exit 1
  fi
done

for destination in \
  "$TARGET/src/services/identityOutboxLogic.ts" \
  "$TARGET/src/workers/IdentityOutboxDispatcher.ts" \
  "$TARGET/migrations/20260916210000-domain-outbox-deliveries.js"; do
  if [ -e "$destination" ]; then
    echo "refusing to overwrite existing dispatcher file: $destination"
    exit 1
  fi
done

if [ "$MODE" = "check" ]; then
  echo "central-identity dispatcher preflight passed for $TARGET"
  exit 0
fi

mkdir -p "$TARGET/src/workers"
cp "$HERE/default-api/src/services/identityOutboxLogic.ts" "$TARGET/src/services/identityOutboxLogic.ts"
cp "$HERE/default-api/src/workers/IdentityOutboxDispatcher.ts" "$TARGET/src/workers/IdentityOutboxDispatcher.ts"
cp "$HERE/default-api/migrations/20260916210000-domain-outbox-deliveries.js" "$TARGET/migrations/"

echo "central-identity dispatcher source installed"
echo "NEXT: migrate, compile, inspect, then configure reviewed consumers before starting the worker"
