#!/usr/bin/env bash
# Incremental report-only upgrade. Does not rerun old plan-catalogue migrations.
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET=/opt/usage-meter.py
EXPECTED=47da500bf27f3e981e05115f08a409096ed1f37a28fc15f8926cc735dff6f093
ACTUAL="$(sha256sum "$TARGET" | cut -d ' ' -f 1)"
test "$ACTUAL" = "$EXPECTED" || { echo 'Live meter changed; nothing installed'; exit 1; }
test ! -e /opt/usage_rating_evidence.py || { echo 'Evidence helper already exists; review required'; exit 1; }
(cd "$HERE" && python3 test_usage_meter.py && python3 test_usage_rating_evidence.py)
BACKUP="/var/backups/unified-usage-evidence-$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
cp "$TARGET" "$BACKUP/usage-meter.py"
TIMER_ACTIVE="$(systemctl is-active usage-meter.timer || true)"
changed=0
success=0
restore() {
  if [ "$success" != 1 ] && [ "$changed" = 1 ]; then
    cp "$BACKUP/usage-meter.py" "$TARGET"
    echo "Previous meter restored from $BACKUP"
  fi
  if [ "$TIMER_ACTIVE" = active ]; then systemctl start usage-meter.timer; fi
}
trap restore EXIT
systemctl stop usage-meter.timer
if systemctl is-active --quiet usage-meter.service; then
  echo 'Meter is still running; no files changed. Retry after the active run.'
  exit 1
fi
install -m 0644 "$HERE/usage_rating_evidence.py" /opt/usage_rating_evidence.py
changed=1
install -m 0755 "$HERE/usage-meter.py" "$TARGET"
python3 -m py_compile "$TARGET" /opt/usage_rating_evidence.py
# Keep any call details in a root-only backup log, not deployment output.
python3 "$TARGET" > "$BACKUP/dry-run.log" 2>&1
success=1
echo "Report-only rating evidence installed; backup: $BACKUP"
