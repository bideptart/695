#!/usr/bin/env bash
# Undo the U-34 auth patch on dist/routers/didRoute.js, and PROVE the undo.
#
# Usage:
#   ./rollback-did-list-auth.sh                      # newest .bak-didlistauth-*
#   ./rollback-did-list-auth.sh /path/to/backup      # a specific backup
#
# It does not restart anything. Restoring the file leaves the running process
# untouched; a reload needs the owner's approval exactly as the apply did.
set -euo pipefail

TARGET="${TARGET:-/var/www/prod/default-api/dist/routers/didRoute.js}"

AUTH='AuthMiddleware_1.default'
PATCHED_LIST="didRoute.get(\"/list\", ${AUTH}, (0, responseHelper_1.catchErrors)(list));"
PATCHED_OWNED="didRoute.get(\"/owned-list\", ${AUTH}, (0, responseHelper_1.catchErrors)(owned));"
CLEAN_LIST='didRoute.get("/list", (0, responseHelper_1.catchErrors)(list));'
CLEAN_OWNED='didRoute.get("/owned-list", (0, responseHelper_1.catchErrors)(owned));'

if [ $# -ge 1 ]; then
  BACKUP="$1"
else
  BACKUP="$(ls -1t "${TARGET}".bak-didlistauth-* 2>/dev/null | head -1 || true)"
fi

if [ -z "${BACKUP:-}" ] || [ ! -f "$BACKUP" ]; then
  echo "No backup found. Pass one explicitly:"
  echo "  $0 ${TARGET}.bak-didlistauth-YYYYmmdd-HHMMSS"
  exit 2
fi

echo "target : $TARGET"
echo "backup : $BACKUP"
echo ""

# --- state BEFORE the undo -------------------------------------------------
before_md5="$(md5sum "$TARGET" | awk '{print $1}')"
before_list="$(grep -c -F "$PATCHED_LIST"  "$TARGET" || true)"
before_owned="$(grep -c -F "$PATCHED_OWNED" "$TARGET" || true)"
echo "before : md5 $before_md5"
echo "         /list guarded=$before_list  /owned-list guarded=$before_owned"

if [ "$before_list" -eq 0 ] && [ "$before_owned" -eq 0 ]; then
  echo ""
  echo "Nothing to undo: the guards are not present. Leaving the file alone."
  exit 0
fi

# The backup must be the UNPATCHED shape, or it is not the right backup.
b_list="$(grep -c -F "$CLEAN_LIST"  "$BACKUP" || true)"
b_owned="$(grep -c -F "$CLEAN_OWNED" "$BACKUP" || true)"
if [ "$b_list" -ne 1 ] || [ "$b_owned" -ne 1 ]; then
  echo ""
  echo "REFUSING: that backup is not the unpatched router"
  echo "  clean /list matches=$b_list (want 1), clean /owned-list matches=$b_owned (want 1)"
  exit 2
fi
backup_md5="$(md5sum "$BACKUP" | awk '{print $1}')"

# --- do the undo -----------------------------------------------------------
cp -p "$BACKUP" "$TARGET"

# --- PROVE the undo --------------------------------------------------------
after_md5="$(md5sum "$TARGET" | awk '{print $1}')"
after_list="$(grep -c -F "$PATCHED_LIST"  "$TARGET" || true)"
after_owned="$(grep -c -F "$PATCHED_OWNED" "$TARGET" || true)"
clean_list="$(grep -c -F "$CLEAN_LIST"  "$TARGET" || true)"
clean_owned="$(grep -c -F "$CLEAN_OWNED" "$TARGET" || true)"

echo "after  : md5 $after_md5"
echo "         /list guarded=$after_list  /owned-list guarded=$after_owned"
echo ""

fail=0
[ "$after_md5"  = "$backup_md5" ] || { echo "PROOF FAILED: md5 does not match the backup"; fail=1; }
[ "$after_list"  -eq 0 ] || { echo "PROOF FAILED: /list still carries the guard"; fail=1; }
[ "$after_owned" -eq 0 ] || { echo "PROOF FAILED: /owned-list still carries the guard"; fail=1; }
[ "$clean_list"  -eq 1 ] || { echo "PROOF FAILED: unpatched /list line not restored"; fail=1; }
[ "$clean_owned" -eq 1 ] || { echo "PROOF FAILED: unpatched /owned-list line not restored"; fail=1; }

if node --check "$TARGET" 2>/dev/null; then
  echo "node --check: OK"
else
  echo "PROOF FAILED: node --check rejects the restored file"
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo ""
  echo "ROLLBACK COULD NOT BE PROVEN. Do not walk away from this."
  exit 2
fi

echo ""
echo "ROLLBACK PROVEN: file is byte-identical to the backup, both guards are"
echo "gone, both original lines are back, and the file still parses."
echo "The running process was NOT restarted."
