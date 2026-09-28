#!/bin/bash
# Meter dial fix for /opt/usage-meter.py (price outbound calls on the digits the carrier is sent).
#
#   ./apply.sh --check      (default) say what is installed and what would change; write nothing
#   ./apply.sh --apply      back up, load-test, swap atomically, verify
#   ./apply.sh --rollback   put the exact original bytes back, verify
#
# Only rows written AFTER the swap are rated with the new rule: the meter only
# inserts (insert ignore on db_name + call_history_id) above its watermark.
# The 60-second usage-meter.timer picks up the new file on its next tick; nothing is restarted.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET="${METER_TARGET:-/opt/usage-meter.py}"
LIVE_SHA="bd151f57979a145199e2d21ad416e6ba62c8883bfb7a97d0d073712387b28d26"
NEW_SHA="c45f0ac3dce34e8eb75d94e1dc73bd45186434dfd7d7069dcff2efe503bb3823"
PATCHED="$HERE/usage-meter.py"
STAMP="$(date +%Y%m%d-%H%M%S-%N)"
PY="${PYTHON:-python3}"
MODE="check"
for arg in "$@"; do
  case "$arg" in --check) MODE=check ;; --apply) MODE=apply ;; --rollback) MODE=rollback ;;
    *) echo "unknown argument: $arg"; exit 2 ;; esac
done

sha() { sha256sum "$1" | cut -d' ' -f1; }
state() {
  case "$(sha "$TARGET")" in
    "$LIVE_SHA") echo original ;; "$NEW_SHA") echo patched ;; *) echo unknown ;;
  esac
}

if [ "$(sha "$PATCHED")" != "$NEW_SHA" ]; then
  echo "REFUSED: $PATCHED is not the reviewed patched file (sha $(sha "$PATCHED"))"; exit 1
fi
if [ ! -f "$TARGET" ]; then echo "REFUSED: $TARGET does not exist"; exit 1; fi

load_test() {
  # Load the patched module from a copy of the live folder, and read the two reported numbers.
  local box; box="$(mktemp -d)"
  cp -p "$(dirname "$TARGET")/usage_rating_evidence.py" "$box/" 2>/dev/null
  cp -p "$PATCHED" "$box/usage-meter.py"
  (cd "$box" && "$PY" - <<'EOF'
import importlib.util
spec = importlib.util.spec_from_file_location("m", "usage-meter.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
assert m.carrier_number("\\919876543210") == "919876543210"
assert m.carrier_number("003545551234") == "3545551234"
assert m.carrier_number("15551234567") == "15551234567"
assert m.carrier_number("dd82b70b-4c1e-4a55-9c1e-777016a99368") is None
print("  load test: module loads and reads the test numbers correctly")
EOF
  )
  local rc=$?
  rm -rf "$box"
  return $rc
}

case "$MODE" in
  check)
    echo "$TARGET is $(state) (sha $(sha "$TARGET"))"
    [ "$(state)" = original ] && diff -u "$TARGET" "$PATCHED" | head -80
    load_test || echo "  LOAD TEST FAILED"
    echo "CHECK ONLY. Nothing was written."
    ;;
  apply)
    case "$(state)" in
      patched) echo "Already applied. Nothing to do."; exit 0 ;;
      unknown) echo "REFUSED: $TARGET is neither the reviewed original nor the patch (sha $(sha "$TARGET"))."; exit 1 ;;
    esac
    load_test || { echo "REFUSED: the patched module does not load here. Nothing was written."; exit 1; }
    cp -p "$TARGET" "$TARGET.bak-dialfix-$STAMP" || exit 1
    [ "$(sha "$TARGET.bak-dialfix-$STAMP")" = "$LIVE_SHA" ] || { echo "REFUSED: backup does not match"; exit 1; }
    install -m 0755 "$PATCHED" "$TARGET.new-$STAMP" && mv -f "$TARGET.new-$STAMP" "$TARGET"
    if [ "$(sha "$TARGET")" != "$NEW_SHA" ]; then
      cp -p "$TARGET.bak-dialfix-$STAMP" "$TARGET"; echo "FAILED to verify; original restored"; exit 1
    fi
    echo "APPLIED. backup: $TARGET.bak-dialfix-$STAMP"
    echo "  Watch one tick:  journalctl -u usage-meter.service -n 20 --no-pager"
    echo "  Undo:            $0 --rollback"
    ;;
  rollback)
    case "$(state)" in
      original) echo "Already the original. Nothing to do."; exit 0 ;;
      unknown) echo "REFUSED: $TARGET is not the patched file (sha $(sha "$TARGET")); not overwriting it."; exit 1 ;;
    esac
    backup=""
    for b in $(ls -1 "$TARGET".bak-dialfix-* 2>/dev/null | sort -r); do
      [ "$(sha "$b")" = "$LIVE_SHA" ] && { backup="$b"; break; }
    done
    [ -n "$backup" ] || { echo "REFUSED: no backup with the original sha $LIVE_SHA"; exit 1; }
    cp -p "$backup" "$TARGET.new-$STAMP" && mv -f "$TARGET.new-$STAMP" "$TARGET"
    [ "$(sha "$TARGET")" = "$LIVE_SHA" ] || { echo "FAILED: $TARGET is not the original after rollback"; exit 1; }
    echo "ROLLED BACK to the original (sha $LIVE_SHA) from $backup."
    echo "  Rows written while the patch ran keep their ratings; the ledger is never re-rated."
    ;;
esac
