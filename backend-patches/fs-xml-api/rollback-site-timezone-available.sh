#!/usr/bin/env bash
# Undo patch_site_timezone_available.py, and PROVE the undo.
#
# The proof is the point. A rollback that runs cleanly and leaves a different
# file is worse than no rollback, because it is believed. This restores the
# newest backup and then asserts the restored file's md5 equals the backup's.
# If they differ it says so and exits non-zero.
#
# --check IS THE DEFAULT, same as the patch.
#
#   ./rollback-site-timezone-available.sh              # report only
#   ./rollback-site-timezone-available.sh --apply      # restore, then verify
#
# THIS SCRIPT NEVER RESTARTS THE SERVICE.

set -euo pipefail

TARGET="${TARGET:-/opt/fs-xml-api-1.2.5/dialplan_service.py}"
MARKER="MCM_SITE_TIMEZONE_AVAILABLE_V1"
APPLY=0

for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --check) APPLY=0 ;;
    *) echo "usage: $0 [--check|--apply]" >&2; exit 2 ;;
  esac
done

if [ ! -f "$TARGET" ]; then
  echo "MISSING: $TARGET" >&2
  exit 2
fi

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

# Newest backup this patch left. Deliberately not any other patch's backup:
# restoring one of those would undo somebody else's work as a side effect.
BACKUP="$(ls -1t "${TARGET}".bak-sitetimezone-* 2>/dev/null | head -n 1 || true)"
if [ -z "$BACKUP" ]; then
  echo "REFUSING: no ${TARGET}.bak-sitetimezone-* backup found." >&2
  echo "This script will not reconstruct the original by reversing the edit." >&2
  exit 3
fi

BACKUP_MD5="$(md5sum "$BACKUP" | awk '{print $1}')"
echo "backup     : $BACKUP"
echo "backup md5 : $BACKUP_MD5"

if grep -qF "$MARKER" "$BACKUP"; then
  echo "REFUSING: the backup itself contains the marker, so it is not a" >&2
  echo "pre-patch copy. Restoring it would undo nothing." >&2
  exit 4
fi
echo "backup is a genuine pre-patch copy (marker absent)"

if ! python3 -c "import py_compile,sys,tempfile,os; f=tempfile.mkstemp(suffix='.pyc')[1]; py_compile.compile(sys.argv[1], cfile=f, doraise=True); os.remove(f)" "$BACKUP"; then
  echo "REFUSING: the backup does not compile. Restoring it would break the switch." >&2
  exit 5
fi
echo "backup compiles: OK"

if [ "$APPLY" -ne 1 ]; then
  echo ""
  echo "CHECK ONLY. Nothing was restored. Re-run with --apply to roll back."
  exit 0
fi

# Keep the patched file before replacing it, so --apply is itself reversible.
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
echo "ROLLED BACK, and proven: restored md5 equals the backup's, and the"
echo "marker is gone. NOTHING WAS RESTARTED -- the running process still holds"
echo "whatever it loaded at start. Compare mtime against ExecMainStartTimestamp."
