#!/usr/bin/env bash
# Undo mcm:disposition-caveat-scope:v1 (CC-18).
#
# Restores the newest .bak-dispositioncaveatscope-* beside the live bundle and
# PROVES the undo: the restored md5 must equal the backup's md5, the marker must
# be gone afterwards, and a control string must still be present (so "the marker
# is gone" means something rather than the grep being broken).
#
# It also asserts CC-3's and CC-13's markers survive the restore. Rolling this
# patch back must not take either of them with it.
#
# --check is the DEFAULT and changes nothing.
#   ./rollback_disposition_caveat_scope.sh                  # say what would happen
#   ./rollback_disposition_caveat_scope.sh --apply          # restore, do not restart
#   ./rollback_disposition_caveat_scope.sh --apply --reload # restore and restart campaign-api
set -euo pipefail

TARGET="${TARGET:-/var/www/prod/campaign-api/dist/src/index.js}"
MARK="mcm:disposition-caveat-scope:v1"
CONTROL="queueWrapupSummary"   # present before and after; a zero here means the check is broken
SERVICE="${SERVICE:-campaign-api}"

# Markers that must still be there once this patch is removed.
SURVIVORS=("mcm:disposition-reads:v1" "mcm:disposition-agent-name:v1")

APPLY=0; RELOAD=0
for a in "$@"; do
  case "$a" in
    --apply)  APPLY=1 ;;
    --reload) RELOAD=1 ;;
    --check)  APPLY=0 ;;
    *) echo "unknown argument: $a" >&2; exit 2 ;;
  esac
done

[[ -f "$TARGET" ]] || { echo "TARGET MISSING: $TARGET"; exit 2; }

BACKUP="$(ls -1t "${TARGET}".bak-dispositioncaveatscope-* 2>/dev/null | head -1 || true)"
if [[ -z "$BACKUP" ]]; then
  echo "NO BACKUP FOUND matching ${TARGET}.bak-dispositioncaveatscope-*"
  echo "Nothing to roll back to. Refusing."
  exit 2
fi

NOW_MD5="$(md5sum "$TARGET" | awk '{print $1}')"
BAK_MD5="$(md5sum "$BACKUP" | awk '{print $1}')"
echo "target      : $TARGET"
echo "current md5 : $NOW_MD5"
echo "backup      : $BACKUP"
echo "backup md5  : $BAK_MD5"

if ! grep -q "$MARK" "$TARGET"; then
  echo "The marker '$MARK' is NOT in the live bundle — it is already rolled back (or was never applied)."
  echo "Control: '$CONTROL' occurs $(grep -c "$CONTROL" "$TARGET" || true) time(s), so that search works."
  echo "Nothing to do."
  exit 0
fi
if grep -q "$MARK" "$BACKUP"; then
  echo "REFUSED: the backup ALSO carries the marker, so restoring it would not undo anything."
  exit 2
fi

# Restoring this patch's backup must not remove somebody else's patch. If the
# backup predates CC-3 or CC-13, it is the wrong backup for this rollback.
for m in "${SURVIVORS[@]}"; do
  if grep -q "$m" "$TARGET" && ! grep -q "$m" "$BACKUP"; then
    echo "REFUSED: '$m' is live but absent from this backup."
    echo "Restoring it would remove another builder's patch as a side effect."
    exit 2
  fi
done
echo "survivors   : ${SURVIVORS[*]} present in the backup as well as live"

# node --check refuses a filename that is not *.js, so the backup is checked
# through a temporary copy with the right extension. Without this the guard
# would fail for a reason that has nothing to do with the backup's contents.
CHECK_COPY="$(mktemp --suffix=.js)"
trap 'rm -f "$CHECK_COPY"' EXIT
cp -a "$BACKUP" "$CHECK_COPY"
node --check "$CHECK_COPY" || { echo "REFUSED: the backup does not parse"; exit 2; }
echo "node --check: PASS on the backup"

if [[ "$APPLY" -ne 1 ]]; then
  echo "CHECK ONLY — nothing changed. Re-run with --apply to restore."
  exit 0
fi

cp -a "$TARGET" "${TARGET}.pre-rollback-$(date -u +%Y%m%d-%H%M%S)"
cp -a "$BACKUP" "$TARGET"

AFTER_MD5="$(md5sum "$TARGET" | awk '{print $1}')"
echo "restored md5: $AFTER_MD5"
[[ "$AFTER_MD5" == "$BAK_MD5" ]] || { echo "FAILED: restored md5 does not match the backup"; exit 2; }
grep -q "$MARK" "$TARGET" && { echo "FAILED: the marker is still present after restore"; exit 2; }
CTRL_N="$(grep -c "$CONTROL" "$TARGET" || true)"
[[ "$CTRL_N" -ge 1 ]] || { echo "FAILED: control '$CONTROL' not found, so the marker check proves nothing"; exit 2; }
for m in "${SURVIVORS[@]}"; do
  grep -q "$m" "$TARGET" || { echo "FAILED: '$m' was removed by the restore"; exit 2; }
done
echo "PROVEN: marker gone, control '$CONTROL' still found $CTRL_N time(s), survivors intact, md5 == backup"

if [[ "$RELOAD" -eq 1 ]]; then
  echo "reloading $SERVICE ..."
  if command -v pm2 >/dev/null 2>&1 && pm2 describe "$SERVICE" >/dev/null 2>&1; then
    pm2 restart "$SERVICE" --update-env
  else
    systemctl restart "$SERVICE"
  fi
  sleep 3
  echo "--- process vs file (the process must be NEWER than the file) ---"
  ls -l --time-style=full-iso "$TARGET"
  pgrep -af "campaign-api" || true
else
  echo "NOT reloaded. The restored file is on disk; the running process still has the patched code."
  echo "Re-run with --apply --reload, or restart $SERVICE yourself."
fi
