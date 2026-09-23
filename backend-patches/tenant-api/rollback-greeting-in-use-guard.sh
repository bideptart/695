#!/usr/bin/env bash
# Undo patch_greeting_in_use_guard.py, and PROVE the undo.
#
# A rollback that runs cleanly and leaves a different file is worse than no
# rollback, because it is believed. This restores the newest backup this patch
# left and then asserts the restored md5 equals the backup's and the marker is
# gone. If either fails it says so and exits non-zero.
#
# --check IS THE DEFAULT.
#
#   ./rollback-greeting-in-use-guard.sh           # report only
#   ./rollback-greeting-in-use-guard.sh --apply   # restore, then verify
#
# THIS SCRIPT NEVER RESTARTS THE SERVICE.

set -euo pipefail

TARGET="${TARGET:-/var/www/prod/tenant-api/dist/repositories/IvrFilesRepository.js}"
MARKER="MCM_GREETING_IN_USE_GUARD_V1"
APPLY=0

for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --check) APPLY=0 ;;
    *) echo "usage: $0 [--check|--apply]" >&2; exit 2 ;;
  esac
done

[ -f "$TARGET" ] || { echo "MISSING: $TARGET" >&2; exit 2; }

case "$TARGET" in
  *.bak*|*.candidate*)
    echo "REFUSING: $TARGET looks like a stale artefact, not a running file." >&2
    exit 7 ;;
esac

echo "target     : $TARGET"
echo "md5 now    : $(md5sum "$TARGET" | awk '{print $1}')"

if ! grep -qF "$MARKER" "$TARGET"; then
  echo "NOT APPLIED: the marker $MARKER is not in this file."
  echo "There is nothing to roll back. Nothing was changed."
  exit 0
fi
echo "marker     : present, so the patch IS applied"

# Only this patch's own backups. Restoring another patch's backup would undo
# somebody else's work as a side effect.
BACKUP="$(ls -1t "${TARGET}".bak-greetinginuse-* 2>/dev/null | head -n 1 || true)"
if [ -z "$BACKUP" ]; then
  echo "REFUSING: no ${TARGET}.bak-greetinginuse-* backup found." >&2
  echo "This script will not reconstruct the original by reversing the edit." >&2
  exit 3
fi

BACKUP_MD5="$(md5sum "$BACKUP" | awk '{print $1}')"
echo "backup     : $BACKUP"
echo "backup md5 : $BACKUP_MD5"

if grep -qF "$MARKER" "$BACKUP"; then
  echo "REFUSING: the backup itself carries the marker, so it is not a" >&2
  echo "pre-patch copy. Restoring it would undo nothing." >&2
  exit 4
fi
echo "backup is a genuine pre-patch copy (marker absent)"

# `node --check` decides the module format from the EXTENSION and refuses
# anything it does not recognise -- and a backup is called `....js.bak-<stamp>`,
# so checking it in place fails with ERR_UNKNOWN_FILE_EXTENSION for a reason
# that has nothing to do with its syntax. That reads, from the outside, exactly
# like "your backup is corrupt, do not restore it". Lane H lost a run to this on
# the apply side; this script lost one on the rollback side. Copy to a .js name
# and check that.
BACKUP_CHECK="$(mktemp --suffix=.js)"
cp -p "$BACKUP" "$BACKUP_CHECK"
if ! node --check "$BACKUP_CHECK"; then
  rm -f "$BACKUP_CHECK"
  echo "REFUSING: the backup does not parse. Restoring it would break tenant-api." >&2
  exit 5
fi
rm -f "$BACKUP_CHECK"
echo "backup parses: OK"

if [ "$APPLY" -ne 1 ]; then
  echo ""
  echo "CHECK ONLY. Nothing was restored. Re-run with --apply to roll back."
  exit 0
fi

STAMP="$(date -u +%Y%m%d-%H%M%S)"
cp -p "$TARGET" "${TARGET}.patched-before-rollback-${STAMP}"
echo "kept       : ${TARGET}.patched-before-rollback-${STAMP}"

cp -p "$BACKUP" "$TARGET"

AFTER_MD5="$(md5sum "$TARGET" | awk '{print $1}')"
echo "md5 after  : $AFTER_MD5"

# THE PROOF.
if [ "$AFTER_MD5" != "$BACKUP_MD5" ]; then
  echo "FAILED: the restored file does not match the backup." >&2
  exit 6
fi
if grep -qF "$MARKER" "$TARGET"; then
  echo "FAILED: the marker is still present after restoring." >&2
  exit 6
fi

echo ""
echo "ROLLED BACK, and proven: restored md5 equals the backup's, and the marker"
echo "is gone. NOTHING WAS RESTARTED -- the running process still holds whatever"
echo "it loaded at start."
