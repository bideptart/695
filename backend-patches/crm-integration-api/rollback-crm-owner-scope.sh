#!/bin/bash
# Undo patch_crm_owner_scope.py, and PROVE the undo rather than announce it.
#
# Restores the newest `.bak-crmownerscope-*` beside the live bundle, then checks
# three things and fails loudly if any of them is not true:
#
#   1. the marker MCM_CRM_OWNER_SCOPE_V1 is gone from the restored file
#   2. the restored md5 equals the backup's md5
#   3. the control string is still present, so we restored the right file and
#      not an empty or truncated one
#
# Run on 181 as root. Default is --check: it reports what it WOULD restore and
# writes nothing.
set -u

TARGET="${TARGET:-/var/www/prod/crm-integration-api/dist/src/index.js}"
MARKER="MCM_CRM_OWNER_SCOPE_V1"
CONTROL="CRM settings record not found with given id."
APPLY="no"

for arg in "$@"; do
  case "$arg" in
    --apply) APPLY="yes" ;;
    --check) APPLY="no" ;;
    *) echo "unknown argument: $arg"; exit 64 ;;
  esac
done

if [ ! -f "$TARGET" ]; then
  echo "MISSING: $TARGET"
  exit 2
fi

BACKUP="$(ls -1t "${TARGET}".bak-crmownerscope-* 2>/dev/null | head -1)"
if [ -z "$BACKUP" ]; then
  echo "NO BACKUP FOUND matching ${TARGET}.bak-crmownerscope-*"
  echo "Nothing to roll back to. The live file has NOT been touched."
  exit 3
fi

echo "target : $TARGET"
echo "backup : $BACKUP"
echo "md5 live   : $(md5sum "$TARGET"   | awk '{print $1}')"
echo "md5 backup : $(md5sum "$BACKUP"   | awk '{print $1}')"
echo "marker in live   : $(grep -c "$MARKER" "$TARGET")"
echo "marker in backup : $(grep -c "$MARKER" "$BACKUP")"
echo "control in backup: $(grep -c "$CONTROL" "$BACKUP")   (must be 1)"

if [ "$(grep -c "$CONTROL" "$BACKUP")" -lt 1 ]; then
  echo "REFUSING: the backup does not contain the control string, so it is not"
  echo "the bundle this patch was taken from. The live file has NOT been touched."
  exit 4
fi

# PHASE ONE - RC2 phase 4. The parse probe is copied to a `.js` name in a
# SCRATCH directory: `node --check` reads the extension, and a probe written
# beside the live bundle is a file appearing under the target that nobody asked
# for. It also used to be left behind whenever node was absent from PATH.
SCRATCH="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${SCRATCH:-}" ] && [ -d "${SCRATCH:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
trap 'rm -rf "$SCRATCH"' EXIT
cp -p "$BACKUP" "$SCRATCH/probe.js"
if ! node --check "$SCRATCH/probe.js" 2>/dev/null; then
  echo "REFUSING: the backup does not parse. The live file has NOT been touched."
  exit 5
fi
echo "node --check on backup: OK"

if [ "$(grep -c "$MARKER" "$BACKUP")" -ne 0 ]; then
  echo "REFUSING: the backup itself carries $MARKER, so it is not a pre-patch"
  echo "copy. The live file has NOT been touched."
  exit 5
fi
echo "phase one: the backup exists, is pre-patch, holds the control and parses"

if [ "$APPLY" != "yes" ]; then
  echo ""
  echo "CHECK ONLY. Nothing was written. Re-run with --apply to roll back."
  exit 0
fi

# Keep what we are about to overwrite, so a rollback is itself reversible.
PRE="${TARGET}.pre-rollback-$(date +%Y%m%d-%H%M%S)"
cp -p "$TARGET" "$PRE"
echo "kept the patched file at: $PRE"

cp -p "$BACKUP" "$TARGET"

# ---- PROVE THE UNDO ----
FAIL=0

AFTER_MD5="$(md5sum "$TARGET" | awk '{print $1}')"
BACKUP_MD5="$(md5sum "$BACKUP" | awk '{print $1}')"
if [ "$AFTER_MD5" != "$BACKUP_MD5" ]; then
  echo "PROOF FAILED: restored md5 $AFTER_MD5 != backup md5 $BACKUP_MD5"
  FAIL=1
else
  echo "PROOF 1/3 md5 matches the backup: $AFTER_MD5"
fi

MARKERS="$(grep -c "$MARKER" "$TARGET")"
if [ "$MARKERS" -ne 0 ]; then
  echo "PROOF FAILED: the marker is still present ($MARKERS occurrences)"
  FAIL=1
else
  echo "PROOF 2/3 marker gone (0 occurrences)"
fi

CONTROLS="$(grep -c "$CONTROL" "$TARGET")"
if [ "$CONTROLS" -lt 1 ]; then
  echo "PROOF FAILED: the control string is absent — wrong or truncated file"
  FAIL=1
else
  echo "PROOF 3/3 control still present ($CONTROLS occurrence) — a real bundle"
fi

if [ "$FAIL" -ne 0 ]; then
  echo ""
  echo "ROLLBACK COULD NOT BE PROVEN. The patched file is at $PRE"
  exit 6
fi

echo ""
echo "ROLLED BACK AND PROVEN. Restart to run it:"
echo "    pm2 restart crm-integration-api"
echo "A file on disk is not the running process."
exit 0
