#!/bin/bash
# Install the metering lane onto the host that runs it.
#
#   ./install.sh --check     (the default) show what WOULD change, write nothing
#   ./install.sh --apply     back up, then install
#   ./install.sh --rollback  restore the most recent backup
#
# --check is the default on purpose. Running this with no arguments never
# changes anything on the host.
#
# NOTHING IS ENABLED BY THIS SCRIPT. The two new timers ship DISABLED. Turning
# them on is the owner's decision and a separate command, printed at the end.
# The two existing timers are left exactly as they are; this script never
# touches cdr-ingest.timer or usage-meter.timer.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TARGET_DIR="${METERING_TARGET:-/opt}"
UNIT_DIR="${METERING_UNIT_DIR:-/etc/systemd/system}"
STAMP="$(date +%Y%m%d-%H%M%S)"
MODE="check"

for arg in "$@"; do
  case "$arg" in
    --apply) MODE="apply" ;;
    --check) MODE="check" ;;
    --rollback) MODE="rollback" ;;
    *) echo "unknown argument: $arg"; exit 2 ;;
  esac
done

# Scripts that REPLACE a file already on the host. These carry the live
# behaviour plus this repository's additions, so each one is diffed and backed
# up before it is touched.
REPLACES="cdr-ingest.py usage-meter.py"
# Scripts and modules that are new. Nothing is overwritten by these.
NEW_FILES="usage_rating_evidence.py carrier_attribution.py usage_meter_extras.py \
message_sources.py metering_lock.py cost-meter.py charge-ledger.py"
# Timers for the two new scripts. Installed, NOT enabled.
NEW_UNITS="cost-meter.service cost-meter.timer"

banner() { echo; echo "=== $1"; }

backup_of() {
  local file="$1"
  ls -1t "${file}.bak-"* 2>/dev/null | head -1
}

do_check() {
  local changed=0
  banner "files that would REPLACE something on $TARGET_DIR"
  for f in $REPLACES; do
    if [ ! -f "$TARGET_DIR/$f" ]; then
      echo "  $f  -- NOT PRESENT on the host; would be installed new"
      changed=1
      continue
    fi
    if cmp -s "$HERE/$f" "$TARGET_DIR/$f"; then
      echo "  $f  -- identical, nothing to do"
    else
      echo "  $f  -- DIFFERS. $(diff <(cat "$TARGET_DIR/$f") <(cat "$HERE/$f") | grep -c '^[<>]') changed lines:"
      diff -u "$TARGET_DIR/$f" "$HERE/$f" | sed -n '1,60p' | sed 's/^/      /'
      changed=1
    fi
  done

  banner "new files (nothing on the host is overwritten)"
  for f in $NEW_FILES; do
    if [ -f "$TARGET_DIR/$f" ]; then
      if cmp -s "$HERE/$f" "$TARGET_DIR/$f"; then
        echo "  $f  -- already installed and identical"
      else
        echo "  $f  -- present and DIFFERENT; would be backed up and replaced"
        changed=1
      fi
    else
      echo "  $f  -- would be installed"
      changed=1
    fi
  done

  banner "systemd units"
  for u in $NEW_UNITS; do
    echo "  $u  -- would be installed, and left DISABLED"
  done
  echo "  cdr-ingest.timer / usage-meter.timer  -- NOT TOUCHED by this script"

  banner "database migrations (this script does NOT run them)"
  for f in "$HERE"/schema/*.up.sql; do
    echo "  $(basename "$f")"
  done
  echo "  Run them yourself, in this order, with a backup taken first."

  echo
  if [ "$changed" -eq 0 ]; then
    echo "CHECK: the host already matches this repository. Nothing to do."
  else
    echo "CHECK ONLY. Nothing was written. Re-run with --apply to install."
  fi
  return 0
}

do_apply() {
  mkdir -p "$TARGET_DIR"

  # D-PA4-2. This used to back up, compile and install ONE FILE AT A TIME, with
  # the two live scripts first in the list. A module that failed to compile
  # halfway down therefore left /opt with both live scripts already replaced and
  # their new imports missing - on 181 that is the 60-second metering timer
  # crashing on every tick with ModuleNotFoundError.
  #
  # Now it is three separate phases, and the host is not touched at all until
  # phase 1 has passed for EVERY file:
  #   1. compile every file, to a scratch cache, changing nothing
  #   2. stage every file next to its destination as .new-<stamp>
  #   3. back up, then rename() each one into place - rename is atomic, so a
  #      reader never sees a half-written script
  banner "phase 1 of 3: compiling every file BEFORE the host is touched"
  local cache
  cache="$(mktemp -d)"
  local failed=""
  for f in $REPLACES $NEW_FILES; do
    if [ ! -f "$HERE/$f" ]; then
      echo "  MISSING from this repository: $f"
      failed="$failed $f"
      continue
    fi
    if PYTHONPYCACHEPREFIX="$cache" python3 -m py_compile "$HERE/$f" 2>"$cache/err"; then
      echo "  ok       $f"
    else
      echo "  FAILS    $f"
      sed 's/^/             /' "$cache/err"
      failed="$failed $f"
    fi
  done
  if [ -n "$failed" ]; then
    rm -rf "$cache"
    echo
    echo "REFUSING TO INSTALL:$failed"
    echo "  Nothing was written. $TARGET_DIR is exactly as it was."
    return 1
  fi
  rm -rf "$cache"

  banner "phase 2 of 3: staging every file beside its destination"
  local staged=""
  for f in $REPLACES $NEW_FILES; do
    if ! install -m 0755 "$HERE/$f" "$TARGET_DIR/$f.new-$STAMP"; then
      echo "  could not stage $f - removing everything staged so far"
      for s in $staged; do rm -f "$TARGET_DIR/$s.new-$STAMP"; done
      echo "REFUSING TO INSTALL. $TARGET_DIR is exactly as it was."
      return 1
    fi
    staged="$staged $f"
    echo "  staged   $f.new-$STAMP"
  done

  banner "phase 3 of 3: backing up, then swapping atomically"
  for f in $REPLACES $NEW_FILES; do
    if [ -f "$TARGET_DIR/$f" ]; then
      cp -p "$TARGET_DIR/$f" "$TARGET_DIR/$f.bak-$STAMP"
      echo "  backed up $f -> $f.bak-$STAMP"
    fi
    mv -f "$TARGET_DIR/$f.new-$STAMP" "$TARGET_DIR/$f"
    echo "  installed $f"
  done

  banner "installing the new units, DISABLED"
  for u in $NEW_UNITS; do
    install -m 0644 "$HERE/systemd/$u" "$UNIT_DIR/$u"
    echo "  installed $u (not enabled, not started)"
  done
  systemctl daemon-reload
  echo "  systemctl daemon-reload done"

  echo
  echo "INSTALLED. Nothing new is running."
  echo
  echo "  The two existing timers were not touched and are still running the"
  echo "  same two scripts - which now also write carrier attribution, and will"
  echo "  meter inbound calls and messages once the migrations have been run."
  echo
  echo "  The migrations have NOT been run. Take a database backup, then:"
  for f in "$HERE"/schema/*.up.sql; do
    echo "      mysql <db> < $f"
  done
  echo
  echo "  The new cost timer is installed but OFF, and it has no [Install]"
  echo "  section, so preset-all and wildcard enables cannot switch it on."
  echo "  Enabling it is the owner's decision and a deliberate act:"
  echo "      systemctl start /etc/systemd/system/cost-meter.timer"
  echo
  echo "  charge-ledger.py has NO timer at all, on purpose. It moves money and"
  echo "  is run by hand, per company, after the two-person switch is set."
  echo
  echo "  To undo:  $0 --rollback"
  return 0
}

do_rollback() {
  banner "restoring the most recent backup in $TARGET_DIR"
  local restored=0
  for f in $REPLACES $NEW_FILES; do
    local b
    b="$(backup_of "$TARGET_DIR/$f")"
    if [ -n "$b" ]; then
      cp -p "$b" "$TARGET_DIR/$f"
      echo "  restored $f from $(basename "$b")"
      restored=$((restored + 1))
    else
      echo "  no backup for $f - left as it is"
    fi
  done
  banner "removing the new units"
  for u in $NEW_UNITS; do
    systemctl disable --now "$u" 2>/dev/null
    rm -f "$UNIT_DIR/$u"
    echo "  removed $u"
  done
  systemctl daemon-reload
  echo
  echo "ROLLED BACK $restored files."
  echo "  The database migrations are NOT reversed by this. If you need that:"
  for f in "$HERE"/schema/*.down.sql; do
    echo "      mysql <db> < $f     # read its header first"
  done
  return 0
}

case "$MODE" in
  check) do_check ;;
  apply) do_apply ;;
  rollback) do_rollback ;;
esac
