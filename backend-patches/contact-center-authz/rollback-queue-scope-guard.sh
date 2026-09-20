#!/usr/bin/env bash
# Put the contact-centre queue scope back the way it was.
#
# Restores the MOST RECENT `.bak-queuescope-*` beside each patched file and
# proves the restore byte-for-byte. It restarts nothing: a restored file on
# disk is not a restored file in the running process, and making that true is
# a deploy, which needs the owner.
#
#   bash rollback-queue-scope-guard.sh            # say what it would do
#   bash rollback-queue-scope-guard.sh --apply    # do it
#   bash rollback-queue-scope-guard.sh --apply --root /some/copy   # rehearsal
#
# If there is no backup, that is reported as a FAILURE and nothing is touched.
# A rollback that silently does nothing is worse than one that refuses.

set -euo pipefail

ROOT="/var/www/prod/default-api/dist"
APPLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1; shift ;;
    --root)  ROOT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

# Every file the V2 patch writes. V1 listed two; the patch now touches six,
# and a rollback that restores two of six leaves four routers calling a guard
# option that no longer exists.
FILES=(
  "$ROOT/constants/workdayPermissions.js"
  "$ROOT/middlewares/WorkdayPermissionGuard.js"
  "$ROOT/routers/callQueueRoute.js"
  "$ROOT/routers/tenantRoute.js"
  "$ROOT/routers/TenantRouter/tenantQueueAlerts.js"
  "$ROOT/routers/campaignRoute.js"
)

echo "======================================================================"
echo "Rollback: contact-centre queue scope"
echo "Host: $(hostname)"
echo "Root: $ROOT"
if [ "$APPLY" -eq 1 ]; then echo "Mode: APPLY"; else echo "Mode: CHECK (nothing will be written)"; fi
echo "======================================================================"

failures=0

for target in "${FILES[@]}"; do
  echo
  echo "--- $target"

  if [ ! -f "$target" ]; then
    echo "    MISSING. Nothing to roll back."
    failures=$((failures + 1))
    continue
  fi

  # Newest backup by name; the stamp sorts lexically because it is
  # YYYYmmdd-HHMMSS.
  backup="$(ls -1 "$target".bak-queuescope-* 2>/dev/null | sort | tail -1 || true)"

  if [ -z "$backup" ]; then
    echo "    NO BACKUP FOUND (${target}.bak-queuescope-*)."
    echo "    FAILURE, not a pass. Nothing was touched."
    failures=$((failures + 1))
    continue
  fi

  echo "    backup:  $backup"
  echo "    current: $(md5sum "$target" | cut -d' ' -f1)"
  echo "    backup:  $(md5sum "$backup" | cut -d' ' -f1)"

  if ! grep -q "MCM_QUEUE_SCOPE_V1" "$target"; then
    echo "    The live file carries no MCM_QUEUE_SCOPE_V1 marker."
    echo "    Either it was never patched, or something else replaced it."
    echo "    Refusing to overwrite it with a backup on a guess."
    failures=$((failures + 1))
    continue
  fi

  if [ "$APPLY" -eq 0 ]; then
    echo "    CHECK ONLY: would restore. Pass --apply."
    continue
  fi

  cp -p "$backup" "$target"
  restored="$(md5sum "$target" | cut -d' ' -f1)"
  expected="$(md5sum "$backup" | cut -d' ' -f1)"
  if [ "$restored" = "$expected" ]; then
    echo "    RESTORED, byte-identical to the backup ($restored)"
  else
    echo "    RESTORE DID NOT MATCH. $restored != $expected"
    failures=$((failures + 1))
  fi
done

echo
if [ "$failures" -gt 0 ]; then
  echo "$failures file(s) could not be rolled back. Read the lines above."
  exit 1
fi

if [ "$APPLY" -eq 1 ]; then
  echo "Files restored on disk."
  echo "default-api has NOT been restarted, so the running process is unchanged."
  echo "Restarting is a DEPLOY and needs the owner's explicit approval."
else
  echo "Nothing was written."
fi
