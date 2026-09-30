#!/usr/bin/env bash
# COVERS: patch_queue_create_scope.py
#
# Put the contact-centre CREATE exception back the way it was.
#
# Restores the most recent `.bak-queuecreate-*` beside each of the two files
# that patcher writes, and proves the restore byte-for-byte. It restarts
# nothing: a restored file on disk is not a restored file in the running
# process, and making that true is a deploy, which needs the owner.
#
#   bash rollback-queue-create-scope.sh            # say what it would do
#   bash rollback-queue-create-scope.sh --apply    # do it
#   bash rollback-queue-create-scope.sh --apply --root /some/copy   # rehearsal
#
# TWO PHASES, like the rollback beside it. Every target is checked - present,
# marked, with a readable backup that parses - and phase two moves nothing
# unless all of them pass. A half-rolled-back tree is worse than a refusal.
#
# WHAT ROLLING THIS BACK MEANS, said plainly: creating a contact centre stops
# working again, for everybody. It is the right thing to do if this change
# breaks something worse, and it is not a no-op.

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

FILES=(
  "$ROOT/middlewares/WorkdayPermissionGuard.js"
  "$ROOT/routers/callQueueRoute.js"
)

MARKER="MCM_QUEUE_CREATE_V1"
PREFIX="bak-queuecreate-"

echo "======================================================================"
echo "Rollback: the contact-centre CREATE exception"
echo "Host: $(hostname)"
echo "Root: $ROOT"
if [ "$APPLY" -eq 1 ]; then echo "Mode: APPLY"; else echo "Mode: CHECK (nothing will be written)"; fi
echo "======================================================================"

failures=0
PLAN_TARGET=()
PLAN_BACKUP=()
SCRATCH="$(mktemp -d)"
[ -n "${SCRATCH:-}" ] && [ -d "${SCRATCH:-}" ] || { echo "REFUSED: mktemp -d produced no directory." >&2; exit 1; }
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

  backup="$(ls -1 "$target".${PREFIX}* 2>/dev/null | sort | tail -1 || true)"
  if [ -z "$backup" ]; then
    echo "    NO BACKUP FOUND (${target}.${PREFIX}*)."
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

  if ! grep -q "$MARKER" "$target"; then
    echo "    The live file does not carry $MARKER."
    echo "    Either it was never patched, or something else replaced it."
    echo "    Refusing to overwrite it with a backup on a guess."
    failures=$((failures + 1))
    continue
  fi

  # A backup that does not parse is not a way back. `node --check` reads the
  # extension, and `.bak-queuecreate-<stamp>` is not one it knows.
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

echo "Files restored on disk."
echo "default-api has NOT been restarted, so the running process is unchanged."
echo "Restarting is a DEPLOY and needs the owner's explicit approval."
exit 0
