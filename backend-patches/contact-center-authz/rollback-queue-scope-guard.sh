#!/usr/bin/env bash
# COVERS: patch_queue_scope_guard.py patch_tenant_queue_series_scope.py
#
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
#
# TWO PHASES - RC2 phase 4. This restored file by file, so a missing backup on
# the SEVENTH target was found after six had already been overwritten, and the
# tree was left half-rolled-back with an exit 1 beside it. Phase one now checks
# every target - present, marked, with a readable backup - and phase two moves
# nothing unless all of them pass.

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
#
# SEVENTH FILE, added 21 Sep. patch_tenant_queue_series_scope.py writes
# controllers/Tenant/TenantController.js with its own marker and its own
# backup prefix, and no rollback listed it at all -- so that one file had no
# way back. It is here now, and its marker is checked separately below because
# it is not MCM_QUEUE_SCOPE_*.
FILES=(
  "$ROOT/constants/workdayPermissions.js"
  "$ROOT/middlewares/WorkdayPermissionGuard.js"
  "$ROOT/routers/callQueueRoute.js"
  "$ROOT/routers/tenantRoute.js"
  "$ROOT/routers/TenantRouter/tenantQueueAlerts.js"
  "$ROOT/routers/campaignRoute.js"
  "$ROOT/controllers/Tenant/TenantController.js"
)

# The marker each file must carry before this script will overwrite it, and the
# backup prefix its patcher writes. Keyed by the path's tail.
#
# THE DEFECT THIS TABLE FIXES. The guard below used to test for
# MCM_QUEUE_SCOPE_V1 on every file, while patch_queue_scope_guard.py now writes
# MCM_QUEUE_SCOPE_V2. A box patched with the current patcher would therefore
# fail the marker test on all six files, report six failures, and roll nothing
# back -- a rollback that refuses when it should work is as bad as one that
# works when it should refuse. Both markers are now accepted, and the seventh
# file is matched on its own.
#
# The constants file is a third case: step 0 of the patcher writes
# MCM_QUEUE_KEYS_V1 there and no MCM_QUEUE_SCOPE_* marker at all. A deploy that
# got as far as step 0 and no further would have failed the old test and been
# left un-rollbackable, which is the same defect in a quieter place.
marker_for() {
  case "$1" in
    */controllers/Tenant/TenantController.js) echo "MCM_QUEUE_SERIES_SCOPE_V1" ;;
    */constants/workdayPermissions.js) echo "MCM_QUEUE_KEYS_V1|MCM_QUEUE_SCOPE_V2|MCM_QUEUE_SCOPE_V1" ;;
    *) echo "MCM_QUEUE_SCOPE_V2|MCM_QUEUE_SCOPE_V1" ;;
  esac
}
backup_glob_for() {
  case "$1" in
    */controllers/Tenant/TenantController.js) echo "bak-queueseries-" ;;
    *) echo "bak-queuescope-" ;;
  esac
}

echo "======================================================================"
echo "Rollback: contact-centre queue scope"
echo "Host: $(hostname)"
echo "Root: $ROOT"
if [ "$APPLY" -eq 1 ]; then echo "Mode: APPLY"; else echo "Mode: CHECK (nothing will be written)"; fi
echo "======================================================================"

failures=0
PLAN_TARGET=()
PLAN_BACKUP=()
# Never under the target: a parse probe is not a file anybody asked for there.
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT

echo
echo "PHASE ONE: every target checked, and nothing restored yet"

for target in "${FILES[@]}"; do
  echo
  echo "--- $target"

  if [ ! -f "$target" ]; then
    echo "    MISSING. Nothing to roll back."
    failures=$((failures + 1))
    continue
  fi

  # Newest backup by name; the stamp sorts lexically because it is
  # YYYYmmdd-HHMMSS. The prefix differs per patcher.
  prefix="$(backup_glob_for "$target")"
  backup="$(ls -1 "$target".${prefix}* 2>/dev/null | sort | tail -1 || true)"

  if [ -z "$backup" ]; then
    echo "    NO BACKUP FOUND (${target}.${prefix}*)."
    echo "    FAILURE, not a pass. Nothing was touched."
    failures=$((failures + 1))
    continue
  fi

  if [ ! -r "$backup" ]; then
    echo "    BACKUP IS UNREADABLE: $backup"
    failures=$((failures + 1))
    continue
  fi

  echo "    backup:  $backup"
  echo "    current: $(md5sum "$target" | cut -d' ' -f1)"
  echo "    backup:  $(md5sum "$backup" | cut -d' ' -f1)"

  want="$(marker_for "$target")"
  if ! grep -qE "$want" "$target"; then
    echo "    The live file carries none of these markers: ${want//|/ or }"
    echo "    Either it was never patched, or something else replaced it."
    echo "    Refusing to overwrite it with a backup on a guess."
    failures=$((failures + 1))
    continue
  fi
  echo "    marker:  $(grep -ohE "$want" "$target" | head -1)"

  # A backup that does not parse is not a way back. Found here, before any
  # sibling has been overwritten. `node --check` reads the EXTENSION, and a
  # `.bak-queuescope-<stamp>` name is not one it knows, so the candidate is
  # copied to a `.js` name in a scratch directory first.
  probe="$SCRATCH/$(basename "$target")"
  cp -p "$backup" "$probe"
  if ! node --check -- "$probe" >/dev/null 2>&1; then
    echo "    THE BACKUP DOES NOT PARSE. It is not a file to restore."
    failures=$((failures + 1))
    rm -f "$probe"
    continue
  fi
  rm -f "$probe"

  PLAN_TARGET+=("$target")
  PLAN_BACKUP+=("$backup")
  echo "    verified: it can be restored"
done

echo
if [ "$failures" -gt 0 ]; then
  echo "$failures file(s) could not be rolled back. Read the lines above."
  echo "PHASE TWO WAS NOT REACHED, so NOTHING under $ROOT was restored."
  exit 1
fi

if [ "$APPLY" -eq 0 ]; then
  echo "CHECK ONLY: all ${#PLAN_TARGET[@]} files would be restored. Pass --apply."
  echo "Nothing was written."
  exit 0
fi

echo "PHASE TWO: every target verified, so restore all ${#PLAN_TARGET[@]}"
for index in "${!PLAN_TARGET[@]}"; do
  target="${PLAN_TARGET[$index]}"
  backup="${PLAN_BACKUP[$index]}"
  cp -p "$backup" "$target"
  restored="$(md5sum "$target" | cut -d' ' -f1)"
  expected="$(md5sum "$backup" | cut -d' ' -f1)"
  if [ "$restored" = "$expected" ]; then
    echo "    RESTORED $target, byte-identical to the backup ($restored)"
  else
    echo "    RESTORE DID NOT MATCH for $target. $restored != $expected"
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
