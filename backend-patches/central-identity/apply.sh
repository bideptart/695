#!/usr/bin/env bash
set -euo pipefail
MCM_PATCH_DRY='--check'  # S0-6: dry run is the default; applying needs --apply
. "$(p="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; until [ -f "$p/patch-guard.sh" ] || [ "$p" = / ]; do p="$(dirname "$p")"; done; echo "$p/patch-guard.sh")"

MODE="apply"
if [ "${1:-}" = "--check" ]; then MODE="check"; shift; fi
TARGET="${1:?usage: apply.sh [--check] /path/to/default-api}"
HERE="$(cd "$(dirname "$0")" && pwd)"

SERVICE="$TARGET/src/services/ProfileSelfService.ts"
CONTROLLER="$TARGET/src/controllers/ProfileSelfController.ts"
ROUTER="$TARGET/src/routers/profileSelfRoute.ts"

for required in "$SERVICE" "$CONTROLLER" "$ROUTER"; do
  if [ ! -f "$required" ]; then
    echo "central-identity requires the profile-self foundation; missing $required"
    exit 1
  fi
done

grep -q 'writeSelfProfile' "$SERVICE"
grep -q 'profileSelfRoute.post("/update-self"' "$ROUTER"

if [ "$MODE" = "check" ]; then
  echo "central-identity preflight passed for $TARGET"
  exit 0
fi

STAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP="$TARGET/.bak-central-identity-$STAMP"
mkdir -p "$BACKUP/src/services" "$BACKUP/src/controllers"
cp "$SERVICE" "$BACKUP/src/services/ProfileSelfService.ts"
cp "$CONTROLLER" "$BACKUP/src/controllers/ProfileSelfController.ts"

if [ -e "$TARGET/src/services/identityProfileEvent.ts" ]; then
  echo "refusing to overwrite existing identityProfileEvent.ts"
  exit 1
fi
if [ -e "$TARGET/migrations/20260916120000-central-identity-profile-outbox.js" ]; then
  echo "refusing to overwrite existing central-identity migration"
  exit 1
fi
if [ -e "$TARGET/src/services/identityOutboxLogic.ts" ] || \
   [ -e "$TARGET/src/workers/IdentityOutboxDispatcher.ts" ] || \
   [ -e "$TARGET/migrations/20260916210000-domain-outbox-deliveries.js" ]; then
  echo "refusing to overwrite an existing central-identity dispatcher file"
  exit 1
fi

cp "$HERE/default-api/src/services/identityProfileEvent.ts" "$TARGET/src/services/identityProfileEvent.ts"
cp "$HERE/default-api/src/services/ProfileSelfService.ts" "$SERVICE"
cp "$HERE/default-api/src/controllers/ProfileSelfController.ts" "$CONTROLLER"
cp "$HERE/default-api/migrations/20260916120000-central-identity-profile-outbox.js" "$TARGET/migrations/"

mkdir -p "$TARGET/src/workers"
cp "$HERE/default-api/src/services/identityOutboxLogic.ts" "$TARGET/src/services/identityOutboxLogic.ts"
cp "$HERE/default-api/src/workers/IdentityOutboxDispatcher.ts" "$TARGET/src/workers/IdentityOutboxDispatcher.ts"
cp "$HERE/default-api/migrations/20260916210000-domain-outbox-deliveries.js" "$TARGET/migrations/"

echo "central-identity source installed; backup: $BACKUP"
echo "NEXT: run migration, compile, inspect dist, then deploy through the reviewed production procedure"
